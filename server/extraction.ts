import { spawn } from "child_process";
import { createRequire } from "module";
import path from "path";
import fs from "fs/promises";
import { downloadersLogger } from "./logger.js";
import type { DownloadExtractionInfo } from "../shared/schema.js";

const require = createRequire(import.meta.url);
const sevenZipBin = require("7zip-bin") as { path7za?: string };

const ARCHIVE_EXTENSIONS = [
  ".tar",
  ".zip",
  ".7z",
  ".rar",
  ".001",
  ".tar.gz",
  ".tgz",
  ".tar.bz2",
  ".tbz2",
  ".tar.xz",
  ".txz",
];

const runningExtractions = new Map<string, DownloadExtractionInfo>();

interface ArchiveCandidate {
  path: string;
  name: string;
  size: number;
  destinationPath: string;
}

function isArchiveName(fileName: string): boolean {
  const lowerName = fileName.toLowerCase();
  if (/\.(r\d{2}|[s-z]\d{2})$/i.test(lowerName)) return false;
  if (/\.part(?!0*1\.)\d+\.rar$/i.test(lowerName)) return false;
  if (/\.part0*1\.rar$/i.test(lowerName)) return true;
  return ARCHIVE_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
}

function getArchivePriority(fileName: string): number {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".rar") || /\.part0*1\.rar$/i.test(lowerName)) return 0;
  if (lowerName.endsWith(".001")) return 1;
  if (lowerName.endsWith(".7z")) return 2;
  if (lowerName.endsWith(".zip")) return 3;
  if (lowerName.endsWith(".tar")) return 4;
  return 5;
}

async function findArchiveCandidate(completedPath: string): Promise<ArchiveCandidate | null> {
  const stat = await fs.stat(completedPath);
  if (stat.isFile()) {
    if (!isArchiveName(path.basename(completedPath))) return null;
    return {
      path: completedPath,
      name: path.basename(completedPath),
      size: stat.size,
      destinationPath: path.dirname(completedPath),
    };
  }

  if (!stat.isDirectory()) return null;

  const entries = await fs.readdir(completedPath, { withFileTypes: true });
  const candidates: ArchiveCandidate[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !isArchiveName(entry.name)) continue;
    const archivePath = path.join(completedPath, entry.name);
    const archiveStat = await fs.stat(archivePath);
    candidates.push({
      path: archivePath,
      name: entry.name,
      size: archiveStat.size,
      destinationPath: completedPath,
    });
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

  const sevenZipPath = sevenZipBin.path7za;
  if (!sevenZipPath) {
    return { state: "error", message: "Bundled 7za executable was not found." };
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
    startedAt: new Date().toISOString(),
    message: "Extraction started.",
  };
  runningExtractions.set(extractionId, initialState);

  const child = spawn(sevenZipPath, ["x", candidate.path, `-o${candidate.destinationPath}`, "-y"], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });

  child.on("error", (error) => {
    const failedState: DownloadExtractionInfo = {
      ...initialState,
      state: "error",
      completedAt: new Date().toISOString(),
      message: error.message,
    };
    runningExtractions.set(extractionId, failedState);
    downloadersLogger.error({ error, extractionId }, "Archive extraction failed to start");
  });

  child.on("exit", (code) => {
    const completedAt = new Date().toISOString();
    if (code === 0) {
      const doneState: DownloadExtractionInfo = {
        ...initialState,
        state: "extracted",
        completedAt,
        message: "Extraction completed.",
      };
      runningExtractions.set(extractionId, doneState);
      return;
    }

    const errorState: DownloadExtractionInfo = {
      ...initialState,
      state: "error",
      completedAt,
      message: stderr.trim() || `7za exited with code ${code ?? "unknown"}.`,
    };
    runningExtractions.set(extractionId, errorState);
    downloadersLogger.error(
      { extractionId, code, archivePath: candidate.path, stderr },
      "Archive extraction failed"
    );
  });

  return initialState;
}
