import { promises as fs } from "fs";
import crypto from "crypto";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spawnMock = vi.hoisted(() =>
  vi.fn(() => ({
    unref: vi.fn(),
  }))
);

vi.mock("child_process", () => ({
  spawn: spawnMock,
  default: { spawn: spawnMock },
}));

import {
  checkForUpdate,
  downloadUpdate,
  getSilentInstallerArgs,
  installUpdate,
  type UpdateRelease,
} from "../updater.js";
import { getInstalledVersion } from "../version.js";

function githubRelease(
  tagName: string,
  options: { prerelease?: boolean; assetName?: string; assetSize?: number } = {}
): unknown {
  const assetName =
    options.assetName ?? `QuestarrSetup-${tagName.replace(/^v/, "")}-windows-x64.exe`;
  return {
    tag_name: tagName,
    name: tagName,
    draft: false,
    prerelease: options.prerelease ?? false,
    published_at: "2026-05-10T12:00:00Z",
    html_url: `https://github.com/Jessomadic/Questarr/releases/tag/${tagName}`,
    body: "Release notes",
    assets: assetName
      ? [
          {
            name: assetName,
            size: options.assetSize ?? 0,
            browser_download_url: `https://github.com/Jessomadic/Questarr/releases/download/${tagName}/${assetName}`,
          },
          {
            name: `${assetName}.sha256`,
            size: 97,
            browser_download_url: `https://github.com/Jessomadic/Questarr/releases/download/${tagName}/${assetName}.sha256`,
          },
        ]
      : [],
  };
}

function sha256Line(data: string, fileName: string): string {
  return `${crypto.createHash("sha256").update(data).digest("hex")}  ${fileName}`;
}

function mockJsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => data,
  } as Response;
}

function mockBinaryResponse(data: string): Response {
  const bytes = new TextEncoder().encode(data);
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    arrayBuffer: async () => bytes.buffer,
  } as Response;
}

function mockTextResponse(data: string): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: async () => data,
  } as Response;
}

