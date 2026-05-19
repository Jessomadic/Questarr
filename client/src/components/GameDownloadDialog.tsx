import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuPortal,
} from "@/components/ui/dropdown-menu";
import { MultiSelect } from "@/components/ui/multi-select";
import { Label } from "@/components/ui/label";
import {
  Download,
  Loader2,
  PackagePlus,
  SlidersHorizontal,
  Newspaper,
  Magnet,
  MoreVertical,
  Copy,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Activity,
  Ban,
  Info,
  Radiation,
  RefreshCw,
} from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  type Game,
  type GameDownload,
  type Indexer,
  type UserSettings,
  type Downloader,
  type SearchDiagnostics,
  downloadRulesSchema,
} from "@shared/schema";
import { groupDownloadsByCategory, type DownloadCategory } from "@shared/download-categorizer";
import type { ReleaseDecision } from "@shared/release-profiles";
import { parseReleaseMetadata, matchesPlatformFilter, normalizeTitle } from "@shared/title-utils";

interface DownloadItem {
  title: string;
  link: string;
  pubDate: string;
  description?: string;
  category?: string[];
  size?: number;
  seeders?: number;
  leechers?: number;
  downloadVolumeFactor?: number;
  uploadVolumeFactor?: number;
  guid?: string;
  comments?: string;
  indexerId?: string;
  indexerName?: string;
  downloadType?: "torrent" | "usenet";
  // Usenet-specific fields
  grabs?: number;
  age?: number;
  files?: number;
  poster?: string;
  group?: string;
  releaseDecision?: ReleaseDecision;
  querySource?: "title" | "normalized-title" | "base-title" | "release-group" | "xrel-release-name";
  querySources?: Array<
    "title" | "normalized-title" | "base-title" | "release-group" | "xrel-release-name"
  >;
  matchedQueries?: string[];
}

interface SearchResult {
  items: DownloadItem[];
  total: number;
  offset: number;
  blacklistedCount?: number;
  errors?: string[];
  diagnostics?: SearchDiagnostics;
  cache?: {
    hit: boolean;
    cachedAt?: string;
    expiresAt?: string;
  };
}

/**
 * "game"    — search for the base game (all release categories, bundle-with-updates flow).
 * "updates" — search only for updates/patches, ordered to match the release group
 *             of what was already downloaded for this game (e.g. RUNE, ElAmigos).
 */
type DownloadDialogMode = "game" | "updates";

interface GameDownloadDialogProps {
  game: Game | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: DownloadDialogMode;
}

const ALL_CATEGORIES: DownloadCategory[] = ["main", "update", "dlc", "extra"];

function defaultVisibleCategories(mode: DownloadDialogMode): Set<DownloadCategory> {
  return mode === "updates" ? new Set<DownloadCategory>(["update"]) : new Set(ALL_CATEGORIES);
}

function formatDate(dateString: string): string {
  try {
    return new Date(dateString).toLocaleDateString();
  } catch {
    return dateString;
  }
}

function querySourceLabel(source: DownloadItem["querySource"]): string {
  if (source === "xrel-release-name") return "xREL query";
  if (source === "release-group") return "Release group query";
  if (source === "normalized-title") return "Normalized title";
  if (source === "base-title") return "Base title";
  return "Title query";
}

import { apiRequest } from "@/lib/queryClient";
import { useDebounce } from "@/hooks/use-debounce";
import { formatBytes, formatAge, isUsenetItem } from "@/lib/downloads-utils";

