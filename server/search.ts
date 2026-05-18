import { storage } from "./storage.js";
import { torznabClient } from "./torznab.js";
import { newznabClient } from "./newznab.js";
import { searchLogger } from "./logger.js";
import {
  buildSearchQueriesForTitle,
  normalizeTitle,
  parseReleaseMetadata,
} from "../shared/title-utils.js";
import {
  DEFAULT_RELEASE_PROFILE,
  DEFAULT_CUSTOM_FORMATS,
  classifyIndexerCategories,
  classifyReleaseTitleMatch,
  evaluateRelease,
  type CustomFormat,
  type ReleaseDecision,
  type ReleaseProfile,
  type XrelReleaseMatchInfo,
} from "../shared/release-profiles.js";
import type { Indexer } from "../shared/schema.js";

export interface SearchItem {
  title: string;
  link: string;
  pubDate: string;
  size?: number;
  indexerId: string;
  indexerName: string;
  indexerUrl?: string;
  category: string[];
  guid: string;
  downloadType: "torrent" | "usenet";
  // Protocol-specific fields
  seeders?: number;
  leechers?: number;
  downloadVolumeFactor?: number;
  uploadVolumeFactor?: number;
  grabs?: number;
  age?: number;
  files?: number;
  poster?: string;
  uploader?: string;
  group?: string;
  comments?: string;
  releaseDecision?: ReleaseDecision;
  querySource?: SearchQuerySource;
  querySources?: SearchQuerySource[];
  matchedQueries?: string[];
}

export type SearchQuerySource =
  | "title"
  | "normalized-title"
  | "base-title"
  | "release-group"
  | "xrel-release-name";

export interface SearchAttemptDiagnostic {
  indexerName: string;
  protocol: "torrent" | "usenet";
  querySource: SearchQuerySource;
  query: string;
  categories: string[] | null;
  rawCount: number;
  keptCount: number;
  error?: string;
}

export interface SearchDiagnostics {
  attempts: SearchAttemptDiagnostic[];
  totalBeforeBlacklist?: number;
  blacklistedCount?: number;
  xrelTrustedReleaseCount?: number;
  xrelCandidateReleaseCount?: number;
  xrelSearchedReleaseTitles?: string[];
  xrelMatchedReleaseTitles?: string[];
  releaseGroupSearchedTerms?: string[];
  removedNonGameCategoryCount?: number;
  removedTitleMismatchCount?: number;
  usenetPosterEmailsAreTrusted?: boolean;
  xrelError?: string;
}

export interface AggregatedSearchOptions {
  query: string;
  gameTitle?: string;
  category?: string[];
  categoryWasExplicit?: boolean;
  limit?: number;
  offset?: number;
  releaseProfile?: ReleaseProfile;
  customFormats?: CustomFormat[];
  expectedSize?: number;
  xrelTrustedReleaseTitles?: string[];
  xrelSearchReleaseTitles?: string[];
  xrelReleaseMatches?: XrelReleaseMatchInfo[];
}

export interface AggregatedSearchResults {
  items: SearchItem[];
  total: number;
  offset: number;
  errors: string[];
  diagnostics: SearchDiagnostics;
}

interface TorznabSearchItem {
  title: string;
  link: string;
  pubDate: string;
  size?: number;
  indexerId?: string;
  indexerName?: string;
  indexerUrl?: string;
  category?: string;
  guid?: string;
  seeders?: number;
  leechers?: number;
  downloadVolumeFactor?: number;
  uploadVolumeFactor?: number;
  comments?: string;
  poster?: string;
  uploader?: string;
  group?: string;
}

interface NewznabSearchItem {
  title: string;
  link: string;
  publishDate: string;
  size?: number;
  indexerId: string;
  indexerName: string;
  category: string[];
  guid: string;
  grabs?: number;
  age?: number;
  files?: number;
  poster?: string;
  uploader?: string;
  group?: string;
}

interface SearchQueryAttempt {
  query: string;
  source: SearchQuerySource;
}

const MAX_XREL_RELEASE_QUERY_ATTEMPTS = 24;
const MAX_RELEASE_GROUP_QUERY_ATTEMPTS = 16;
const QUERY_SOURCE_PRIORITY: Record<SearchQuerySource, number> = {
  "xrel-release-name": 0,
  title: 1,
  "normalized-title": 2,
  "release-group": 3,
  "base-title": 4,
};

