import { spawn } from "child_process";
import { createRequire } from "module";
import path from "path";
import fs from "fs/promises";
import { downloadersLogger } from "./logger.js";
import type { DownloadExtractionInfo } from "../shared/schema.js";

const require = createRequire(import.meta.url);
const sevenZipBin = require("7zip-bin-full") as { path7z?: string };

const ARCHIVE_EXTENSIONS = [
  ".tar",
  ".zip",
  ".zipx",
  ".7z",
  ".rar",
  ".001",
  ".iso",
  ".img",
  ".dmg",
  ".cab",
  ".ova",
  ".tar.gz",
  ".tgz",
  ".tar.bz2",
  ".tbz2",
  ".tar.xz",
  ".txz",
];

const runningExtractions = new Map<string, DownloadExtractionInfo>();
const MAX_EXTRACTION_LAYERS = 5;
const MAX_ARCHIVE_SCAN_ENTRIES = 5000;

interface ArchiveCandidate {
  path: string;
  name: string;
  size: number;
  destinationPath: string;
}

function isArchiveName(fileName: string): boolean {
  const lowerName = fileName.toLowerCase();
  if (/\.(r\d{2}|[s-z]\d{2})$/i.test(lowerName)) return false;
  if (/\.z\d{2}$/i.test(lowerName)) return false;
  if (/\.zx\d{2}$/i.test(lowerName)) return false;
  if (/\.part(?!0*1\.)\d+\.rar$/i.test(lowerName)) return false;
  if (/\.part0*1\.rar$/i.test(lowerName)) return true;
  if (/\.(7z|zip|zipx)\.(?!0*1$)\d{3}$/i.test(lowerName)) return false;
  return ARCHIVE_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
}

function getArchivePriority(fileName: string): number {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".rar") || /\.part0*1\.rar$/i.test(lowerName)) return 0;
  if (/\.(7z|zip|zipx)\.0*1$/i.test(lowerName) || lowerName.endsWith(".001")) return 1;
  if (lowerName.endsWith(".7z")) return 2;
  if (lowerName.endsWith(".zip")) return 3;
  if (lowerName.endsWith(".zipx")) return 3;
  if (lowerName.endsWith(".cab")) return 4;
  if (lowerName.endsWith(".tar") || lowerName.endsWith(".ova")) return 5;
  if (
    lowerName.endsWith(".tar.gz") ||
    lowerName.endsWith(".tgz") ||
    lowerName.endsWith(".tar.bz2") ||
    lowerName.endsWith(".tbz2") ||
    lowerName.endsWith(".tar.xz") ||
    lowerName.endsWith(".txz")
  ) {
    return 5;
  }
  if (lowerName.endsWith(".iso") || lowerName.endsWith(".img") || lowerName.endsWith(".dmg")) {
    return 6;
  }
  return 7;
}

function normalizeArchivePath(archivePath: string): string {
  return path.resolve(archivePath).toLowerCase();
}