export default function GameDownloadDialog({
  game,
  open,
  onOpenChange,
  mode = "game",
}: GameDownloadDialogProps) {
  const isUpdatesMode = mode === "updates";
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [downloadingGuid, setDownloadingGuid] = useState<string | null>(null);
  const [showBundleDialog, setShowBundleDialog] = useState(false);
  const [selectedMainDownload, setSelectedMainDownload] = useState<DownloadItem | null>(null);
  const [isDirectDownloadMode, setIsDirectDownloadMode] = useState(false);
  const [selectedUpdateIndices, setSelectedUpdateIndices] = useState<Set<number>>(new Set());

  // Filter states
  const [minSeeders, setMinSeeders] = useState<number>(0);
  const meetsSeederThreshold = useCallback(
    (t: DownloadItem) => isUsenetItem(t) || (t.seeders ?? 0) >= minSeeders,
    [minSeeders]
  );
  const [selectedIndexer, setSelectedIndexer] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"score" | "seeders" | "date" | "size">("score");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [showFilters, setShowFilters] = useState(false);
  const [expectedSizeGb, setExpectedSizeGb] = useState("");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [visibleCategories, setVisibleCategories] = useState<Set<DownloadCategory>>(() =>
    defaultVisibleCategories(mode)
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  // Tracks whether platform preselection has been applied this dialog session to prevent
  // re-applying it (and overriding the user's manual choice) if userSettings refetches.
  const platformPreselectedRef = useRef(false);
  // Tracks whether the /api/games invalidation has already fired for this dialog session
  // to avoid re-invalidating (and re-rendering the full library) on every new search result.
  const hasInvalidatedRef = useRef(false);

  const setDefaults = useCallback(() => {
    setSearchQuery("");
    setShowBundleDialog(false);
    setSelectedMainDownload(null);
    setIsDirectDownloadMode(false);
    setSelectedUpdateIndices(new Set());
    setMinSeeders(0);
    setSelectedIndexer("all");
    setSortBy("score");
    setSortOrder("desc");
    setShowFilters(false);
    setExpectedSizeGb("");
    setVisibleCategories(defaultVisibleCategories(mode));
    setSelectedPlatforms([]);
    platformPreselectedRef.current = false;
    hasInvalidatedRef.current = false;
  }, [mode]);

  const { data: userSettings } = useQuery<UserSettings>({
    queryKey: ["/api/settings"],
    enabled: open,
  });

  const applyDownloadRules = useCallback(() => {
    if (userSettings?.downloadRules) {
      try {
        const rules = downloadRulesSchema.parse(JSON.parse(userSettings.downloadRules));
        setMinSeeders(rules.minSeeders);
        setSortBy(rules.sortBy);
        setSortOrder("desc"); // Default to desc when applying rules
        // In updates mode the category is fixed to "update"; don't let saved
        // download rules widen it back to the full set.
        if (rules.visibleCategories && !isUpdatesMode) {
          setVisibleCategories(new Set(rules.visibleCategories as DownloadCategory[]));
        }
      } catch (error) {
        console.warn("Failed to apply download rules from settings", error);
      }
    }
    if (userSettings?.preferredPlatform && !platformPreselectedRef.current) {
      setSelectedPlatforms([userSettings.preferredPlatform]);
      platformPreselectedRef.current = true;
    }
  }, [userSettings?.downloadRules, userSettings?.preferredPlatform, isUpdatesMode]);

  // Initialize search query only when the dialog opens or game changes — not on settings refetch.
  // Keeping this separate from applyDownloadRules prevents a settings re-fetch (e.g. on window
  // focus) from overwriting a query the user has already edited.
  useEffect(() => {
    if (open && game) {
      setSearchQuery(game.title);
      setRefreshNonce(0);
    } else if (!open) {
      setDefaults();
      setRefreshNonce(0);
    }
  }, [open, game, setDefaults]);

  // Apply download rules whenever settings load or change (applyDownloadRules identity changes
  // whenever its userSettings deps change, so this fires at the right times).
  useEffect(() => {
    if (open && game) {
      applyDownloadRules();
    }
  }, [open, game, applyDownloadRules]);

  const expectedSizeBytes = useMemo(() => {
    const parsed = Number(expectedSizeGb);
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return Math.round(parsed * 1024 ** 3);
  }, [expectedSizeGb]);

  const searchQueryKey = useMemo(() => {
    const params = new URLSearchParams({ query: debouncedSearchQuery });
    if (game?.id) params.set("gameId", game.id);
    if (expectedSizeBytes) params.set("expectedSize", String(expectedSizeBytes));
    if (refreshNonce > 0) params.set("refresh", String(refreshNonce));
    return `/api/search?${params.toString()}`;
  }, [debouncedSearchQuery, expectedSizeBytes, game?.id, refreshNonce]);

  const {
    data: searchResults,
    isLoading: isSearching,
    isFetching: isFetchingResults,
    isError: isSearchError,
    error: searchError,
    refetch: refetchSearch,
  } = useQuery<SearchResult>({
    queryKey: [searchQueryKey],
    enabled: open && debouncedSearchQuery.trim().length > 0,
  });

  // When a canonical search (game title = search query) returns results, refresh the games list
  // so the "Has results" badge reflects the updated searchResultsAvailable flag from the server.
  // Only invalidate once per dialog session to avoid re-rendering the full library on every result.
  useEffect(() => {
    if (!searchResults || !game) return;
    if (searchResults.items.length === 0) return;
    if (hasInvalidatedRef.current) return;
    if (normalizeTitle(debouncedSearchQuery) !== normalizeTitle(game.title)) return;
    hasInvalidatedRef.current = true;
    queryClient.invalidateQueries({ queryKey: ["/api/games"] });
  }, [searchResults, game, debouncedSearchQuery, queryClient]);

  const { data: enabledIndexers } = useQuery<Indexer[]>({
    queryKey: ["/api/indexers/enabled"],
    enabled: open,
  });

  const { data: downloaders = [] } = useQuery<Downloader[]>({
    queryKey: ["/api/downloaders/enabled"],
    enabled: open,
  });

  // In updates mode, look at what was already grabbed for this game so we can
  // surface matching-group updates first (RUNE update for a RUNE install, etc.).
  const { data: gameDownloads = [] } = useQuery<GameDownload[]>({
    queryKey: [`/api/games/${game?.id}/downloads`],
    enabled: open && isUpdatesMode && Boolean(game?.id),
  });

  // Release group(s) of the already-downloaded release(s), normalized for matching.
  const installedGroups = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const d of gameDownloads) {
      const group = parseReleaseMetadata(d.downloadTitle).group;
      if (!group) continue;
      const key = group.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, group);
    }
    return byKey;
  }, [gameDownloads]);

  const installedGroupLabels = useMemo(
    () => Array.from(installedGroups.values()),
    [installedGroups]
  );

  const itemMatchesInstalledGroup = useCallback(
    (title: string) => {
      if (installedGroups.size === 0) return false;
      const group = parseReleaseMetadata(title).group;
      return Boolean(group && installedGroups.has(group.toLowerCase()));
    },
    [installedGroups]
  );

  // Categorize downloads
  const categorizedDownloads = useMemo(() => {
    if (!searchResults?.items) return { main: [], update: [], dlc: [], extra: [] };
    return groupDownloadsByCategory(searchResults.items);
  }, [searchResults?.items]);

  const availableIndexers = useMemo(() => {
    if (!searchResults?.items) return [];
    const indexers = new Set(searchResults.items.map((item) => item.indexerName).filter(Boolean));

    if (enabledIndexers) {
      const enabledNames = new Set(enabledIndexers.map((i) => i.name));
      return Array.from(indexers)
        .filter((name) => enabledNames.has(name as string))
        .sort();
    }

    return Array.from(indexers).sort();
  }, [searchResults?.items, enabledIndexers]);

  // Pre-calculate release metadata once per item to avoid repeated regex operations
  const itemsMetadata = useMemo(() => {
    if (!searchResults?.items) return new Map<string, ReturnType<typeof parseReleaseMetadata>>();
    return new Map(
      searchResults.items.map((item) => [item.title, parseReleaseMetadata(item.title)])
    );
  }, [searchResults?.items]);

  const availablePlatforms = useMemo(() => {
    const metas = Array.from(itemsMetadata.values());
    const platforms = new Set(
      metas.map((meta) => meta.platform).filter((p): p is string => Boolean(p))
    );
    // PC also covers releases with no detected platform — add it when such items exist
    if (metas.some((meta) => !meta.platform)) {
      platforms.add("PC");
    }
    return Array.from(platforms)
      .sort((a, b) => a.localeCompare(b))
      .map((p) => ({ label: p, value: p }));
  }, [itemsMetadata]);

  // Apply filters and sorting
  const filteredCategorizedDownloads = useMemo(() => {
    const filtered: Record<DownloadCategory, DownloadItem[]> = {
      main: [],
      update: [],
      dlc: [],
      extra: [],
    };

    for (const [category, downloads] of Object.entries(categorizedDownloads) as [
      DownloadCategory,
      DownloadItem[],
    ][]) {
      if (!visibleCategories.has(category)) continue;

      filtered[category] = downloads
        .filter((t) => meetsSeederThreshold(t))
        .filter((t) => selectedIndexer === "all" || t.indexerName === selectedIndexer)
        .filter((t) => {
          if (selectedPlatforms.length === 0) return true;
          const platform = itemsMetadata.get(t.title)?.platform;
          return selectedPlatforms.some((sp) => matchesPlatformFilter(platform, sp));
        })
        .sort((a, b) => {
          // In updates mode, releases from the same group as the installed copy
          // always float to the top, regardless of the chosen sort field.
          if (isUpdatesMode && installedGroups.size > 0) {
            const groupRank =
              Number(itemMatchesInstalledGroup(b.title)) -
              Number(itemMatchesInstalledGroup(a.title));
            if (groupRank !== 0) return groupRank;
          }
          let comparison = 0;
          if (sortBy === "score") {
            comparison =
              Number(b.releaseDecision?.accepted ?? false) -
              Number(a.releaseDecision?.accepted ?? false);
            if (comparison === 0) {
              comparison = (b.releaseDecision?.score ?? 0) - (a.releaseDecision?.score ?? 0);
            }
            if (comparison === 0) {
              const aHealth = isUsenetItem(a) ? (a.grabs ?? 0) : (a.seeders ?? 0);
              const bHealth = isUsenetItem(b) ? (b.grabs ?? 0) : (b.seeders ?? 0);
              comparison = bHealth - aHealth;
            }
          } else if (sortBy === "seeders") {
            // Health metric: seeders for torrents, grabs for Usenet
            const aHealth = isUsenetItem(a) ? (a.grabs ?? 0) : (a.seeders ?? 0);
            const bHealth = isUsenetItem(b) ? (b.grabs ?? 0) : (b.seeders ?? 0);
            comparison = bHealth - aHealth;
          } else if (sortBy === "date") {
            comparison = new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime();
          } else {
            // size
            comparison = (b.size ?? 0) - (a.size ?? 0);
          }
          return sortOrder === "desc" ? comparison : -comparison;
        });
    }

    return filtered;
  }, [
    categorizedDownloads,
    itemsMetadata,
    meetsSeederThreshold,
    selectedIndexer,
    sortBy,
    sortOrder,
    visibleCategories,
    selectedPlatforms,
    isUpdatesMode,
    installedGroups,
    itemMatchesInstalledGroup,
  ]);

  const totalFilteredDownloads = useMemo(
    () => Object.values(filteredCategorizedDownloads).reduce((sum, arr) => sum + arr.length, 0),
    [filteredCategorizedDownloads]
  );

  const resetSearchFilters = useCallback(() => {
    setMinSeeders(0);
    setSelectedIndexer("all");
    setSelectedPlatforms([]);
    setExpectedSizeGb("");
    setVisibleCategories(defaultVisibleCategories(mode));
  }, [mode]);

  const formatDiagnosticCategories = useCallback((categories: string[] | null) => {
    if (categories === null) return "all categories";
    return categories.join(", ");
  }, []);

  // Sorted items for display (by date)
  const _sortedItems = useMemo(() => {
    if (!searchResults?.items) return [];
    return [...searchResults.items].sort((a, b) => {
      const dateA = new Date(a.pubDate).getTime();
      const dateB = new Date(b.pubDate).getTime();
      return dateB - dateA;
    });
  }, [searchResults?.items]);

  const downloadMutation = useMutation({
    mutationFn: async (downloads: DownloadItem[]) => {
      // Download multiple items sequentially
      const results = [];
      for (const download of downloads) {
        const response = await apiRequest("POST", "/api/downloads", {
          url: download.link,
          title: download.title,
          gameId: game?.id,
          downloadType: isUsenetItem(download) ? "usenet" : "torrent",
        });
        results.push(await response.json());
      }
      return results;
    },
    onSuccess: (results, variables) => {
      const successfulResults = results.filter((r) => r.success);
      const successCount = successfulResults.length;
      const failedResults = results
        .map((r, i) => ({ result: r, download: variables[i] }))
        .filter(({ result }) => !result.success);
      if (successCount === 0) {
        toast({ title: "Failed to start download", variant: "destructive" });
        return;
      }
      const downloaderNames = Array.from(
        new Set(successfulResults.map((r) => r.downloaderName).filter(Boolean))
      );
      const titleSuffix = downloaderNames.length === 1 ? ` to ${downloaderNames[0]}` : "";
      toast({
        title: `${successCount} download(s) sent${titleSuffix}`,
        description:
          results.length > 1 ? `Added ${successCount} of ${results.length} downloads` : undefined,
      });
      if (failedResults.length > 0) {
        toast({
          title: `${failedResults.length} download(s) failed`,
          description: failedResults.map(({ download }) => download.title).join(", "),
          variant: "destructive",
        });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/downloads"] });
      queryClient.invalidateQueries({ queryKey: ["/api/downloads/summary"] });
      if (game?.id) {
        queryClient.invalidateQueries({ queryKey: [`/api/games/${game.id}/downloads`] });
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to start download",
        description: error.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setDownloadingGuid(null);
      setShowBundleDialog(false);
      setSelectedMainDownload(null);
    },
  });

  const sendToDownloaderMutation = useMutation({
    mutationFn: async ({
      download,
      downloaderId,
    }: {
      download: DownloadItem;
      downloaderId: string;
      downloaderName: string;
    }) => {
      const response = await apiRequest("POST", `/api/downloaders/${downloaderId}/downloads`, {
        url: download.link,
        title: download.title,
        gameId: game?.id,
        downloadType: isUsenetItem(download) ? "usenet" : "torrent",
      });
      return response.json();
    },
    onSuccess: (result, variables) => {
      if (result.success) {
        toast({ title: `Download sent to ${variables.downloaderName}` });
        queryClient.invalidateQueries({ queryKey: ["/api/downloads"] });
        queryClient.invalidateQueries({ queryKey: ["/api/downloads/summary"] });
        if (game?.id) {
          queryClient.invalidateQueries({ queryKey: [`/api/games/${game.id}/downloads`] });
        }
      } else {
        toast({ title: result.message || "Failed to start download", variant: "destructive" });
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to start download",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const blacklistMutation = useMutation({
    mutationFn: async (item: DownloadItem) => {
      if (!game) throw new Error("No game context");
      await apiRequest("POST", `/api/games/${game.id}/blacklist`, {
        releaseTitle: item.title,
        indexerName: item.indexerName ?? null,
      });
    },
    onSuccess: (_data, item) => {
      queryClient.setQueryData<SearchResult>([searchQueryKey], (old) => {
        if (!old) return old;
        return { ...old, items: old.items.filter((i) => i.title !== item.title) };
      });
      queryClient.invalidateQueries({ queryKey: ["/api/blacklist"] });
      // Re-fetch the search so the server can recalculate searchResultsAvailable
      // with the updated blacklist applied (blacklisted item is now excluded server-side).
      queryClient.invalidateQueries({ queryKey: [searchQueryKey] });
      toast({ description: "Release blacklisted" });
    },
    onError: () => {
      toast({ variant: "destructive", description: "Failed to blacklist release" });
    },
  });

  const handleDownload = (download: DownloadItem) => {
    // Updates mode only ever lists updates — there is no base game to bundle,
    // so always download the selected release directly.
    if (isUpdatesMode) {
      setDownloadingGuid(download.guid || download.link);
      downloadMutation.mutate([download]);
      return;
    }
    // Check if this is a main game download and we have updates available
    if (categorizedDownloads.update.length > 0) {
      const downloadCategory = groupDownloadsByCategory([download]);

      if (downloadCategory.main.length > 0) {
        // This is a main game download, ask if user wants to include updates
        setSelectedMainDownload(download);
        setIsDirectDownloadMode(false);
        // Select all updates by default
        setSelectedUpdateIndices(new Set(filteredCategorizedDownloads.update.map((_, i) => i)));
        setShowBundleDialog(true);
        return;
      }
    }

    // Otherwise, download normally
    setDownloadingGuid(download.guid || download.link);
    downloadMutation.mutate([download]);
  };

  const handleBundleDownload = (includeUpdates: boolean) => {
    if (!selectedMainDownload) return;

    const guid = selectedMainDownload.guid || selectedMainDownload.link;
    setDownloadingGuid(guid);

    if (includeUpdates && selectedUpdateIndices.size > 0) {
      // Download main game + selected updates
      const selectedUpdates = Array.from(selectedUpdateIndices).map(
        (i) => filteredCategorizedDownloads.update[i]
      );
      downloadMutation.mutate([selectedMainDownload, ...selectedUpdates]);
    } else {
      // Download only main game
      downloadMutation.mutate([selectedMainDownload]);
    }
  };

  const downloadFile = (download: DownloadItem) => {
    const link = document.createElement("a");
    link.href = download.link;
    const isUsenet = isUsenetItem(download);
    link.download = `${download.title}.${isUsenet ? "nzb" : "torrent"}`;
    link.target = "_blank";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Unused currently, can this be removed?
  const _handleDirectDownload = (download: DownloadItem) => {
    // Check if this is a main game download and we have updates available
    if (categorizedDownloads.update.length > 0) {
      const downloadCategory = groupDownloadsByCategory([download]);

      if (downloadCategory.main.length > 0) {
        // This is a main game download, ask if user wants to include updates
        setSelectedMainDownload(download);
        setIsDirectDownloadMode(true);
        // Select all updates by default
        setSelectedUpdateIndices(new Set(filteredCategorizedDownloads.update.map((_, i) => i)));
        setShowBundleDialog(true);
        return;
      }
    }

    // Otherwise, download normally
    downloadFile(download);
    toast({
      title: "Download started",
      description: "File download initiated",
    });
  };

  // Unused currently, can this be removed?
  const _handleDirectDownloadWithUpdates = async (mainDownload: DownloadItem) => {
    // Check if there are updates to bundle
    if (categorizedDownloads.update.length === 0) {
      downloadFile(mainDownload);
      toast({
        title: "Download started",
        description: "File download initiated",
      });
      return;
    }

    setSelectedMainDownload(mainDownload);
    setIsDirectDownloadMode(true);
    // Select all updates by default
    setSelectedUpdateIndices(new Set(filteredCategorizedDownloads.update.map((_, i) => i)));
    setShowBundleDialog(true);
  };

  const handleBundleDirectDownload = async (includeUpdates: boolean) => {
    if (!selectedMainDownload) return;

    if (includeUpdates && selectedUpdateIndices.size > 0) {
      // Download selected updates as a ZIP bundle
      const selectedUpdates = Array.from(selectedUpdateIndices).map(
        (i) => filteredCategorizedDownloads.update[i]
      );
      const downloads = [selectedMainDownload, ...selectedUpdates];

      try {
        const response = await apiRequest("POST", "/api/downloads/bundle", { downloads });

        // Download the ZIP file
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${selectedMainDownload.title}-bundle.zip`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        toast({
          title: `Bundle downloaded`,
          description: `ZIP file with ${downloads.length} item(s)`,
        });
      } catch (error) {
        toast({
          title: "Failed to create bundle",
          description: error instanceof Error ? error.message : "Unknown error",
          variant: "destructive",
        });
      }
    } else {
      downloadFile(selectedMainDownload);
      toast({
        title: "Download started",
        description: "File download initiated",
      });
    }

    setShowBundleDialog(false);
    setSelectedMainDownload(null);
  };

  const toggleUpdateSelection = (index: number) => {
    setSelectedUpdateIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const selectAllUpdates = () => {
    setSelectedUpdateIndices(new Set(filteredCategorizedDownloads.update.map((_, i) => i)));
  };

  const deselectAllUpdates = () => {
    setSelectedUpdateIndices(new Set());
  };

  const toggleCategory = (category: DownloadCategory) => {
    setVisibleCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  };

  const toggleSort = (field: "score" | "seeders" | "date" | "size") => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("desc");
    }
  };

  const SortHeader = ({
    field,
    label,
    className = "",
  }: {
    field: "score" | "seeders" | "date" | "size";
    label: string;
    className?: string;
  }) => (
    <button
      onClick={() => toggleSort(field)}
      className={cn(
        "flex items-center hover:text-foreground transition-colors uppercase tracking-wider font-bold",
        sortBy === field ? "text-foreground" : "text-muted-foreground/70",
        className
      )}
    >
      {label}
      {sortBy === field ? (
        sortOrder === "asc" ? (
          <ArrowUp className="h-3 w-3 ml-1" />
        ) : (
          <ArrowDown className="h-3 w-3 ml-1" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 ml-1 opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </button>
  );

  if (!game) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl max-h-[90vh] flex flex-col ">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle>
            {isUpdatesMode ? `Download Updates — ${game.title}` : `Download ${game.title}`}
          </DialogTitle>
          <DialogDescription>
            {isUpdatesMode ? (
              <>
                Updates and patches for this game.{" "}
                {installedGroupLabels.length > 0 ? (
                  <span className="text-muted-foreground/80">
                    Releases from your installed group (
                    <strong>{installedGroupLabels.join(", ")}</strong>) are shown first.
                  </span>
                ) : (
                  <span className="text-muted-foreground/80">
                    No downloaded release detected for this game yet, so updates are not grouped by
                    release.
                  </span>
                )}
              </>
            ) : (
              <>
                Search results for torrents and NZBs matching this game.{" "}
                <span className="text-muted-foreground/80">
                  Tip: Enable auto-download in Settings to automatically download new releases.
                </span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-shrink-0 mt-4 space-y-3">
          <Input
            type="text"
            placeholder="Search for downloads..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full"
          />

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFilters(!showFilters)}
              className="flex items-center gap-2"
            >
              <SlidersHorizontal className="h-4 w-4" />
              {showFilters ? "Hide Filters" : "Show Filters"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRefreshNonce((value) => value + 1)}
              disabled={isFetchingResults || debouncedSearchQuery.trim().length === 0}
              className="flex items-center gap-2"
            >
              {isFetchingResults ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Re-search
            </Button>
            {isFetchingResults && searchResults && (
              <Badge
                variant="secondary"
                className="flex items-center gap-1.5 text-xs"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="h-3 w-3 animate-spin" />
                Searching indexers…
              </Badge>
            )}
            {minSeeders > 0 && (
              <Badge variant="secondary" className="text-xs">
                Min Seeders: {minSeeders}
              </Badge>
            )}
            {searchResults?.cache?.hit && searchResults.cache.cachedAt && (
              <Badge variant="secondary" className="text-xs">
                Cached {new Date(searchResults.cache.cachedAt).toLocaleTimeString()}
              </Badge>
            )}
            {expectedSizeBytes && (
              <Badge variant="secondary" className="text-xs">
                Expected Size: {formatBytes(expectedSizeBytes)}
              </Badge>
            )}
            <Badge variant="outline" className="text-xs capitalize">
              Sorted by: {sortBy} ({sortOrder === "asc" ? "Asc" : "Desc"})
            </Badge>
          </div>

          {showFilters && (
            <div className="grid grid-cols-4 gap-4 p-4 border rounded-md bg-muted/50">
              <div className="space-y-2">
                <Label htmlFor="indexer" className="text-sm">
                  Indexer
                </Label>
                <Select
                  value={selectedIndexer}
                  onValueChange={setSelectedIndexer}
                  disabled={availableIndexers.length === 1}
                >
                  <SelectTrigger id="indexer">
                    <SelectValue placeholder="All Indexers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">
                      {availableIndexers.length === 1 ? availableIndexers[0] : "All Indexers"}
                    </SelectItem>
                    {availableIndexers.length > 1 &&
                      availableIndexers.map((indexer) => (
                        <SelectItem key={indexer} value={indexer as string}>
                          {indexer}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-sm">Platform</Label>
                <MultiSelect
                  options={availablePlatforms}
                  selected={selectedPlatforms}
                  onChange={setSelectedPlatforms}
                  placeholder={
                    availablePlatforms.length === 0 ? "No platforms detected" : "All platforms"
                  }
                  className="w-full"
                  disabled={availablePlatforms.length === 0}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="minSeeders" className="text-sm">
                  Min Seeders
                </Label>
                <Input
                  id="minSeeders"
                  type="number"
                  min="0"
                  value={minSeeders}
                  onChange={(e) => setMinSeeders(parseInt(e.target.value) || 0)}
                  className="w-full"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="expectedSizeGb" className="text-sm">
                  Expected Size (GB)
                </Label>
                <Input
                  id="expectedSizeGb"
                  type="number"
                  min="0"
                  step="0.1"
                  value={expectedSizeGb}
                  onChange={(e) => setExpectedSizeGb(e.target.value)}
                  placeholder="Optional"
                  className="w-full"
                />
              </div>

              <div className="col-span-4 space-y-2">
                <Label className="text-sm">Categories</Label>
                <div className="flex flex-wrap gap-2">
                  {(["main", "update", "dlc", "extra"] as const).map((cat) => (
                    <div key={cat} className="flex items-center">
                      <Checkbox
                        id={`cat-${cat}`}
                        checked={visibleCategories.has(cat)}
                        onCheckedChange={() => toggleCategory(cat)}
                      />
                      <label
                        htmlFor={`cat-${cat}`}
                        className="ml-2 text-sm cursor-pointer capitalize"
                      >
                        {cat === "main"
                          ? "Main Game"
                          : cat === "update"
                            ? "Updates"
                            : cat === "dlc"
                              ? "DLC"
                              : "Extras"}
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 mt-4 overflow-y-auto min-h-0">
          <div className="space-y-4 pr-4">
            {(isSearching || (isFetchingResults && !searchResults)) && !isSearchError && (
              <div
                className="flex flex-col items-center justify-center gap-3 py-12"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Searching indexers…</span>
              </div>
            )}

            {isSearchError && (
              <Card className="border-destructive/40">
                <CardHeader>
                  <CardTitle className="text-destructive">Indexer search failed</CardTitle>
                  <CardDescription>
                    {searchError instanceof Error
                      ? searchError.message
                      : "The server could not complete the indexer search. Please try again."}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => refetchSearch()}
                    className="gap-2"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Retry search
                  </Button>
                </CardContent>
              </Card>
            )}

            {!isSearching &&
              !isSearchError &&
              searchResults &&
              searchResults.items.length === 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>No Results Found</CardTitle>
                    <CardDescription>
                      {searchResults.blacklistedCount
                        ? `${searchResults.blacklistedCount} release(s) were found but are all blacklisted. Review your blacklist in the game settings.`
                        : searchResults.diagnostics?.removedTitleMismatchCount
                          ? `${searchResults.diagnostics.removedTitleMismatchCount} game-category release(s) were returned, but they did not match the requested game title.`
                          : searchResults.diagnostics?.removedNonGameCategoryCount
                            ? `${searchResults.diagnostics.removedNonGameCategoryCount} release(s) were returned, but none were in a recognized games category.`
                            : "No releases were returned by the enabled indexers for the attempted queries and category scopes."}
                    </CardDescription>
                  </CardHeader>
                  {searchResults.diagnostics?.attempts &&
                    searchResults.diagnostics.attempts.length > 0 && (
                      <CardContent>
                        <div className="space-y-2 text-xs text-muted-foreground">
                          {searchResults.diagnostics.xrelSearchedReleaseTitles &&
                            searchResults.diagnostics.xrelSearchedReleaseTitles.length > 0 && (
                              <div className="rounded border bg-muted/30 p-2">
                                <div className="font-medium text-foreground">
                                  xREL release-name queries
                                </div>
                                <div>
                                  {searchResults.diagnostics.xrelSearchedReleaseTitles.join(", ")}
                                </div>
                              </div>
                            )}
                          {searchResults.diagnostics.releaseGroupSearchedTerms &&
                            searchResults.diagnostics.releaseGroupSearchedTerms.length > 0 && (
                              <div className="rounded border bg-muted/30 p-2">
                                <div className="font-medium text-foreground">
                                  Release group query terms
                                </div>
                                <div>
                                  {searchResults.diagnostics.releaseGroupSearchedTerms.join(", ")}
                                </div>
                              </div>
                            )}
                          {searchResults.diagnostics.usenetPosterEmailsAreTrusted === false && (
                            <div className="rounded border bg-muted/30 p-2">
                              <div className="font-medium text-foreground">
                                Usenet poster emails are scoring signals only
                              </div>
                              <div>
                                Poster email fields are not treated as verified uploader identities.
                              </div>
                            </div>
                          )}
                          {searchResults.diagnostics.attempts.map((attempt, index) => (
                            <div
                              key={`${attempt.indexerName}-${attempt.query}-${index}`}
                              className="rounded border bg-muted/30 p-2"
                            >
                              <div className="font-medium text-foreground">
                                {attempt.indexerName} - {attempt.protocol}
                              </div>
                              <div>Source: {querySourceLabel(attempt.querySource)}</div>
                              <div>Query: {attempt.query}</div>
                              <div>
                                Categories: {formatDiagnosticCategories(attempt.categories)}
                              </div>
                              <div>
                                Returned: {attempt.rawCount} | Kept: {attempt.keptCount}
                              </div>
                              {attempt.error && (
                                <div className="text-destructive">Error: {attempt.error}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    )}
                </Card>
              )}

            {!isSearching &&
              searchResults &&
              searchResults.items.length > 0 &&
              (() => {
                const totalFiltered = totalFilteredDownloads;
                // Count items that pass all active filters *except* platform so the banner
                // only appears when platform filtering is specifically the cause of an empty
                // list, not when other filters (e.g. minSeeders) already hide everything.
                const totalWithoutPlatformFilter = Object.entries(categorizedDownloads).reduce(
                  (sum, [cat, downloads]) => {
                    if (!visibleCategories.has(cat as DownloadCategory)) return sum;
                    return (
                      sum +
                      downloads
                        .filter((t) => meetsSeederThreshold(t))
                        .filter(
                          (t) => selectedIndexer === "all" || t.indexerName === selectedIndexer
                        ).length
                    );
                  },
                  0
                );
                const platformFilterHidesAll =
                  selectedPlatforms.length > 0 &&
                  totalFiltered === 0 &&
                  totalWithoutPlatformFilter > 0;
                const filtersHideAll = totalFiltered === 0 && searchResults.items.length > 0;
                return (
                  <div className="space-y-8">
                    {filtersHideAll && (
                      <div className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="flex-1">
                          <div className="font-medium text-amber-200">
                            Results were returned, but your current filters hide all of them.
                          </div>
                          <div className="mt-1">
                            Reset platform, indexer, seeder, and content-type filters to inspect the
                            scored results.
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={resetSearchFilters}
                        >
                          Reset filters
                        </Button>
                      </div>
                    )}
                    {/* Platform filter banner: shown when the preferred platform leaves no results */}
                    {platformFilterHidesAll && !filtersHideAll && (
                      <div className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="flex-1">
                          <span>
                            No results match your preferred platform (
                            <strong>{selectedPlatforms.join(", ")}</strong>).
                          </span>{" "}
                          <button
                            type="button"
                            className="underline hover:text-amber-100 transition-colors"
                            onClick={() => setSelectedPlatforms([])}
                          >
                            Show all results
                          </button>
                        </div>
                      </div>
                    )}
                    {/* Render each category separately */}
                    {!filtersHideAll &&
                      (["main", "update", "dlc", "extra"] as const).map((category) => {
                        const downloadsInCategory = filteredCategorizedDownloads[category] || [];
                        if (downloadsInCategory.length === 0) return null;

                        return (
                          <div key={category} className="relative">
                            {/* Category Header */}
                            <div className="flex items-center gap-2 mb-3 px-1">
                              <h3 className="font-bold text-lg capitalize tracking-tight">
                                {category === "main"
                                  ? "Main Game"
                                  : category === "update"
                                    ? "Updates & Patches"
                                    : category === "dlc"
                                      ? "DLC & Expansions"
                                      : "Extras"}
                              </h3>
                              <Badge variant="secondary" className="text-xs font-semibold">
                                {downloadsInCategory.length}
                              </Badge>
                            </div>

                            {/* Downloads in this category */}
                            <div className="border rounded-md divide-y mb-4 bg-card">
                              {/* Sticky Sort Header */}
                              <div className="sticky top-0 z-10 bg-muted/95 backdrop-blur-md p-3 text-xs font-bold flex items-center px-4 border-b rounded-t-md group">
                                <div className="flex-1 flex items-center">
                                  <span className="text-muted-foreground/70 uppercase tracking-widest">
                                    Release Information
                                  </span>
                                </div>
                                <div className="flex items-center gap-6 md:gap-10">
                                  <SortHeader
                                    field="score"
                                    label="Score"
                                    className="min-w-[70px] justify-end"
                                  />
                                  <SortHeader
                                    field="date"
                                    label="Date"
                                    className="min-w-[70px] justify-end"
                                  />
                                  <SortHeader
                                    field="size"
                                    label="Size"
                                    className="min-w-[70px] justify-end"
                                  />
                                  <SortHeader
                                    field="seeders"
                                    label="Health"
                                    className="min-w-[70px] justify-end"
                                  />
                                  <div className="w-[80px] text-right text-muted-foreground/70 uppercase tracking-widest">
                                    Actions
                                  </div>
                                </div>
                              </div>

                              {downloadsInCategory.map((download: DownloadItem) => {
                                const isUsenet = isUsenetItem(download);
                                const metadata =
                                  itemsMetadata.get(download.title) ??
                                  parseReleaseMetadata(download.title);

                                // Health calculation
                                let healthColor = "text-muted-foreground";

                                if (isUsenet) {
                                  const grabs = download.grabs ?? 0;
                                  if (grabs > 100) healthColor = "text-green-500";
                                  else if (grabs > 20) healthColor = "text-amber-500";
                                  else healthColor = "text-red-500";
                                } else {
                                  const seeders = download.seeders ?? 0;
                                  if (seeders >= 20) healthColor = "text-green-500";
                                  else if (seeders >= 5) healthColor = "text-amber-500";
                                  else healthColor = "text-red-500";
                                }

                                const pubDate = new Date(download.pubDate);
                                const hoursOld =
                                  (Date.now() - pubDate.getTime()) / (1000 * 60 * 60);
                                const isNew = hoursOld <= 24;

                                return (
                                  <div
                                    key={download.guid || download.link}
                                    className="p-4 text-sm hover:bg-muted/30 transition-colors group/row"
                                  >
                                    <div className="flex items-center gap-4">
                                      {/* Left Side: Title and Metadata */}
                                      <div className="flex-1 min-w-0 space-y-1">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <Tooltip>
                                            <TooltipTrigger asChild>
                                              <div
                                                className={cn(
                                                  "h-5 w-5 flex items-center justify-center rounded-full flex-shrink-0",
                                                  isUsenet ? "text-amber-500" : "text-violet-500"
                                                )}
                                              >
                                                {isUsenet ? (
                                                  <Newspaper className="h-4 w-4" />
                                                ) : (
                                                  <Magnet className="h-4 w-4" />
                                                )}
                                              </div>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                              {isUsenet ? "Usenet (NZB)" : "Torrent"}
                                            </TooltipContent>
                                          </Tooltip>

                                          <h4 className="font-bold text-base leading-tight break-words min-w-0">
                                            {download.title}
                                          </h4>

                                          {download.releaseDecision?.xrelNukeReason && (
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <Badge
                                                  variant="destructive"
                                                  className="h-5 gap-1 px-1.5 text-[10px] uppercase tracking-tighter"
                                                  aria-label={`xREL nuked: ${download.releaseDecision.xrelNukeReason}`}
                                                >
                                                  <Radiation className="h-3 w-3" />
                                                  Nuke
                                                </Badge>
                                              </TooltipTrigger>
                                              <TooltipContent className="max-w-xs">
                                                <div className="space-y-1">
                                                  <div className="font-semibold">xREL nuke</div>
                                                  <div>
                                                    Reason:{" "}
                                                    {download.releaseDecision.xrelNukeReason}
                                                  </div>
                                                  {download.releaseDecision
                                                    .xrelCandidateRelease && (
                                                    <div className="text-muted-foreground">
                                                      Matched:{" "}
                                                      {
                                                        download.releaseDecision
                                                          .xrelCandidateRelease
                                                      }
                                                    </div>
                                                  )}
                                                </div>
                                              </TooltipContent>
                                            </Tooltip>
                                          )}

                                          {isNew && (
                                            <Badge
                                              variant="default"
                                              className="h-4 px-1 text-[8px] uppercase bg-blue-600 hover:bg-blue-600"
                                            >
                                              NEW
                                            </Badge>
                                          )}
                                        </div>

                                        {/* Metadata Line */}
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {metadata.version && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 px-1.5 text-xs font-mono bg-blue-500/10 text-blue-600 dark:text-blue-400 border-none"
                                            >
                                              {metadata.version}
                                            </Badge>
                                          )}
                                          {metadata.languages?.map((lang) => (
                                            <Badge
                                              key={lang}
                                              variant="secondary"
                                              className="h-5 px-1.5 text-xs bg-green-500/10 text-green-600 dark:text-green-400 border-none"
                                            >
                                              {lang}
                                            </Badge>
                                          ))}
                                          {metadata.drm && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 px-1.5 text-xs bg-purple-500/10 text-purple-600 dark:text-purple-400 border-none"
                                            >
                                              {metadata.drm}
                                            </Badge>
                                          )}
                                          {metadata.platform && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 px-1.5 text-xs bg-orange-500/10 text-orange-600 dark:text-orange-400 border-none"
                                            >
                                              {metadata.platform}
                                            </Badge>
                                          )}
                                          {metadata.isScene && (
                                            <Badge
                                              variant="outline"
                                              className="h-5 px-1.5 text-xs border-muted-foreground/30 text-muted-foreground uppercase tracking-tighter"
                                            >
                                              Scene
                                            </Badge>
                                          )}
                                          {!isUsenet && download.downloadVolumeFactor === 0 && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 px-1.5 text-[10px] bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border-none uppercase tracking-tighter"
                                            >
                                              Freeleech
                                            </Badge>
                                          )}
                                          {(
                                            download.querySources ?? [download.querySource]
                                          ).includes("xrel-release-name") && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 px-1.5 text-[10px] bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-none uppercase tracking-tighter"
                                            >
                                              xREL query
                                            </Badge>
                                          )}
                                        </div>

                                        {/* Release info line */}
                                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground/70">
                                          {metadata.group && (
                                            <span className="font-bold text-foreground/50">
                                              {metadata.group}
                                            </span>
                                          )}
                                          {isUpdatesMode &&
                                            itemMatchesInstalledGroup(download.title) && (
                                              <Badge
                                                variant="secondary"
                                                className="h-4 border-none bg-emerald-500/15 px-1.5 text-[10px] uppercase tracking-tighter text-emerald-600 dark:text-emerald-400"
                                              >
                                                Matches your release
                                              </Badge>
                                            )}
                                          {metadata.group && <span>•</span>}
                                          <span>{download.indexerName}</span>
                                          {isUsenet && download.poster && (
                                            <>
                                              <span>•</span>
                                              <span
                                                className="truncate max-w-[160px]"
                                                title={download.poster}
                                              >
                                                {download.poster}
                                              </span>
                                            </>
                                          )}
                                        </div>
                                      </div>

                                      {/* Right Side: Metrics and Actions */}
                                      <div className="flex items-center gap-6 md:gap-10 flex-shrink-0">
                                        {/* Score Column */}
                                        <div className="min-w-[70px] text-right">
                                          {download.releaseDecision ? (
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <Badge
                                                  variant={
                                                    download.releaseDecision.accepted
                                                      ? "secondary"
                                                      : "destructive"
                                                  }
                                                  className="font-mono"
                                                >
                                                  {download.releaseDecision.score}
                                                </Badge>
                                              </TooltipTrigger>
                                              <TooltipContent className="max-w-xs">
                                                <div className="space-y-1">
                                                  <div>
                                                    {download.releaseDecision.accepted
                                                      ? "Accepted"
                                                      : "Rejected"}
                                                  </div>
                                                  {(download.querySources?.length ||
                                                    download.querySource) && (
                                                    <div>
                                                      Found by:{" "}
                                                      {(
                                                        download.querySources ?? [
                                                          download.querySource,
                                                        ]
                                                      )
                                                        .filter(Boolean)
                                                        .map(querySourceLabel)
                                                        .join(", ")}
                                                    </div>
                                                  )}
                                                  {download.matchedQueries &&
                                                    download.matchedQueries.length > 0 && (
                                                      <div>
                                                        Queries:{" "}
                                                        {download.matchedQueries.join(", ")}
                                                      </div>
                                                    )}
                                                  {download.releaseDecision.matchedFormats.length >
                                                    0 && (
                                                    <div>
                                                      Matches:{" "}
                                                      {download.releaseDecision.matchedFormats.join(
                                                        ", "
                                                      )}
                                                    </div>
                                                  )}
                                                  {download.releaseDecision.sizeDeltaPercent !=
                                                    null && (
                                                    <div>
                                                      Size delta:{" "}
                                                      {Math.round(
                                                        download.releaseDecision.sizeDeltaPercent
                                                      )}
                                                      %
                                                    </div>
                                                  )}
                                                  {download.releaseDecision.xrelMatchedRelease && (
                                                    <div>
                                                      xREL:{" "}
                                                      {download.releaseDecision.xrelMatchedRelease}
                                                    </div>
                                                  )}
                                                  {download.releaseDecision.xrelCandidateRelease &&
                                                    !download.releaseDecision
                                                      .xrelMatchedRelease && (
                                                      <div>
                                                        xREL candidate:{" "}
                                                        {
                                                          download.releaseDecision
                                                            .xrelCandidateRelease
                                                        }
                                                      </div>
                                                    )}
                                                  {download.releaseDecision.xrelNukeReason && (
                                                    <div>
                                                      xREL nuke:{" "}
                                                      {download.releaseDecision.xrelNukeReason}
                                                    </div>
                                                  )}
                                                  {download.releaseDecision.rejectionReasons
                                                    .length > 0 && (
                                                    <div>
                                                      Reasons:{" "}
                                                      {download.releaseDecision.rejectionReasons.join(
                                                        ", "
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                              </TooltipContent>
                                            </Tooltip>
                                          ) : (
                                            "-"
                                          )}
                                        </div>

                                        {/* Date Column */}
                                        <div className="min-w-[70px] text-right">
                                          <div className="text-xs font-medium">
                                            {formatDate(download.pubDate)}
                                          </div>
                                          <div className="text-xs text-muted-foreground/50">
                                            {formatAge(isUsenet ? download.age : hoursOld / 24)}
                                          </div>
                                        </div>

                                        {/* Size Column */}
                                        <div className="min-w-[70px] text-right font-mono text-xs font-bold">
                                          {download.size ? formatBytes(download.size) : "-"}
                                        </div>

                                        {/* Health Column */}
                                        <div
                                          className={cn(
                                            "min-w-[70px] text-right flex flex-col items-end justify-center",
                                            healthColor
                                          )}
                                        >
                                          <div className="flex items-center gap-1 font-bold">
                                            <Activity className="h-3 w-3" />
                                            {isUsenet
                                              ? (download.grabs ?? 0)
                                              : (download.seeders ?? 0)}
                                          </div>
                                          <div className="text-xs uppercase font-bold opacity-70">
                                            {isUsenet ? "Grabs" : "Seeds"}
                                          </div>
                                          {!isUsenet && download.leechers != null && (
                                            <div className="text-[10px] text-muted-foreground/60">
                                              {download.leechers}L
                                            </div>
                                          )}
                                        </div>

                                        {/* Actions Column */}
                                        <div className="w-[80px] flex items-center justify-end gap-1">
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => handleDownload(download)}
                                            disabled={
                                              downloadingGuid === (download.guid || download.link)
                                            }
                                            className="h-9 w-9 hover:bg-primary hover:text-primary-foreground transition-all"
                                            aria-label={`Download ${download.title.replace(/[._]/g, " ")}`}
                                          >
                                            {downloadingGuid ===
                                            (download.guid || download.link) ? (
                                              <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                              <Download className="h-4 w-4" />
                                            )}
                                          </Button>

                                          <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                              <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-9 w-9"
                                                aria-label="More options"
                                              >
                                                <MoreVertical className="h-4 w-4" />
                                              </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end">
                                              <DropdownMenuItem
                                                onClick={() => {
                                                  navigator.clipboard.writeText(download.link);
                                                  toast({
                                                    description: "Link copied to clipboard",
                                                  });
                                                }}
                                              >
                                                <Copy className="h-4 w-4 mr-2" />
                                                Copy {isUsenet ? "NZB" : "Torrent"} Link
                                              </DropdownMenuItem>

                                              {(() => {
                                                const compatibleDownloaders = downloaders.filter(
                                                  (d) =>
                                                    isUsenet
                                                      ? ["sabnzbd", "nzbget"].includes(d.type)
                                                      : [
                                                          "transmission",
                                                          "rtorrent",
                                                          "qbittorrent",
                                                        ].includes(d.type)
                                                );

                                                if (compatibleDownloaders.length <= 1) {
                                                  return null;
                                                }

                                                return (
                                                  <DropdownMenuSub>
                                                    <DropdownMenuSubTrigger>
                                                      <Download className="h-4 w-4 mr-2" />
                                                      Send to downloader
                                                    </DropdownMenuSubTrigger>
                                                    <DropdownMenuPortal>
                                                      <DropdownMenuSubContent>
                                                        {compatibleDownloaders.map((d) => (
                                                          <DropdownMenuItem
                                                            key={d.id}
                                                            onClick={() =>
                                                              sendToDownloaderMutation.mutate({
                                                                download,
                                                                downloaderId: d.id,
                                                                downloaderName: d.name,
                                                              })
                                                            }
                                                          >
                                                            {d.name}
                                                          </DropdownMenuItem>
                                                        ))}
                                                      </DropdownMenuSubContent>
                                                    </DropdownMenuPortal>
                                                  </DropdownMenuSub>
                                                );
                                              })()}
                                              <DropdownMenuItem
                                                onClick={() => blacklistMutation.mutate(download)}
                                                disabled={blacklistMutation.isPending}
                                                className="text-destructive focus:text-destructive"
                                              >
                                                <Ban className="h-4 w-4 mr-2" />
                                                Blacklist release
                                              </DropdownMenuItem>
                                            </DropdownMenuContent>
                                          </DropdownMenu>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })()}

            {searchResults?.errors && searchResults.errors.length > 0 && (
              <Card className="border-destructive">
                <CardHeader>
                  <CardTitle className="text-sm text-destructive">Indexer Errors</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="text-sm space-y-1">
                    {searchResults.errors.map((error, index) => (
                      <li key={index} className="text-muted-foreground">
                        • {error}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </DialogContent>

      {/* Bundle Confirmation Dialog */}
      <AlertDialog open={showBundleDialog} onOpenChange={setShowBundleDialog}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Download with Updates?</AlertDialogTitle>
            <AlertDialogDescription>
              {filteredCategorizedDownloads.update.length} update(s) are available for this game.
              Select which updates you want to download with the main game.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {/* List of updates with checkboxes */}
          {filteredCategorizedDownloads.update.length > 0 && (
            <div className="my-4">
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm font-semibold">Available Updates:</div>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={selectAllUpdates}
                    className="h-7 text-xs"
                  >
                    Select All
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={deselectAllUpdates}
                    className="h-7 text-xs"
                  >
                    Deselect All
                  </Button>
                </div>
              </div>
              <div className="border rounded-md">
                <ScrollArea className="h-[300px]">
                  <div className="p-3 space-y-3">
                    {filteredCategorizedDownloads.update.map((update, index) => (
                      <div
                        key={update.guid || update.link}
                        className="flex items-start gap-3 p-2 rounded hover:bg-muted/50 transition-colors"
                      >
                        <Checkbox
                          id={`update-${index}`}
                          checked={selectedUpdateIndices.has(index)}
                          onCheckedChange={() => toggleUpdateSelection(index)}
                          className="mt-1"
                        />
                        <label
                          htmlFor={`update-${index}`}
                          className="flex-1 cursor-pointer text-sm"
                        >
                          <div className="font-medium">{update.title}</div>
                          <div className="text-xs text-muted-foreground flex items-center gap-2 mt-1">
                            {update.size && <span>{formatBytes(update.size)}</span>}
                            {update.seeders !== undefined && (
                              <>
                                <span>•</span>
                                <span className="text-green-600">{update.seeders} seeders</span>
                              </>
                            )}
                          </div>
                        </label>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </div>
              <div className="text-xs text-muted-foreground mt-2">
                {selectedUpdateIndices.size} of {filteredCategorizedDownloads.update.length} updates
                selected
              </div>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "outline" })}
              onClick={() => {
                if (isDirectDownloadMode) {
                  handleBundleDirectDownload(false);
                } else {
                  handleBundleDownload(false);
                }
              }}
            >
              Only the main game
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                if (isDirectDownloadMode) {
                  handleBundleDirectDownload(true);
                } else {
                  handleBundleDownload(true);
                }
              }}
              disabled={selectedUpdateIndices.size === 0}
            >
              <PackagePlus className="w-4 h-4 mr-2" />
              Download with {selectedUpdateIndices.size} update(s)
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
