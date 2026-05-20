import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import GameGrid from "@/components/GameGrid";
import { type Game } from "@shared/schema";
import { type GameStatus } from "@/components/StatusBadge";
import { useHiddenMutation } from "@/hooks/use-hidden-mutation";
import { useToast } from "@/hooks/use-toast";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import EmptyState from "@/components/EmptyState";
import GameFilterPills from "@/components/GameFilterPills";
import { Star, Eye, EyeOff, Bookmark } from "lucide-react";
import { useViewControls } from "@/hooks/use-view-controls";
import PageToolbar from "@/components/PageToolbar";
import { useDownloadSummary } from "@/hooks/use-download-summary";

type SortOption = "release-asc" | "release-desc" | "added-desc" | "title-asc";

const SORT_OPTIONS = [
  { value: "release-desc", label: "Release (Newest)" },
  { value: "release-asc", label: "Release (Oldest)" },
  { value: "added-desc", label: "Recently Added" },
  { value: "title-asc", label: "Title (A–Z)" },
];

export const sortGames = (gameList: Game[], currentSortBy: SortOption): Game[] => {
  const sorted = [...gameList];

  return sorted.sort((a, b) => {
    switch (currentSortBy) {
      case "release-asc": {
        if (!a.releaseDate && !b.releaseDate) return 0;
        if (!a.releaseDate) return 1;
        if (!b.releaseDate) return -1;
        return new Date(a.releaseDate).getTime() - new Date(b.releaseDate).getTime();
      }
      case "release-desc": {
        if (!a.releaseDate && !b.releaseDate) return 0;
        if (!a.releaseDate) return 1;
        if (!b.releaseDate) return -1;
        return new Date(b.releaseDate).getTime() - new Date(a.releaseDate).getTime();
      }
      case "added-desc": {
        if (!a.addedAt && !b.addedAt) return 0;
        if (!a.addedAt) return 1;
        if (!b.addedAt) return -1;
        return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
      }
      case "title-asc":
        return a.title.localeCompare(b.title);
      default:
        return 0;
    }
  });
};