function searchItemSort(a: SearchItem, b: SearchItem): number {
  const acceptedDelta =
    Number(b.releaseDecision?.accepted ?? false) - Number(a.releaseDecision?.accepted ?? false);
  if (acceptedDelta !== 0) return acceptedDelta;

  const scoreDelta = (b.releaseDecision?.score ?? 0) - (a.releaseDecision?.score ?? 0);
  if (scoreDelta !== 0) return scoreDelta;

  const healthA = a.downloadType === "usenet" ? (a.grabs ?? 0) : (a.seeders ?? 0);
  const healthB = b.downloadType === "usenet" ? (b.grabs ?? 0) : (b.seeders ?? 0);
  if (healthB !== healthA) return healthB - healthA;

  const dateA = new Date(a.pubDate).getTime();
  const dateB = new Date(b.pubDate).getTime();
  return dateB - dateA;
}

function mapTorznabItem(item: TorznabSearchItem): SearchItem {
  let comments = item.comments;
  if (!comments && item.indexerUrl && item.guid) {
    try {
      const baseUrl = new URL(item.indexerUrl);
      const guid = item.guid.split("/").pop() || item.guid;
      comments = `${baseUrl.protocol}//${baseUrl.host}/details/${guid}`;
    } catch (error) {
      searchLogger.warn(
        { error, indexerUrl: item.indexerUrl, guid: item.guid },
        "Failed to construct comments URL from indexer URL and GUID"
      );
    }
  }

  return {
    title: item.title,
    link: item.link,
    pubDate: item.pubDate,
    size: item.size,
    indexerId: item.indexerId || "unknown",
    indexerName: item.indexerName || "unknown",
    indexerUrl: item.indexerUrl,
    category: item.category ? item.category.split(",").map((category) => category.trim()) : [],
    guid: item.guid || item.link,
    downloadType: "torrent",
    seeders: item.seeders,
    leechers: item.leechers,
    downloadVolumeFactor: item.downloadVolumeFactor,
    uploadVolumeFactor: item.uploadVolumeFactor,
    poster: item.poster,
    uploader: item.uploader,
    group: item.group || parseReleaseMetadata(item.title).group,
    comments,
  };
}

function mapNewznabItem(item: NewznabSearchItem): SearchItem {
  return {
    title: item.title,
    link: item.link,
    pubDate: item.publishDate,
    size: item.size,
    indexerId: item.indexerId,
    indexerName: item.indexerName,
    category: item.category,
    guid: item.guid,
    downloadType: "usenet",
    grabs: item.grabs,
    age: item.age,
    files: item.files,
    poster: item.poster,
    uploader: item.uploader,
    group: item.group,
  };
}

function dedupeKey(item: SearchItem): string {
  if (item.guid) return `guid:${item.guid}`;
  if (item.link) return `link:${item.link}`;
  return `title:${item.indexerName}:${normalizeTitle(item.title)}`;
}

function dedupeSearchItems(items: SearchItem[]): SearchItem[] {
  const seen = new Map<string, SearchItem>();
  const deduped: SearchItem[] = [];
  for (const item of items) {
    const key = dedupeKey(item);
    const existing = seen.get(key);
    if (existing) {
      const querySources = new Set([
        ...(existing.querySources ?? []),
        ...(item.querySources ?? []),
      ]);
      existing.querySources = Array.from(querySources);

      const matchedQueries = new Set([
        ...(existing.matchedQueries ?? []),
        ...(item.matchedQueries ?? []),
      ]);
      existing.matchedQueries = Array.from(matchedQueries);

      if (
        !existing.querySource ||
        (item.querySource &&
          QUERY_SOURCE_PRIORITY[item.querySource] < QUERY_SOURCE_PRIORITY[existing.querySource])
      ) {
        existing.querySource = item.querySource;
      }
      continue;
    }
    seen.set(key, item);
    deduped.push(item);
  }
  return deduped;
}

function addUniqueQueryAttempt(attempts: SearchQueryAttempt[], attempt: SearchQueryAttempt): void {
  const dedupeKey = attempt.query.replaceAll(/\s+/g, " ").trim().toLowerCase();
  if (!dedupeKey) return;
  if (
    attempts.some(
      (candidate) => candidate.query.replaceAll(/\s+/g, " ").trim().toLowerCase() === dedupeKey
    )
  ) {
    return;
  }
  attempts.push(attempt);
}

