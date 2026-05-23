import { useState, useCallback, useEffect, useMemo } from "react";
import { useDebounce } from "@/hooks/use-debounce";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Settings2, AlertCircle, Star, Plus } from "lucide-react";
import GameCarouselSection from "@/components/GameCarouselSection";
import CoverBackdrop from "@/components/CoverBackdrop";
import { gradientForTitle } from "@/lib/cover-gradient";
import { type Game, type Config } from "@shared/schema";
import { type GameStatus } from "@/components/StatusBadge";
import { useHiddenMutation } from "@/hooks/use-hidden-mutation";
import { useToast } from "@/hooks/use-toast";
import { mapGameToInsertGame } from "@/lib/utils";
import { apiRequest } from "@/lib/queryClient";
import { hideDiscoveryGame } from "@/lib/discover-hidden-mutation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import DiscoverSettingsModal from "@/components/DiscoverSettingsModal";
import { Link } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import RssFeedList from "@/components/RssFeedList";
import RssSettings from "@/components/RssSettings";
import { Rss } from "lucide-react";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";

interface Genre {
  id: number;
  name: string;
}

interface Platform {
  id: number;
  name: string;
}

// Default genres used as fallback when API fails or returns empty
// These are common game genres that provide a good starting point
const DEFAULT_GENRES: Genre[] = [
  { id: 1, name: "Action" },
  { id: 2, name: "Adventure" },
  { id: 3, name: "RPG" },
  { id: 4, name: "Strategy" },
  { id: 5, name: "Shooter" },
  { id: 6, name: "Puzzle" },
  { id: 7, name: "Racing" },
  { id: 8, name: "Sports" },
  { id: 9, name: "Simulation" },
  { id: 10, name: "Fighting" },
];

// Default platforms used as fallback when API fails or returns empty
// These represent the major gaming platforms
const DEFAULT_PLATFORMS: Platform[] = [
  { id: 1, name: "PC" },
  { id: 2, name: "PlayStation" },
  { id: 3, name: "Xbox" },
  { id: 4, name: "Nintendo" },
];

// Cache duration for relatively static data (1 hour)
const STATIC_DATA_STALE_TIME = 1000 * 60 * 60;

// Client-side stale time for discovery carousel sections.
// Aligned to the server-side Cache-Control max-age (3600s = 1 hour) so refetches
// don't happen before the server cache can serve fresh data.
const DISCOVERY_STALE_TIME = STATIC_DATA_STALE_TIME;

// 🎨 Palette: Custom SelectTrigger that shows a loading spinner.
const SelectTriggerWithSpinner = ({
  loading,
  children,
  ...props
}: React.ComponentProps<typeof SelectTrigger> & { loading: boolean }) => {
  return (
    <SelectTrigger {...props}>
      {children}
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
    </SelectTrigger>
  );
};