describe("updater", () => {
  const originalFetch = global.fetch;
  const originalDataDir = process.env.QUESTARR_DATA_DIR;
  const originalInstallDir = process.env.QUESTARR_INSTALL_DIR;
  const originalRepo = process.env.QUESTARR_UPDATE_REPO;
  const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "questarr-updater-"));
    process.env.QUESTARR_DATA_DIR = tempDir;
    process.env.QUESTARR_INSTALL_DIR = tempDir;
    process.env.QUESTARR_UPDATE_REPO = "Jessomadic/Questarr";
    await fs.writeFile(
      path.join(tempDir, "questarr-install-manifest.json"),
      JSON.stringify({ version: "1.3.0-smoke", files: [] })
    );
    vi.resetAllMocks();
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    process.env.QUESTARR_DATA_DIR = originalDataDir;
    process.env.QUESTARR_INSTALL_DIR = originalInstallDir;
    process.env.QUESTARR_UPDATE_REPO = originalRepo;
    if (originalPlatform) {
      Object.defineProperty(process, "platform", originalPlatform);
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("prefers the installer manifest version over package.json", async () => {
    await fs.writeFile(path.join(tempDir, "package.json"), JSON.stringify({ version: "1.3.0" }));
    await fs.writeFile(
      path.join(tempDir, "questarr-install-manifest.json"),
      JSON.stringify({ version: "1.3.11", files: [] })
    );

    await expect(getInstalledVersion()).resolves.toBe("1.3.11");
  });

  it("selects the latest live release for the stable channel", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(
        mockJsonResponse([
          githubRelease("v1.4.0-beta.1", { prerelease: true }),
          githubRelease("v1.3.1"),
        ])
      );

    const result = await checkForUpdate({ channel: "stable" });

    expect(result.repo).toBe("Jessomadic/Questarr");
    expect(result.release?.tagName).toBe("v1.3.1");
    expect(result.release?.prerelease).toBe(false);
    expect(result.updateAvailable).toBe(true);
  });

  it("allows the prerelease channel to select pre-release installers", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(
        mockJsonResponse([
          githubRelease("v1.4.0-beta.1", { prerelease: true }),
          githubRelease("v1.3.1"),
        ])
      );

    const result = await checkForUpdate({ channel: "prerelease" });

    expect(result.release?.tagName).toBe("v1.4.0-beta.1");
    expect(result.release?.prerelease).toBe(true);
  });

  it("keeps the prerelease channel on prereleases even when a newer live release exists", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(
        mockJsonResponse([githubRelease("v1.3.34"), githubRelease("v1.3.33", { prerelease: true })])
      );

    const result = await checkForUpdate({ channel: "prerelease" });

    expect(result.release?.tagName).toBe("v1.3.33");
    expect(result.release?.prerelease).toBe(true);
  });

  it("skips releases without a Questarr Windows installer asset", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(
        mockJsonResponse([
          githubRelease("v1.3.2", { assetName: "questarr-linux.tar.gz" }),
          githubRelease("v1.3.1"),
        ])
      );

    const result = await checkForUpdate({ channel: "stable" });

    expect(result.release?.tagName).toBe("v1.3.1");
    expect((result.release as UpdateRelease).asset?.name).toBe(
      "QuestarrSetup-1.3.1-windows-x64.exe"
    );
  });

  it("downloads the selected installer into the data updates directory", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(mockJsonResponse([githubRelease("v1.3.1")]))
      .mockResolvedValueOnce(mockBinaryResponse("installer-bytes"))
      .mockResolvedValueOnce(
        mockTextResponse(sha256Line("installer-bytes", "QuestarrSetup-1.3.1-windows-x64.exe"))
      );

    const result = await downloadUpdate({ channel: "stable" });

    expect(result.fileName).toBe("QuestarrSetup-1.3.1-windows-x64.exe");
    expect(result.installerPath).toBe(
      path.join(tempDir, "updates", "QuestarrSetup-1.3.1-windows-x64.exe")
    );
    await expect(fs.access(result.installerPath)).resolves.toBeUndefined();
    await expect(fs.access(path.join(tempDir, "updates", "latest.json"))).resolves.toBeUndefined();
  });

  it("rejects installer downloads when the GitHub asset size does not match", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(mockJsonResponse([githubRelease("v1.3.1", { assetSize: 999 })]))
      .mockResolvedValueOnce(mockBinaryResponse("installer-bytes"))
      .mockResolvedValueOnce(
        mockTextResponse(sha256Line("installer-bytes", "QuestarrSetup-1.3.1-windows-x64.exe"))
      );

    await expect(downloadUpdate({ channel: "stable" })).rejects.toThrow(
      "Installer download size mismatch"
    );
  });

  it("uses silent Inno Setup flags for the installer", () => {
    expect(getSilentInstallerArgs()).toEqual(
      expect.arrayContaining(["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-"])
    );
  });

  it("downloads and starts the silent installer for a prerelease channel update", async () => {
    Object.defineProperty(process, "platform", { value: "win32" });
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse([
          githubRelease("v1.4.0-beta.1", { prerelease: true }),
          githubRelease("v1.3.1"),
        ])
      )
      .mockResolvedValueOnce(
        mockJsonResponse([
          githubRelease("v1.4.0-beta.1", { prerelease: true }),
          githubRelease("v1.3.1"),
        ])
      )
      .mockResolvedValueOnce(mockBinaryResponse("installer-bytes"))
      .mockResolvedValueOnce(
        mockTextResponse(
          sha256Line("installer-bytes", "QuestarrSetup-1.4.0-beta.1-windows-x64.exe")
        )
      );

    const result = await installUpdate({ channel: "prerelease" });

    expect(result.started).toBe(true);
    expect(result.installerPath).toBe(
      path.join(tempDir, "updates", "QuestarrSetup-1.4.0-beta.1-windows-x64.exe")
    );
    expect(result.args).toEqual(expect.arrayContaining(getSilentInstallerArgs()));
    expect(result.restartWatchdogPath).toBe(
      path.join(tempDir, "updates", "questarr-restart-watchdog.ps1")
    );
    expect(spawnMock).toHaveBeenCalledWith(
      expect.stringContaining("powershell.exe"),
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", result.restartWatchdogPath],
      expect.objectContaining({
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        env: expect.objectContaining({
          QUESTARR_INSTALL_REQUEST: result.installRequestPath,
          QUESTARR_INSTALL_DIR: tempDir,
        }),
      })
    );
    await expect(fs.access(result.restartWatchdogPath)).resolves.toBeUndefined();
    await expect(fs.access(result.installRequestPath)).resolves.toBeUndefined();
    const installRequest = JSON.parse(await fs.readFile(result.installRequestPath, "utf8")) as {
      version: string;
      prerelease: boolean;
      installerPath: string;
      args: string[];
      status: string;
    };
    expect(installRequest).toMatchObject({
      version: "1.4.0-beta.1",
      prerelease: true,
      installerPath: result.installerPath,
      args: expect.arrayContaining(getSilentInstallerArgs()),
      status: "started",
    });
  });
});