function buildXrelReleaseQueryVariants(releaseTitle: string, gameTitle: string): string[] {
  const variants: string[] = [];
  const metadata = parseReleaseMetadata(releaseTitle);
  const group = metadata.group?.trim();
  const normalizedRelease = normalizeTitle(releaseTitle);
  const normalizedGame = normalizeTitle(gameTitle);

  const addVariant = (candidate: string | undefined): void => {
    const cleaned = candidate?.replaceAll(/\s+/g, " ").trim();
    if (!cleaned) return;
    if (variants.some((variant) => variant.toLowerCase() === cleaned.toLowerCase())) return;
    variants.push(cleaned);
  };

  addVariant(releaseTitle);
  addVariant(releaseTitle.replaceAll(/[._]+/g, " "));
  if (group) {
    addVariant(`${gameTitle} ${group}`);
    if (normalizedGame) addVariant(`${normalizedGame.replaceAll(" ", ".")}-${group}`);
  }
  addVariant(normalizedRelease);

  return variants;
}

function classifyTitleQueryAttempt(
  query: string,
  originalQuery: string,
  index: number
): SearchQuerySource {
  if (index === 0 || query.trim().toLowerCase() === originalQuery.trim().toLowerCase()) {
    return "title";
  }
  if (query === normalizeTitle(originalQuery)) return "normalized-title";
  return "base-title";
}

export function buildIndexerSearchQueryAttempts(options: {
  query: string;
  xrelTrustedReleaseTitles?: string[];
  xrelSearchReleaseTitles?: string[];
  customFormats?: CustomFormat[];
}): SearchQueryAttempt[] {
  const attempts: SearchQueryAttempt[] = [];
  for (const releaseTitle of options.xrelSearchReleaseTitles ??
    options.xrelTrustedReleaseTitles ??
    []) {
    for (const query of buildXrelReleaseQueryVariants(releaseTitle, options.query)) {
      if (
        attempts.filter((attempt) => attempt.source === "xrel-release-name").length >=
        MAX_XREL_RELEASE_QUERY_ATTEMPTS
      ) {
        break;
      }
      addUniqueQueryAttempt(attempts, {
        query,
        source: "xrel-release-name",
      });
    }
  }

  const titleQueries = buildSearchQueriesForTitle(options.query);
  titleQueries.forEach((query, index) => {
    addUniqueQueryAttempt(attempts, {
      query,
      source: classifyTitleQueryAttempt(query, options.query, index),
    });
  });

  const normalizedTitle = normalizeTitle(options.query);
  const releaseGroupSearchTerms = getReleaseGroupSearchTerms(options.customFormats ?? []);
  for (const group of releaseGroupSearchTerms) {
    if (
      attempts.filter((attempt) => attempt.source === "release-group").length >=
      MAX_RELEASE_GROUP_QUERY_ATTEMPTS
    ) {
      break;
    }

    addUniqueQueryAttempt(attempts, {
      query: `${options.query} ${group}`,
      source: "release-group",
    });
    addUniqueQueryAttempt(attempts, {
      query: `${normalizedTitle.replaceAll(" ", ".")}-${group}`,
      source: "release-group",
    });
  }

  return attempts;
}

export function getReleaseGroupSearchTerms(customFormats: CustomFormat[]): string[] {
  const terms = customFormats
    .filter(
      (format) =>
        format.enabled &&
        !format.hardReject &&
        format.conditionType === "release_group" &&
        format.score > 0 &&
        format.matcherMode !== "regex" &&
        !!format.matcherValue?.trim()
    )
    .map((format) => format.matcherValue.trim())
    .filter((value) => /^[a-z0-9][a-z0-9._-]{1,31}$/i.test(value));

  return Array.from(new Set(terms.map((term) => term.toUpperCase())));
}

function annotateAttemptItems(items: SearchItem[], attempt: SearchQueryAttempt): SearchItem[] {
  return items.map((item) => ({
    ...item,
    querySource: attempt.source,
    querySources: [attempt.source],
    matchedQueries: [attempt.query],
  }));
}

function hasViableGameSearchItem(items: SearchItem[], gameTitle: string): boolean {
  return items.some((item) => {
    if (classifyIndexerCategories(item.category) !== "game") return false;
    const titleMatch = classifyReleaseTitleMatch(item.title, gameTitle);
    return titleMatch !== "mismatch" && titleMatch !== "ambiguous-title";
  });
}

function attemptCategoriesLabel(
  indexer: Indexer,
  category: string[] | undefined,
  disableCategoryFilter: boolean
): string[] | null {
  if (disableCategoryFilter) return null;
  if (category && category.length > 0) return category;
  return indexer.categories?.length ? indexer.categories : ["default-games"];
}

