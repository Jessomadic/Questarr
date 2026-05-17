import { promises as fs } from "fs";
import path from "path";

interface VersionFile {
  version?: unknown;
}

function getInstallDir(): string {
  return process.env.QUESTARR_INSTALL_DIR || process.cwd();
}

function getInstallManifestPath(): string {
  return (
    process.env.QUESTARR_INSTALL_MANIFEST ||
    path.join(getInstallDir(), "questarr-install-manifest.json")
  );
}

function getPackageJsonPath(): string {
  return path.join(getInstallDir(), "package.json");
}

function parseVersion(raw: string): string | null {
  const parsed = JSON.parse(raw) as VersionFile;
  return typeof parsed.version === "string" && parsed.version.trim() ? parsed.version.trim() : null;
}

export async function getInstalledVersion(): Promise<string> {
  for (const candidate of [getInstallManifestPath(), getPackageJsonPath()]) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      const version = parseVersion(raw);
      if (version) return version;
    } catch {
      // Try the next source.
    }
  }

  return "0.0.0";
}
