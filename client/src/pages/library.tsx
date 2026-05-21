import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import GameGrid from "@/components/GameGrid";
import GameListTable from "@/components/GameListTable";
import { type Game } from "@shared/schema";
import { type GameStatus } from "@/components/StatusBadge";
import { useHiddenMutation } from "@/hooks/use-hidden-mutation";
import { useToast } from "@/hooks/use-toast";
import EmptyState from "@/components/EmptyState";
import GameFilterPills from "@/components/GameFilterPills";
import { Bookmark, Gamepad2, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useViewControls } from "@/hooks/use-view-controls";
import PageToolbar from "@/components/PageToolbar";
import { useDownloadSummary } from "@/hooks/use-download-summary";

type StatusChip = "all" | "wanted" | "owned" | "completed" | "downloading";

export default function LibraryPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { viewMode, setViewMode, listDensity, setListDensity } = useViewControls("library");
  const [showDownloadsOnly, setShowDownloadsOnly] = useState(false);
  const downloadSummaries = useDownloadSummary();
  const [showSearchResultsOnly, setShowSearchResultsOnly] = useState(false);
  const [showUpdateAvailableOnly, setShowUpdateAvailableOnly] = useState(false);
  const [showHiddenOnly, setShowHiddenOnly] = useState(false);
  const [showMonitoredOnly, setShowMonitoredOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusChip>("all");

  const { data: games = [], isLoading } = useQuery<Game[]>({
    queryKey: ["/api/games?includeHidden=true"],
  });

  const libraryGames = useMemo(() => {
    let result = games;
    result = showHiddenOnly ? result.filter((g) => g.hidden) : result.filter((g) => !g.hidden);
    if (showSearchResultsOnly) result = result.filter((g) => g.searchResultsAvailable);
    return result;
  }, [games, showHiddenOnly, showSearchResultsOnly]);

  const statusCounts = useMemo(() => {
    const c = { all: libraryGames.length, wanted: 0, owned: 0, completed: 0, downloading: 0 };
    for (const g of libraryGames) {
      if (g.status === "wanted") c.wanted++;
      else if (g.status === "owned") c.owned++;
      else if (g.status === "completed") c.completed++;
      else if (g.status === "downloading") c.downloading++;
    }
    return c;
  }, [libraryGames]);

  const monitoredCount = useMemo(
    () => libraryGames.filter((g) => g.monitored ?? false).length,
    [libraryGames]
  );

  const displayedGames = useMemo(() => {
    let result = libraryGames;
    if (statusFilter !== "all") result = result.filter((g) => g.status === statusFilter);
    if (showMonitoredOnly) result = result.filter((g) => g.monitored ?? false);
    if (showDownloadsOnly) result = result.filter((g) => downloadSummaries[g.id]);
    if (showUpdateAvailableOnly)
      result = result.filter((g) => downloadSummaries[g.id]?.hasUpdateDownload);
    if (searchQuery)
      result = result.filter((g) => g.title.toLowerCase().includes(searchQuery.toLowerCase()));
    return result;
  }, [
    libraryGames,
    statusFilter,
    showMonitoredOnly,
    showDownloadsOnly,
    showUpdateAvailableOnly,
    downloadSummaries,
    searchQuery,
  ]);

  const statusMutation = useMutation({
    mutationFn: async ({ gameId, status }: { gameId: string; status: GameStatus }) => {
      const response = await apiRequest("PATCH", `/api/games/${gameId}/status`, { status });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/games"] });
      toast({ description: "Game status updated successfully" });
    },
    onError: () => {
      toast({ description: "Failed to update game status", variant: "destructive" });
    },
  });

  const hiddenMutation = useHiddenMutation({
    hiddenSuccessMessage: "Game hidden from library",
    unhiddenSuccessMessage: "Game unhidden",
    errorMessage: "Failed to update game visibility",
  });

  // Bulk indexer preload for the currently-displayed games. The server skips
  // unreleased titles and games with no xREL PreDB entries.
  const preloadSearchMutation = useMutation({
    mutationFn: async (gameIds: string[]) => {
      const response = await apiRequest("POST", "/api/search/preload", { gameIds });
      return response.json() as Promise<{
        searched: number;
        cached: number;
        skipped: number;
        skippedUnreleased?: number;
        skippedNoXrel?: number;
        failed: number;
      }>;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/games"] });
      const skipReasons = [
        result.skippedUnreleased ? `${result.skippedUnreleased} unreleased` : null,
        result.skippedNoXrel ? `${result.skippedNoXrel} not on xREL` : null,
      ].filter(Boolean);
      const suffix = skipReasons.length > 0 ? ` (${skipReasons.join(", ")})` : "";
      const totalSkipped =
        result.skipped + (result.skippedUnreleased ?? 0) + (result.skippedNoXrel ?? 0);
      toast({
        title: "Search complete",
        description: `${result.searched} searched, ${result.cached} cached, ${totalSkipped} skipped${suffix}${result.failed ? `, ${result.failed} failed` : ""}.`,
      });
    },
    onError: (error: Error) => {
      toast({ title: "Search failed", description: error.message, variant: "destructive" });
    },
  });

  return (
    <div className="h-full overflow-auto p-6">
      <div className="space-y-3">
        <div>
          <h1 className="hf-page-h1">Library</h1>
          {games.length > 0 && (
            <p
              className="hf-mono mt-1"
              style={{
                fontSize: 10.5,
                letterSpacing: ".08em",
                color: "var(--hf-fg-3)",
                textTransform: "uppercase",
              }}
            >
              <span style={{ color: "var(--hf-fg)" }}>{statusCounts.all}</span> games
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-fg)" }}>{statusCounts.wanted}</span> wanted
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-fg)" }}>{statusCounts.owned}</span> owned
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-fg)" }}>{statusCounts.completed}</span> completed
              {statusCounts.downloading > 0 && (
                <>
                  <span className="mx-2 opacity-40">·</span>
                  <span style={{ color: "var(--hf-accent)" }}>{statusCounts.downloading}</span>{" "}
                  downloading
                </>
              )}
            </p>
          )}
        </div>

        {/* Status filter chips (matches the hi-fi design's library chip row) */}
        {games.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Library status"
          >
            <StatusChipButton
              value="all"
              label="All"
              count={statusCounts.all}
              active={statusFilter === "all"}
              onClick={() => setStatusFilter("all")}
            />
            <StatusChipButton
              value="wanted"
              label="Wanted"
              count={statusCounts.wanted}
              active={statusFilter === "wanted"}
              onClick={() => setStatusFilter("wanted")}
            />
            <StatusChipButton
              value="owned"
              label="Owned"
              count={statusCounts.owned}
              active={statusFilter === "owned"}
              onClick={() => setStatusFilter("owned")}
            />
            <StatusChipButton
              value="completed"
              label="Completed"
              count={statusCounts.completed}
              active={statusFilter === "completed"}
              onClick={() => setStatusFilter("completed")}
            />
            <StatusChipButton
              value="downloading"
              label="Downloading"
              count={statusCounts.downloading}
              accent
              active={statusFilter === "downloading"}
              onClick={() => setStatusFilter("downloading")}
            />
            <span
              aria-hidden="true"
              style={{ width: 1, height: 18, background: "var(--hf-bd)", margin: "0 4px" }}
            />
            <button
              type="button"
              onClick={() => setShowMonitoredOnly((v) => !v)}
              aria-pressed={showMonitoredOnly}
              className={`hf-chip${showMonitoredOnly ? " active" : ""}`}
              data-testid="chip-monitored"
            >
              <Bookmark
                size={11}
                strokeWidth={1.8}
                fill="currentColor"
                style={{ color: "var(--hf-accent)" }}
              />
              Monitored
              <span className="num">{monitoredCount}</span>
            </button>
          </div>
        )}

        <PageToolbar
          search={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Filter library..."
          filterPills={
            <GameFilterPills
              showSearchResultsOnly={showSearchResultsOnly}
              setShowSearchResultsOnly={setShowSearchResultsOnly}
              showDownloadsOnly={showDownloadsOnly}
              setShowDownloadsOnly={setShowDownloadsOnly}
              showUpdateAvailableOnly={showUpdateAvailableOnly}
              setShowUpdateAvailableOnly={setShowUpdateAvailableOnly}
              showHiddenOnly={showHiddenOnly}
              setShowHiddenOnly={setShowHiddenOnly}
            />
          }
          viewControls={{
            viewMode,
            onViewModeChange: setViewMode,
            listDensity,
            onListDensityChange: setListDensity,
          }}
          actions={
            <Button
              variant="default"
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => preloadSearchMutation.mutate(displayedGames.map((g) => g.id))}
              disabled={displayedGames.length === 0 || preloadSearchMutation.isPending}
            >
              {preloadSearchMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Search all</span>
            </Button>
          }
        />

        {games.length === 0 && !isLoading ? (
          <EmptyState
            icon={Gamepad2}
            title="No games in library"
            description="Your library is looking a bit empty. Track games you own or want to play from the Discover page."
            actionLabel="Discover Games"
            actionLink="/discover"
          />
        ) : displayedGames.length === 0 && !isLoading ? (
          <EmptyState
            icon={Gamepad2}
            title={searchQuery ? "No games match your search" : "No games match your filters"}
            description={
              searchQuery
                ? `No library games found for "${searchQuery}".`
                : "Try adjusting your filters."
            }
          />
        ) : viewMode === "list" ? (
          <GameListTable
            games={displayedGames}
            onStatusChange={(id, status) => statusMutation.mutate({ gameId: id, status })}
            onToggleHidden={(id, hidden) => hiddenMutation.mutate({ gameId: id, hidden })}
          />
        ) : (
          <GameGrid
            games={displayedGames}
            onStatusChange={(id, status) => statusMutation.mutate({ gameId: id, status })}
            onToggleHidden={(id, hidden) => hiddenMutation.mutate({ gameId: id, hidden })}
            isLoading={isLoading}
            viewMode={viewMode}
            density={listDensity}
            downloadSummaries={downloadSummaries}
          />
        )}
      </div>
    </div>
  );
}

interface StatusChipButtonProps {
  value: StatusChip;
  label: string;
  count: number;
  active: boolean;
  accent?: boolean;
  onClick: () => void;
}

function StatusChipButton({
  value,
  label,
  count,
  active,
  accent,
  onClick,
}: Readonly<StatusChipButtonProps>) {
  return (
    <button
      type="button"
      onClick={onClick}
      role="tab"
      aria-selected={active}
      aria-label={`${label} — ${count} games`}
      data-testid={`chip-library-${value}`}
      className={`hf-chip${active ? " active" : ""}`}
    >
      {label}
      <span
        className="num"
        style={{
          color: accent && count > 0 ? "var(--hf-accent)" : undefined,
        }}
      >
        {count}
      </span>
    </button>
  );
}