export default function DiscoverPage() {
  const [selectedGenre, setSelectedGenre] = useState<string>("Adventure");
  const [selectedPlatform, setSelectedPlatform] = useState<string>("PC");
  const [showSettings, setShowSettings] = useState(false);
  const [hideOwned, setHideOwned] = useLocalStorageState("discoverHideOwned", false);
  const [hideWanted, setHideWanted] = useLocalStorageState("discoverHideWanted", false);

  const debouncedGenre = useDebounce(selectedGenre, 300);
  const debouncedPlatform = useDebounce(selectedPlatform, 300);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: config } = useQuery<Config>({
    queryKey: ["/api/config"],
  });

  // Fetch local games to filter hidden ones
  const { data: localGames = [] } = useQuery<Game[]>({
    queryKey: ["/api/games?includeHidden=true"], // We need all games to know which are hidden
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/games?includeHidden=true");
      return response.json();
    },
    enabled: !!config?.igdb.configured,
  });

  // Editor's-pick hero — first popular IGDB game, for the Discover banner.
  const { data: featuredGames = [] } = useQuery<Game[]>({
    queryKey: ["/api/igdb/popular", "featured"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/igdb/popular?limit=10");
      return response.json();
    },
    staleTime: STATIC_DATA_STALE_TIME,
    enabled: !!config?.igdb.configured,
  });

  const hiddenIgdbIds = useMemo(() => {
    return new Set(localGames.filter((g) => g.hidden).map((g) => g.igdbId));
  }, [localGames]);

  const ownedIgdbIds = useMemo(() => {
    return new Set(
      localGames
        .filter(
          (g) => g.status === "owned" || g.status === "completed" || g.status === "downloading"
        )
        .map((g) => g.igdbId)
    );
  }, [localGames]);

  const wantedIgdbIds = useMemo(() => {
    return new Set(
      localGames.filter((g) => g.status === "wanted" && !g.hidden).map((g) => g.igdbId)
    );
  }, [localGames]);

  const igdbToLocalIdMap = useMemo(() => {
    const map = new Map<number, string>();
    localGames.forEach((g) => {
      if (g.igdbId) map.set(g.igdbId, g.id);
    });
    return map;
  }, [localGames]);

  const filterGames = useCallback(
    (games: Game[]) => {
      return games.filter((g: Game) => {
        if (hiddenIgdbIds.has(g.igdbId)) return false;

        if (hideOwned && ownedIgdbIds.has(g.igdbId)) return false;

        if (hideWanted && wantedIgdbIds.has(g.igdbId)) return false;

        return true;
      });
    },

    [hiddenIgdbIds, ownedIgdbIds, wantedIgdbIds, hideOwned, hideWanted]
  );

  // Fetch available genres with caching and error handling

  const {
    data: genres = [],

    isError: genresError,

    isFetching: isFetchingGenres,
  } = useQuery<Genre[]>({
    queryKey: ["/api/igdb/genres"],

    queryFn: async () => {
      const response = await apiRequest("GET", "/api/igdb/genres");

      return response.json();
    },

    staleTime: STATIC_DATA_STALE_TIME,

    retry: 2,
    enabled: !!config?.igdb.configured,
  });

  // Fetch available platforms with caching and error handling

  const {
    data: platforms = [],

    isError: platformsError,

    isFetching: isFetchingPlatforms,
  } = useQuery<Platform[]>({
    queryKey: ["/api/igdb/platforms"],

    queryFn: async () => {
      const response = await apiRequest("GET", "/api/igdb/platforms");

      return response.json();
    },

    staleTime: STATIC_DATA_STALE_TIME,

    retry: 2,
    enabled: !!config?.igdb.configured,
  });

  // Handle errors with toast notifications

  useEffect(() => {
    if (genresError) {
      toast({
        description: "Failed to load genres, using defaults",

        variant: "destructive",
      });
    }
  }, [genresError, toast]);

  useEffect(() => {
    if (platformsError) {
      toast({
        description: "Failed to load platforms, using defaults",

        variant: "destructive",
      });
    }
  }, [platformsError, toast]);

  // Track game mutation (for Discovery games)

  const trackGameMutation = useMutation({
    mutationFn: async (game: Game) => {
      const gameData = mapGameToInsertGame(game);

      const response = await apiRequest("POST", "/api/games", {
        ...gameData,

        status: "wanted",
      });

      return response.json();
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/games"] });

      toast({ description: "Game added to watchlist!" });
    },

    onError: (error: Error) => {
      const errorMessage = error.message || String(error);

      if (errorMessage.includes("409") || errorMessage.includes("already in collection")) {
        toast({
          description: "Game is already in your collection",

          variant: "default",
        });
      } else {
        toast({
          description: "Failed to track game",

          variant: "destructive",
        });
      }
    },
  });

  // Hide game mutation

  const hideGameMutation = useHiddenMutation<Game>({
    mutationFn: async (game: Game) => {
      const localId = game.igdbId ? igdbToLocalIdMap.get(game.igdbId) : undefined;
      return hideDiscoveryGame(game, localId);
    },
    hiddenSuccessMessage: "Game hidden from discovery",
    unhiddenSuccessMessage: "Game unhidden",
    errorMessage: "Failed to hide game",
  });

  // Add game mutation (for status changes on Discovery games)

  const addGameMutation = useMutation({
    mutationFn: async ({
      game,

      status,

      localId,
    }: {
      game: Game;

      status: GameStatus;

      localId?: string;
    }) => {
      if (localId) {
        // Update existing game status

        const response = await apiRequest("PATCH", `/api/games/${localId}/status`, {
          status,
        });

        return response.json();
      } else {
        // Add new game with status

        const gameData = mapGameToInsertGame(game);

        const response = await apiRequest("POST", "/api/games", {
          ...gameData,

          status,
        });

        return response.json();
      }
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/games"] });

      toast({ description: "Game added to collection successfully" });
    },

    onError: () => {
      toast({
        description: "Failed to add game to collection",

        variant: "destructive",
      });
    },
  });

  // re-renders in child components like `GameCard` that rely on stable function

  // references for their `React.memo` optimization.

  const handleStatusChange = useCallback(
    (gameId: string, newStatus: GameStatus) => {
      // Find game object in queries

      const findGameInQueries = (): Game | undefined => {
        // Search in all cached query data

        const allQueries = queryClient.getQueriesData<Game[]>({
          predicate: (query) => {
            const key = query.queryKey[0] as string;

            return key.startsWith("/api/igdb/");
          },
        });

        for (const [, data] of allQueries) {
          const game = data?.find((g) => g.id === gameId);

          if (game) return game;
        }

        return undefined;
      };

      const game = findGameInQueries();

      if (game) {
        const localId = game.igdbId ? igdbToLocalIdMap.get(game.igdbId) : undefined;

        addGameMutation.mutate({ game, status: newStatus, localId });
      }
    },

    [queryClient, addGameMutation, igdbToLocalIdMap]
  );

  const handleTrackGame = useCallback(
    (game: Game) => {
      trackGameMutation.mutate(game);
    },

    [trackGameMutation]
  );

  // Pick the first popular game that isn't already in the library as the hero.
  const featured = useMemo<Game | null>(() => {
    const inLibrary = new Set(localGames.map((g) => g.igdbId));
    return featuredGames.find((g) => !inLibrary.has(g.igdbId)) ?? featuredGames[0] ?? null;
  }, [featuredGames, localGames]);

  const handleToggleHidden = useCallback(
    (gameId: string, hidden: boolean) => {
      // We only support hiding from discovery page for now via the card button

      // Unhiding is done via settings

      if (hidden) {
        const findGameInQueries = (): Game | undefined => {
          // Search in all cached query data

          const allQueries = queryClient.getQueriesData<Game[]>({
            predicate: (query) => {
              const key = query.queryKey[0] as string;

              return key.startsWith("/api/igdb/");
            },
          });

          for (const [, data] of allQueries) {
            const game = data?.find((g) => g.id === gameId);

            if (game) return game;
          }

          return undefined;
        };

        const game = findGameInQueries();

        if (game) {
          hideGameMutation.mutate(game);
        }
      }
    },

    [queryClient, hideGameMutation]
  );

  const fetchPopularGames = useCallback(async (): Promise<Game[]> => {
    const response = await apiRequest("GET", "/api/igdb/popular?limit=20");
    const games = await response.json();
    return filterGames(games);
  }, [filterGames]);

  const fetchRecentGames = useCallback(async (): Promise<Game[]> => {
    const response = await apiRequest("GET", "/api/igdb/recent?limit=20");
    const games = await response.json();
    return filterGames(games);
  }, [filterGames]);

  const fetchUpcomingGames = useCallback(async (): Promise<Game[]> => {
    const response = await apiRequest("GET", "/api/igdb/upcoming?limit=20");
    const games = await response.json();
    return filterGames(games);
  }, [filterGames]);

  const fetchGamesByGenre = useCallback(async (): Promise<Game[]> => {
    // Validate selectedGenre against known genres before making API call
    const validGenres: Genre[] = genres.length > 0 ? genres : DEFAULT_GENRES;
    const isValidGenre = validGenres.some((g: Genre) => g.name === debouncedGenre);
    if (!isValidGenre) {
      // This case should ideally not be hit if UI is synced with state
      return []; // Return empty instead of throwing to prevent crash
    }

    const response = await apiRequest(
      "GET",
      `/api/igdb/genre/${encodeURIComponent(debouncedGenre)}?limit=20`
    );
    const games = await response.json();
    return filterGames(games);
  }, [debouncedGenre, genres, filterGames]);

  const fetchGamesByPlatform = useCallback(async (): Promise<Game[]> => {
    // Validate selectedPlatform against known platforms before making API call
    const validPlatforms: Platform[] = platforms.length > 0 ? platforms : DEFAULT_PLATFORMS;
    const isValidPlatform = validPlatforms.some((p: Platform) => p.name === debouncedPlatform);
    if (!isValidPlatform) {
      // This case should ideally not be hit if UI is synced with state
      return []; // Return empty instead of throwing to prevent crash
    }

    const response = await apiRequest(
      "GET",
      `/api/igdb/platform/${encodeURIComponent(debouncedPlatform)}?limit=20`
    );
    const games = await response.json();
    return filterGames(games);
  }, [debouncedPlatform, platforms, filterGames]);

  if (config && !config.igdb.configured) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
        <div className="bg-muted p-4 rounded-full">
          <AlertCircle className="h-12 w-12 text-muted-foreground" />
        </div>
        <h2 className="text-2xl font-bold">IGDB Configuration Required</h2>
        <p className="text-muted-foreground max-w-md">
          To discover and browse games, you need to configure your IGDB credentials in the settings.
        </p>
        <Link href="/settings">
          <Button>Go to Settings</Button>
        </Link>
      </div>
    );
  }

  const displayGenres: Genre[] = genres.length > 0 ? genres : DEFAULT_GENRES;
  const displayPlatforms: Platform[] = platforms.length > 0 ? platforms : DEFAULT_PLATFORMS;

  return (
    <div className="h-full w-full overflow-x-hidden overflow-y-auto" data-testid="discover-page">
      <div className="p-6 space-y-8 max-w-full">
        <Tabs defaultValue="igdb" className="space-y-6">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <h1 className="hf-page-h1">Discover</h1>
              <p
                className="hf-mono mt-1"
                style={{
                  fontSize: 10.5,
                  letterSpacing: ".08em",
                  color: "var(--hf-fg-3)",
                  textTransform: "uppercase",
                }}
              >
                Browse · curate · add to library
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <TabsList
                className="hf-tabs-row bg-transparent p-0 h-auto rounded-none"
                style={{ padding: 0, border: 0 }}
              >
                <TabsTrigger
                  value="igdb"
                  className="hf-tab data-[state=active]:bg-transparent data-[state=active]:shadow-none rounded-none"
                >
                  IGDB
                </TabsTrigger>
                <TabsTrigger
                  value="rss"
                  className="hf-tab data-[state=active]:bg-transparent data-[state=active]:shadow-none rounded-none gap-2"
                >
                  <Rss className="h-4 w-4" /> RSS
                </TabsTrigger>
              </TabsList>
            </div>
          </div>

          <TabsContent value="igdb" className="space-y-8">
            {featured && <DiscoverHero game={featured} onTrack={() => handleTrackGame(featured)} />}

            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() => setShowSettings(true)}
                aria-label="Discovery settings"
              >
                <Settings2 className="h-4 w-4" />
                Discovery Settings
              </Button>
            </div>

            <DiscoverSettingsModal
              open={showSettings}
              onOpenChange={setShowSettings}
              hiddenGames={localGames.filter((g) => g.hidden)}
              hideOwned={hideOwned}
              onHideOwnedChange={setHideOwned}
              hideWanted={hideWanted}
              onHideWantedChange={setHideWanted}
            />

            {/* Popular Games Section */}
            <GameCarouselSection
              title="Popular Games"
              queryKey={["/api/igdb/popular", hiddenIgdbIds.size, hideOwned, hideWanted]}
              queryFn={fetchPopularGames}
              staleTime={DISCOVERY_STALE_TIME}
              onStatusChange={handleStatusChange}
              onTrackGame={handleTrackGame}
              onToggleHidden={handleToggleHidden}
              isDiscovery={true}
            />

            {/* Recent Releases Section */}
            <GameCarouselSection
              title="Recent Releases"
              queryKey={["/api/igdb/recent", hiddenIgdbIds.size, hideOwned, hideWanted]}
              queryFn={fetchRecentGames}
              staleTime={DISCOVERY_STALE_TIME}
              onStatusChange={handleStatusChange}
              onTrackGame={handleTrackGame}
              onToggleHidden={handleToggleHidden}
              isDiscovery={true}
            />

            {/* Upcoming Releases Section */}
            <GameCarouselSection
              title="Coming Soon"
              queryKey={["/api/igdb/upcoming", hiddenIgdbIds.size, hideOwned, hideWanted]}
              queryFn={fetchUpcomingGames}
              staleTime={DISCOVERY_STALE_TIME}
              onStatusChange={handleStatusChange}
              onTrackGame={handleTrackGame}
              onToggleHidden={handleToggleHidden}
              isDiscovery={true}
            />

            {/* By Genre Section */}
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <h2
                  className="hf-display"
                  style={{
                    fontSize: 16,
                    fontWeight: 600,
                    letterSpacing: "-0.005em",
                    color: "var(--hf-fg)",
                  }}
                >
                  By Genre
                </h2>
                <Select value={selectedGenre} onValueChange={setSelectedGenre}>
                  <SelectTriggerWithSpinner
                    className="w-[180px]"
                    data-testid="select-genre"
                    loading={isFetchingGenres}
                  >
                    <SelectValue placeholder="Select genre" />
                  </SelectTriggerWithSpinner>
                  <SelectContent>
                    {displayGenres.map((genre: Genre) => (
                      <SelectItem key={genre.id} value={genre.name}>
                        {genre.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <GameCarouselSection
                title={`${selectedGenre} Games`}
                queryKey={[
                  "/api/igdb/genre",
                  debouncedGenre,
                  hiddenIgdbIds.size,
                  hideOwned,
                  hideWanted,
                ]}
                queryFn={fetchGamesByGenre}
                staleTime={DISCOVERY_STALE_TIME}
                onStatusChange={handleStatusChange}
                onTrackGame={handleTrackGame}
                onToggleHidden={handleToggleHidden}
                isDiscovery={true}
              />
            </div>

            {/* By Platform Section */}
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <h2
                  className="hf-display"
                  style={{
                    fontSize: 16,
                    fontWeight: 600,
                    letterSpacing: "-0.005em",
                    color: "var(--hf-fg)",
                  }}
                >
                  By Platform
                </h2>
                <Select value={selectedPlatform} onValueChange={setSelectedPlatform}>
                  <SelectTriggerWithSpinner
                    className="w-[180px]"
                    data-testid="select-platform"
                    loading={isFetchingPlatforms}
                  >
                    <SelectValue placeholder="Select platform" />
                  </SelectTriggerWithSpinner>
                  <SelectContent>
                    {displayPlatforms.map((platform: Platform) => (
                      <SelectItem key={platform.id} value={platform.name}>
                        {platform.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <GameCarouselSection
                title={`${selectedPlatform} Games`}
                queryKey={[
                  "/api/igdb/platform",
                  debouncedPlatform,
                  hiddenIgdbIds.size,
                  hideOwned,
                  hideWanted,
                ]}
                queryFn={fetchGamesByPlatform}
                staleTime={DISCOVERY_STALE_TIME}
                onStatusChange={handleStatusChange}
                onTrackGame={handleTrackGame}
                onToggleHidden={handleToggleHidden}
                isDiscovery={true}
              />
            </div>
          </TabsContent>

          <TabsContent value="rss" className="space-y-6">
            <div className="flex justify-between items-center bg-muted/30 p-4 rounded-lg">
              <div>
                <h3 className="font-semibold">RSS Feed Discovery</h3>
                <p className="text-sm text-muted-foreground">
                  Track releases from your favorite sites.
                </p>
              </div>
              <RssSettings />
            </div>
            <RssFeedList />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

/** Editor's-pick hero banner shown at the top of the Discover IGDB tab. */
function DiscoverHero({ game, onTrack }: { game: Game; onTrack: () => void }) {
  const grad = gradientForTitle(game.title);
  const year = game.releaseDate ? new Date(game.releaseDate).getFullYear() : null;

  return (
    <div
      className="relative overflow-hidden"
      style={{
        borderRadius: 14,
        border: "1px solid var(--hf-bd)",
        background: `linear-gradient(${grad.angle}deg, ${grad.from} 0%, ${grad.to} 100%)`,
      }}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(circle at 18% 50%, rgba(0,0,0,0) 0%, rgba(0,0,0,.66) 100%)",
        }}
      />
      <div className="relative flex flex-col md:flex-row gap-6 p-6 md:p-8">
        <div className="flex-shrink-0 hidden sm:block">
          {game.coverUrl ? (
            <img
              src={game.coverUrl}
              alt=""
              style={{
                width: 150,
                aspectRatio: "3/4",
                objectFit: "cover",
                borderRadius: 8,
                boxShadow: "0 24px 60px -16px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.08)",
              }}
            />
          ) : (
            <div
              className="relative overflow-hidden"
              style={{
                width: 150,
                aspectRatio: "3/4",
                borderRadius: 8,
                boxShadow: "0 24px 60px -16px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.08)",
              }}
            >
              <CoverBackdrop title={game.title} />
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div
            className="hf-mono mb-2"
            style={{
              fontSize: 11,
              letterSpacing: ".18em",
              color: "rgba(255,255,255,.55)",
              textTransform: "uppercase",
            }}
          >
            Editor's pick · trending this week
          </div>
          <h2
            className="hf-display text-white m-0 mb-3"
            style={{ fontSize: 34, fontWeight: 600, lineHeight: 1, letterSpacing: "-.02em" }}
          >
            {game.title}
          </h2>
          {game.summary && (
            <p
              className="mb-4 max-w-2xl line-clamp-3"
              style={{ fontSize: 13.5, lineHeight: 1.55, color: "rgba(255,255,255,.78)" }}
            >
              {game.summary}
            </p>
          )}
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-5"
            style={{ color: "rgba(255,255,255,.7)" }}
          >
            {game.rating != null && (
              <span className="hf-mono inline-flex items-center gap-1.5" style={{ fontSize: 12 }}>
                <Star size={13} style={{ color: "var(--hf-warn)" }} fill="currentColor" />
                <b className="hf-display text-white" style={{ fontWeight: 600, fontSize: 15 }}>
                  {(game.rating / 10).toFixed(1)}
                </b>
                <span style={{ color: "rgba(255,255,255,.5)" }}>IGDB</span>
              </span>
            )}
            {year && (
              <span className="hf-mono" style={{ fontSize: 12 }}>
                {year}
              </span>
            )}
            {game.genres && game.genres.length > 0 && (
              <span className="hf-mono" style={{ fontSize: 12, textTransform: "uppercase" }}>
                {game.genres[0]}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" className="hf-btn primary" onClick={onTrack}>
              <Plus size={14} />
              Add to wishlist
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
