import type { Express, NextFunction, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage.js";
import { igdbClient } from "./igdb.js";
import { db } from "./db.js";
import { sql } from "drizzle-orm";
import {
  insertGameSchema,
  insertGameDownloadSchema,
  updateGameStatusSchema,
  updateGameHiddenSchema,
  updateGameMonitoredSchema,
  updateGameUserRatingSchema,
  insertIndexerSchema,
  insertDownloaderSchema,
  insertNotificationSchema,
  updateUserSettingsSchema,
  updateReleaseProfileSchema,
  insertCustomFormatSchema,
  updateCustomFormatSchema,
  updatePasswordSchema,
  insertRssFeedSchema,
  insertReleaseBlacklistSchema,
  claimDownloadRequestSchema,
  type Config,
  type Game,
  type Indexer,
  type Downloader,
} from "../shared/schema.js";
import { torznabClient } from "./torznab.js";
import { newznabClient } from "./newznab.js";
import { rssService } from "./rss.js";
import { DownloaderManager } from "./downloaders.js";
import { z } from "zod";
import { routesLogger } from "./logger.js";
import {
  igdbRateLimiter,
  sensitiveEndpointLimiter,
  authRateLimiter,
  validateRequest,
  sanitizeSearchQuery,
  sanitizeGameId,
  sanitizeDownloadId,
  sanitizeIgdbId,
  sanitizeGameStatus,
  sanitizeGameData,
  sanitizeIndexerData,
  sanitizeIndexerUpdateData,
  sanitizeDownloaderData,
  sanitizeDownloaderUpdateData,
  sanitizeDownloaderDownloadData,
  sanitizeIndexerSearchQuery,
} from "./middleware.js";
import { config as appConfig } from "./config.js";
import { configLoader } from "./config-loader.js";
import { prowlarrClient } from "./prowlarr.js";
import { isSafeUrl, safeFetch } from "./ssrf.js";
import { hashPassword, comparePassword, generateToken, authenticateToken } from "./auth.js";
import { hltbClient } from "./hltb.js";
import { nexusmodsClient } from "./nexusmods.js";
import multer from "multer";
import path from "path";
import fs from "fs";
import os from "os";
import crypto from "crypto";
import {
  clearAuthCookies,
  csrfProtection,
  isPathInside,
  redactSecretText,
  setAuthCookies,
} from "./security.js";

// Configure multer for memory storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
});
import { searchAllIndexers, filterBlacklistedReleases } from "./search.js";
import {
  xrelClient,
  DEFAULT_XREL_BASE,
  ALLOWED_XREL_DOMAINS,
  type XrelReleaseListItem,
} from "./xrel.js";
import {
  normalizeTitle,
  cleanReleaseName,
  releaseMatchesGame,
  parseReleaseMetadata,
  matchesPlatformFilter,
} from "../shared/title-utils.js";
import { categorizeDownload } from "../shared/download-categorizer.js";
import {
  DEFAULT_CUSTOM_FORMATS,
  DEFAULT_RELEASE_PROFILE,
  classifyReleaseTitleMatch,
  evaluateRelease,
} from "../shared/release-profiles.js";
import archiver from "archiver";
import helmet from "helmet";
import { steamRoutes } from "./steam-routes.js";
import { pcgamingwikiRouter } from "./pcgamingwiki-router.js";
import { checkForUpdate, downloadUpdate, installUpdate } from "./updater.js";
import { getInstalledVersion } from "./version.js";
import { startArchiveExtraction } from "./extraction.js";
import {
  checkDownloadStatus,
  checkGameUpdates,
  checkSteamWishlist,
  checkXrelReleases,
} from "./cron.js";

// Cache-Control header values for IGDB discovery endpoints
const CC_IGDB_GAME_LIST = "public, max-age=3600, stale-while-revalidate=600";
const CC_IGDB_METADATA = "public, max-age=86400, stale-while-revalidate=3600";
const SEARCH_RESULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

type SearchResponsePayload = {
  items: unknown[];
  total: number;
  offset: number;
  blacklistedCount?: number;
  diagnostics: Record<string, unknown>;
  errors?: string[];
  cache?: {
    hit: boolean;
    cachedAt?: string;
    expiresAt?: string;
  };
};

const updateRequestSchema = z.object({
  channel: z.enum(["stable", "prerelease"]).optional(),
  tagName: z.string().trim().min(1).max(128).optional(),
});

function getDataDir(): string {
  return path.resolve(process.env.QUESTARR_DATA_DIR || path.join(process.cwd(), "data"));
}

function getBackupDir(): string {
  return path.join(getDataDir(), "backups");
}

function getSafeFileBrowserRoots(): string[] {
  const roots = [
    process.env.QUESTARR_FILE_BROWSER_ROOT,
    getDataDir(),
    process.env.QUESTARR_INSTALL_DIR,
  ]
    .filter((root): root is string => !!root && root.trim().length > 0)
    .map((root) => path.resolve(root));
  return Array.from(new Set(roots));
}

async function isPathInSafeFileBrowserRoots(candidatePath: string): Promise<boolean> {
  const resolvedCandidate = path.resolve(candidatePath);
  for (const root of getSafeFileBrowserRoots()) {
    try {
      const realRoot = await fs.promises.realpath(root);
      if (isPathInside(realRoot, resolvedCandidate)) return true;
    } catch {
      if (isPathInside(root, resolvedCandidate)) return true;
    }
  }
  return false;
}

function redactIndexer(indexer: Indexer) {
  return {
    ...indexer,
    apiKey: undefined,
    apiKeyConfigured: Boolean(indexer.apiKey),
  };
}

function redactDownloader(downloader: Downloader) {
  return {
    ...downloader,
    password: undefined,
    passwordConfigured: Boolean(downloader.password),
  };
}

function redactDownloaders(downloaders: Downloader[]) {
  return downloaders.map(redactDownloader);
}

const PUBLIC_API_ROUTES = new Set([
  "GET /auth/status",
  "POST /auth/setup",
  "POST /auth/setup/check-igdb",
  "POST /auth/login",
  "GET /health",
  "GET /version",
  "GET /ready",
]);

function isPublicApiRequest(req: Request): boolean {
  if (req.method === "OPTIONS") return true;
  return PUBLIC_API_ROUTES.has(`${req.method.toUpperCase()} ${req.path}`);
}

function requireAuthenticationForApi(req: Request, res: Response, next: NextFunction) {
  if (isPublicApiRequest(req)) {
    next();
    return;
  }

  authenticateToken(req, res, next);
}

async function getPublicSetupStatus() {
  let igdbConfigured = appConfig.igdb.isConfigured;
  let igdbSource: "env" | "database" | undefined = igdbConfigured ? "env" : undefined;

  try {
    const dbClientId = await storage.getSystemConfig("igdb.clientId");
    const dbClientSecret = await storage.getSystemConfig("igdb.clientSecret");

    if (dbClientId && dbClientSecret) {
      igdbConfigured = true;
      igdbSource = "database";
    }
  } catch (error) {
    routesLogger.warn({ error }, "Failed to read IGDB setup status");
  }

  return {
    igdb: {
      configured: igdbConfigured,
      source: igdbSource,
    },
  };
}

async function getFirstRunProviderStatus() {
  const readEnabledIndexers =
    typeof storage.getEnabledIndexers === "function"
      ? storage.getEnabledIndexers()
      : Promise.resolve([]);
  const readEnabledDownloaders =
    typeof storage.getEnabledDownloaders === "function"
      ? storage.getEnabledDownloaders()
      : Promise.resolve([]);

  const [indexersResult, downloadersResult] = await Promise.allSettled([
    readEnabledIndexers,
    readEnabledDownloaders,
  ]);

  if (indexersResult.status === "rejected") {
    routesLogger.warn(
      { error: indexersResult.reason },
      "Failed to read indexer setup status during first-run check"
    );
  }

  if (downloadersResult.status === "rejected") {
    routesLogger.warn(
      { error: downloadersResult.reason },
      "Failed to read downloader setup status during first-run check"
    );
  }

  const indexerCount = indexersResult.status === "fulfilled" ? indexersResult.value.length : 0;
  const downloaderCount =
    downloadersResult.status === "fulfilled" ? downloadersResult.value.length : 0;

  return {
    indexers: {
      configured: indexerCount > 0,
      count: indexerCount,
      status: indexersResult.status === "fulfilled" ? "ok" : "unknown",
    },
    downloaders: {
      configured: downloaderCount > 0,
      count: downloaderCount,
      status: downloadersResult.status === "fulfilled" ? "ok" : "unknown",
    },
  };
}

const storageCache = {
  data: null as unknown,
  expiry: 0,
  ttl: 30 * 1000, // 30 seconds in milliseconds
};

const XREL_SCORING_CACHE_TTL_MS = 10 * 60 * 1000;
const xrelScoringCache = new Map<
  string,
  {
    expiresAt: number;
    value: Promise<{
      trustedTitles: string[];
      searchTitles: string[];
      releaseMatches: Array<{ title: string; trusted: boolean; nukeReason?: string }>;
      error?: string;
    }>;
  }
>();

function xrelReleaseMatchesGame(release: XrelReleaseListItem, gameTitle: string): boolean {
  const dirnameMatch = classifyReleaseTitleMatch(release.dirname, gameTitle);
  if (dirnameMatch === "exact" || dirnameMatch === "contains") return true;
  if (dirnameMatch === "ambiguous-title") return false;

  const extTitle = release.ext_info?.title;
  if (!extTitle) return false;
  const extInfoMatch = classifyReleaseTitleMatch(extTitle, gameTitle);
  return extInfoMatch === "exact" || extInfoMatch === "contains";
}

function xrelReleaseIsNuked(release: XrelReleaseListItem): boolean {
  return Boolean(
    release.nukeReason?.trim() ||
    release.flags?.nuke_rls ||
    release.flags?.nuked ||
    release.flags?.is_nuked
  );
}

function xrelNukeReasonAllowsTrust(release: XrelReleaseListItem): boolean {
  const reason = release.nukeReason?.trim();
  if (!reason) return false;
  return /\bmislabeled[.\s_-]*early[.\s_-]*access\b/i.test(reason);
}

function xrelReleaseCanBeTrusted(release: XrelReleaseListItem): boolean {
  return !xrelReleaseIsNuked(release) || xrelNukeReasonAllowsTrust(release);
}

function uniqueXrelReleaseMatches(
  releases: XrelReleaseListItem[],
  gameTitle: string,
  preferredPlatform: string | null | undefined
): Array<{ title: string; trusted: boolean; nukeReason?: string }> {
  const seen = new Set<string>();
  const matches: Array<{
    title: string;
    trusted: boolean;
    nukeReason?: string;
    time: number;
    categoryPriority: number;
  }> = [];

  for (const release of releases) {
    if (!release.dirname) continue;
    if (!xrelReleaseMatchesGame(release, gameTitle)) continue;
    if (preferredPlatform) {
      const metadata = parseReleaseMetadata(release.dirname);
      if (!matchesPlatformFilter(metadata.platform, preferredPlatform)) continue;
    }

    const normalized = normalizeTitle(release.dirname);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    const { category: releaseCategory } = categorizeDownload(release.dirname);
    matches.push({
      title: release.dirname,
      trusted: xrelReleaseCanBeTrusted(release),
      time: release.time,
      categoryPriority:
        releaseCategory === "main"
          ? 0
          : releaseCategory === "update"
            ? 1
            : releaseCategory === "dlc"
              ? 2
              : 3,
      ...(release.nukeReason?.trim() ? { nukeReason: release.nukeReason.trim() } : {}),
    });
  }

  return matches
    .sort((a, b) => a.categoryPriority - b.categoryPriority || b.time - a.time)
    .map(({ title, trusted, nukeReason }) => ({
      title,
      trusted,
      ...(nukeReason ? { nukeReason } : {}),
    }));
}

async function getXrelTrustedReleaseTitlesForScoring(
  query: string,
  baseUrl: string,
  preferredPlatform: string | null | undefined
): Promise<{
  trustedTitles: string[];
  searchTitles: string[];
  releaseMatches: Array<{ title: string; trusted: boolean; nukeReason?: string }>;
  error?: string;
}> {
  const trimmed = query.trim();
  if (!trimmed) return { trustedTitles: [], searchTitles: [], releaseMatches: [] };

  const cacheKey = `${baseUrl}|${normalizeTitle(trimmed)}|${preferredPlatform ?? "any"}`;
  const now = Date.now();
  const cached = xrelScoringCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.value;

  const value = xrelClient
    .searchReleases(trimmed, { scene: true, p2p: true, limit: 100, baseUrl })
    .then((releases) => {
      const releaseMatches = uniqueXrelReleaseMatches(releases, trimmed, preferredPlatform);
      return {
        trustedTitles: releaseMatches
          .filter((release) => release.trusted)
          .map((release) => release.title),
        searchTitles: releaseMatches.map((release) => release.title),
        releaseMatches,
      };
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown xREL lookup error";
      routesLogger.warn({ error, query: trimmed }, "xREL PreDB scoring lookup failed");
      return { trustedTitles: [], searchTitles: [], releaseMatches: [], error: message };
    });

  xrelScoringCache.set(cacheKey, { expiresAt: now + XREL_SCORING_CACHE_TTL_MS, value });
  return value;
}

function downloadStatusToActivityEventType(status: string): string {
  if (status === "completed") return "completed";
  if (status === "failed" || status === "error") return "failed";
  if (status === "paused") return "paused";
  return "grabbed";
}

function resolveDatabasePath(): string {
  const configured = process.env.SQLITE_DB_PATH || appConfig.database.url;
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

const systemTaskHandlers: Record<string, () => Promise<void>> = {
  "check-download-status": checkDownloadStatus,
  "refresh-xrel": checkXrelReleases,
  "sync-steam-wishlist": checkSteamWishlist,
  "refresh-game-updates": checkGameUpdates,
  "refresh-rss": () => rssService.refreshFeeds(),
};

// Helper to parse category query param which might be string, array, or comma-separated
export function parseCategories(input: unknown): string[] | undefined {
  if (!input) return undefined;

  // If array, flatten and filter
  if (Array.isArray(input)) {
    return input.map(String).filter((c) => c.trim().length > 0);
  }

  // If string, split by comma
  if (typeof input === "string") {
    return input
      .split(",")
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
  }

  return undefined;
}

function searchCacheKey({
  userId,
  gameId,
  query,
  expectedSize,
}: {
  userId: string;
  gameId: string;
  query: string;
  expectedSize?: number;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        version: 1,
        userId,
        gameId,
        query: normalizeTitle(query),
        expectedSize: expectedSize ?? null,
      })
    )
    .digest("hex");
}

function isRefreshRequested(value: unknown): boolean {
  return typeof value === "string" && ["1", "true", "yes"].includes(value.toLowerCase());
}

function isNewznabIndexer(indexer: Pick<Indexer, "protocol">): boolean {
  return indexer.protocol === "newznab";
}