function withoutCategoryFallback(options: AggregatedSearchOptions): AggregatedSearchOptions {
  return { ...options, categoryWasExplicit: true };
}

async function runTorznabAttempt(
  indexer: Indexer,
  attempt: SearchQueryAttempt,
  category: string[] | undefined,
  disableCategoryFilter: boolean,
  limit: number
): Promise<{ items: SearchItem[]; errors: string[]; diagnostic: SearchAttemptDiagnostic }> {
  const response = await torznabClient.searchMultipleIndexers([indexer], {
    query: attempt.query,
    category,
    disableCategoryFilter,
    limit,
    offset: 0,
  });
  const items = annotateAttemptItems(
    response.results.items.map((item) => mapTorznabItem(item as TorznabSearchItem)),
    attempt
  );
  const error = response.errors?.join("; ") || undefined;
  return {
    items,
    errors: response.errors ?? [],
    diagnostic: {
      indexerName: indexer.name,
      protocol: "torrent",
      querySource: attempt.source,
      query: attempt.query,
      categories: attemptCategoriesLabel(indexer, category, disableCategoryFilter),
      rawCount: response.results.total ?? response.results.items.length,
      keptCount: items.length,
      ...(error ? { error } : {}),
    },
  };
}

async function runNewznabAttempt(
  indexer: Indexer,
  attempt: SearchQueryAttempt,
  category: string[] | undefined,
  disableCategoryFilter: boolean,
  limit: number
): Promise<{ items: SearchItem[]; errors: string[]; diagnostic: SearchAttemptDiagnostic }> {
  const response = await newznabClient.searchMultipleIndexers([indexer], {
    query: attempt.query,
    category,
    disableCategoryFilter,
    limit,
    offset: 0,
  });
  const items = annotateAttemptItems(
    response.results.items.map((item) => mapNewznabItem(item as NewznabSearchItem)),
    attempt
  );
  const errors = response.errors?.map((error) => `${error.indexer}: ${error.error}`) ?? [];
  const error = errors.join("; ") || undefined;
  return {
    items,
    errors,
    diagnostic: {
      indexerName: indexer.name,
      protocol: "usenet",
      querySource: attempt.source,
      query: attempt.query,
      categories: attemptCategoriesLabel(indexer, category, disableCategoryFilter),
      rawCount: response.results.total ?? response.results.items.length,
      keptCount: items.length,
      ...(error ? { error } : {}),
    },
  };
}

async function runAttemptWithCategoryFallback(
  indexer: Indexer,
  attempt: SearchQueryAttempt,
  options: AggregatedSearchOptions,
  attemptLimit: number,
  allowCategoryFallback: boolean
): Promise<{ items: SearchItem[]; errors: string[]; diagnostics: SearchAttemptDiagnostic[] }> {
  const categoryWasExplicit = options.categoryWasExplicit ?? options.category !== undefined;
  const runAttempt = indexer.protocol === "newznab" ? runNewznabAttempt : runTorznabAttempt;
  const diagnostics: SearchAttemptDiagnostic[] = [];
  const errors: string[] = [];

  const scoped = await runAttempt(indexer, attempt, options.category, false, attemptLimit);
  diagnostics.push(scoped.diagnostic);
  errors.push(...scoped.errors);
  const collectedItems = [...scoped.items];
  const gameTitle = options.gameTitle ?? options.query;
  if (hasViableGameSearchItem(scoped.items, gameTitle) || scoped.errors.length > 0) {
    return { items: collectedItems, errors, diagnostics };
  }

  if (allowCategoryFallback && !categoryWasExplicit) {
    const broad = await runAttempt(indexer, attempt, undefined, true, attemptLimit);
    diagnostics.push(broad.diagnostic);
    errors.push(...broad.errors);
    collectedItems.push(...broad.items);
    if (hasViableGameSearchItem(broad.items, gameTitle) || broad.errors.length > 0) {
      return { items: collectedItems, errors, diagnostics };
    }
  }

  return { items: collectedItems, errors, diagnostics };
}

async function runBroadAttempt(
  indexer: Indexer,
  attempt: SearchQueryAttempt,
  attemptLimit: number
): Promise<{ items: SearchItem[]; errors: string[]; diagnostics: SearchAttemptDiagnostic[] }> {
  const runAttempt = indexer.protocol === "newznab" ? runNewznabAttempt : runTorznabAttempt;
  const broad = await runAttempt(indexer, attempt, undefined, true, attemptLimit);
  return { items: broad.items, errors: broad.errors, diagnostics: [broad.diagnostic] };
}