export default function WishlistPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [sortBy, setSortBy] = useState<SortOption>("release-desc");
  const { viewMode, setViewMode, listDensity, setListDensity } = useViewControls("wishlist");
  const [showUnreleased, setShowUnreleased] = useLocalStorageState("wishlistShowUnreleased", true);
  const [showDownloadsOnly, setShowDownloadsOnly] = useState(false);
  const downloadSummaries = useDownloadSummary();
  const [showSearchResultsOnly, setShowSearchResultsOnly] = useState(false);
  const [showMonitoredOnly, setShowMonitoredOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const { data: games = [], isLoading } = useQuery<Game[]>({
    queryKey: ["/api/games", "?status=wanted"],
  });

  const wishlistGames = useMemo(() => {
    let result = games;
    if (showSearchResultsOnly) result = result.filter((g) => g.searchResultsAvailable);
    return result;
  }, [games, showSearchResultsOnly]);

  const filteredGames = useMemo(() => {
    let result = showDownloadsOnly
      ? wishlistGames.filter((g) => downloadSummaries[g.id])
      : wishlistGames;
    if (showMonitoredOnly) result = result.filter((g) => g.monitored ?? false);
    if (searchQuery)
      result = result.filter((g) => g.title.toLowerCase().includes(searchQuery.toLowerCase()));
    return result;
  }, [wishlistGames, showDownloadsOnly, showMonitoredOnly, downloadSummaries, searchQuery]);

  const monitoredCount = useMemo(
    () => wishlistGames.filter((g) => g.monitored ?? false).length,
    [wishlistGames]
  );

  const { releasedGames, upcomingGames, tbaGames } = useMemo(() => {
    const now = new Date();
    const released: Game[] = [];
    const upcoming: Game[] = [];
    const tba: Game[] = [];

    filteredGames.forEach((game) => {
      if (!game.releaseDate) {
        tba.push(game);
      } else {
        const releaseDate = new Date(game.releaseDate);
        if (releaseDate <= now) {
          released.push(game);
        } else {
          upcoming.push(game);
        }
      }
    });

    return { releasedGames: released, upcomingGames: upcoming, tbaGames: tba };
  }, [filteredGames]);

  const sortedUpcomingGames = useMemo(() => {
    return sortGames(upcomingGames, sortBy);
  }, [upcomingGames, sortBy]);

  const sortedReleasedGames = useMemo(() => {
    return sortGames(releasedGames, sortBy);
  }, [releasedGames, sortBy]);

  const sortedTbaGames = useMemo(() => {
    return sortGames(tbaGames, sortBy);
  }, [tbaGames, sortBy]);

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
    hiddenSuccessMessage: "Game hidden from wishlist",
    unhiddenSuccessMessage: "Game unhidden",
    errorMessage: "Failed to update game visibility",
  });

  const readyCount = useMemo(() => games.filter((g) => g.searchResultsAvailable).length, [games]);

  return (
    <div className="h-full overflow-auto p-6">
      <div className="space-y-3">
        <div>
          <h1 className="hf-page-h1">Wishlist</h1>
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
              <span style={{ color: "var(--hf-fg)" }}>{games.length}</span> wanted
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-fg)" }}>{releasedGames.length}</span> released
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-fg)" }}>{upcomingGames.length}</span> upcoming
              {tbaGames.length > 0 && (
                <>
                  <span className="mx-2 opacity-40">·</span>
                  <span style={{ color: "var(--hf-fg)" }}>{tbaGames.length}</span> TBA
                </>
              )}
              {readyCount > 0 && (
                <>
                  <span className="mx-2 opacity-40">·</span>
                  <span style={{ color: "var(--hf-accent)" }}>{readyCount} ready</span> to grab
                </>
              )}
            </p>
          )}
        </div>

        <PageToolbar
          search={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Filter wishlist..."
          filterPills={
            <>
              <button
                type="button"
                onClick={() => setShowUnreleased(!showUnreleased)}
                aria-pressed={showUnreleased}
                className={`hf-chip${showUnreleased ? " active" : ""}`}
                data-testid="chip-unreleased"
              >
                {showUnreleased ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                Unreleased
              </button>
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
              <GameFilterPills
                showSearchResultsOnly={showSearchResultsOnly}
                setShowSearchResultsOnly={setShowSearchResultsOnly}
                showDownloadsOnly={showDownloadsOnly}
                setShowDownloadsOnly={setShowDownloadsOnly}
              />
              {showSearchResultsOnly && showDownloadsOnly && (
                <p className="text-xs text-muted-foreground">Multiple filters active</p>
              )}
            </>
          }
          sortValue={sortBy}
          onSortChange={(v) => setSortBy(v as SortOption)}
          sortOptions={SORT_OPTIONS}
          viewControls={{
            viewMode,
            onViewModeChange: setViewMode,
            listDensity,
            onListDensityChange: setListDensity,
          }}
        />

        {!isLoading && games.length === 0 ? (
          <EmptyState
            icon={Star}
            title="Your wishlist is empty"
            description="Keep track of games you want to play. Add them from the Discover page to get notified about releases and updates."
            actionLabel="Find Games"
            actionLink="/discover"
          />
        ) : !isLoading && filteredGames.length === 0 ? (
          <EmptyState
            icon={Star}
            title={
              searchQuery
                ? "No games match your search"
                : showDownloadsOnly && showSearchResultsOnly
                  ? "No games match your filters"
                  : showDownloadsOnly
                    ? "No games with active downloads"
                    : showSearchResultsOnly
                      ? "No games with search results"
                      : !showUnreleased
                        ? "No released games in your wishlist"
                        : "No games match your filters"
            }
            description={
              searchQuery
                ? `No wishlist games found for "${searchQuery}".`
                : showDownloadsOnly || showSearchResultsOnly
                  ? "Try disabling one or more filters to see more games."
                  : !showUnreleased
                    ? "All your wishlist games are upcoming or unannounced. Enable 'Unreleased' to see them."
                    : "Try adjusting your filters."
            }
          />
        ) : (
          <div className="space-y-12">
            {releasedGames.length > 0 && (
              <section>
                <div className="flex items-baseline gap-2 mb-3">
                  <h2
                    className="hf-mono"
                    style={{
                      fontSize: 10,
                      letterSpacing: ".12em",
                      color: "var(--hf-fg-3)",
                      textTransform: "uppercase",
                    }}
                  >
                    Released
                  </h2>
                  <span className="text-xs text-muted-foreground/60">{releasedGames.length}</span>
                </div>
                <GameGrid
                  games={sortedReleasedGames}
                  onStatusChange={(id, status) => statusMutation.mutate({ gameId: id, status })}
                  onToggleHidden={(id, hidden) => hiddenMutation.mutate({ gameId: id, hidden })}
                  isLoading={isLoading}
                  viewMode={viewMode}
                  density={listDensity}
                  downloadSummaries={downloadSummaries}
                />
              </section>
            )}

            {showUnreleased && upcomingGames.length > 0 && (
              <section>
                <div className="flex items-baseline gap-2 mb-3">
                  <h2
                    className="hf-mono"
                    style={{
                      fontSize: 10,
                      letterSpacing: ".12em",
                      color: "var(--hf-fg-3)",
                      textTransform: "uppercase",
                    }}
                  >
                    Upcoming
                  </h2>
                  <span className="text-xs text-muted-foreground/60">{upcomingGames.length}</span>
                </div>
                <GameGrid
                  games={sortedUpcomingGames}
                  onStatusChange={(id, status) => statusMutation.mutate({ gameId: id, status })}
                  onToggleHidden={(id, hidden) => hiddenMutation.mutate({ gameId: id, hidden })}
                  isLoading={isLoading}
                  viewMode={viewMode}
                  density={listDensity}
                  downloadSummaries={downloadSummaries}
                />
              </section>
            )}

            {showUnreleased && tbaGames.length > 0 && (
              <section>
                <div className="flex items-baseline gap-2 mb-3">
                  <h2
                    className="hf-mono"
                    style={{
                      fontSize: 10,
                      letterSpacing: ".12em",
                      color: "var(--hf-fg-3)",
                      textTransform: "uppercase",
                    }}
                  >
                    To Be Announced
                  </h2>
                  <span className="text-xs text-muted-foreground/60">{tbaGames.length}</span>
                </div>
                <GameGrid
                  games={sortedTbaGames}
                  onStatusChange={(id, status) => statusMutation.mutate({ gameId: id, status })}
                  onToggleHidden={(id, hidden) => hiddenMutation.mutate({ gameId: id, hidden })}
                  isLoading={isLoading}
                  viewMode={viewMode}
                  density={listDensity}
                  downloadSummaries={downloadSummaries}
                />
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