async function runAggregatedIndexerSearch({
  query,
  gameId,
  userId,
  categories,
  limit,
  offset,
  expectedSize,
  refresh,
  allowCache,
}: {
  query: string;
  gameId?: string;
  userId?: string;
  categories?: string[];
  limit: number;
  offset: number;
  expectedSize?: number;
  refresh: boolean;
  allowCache: boolean;
}): Promise<SearchResponsePayload> {
  const normalizedExpectedSize =
    expectedSize != null && Number.isFinite(expectedSize) && expectedSize > 0
      ? expectedSize
      : undefined;
  const game = gameId ? await storage.getGame(gameId) : undefined;
  const userOwnsGame = !!game && !!userId && game.userId === userId;
  const searchTitle = userOwnsGame ? game.title : query.trim();
  const canUseCache =
    allowCache &&
    userOwnsGame &&
    !!userId &&
    !!gameId &&
    categories === undefined &&
    offset === 0 &&
    limit === 50;
  const cacheKey =
    canUseCache && userId && gameId
      ? searchCacheKey({ userId, gameId, query, expectedSize: normalizedExpectedSize })
      : undefined;

  if (cacheKey && refresh) {
    await storage.deleteSearchResultCache(cacheKey);
  }

  if (cacheKey && !refresh) {
    const cached = await storage.getFreshSearchResultCache(cacheKey);
    if (cached) {
      return {
        ...(JSON.parse(cached.responseJson) as SearchResponsePayload),
        cache: {
          hit: true,
          cachedAt: cached.cachedAt.toISOString(),
          expiresAt: cached.expiresAt.toISOString(),
        },
      };
    }
  }

  const [releaseProfile, customFormats] = userId
    ? await Promise.all([
        storage.getDefaultReleaseProfile?.(userId) ?? DEFAULT_RELEASE_PROFILE,
        storage.getCustomFormats?.(userId) ?? DEFAULT_CUSTOM_FORMATS,
      ])
    : [DEFAULT_RELEASE_PROFILE, DEFAULT_CUSTOM_FORMATS];
  const xrelBaseUrl =
    (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
    process.env.XREL_API_BASE ||
    DEFAULT_XREL_BASE;
  const xrelTrust = await getXrelTrustedReleaseTitlesForScoring(
    searchTitle,
    xrelBaseUrl,
    releaseProfile.preferredPlatform
  );

  const { items, total, errors, diagnostics } = await searchAllIndexers({
    query: query.trim(),
    gameTitle: searchTitle,
    category: categories,
    categoryWasExplicit: categories !== undefined,
    limit,
    offset,
    expectedSize: normalizedExpectedSize,
    xrelTrustedReleaseTitles: xrelTrust.trustedTitles,
    xrelSearchReleaseTitles: xrelTrust.searchTitles,
    xrelReleaseMatches: xrelTrust.releaseMatches,
    releaseProfile,
    customFormats,
  });

  let filteredItems = items;
  let blacklistedCount = 0;
  if (gameId && userId && game && game.userId === userId) {
    const [blacklisted, userSettings] = await Promise.all([
      storage.getReleaseBlacklistSet(gameId),
      storage.getUserSettings(userId),
    ]);
    filteredItems = filterBlacklistedReleases(items, blacklisted);
    blacklistedCount = items.length - filteredItems.length;

    const isCanonicalSearch = normalizeTitle(query.trim()) === normalizeTitle(game.title);
    if (isCanonicalSearch) {
      const preferredPlatform = userSettings?.preferredPlatform ?? null;
      const platformFiltered = preferredPlatform
        ? filteredItems.filter((item) => {
            const { platform } = parseReleaseMetadata(item.title);
            return matchesPlatformFilter(platform, preferredPlatform);
          })
        : filteredItems;
      const acceptedItems = platformFiltered.filter(
        (item) => item.releaseDecision?.accepted ?? true
      );
      storage
        .updateGameSearchResultsAvailable(game.id, acceptedItems.length > 0)
        .catch((err) => routesLogger.warn({ err }, "Failed to update searchResultsAvailable"));
    }
  }

  const payload: SearchResponsePayload = {
    items: filteredItems,
    total,
    offset,
    ...(blacklistedCount > 0 ? { blacklistedCount } : {}),
    diagnostics: {
      ...diagnostics,
      totalBeforeBlacklist: total,
      blacklistedCount,
      xrelTrustedReleaseCount: xrelTrust.trustedTitles.length,
      xrelCandidateReleaseCount: xrelTrust.searchTitles.length,
      ...(xrelTrust.error ? { xrelError: xrelTrust.error } : {}),
    },
    errors: errors.length > 0 ? errors : undefined,
    ...(cacheKey
      ? {
          cache: {
            hit: false,
          },
        }
      : {}),
  };

  if (cacheKey && userId && gameId) {
    const cachedAt = new Date();
    const expiresAt = new Date(cachedAt.getTime() + SEARCH_RESULT_CACHE_TTL_MS);
    await storage.setSearchResultCache({
      cacheKey,
      userId,
      gameId,
      query,
      expectedSize: normalizedExpectedSize ?? null,
      responseJson: JSON.stringify({ ...payload, cache: undefined }),
      cachedAt,
      expiresAt,
    });
    payload.cache = {
      hit: false,
      cachedAt: cachedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
  }

  return payload;
}

function testIndexerConnection(indexer: Indexer) {
  return isNewznabIndexer(indexer)
    ? newznabClient.testConnection(indexer)
    : torznabClient.testConnection(indexer);
}

function getIndexerCategories(indexer: Indexer) {
  return isNewznabIndexer(indexer)
    ? newznabClient.getCategories(indexer)
    : torznabClient.getCategories(indexer);
}

type XrelReleaseWithLibraryMatch = XrelReleaseListItem & {
  libraryStatus?: string;
  gameId?: string;
  isWanted?: boolean;
  matchCandidate?: unknown;
};

async function decorateXrelReleasesForUser(
  releases: XrelReleaseListItem[],
  userId: string,
  options: { wantedOnly?: boolean; includeIgdbCandidates?: boolean } = {}
): Promise<XrelReleaseWithLibraryMatch[]> {
  const userGames = await storage.getUserGames(userId);
  const wantedGames = userGames.filter((g) => g.status === "wanted");
  const wantedGamesLookup = wantedGames.map((g) => {
    const norm = normalizeTitle(g.title);
    return {
      game: g,
      normalized: norm,
      regex:
        norm.length >= 5
          ? new RegExp(`\\b${norm.replace(/[.*+?^${}()|[\\]/g, "\\$&")}\\b`, "i")
          : null,
      words: norm.split(" ").filter((w: string) => w.length > 2),
    };
  });

  const gamesMap = new Map<string, Game>();
  wantedGamesLookup.forEach((gl) => gamesMap.set(gl.normalized, gl.game));

  const candidatesToMatch = new Set<string>();
  const listWithMatches = releases.map((rel) => {
    const relExtTitleNorm = rel.ext_info?.title ? normalizeTitle(rel.ext_info.title) : null;
    const relDirCleaned = cleanReleaseName(rel.dirname);
    const relDirNorm = normalizeTitle(relDirCleaned);

    let matchedGame: Game | undefined;

    if (relExtTitleNorm && gamesMap.has(relExtTitleNorm)) {
      matchedGame = gamesMap.get(relExtTitleNorm);
    } else if (gamesMap.has(relDirNorm)) {
      matchedGame = gamesMap.get(relDirNorm);
    }

    if (!matchedGame) {
      const relDirLower = rel.dirname.toLowerCase().replace(/[._-]/g, " ");
      const relExtRegex =
        relExtTitleNorm && relExtTitleNorm.length >= 5
          ? new RegExp(`\\b${relExtTitleNorm.replace(/[.*+?^${}()|[\\]/g, "\\$&")}\\b`, "i")
          : null;

      const found = wantedGamesLookup.find((gl) => {
        if (relExtTitleNorm) {
          if (gl.regex && gl.regex.test(relExtTitleNorm)) return true;
          if (relExtRegex && relExtRegex.test(gl.normalized)) return true;
        }
        if (gl.regex && gl.regex.test(relDirNorm)) return true;
        if (gl.words.length > 0 && gl.words.every((word: string) => relDirLower.includes(word)))
          return true;
        return false;
      });
      matchedGame = found?.game;
    }

    if (!matchedGame && options.includeIgdbCandidates && !options.wantedOnly) {
      const title = cleanReleaseName(rel.dirname);
      if (title.length > 2) {
        candidatesToMatch.add(title);
      }
    }

    return {
      ...rel,
      libraryStatus: matchedGame?.status,
      gameId: matchedGame?.id,
      isWanted: matchedGame?.status === "wanted",
    };
  });

  const visibleList = options.wantedOnly
    ? listWithMatches.filter((item) => item.isWanted)
    : listWithMatches;

  if (!options.includeIgdbCandidates || options.wantedOnly) {
    return visibleList;
  }

  const igdbMatches = await igdbClient.batchSearchGames(Array.from(candidatesToMatch));
  if (igdbMatches.size > 0) {
    routesLogger.debug(
      {
        count: igdbMatches.size,
        matches: Array.from(igdbMatches.entries()).map(([k, v]) => `${k} => ${v?.name}`),
      },
      "IGDB Matches found"
    );
  }

  return visibleList.map((item) => {
    if (item.libraryStatus) return item;

    const title = cleanReleaseName(item.dirname);
    const match = igdbMatches.get(title);
    if (!match) return item;

    return {
      ...item,
      matchCandidate: igdbClient.formatGameData(match),
    };
  });
}

// Helper function for aggregated indexer search
async function handleAggregatedIndexerSearch(req: Request, res: Response) {
  try {
    const { query, category, cat } = req.query;
    // Use validated values from middleware (already converted to integers by .toInt())
    const limit = (req.query.limit as unknown as number) || 50;
    const offset = (req.query.offset as unknown as number) || 0;
    const expectedSize =
      typeof req.query.expectedSize === "string" ? Number(req.query.expectedSize) : undefined;

    const categories = parseCategories(category || cat);
    const refresh = isRefreshRequested(req.query.refresh);

    routesLogger.info(
      { query, categories, limit, offset, expectedSize, refresh },
      "Handling aggregated indexer search request"
    );

    if (!query || typeof query !== "string") {
      return res.status(400).json({ error: "Search query required" });
    }

    const payload = await runAggregatedIndexerSearch({
      query: query.trim(),
      gameId: req.query.gameId as string | undefined,
      userId: req.user?.id,
      categories,
      limit,
      offset,
      expectedSize,
      refresh,
      allowCache: true,
    });

    res.json(payload);
  } catch (error) {
    console.error("Error searching indexers:", error);
    res.status(500).json({ error: "Failed to search indexers" });
  }
}

/**
 * Validates and sanitizes pagination parameters from query string.
 * @param query - The query parameters object
 * @returns Validated limit and offset values
 */
function validatePaginationParams(query: { limit?: string; offset?: string }): {
  limit: number;
  offset: number;
} {
  const limit = Math.min(Math.max(1, parseInt(query.limit as string) || 20), 100);
  const offset = Math.max(0, parseInt(query.offset as string) || 0);
  return { limit, offset };
}

export async function registerRoutes(app: Express): Promise<Server> {
  // 🛡️ Sentinel: Add security headers with Helmet
  // Configured to allow Vite/React (unsafe-inline/eval) in dev, and IGDB images everywhere
  const scriptSrc = ["'self'"];
  const connectSrc = ["'self'", "https://raw.githubusercontent.com", "https://api.github.com"];

  if (!appConfig.server.isProduction) {
    scriptSrc.push("'unsafe-inline'", "'unsafe-eval'");
    connectSrc.push("ws:", "wss:");
  }

  const isSslEnabled = appConfig.ssl.enabled && !!appConfig.ssl.certPath && !!appConfig.ssl.keyPath;

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...(helmet.contentSecurityPolicy.getDefaultDirectives() as Record<
            string,
            Iterable<string> | null
          >),
          "script-src": scriptSrc,
          "img-src": [
            "'self'",
            "data:",
            "https://images.igdb.com",
            "https://staticdelivery.nexusmods.com",
          ],
          "connect-src": connectSrc,
          "upgrade-insecure-requests": isSslEnabled ? [] : null,
        },
      },
      hsts: isSslEnabled,
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    })
  );

  app.use("/api", requireAuthenticationForApi);
  app.use("/api", csrfProtection);

  // Use Steam Routes
  app.use(steamRoutes);
  // Use PCGamingWiki Routes
  app.use(pcgamingwikiRouter);

  // Auth Routes
  app.get("/api/auth/status", async (_req, res) => {
    try {
      const userCount = await storage.countUsers();
      const publicSetupStatus = await getPublicSetupStatus();
      const firstRunProviders = userCount === 0 ? await getFirstRunProviderStatus() : undefined;
      res.json({
        hasUsers: userCount > 0,
        ...publicSetupStatus,
        ...(firstRunProviders ? { firstRunProviders } : {}),
      });
    } catch (error) {
      routesLogger.error({ error }, "Failed to check setup status");
      res.status(500).json({ error: "Failed to check setup status" });
    }
  });

  app.post("/api/auth/setup", async (req, res) => {
    try {
      // Atomic setup check and creation
      const userCount = await storage.countUsers();
      if (userCount > 0) {
        return res.status(403).json({ error: "Setup already completed" });
      }

      const { username, password, igdbClientId, igdbClientSecret } = req.body;

      // Validate input
      if (!username || !password) {
        return res.status(400).json({ error: "Username and password required" });
      }

      if (typeof username !== "string" || typeof password !== "string") {
        return res.status(400).json({ error: "Username and password must be strings" });
      }

      const trimmedUsername = username.trim();
      const trimmedPassword = password.trim();

      if (trimmedUsername.length < 3) {
        return res.status(400).json({ error: "Username must be at least 3 characters" });
      }

      if (trimmedPassword.length < 6) {
        return res.status(400).json({ error: "Password must be at least 6 characters" });
      }

      if (trimmedUsername.length > 50) {
        return res.status(400).json({ error: "Username must be at most 50 characters" });
      }

      // Create first user
      // Create first user atomically
      const passwordHash = await hashPassword(trimmedPassword);

      let user;
      try {
        user = await storage.registerSetupUser({ username: trimmedUsername, passwordHash });
      } catch (error) {
        if (error instanceof Error && error.message === "Setup already completed") {
          return res.status(403).json({ error: "Setup already completed" });
        }
        throw error;
      }

      const token = await generateToken(user);

      // Save IGDB creds if provided
      if (igdbClientId && igdbClientSecret) {
        if (
          typeof igdbClientId === "string" &&
          typeof igdbClientSecret === "string" &&
          igdbClientId.trim().length > 0 &&
          igdbClientSecret.trim().length > 0
        ) {
          await storage.setSystemConfig("igdb.clientId", igdbClientId.trim());
          await storage.setSystemConfig("igdb.clientSecret", igdbClientSecret.trim());
          routesLogger.info("IGDB credentials saved during setup");
        }
      }

      routesLogger.info({ username: trimmedUsername }, "Initial setup completed");
      setAuthCookies(req, res, token);
      res.json({ user: { id: user.id, username: user.username } });
    } catch (error) {
      routesLogger.error(
        {
          error,
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        },
        "Setup failed"
      );
      res.status(500).json({ error: "Setup failed. Please try again." });
    }
  });

  app.post("/api/auth/setup/check-igdb", async (req, res) => {
    try {
      const userCount = await storage.countUsers();
      if (userCount > 0) {
        return res.status(403).json({ error: "Setup already completed" });
      }

      const { igdbClientId, igdbClientSecret } = req.body ?? {};
      if (
        typeof igdbClientId !== "string" ||
        typeof igdbClientSecret !== "string" ||
        igdbClientId.trim().length === 0 ||
        igdbClientSecret.trim().length === 0
      ) {
        return res.status(400).json({ error: "IGDB Client ID and Client Secret are required" });
      }

      const body = new URLSearchParams({
        client_id: igdbClientId.trim(),
        client_secret: igdbClientSecret.trim(),
        grant_type: "client_credentials",
      });

      const response = await fetch("https://id.twitch.tv/oauth2/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      });

      if (!response.ok) {
        return res.json({
          success: false,
          message: `IGDB rejected the credentials (${response.status})`,
        });
      }

      res.json({ success: true, message: "Connection OK" });
    } catch (error) {
      routesLogger.warn({ error }, "IGDB first-run connection check failed");
      res.json({
        success: false,
        message: "Unable to reach IGDB right now",
      });
    }
  });

  app.post("/api/auth/login", authRateLimiter, async (req, res) => {
    const { username, password } = req.body;

    if (typeof username !== "string" || typeof password !== "string") {
      return res
        .status(400)
        .json({ error: "Username and password are required and must be strings" });
    }

    const trimmedUsername = username.trim();
    const trimmedPassword = password.trim();
    const user = await storage.getUserByUsername(trimmedUsername);

    // Backward-compatible check: try the raw password first (for accounts created before
    // trimming was introduced), then fall back to the trimmed value.
    let passwordMatches = false;
    if (user) {
      passwordMatches = await comparePassword(password, user.passwordHash);
      if (!passwordMatches && trimmedPassword !== password) {
        passwordMatches = await comparePassword(trimmedPassword, user.passwordHash);
      }
    }

    if (!user || !passwordMatches) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    // Auto-migrate orphan games to this user on login
    // This handles the transition from single-user to multi-user
    await storage.assignOrphanGamesToUser(user.id);

    const token = await generateToken(user);
    setAuthCookies(req, res, token);
    res.json({ user: { id: user.id, username: user.username } });
  });

  app.get("/api/auth/me", authenticateToken, (req, res) => {
    const user = req.user!;
    res.json({ id: user.id, username: user.username, steamId64: user.steamId64 });
  });

  app.post("/api/auth/logout", authenticateToken, (req, res) => {
    clearAuthCookies(req, res);
    res.json({ success: true });
  });

  app.patch("/api/auth/password", authenticateToken, sensitiveEndpointLimiter, async (req, res) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userId = (req as any).user.id;
      const { currentPassword, newPassword } = updatePasswordSchema.parse(req.body);

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      if (!(await comparePassword(currentPassword, user.passwordHash))) {
        return res.status(401).json({ error: "Incorrect current password" });
      }

      const newPasswordHash = await hashPassword(newPassword);
      await storage.updateUserPassword(userId, newPasswordHash);

      routesLogger.info({ userId }, "User password updated");
      res.json({ success: true, message: "Password updated successfully" });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid password data", details: error.errors });
      }
      routesLogger.error({ error }, "Failed to update password");
      res.status(500).json({ error: "Failed to update password" });
    }
  });

  // Health check endpoint
  app.get("/api/health", async (req, res) => {
    // 🛡️ Sentinel: Harden health check endpoint.
    // This liveness probe only confirms the server is responsive.
    // For readiness checks (e.g., database connectivity), use the /api/ready endpoint.
    res.status(200).json({ status: "ok" });
  });

  app.get("/api/version", async (_req, res) => {
    const version = await getInstalledVersion();
    res.json({
      version,
      currentTag: version === "unknown" || version === "0.0.0" ? version : `v${version}`,
    });
  });

  app.get("/api/system/status", authenticateToken, async (_req, res) => {
    try {
      const packageVersion = await getInstalledVersion();
      const xrelBaseUrl =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;

      res.json({
        version: packageVersion,
        currentTag: packageVersion === "unknown" ? "unknown" : `v${packageVersion}`,
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        os: {
          type: os.type(),
          release: os.release(),
          hostname: os.hostname(),
        },
        uptimeSeconds: Math.floor(process.uptime()),
        pid: process.pid,
        databasePath: appConfig.database.url,
        dataDirectory: path.dirname(path.resolve(appConfig.database.url)),
        environment: appConfig.server.nodeEnv,
        port: appConfig.server.port,
        xrelApiBase: xrelBaseUrl,
      });
    } catch (error) {
      routesLogger.error({ error }, "Failed to get system status");
      res.status(500).json({ error: "Failed to get system status" });
    }
  });

  app.get("/api/system/health", authenticateToken, async (req, res) => {
    try {
      const userId = req.user!.id;
      const [settings, enabledIndexers, enabledDownloaders, defaultProfile] = await Promise.all([
        storage.getUserSettings(userId),
        storage.getEnabledIndexers(),
        storage.getEnabledDownloaders(),
        storage.getDefaultReleaseProfile(userId).catch(() => null),
      ]);

      const igdbClientId =
        (await storage.getSystemConfig("igdb.clientId")) || appConfig.igdb.clientId;
      const igdbClientSecret =
        (await storage.getSystemConfig("igdb.clientSecret")) || appConfig.igdb.clientSecret;
      const xrelBaseUrl =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;
      const hasUsenetIndexer = enabledIndexers.some((indexer) => indexer.protocol === "newznab");
      const hasUsenetDownloader = enabledDownloaders.some((downloader) =>
        ["sabnzbd", "nzbget"].includes(downloader.type)
      );

      const checks = [
        {
          id: "igdb-config",
          level: igdbClientId && igdbClientSecret ? "ok" : "error",
          message:
            igdbClientId && igdbClientSecret
              ? "IGDB credentials are configured."
              : "IGDB credentials are missing.",
        },
        {
          id: "usenet-indexer",
          level: hasUsenetIndexer ? "ok" : "warning",
          message: hasUsenetIndexer
            ? "At least one Usenet indexer is enabled."
            : "No enabled Usenet indexer is configured.",
        },
        {
          id: "usenet-downloader",
          level: hasUsenetDownloader ? "ok" : "warning",
          message: hasUsenetDownloader
            ? "At least one Usenet downloader is enabled."
            : "No enabled SABnzbd or NZBGet downloader is configured.",
        },
        {
          id: "release-profile",
          level: defaultProfile ? "ok" : "error",
          message: defaultProfile
            ? "Default release profile is available."
            : "Default release profile is missing.",
        },
        {
          id: "automation-disabled",
          level: settings?.autoSearchEnabled || settings?.autoDownloadEnabled ? "warning" : "ok",
          message:
            settings?.autoSearchEnabled || settings?.autoDownloadEnabled
              ? "Automation settings are enabled in storage but are forced off by policy."
              : "Auto-search and auto-download are disabled for the Usenet-stable release.",
        },
        {
          id: "xrel-config",
          level: xrelBaseUrl ? "ok" : "warning",
          message: xrelBaseUrl
            ? "xREL PreDB lookup is configured for release-name discovery."
            : "xREL PreDB lookup is not configured.",
        },
      ];

      res.json({
        status: checks.some((check) => check.level === "error")
          ? "error"
          : checks.some((check) => check.level === "warning")
            ? "warning"
            : "ok",
        checks,
      });
    } catch (error) {
      routesLogger.error({ error }, "Failed to get system health");
      res.status(500).json({ error: "Failed to get system health" });
    }
  });

  app.get("/api/system/tasks", authenticateToken, async (_req, res) => {
    const tasks = [
      {
        name: "check-download-status",
        title: "Refresh Download Status",
        description: "Poll enabled downloaders and update linked Questarr downloads.",
      },
      {
        name: "refresh-xrel",
        title: "Refresh xREL Matches",
        description: "Check xREL PreDB for wanted games and trusted release-name signals.",
      },
      {
        name: "sync-steam-wishlist",
        title: "Sync Steam Wishlist",
        description: "Refresh Steam wishlist entries for configured users.",
      },
      {
        name: "refresh-game-updates",
        title: "Refresh Game Updates",
        description: "Refresh IGDB status for wanted games.",
      },
      {
        name: "refresh-rss",
        title: "Refresh RSS",
        description: "Refresh enabled RSS feeds.",
      },
    ];

    res.json({ items: tasks, total: tasks.length });
  });

  app.post("/api/system/tasks/:name/run", authenticateToken, async (req, res) => {
    const task = systemTaskHandlers[req.params.name];
    if (!task) return res.status(404).json({ error: "Task not found" });

    const startedAt = Date.now();
    try {
      await task();
      res.json({
        name: req.params.name,
        success: true,
        startedAt: new Date(startedAt).toISOString(),
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      routesLogger.error({ error, task: req.params.name }, "System task failed");
      res.status(500).json({
        name: req.params.name,
        success: false,
        startedAt: new Date(startedAt).toISOString(),
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : "Task failed",
      });
    }
  });

  app.get("/api/system/logs", authenticateToken, async (req, res) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
      const logPath = path.resolve(process.cwd(), "server.log");
      if (!fs.existsSync(logPath)) {
        return res.json({ items: [], total: 0, logPath });
      }

      const raw = await fs.promises.readFile(logPath, "utf8");
      const lines = raw.split(/\r?\n/).filter(Boolean).slice(-limit).map(redactSecretText);
      res.json({
        items: lines.map((line, index) => ({ id: index, line })),
        total: lines.length,
        logPath,
      });
    } catch (error) {
      routesLogger.error({ error }, "Failed to read system logs");
      res.status(500).json({ error: "Failed to read system logs" });
    }
  });

  app.get("/api/system/backups", authenticateToken, async (_req, res) => {
    try {
      const backupDir = getBackupDir();
      if (!fs.existsSync(backupDir)) {
        return res.json({ items: [], total: 0, backupDirConfigured: true });
      }

      const entries = await fs.promises.readdir(backupDir, { withFileTypes: true });
      const items = await Promise.all(
        entries
          .filter((entry) => entry.isFile() && entry.name.endsWith(".zip"))
          .map(async (entry) => {
            const fullPath = path.join(backupDir, entry.name);
            const stat = await fs.promises.stat(fullPath);
            return {
              name: entry.name,
              size: stat.size,
              createdAt: stat.birthtime,
            };
          })
      );

      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      res.json({ items, total: items.length, backupDirConfigured: true });
    } catch (error) {
      routesLogger.error({ error }, "Failed to list backups");
      res.status(500).json({ error: "Failed to list backups" });
    }
  });

  app.post(
    "/api/system/backups",
    authenticateToken,
    sensitiveEndpointLimiter,
    async (_req, res) => {
      try {
        const backupDir = getBackupDir();
        await fs.promises.mkdir(backupDir, { recursive: true });

        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        const backupPath = path.join(backupDir, `questarr-backup-${timestamp}.zip`);
        const databasePath = resolveDatabasePath();
        const output = fs.createWriteStream(backupPath);
        const archive = archiver("zip", { zlib: { level: 9 } });

        const archiveDone = new Promise<void>((resolve, reject) => {
          output.on("close", resolve);
          output.on("error", reject);
          archive.on("error", reject);
        });

        archive.pipe(output);
        if (fs.existsSync(databasePath)) {
          archive.file(databasePath, { name: path.basename(databasePath) });
        }
        archive.append(
          JSON.stringify(
            {
              createdAt: new Date().toISOString(),
              version: await getInstalledVersion(),
              databasePath,
            },
            null,
            2
          ),
          { name: "questarr-backup-manifest.json" }
        );
        await archive.finalize();
        await archiveDone;

        const stat = await fs.promises.stat(backupPath);
        res.status(201).json({
          name: path.basename(backupPath),
          size: stat.size,
          createdAt: stat.birthtime,
        });
      } catch (error) {
        routesLogger.error({ error }, "Failed to create backup");
        res.status(500).json({ error: "Failed to create backup" });
      }
    }
  );

  app.get("/api/system/updates", authenticateToken, async (req, res) => {
    try {
      const parsed = updateRequestSchema.parse({
        channel: req.query.channel,
        tagName: req.query.tagName,
      });
      const result = await checkForUpdate(parsed);
      res.json(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid update request", details: error.errors });
      }

      routesLogger.error({ error }, "Failed to check for updates");
      res.status(500).json({ error: "Failed to check for updates" });
    }
  });

  app.post(
    "/api/system/updates/download",
    authenticateToken,
    sensitiveEndpointLimiter,
    async (req, res) => {
      try {
        const parsed = updateRequestSchema.parse(req.body ?? {});
        const result = await downloadUpdate(parsed);
        res.json(result);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid update request", details: error.errors });
        }

        routesLogger.error({ error }, "Failed to download update");
        res.status(500).json({
          error: error instanceof Error ? error.message : "Failed to download update",
        });
      }
    }
  );

  app.post(
    "/api/system/updates/install",
    authenticateToken,
    sensitiveEndpointLimiter,
    async (req, res) => {
      try {
        const parsed = updateRequestSchema.parse(req.body ?? {});
        const result = await installUpdate(parsed);
        res.json(result);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid update request", details: error.errors });
        }

        const message =
          error instanceof Error ? error.message : "Failed to start the silent installer";
        routesLogger.error({ error }, "Failed to start silent update");
        res
          .status(message.includes("only supported on Windows") ? 409 : 500)
          .json({ error: message });
      }
    }
  );

  // SSL Settings - Get
  app.get("/api/settings/ssl", authenticateToken, async (req, res) => {
    try {
      const sslConfig = configLoader.getSslConfig();

      let certInfo = undefined;
      if (sslConfig.certPath) {
        try {
          const { getCertInfo } = await import("./ssl.js");
          const info = await getCertInfo(sslConfig.certPath);
          if (info.valid) {
            certInfo = {
              subject: info.subject,
              issuer: info.issuer,
              validFrom: info.validFrom,
              validTo: info.validTo,
              selfSigned: info.selfSigned,
            };
          }
        } catch (error) {
          routesLogger.warn({ error }, "Failed to get certificate info");
        }
      }

      res.json({ ...sslConfig, certInfo });
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch SSL settings");
      res.status(500).json({ error: "Failed to fetch SSL settings" });
    }
  });

  // SSL Settings - Update
  app.patch("/api/settings/ssl", authenticateToken, sensitiveEndpointLimiter, async (req, res) => {
    try {
      const { enabled, port, certPath, keyPath, redirectHttp } = req.body;

      // Basic validation
      if (typeof enabled !== "boolean")
        return res.status(400).json({ error: "Invalid 'enabled' value" });
      if (typeof port !== "number") return res.status(400).json({ error: "Invalid 'port' value" });

      // Security check for file paths
      if (certPath || keyPath) {
        if (certPath && !(await isPathInSafeFileBrowserRoots(certPath))) {
          return res.status(403).json({ error: "Access to cert path is not allowed" });
        }
        if (keyPath && !(await isPathInSafeFileBrowserRoots(keyPath))) {
          return res.status(403).json({ error: "Access to key path is not allowed" });
        }
      }

      // Validate if enabling SSL
      if (enabled) {
        if (certPath && keyPath) {
          const { validateCertFiles } = await import("./ssl.js"); // Dynamic import to avoid circular deps if any
          const { valid, error } = await validateCertFiles(certPath, keyPath);
          if (!valid) {
            return res.status(400).json({ error: `Invalid SSL configuration: ${error}` });
          }
        } else {
          // If enabling but paths not provided in body, check if they exist in current config or are being set?
          // Actually, if they are undefined in body, we might be keeping existing ones.
          // But simpler to just require them if they are changing.
          // If they are missing in body, let's look up current config
          const current = configLoader.getSslConfig();
          const effectiveCert = certPath || current.certPath;
          const effectiveKey = keyPath || current.keyPath;

          if (!effectiveCert || !effectiveKey) {
            return res
              .status(400)
              .json({ error: "Certificate and key paths are required to enable SSL" });
          }

          const { validateCertFiles } = await import("./ssl.js");
          const { valid, error } = await validateCertFiles(effectiveCert, effectiveKey);
          if (!valid) {
            return res.status(400).json({ error: `Invalid SSL configuration: ${error}` });
          }
        }
      }

      await configLoader.saveConfig({
        ssl: {
          enabled,
          port,
          certPath,
          keyPath,
          redirectHttp,
        },
      });

      routesLogger.info("SSL settings updated");
      res.json({ success: true, message: "SSL settings updated. Restart required." });
    } catch (error) {
      routesLogger.error({ error }, "Failed to update SSL settings");
      res.status(500).json({ error: "Failed to update SSL settings" });
    }
  });

  // Generate Self-Signed Cert
  app.post(
    "/api/settings/ssl/generate",
    authenticateToken,
    sensitiveEndpointLimiter,
    async (req, res) => {
      try {
        const { generateSelfSignedCert } = await import("./ssl.js");
        const { certPath, keyPath } = await generateSelfSignedCert();

        // Automatically update config to use these
        const currentSsl = configLoader.getSslConfig();
        await configLoader.saveConfig({
          ssl: {
            ...currentSsl,
            certPath,
            keyPath,
          },
        });

        routesLogger.info("Generated self-signed certificate");
        res.json({ success: true, message: "Certificate generated", certPath, keyPath });
      } catch (error) {
        routesLogger.error({ error }, "Failed to generate certificate");
        res.status(500).json({ error: "Failed to generate certificate" });
      }
    }
  );

  // Upload Certificate and Key
  app.post(
    "/api/settings/ssl/upload",
    authenticateToken,
    sensitiveEndpointLimiter,
    upload.fields([
      { name: "cert", maxCount: 1 },
      { name: "key", maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const files = req.files as { [fieldname: string]: Express.Multer.File[] };
        const certFile = files["cert"]?.[0];
        const keyFile = files["key"]?.[0];

        if (!certFile || !keyFile) {
          return res
            .status(400)
            .json({ error: "Both certificate and private key files are required" });
        }

        const { ensureSslDir } = await import("./ssl.js");
        await ensureSslDir();

        const sslDir = path.join(configLoader.getConfigDir(), "ssl");
        const certPath = path.join(sslDir, "uploaded.crt");
        const keyPath = path.join(sslDir, "uploaded.key");

        // Simple validation: Check if they look like PEM files
        const certContent = certFile.buffer.toString("utf8");
        const keyContent = keyFile.buffer.toString("utf8");

        if (!certContent.includes("BEGIN CERTIFICATE")) {
          return res.status(400).json({ error: "Invalid certificate file format (PEM expected)" });
        }
        if (!keyContent.includes("PRIVATE KEY")) {
          return res.status(400).json({ error: "Invalid private key file format (PEM expected)" });
        }

        await fs.promises.writeFile(certPath, certContent);
        await fs.promises.writeFile(keyPath, keyContent);

        // Validate the uploaded files specifically
        const { validateCertFiles } = await import("./ssl.js");
        const { valid, error } = await validateCertFiles(certPath, keyPath);

        if (!valid) {
          // Cleanup invalid files
          await fs.promises.unlink(certPath).catch(() => {});
          await fs.promises.unlink(keyPath).catch(() => {});
          return res.status(400).json({ error: `Uploaded certificate/key are invalid: ${error}` });
        }

        // Update config to use uploaded files
        const currentSsl = configLoader.getSslConfig();
        await configLoader.saveConfig({
          ssl: {
            ...currentSsl,
            certPath,
            keyPath,
          },
        });

        routesLogger.info("Uploaded SSL certificate and key");
        res.json({
          success: true,
          message: "Certificate uploaded successfully",
          certPath,
          keyPath,
        });
      } catch (error) {
        routesLogger.error({ error }, "Failed to upload certificate");
        res.status(500).json({ error: "Failed to upload certificate" });
      }
    }
  );

  // File System Browser
  app.get(
    "/api/system/filesystem",
    authenticateToken,
    sensitiveEndpointLimiter,
    async (req, res) => {
      try {
        const rawPath = req.query.path;
        const rawRoot = req.query.root;
        const roots = getSafeFileBrowserRoots();
        const rootIndex =
          typeof rawRoot === "string" && /^\d+$/.test(rawRoot) ? Number.parseInt(rawRoot, 10) : 0;
        const rootPath = roots[rootIndex] ?? roots[0];
        let realRoot: string;
        try {
          realRoot = await fs.promises.realpath(rootPath);
        } catch (error) {
          const fsError = error as NodeJS.ErrnoException;
          if (fsError.code === "ENOENT") {
            realRoot = path.resolve(rootPath);
          } else {
            throw error;
          }
        }

        let queryPath: string;
        if (rawPath == null) {
          queryPath = ".";
        } else if (typeof rawPath === "string") {
          queryPath = rawPath;
        } else if (Array.isArray(rawPath) && typeof rawPath[0] === "string") {
          queryPath = rawPath[0];
        } else {
          return res.status(400).json({ error: "Invalid path parameter" });
        }

        if (queryPath.includes("\0")) {
          return res.status(403).json({ error: "Access to this path is not allowed" });
        }
        if (path.isAbsolute(queryPath)) {
          return res.status(403).json({ error: "Access to this path is not allowed" });
        }

        const resolvedPath = path.resolve(realRoot, queryPath);
        if (!isPathInside(realRoot, resolvedPath)) {
          return res.status(403).json({ error: "Access to this path is not allowed" });
        }

        // Resolve any symbolic links
        let currentPath: string;
        try {
          currentPath = await fs.promises.realpath(resolvedPath);
        } catch (error) {
          const fsError = error as NodeJS.ErrnoException;
          if (fsError.code === "ENOENT") {
            return res.status(404).json({ error: "Path not found" });
          }
          throw error;
        }

        if (!isPathInside(realRoot, currentPath)) {
          return res.status(403).json({ error: "Access to this path is not allowed" });
        }

        // Basic security check: ensure path exists
        if (!fs.existsSync(currentPath)) {
          return res.status(404).json({ error: "Path not found" });
        }

        const stats = await fs.promises.stat(currentPath);
        if (!stats.isDirectory()) {
          return res.status(400).json({ error: "Path is not a directory" });
        }

        const entries = await fs.promises.readdir(currentPath, { withFileTypes: true });

        const files = await Promise.all(
          entries.map(async (entry) => {
            const fullPath = path.join(currentPath, entry.name);
            let isDirectory = entry.isDirectory();
            // Handle symbolic links
            if (entry.isSymbolicLink()) {
              try {
                const stat = await fs.promises.stat(fullPath);
                isDirectory = stat.isDirectory();
              } catch {
                isDirectory = false; // Broken link or permission denied
              }
            }

            const relativePath = path.relative(realRoot, fullPath);

            return {
              name: entry.name,
              path: relativePath,
              isDirectory,
              size: 0,
            };
          })
        );

        // Sort directories first
        files.sort((a, b) => {
          if (a.isDirectory === b.isDirectory) {
            return a.name.localeCompare(b.name);
          }
          return a.isDirectory ? -1 : 1;
        });
        const parentPath = path.dirname(currentPath);
        const parentRelativePath = path.relative(realRoot, parentPath);

        const parent =
          currentPath !== realRoot && isPathInside(realRoot, parentPath)
            ? {
                name: "..",
                path: parentRelativePath,
                isDirectory: true,
                size: 0,
              }
            : null;
        const currentRelativePath = path.relative(realRoot, currentPath);

        res.json({
          path: currentRelativePath,
          parent,
          root: { index: rootIndex, path: realRoot },
          roots: roots.map((root, index) => ({ index, path: root })),
          files,
        });
      } catch (error) {
        routesLogger.error({ error }, "Failed to list directory");
        res.status(500).json({ error: "Failed to list directory" });
      }
    }
  );

  // Configuration endpoint - read-only access to key settings
  app.get("/api/config", sensitiveEndpointLimiter, async (req, res) => {
    try {
      // 🛡️ Sentinel: Harden config endpoint to prevent information disclosure.
      // Only expose boolean flags indicating if services are configured, not
      // sensitive details like database URLs or partial API keys.
      // clientId is intentionally omitted here; use the authenticated
      // GET /api/settings/igdb endpoint to retrieve it.
      let isConfigured = false;
      let source: "env" | "database" | undefined;

      // Check database first (takes precedence)
      const dbClientId = await storage.getSystemConfig("igdb.clientId");
      const dbClientSecret = await storage.getSystemConfig("igdb.clientSecret");

      if (dbClientId && dbClientSecret) {
        isConfigured = true;
        source = "database";
      } else if (appConfig.igdb.isConfigured) {
        // Fallback to environment variables
        isConfigured = true;
        source = "env";
      }

      const xrelApiBase =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;

      const config: Config = {
        igdb: {
          configured: isConfigured,
          source,
        },
        xrel: { apiBase: xrelApiBase },
      };
      res.json(config);
    } catch (error) {
      routesLogger.error({ error }, "error fetching config");
      res.status(500).json({ error: "Failed to fetch configuration" });
    }
  });

  // Sync indexers from Prowlarr
  app.post("/api/indexers/prowlarr/sync", sensitiveEndpointLimiter, async (req, res, next) => {
    try {
      const { url, apiKey } = req.body;

      if (!url || !apiKey) {
        return res.status(400).json({ error: "URL and API Key are required" });
      }

      if (!(await isSafeUrl(url))) {
        return res.status(400).json({ error: "Invalid or unsafe URL" });
      }

      const indexers = await prowlarrClient.getIndexers(url, apiKey);

      const results = await storage.syncIndexers(indexers);

      res.json({
        success: true,
        message: `Synced indexers from Prowlarr: ${results.added} added, ${results.updated} updated`,
        results,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/ready", async (req, res) => {
    let isHealthy = true;

    // Check database connectivity
    try {
      await db.get(sql`SELECT 1`);
    } catch (error) {
      routesLogger.error({ error }, "database health check failed");
      isHealthy = false;
    }

    // Check IGDB API connectivity
    try {
      // Try to get popular games with a minimal limit to test connectivity
      await igdbClient.getPopularGames(1);
    } catch (error) {
      routesLogger.error({ error }, "igdb health check failed");
      isHealthy = false;
    }

    if (isHealthy) {
      res.status(200).json({ status: "ok" });
    } else {
      res.status(503).json({ status: "error" });
    }
  });

  // Game collection routes

  // Get all games in collection
  app.get("/api/games", async (req, res) => {
    try {
      const { search, includeHidden, status } = req.query;

      const userId = req.user!.id;
      const showHidden = includeHidden === "true";

      let games;
      if (search && typeof search === "string" && search.trim()) {
        games = await storage.searchUserGames(userId, search.trim(), showHidden);
      } else {
        let statuses: string[] | undefined;
        if (status) {
          const statusValues = Array.isArray(status) ? status : [status];
          statuses = statusValues
            .flatMap((s) => String(s).split(","))
            .map((s) => s.trim())
            .filter((s) => s.length > 0);
          if (statuses.length === 0) {
            statuses = undefined;
          }
        }

        games = await storage.getUserGames(userId, showHidden, statuses);
      }

      res.json(games);
    } catch (error) {
      routesLogger.error({ error }, "error fetching games");
      res.status(500).json({ error: "Failed to fetch games" });
    }
  });

  // Get games by status
  app.get("/api/games/status/:status", async (req, res) => {
    try {
      const { status } = req.params;
      const { includeHidden } = req.query;

      const userId = req.user!.id;
      const showHidden = includeHidden === "true";

      const games = await storage.getUserGamesByStatus(userId, status, showHidden);
      res.json(games);
    } catch (error) {
      routesLogger.error({ error }, "error fetching games by status");
      res.status(500).json({ error: "Failed to fetch games" });
    }
  });

  // Search user's collection
  app.get(
    "/api/games/search",
    sanitizeSearchQuery,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { q, includeHidden } = req.query;

        const userId = req.user!.id;
        const showHidden = includeHidden === "true";

        if (!q || typeof q !== "string") {
          return res.status(400).json({ error: "Search query required" });
        }
        const games = await storage.searchUserGames(userId, q, showHidden);
        res.json(games);
      } catch (error) {
        routesLogger.error({ error }, "error searching games");
        res.status(500).json({ error: "Failed to search games" });
      }
    }
  );

  // Add game to collection
  app.post(
    "/api/games",
    sensitiveEndpointLimiter,
    sanitizeGameData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        routesLogger.debug({ body: req.body }, "received game data");

        const userId = req.user!.id;
        const gameData = insertGameSchema.parse({ ...req.body, userId });

        const userGames = await storage.getUserGames(userId, true); // Check against all games including hidden
        const existingGame = userGames.find((g) =>
          gameData.igdbId != null
            ? g.igdbId === gameData.igdbId
            : g.title.toLowerCase() === gameData.title.toLowerCase()
        );

        if (existingGame) {
          return res.status(409).json({ error: "Game already in collection", game: existingGame });
        }

        // Always generate new UUID - never trust client-provided IDs
        const game = await storage.addGame(gameData);
        res.status(201).json(game);
      } catch (error) {
        if (error instanceof z.ZodError) {
          routesLogger.warn({ errors: error.errors }, "validation error");
          return res.status(400).json({ error: "Invalid game data", details: error.errors });
        }
        routesLogger.error({ error }, "error adding game");
        res.status(500).json({ error: "Failed to add game" });
      }
    }
  );

  // Update game status
  app.patch(
    "/api/games/:id/status",
    sensitiveEndpointLimiter,
    sanitizeGameId,
    sanitizeGameStatus,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const statusUpdate = updateGameStatusSchema.parse(req.body);

        const updatedGame = await storage.updateGameStatus(id, statusUpdate);
        if (!updatedGame) {
          return res.status(404).json({ error: "Game not found" });
        }

        res.json(updatedGame);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid status data", details: error.errors });
        }
        routesLogger.error({ error }, "error updating game status");
        res.status(500).json({ error: "Failed to update game status" });
      }
    }
  );

  // Update game visibility (hidden status)
  app.patch(
    "/api/games/:id/hidden",
    sensitiveEndpointLimiter,
    sanitizeGameId,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const { hidden } = updateGameHiddenSchema.parse(req.body);

        const updatedGame = await storage.updateGameHidden(id, hidden);
        if (!updatedGame) {
          return res.status(404).json({ error: "Game not found" });
        }

        res.json(updatedGame);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid hidden data", details: error.errors });
        }
        routesLogger.error({ error }, "error updating game visibility");
        res.status(500).json({ error: "Failed to update game visibility" });
      }
    }
  );

  // Toggle whether Questarr should auto-search for releases of this game
  app.patch(
    "/api/games/:id/monitored",
    sensitiveEndpointLimiter,
    sanitizeGameId,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const { monitored } = updateGameMonitoredSchema.parse(req.body);

        const updatedGame = await storage.updateGameMonitored(id, monitored);
        if (!updatedGame) {
          return res.status(404).json({ error: "Game not found" });
        }

        res.json(updatedGame);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid monitored data", details: error.errors });
        }
        routesLogger.error({ error }, "error updating game monitored state");
        res.status(500).json({ error: "Failed to update game monitored state" });
      }
    }
  );

  // Update personal user rating (0.5–10 in 0.5 increments, or null to clear)
  app.patch(
    "/api/games/:id/user-rating",
    sensitiveEndpointLimiter,
    sanitizeGameId,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const userId = req.user!.id;
        const { userRating } = updateGameUserRatingSchema.parse(req.body);

        const updatedGame = await storage.updateGameUserRating(id, userId, userRating);
        if (!updatedGame) {
          return res.status(404).json({ error: "Game not found" });
        }

        res.json(updatedGame);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid user rating data", details: error.errors });
        }
        routesLogger.error({ error }, "error updating game user rating");
        res.status(500).json({ error: "Failed to update user rating" });
      }
    }
  );

  // Refresh metadata for all games
  app.post("/api/games/refresh-metadata", igdbRateLimiter, async (req, res) => {
    try {
      const userId = req.user!.id;
      const userGames = await storage.getUserGames(userId, true);

      routesLogger.info({ userId, gameCount: userGames.length }, "starting metadata refresh");

      const igdbIds = userGames
        .map((g) => g.igdbId)
        .filter((id): id is number => id !== null && id !== undefined);

      // Fetch all updated game data from IGDB in parallel/batches
      const igdbGames = igdbIds.length > 0 ? await igdbClient.getGamesByIds(igdbIds) : [];
      const igdbGameMap = new Map(igdbGames.map((g) => [g.id, g]));

      let updatedCount = 0;
      let errorCount = 0;

      // Process updates in batches to avoid overwhelming the database
      const BATCH_SIZE = 50;
      for (let i = 0; i < userGames.length; i += BATCH_SIZE) {
        const chunk = userGames.slice(i, i + BATCH_SIZE);
        const updates: { id: string; data: Partial<Game> }[] = [];

        for (const game of chunk) {
          if (!game.igdbId) continue;

          try {
            const igdbGame = igdbGameMap.get(game.igdbId);
            if (igdbGame) {
              const updatedData = igdbClient.formatGameData(igdbGame);
              updates.push({
                id: game.id,
                data: {
                  publishers: updatedData.publishers as string[],
                  developers: updatedData.developers as string[],
                  summary: updatedData.summary as string,
                  rating: updatedData.rating as number | null,
                  genres: updatedData.genres as string[],
                  platforms: updatedData.platforms as string[],
                  coverUrl: updatedData.coverUrl as string,
                  screenshots: updatedData.screenshots as string[],
                  releaseDate: updatedData.releaseDate as string,
                  earlyAccess: updatedData.earlyAccess as boolean,
                  igdbWebsites: z
                    .array(z.object({ url: z.string(), category: z.number() }))
                    .catch([])
                    .parse(updatedData.igdbWebsites),
                  aggregatedRating: updatedData.aggregatedRating as number | undefined,
                },
              });
            }
          } catch (error) {
            routesLogger.error(
              { gameId: game.id, error },
              "failed to prepare metadata update for game"
            );
            errorCount++;
          }
        }

        if (updates.length > 0) {
          try {
            await storage.updateGamesBatch(updates);
            updatedCount += updates.length;
          } catch (error) {
            routesLogger.error({ error }, "failed to execute batch update");
            errorCount += updates.length;
          }
        }
      }

      routesLogger.info({ userId, updatedCount, errorCount }, "metadata refresh completed");

      res.json({
        success: true,
        message: `Successfully refreshed metadata for ${updatedCount} games.${errorCount > 0 ? ` Failed for ${errorCount} games.` : ""}`,
        updatedCount,
        errorCount,
      });
    } catch (error) {
      routesLogger.error({ error }, "error refreshing metadata");
      res.status(500).json({ error: "Failed to refresh metadata" });
    }
  });

  // Remove game from collection
  app.delete(
    "/api/games/:id",
    sensitiveEndpointLimiter,
    sanitizeGameId,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const success = await storage.removeGame(id);

        if (!success) {
          return res.status(404).json({ error: "Game not found" });
        }

        res.status(204).send();
      } catch (error) {
        routesLogger.error({ error }, "error removing game");
        res.status(500).json({ error: "Failed to remove game" });
      }
    }
  );

  // Get downloads for a specific game
  app.get(
    "/api/games/:id/downloads",
    sanitizeGameId,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const game = await resolveOwnedGame(req.params.id, userId, res);
        if (!game) return;
        const downloads = await storage.getDownloadsByGameId(req.params.id);
        res.json(downloads);
      } catch (error) {
        routesLogger.error({ error }, "error fetching game downloads");
        res.status(500).json({ error: "Failed to fetch game downloads" });
      }
    }
  );

  // ── Release Blacklist routes ──

  /** Resolves a game by id and verifies ownership; sends 404/403 and returns null on failure. */
  async function resolveOwnedGame(
    gameId: string,
    userId: string,
    res: Response
  ): Promise<Awaited<ReturnType<typeof storage.getGame>> | null> {
    const game = await storage.getGame(gameId);
    if (!game) {
      res.status(404).json({ error: "Game not found" });
      return null;
    }
    if (game.userId !== userId) {
      res.status(403).json({ error: "Forbidden" });
      return null;
    }
    return game;
  }

  app.get("/api/activity/queue", authenticateToken, async (_req, res) => {
    try {
      const enabledDownloaders = await storage.getEnabledDownloaders();
      const trackedKeys = await storage.getTrackedDownloadKeys();
      const results = await Promise.all(
        enabledDownloaders.map(async (downloader) => {
          try {
            const downloads = await DownloaderManager.getAllDownloads(downloader);
            return {
              success: true as const,
              data: downloads.map((download) => ({
                ...download,
                downloaderId: downloader.id,
                downloaderName: downloader.name,
                protocol:
                  downloader.type === "sabnzbd" || downloader.type === "nzbget"
                    ? "usenet"
                    : "torrent",
                trackedByQuestarr:
                  trackedKeys.has(`${downloader.id}:${download.id}`) ||
                  trackedKeys.has(`${downloader.id}:${download.id.toLowerCase()}`),
                downloaderCategory: downloader.category ?? undefined,
              })),
            };
          } catch (error) {
            return { success: false as const, downloader, error };
          }
        })
      );

      const queue = results.flatMap((result) => (result.success ? result.data : []));
      const errors = results
        .filter(
          (result): result is { success: false; downloader: Downloader; error: unknown } =>
            !result.success
        )
        .map(({ downloader, error }) => ({
          downloaderId: downloader.id,
          downloaderName: downloader.name,
          error: error instanceof Error ? error.message : "Unknown error",
        }));

      res.json({ items: queue, total: queue.length, errors });
    } catch (error) {
      routesLogger.error({ error }, "error getting activity queue");
      res.status(500).json({ error: "Failed to get activity queue" });
    }
  });

  app.get("/api/activity/history", authenticateToken, async (req, res) => {
    try {
      const games = await storage.getUserGames(req.user!.id, true);
      const downloadsByGame = await Promise.all(
        games.map(async (game) => ({
          game,
          downloads: await storage.getDownloadsByGameId(game.id),
        }))
      );

      const events = downloadsByGame
        .flatMap(({ game, downloads }) =>
          downloads.map((download) => ({
            id: download.id,
            gameId: game.id,
            gameTitle: game.title,
            downloadId: download.downloadHash,
            eventType: downloadStatusToActivityEventType(download.status),
            source: "download-client",
            title: download.downloadTitle,
            message: `${download.downloadTitle} is ${download.status}`,
            releaseTitle: download.downloadTitle,
            indexerName: null,
            downloadClientName: download.downloaderName,
            downloadType: download.downloadType,
            status: download.status,
            createdAt: download.completedAt ?? download.addedAt,
          }))
        )
        .sort(
          (a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
        );

      res.json({ items: events, total: events.length });
    } catch (error) {
      routesLogger.error({ error }, "error getting activity history");
      res.status(500).json({ error: "Failed to get activity history" });
    }
  });

  app.get("/api/activity/blocklist", authenticateToken, async (req, res) => {
    try {
      const entries = await storage.getAllReleaseBlacklists(req.user!.id);
      res.json({ items: entries, total: entries.length });
    } catch (error) {
      routesLogger.error({ error }, "error getting activity blocklist");
      res.status(500).json({ error: "Failed to get activity blocklist" });
    }
  });

  app.post("/api/activity/blocklist", authenticateToken, async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const parsed = insertReleaseBlacklistSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid data", details: parsed.error.issues });
      }
      if (!(await resolveOwnedGame(parsed.data.gameId, userId, res))) return;
      const entry = await storage.addReleaseBlacklist(parsed.data);
      res.status(201).json(entry);
    } catch (error) {
      routesLogger.error({ error }, "error adding activity blocklist entry");
      res.status(500).json({ error: "Failed to add activity blocklist entry" });
    }
  });

  app.delete("/api/activity/blocklist/:id", authenticateToken, async (req, res) => {
    try {
      const entries = await storage.getAllReleaseBlacklists(req.user!.id);
      const entry = entries.find((candidate) => candidate.id === req.params.id);
      if (!entry) return res.status(404).json({ error: "Blocklist entry not found" });

      const deleted = await storage.removeReleaseBlacklist(entry.id, entry.gameId);
      if (!deleted) return res.status(404).json({ error: "Blocklist entry not found" });
      res.status(204).send();
    } catch (error) {
      routesLogger.error({ error }, "error removing activity blocklist entry");
      res.status(500).json({ error: "Failed to remove activity blocklist entry" });
    }
  });

  // Add release to blacklist for a specific game
  app.post(
    "/api/games/:gameId/blacklist",
    authenticateToken,
    async (req: Request, res: Response) => {
      try {
        const { gameId } = req.params;
        const userId = req.user!.id;

        if (!(await resolveOwnedGame(gameId, userId, res))) return;

        const parsed = insertReleaseBlacklistSchema.safeParse({ ...req.body, gameId });
        if (!parsed.success) {
          return res.status(400).json({ error: "Invalid data", details: parsed.error.issues });
        }
        const { releaseTitle } = parsed.data;
        if (!releaseTitle || releaseTitle.length > 500) {
          return res.status(400).json({ error: "releaseTitle required (max 500 chars)" });
        }

        const entry = await storage.addReleaseBlacklist(parsed.data);
        res.status(201).json(entry);
      } catch (error) {
        routesLogger.error({ error }, "error adding to blacklist");
        res.status(500).json({ error: "Failed to add to blacklist" });
      }
    }
  );

  // List blacklisted releases for a game
  app.get(
    "/api/games/:gameId/blacklist",
    authenticateToken,
    async (req: Request, res: Response) => {
      try {
        const { gameId } = req.params;
        const userId = req.user!.id;

        if (!(await resolveOwnedGame(gameId, userId, res))) return;

        const entries = await storage.getReleaseBlacklist(gameId);
        res.json(entries);
      } catch (error) {
        routesLogger.error({ error }, "error listing blacklist");
        res.status(500).json({ error: "Failed to list blacklist" });
      }
    }
  );

  // Remove a blacklist entry
  app.delete(
    "/api/games/:gameId/blacklist/:id",
    authenticateToken,
    async (req: Request, res: Response) => {
      try {
        const { gameId, id } = req.params;
        const userId = req.user!.id;

        if (!(await resolveOwnedGame(gameId, userId, res))) return;

        const deleted = await storage.removeReleaseBlacklist(id, gameId);
        if (!deleted) return res.status(404).json({ error: "Blacklist entry not found" });
        res.status(204).send();
      } catch (error) {
        routesLogger.error({ error }, "error removing from blacklist");
        res.status(500).json({ error: "Failed to remove from blacklist" });
      }
    }
  );

  // List all blacklisted releases across all user's games (for Settings page)
  app.get("/api/blacklist", authenticateToken, async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const entries = await storage.getAllReleaseBlacklists(userId);
      res.json(entries);
    } catch (error) {
      routesLogger.error({ error }, "error listing all blacklists");
      res.status(500).json({ error: "Failed to list blacklists" });
    }
  });

  // IGDB discovery routes

  // Search IGDB for games
  app.get(
    "/api/igdb/search",
    igdbRateLimiter,
    sanitizeSearchQuery,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { q, limit } = req.query;
        if (!q || typeof q !== "string") {
          return res.status(400).json({ error: "Search query required" });
        }

        const limitNum = limit ? parseInt(limit as string) : 20;
        const igdbGames = await igdbClient.searchGames(q, limitNum);
        const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

        res.json(formattedGames);
      } catch (error) {
        routesLogger.error({ error }, "error searching IGDB");
        res.status(500).json({ error: "Failed to search games" });
      }
    }
  );

  // New discover endpoint for personalized recommendations
  app.get("/api/games/discover", igdbRateLimiter, async (req, res) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 20;
      const userId = req.user!.id;

      // Get user's current games for recommendations
      const userGames = await storage.getUserGames(userId, true);

      // Get recommendations from IGDB
      const igdbGames = await igdbClient.getRecommendations(
        userGames.map((g) => ({
          genres: g.genres || undefined,
          platforms: g.platforms || undefined,
          igdbId: g.igdbId ?? undefined,
        })),
        limit
      );
      const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

      res.json(formattedGames);
    } catch (error) {
      routesLogger.error({ error }, "error getting game recommendations");
      res.status(500).json({ error: "Failed to get recommendations" });
    }
  });

  // Get popular games
  app.get("/api/igdb/popular", igdbRateLimiter, async (req, res) => {
    try {
      const { limit } = req.query;
      const limitNum = limit ? parseInt(limit as string) : 20;

      const igdbGames = await igdbClient.getPopularGames(limitNum);
      const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

      res.set("Cache-Control", CC_IGDB_GAME_LIST);
      res.json(formattedGames);
    } catch (error) {
      routesLogger.error({ error }, "error fetching popular games");
      res.status(500).json({ error: "Failed to fetch popular games" });
    }
  });

  // Get recent releases
  app.get("/api/igdb/recent", igdbRateLimiter, async (req, res) => {
    try {
      const { limit } = req.query;
      const limitNum = limit ? parseInt(limit as string) : 20;

      const igdbGames = await igdbClient.getRecentReleases(limitNum);
      const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

      res.set("Cache-Control", CC_IGDB_GAME_LIST);
      res.json(formattedGames);
    } catch (error) {
      routesLogger.error({ error }, "error fetching recent releases");
      res.status(500).json({ error: "Failed to fetch recent releases" });
    }
  });

  // Get upcoming releases
  app.get("/api/igdb/upcoming", igdbRateLimiter, async (req, res) => {
    try {
      const { limit } = req.query;
      const limitNum = limit ? parseInt(limit as string) : 20;

      const igdbGames = await igdbClient.getUpcomingReleases(limitNum);
      const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

      res.set("Cache-Control", CC_IGDB_GAME_LIST);
      res.json(formattedGames);
    } catch (error) {
      routesLogger.error({ error }, "error fetching upcoming releases");
      res.status(500).json({ error: "Failed to fetch upcoming releases" });
    }
  });

  // Get games by genre
  app.get("/api/igdb/genre/:genre", igdbRateLimiter, async (req, res) => {
    try {
      const { genre } = req.params;
      const { limit, offset } = validatePaginationParams(
        req.query as { limit?: string; offset?: string }
      );

      // Basic validation for genre parameter
      if (!genre || genre.length > 100) {
        return res.status(400).json({ error: "Invalid genre parameter" });
      }

      const igdbGames = await igdbClient.getGamesByGenre(genre, limit, offset);
      const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

      res.set("Cache-Control", CC_IGDB_GAME_LIST);
      res.json(formattedGames);
    } catch (error) {
      console.error("Error fetching games by genre:", error);
      res.status(500).json({ error: "Failed to fetch games by genre" });
    }
  });

  // Get games by platform
  app.get("/api/igdb/platform/:platform", igdbRateLimiter, async (req, res) => {
    try {
      const { platform } = req.params;
      const { limit, offset } = validatePaginationParams(
        req.query as { limit?: string; offset?: string }
      );

      // Basic validation for platform parameter
      if (!platform || platform.length > 100) {
        return res.status(400).json({ error: "Invalid platform parameter" });
      }

      const igdbGames = await igdbClient.getGamesByPlatform(platform, limit, offset);
      const formattedGames = igdbGames.map((game) => igdbClient.formatGameData(game));

      res.set("Cache-Control", CC_IGDB_GAME_LIST);
      res.json(formattedGames);
    } catch (error) {
      console.error("Error fetching games by platform:", error);
      res.status(500).json({ error: "Failed to fetch games by platform" });
    }
  });

  // Get available genres (for UI dropdowns/filters)
  app.get("/api/igdb/genres", igdbRateLimiter, async (req, res) => {
    try {
      const genres = await igdbClient.getGenres();
      res.set("Cache-Control", CC_IGDB_METADATA);
      res.json(genres);
    } catch (error) {
      console.error("Error fetching genres:", error);
      res.status(500).json({ error: "Failed to fetch genres" });
    }
  });

  // Get available platforms (for UI dropdowns/filters)
  app.get("/api/igdb/platforms", igdbRateLimiter, async (req, res) => {
    try {
      const platforms = await igdbClient.getPlatforms();
      res.set("Cache-Control", CC_IGDB_METADATA);
      res.json(platforms);
    } catch (error) {
      console.error("Error fetching platforms:", error);
      res.status(500).json({ error: "Failed to fetch platforms" });
    }
  });

  // Get game details by IGDB ID
  app.get(
    "/api/igdb/game/:id",
    igdbRateLimiter,
    sanitizeIgdbId,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const igdbId = parseInt(id);

        if (isNaN(igdbId)) {
          return res.status(400).json({ error: "Invalid game ID" });
        }

        const igdbGame = await igdbClient.getGameById(igdbId);
        if (!igdbGame) {
          return res.status(404).json({ error: "Game not found" });
        }

        const formattedGame = igdbClient.formatGameData(igdbGame);
        res.json(formattedGame);
      } catch (error) {
        routesLogger.error({ error }, "error fetching game details");
        res.status(500).json({ error: "Failed to fetch game details" });
      }
    }
  );

  // Indexer management routes

  // Get all indexers
  app.get("/api/indexers", async (req, res) => {
    try {
      const indexers = await storage.getAllIndexers();
      res.json(indexers.map(redactIndexer));
    } catch (error) {
      routesLogger.error({ error }, "error fetching indexers");
      res.status(500).json({ error: "Failed to fetch indexers" });
    }
  });

  // Get enabled indexers only
  app.get("/api/indexers/enabled", async (req, res) => {
    try {
      const indexers = await storage.getEnabledIndexers();
      res.json(indexers.map(redactIndexer));
    } catch (error) {
      routesLogger.error({ error }, "error fetching enabled indexers");
      res.status(500).json({ error: "Failed to fetch enabled indexers" });
    }
  });

  // Aggregated search across all enabled indexers
  app.get(
    "/api/indexers/search",
    sanitizeIndexerSearchQuery,
    validateRequest,
    handleAggregatedIndexerSearch
  );

  // Get single indexer
  app.get("/api/indexers/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const indexer = await storage.getIndexer(id);
      if (!indexer) {
        return res.status(404).json({ error: "Indexer not found" });
      }
      res.json(redactIndexer(indexer));
    } catch (error) {
      routesLogger.error({ error }, "error fetching indexer");
      res.status(500).json({ error: "Failed to fetch indexer" });
    }
  });

  // Add new indexer
  app.post(
    "/api/indexers",
    sensitiveEndpointLimiter,
    sanitizeIndexerData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const indexerData = insertIndexerSchema.parse(req.body);

        if (!(await isSafeUrl(indexerData.url))) {
          return res.status(400).json({ error: "Invalid or unsafe URL" });
        }

        const indexer = await storage.addIndexer(indexerData);
        res.status(201).json(redactIndexer(indexer));
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid indexer data", details: error.errors });
        }
        routesLogger.error({ error }, "error adding indexer");
        res.status(500).json({ error: "Failed to add indexer" });
      }
    }
  );

  // Update indexer
  app.patch(
    "/api/indexers/:id",
    sensitiveEndpointLimiter,
    sanitizeIndexerUpdateData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const updates = req.body; // Partial updates

        if (updates.url && !(await isSafeUrl(updates.url))) {
          return res.status(400).json({ error: "Invalid or unsafe URL" });
        }

        const indexer = await storage.updateIndexer(id, updates);
        if (!indexer) {
          return res.status(404).json({ error: "Indexer not found" });
        }
        res.json(redactIndexer(indexer));
      } catch (error) {
        routesLogger.error({ error }, "error updating indexer");
        res.status(500).json({ error: "Failed to update indexer" });
      }
    }
  );

  // Delete indexer
  app.delete("/api/indexers/:id", sensitiveEndpointLimiter, async (req, res) => {
    try {
      const { id } = req.params;
      const success = await storage.removeIndexer(id);
      if (!success) {
        return res.status(404).json({ error: "Indexer not found" });
      }
      res.status(204).send();
    } catch (error) {
      routesLogger.error({ error }, "error deleting indexer");
      res.status(500).json({ error: "Failed to delete indexer" });
    }
  });

  // Downloader management routes

  // Get all downloaders
  app.get("/api/downloaders", async (req, res) => {
    try {
      const downloaders = await storage.getAllDownloaders();
      res.json(redactDownloaders(downloaders));
    } catch (error) {
      routesLogger.error({ error }, "error fetching downloaders");
      res.status(500).json({ error: "Failed to fetch downloaders" });
    }
  });

  // Get enabled downloaders only
  app.get("/api/downloaders/enabled", async (req, res) => {
    try {
      const downloaders = await storage.getEnabledDownloaders();
      res.json(redactDownloaders(downloaders));
    } catch (error) {
      routesLogger.error({ error }, "error fetching enabled downloaders");
      res.status(500).json({ error: "Failed to fetch enabled downloaders" });
    }
  });

  // Get free space for all enabled downloaders
  app.get("/api/downloaders/storage", async (req, res) => {
    try {
      if (storageCache.data && Date.now() < storageCache.expiry) {
        return res.json(storageCache.data);
      }

      const enabledDownloaders = await storage.getEnabledDownloaders();
      routesLogger.debug(
        { count: enabledDownloaders.length },
        "fetching storage info for downloaders"
      );
      const storageInfo = await Promise.all(
        enabledDownloaders.map(async (downloader) => {
          try {
            const freeSpace = await DownloaderManager.getFreeSpace(downloader);
            routesLogger.debug({ name: downloader.name, freeSpace }, "retrieved free space");
            return {
              downloaderId: downloader.id,
              downloaderName: downloader.name,
              freeSpace,
            };
          } catch (error) {
            routesLogger.error(
              { downloaderName: downloader.name, error },
              "error getting free space"
            );
            return {
              downloaderId: downloader.id,
              downloaderName: downloader.name,
              freeSpace: 0,
              error: appConfig.server.isProduction
                ? "Internal Server Error"
                : error instanceof Error
                  ? error.message
                  : "Unknown error",
            };
          }
        })
      );

      storageCache.data = storageInfo;
      storageCache.expiry = Date.now() + storageCache.ttl;

      res.json(storageInfo);
    } catch (error) {
      routesLogger.error({ error }, "error getting all storage info");
      res.status(500).json({ error: "Failed to get storage info" });
    }
  });

  // Get single downloader
  app.get("/api/downloaders/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const downloader = await storage.getDownloader(id);
      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }
      res.json(redactDownloader(downloader));
    } catch (error) {
      routesLogger.error({ error }, "error fetching downloader");
      res.status(500).json({ error: "Failed to fetch downloader" });
    }
  });

  // Add new downloader
  app.post(
    "/api/downloaders",
    sensitiveEndpointLimiter,
    sanitizeDownloaderData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const downloaderData = insertDownloaderSchema.parse(req.body);

        if (!(await isSafeUrl(downloaderData.url))) {
          return res.status(400).json({ error: "Invalid or unsafe URL" });
        }

        const downloader = await storage.addDownloader(downloaderData);
        res.status(201).json(redactDownloader(downloader));
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ error: "Invalid downloader data", details: error.errors });
        }
        routesLogger.error({ error }, "error adding downloader");
        res.status(500).json({ error: "Failed to add downloader" });
      }
    }
  );

  // Update downloader
  app.patch(
    "/api/downloaders/:id",
    sensitiveEndpointLimiter,
    sanitizeDownloaderUpdateData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const updates = req.body; // Partial updates

        if (updates.url && !(await isSafeUrl(updates.url))) {
          return res.status(400).json({ error: "Invalid or unsafe URL" });
        }

        const downloader = await storage.updateDownloader(id, updates);
        if (!downloader) {
          return res.status(404).json({ error: "Downloader not found" });
        }
        res.json(redactDownloader(downloader));
      } catch (error) {
        routesLogger.error({ error }, "error updating downloader");
        res.status(500).json({ error: "Failed to update downloader" });
      }
    }
  );

  // Delete downloader
  app.delete("/api/downloaders/:id", sensitiveEndpointLimiter, async (req, res) => {
    try {
      const { id } = req.params;
      const success = await storage.removeDownloader(id);
      if (!success) {
        return res.status(404).json({ error: "Downloader not found" });
      }
      res.status(204).send();
    } catch (error) {
      routesLogger.error({ error }, "error deleting downloader");
      res.status(500).json({ error: "Failed to delete downloader" });
    }
  });

  // Torznab search routes

  // Search for games using configured indexers (alias for /api/indexers/search)
  app.get(
    "/api/search",
    sanitizeIndexerSearchQuery,
    validateRequest,
    handleAggregatedIndexerSearch
  );

  app.post("/api/search/preload", authenticateToken, async (req, res) => {
    const schema = z.object({
      gameIds: z.array(z.string().trim().min(1)).min(1).max(250),
      force: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: "Invalid preload request", details: parsed.error.errors });
    }

    try {
      const uniqueGameIds = Array.from(new Set(parsed.data.gameIds));
      await storage.cleanupExpiredSearchResultCache();

      let searched = 0;
      let cached = 0;
      let skipped = 0;
      let skippedUnreleased = 0;
      let skippedNoXrel = 0;
      const errors: Array<{ gameId: string; title?: string; error: string }> = [];
      const now = Date.now();

      for (const gameId of uniqueGameIds) {
        const game = await storage.getGame(gameId);
        if (!game || game.userId !== req.user!.id || game.hidden) {
          skipped++;
          continue;
        }

        // Skip games whose release date is still in the future. Bulk-searching
        // unreleased games burns the indexer hourly budget for nothing.
        if (game.releaseDate) {
          const releaseTime = new Date(game.releaseDate).getTime();
          if (Number.isFinite(releaseTime) && releaseTime > now) {
            skippedUnreleased++;
            continue;
          }
        }

        // Skip games with no xREL PreDB entries. A released game with zero
        // verified scene/p2p releases on xREL is overwhelmingly unlikely to
        // turn up at a Torznab/Newznab indexer either, and the per-game
        // indexer fan-out is expensive. We actively query xREL rather than
        // inferring from the release date so that recently-released titles
        // with PreDB entries still get searched.
        try {
          const xrelReleases = await xrelClient.searchReleases(game.title, {
            scene: true,
            p2p: true,
            limit: 1,
          });
          if (xrelReleases.length === 0) {
            skippedNoXrel++;
            continue;
          }
        } catch (xrelError) {
          // If xREL is unreachable / rate-limited, don't penalize the user —
          // fall through and run the indexer search anyway.
          routesLogger.warn(
            {
              gameId: game.id,
              title: game.title,
              error: xrelError instanceof Error ? xrelError.message : "Unknown error",
            },
            "xREL preflight failed during search preload, proceeding with indexer search"
          );
        }

        try {
          // Skip games whose cached search results are still fresh (within
          // the 24h TTL) unless the caller forced a refresh. This is the same
          // cache key runAggregatedIndexerSearch uses, so the skip is exact.
          if (!parsed.data.force) {
            const cacheKey = searchCacheKey({
              userId: req.user!.id,
              gameId: game.id,
              query: game.title,
              expectedSize: undefined,
            });
            const fresh = await storage.getFreshSearchResultCache(cacheKey);
            if (fresh) {
              cached++;
              continue;
            }
          }

          const payload = await runAggregatedIndexerSearch({
            query: game.title,
            gameId: game.id,
            userId: req.user!.id,
            categories: undefined,
            limit: 50,
            offset: 0,
            expectedSize: undefined,
            refresh: parsed.data.force,
            allowCache: true,
          });
          if (payload.cache?.hit) cached++;
          else searched++;
        } catch (error) {
          errors.push({
            gameId: game.id,
            title: game.title,
            error: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }

      res.json({
        requested: uniqueGameIds.length,
        searched,
        cached,
        skipped,
        skippedUnreleased,
        skippedNoXrel,
        failed: errors.length,
        errors,
        expiresInHours: 24,
      });
    } catch (error) {
      routesLogger.error({ error }, "error preloading game search results");
      res.status(500).json({ error: "Failed to preload search results" });
    }
  });

  app.get("/api/release-profiles", async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      res.json(await storage.getReleaseProfiles(userId));
    } catch (error) {
      routesLogger.error({ error }, "error fetching release profiles");
      res.status(500).json({ error: "Failed to fetch release profiles" });
    }
  });

  app.patch("/api/release-profiles/:id", async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const updates = updateReleaseProfileSchema.parse(req.body);
      const profile = await storage.updateReleaseProfile(userId, req.params.id, updates);
      if (!profile) return res.status(404).json({ error: "Release profile not found" });
      res.json(profile);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res
          .status(400)
          .json({ error: "Invalid release profile data", details: error.errors });
      }
      routesLogger.error({ error }, "error updating release profile");
      res.status(500).json({ error: "Failed to update release profile" });
    }
  });

  app.get("/api/custom-formats", async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      res.json(await storage.getCustomFormats(userId));
    } catch (error) {
      routesLogger.error({ error }, "error fetching custom formats");
      res.status(500).json({ error: "Failed to fetch custom formats" });
    }
  });

  app.post("/api/custom-formats", async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const format = insertCustomFormatSchema.parse(req.body);
      res.status(201).json(await storage.addCustomFormat(userId, format));
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid custom format data", details: error.errors });
      }
      routesLogger.error({ error }, "error creating custom format");
      res.status(500).json({ error: "Failed to create custom format" });
    }
  });

  app.patch("/api/custom-formats/:id", async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const updates = updateCustomFormatSchema.parse(req.body);
      const format = await storage.updateCustomFormat(userId, req.params.id, updates);
      if (!format) return res.status(404).json({ error: "Custom format not found" });
      res.json(format);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid custom format data", details: error.errors });
      }
      routesLogger.error({ error }, "error updating custom format");
      res.status(500).json({ error: "Failed to update custom format" });
    }
  });

  app.delete("/api/custom-formats/:id", async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const removed = await storage.removeCustomFormat(userId, req.params.id);
      if (!removed) return res.status(404).json({ error: "Custom format not found" });
      res.status(204).send();
    } catch (error) {
      routesLogger.error({ error }, "error deleting custom format");
      res.status(500).json({ error: "Failed to delete custom format" });
    }
  });

  app.post("/api/search/evaluate", async (req, res) => {
    const schema = z.object({
      title: z.string().min(1),
      gameTitle: z.string().min(1),
      category: z.array(z.string()).optional(),
      downloadType: z.enum(["torrent", "usenet"]).default("usenet"),
      size: z.number().optional(),
      seeders: z.number().optional(),
      grabs: z.number().optional(),
      files: z.number().optional(),
      poster: z.string().optional(),
      uploader: z.string().optional(),
      group: z.string().optional(),
      preferredPlatform: z.string().nullable().optional(),
      expectedSize: z.number().positive().optional(),
      xrelTrustedReleaseTitles: z.array(z.string()).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid release evaluation data" });
    }

    const userId = req.user?.id;
    const [profile, formats] = userId
      ? await Promise.all([
          storage.getDefaultReleaseProfile(userId),
          storage.getCustomFormats(userId),
        ])
      : [DEFAULT_RELEASE_PROFILE, DEFAULT_CUSTOM_FORMATS];
    res.json(evaluateRelease(parsed.data, profile, formats));
  });

  // Test indexer connection with provided configuration (doesn't require saving first)
  app.post("/api/indexers/test", async (req, res) => {
    try {
      const {
        name,
        url,
        apiKey,
        protocol,
        enabled,
        priority,
        categories,
        rssEnabled,
        autoSearchEnabled,
      } = req.body;

      if (!url || !apiKey) {
        return res.status(400).json({ error: "URL and API key are required" });
      }

      if (!(await isSafeUrl(url))) {
        return res.status(400).json({ error: "Invalid or unsafe URL" });
      }

      // Create a temporary indexer object for testing
      const tempIndexer: Indexer = {
        id: "test",
        name: name || "Test Connection",
        url,
        apiKey,
        protocol: protocol === "newznab" ? "newznab" : "torznab",
        enabled: enabled ?? true,
        priority: priority ?? 1,
        categories: categories || [],
        rssEnabled: rssEnabled ?? true,
        autoSearchEnabled: autoSearchEnabled ?? true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const result = await testIndexerConnection(tempIndexer);
      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error testing indexer");
      res.status(500).json({
        error: "Failed to test indexer connection",
      });
    }
  });

  // Test existing indexer connection by ID
  app.post("/api/indexers/:id/test", async (req, res) => {
    try {
      const { id } = req.params;
      const indexer = await storage.getIndexer(id);

      if (!indexer) {
        return res.status(404).json({ error: "Indexer not found" });
      }

      const result = await testIndexerConnection(indexer);
      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error testing indexer");
      res.status(500).json({
        error: "Failed to test indexer connection",
      });
    }
  });

  // Get available categories from an indexer
  app.get("/api/indexers/:id/categories", async (req, res) => {
    try {
      const { id } = req.params;
      const indexer = await storage.getIndexer(id);

      if (!indexer) {
        return res.status(404).json({ error: "Indexer not found" });
      }

      const categories = await getIndexerCategories(indexer);
      res.json(categories);
    } catch (error) {
      routesLogger.error({ error }, "error getting categories");
      res.status(500).json({ error: "Failed to get categories" });
    }
  });

  // Search specific indexer
  app.get("/api/indexers/:id/search", async (req, res) => {
    try {
      const { id } = req.params;
      const { query, category, cat, limit = 50, offset = 0 } = req.query;

      if (!query || typeof query !== "string") {
        return res.status(400).json({ error: "Search query required" });
      }

      const indexer = await storage.getIndexer(id);
      if (!indexer) {
        return res.status(404).json({ error: "Indexer not found" });
      }

      const searchParams = {
        query: query.trim(),
        category: parseCategories(category || cat),
        limit: parseInt(limit as string) || 50,
        offset: parseInt(offset as string) || 0,
      };

      if (isNewznabIndexer(indexer)) {
        const items = await newznabClient.search(indexer, searchParams);
        res.json({ items, total: items.length, offset: searchParams.offset });
        return;
      }

      const results = await torznabClient.searchGames(indexer, searchParams);
      res.json(results);
    } catch (error) {
      routesLogger.error({ error }, "error searching specific indexer");
      res.status(500).json({ error: "Failed to search indexer" });
    }
  });

  // Downloader integration routes

  // Test downloader connection with provided configuration (doesn't require saving first)
  app.post("/api/downloaders/test", async (req, res) => {
    try {
      const {
        type,
        url,
        port,
        useSsl,
        urlPath,
        username,
        password,
        downloadPath,
        category,
        label,
        addStopped,
        removeCompleted,
        allowSelfSignedCertificate,
        postImportCategory,
        settings,
      } = req.body;

      if (!type || !url) {
        return res.status(400).json({ error: "Type and URL are required" });
      }

      // Check for SSRF
      if (!(await isSafeUrl(url))) {
        return res.status(400).json({ error: "Invalid or unsafe URL" });
      }

      // Create a temporary downloader object for testing
      const tempDownloader: Downloader = {
        id: "test",
        name: "Test Connection",
        type,
        url,
        port: port || null,
        useSsl: useSsl ?? false,
        urlPath: urlPath || null,
        username: username || null,
        password: password || null,
        enabled: true,
        priority: 1,
        downloadPath: downloadPath || null,
        category: category || null,
        label: label || "Questarr",
        addStopped: addStopped ?? false,
        removeCompleted: removeCompleted ?? false,
        allowSelfSignedCertificate: allowSelfSignedCertificate ?? false,
        postImportCategory: postImportCategory || null,
        settings: settings || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const result = await DownloaderManager.testDownloader(tempDownloader);
      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error testing downloader");
      res.status(500).json({
        error: "Failed to test downloader connection",
      });
    }
  });

  // Test existing downloader connection by ID
  app.post("/api/downloaders/:id/test", async (req, res) => {
    try {
      const { id } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const result = await DownloaderManager.testDownloader(downloader);
      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error testing downloader");
      res.status(500).json({
        error: "Failed to test downloader connection",
      });
    }
  });

  // Add download to downloader
  app.post(
    "/api/downloaders/:id/downloads",
    sensitiveEndpointLimiter,
    sanitizeDownloaderDownloadData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const { url, title, category, downloadPath, priority, downloadType } = req.body;

        if (!url || !title) {
          return res.status(400).json({ error: "URL and title are required" });
        }

        const downloader = await storage.getDownloader(id);
        if (!downloader) {
          return res.status(404).json({ error: "Downloader not found" });
        }

        if (!downloader.enabled) {
          return res.status(400).json({ error: "Downloader is disabled" });
        }

        const result = await DownloaderManager.addDownload(downloader, {
          url,
          title,
          category,
          downloadPath,
          priority,
          downloadType,
        });

        res.json(result);
      } catch (error) {
        routesLogger.error({ error }, "error adding download");
        res.status(500).json({
          error: "Failed to add download",
        });
      }
    }
  );

  // Get all downloads from a downloader
  app.get("/api/downloaders/:id/downloads", async (req, res) => {
    try {
      const { id } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const downloads = await DownloaderManager.getAllDownloads(downloader);
      res.json(downloads);
    } catch (error) {
      routesLogger.error({ error }, "error getting downloads");
      res.status(500).json({ error: "Failed to get downloads" });
    }
  });

  // Get specific download status
  app.get("/api/downloaders/:id/downloads/:downloadId", async (req, res) => {
    try {
      const { id, downloadId } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const download = await DownloaderManager.getDownloadStatus(downloader, downloadId);
      if (!download) {
        return res.status(404).json({ error: "Download not found" });
      }

      res.json(download);
    } catch (error) {
      routesLogger.error({ error }, "error getting download status");
      res.status(500).json({ error: "Failed to get download status" });
    }
  });

  // Get detailed download information (files, trackers, etc.)
  app.get("/api/downloaders/:id/downloads/:downloadId/details", async (req, res) => {
    try {
      const { id, downloadId } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const details = await DownloaderManager.getDownloadDetails(downloader, downloadId);
      if (!details) {
        return res.status(404).json({ error: "Download not found" });
      }

      res.json(details);
    } catch (error) {
      console.error("Error getting download details:", error);
      res.status(500).json({ error: "Failed to get download details" });
    }
  });

  // Start extraction for a completed SABnzbd/NZBGet item that still contains an archive.
  app.post("/api/downloaders/:id/downloads/:downloadId/extract", async (req, res) => {
    try {
      const { id, downloadId } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const download = await DownloaderManager.getDownloadStatus(downloader, downloadId);
      if (!download) {
        return res.status(404).json({ error: "Download not found" });
      }

      if (download.status !== "completed") {
        return res.status(409).json({ error: "Download must be completed before extraction" });
      }

      if (!download.downloadDir) {
        return res.status(409).json({
          error: "Downloader did not provide a completed download folder for extraction",
        });
      }

      const extraction = await startArchiveExtraction(
        `${downloader.type}:${downloader.id}:${download.id}`,
        download.downloadDir
      );

      res.status(extraction.state === "extracting" ? 202 : 200).json({ extraction });
    } catch (error) {
      routesLogger.error({ error }, "error starting download extraction");
      res.status(500).json({ error: "Failed to start extraction" });
    }
  });

  // Pause download
  app.post("/api/downloaders/:id/downloads/:downloadId/pause", async (req, res) => {
    try {
      const { id, downloadId } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const result = await DownloaderManager.pauseDownload(downloader, downloadId);
      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error pausing download");
      res.status(500).json({
        error: "Failed to pause download",
      });
    }
  });

  // Resume download
  app.post("/api/downloaders/:id/downloads/:downloadId/resume", async (req, res) => {
    try {
      const { id, downloadId } = req.params;
      const downloader = await storage.getDownloader(id);

      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const result = await DownloaderManager.resumeDownload(downloader, downloadId);
      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error resuming download");
      res.status(500).json({
        error: "Failed to resume download",
      });
    }
  });

  // Remove download
  app.delete("/api/downloaders/:id/downloads/:downloadId", async (req, res) => {
    try {
      const { id, downloadId } = req.params;
      const { deleteFiles = false } = req.query;

      const downloader = await storage.getDownloader(id);
      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      const result = await DownloaderManager.removeDownload(
        downloader,
        downloadId,
        deleteFiles === "true"
      );

      res.json(result);
    } catch (error) {
      routesLogger.error({ error }, "error removing download");
      res.status(500).json({
        error: "Failed to remove download",
      });
    }
  });

  // Get aggregated downloads from all enabled downloaders
  app.get("/api/downloads", async (req, res) => {
    try {
      const enabledDownloaders = await storage.getEnabledDownloaders();
      const trackedKeys = await storage.getTrackedDownloadKeys();
      const results = await Promise.all(
        enabledDownloaders.map(async (downloader) => {
          try {
            const downloads = await DownloaderManager.getAllDownloads(downloader);
            return {
              success: true as const,
              data: downloads.map((download) => ({
                ...download,
                downloaderId: downloader.id,
                downloaderName: downloader.name,
                trackedByQuestarr:
                  trackedKeys.has(`${downloader.id}:${download.id}`) ||
                  trackedKeys.has(`${downloader.id}:${download.id.toLowerCase()}`),
                downloaderCategory: downloader.category ?? undefined,
              })),
            };
          } catch (error) {
            return {
              success: false as const,
              downloader,
              error,
            };
          }
        })
      );

      const allDownloads = results.flatMap((r) => (r.success ? r.data : []));
      const errors = results
        .filter((r): r is { success: false; downloader: Downloader; error: unknown } => !r.success)
        .map(({ downloader, error }) => {
          const errorMessage = error instanceof Error ? error.message : "Unknown error";
          routesLogger.error({ downloaderName: downloader.name, error }, "error getting downloads");
          return {
            downloaderId: downloader.id,
            downloaderName: downloader.name,
            error: appConfig.server.isProduction ? "Internal Server Error" : errorMessage,
          };
        });

      res.json({
        downloads: allDownloads,
        errors,
      });
    } catch (error) {
      routesLogger.error({ error }, "error getting all downloads");
      res.status(500).json({ error: "Failed to get downloads" });
    }
  });

  app.get("/api/downloads/summary", authenticateToken, async (req, res) => {
    try {
      const summary = await storage.getDownloadSummaryByGame(req.user!.id);
      res.json(summary);
    } catch (error) {
      routesLogger.error({ module: "routes", error }, "Failed to get download summary");
      res.status(500).json({ error: "Failed to get download summary" });
    }
  });

  // Scan all downloads and return those not yet linked to any game, grouped by base title with library matches
  app.get("/api/downloads/scan", authenticateToken, async (req, res) => {
    try {
      const userId = req.user!.id;
      const enabledDownloaders = await storage.getEnabledDownloaders();
      const rawTrackedKeys = await storage.getTrackedDownloadKeys();
      // Normalise to lowercase so case differences in stored vs. live hashes never cause false "untracked" results
      const trackedKeys = new Set(Array.from(rawTrackedKeys).map((k) => k.toLowerCase()));

      // Fetch downloads from all downloaders in parallel
      const allDownloads: Array<{
        downloaderId: string;
        downloaderName: string;
        downloadId: string;
        downloadHash: string;
        downloadTitle: string;
        status: string;
        downloadType: "torrent" | "usenet";
      }> = [];

      await Promise.all(
        enabledDownloaders.map(async (downloader) => {
          try {
            const downloads = await DownloaderManager.getAllDownloads(downloader);
            for (const d of downloads) {
              const key = `${downloader.id}:${d.id.toLowerCase()}`;
              if (!trackedKeys.has(key)) {
                allDownloads.push({
                  downloaderId: downloader.id,
                  downloaderName: downloader.name,
                  downloadId: d.id,
                  downloadHash: d.id.toLowerCase(),
                  downloadTitle: d.name,
                  status: d.status,
                  downloadType: d.downloadType ?? "torrent",
                });
              }
            }
          } catch (error) {
            routesLogger.warn(
              { error, downloaderName: downloader.name },
              "Failed to fetch downloads from downloader during scan, skipping."
            );
          }
        })
      );

      // Categorize and group by normalized base title
      type DownloadScanItem = (typeof allDownloads)[0] & {
        category: string;
        categoryConfidence: number;
      };
      const groupMap = new Map<string, { baseTitle: string; downloads: DownloadScanItem[] }>();

      for (const d of allDownloads) {
        const { category, confidence } = categorizeDownload(d.downloadTitle);
        const baseTitle = normalizeTitle(cleanReleaseName(d.downloadTitle));
        const key = baseTitle || normalizeTitle(d.downloadTitle);

        if (!groupMap.has(key)) {
          groupMap.set(key, { baseTitle: key, downloads: [] });
        }
        groupMap.get(key)!.downloads.push({ ...d, category, categoryConfidence: confidence });
      }

      // Try to match each group against user's library
      const userGames = await storage.getUserGames(userId, false);

      // Pre-calculate cleaned download titles and normalised game titles to avoid
      // redundant string operations inside the O(N×M) matching loop.
      const normalizedGameTitles = userGames.map((game) => ({
        game,
        normTitle: normalizeTitle(game.title),
      }));

      const groups = Array.from(groupMap.values()).map((group) => {
        const cleanedDlTitles = group.downloads.map((d) => cleanReleaseName(d.downloadTitle));

        // Find best library match using any download in the group
        let libraryMatch: { game: (typeof userGames)[0]; confidence: number } | null = null;

        outer: for (const { game } of normalizedGameTitles) {
          for (let i = 0; i < group.downloads.length; i++) {
            if (releaseMatchesGame(cleanedDlTitles[i], game.title)) {
              libraryMatch = { game, confidence: 0.9 };
              break outer;
            }
          }
        }

        return {
          baseTitle: group.baseTitle,
          downloads: group.downloads,
          libraryMatch: libraryMatch
            ? { game: libraryMatch.game, confidence: libraryMatch.confidence }
            : null,
        };
      });

      res.json({ groups });
    } catch (error) {
      routesLogger.error({ error }, "error scanning downloads");
      res.status(500).json({ error: "Failed to scan downloads" });
    }
  });

  // Claim (link) a download client entry to a game in the library
  app.post("/api/downloads/claim", authenticateToken, async (req, res) => {
    try {
      const userId = req.user!.id;

      const parsed = claimDownloadRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.errors });
      }
      const {
        downloaderId,
        downloadHash,
        downloadTitle,
        currentStatus,
        category,
        gameId,
        newGame,
      } = parsed.data;

      if (!gameId && !newGame) {
        return res.status(400).json({ error: "Provide either gameId or newGame" });
      }

      // Prevent duplicate: reject if this download is already linked to any game
      const trackedKeys = await storage.getTrackedDownloadKeys();
      if (trackedKeys.has(`${downloaderId}:${downloadHash.toLowerCase()}`)) {
        return res.status(409).json({ error: "This download is already linked to a game" });
      }

      // Determine download status for gameDownloads record
      const downloadStatus =
        currentStatus === "completed" || currentStatus === "seeding"
          ? "completed"
          : currentStatus === "downloading"
            ? "downloading"
            : currentStatus === "paused"
              ? "paused"
              : "downloading";

      let resolvedGameId: string | undefined = undefined;

      if (gameId) {
        const existing = await storage.getGame(gameId);
        if (!existing || existing.userId !== userId) {
          return res.status(404).json({ error: "Game not found" });
        }
        resolvedGameId = gameId;

        // Update game status if this is the main download
        if (category === "main") {
          const targetStatus = downloadStatus === "completed" ? "owned" : "downloading";
          if (
            (targetStatus === "downloading" && existing.status === "wanted") ||
            (targetStatus === "owned" &&
              (existing.status === "wanted" || existing.status === "downloading"))
          ) {
            await storage.updateGameStatus(existing.id, { status: targetStatus });
          }
        }
      } else {
        // Avoid duplicates: reuse an existing library entry for the same IGDB game
        if (newGame!.igdbId != null) {
          const existing = await storage.getGameByIgdbId(newGame!.igdbId);
          if (existing && existing.userId === userId) {
            resolvedGameId = existing.id;
            if (category === "main") {
              const targetStatus = downloadStatus === "completed" ? "owned" : "downloading";
              if (
                (targetStatus === "downloading" && existing.status === "wanted") ||
                (targetStatus === "owned" &&
                  (existing.status === "wanted" || existing.status === "downloading"))
              ) {
                await storage.updateGameStatus(existing.id, { status: targetStatus });
              }
            }
          }
        }

        if (!resolvedGameId) {
          // Determine initial game status
          const initialGameStatus =
            category === "main"
              ? downloadStatus === "completed"
                ? "owned"
                : "downloading"
              : "wanted";

          const game = await storage.addGame(
            insertGameSchema.parse({
              ...newGame,
              userId,
              status: initialGameStatus,
            })
          );
          resolvedGameId = game.id;
        }
      }

      const downloader = await storage.getDownloader(downloaderId);
      if (!downloader) {
        return res.status(404).json({ error: "Downloader not found" });
      }

      await storage.addGameDownload(
        insertGameDownloadSchema.parse({
          gameId: resolvedGameId!,
          downloaderId,
          downloadHash: downloadHash.toLowerCase(),
          downloadTitle,
          downloadType:
            downloader.type === "sabnzbd" || downloader.type === "nzbget" ? "usenet" : "torrent",
          status: downloadStatus,
        })
      );

      // Clear stale "search results available" flag now that the game has a linked download
      await storage.updateGameSearchResultsAvailable(resolvedGameId, false);

      res.json({ success: true, gameId: resolvedGameId });
    } catch (error) {
      routesLogger.error({ error }, "error claiming download");
      res.status(500).json({ error: "Failed to claim download" });
    }
  });

  // Remove a linked download record from a game
  app.delete(
    "/api/games/:id/downloads/:downloadId",
    sanitizeGameId,
    sanitizeDownloadId,
    validateRequest,
    authenticateToken,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const game = await storage.getGame(req.params.id);
        if (!game || game.userId !== userId) {
          return res.status(404).json({ error: "Game not found" });
        }
        const removed = await storage.removeGameDownload(req.params.downloadId, req.params.id);
        if (!removed) {
          return res.status(404).json({ error: "Download record not found" });
        }
        res.json({ success: true });
      } catch (error) {
        routesLogger.error({ error }, "error removing game download");
        res.status(500).json({ error: "Failed to remove download" });
      }
    }
  );

  // Add download to best available downloader
  app.post(
    "/api/downloads",
    sensitiveEndpointLimiter,
    sanitizeDownloaderDownloadData,
    validateRequest,
    async (req: Request, res: Response) => {
      try {
        const { url, title, category, downloadPath, priority, gameId, downloadType } = req.body;

        if (!url || !title) {
          return res.status(400).json({ error: "URL and title are required" });
        }

        const enabledDownloaders = await storage.getEnabledDownloaders();
        if (enabledDownloaders.length === 0) {
          return res.status(400).json({ error: "No downloaders configured" });
        }

        // Try downloaders by priority order with automatic fallback
        const result = await DownloaderManager.addDownloadWithFallback(enabledDownloaders, {
          url,
          title,
          category,
          downloadPath,
          priority,
          downloadType,
        });

        if (result && result.success === false) {
          // All downloaders failed, return 500 error
          return res.status(500).json(result);
        }

        // If gameId is provided, track this download and update game status
        if (gameId && result.success && result.id && result.downloaderId) {
          try {
            await storage.addGameDownload({
              gameId,
              downloaderId: result.downloaderId,
              downloadHash: result.id,
              downloadTitle: title,
              status: "downloading",
              downloadType: downloadType || "torrent",
            });

            await storage.updateGameStatus(gameId, { status: "downloading" });
            await storage.updateGameSearchResultsAvailable(gameId, false);
          } catch (error) {
            routesLogger.error({ error, gameId }, "Failed to link download to game");
            // We don't fail the whole request since the download was added successfully
          }
        }

        res.json(result);
      } catch (error) {
        routesLogger.error({ error }, "error adding download");
        res.status(500).json({
          error: "Failed to add download",
        });
      }
    }
  );

  // Download bundle of downloads as ZIP
  app.post("/api/downloads/bundle", sensitiveEndpointLimiter, async (req, res) => {
    try {
      const { downloads } = req.body;
      if (!downloads || !Array.isArray(downloads)) {
        return res.status(400).json({ error: "No downloads provided" });
      }

      const archive = archiver("zip", {
        zlib: { level: 9 },
      });

      res.attachment("download-bundle.zip");
      archive.pipe(res);

      const CONCURRENCY_LIMIT = 5;
      for (let i = 0; i < downloads.length; i += CONCURRENCY_LIMIT) {
        const chunk = downloads.slice(i, i + CONCURRENCY_LIMIT);
        await Promise.all(
          chunk.map(async (download: { link: string; title: string; downloadType?: string }) => {
            try {
              if (!(await isSafeUrl(download.link))) {
                console.warn(`Skipping unsafe URL in bundle: ${download.link}`);
                return;
              }

              const response = await safeFetch(download.link);
              if (response.ok) {
                const buffer = await response.arrayBuffer();
                // Try to detect if it's a usenet item based on title or link if downloadType not present
                const isUsenet =
                  download.downloadType === "usenet" ||
                  download.link.includes("newznab") ||
                  download.title.toLowerCase().includes(".nzb");
                const extension = isUsenet ? "nzb" : "torrent";
                const filename = `${download.title.replace(/[<>:"/\\|?*]/g, "_")}.${extension}`;
                archive.append(Buffer.from(buffer), { name: filename });
              }
            } catch (error) {
              console.error(`Error adding ${download.title} to bundle:`, error);
            }
          })
        );
      }

      await archive.finalize();
    } catch (error) {
      console.error("Error creating bundle:", error);
      res.status(500).json({ error: "Failed to create bundle" });
    }
  });

  // Notification routes
  app.get("/api/notifications", authenticateToken, async (req, res) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const notifications = await storage.getNotifications(req.user!.id, limit);
      res.json(notifications);
    } catch (error) {
      routesLogger.error({ error }, "error fetching notifications");
      res.status(500).json({ error: "Failed to fetch notifications" });
    }
  });

  app.get("/api/notifications/unread-count", authenticateToken, async (req, res) => {
    try {
      const count = await storage.getUnreadNotificationsCount(req.user!.id);
      res.json({ count });
    } catch (error) {
      routesLogger.error({ error }, "error fetching unread count");
      res.status(500).json({ error: "Failed to fetch unread count" });
    }
  });

  app.post("/api/notifications", authenticateToken, validateRequest, async (req, res) => {
    try {
      const notificationData = insertNotificationSchema.parse({
        ...req.body,
        userId: req.user!.id,
      });
      const notification = await storage.addNotification(notificationData);

      // Notify via WebSocket
      // dynamic import to avoid circular dependency issues if they exist,
      // or just import it at top if safe.
      // Ideally notifications are triggered by events, not by API, but this is good for testing.
      const { notifyUser } = await import("./socket.js");
      notifyUser("notification", notification);

      res.status(201).json(notification);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid notification data", details: error.errors });
      }
      routesLogger.error({ error }, "error adding notification");
      res.status(500).json({ error: "Failed to add notification" });
    }
  });

  app.put("/api/notifications/:id/read", authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const notification = await storage.markNotificationAsRead(id, req.user!.id);
      if (!notification) {
        return res.status(404).json({ error: "Notification not found" });
      }
      res.json(notification);
    } catch (error) {
      routesLogger.error({ error }, "error marking notification as read");
      res.status(500).json({ error: "Failed to mark notification as read" });
    }
  });

  app.put("/api/notifications/read-all", authenticateToken, async (req, res) => {
    try {
      await storage.markAllNotificationsAsRead(req.user!.id);
      res.json({ success: true });
    } catch (error) {
      routesLogger.error({ error }, "error marking all notifications as read");
      res.status(500).json({ error: "Failed to mark all notifications as read" });
    }
  });

  app.delete("/api/notifications", authenticateToken, async (req, res) => {
    try {
      await storage.deleteReadNotifications(req.user!.id);
      res.status(204).send();
    } catch (error) {
      routesLogger.error({ error }, "error clearing notifications");
      res.status(500).json({ error: "Failed to clear notifications" });
    }
  });

  // IGDB Configuration endpoint
  app.get("/api/settings/igdb", async (req, res) => {
    try {
      const dbClientId = await storage.getSystemConfig("igdb.clientId");
      const dbClientSecret = await storage.getSystemConfig("igdb.clientSecret");

      let clientId: string | undefined;
      let source: "env" | "database" | undefined;

      if (dbClientId && dbClientSecret) {
        clientId = dbClientId;
        source = "database";
      } else if (appConfig.igdb.isConfigured) {
        clientId = appConfig.igdb.clientId;
        source = "env";
      }

      res.json({
        configured: !!(dbClientId && dbClientSecret) || appConfig.igdb.isConfigured,
        source,
        clientId,
      });
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch IGDB credentials");
      res.status(500).json({ error: "Failed to fetch IGDB credentials" });
    }
  });

  app.post("/api/settings/igdb", async (req, res) => {
    try {
      const { clientId, clientSecret } = req.body;

      if (!clientId) {
        return res.status(400).json({ error: "Client ID is required" });
      }

      // Check if already configured (in DB or Env)
      const dbSecret = await storage.getSystemConfig("igdb.clientSecret");
      const isConfigured = !!dbSecret || appConfig.igdb.isConfigured;

      const isMaskedValue = clientSecret === "********";
      const hasNewSecret = clientSecret && !isMaskedValue;

      if (!isConfigured && !hasNewSecret) {
        return res.status(400).json({ error: "Client Secret is required" });
      }

      await storage.setSystemConfig("igdb.clientId", clientId.trim());

      if (hasNewSecret) {
        await storage.setSystemConfig("igdb.clientSecret", clientSecret.trim());
      }

      routesLogger.info("IGDB credentials updated via settings");
      res.json({ success: true });
    } catch (error) {
      routesLogger.error({ error }, "Failed to update IGDB credentials");
      res.status(500).json({ error: "Failed to update IGDB credentials" });
    }
  });

  app.get("/api/settings/discord", async (req, res) => {
    try {
      const webhookUrl = await storage.getSystemConfig("discord.webhookUrl");
      res.json({
        configured: !!(webhookUrl && webhookUrl.length > 0),
        webhookUrlConfigured: !!(webhookUrl && webhookUrl.length > 0),
      });
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch Discord settings");
      res.status(500).json({ error: "Failed to fetch Discord settings" });
    }
  });

  app.post("/api/settings/discord", async (req, res) => {
    try {
      const { webhookUrl } = req.body as { webhookUrl?: string };
      if (
        webhookUrl &&
        !webhookUrl.startsWith("https://discord.com/api/webhooks/") &&
        !webhookUrl.startsWith("https://discordapp.com/api/webhooks/")
      ) {
        return res.status(400).json({ error: "Invalid Discord webhook URL" });
      }
      await storage.setSystemConfig("discord.webhookUrl", webhookUrl?.trim() ?? "");
      res.json({ success: true });
    } catch (error) {
      routesLogger.error({ error }, "Failed to update Discord settings");
      res.status(500).json({ error: "Failed to update Discord settings" });
    }
  });

  // User Settings routes
  app.get("/api/settings", async (req, res) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userId = (req as any).user.id;
      let settings = await storage.getUserSettings(userId);

      // Create default settings if they don't exist
      if (!settings) {
        settings = await storage.createUserSettings({ userId });
      }
      await storage.ensureReleaseScoringDefaults?.(userId);
      if (settings.autoSearchEnabled || settings.autoDownloadEnabled) {
        settings = { ...settings, autoSearchEnabled: false, autoDownloadEnabled: false };
      }

      res.json(settings);
    } catch (error) {
      routesLogger.error({ error }, "error fetching settings");
      res.status(500).json({ error: "Failed to fetch settings" });
    }
  });

  app.patch("/api/settings", async (req, res, next) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userId = (req as any).user.id;

      // Validate the request body
      const updates = {
        ...updateUserSettingsSchema.parse(req.body),
        autoSearchEnabled: false,
        autoDownloadEnabled: false,
      };

      let settings = await storage.getUserSettings(userId);

      if (!settings) {
        // Create with updates if doesn't exist
        settings = await storage.createUserSettings({ userId, ...updates });
      } else {
        settings = await storage.updateUserSettings(userId, updates);
      }

      if (!settings) {
        return res.status(404).json({ error: "Settings not found" });
      }

      res.json(settings);
    } catch (error) {
      if (error instanceof z.ZodError) {
        routesLogger.error({ error: error.errors }, "validation error in settings update");
        return res.status(400).json({ error: "Invalid settings data", details: error.errors });
      }
      next(error);
    }
  });

  // xREL.to settings (API base URL in system config; scene/p2p in user settings)
  app.patch("/api/settings/xrel", async (req, res, next) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userId = (req as any).user.id;
      const body = req.body as {
        apiBase?: string;
        xrelSceneReleases?: boolean;
        xrelP2pReleases?: boolean;
      };

      if (typeof body.apiBase !== "undefined") {
        const v = typeof body.apiBase === "string" ? body.apiBase.trim() : "";
        if (v !== "") {
          if (!/^https?:\/\/[^\s]+$/i.test(v)) {
            return res.status(400).json({
              error: "Invalid API base URL",
              message: "Must be a valid URL (e.g. https://xrel-api.nfos.to or https://api.xrel.to)",
            });
          }

          if (!(await isSafeUrl(v))) {
            return res.status(400).json({
              error: "Unsafe API base URL",
              message: "The provided URL is not allowed for security reasons.",
            });
          }

          try {
            const url = new URL(v);
            if (!ALLOWED_XREL_DOMAINS.includes(url.hostname)) {
              return res.status(400).json({
                error: "Unauthorized xREL API domain",
                message: `The provided domain is not in the allowed list: ${ALLOWED_XREL_DOMAINS.join(", ")}`,
              });
            }
          } catch {
            return res.status(400).json({
              error: "Invalid API base URL",
              message: "The provided string is not a valid URL.",
            });
          }
        }
        await storage.setSystemConfig("xrel_api_base", v);
      }

      if (
        typeof body.xrelSceneReleases === "boolean" ||
        typeof body.xrelP2pReleases === "boolean"
      ) {
        const updates: Record<string, boolean> = {};
        if (typeof body.xrelSceneReleases === "boolean")
          updates.xrelSceneReleases = body.xrelSceneReleases;
        if (typeof body.xrelP2pReleases === "boolean")
          updates.xrelP2pReleases = body.xrelP2pReleases;
        await storage.updateUserSettings(userId, updates);
      }

      const apiBase =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;
      const settings = await storage.getUserSettings(userId);
      res.json({
        success: true,
        xrel: { apiBase },
        settings: settings
          ? {
              xrelSceneReleases: settings.xrelSceneReleases,
              xrelP2pReleases: settings.xrelP2pReleases,
            }
          : undefined,
      });
    } catch (error) {
      next(error);
    }
  });

  // xREL.to API proxy (rate-limited on xREL side; base URL from app settings)
  app.get("/api/xrel/latest", async (req, res, next) => {
    try {
      const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
      const perPage = req.query.perPage
        ? Math.min(100, Math.max(5, parseInt(String(req.query.perPage), 10)))
        : 20;
      const source =
        req.query.source === "p2p" || req.query.source === "all" ? req.query.source : "scene";
      const archive =
        typeof req.query.archive === "string" && /^\d{4}-\d{2}$/.test(req.query.archive)
          ? req.query.archive
          : undefined;
      const sceneCategory =
        typeof req.query.sceneCategory === "string" && req.query.sceneCategory.trim()
          ? req.query.sceneCategory.trim()
          : undefined;
      const p2pCategoryId =
        typeof req.query.p2pCategoryId === "string" && req.query.p2pCategoryId.trim()
          ? req.query.p2pCategoryId.trim()
          : undefined;
      const wantedOnly = req.query.wantedOnly === "true" || req.query.wantedOnly === "1";
      const baseUrl =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;

      const result =
        source === "p2p"
          ? await xrelClient.getP2pReleases({
              page,
              perPage,
              baseUrl,
              categoryId: p2pCategoryId,
            })
          : source === "all"
            ? await (async () => {
                const [sceneResult, p2pResult] = await Promise.all([
                  archive || sceneCategory
                    ? xrelClient.getLatestReleases({
                        page,
                        perPage,
                        baseUrl,
                        extInfoType: "game",
                        archive,
                        categoryName: sceneCategory,
                      })
                    : xrelClient.getLatestGames({ page, perPage, baseUrl }),
                  xrelClient.getP2pReleases({
                    page,
                    perPage,
                    baseUrl,
                    categoryId: p2pCategoryId,
                  }),
                ]);
                const list = [...sceneResult.list, ...p2pResult.list]
                  .sort((a, b) => b.time - a.time)
                  .slice(0, perPage);
                return {
                  list,
                  pagination: {
                    current_page: page,
                    per_page: perPage,
                    total_pages: Math.max(
                      sceneResult.pagination.total_pages,
                      p2pResult.pagination.total_pages
                    ),
                  },
                  total_count: sceneResult.total_count + p2pResult.total_count,
                };
              })()
            : archive || sceneCategory
              ? await xrelClient.getLatestReleases({
                  page,
                  perPage,
                  baseUrl,
                  extInfoType: "game",
                  archive,
                  categoryName: sceneCategory,
                })
              : await xrelClient.getLatestGames({
                  page,
                  perPage,
                  baseUrl,
                });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userId = (req as any).user.id;
      const userGames = await storage.getUserGames(userId);
      const wantedGames = userGames.filter((g) => g.status === "wanted");

      // Mark releases that match a wanted game
      const wantedGamesLookup = wantedGames.map((g) => {
        const norm = normalizeTitle(g.title);
        return {
          game: g,
          normalized: norm,
          regex:
            norm.length >= 5
              ? new RegExp(`\\b${norm.replace(/[.*+?^${}()|[\\]/g, "\\$&")}\\b`, "i")
              : null,
          words: norm.split(" ").filter((w: string) => w.length > 2),
        };
      });
      // Map normalized title -> Game
      const gamesMap = new Map<string, Game>();
      wantedGamesLookup.forEach((gl) => gamesMap.set(gl.normalized, gl.game));

      // Collect potential titles for batch matching
      const candidatesToMatch = new Set<string>();

      const listWithMatches = result.list.map((rel) => {
        const relExtTitleNorm = rel.ext_info?.title ? normalizeTitle(rel.ext_info.title) : null;
        const relDirCleaned = cleanReleaseName(rel.dirname);
        const relDirNorm = normalizeTitle(relDirCleaned);

        let matchedGame: Game | undefined;

        // Fast path: Exact normalized match
        if (relExtTitleNorm && gamesMap.has(relExtTitleNorm)) {
          matchedGame = gamesMap.get(relExtTitleNorm);
        } else if (gamesMap.has(relDirNorm)) {
          matchedGame = gamesMap.get(relDirNorm);
        }

        if (!matchedGame) {
          // Slow path: Fuzzy matching (inclusion, word-based)
          const relDirLower = rel.dirname.toLowerCase().replace(/[._-]/g, " ");
          const relExtRegex =
            relExtTitleNorm && relExtTitleNorm.length >= 5
              ? new RegExp(`\\b${relExtTitleNorm.replace(/[.*+?^${}()|[\\]/g, "\\$&")}\\b`, "i")
              : null;

          const found = wantedGamesLookup.find((gl) => {
            if (relExtTitleNorm) {
              if (gl.regex && gl.regex.test(relExtTitleNorm)) return true;
              if (relExtRegex && relExtRegex.test(gl.normalized)) return true;
            }
            if (gl.regex && gl.regex.test(relDirNorm)) return true;
            if (gl.words.length > 0 && gl.words.every((word: string) => relDirLower.includes(word)))
              return true;
            return false;
          });
          matchedGame = found?.game;
        }

        // If still no match, prepare for IGDB search
        if (!matchedGame) {
          // User feedback: xREL title is often "Indie-Spiele", so rely on dirname
          const title = cleanReleaseName(rel.dirname);
          if (title.length > 2) {
            candidatesToMatch.add(title);
          }
        }

        return {
          ...rel,
          libraryStatus: matchedGame?.status,
          gameId: matchedGame?.id,
          // Keep isWanted for backward compatibility
          isWanted: matchedGame?.status === "wanted",
        };
      });

      // Batch search IGDB for unmatched titles
      const candidatesArray = Array.from(candidatesToMatch);
      // routesLogger.debug({ count: candidatesArray.length, candidates: candidatesArray }, "Batch searching IGDB");

      const igdbMatches = await igdbClient.batchSearchGames(candidatesArray);

      if (igdbMatches.size > 0) {
        routesLogger.debug(
          {
            count: igdbMatches.size,
            matches: Array.from(igdbMatches.entries()).map(([k, v]) => `${k} => ${v?.name}`),
          },
          "IGDB Matches found"
        );
      }

      // Attach IGDB match candidates to results
      const finallist = listWithMatches.map((item) => {
        if (item.libraryStatus) return item;

        const title = cleanReleaseName(item.dirname);
        const match = igdbMatches.get(title);

        if (match) {
          const formattedMatch = igdbClient.formatGameData(match);
          return {
            ...item,
            matchCandidate: formattedMatch,
          };
        }
        return item;
      });

      res.json({
        ...result,
        list: wantedOnly ? finallist.filter((item) => item.isWanted) : finallist,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/xrel/categories", async (_req, res, next) => {
    try {
      const baseUrl =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;
      const categories = await xrelClient.getReleaseCategories({ baseUrl });
      res.json(categories);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/xrel/search", async (req, res, next) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (!q) {
        return res.status(400).json({ error: "Search query (q) required" });
      }
      const scene = req.query.scene !== "false" && req.query.scene !== "0";
      const p2p = req.query.p2p === "true" || req.query.p2p === "1";
      const wantedOnly = req.query.wantedOnly === "true" || req.query.wantedOnly === "1";
      const limit = req.query.limit
        ? Math.min(100, Math.max(1, parseInt(String(req.query.limit), 10)))
        : 25;
      const baseUrl =
        (await storage.getSystemConfig("xrel_api_base"))?.trim() ||
        process.env.XREL_API_BASE ||
        DEFAULT_XREL_BASE;
      const list = await xrelClient.searchReleases(q, { scene, p2p, limit, baseUrl });
      const userId = req.user?.id;
      if (!userId) {
        return res.json({ results: wantedOnly ? [] : list });
      }
      const results = await decorateXrelReleasesForUser(list, userId, {
        wantedOnly,
        includeIgdbCandidates: false,
      });
      res.json({ results });
    } catch (error) {
      next(error);
    }
  });

  // Match and add game from name (Quick Add)
  app.post("/api/games/match-and-add", async (req, res, next) => {
    try {
      const { title } = req.body;
      if (!title || typeof title !== "string") {
        return res.status(400).json({ error: "Title is required" });
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userId = (req as any).user.id;

      // 1. Search IGDB for the title
      const igdbResults = await igdbClient.searchGames(title, 1);
      if (igdbResults.length === 0) {
        return res.status(404).json({ error: "No game found on IGDB for this title" });
      }

      const match = igdbResults[0];
      const formattedMatch = igdbClient.formatGameData(match);

      // 2. Add to library (similar to POST /api/games)
      const gameData = insertGameSchema.parse({
        userId,
        title: formattedMatch.title,
        igdbId: formattedMatch.igdbId,
        status: "wanted", // Default status for quick add
        platform: "PC", // Default platform, user can change later
        platforms: formattedMatch.platforms,
        genres: formattedMatch.genres,
        coverUrl: formattedMatch.coverUrl,
        releaseDate: formattedMatch.releaseDate,
        summary: formattedMatch.summary,
        publishers: formattedMatch.publishers,
        developers: formattedMatch.developers,
        screenshots: formattedMatch.screenshots,
        rating: formattedMatch.rating,
      });

      // Check for existing
      const userGames = await storage.getUserGames(userId, true);
      const existingGame = userGames.find((g) =>
        gameData.igdbId != null
          ? g.igdbId === gameData.igdbId
          : g.title.toLowerCase() === gameData.title.toLowerCase()
      );

      if (existingGame) {
        return res.status(409).json({ error: "Game already in collection", game: existingGame });
      }

      const game = await storage.addGame(gameData);
      routesLogger.info(
        { userId, title: game.title, igdbId: game.igdbId },
        "Game quick-added from matching"
      );
      res.status(201).json(game);
    } catch (error) {
      next(error);
    }
  });

  // RSS Feeds Routes
  app.get("/api/rss/feeds", async (req, res) => {
    try {
      const feeds = await storage.getAllRssFeeds();
      res.json(feeds);
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch RSS feeds");
      res.status(500).json({ error: "Failed to fetch RSS feeds" });
    }
  });

  app.post("/api/rss/feeds", async (req, res) => {
    try {
      const feedData = insertRssFeedSchema.parse(req.body);

      if (!(await isSafeUrl(feedData.url))) {
        return res.status(400).json({ error: "Invalid or unsafe URL" });
      }

      const feed = await storage.addRssFeed(feedData);
      // Trigger immediate refresh for new feed
      rssService.refreshFeed(feed).catch((err) => {
        routesLogger.error({ error: err }, "Initial RSS feed refresh failed");
      });
      res.status(201).json(feed);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      // Fallback for when instanceof fails (e.g. different zod versions/contexts)
      if (
        error &&
        typeof error === "object" &&
        "name" in error &&
        (error as { name: string }).name === "ZodError" &&
        ("errors" in error || "issues" in error)
      ) {
        const zodErr = error as { errors?: unknown; issues?: unknown };
        return res.status(400).json({ error: zodErr.errors || zodErr.issues });
      }
      routesLogger.error({ error }, "Failed to add RSS feed");
      res.status(500).json({ error: "Failed to add RSS feed" });
    }
  });

  app.put("/api/rss/feeds/:id", async (req, res) => {
    try {
      const updates = insertRssFeedSchema.partial().parse(req.body);

      if (updates.url && !(await isSafeUrl(updates.url))) {
        return res.status(400).json({ error: "Invalid or unsafe URL" });
      }

      const feed = await storage.updateRssFeed(req.params.id, updates);
      if (!feed) {
        return res.status(404).json({ error: "Feed not found" });
      }
      res.json(feed);
    } catch (error) {
      routesLogger.error({ error }, "Failed to update RSS feed");
      res.status(500).json({ error: "Failed to update RSS feed" });
    }
  });

  app.delete("/api/rss/feeds/:id", async (req, res) => {
    try {
      const success = await storage.removeRssFeed(req.params.id);
      if (!success) {
        return res.status(404).json({ error: "Feed not found" });
      }
      res.status(204).send();
    } catch (error) {
      routesLogger.error({ error }, "Failed to delete RSS feed");
      res.status(500).json({ error: "Failed to delete RSS feed" });
    }
  });

  app.get("/api/rss/items", async (req, res) => {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit)) : 100;
      const items = await storage.getAllRssFeedItems(limit);
      res.json(items);
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch RSS items");
      res.status(500).json({ error: "Failed to fetch RSS items" });
    }
  });

  app.post("/api/rss/refresh", async (req, res) => {
    try {
      await rssService.refreshFeeds();
      res.json({ success: true });
    } catch (error) {
      routesLogger.error({ error }, "Failed to refresh RSS feeds");
      res.status(500).json({ error: "Failed to refresh RSS feeds" });
    }
  });

  app.post("/api/stats/discord-share", async (req, res) => {
    try {
      const webhookUrl = await storage.getSystemConfig("discord.webhookUrl");
      if (!webhookUrl) {
        return res.status(400).json({
          error: "Discord webhook not configured. Go to Settings → Services to set it up.",
        });
      }

      if (
        !webhookUrl.startsWith("https://discord.com/api/webhooks/") &&
        !webhookUrl.startsWith("https://discordapp.com/api/webhooks/")
      ) {
        routesLogger.error("Attempted to use an invalid Discord webhook URL for sharing.");
        return res.status(400).json({ error: "Invalid Discord webhook URL configured." });
      }

      const { image, message } = req.body as { image?: string; message?: string };
      if (!image) return res.status(400).json({ error: "No image data provided" });

      if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(image)) {
        return res
          .status(400)
          .json({ error: "Invalid image format. Only PNG, JPEG, GIF, and WebP are supported." });
      }

      const base64Data = image.split(",")[1];
      if (!base64Data) return res.status(400).json({ error: "Invalid image data" });

      const imageBuffer = Buffer.from(base64Data, "base64");
      const formData = new FormData();
      if (message) formData.append("content", message);
      formData.append("file", new Blob([imageBuffer], { type: "image/png" }), "questarr-stats.png");

      const discordRes = await fetch(webhookUrl, { method: "POST", body: formData });
      if (!discordRes.ok) {
        const errorText = await discordRes.text().catch(() => "Unknown Discord error");
        routesLogger.error(
          { status: discordRes.status, error: redactSecretText(errorText) },
          "Discord webhook request failed"
        );
        return res.status(502).json({ error: "Failed to post to Discord" });
      }

      res.json({ success: true });
    } catch (error) {
      routesLogger.error({ error }, "Failed to share stats to Discord");
      res.status(500).json({ error: "Failed to share stats to Discord" });
    }
  });

  // ── NexusMods settings ───────────────────────────────────────────────────────

  app.get("/api/settings/nexusmods", sensitiveEndpointLimiter, async (_req, res) => {
    try {
      const dbKey = await storage.getSystemConfig("nexusmods.apiKey");
      const configured = !!(dbKey && dbKey.length > 0) || nexusmodsClient.isConfigured();
      let source: "env" | "database" | undefined;
      if (dbKey && dbKey.length > 0) {
        source = "database";
      } else if (process.env.NEXUSMODS_API_KEY) {
        source = "env";
      }
      res.json({ configured, source });
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch NexusMods settings");
      res.status(500).json({ error: "Failed to fetch NexusMods settings" });
    }
  });

  app.post("/api/settings/nexusmods", sensitiveEndpointLimiter, async (req, res) => {
    try {
      const { apiKey } = req.body as { apiKey?: string };
      if (!apiKey || apiKey.trim().length === 0) {
        return res.status(400).json({ error: "API key is required" });
      }
      await storage.setSystemConfig("nexusmods.apiKey", apiKey.trim());
      nexusmodsClient.configure(apiKey.trim());
      routesLogger.info("NexusMods API key updated via settings");
      res.json({ success: true });
    } catch (error) {
      routesLogger.error({ error }, "Failed to update NexusMods settings");
      res.status(500).json({ error: "Failed to update NexusMods settings" });
    }
  });

  // ── NexusMods game lookup ─────────────────────────────────────────────────────

  app.get("/api/nexusmods/game-domain", async (req, res) => {
    try {
      const title = typeof req.query.title === "string" ? req.query.title.trim() : "";
      if (!title) {
        return res.status(400).json({ error: "title query parameter is required" });
      }
      if (!nexusmodsClient.isConfigured()) {
        return res.json({ configured: false, domain: null });
      }
      const domain = await nexusmodsClient.findGameDomain(title);
      res.json({ configured: true, domain });
    } catch (error) {
      routesLogger.error({ error }, "Failed to look up NexusMods game domain");
      res.status(500).json({ error: "Failed to look up NexusMods game domain" });
    }
  });

  app.get("/api/nexusmods/trending-mods", async (req, res) => {
    try {
      const domain = typeof req.query.domain === "string" ? req.query.domain.trim() : "";
      if (!domain) {
        return res.status(400).json({ error: "domain query parameter is required" });
      }
      const limitRaw = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 10;
      const limit = Number.isNaN(limitRaw) || limitRaw < 1 ? 10 : Math.min(limitRaw, 20);
      const mods = await nexusmodsClient.getTrendingMods(domain, limit);
      res.json(mods);
    } catch (error) {
      routesLogger.error({ error }, "Failed to fetch NexusMods trending mods");
      res.status(500).json({ error: "Failed to fetch NexusMods trending mods" });
    }
  });

  // ── HowLongToBeat lookup ──────────────────────────────────────────────────────

  app.get("/api/hltb/lookup", authenticateToken, async (req, res) => {
    try {
      const title = typeof req.query.title === "string" ? req.query.title.trim() : "";
      if (!title) {
        return res.status(400).json({ error: "title query parameter is required" });
      }
      const data = await hltbClient.lookup(title);
      res.json({ data });
    } catch (error) {
      routesLogger.error({ error }, "Failed to look up HLTB data");
      res.status(500).json({ error: "Failed to look up HLTB data" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