async function searchIndexerWithFallbacks(
  indexer: Indexer,
  options: AggregatedSearchOptions,
  attemptLimit: number
): Promise<{ items: SearchItem[]; errors: string[]; diagnostics: SearchAttemptDiagnostic[] }> {
  const queryAttempts = buildIndexerSearchQueryAttempts({
    query: options.query,
    xrelSearchReleaseTitles: options.xrelSearchReleaseTitles,
    xrelTrustedReleaseTitles: options.xrelTrustedReleaseTitles,
    customFormats: options.customFormats,
  });
  const xrelAttempts = queryAttempts.filter((attempt) => attempt.source === "xrel-release-name");
  const exactTitleAttempts = queryAttempts.filter(
    (attempt) => attempt.source === "title" || attempt.source === "normalized-title"
  );
  const releaseGroupAttempts = queryAttempts.filter(
    (attempt) => attempt.source === "release-group"
  );
  const baseTitleAttempts = queryAttempts.filter((attempt) => attempt.source === "base-title");
  const allDiagnostics: SearchAttemptDiagnostic[] = [];
  const allErrors: string[] = [];
  const allItems: SearchItem[] = [];
  const gameTitle = options.gameTitle ?? options.query;

  for (const attempt of xrelAttempts) {
    const result = await runAttemptWithCategoryFallback(
      indexer,
      attempt,
      options,
      attemptLimit,
      true
    );
    allDiagnostics.push(...result.diagnostics);
    allErrors.push(...result.errors);
    allItems.push(...result.items);
    if (result.errors.length > 0 && allItems.length === 0) break;
  }

  if (hasViableGameSearchItem(allItems, gameTitle)) {
    return { items: dedupeSearchItems(allItems), errors: allErrors, diagnostics: allDiagnostics };
  }

  for (const attempt of exactTitleAttempts) {
    const result = await runAttemptWithCategoryFallback(
      indexer,
      attempt,
      withoutCategoryFallback(options),
      attemptLimit,
      false
    );
    allDiagnostics.push(...result.diagnostics);
    allErrors.push(...result.errors);
    allItems.push(...result.items);
    if (result.errors.length > 0 && allItems.length === 0) break;
  }

  for (const attempt of releaseGroupAttempts) {
    const result = await runAttemptWithCategoryFallback(
      indexer,
      attempt,
      withoutCategoryFallback(options),
      attemptLimit,
      false
    );
    allDiagnostics.push(...result.diagnostics);
    allErrors.push(...result.errors);
    allItems.push(...result.items);
    if (result.errors.length > 0 && allItems.length === 0) break;
  }

  if (hasViableGameSearchItem(allItems, gameTitle)) {
    return { items: dedupeSearchItems(allItems), errors: allErrors, diagnostics: allDiagnostics };
  }

  for (const attempt of baseTitleAttempts) {
    const result = await runAttemptWithCategoryFallback(
      indexer,
      attempt,
      withoutCategoryFallback(options),
      attemptLimit,
      false
    );
    allDiagnostics.push(...result.diagnostics);
    allErrors.push(...result.errors);
    allItems.push(...result.items);
    if (result.errors.length > 0 && allItems.length === 0) break;
  }

  if (hasViableGameSearchItem(allItems, gameTitle)) {
    return { items: dedupeSearchItems(allItems), errors: allErrors, diagnostics: allDiagnostics };
  }

  const categoryWasExplicit = options.categoryWasExplicit ?? options.category !== undefined;
  if (categoryWasExplicit) {
    return { items: dedupeSearchItems(allItems), errors: allErrors, diagnostics: allDiagnostics };
  }

  for (const attempt of [...exactTitleAttempts, ...releaseGroupAttempts]) {
    const result = await runBroadAttempt(indexer, attempt, attemptLimit);
    allDiagnostics.push(...result.diagnostics);
    allErrors.push(...result.errors);
    allItems.push(...result.items);
    if (hasViableGameSearchItem(result.items, gameTitle) || result.errors.length > 0) break;
  }

  return { items: dedupeSearchItems(allItems), errors: allErrors, diagnostics: allDiagnostics };
}