async function findArchiveCandidate(
  completedPath: string,
  seenArchivePaths = new Set<string>()
): Promise<ArchiveCandidate | null> {
  const stat = await fs.stat(completedPath);
  if (stat.isFile()) {
    if (!isArchiveName(path.basename(completedPath))) return null;
    if (seenArchivePaths.has(normalizeArchivePath(completedPath))) return null;
    return {
      path: completedPath,
      name: path.basename(completedPath),
      size: stat.size,
      destinationPath: path.dirname(completedPath),
    };
  }

  if (!stat.isDirectory()) return null;

  const candidates: ArchiveCandidate[] = [];
  const queue = [completedPath];
  let scannedEntries = 0;

  while (queue.length > 0 && scannedEntries < MAX_ARCHIVE_SCAN_ENTRIES) {
    const currentDir = queue.shift()!;
    const entries = await fs.readdir(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      scannedEntries++;
      if (scannedEntries > MAX_ARCHIVE_SCAN_ENTRIES) break;

      const entryPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        queue.push(entryPath);
        continue;
      }

      if (!entry.isFile() || !isArchiveName(entry.name)) continue;
      if (seenArchivePaths.has(normalizeArchivePath(entryPath))) continue;

      const archiveStat = await fs.stat(entryPath);
      candidates.push({
        path: entryPath,
        name: entry.name,
        size: archiveStat.size,
        destinationPath: currentDir,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      getArchivePriority(a.name) - getArchivePriority(b.name) ||
      b.size - a.size ||
      a.name.localeCompare(b.name)
  );
  return candidates[0] ?? null;
}

export async function getArchiveExtractionInfo(
  completedPath?: string | null,
  extractionId?: string
): Promise<DownloadExtractionInfo | undefined> {
  if (!completedPath) return undefined;
  if (extractionId && runningExtractions.has(extractionId)) {
    return runningExtractions.get(extractionId);
  }

  try {
    const candidate = await findArchiveCandidate(completedPath);
    if (!candidate) {
      return {
        state: "not-needed",
        message: "No remaining archive files were found in the completed download folder.",
      };
    }

    return {
      state: "needed",
      archiveName: candidate.name,
      archivePath: candidate.path,
      archiveSize: candidate.size,
      destinationPath: candidate.destinationPath,
      message: "Completed download contains an archive that Questarr can extract.",
    };
  } catch (error) {
    return {
      state: "error",
      message:
        error instanceof Error ? error.message : "Failed to inspect completed download path.",
    };
  }
}

export async function startArchiveExtraction(
  extractionId: string,
  completedPath: string
): Promise<DownloadExtractionInfo> {
  if (runningExtractions.has(extractionId)) {
    return runningExtractions.get(extractionId)!;
  }

  const sevenZipPath = sevenZipBin.path7z;
  if (!sevenZipPath) {
    return { state: "error", message: "Bundled 7-Zip executable was not found." };
  }

  const candidate = await findArchiveCandidate(completedPath);
  if (!candidate) {
    return {
      state: "not-needed",
      message: "No extractable archive was found in the completed download folder.",
    };
  }

  const initialState: DownloadExtractionInfo = {
    state: "extracting",
    archiveName: candidate.name,
    archivePath: candidate.path,
    archiveSize: candidate.size,
    destinationPath: candidate.destinationPath,
    currentLayer: 1,
    maxLayers: MAX_EXTRACTION_LAYERS,
    archivesExtracted: [],
    startedAt: new Date().toISOString(),
    message: `Extraction started for ${candidate.name}.`,
  };
  runningExtractions.set(extractionId, initialState);

  void extractArchiveLayers({
    extractionId,
    sevenZipPath,
    searchRoot: candidate.destinationPath,
    firstCandidate: candidate,
    startedAt: initialState.startedAt!,
  });

  return initialState;
}

async function extractArchiveLayers({
  extractionId,
  sevenZipPath,
  searchRoot,
  firstCandidate,
  startedAt,
}: {
  extractionId: string;
  sevenZipPath: string;
  searchRoot: string;
  firstCandidate: ArchiveCandidate;
  startedAt: string;
}) {
  const seenArchivePaths = new Set<string>();
  const archivesExtracted: string[] = [];
  let candidate: ArchiveCandidate | null = firstCandidate;

  for (let layer = 1; candidate && layer <= MAX_EXTRACTION_LAYERS; layer++) {
    const archiveKey = normalizeArchivePath(candidate.path);
    seenArchivePaths.add(archiveKey);

    const layerState: DownloadExtractionInfo = {
      state: "extracting",
      archiveName: candidate.name,
      archivePath: candidate.path,
      archiveSize: candidate.size,
      destinationPath: candidate.destinationPath,
      currentLayer: layer,
      maxLayers: MAX_EXTRACTION_LAYERS,
      archivesExtracted: [...archivesExtracted],
      startedAt,
      message: `Extracting layer ${layer}: ${candidate.name}.`,
    };
    runningExtractions.set(extractionId, layerState);

    const result = await runSevenZipExtract(sevenZipPath, candidate);
    if (!result.success) {
      const errorState: DownloadExtractionInfo = {
        ...layerState,
        state: "error",
        completedAt: new Date().toISOString(),
        message: result.message,
      };
      runningExtractions.set(extractionId, errorState);
      downloadersLogger.error(
        { extractionId, code: result.code, archivePath: candidate.path, stderr: result.stderr },
        "Archive extraction failed"
      );
      return;
    }

    archivesExtracted.push(candidate.name);
    const nextCandidate = await findArchiveCandidate(searchRoot, seenArchivePaths);
    if (!nextCandidate) {
      const doneState: DownloadExtractionInfo = {
        ...layerState,
        state: "extracted",
        archivesExtracted,
        completedAt: new Date().toISOString(),
        message: `Extraction completed after ${archivesExtracted.length} layer(s).`,
      };
      runningExtractions.set(extractionId, doneState);
      return;
    }

    candidate = nextCandidate;
  }

  const lastState = runningExtractions.get(extractionId);
  runningExtractions.set(extractionId, {
    ...lastState,
    state: "error",
    archivesExtracted,
    completedAt: new Date().toISOString(),
    message: `Extraction stopped after reaching the ${MAX_EXTRACTION_LAYERS}-layer safety limit.`,
  });
}

async function validateArchiveContents(
  sevenZipPath: string,
  candidate: ArchiveCandidate
): Promise<{ success: true } | { success: false; message: string; stderr: string }> {
  const result = await runSevenZipList(sevenZipPath, candidate.path);
  if (!result.success) return result;

  for (const entryPath of result.paths) {
    if (!entryPath || entryPath === candidate.name) continue;
    if (
      entryPath.includes("\0") ||
      path.isAbsolute(entryPath) ||
      /^[a-zA-Z]:[\\/]/.test(entryPath) ||
      entryPath.split(/[\\/]+/).includes("..")
    ) {
      return {
        success: false,
        stderr: "",
        message: `Archive contains an unsafe path: ${entryPath}`,
      };
    }
  }

  return { success: true };
}

function runSevenZipList(
  sevenZipPath: string,
  archivePath: string
): Promise<
  { success: true; paths: string[] } | { success: false; stderr: string; message: string }
> {
  return new Promise((resolve) => {
    const child = spawn(sevenZipPath, ["l", "-slt", archivePath], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.length > 200000) stdout = stdout.slice(-200000);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (error) => {
      resolve({ success: false, stderr, message: error.message });
    });
    child.on("exit", (code) => {
      if (code === 0) {
        const paths = stdout
          .split(/\r?\n/)
          .filter((line) => line.startsWith("Path = "))
          .map((line) => line.slice("Path = ".length).trim());
        resolve({ success: true, paths });
        return;
      }
      resolve({
        success: false,
        stderr,
        message: stderr.trim() || `7za list exited with code ${code ?? "unknown"}.`,
      });
    });
  });
}

async function runSevenZipExtract(
  sevenZipPath: string,
  candidate: ArchiveCandidate
): Promise<
  { success: true } | { success: false; code?: number | null; stderr: string; message: string }
> {
  const validation = await validateArchiveContents(sevenZipPath, candidate);
  if (!validation.success) return validation;

  return new Promise((resolve) => {
    const child = spawn(
      sevenZipPath,
      ["x", candidate.path, `-o${candidate.destinationPath}`, "-y"],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });

    child.on("error", (error) => {
      resolve({
        success: false,
        stderr,
        message: error.message,
      });
    });

    child.on("exit", (code) => {
      if (code === 0) {
        resolve({ success: true });
        return;
      }

      resolve({
        success: false,
        code,
        stderr,
        message: stderr.trim() || `7za exited with code ${code ?? "unknown"}.`,
      });
    });
  });
}
