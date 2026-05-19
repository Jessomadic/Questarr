import { spawn } from "child_process";
import { promises as fs } from "fs";
import crypto from "crypto";
import path from "path";
import semver from "semver";
import { getInstalledVersion } from "./version.js";
import { isPathInside } from "./security.js";

const DEFAULT_UPDATE_REPO = "Jessomadic/Questarr";
const INSTALLER_ASSET_PATTERN = /^QuestarrSetup-[\w.-]+-windows-x64\.exe$/i;
const INSTALLER_SHA256_PATTERN = /^QuestarrSetup-[\w.-]+-windows-x64\.exe\.sha256$/i;
const GITHUB_API_VERSION = "2022-11-28";

export type UpdateChannel = "stable" | "prerelease";

export interface UpdateAsset {
  name: string;
  size: number;
  browserDownloadUrl: string;
  sha256BrowserDownloadUrl: string | null;
  sha256: string | null;
}

export interface UpdateRelease {
  tagName: string;
  version: string;
  name: string;
  prerelease: boolean;
  draft: boolean;
  publishedAt: string | null;
  htmlUrl: string;
  body: string;
  asset: UpdateAsset | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  currentTag: string;
  repo: string;
  channel: UpdateChannel;
  supported: boolean;
  updateAvailable: boolean;
  release: UpdateRelease | null;
  downloadedInstallerPath: string | null;
  assetSha256: string | null;
  sha256Verified: boolean;
  verifiedAt: string | null;
  reason?: string;
}

export interface UpdateDownloadResult {
  downloaded: true;
  installerPath: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  sha256Verified: true;
  verifiedAt: string;
  release: UpdateRelease;
}

export interface UpdateInstallResult {
  started: true;
  installerPath: string;
  command: string;
  args: string[];
  installRequestPath: string;
  restartWatchdogPath: string;
  message: string;
}

interface GitHubReleaseAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string;
  prerelease?: boolean;
  draft?: boolean;
  published_at?: string | null;
  html_url?: string;
  body?: string;
  assets?: GitHubReleaseAsset[];
}

interface UpdateRequest {
  channel?: UpdateChannel;
  tagName?: string;
}

function getRepo(): string {
  const configured = process.env.QUESTARR_UPDATE_REPO?.trim();
  if (!configured) return DEFAULT_UPDATE_REPO;
  if (
    configured !== DEFAULT_UPDATE_REPO &&
    process.env.QUESTARR_ALLOW_CUSTOM_UPDATE_REPO !== "true"
  ) {
    throw new Error("Custom update repositories are disabled for security.");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(configured)) {
    throw new Error("Invalid update repository. Expected owner/name.");
  }
  return configured;
}

function getDataDir(): string {
  return process.env.QUESTARR_DATA_DIR || path.join(process.cwd(), "data");
}

function getUpdateDir(): string {
  return path.join(getDataDir(), "updates");
}

function getInstallDir(): string {
  return process.env.QUESTARR_INSTALL_DIR || process.cwd();
}

function getWindowsPowerShellPath(): string {
  return path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe"
  );
}

function normalizeVersion(tagName: string): string {
  return tagName.replace(/^v/i, "");
}

function isNewerVersion(candidate: string, current: string): boolean {
  const validCandidate = semver.valid(candidate);
  const validCurrent = semver.valid(current);
  if (validCandidate && validCurrent) {
    return semver.gt(validCandidate, validCurrent);
  }

  return candidate !== current;
}

function assertUpdateChannel(channel: unknown): UpdateChannel {
  if (channel === "prerelease") {
    return "prerelease";
  }

  return "stable";
}