export async function searchAllIndexers(
  options: AggregatedSearchOptions
): Promise<AggregatedSearchResults> {
  const enabledIndexers = await storage.getEnabledIndexers();
  const offset = options.offset || 0;
  const limit = options.limit || 50;
  const attemptLimit = Math.min(100, offset + limit);

  if (enabledIndexers.length === 0) {
    return {
      items: [],
      total: 0,
      offset,
      errors: ["No indexers configured"],
      diagnostics: { attempts: [] },
    };
  }

  const results = await Promise.all(
    enabledIndexers.map((indexer) => searchIndexerWithFallbacks(indexer, options, attemptLimit))
  );

  const combinedItems = dedupeSearchItems(results.flatMap((result) => result.items));
  const gameCategoryItems = combinedItems.filter(
    (item) => classifyIndexerCategories(item.category) === "game"
  );
  const removedNonGameCategoryCount = combinedItems.length - gameCategoryItems.length;
  const combinedErrors = Array.from(new Set(results.flatMap((result) => result.errors)));
  const diagnostics = results.flatMap((result) => result.diagnostics);

  for (const item of gameCategoryItems) {
    item.releaseDecision = evaluateRelease(
      {
        title: item.title,
        gameTitle: options.gameTitle ?? options.query,
        category: item.category,
        downloadType: item.downloadType,
        size: item.size,
        seeders: item.seeders,
        grabs: item.grabs,
        files: item.files,
        poster: item.poster,
        uploader: item.uploader,
        group: item.group,
        expectedSize: options.expectedSize,
        xrelTrustedReleaseTitles: options.xrelTrustedReleaseTitles,
        xrelReleaseMatches: options.xrelReleaseMatches,
        preferredPlatform:
          options.releaseProfile?.preferredPlatform ?? DEFAULT_RELEASE_PROFILE.preferredPlatform,
      },
      options.releaseProfile ?? DEFAULT_RELEASE_PROFILE,
      options.customFormats ?? DEFAULT_CUSTOM_FORMATS
    );
  }

  const titleMatchedItems = gameCategoryItems.filter((item) => {
    const titleMatch = item.releaseDecision?.titleMatch;
    return titleMatch !== "mismatch" && titleMatch !== "ambiguous-title";
  });
  const removedTitleMismatchCount = gameCategoryItems.length - titleMatchedItems.length;

  titleMatchedItems.sort(searchItemSort);
  const xrelQueryAttempts = buildIndexerSearchQueryAttempts({
    query: options.query,
    xrelSearchReleaseTitles: options.xrelSearchReleaseTitles,
    xrelTrustedReleaseTitles: options.xrelTrustedReleaseTitles,
    customFormats: options.customFormats,
  }).filter((attempt) => attempt.source === "xrel-release-name");
  const releaseGroupSearchTerms = getReleaseGroupSearchTerms(options.customFormats ?? []);
  const xrelMatchedReleaseTitles = Array.from(
    new Set(
      titleMatchedItems
        .map((item) => item.releaseDecision?.xrelMatchedRelease)
        .filter((title): title is string => Boolean(title))
    )
  );

  return {
    items: titleMatchedItems.slice(offset, offset + limit),
    total: titleMatchedItems.length,
    offset,
    errors: combinedErrors,
    diagnostics: {
      attempts: diagnostics,
      removedNonGameCategoryCount,
      removedTitleMismatchCount,
      ...(options.xrelTrustedReleaseTitles
        ? { xrelTrustedReleaseCount: options.xrelTrustedReleaseTitles.length }
        : {}),
      ...(options.xrelSearchReleaseTitles
        ? { xrelCandidateReleaseCount: options.xrelSearchReleaseTitles.length }
        : {}),
      ...(xrelQueryAttempts.length > 0
        ? { xrelSearchedReleaseTitles: xrelQueryAttempts.map((attempt) => attempt.query) }
        : {}),
      ...(xrelMatchedReleaseTitles.length > 0 ? { xrelMatchedReleaseTitles } : {}),
      ...(releaseGroupSearchTerms.length > 0
        ? { releaseGroupSearchedTerms: releaseGroupSearchTerms }
        : {}),
      usenetPosterEmailsAreTrusted: false,
    },
  };
}

/**
 * Filters search items by removing any whose title appears in the blacklist set.
 */
export function filterBlacklistedReleases(
  items: SearchItem[],
  blacklisted: Set<string>
): SearchItem[] {
  return blacklisted.size > 0 ? items.filter((item) => !blacklisted.has(item.title)) : items;
}