function toRelease(release: GitHubRelease): UpdateRelease | null {
  const tagName = release.tag_name;
  if (!tagName) {
    return null;
  }

  const asset =
    release.assets?.find((candidate) => {
      const name = candidate.name ?? "";
      return INSTALLER_ASSET_PATTERN.test(name) && !!candidate.browser_download_url;
    }) ?? null;
  const checksumAsset = asset
    ? (release.assets?.find((candidate) => {
        const name = candidate.name ?? "";
        return (
          INSTALLER_SHA256_PATTERN.test(name) &&
          name.toLowerCase() === `${asset.name}.sha256`.toLowerCase() &&
          !!candidate.browser_download_url
        );
      }) ?? null)
    : null;

  return {
    tagName,
    version: normalizeVersion(tagName),
    name: release.name || tagName,
    prerelease: release.prerelease === true,
    draft: release.draft === true,
    publishedAt: release.published_at ?? null,
    htmlUrl: release.html_url || `https://github.com/${getRepo()}/releases/tag/${tagName}`,
    body: release.body || "",
    asset: asset
      ? {
          name: asset.name ?? "",
          size: asset.size ?? 0,
          browserDownloadUrl: asset.browser_download_url ?? "",
          sha256BrowserDownloadUrl: checksumAsset?.browser_download_url ?? null,
          sha256: null,
        }
      : null,
  };
}

function parseSha256(text: string, expectedFileName: string): string {
  const firstLine =
    text
      .split(/\r?\n/)
      .find((line) => line.trim().length > 0)
      ?.trim() ?? "";
  const match = firstLine.match(/^([a-f0-9]{64})(?:\s+[* ]?(.+))?$/i);
  if (!match) throw new Error("Installer checksum file is invalid.");
  const fileName = match[2]?.trim();
  if (fileName && path.basename(fileName).toLowerCase() !== expectedFileName.toLowerCase()) {
    throw new Error("Installer checksum does not belong to the selected asset.");
  }
  return match[1].toLowerCase();
}

async function fetchAssetSha256(asset: UpdateAsset): Promise<string> {
  if (!asset.sha256BrowserDownloadUrl) {
    throw new Error("The selected release is missing the required SHA256 checksum asset.");
  }
  const response = await fetch(asset.sha256BrowserDownloadUrl, {
    headers: {
      "User-Agent": `Questarr/${await getInstalledVersion()}`,
    },
  });
  if (!response.ok) {
    throw new Error(`Checksum download failed with ${response.status} ${response.statusText}`);
  }
  return parseSha256(await response.text(), asset.name);
}

function sha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function fetchGitHubReleases(): Promise<UpdateRelease[]> {
  const repo = getRepo();
  const currentVersion = await getInstalledVersion();
  const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": `Questarr/${currentVersion}`,
    },
  });

  if (!response.ok) {
    throw new Error(`GitHub release lookup failed with ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as GitHubRelease[];
  return data
    .map(toRelease)
    .filter((release): release is UpdateRelease => release !== null)
    .filter((release) => !release.draft);
}

async function findDownloadedInstaller(fileName: string | null): Promise<string | null> {
  if (!fileName || !INSTALLER_ASSET_PATTERN.test(fileName)) {
    return null;
  }

  const installerPath = path.join(getUpdateDir(), fileName);
  try {
    await fs.access(installerPath);
    return installerPath;
  } catch {
    return null;
  }
}

function selectRelease(
  releases: UpdateRelease[],
  channel: UpdateChannel,
  tagName?: string
): UpdateRelease | null {
  if (tagName) {
    return (
      releases.find((release) => release.tagName === tagName || release.version === tagName) ?? null
    );
  }

  return (
    releases.find((release) => {
      if (!release.asset) {
        return false;
      }

      if (channel === "stable") {
        return !release.prerelease;
      }

      return release.prerelease;
    }) ?? null
  );
}

export function getSilentInstallerArgs(): string[] {
  return [
    "/VERYSILENT",
    "/SUPPRESSMSGBOXES",
    "/NORESTART",
    "/SP-",
    "/CLOSEAPPLICATIONS",
    "/RESTARTAPPLICATIONS",
  ];
}

export async function checkForUpdate(request: UpdateRequest = {}): Promise<UpdateCheckResult> {
  const channel = assertUpdateChannel(request.channel);
  const currentVersion = await getInstalledVersion();
  const releases = await fetchGitHubReleases();
  const release = selectRelease(releases, channel, request.tagName);
  const downloadedInstallerPath = await findDownloadedInstaller(release?.asset?.name ?? null);
  const supported = process.platform === "win32";
  let assetSha256: string | null = null;
  let sha256Verified = false;
  let verifiedAt: string | null = null;
  if (release?.asset?.sha256BrowserDownloadUrl && downloadedInstallerPath) {
    try {
      assetSha256 = await fetchAssetSha256(release.asset);
      const current = await fs.readFile(downloadedInstallerPath);
      sha256Verified = sha256(current) === assetSha256;
      verifiedAt = sha256Verified ? new Date().toISOString() : null;
    } catch {
      assetSha256 = null;
    }
  }

  return {
    currentVersion,
    currentTag: `v${currentVersion}`,
    repo: getRepo(),
    channel,
    supported,
    updateAvailable: release ? isNewerVersion(release.version, currentVersion) : false,
    release,
    downloadedInstallerPath,
    assetSha256,
    sha256Verified,
    verifiedAt,
    reason: supported
      ? undefined
      : "Silent updates are only supported by the Windows installer build.",
  };
}

export async function downloadUpdate(request: UpdateRequest = {}): Promise<UpdateDownloadResult> {
  const channel = assertUpdateChannel(request.channel);
  const releases = await fetchGitHubReleases();
  const release = selectRelease(releases, channel, request.tagName);
  if (!release) {
    throw new Error("No matching Questarr release was found.");
  }

  if (!release.asset) {
    throw new Error("The selected release does not include a Windows installer asset.");
  }

  const fileName = path.basename(release.asset.name);
  if (!INSTALLER_ASSET_PATTERN.test(fileName)) {
    throw new Error("The selected release asset is not a Questarr Windows installer.");
  }

  const response = await fetch(release.asset.browserDownloadUrl, {
    headers: {
      "User-Agent": `Questarr/${await getInstalledVersion()}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Installer download failed with ${response.status} ${response.statusText}`);
  }

  const updateDir = getUpdateDir();
  await fs.mkdir(updateDir, { recursive: true });
  const installerPath = path.join(updateDir, fileName);
  const tempPath = `${installerPath}.tmp`;
  const buffer = Buffer.from(await response.arrayBuffer());
  const expectedSha256 = await fetchAssetSha256(release.asset);
  const actualSha256 = sha256(buffer);
  if (actualSha256 !== expectedSha256) {
    throw new Error("Installer checksum verification failed.");
  }
  if (buffer.byteLength === 0) {
    throw new Error("Installer download returned an empty file.");
  }

  if (release.asset.size > 0 && buffer.byteLength !== release.asset.size) {
    throw new Error(
      `Installer download size mismatch. Expected ${release.asset.size} bytes but received ${buffer.byteLength} bytes.`
    );
  }

  await fs.writeFile(tempPath, buffer);
  await fs.rename(tempPath, installerPath);
  await fs.writeFile(
    path.join(updateDir, "latest.json"),
    JSON.stringify(
      {
        repo: getRepo(),
        tagName: release.tagName,
        version: release.version,
        prerelease: release.prerelease,
        installerPath,
        installerSha256: actualSha256,
        sha256Verified: true,
        verifiedAt: new Date().toISOString(),
        downloadedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  return {
    downloaded: true,
    installerPath,
    fileName,
    sizeBytes: buffer.byteLength,
    sha256: actualSha256,
    sha256Verified: true,
    verifiedAt: new Date().toISOString(),
    release,
  };
}

async function resolveInstallerForInstall(
  request: UpdateRequest = {}
): Promise<UpdateDownloadResult> {
  const check = await checkForUpdate(request);
  const installerPath = check.downloadedInstallerPath;
  if (check.release?.asset && installerPath) {
    const stats = await fs.stat(installerPath);
    const expectedSha256 = await fetchAssetSha256(check.release.asset);
    const actualSha256 = sha256(await fs.readFile(installerPath));
    if (actualSha256 !== expectedSha256) {
      await fs.rm(installerPath, { force: true });
    } else if (
      stats.size > 0 &&
      check.release.asset.size > 0 &&
      stats.size === check.release.asset.size
    ) {
      return {
        downloaded: true,
        installerPath,
        fileName: check.release.asset.name,
        sizeBytes: stats.size,
        sha256: actualSha256,
        sha256Verified: true,
        verifiedAt: new Date().toISOString(),
        release: check.release,
      };
    }

    if (actualSha256 === expectedSha256 && stats.size > 0 && check.release.asset.size === 0) {
      return {
        downloaded: true,
        installerPath,
        fileName: check.release.asset.name,
        sizeBytes: stats.size,
        sha256: actualSha256,
        sha256Verified: true,
        verifiedAt: new Date().toISOString(),
        release: check.release,
      };
    }

    await fs.rm(installerPath, { force: true });
  }

  return downloadUpdate(request);
}

async function writeInstallRequest(
  download: UpdateDownloadResult,
  args: string[]
): Promise<string> {
  const updateDir = getUpdateDir();
  await fs.mkdir(updateDir, { recursive: true });
  const installRequestPath = path.join(updateDir, "install-request.json");
  await fs.writeFile(
    installRequestPath,
    JSON.stringify(
      {
        repo: getRepo(),
        tagName: download.release.tagName,
        version: download.release.version,
        prerelease: download.release.prerelease,
        installerPath: download.installerPath,
        installerSizeBytes: download.sizeBytes,
        installerSha256: download.sha256,
        sha256Verified: download.sha256Verified,
        verifiedAt: download.verifiedAt,
        args,
        requestedAt: new Date().toISOString(),
        status: "started",
      },
      null,
      2
    )
  );

  return installRequestPath;
}

function buildRestartWatchdogScript(): string {
  return String.raw`$ErrorActionPreference = 'Continue'
$serviceName = 'Questarr'
$installRequestPath = $env:QUESTARR_INSTALL_REQUEST
$installDirText = $env:QUESTARR_INSTALL_DIR

function Get-InstallRequest {
  if ([string]::IsNullOrWhiteSpace($installRequestPath)) {
    throw 'Install request path was not provided.'
  }
  if (-not (Test-Path -LiteralPath $installRequestPath -PathType Leaf)) {
    throw ('Install request was not found: ' + $installRequestPath)
  }
  return Get-Content -LiteralPath $installRequestPath -Raw | ConvertFrom-Json
}

function Write-InstallRequestStatus([string]$status, [string]$message) {
  if ([string]::IsNullOrWhiteSpace($installRequestPath)) { return }
  try {
    $payload = [ordered]@{}
    if (Test-Path -LiteralPath $installRequestPath -PathType Leaf) {
      $existing = Get-Content -LiteralPath $installRequestPath -Raw | ConvertFrom-Json
      foreach ($property in $existing.PSObject.Properties) {
        $payload[$property.Name] = $property.Value
      }
    }
    $payload['status'] = $status
    $payload['message'] = $message
    $payload['watchdogUpdatedAt'] = (Get-Date).ToUniversalTime().ToString('o')
    $payload | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $installRequestPath -Encoding UTF8
  } catch { }
}

function Invoke-ServiceCommand {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  try {
    & sc.exe @Arguments | Out-Null
  } catch { }
}

function Ensure-QuestarrService {
  if ([string]::IsNullOrWhiteSpace($installDirText)) {
    Write-InstallRequestStatus 'failed' 'Questarr install directory was not available to the restart watchdog.'
    return $false
  }

  $installDir = [System.IO.Path]::GetFullPath($installDirText)
  $serviceExe = Join-Path $installDir 'Questarr.Service.exe'
  if (-not (Test-Path -LiteralPath $serviceExe -PathType Leaf)) {
    Write-InstallRequestStatus 'failed' ('Questarr service executable was not found: ' + $serviceExe)
    return $false
  }

  $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
  if (-not $service) {
    try {
      New-Service -Name $serviceName -BinaryPathName ('"' + $serviceExe + '"') -DisplayName 'Questarr' -StartupType Automatic | Out-Null
    } catch {
      Invoke-ServiceCommand create $serviceName ('binPath= "' + $serviceExe + '"') 'start= auto' 'DisplayName= "Questarr"'
    }
  } else {
    Invoke-ServiceCommand config $serviceName ('binPath= "' + $serviceExe + '"') 'start= auto'
  }

  Invoke-ServiceCommand description $serviceName 'Questarr video game management service'
  Invoke-ServiceCommand failure $serviceName 'reset= 86400' 'actions= restart/60000/restart/60000/""/60000'

  for ($attempt = 1; $attempt -le 60; $attempt++) {
    $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if (-not $service) {
      Start-Sleep -Seconds 2
      continue
    }

    if ($service.Status -ne 'Running') {
      try { Start-Service -Name $serviceName -ErrorAction SilentlyContinue } catch { }
    }

    try {
      $service.WaitForStatus('Running', '00:00:10')
    } catch { }

    $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if ($service -and $service.Status -eq 'Running') {
      Write-InstallRequestStatus 'service-running' 'Questarr service is running after silent update.'
      return $true
    }

    Start-Sleep -Seconds 2
  }

  Write-InstallRequestStatus 'failed' 'Questarr service did not reach the Running state after silent update.'
  return $false
}

Write-InstallRequestStatus 'watchdog-started' 'Questarr restart watchdog is starting the silent installer.'

try {
  $installRequest = Get-InstallRequest
  $installerPath = [string]$installRequest.installerPath
  $installerArgs = @($installRequest.args | ForEach-Object { [string]$_ })

  if ([string]::IsNullOrWhiteSpace($installerPath) -or -not (Test-Path -LiteralPath $installerPath -PathType Leaf)) {
    Write-InstallRequestStatus 'failed' ('Installer was not found: ' + $installerPath)
    exit 23
  }

  $installer = Start-Process -FilePath $installerPath -ArgumentList $installerArgs -WindowStyle Hidden -PassThru
  Write-InstallRequestStatus 'installer-started' ('Questarr silent installer started with process id ' + $installer.Id + '.')
  Wait-Process -Id $installer.Id -Timeout 1800 -ErrorAction SilentlyContinue
} catch {
  Write-InstallRequestStatus 'failed' ('Questarr restart watchdog could not run the installer: ' + $_.Exception.Message)
  exit 24
}

Start-Sleep -Seconds 5
if (Ensure-QuestarrService) {
  exit 0
}

exit 22
`;
}

async function startRestartWatchdog(installRequestPath: string): Promise<string> {
  const updateDir = getUpdateDir();
  await fs.mkdir(updateDir, { recursive: true });
  const restartWatchdogPath = path.join(updateDir, "questarr-restart-watchdog.ps1");
  await fs.writeFile(restartWatchdogPath, buildRestartWatchdogScript(), "utf8");

  const child = spawn(
    getWindowsPowerShellPath(),
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", restartWatchdogPath],
    {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        QUESTARR_INSTALL_REQUEST: installRequestPath,
        QUESTARR_INSTALL_DIR: getInstallDir(),
      },
    }
  );
  child.unref();

  return restartWatchdogPath;
}

export async function installUpdate(request: UpdateRequest = {}): Promise<UpdateInstallResult> {
  if (process.platform !== "win32") {
    throw new Error("Silent updates are only supported on Windows installer builds.");
  }

  const download = await resolveInstallerForInstall(request);
  const resolvedInstallerPath = path.resolve(download.installerPath);
  const resolvedUpdateDir = path.resolve(getUpdateDir());
  if (!isPathInside(resolvedUpdateDir, resolvedInstallerPath)) {
    throw new Error("Refusing to run an installer outside the Questarr updates directory.");
  }

  const args = getSilentInstallerArgs();
  const installRequestPath = await writeInstallRequest(download, args);
  const restartWatchdogPath = await startRestartWatchdog(installRequestPath);

  return {
    started: true,
    installerPath: resolvedInstallerPath,
    command: resolvedInstallerPath,
    args,
    installRequestPath,
    restartWatchdogPath,
    message:
      "Questarr started a silent installer watchdog. The service will stop during upgrade and be verified after setup completes.",
  };
}
