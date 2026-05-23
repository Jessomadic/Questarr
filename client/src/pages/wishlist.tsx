import React, { useState, useMemo, lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { type Game, type Indexer } from "@shared/schema";
import EmptyState from "@/components/EmptyState";
import { Star, Search, Download, Bookmark, Loader2, Play } from "lucide-react";
import CoverBackdrop from "@/components/CoverBackdrop";
import LazyModalFallback from "@/components/LazyModalFallback";

const GameDownloadDialog = lazy(() => import("@/components/GameDownloadDialog"));

export type WishlistBucket = "all" | "available" | "soon" | "unreleased" | "searching";

export const SOON_WINDOW_DAYS = 60;

/** Categorize a wanted game into exactly one workflow bucket. */
export function bucketFor(game: Game): Exclude<WishlistBucket, "all"> {
  if (game.searchResultsAvailable) return "available";
  if (game.releaseDate) {
    const t = new Date(game.releaseDate).getTime();
    if (Number.isFinite(t) && t > Date.now()) {
      const days = (t - Date.now()) / 86_400_000;
      return days <= SOON_WINDOW_DAYS ? "soon" : "unreleased";
    }
  }
  return "searching";
}

export function relativeRelease(iso: string | null | undefined): { rel: string; date: string } {
  if (!iso) return { rel: "TBA", date: "—" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { rel: "TBA", date: "—" };
  const date = d.toISOString().slice(0, 10);
  const diffDays = Math.round((d.getTime() - Date.now()) / 86_400_000);
  if (diffDays > 0) return { rel: `+${diffDays}d`, date };
  if (diffDays === 0) return { rel: "today", date };
  return { rel: "released", date };
}

export default function WishlistPage() {
  const [bucket, setBucket] = useState<WishlistBucket>("all");
  const [showMonitoredOnly, setShowMonitoredOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloadGame, setDownloadGame] = useState<Game | null>(null);

  const { data: games = [], isLoading } = useQuery<Game[]>({
    queryKey: ["/api/games", "?status=wanted"],
  });

  const { data: indexers = [] } = useQuery<Indexer[]>({ queryKey: ["/api/indexers"] });
  const totalIndexers = indexers.length;
  const enabledIndexers = useMemo(() => indexers.filter((i) => i.enabled).length, [indexers]);

  const counts = useMemo(() => {
    const c = { all: games.length, available: 0, soon: 0, unreleased: 0, searching: 0 };
    for (const g of games) c[bucketFor(g)]++;
    return c;
  }, [games]);

  const monitoredCount = useMemo(() => games.filter((g) => g.monitored ?? false).length, [games]);

  const rows = useMemo(() => {
    let result = games;
    if (bucket !== "all") result = result.filter((g) => bucketFor(g) === bucket);
    if (showMonitoredOnly) result = result.filter((g) => g.monitored ?? false);
    if (searchQuery)
      result = result.filter((g) => g.title.toLowerCase().includes(searchQuery.toLowerCase()));
    // Soonest release first, then available items, then the rest.
    return [...result].sort((a, b) => {
      const at = a.releaseDate ? new Date(a.releaseDate).getTime() : Number.MAX_SAFE_INTEGER;
      const bt = b.releaseDate ? new Date(b.releaseDate).getTime() : Number.MAX_SAFE_INTEGER;
      return at - bt;
    });
  }, [games, bucket, showMonitoredOnly, searchQuery]);

  const availableRows = useMemo(() => rows.filter((g) => g.searchResultsAvailable), [rows]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="h-full overflow-auto p-6">
      <div className="space-y-4">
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
              <span style={{ color: "var(--hf-fg)" }}>{counts.all}</span> wanted
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-accent)" }}>{counts.available} ready</span> to grab
              <span className="mx-2 opacity-40">·</span>
              <span style={{ color: "var(--hf-fg)" }}>{counts.soon}</span> releasing soon
            </p>
          )}
        </div>

        {/* Available-now callout */}
        {counts.available > 0 && (
          <div
            className="flex items-center gap-3 rounded-[10px] p-3.5"
            style={{
              background: "var(--hf-accent-soft)",
              border: "1px solid var(--hf-accent-line)",
            }}
          >
            <div
              className="grid place-items-center flex-shrink-0"
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: "var(--hf-accent)",
                color: "white",
              }}
            >
              <Play size={16} fill="currentColor" />
            </div>
            <div className="min-w-0">
              <div style={{ fontSize: 13, fontWeight: 500, color: "var(--hf-fg)" }}>
                {counts.available} wanted {counts.available === 1 ? "game is" : "games are"}{" "}
                available across your indexers right now
              </div>
              <div
                className="hf-mono"
                style={{ fontSize: 10.5, color: "var(--hf-fg-3)", marginTop: 2 }}
              >
                Manual search runs on demand · monitored games auto-search on a schedule
              </div>
            </div>
          </div>
        )}

        {/* Tabs + toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Wishlist status"
          >
            {(
              [
                ["all", "All"],
                ["available", "Available now"],
                ["soon", "Releasing soon"],
                ["unreleased", "Unreleased"],
                ["searching", "Searching"],
              ] as Array<[WishlistBucket, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={bucket === id}
                className={`hf-chip${bucket === id ? " active" : ""}`}
                onClick={() => setBucket(id)}
                data-testid={`chip-wishlist-${id}`}
              >
                {label}
                <span
                  className="num"
                  style={{
                    color:
                      id === "available" && counts.available > 0 ? "var(--hf-accent)" : undefined,
                  }}
                >
                  {counts[id]}
                </span>
              </button>
            ))}
          </div>

          <span className="hf-spacer flex-1" />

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
            Monitored only
            <span className="num">{monitoredCount}</span>
          </button>

          {availableRows.length > 0 && (
            <button
              type="button"
              className="hf-btn primary"
              onClick={() => availableRows[0] && setDownloadGame(availableRows[0])}
            >
              <Download size={13} />
              Grab ready ({availableRows.length})
            </button>
          )}
        </div>

        {/* Filter input */}
        <div className="hf-search" style={{ flex: "0 1 280px" }}>
          <Search size={14} />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter wishlist…"
            aria-label="Filter wishlist"
          />
        </div>

        {!isLoading && games.length === 0 ? (
          <EmptyState
            icon={Star}
            title="Your wishlist is empty"
            description="Keep track of games you want to play. Add them from the Discover page to get notified about releases and updates."
            actionLabel="Find Games"
            actionLink="/discover"
          />
        ) : !isLoading && rows.length === 0 ? (
          <EmptyState
            icon={Star}
            title="No games match your filters"
            description="Try a different tab or clear the monitored / search filters."
          />
        ) : (
          <div className="hf-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="hf-tbl" data-testid="table-wishlist">
                <thead>
                  <tr>
                    <th style={{ width: 32 }}></th>
                    <th>Game</th>
                    <th style={{ width: 120 }}>Status</th>
                    <th style={{ width: 130 }}>Release</th>
                    <th style={{ width: 130 }}>Availability</th>
                    <th style={{ width: 90 }}>Indexers</th>
                    <th style={{ width: 110 }}>Auto-search</th>
                    <th style={{ width: 110 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((game) => {
                    const b = bucketFor(game);
                    const { rel, date } = relativeRelease(game.releaseDate);
                    const statusPill =
                      b === "available"
                        ? { cls: "ok", label: "ready" }
                        : b === "soon"
                          ? { cls: "warn", label: "soon" }
                          : b === "unreleased"
                            ? { cls: "warn", label: "unreleased" }
                            : { cls: "", label: "searching" };
                    const monitored = game.monitored ?? false;
                    return (
                      <tr key={game.id} data-testid={`row-wishlist-${game.id}`}>
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(game.id)}
                            onChange={() => toggleSelected(game.id)}
                            aria-label={`Select ${game.title}`}
                          />
                        </td>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <div
                              className="relative overflow-hidden flex-shrink-0"
                              style={{ width: 30, height: 40, borderRadius: 4 }}
                            >
                              {game.coverUrl ? (
                                <img
                                  src={game.coverUrl}
                                  alt=""
                                  className="absolute inset-0 w-full h-full object-cover"
                                />
                              ) : (
                                <CoverBackdrop title={game.title} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div style={{ fontWeight: 500, fontSize: 13 }} className="truncate">
                                {game.title}
                              </div>
                              <div
                                className="hf-mono truncate"
                                style={{ fontSize: 10.5, color: "var(--hf-fg-3)", marginTop: 2 }}
                              >
                                {(game.genres ?? []).slice(0, 2).join(" · ") || "—"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`hf-pill ${statusPill.cls}`}>
                            <span className="dot" />
                            {statusPill.label}
                          </span>
                        </td>
                        <td>
                          <div className="hf-mono" style={{ fontSize: 12 }}>
                            <span
                              style={{
                                color:
                                  rel === "today"
                                    ? "var(--hf-accent)"
                                    : rel === "released"
                                      ? "var(--hf-ok)"
                                      : "var(--hf-fg)",
                              }}
                            >
                              {rel}
                            </span>
                            <div style={{ fontSize: 10, color: "var(--hf-fg-3)", marginTop: 2 }}>
                              {date}
                            </div>
                          </div>
                        </td>
                        <td>
                          {game.searchResultsAvailable ? (
                            <span
                              className="hf-mono"
                              style={{ fontSize: 11.5, color: "var(--hf-ok)" }}
                            >
                              releases avail
                            </span>
                          ) : (
                            <span
                              className="hf-mono"
                              style={{ fontSize: 11.5, color: "var(--hf-fg-3)" }}
                            >
                              none yet
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="hf-mono"
                              style={{ fontSize: 11, color: "var(--hf-fg-2)" }}
                            >
                              {enabledIndexers}/{totalIndexers || "—"}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span
                            className="hf-mono inline-flex items-center gap-1.5"
                            style={{
                              fontSize: 11,
                              color: monitored ? "var(--hf-ok)" : "var(--hf-fg-3)",
                            }}
                          >
                            <span
                              style={{
                                width: 5,
                                height: 5,
                                borderRadius: "50%",
                                background: monitored ? "var(--hf-ok)" : "var(--hf-fg-4)",
                              }}
                            />
                            {monitored ? "on" : "off"}
                          </span>
                        </td>
                        <td>
                          {game.searchResultsAvailable ? (
                            <button
                              type="button"
                              className="hf-btn sm primary"
                              onClick={() => setDownloadGame(game)}
                              data-testid={`button-grab-${game.id}`}
                            >
                              <Download size={12} />
                              Grab
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="hf-btn sm ghost"
                              onClick={() => setDownloadGame(game)}
                              data-testid={`button-search-${game.id}`}
                            >
                              <Search size={12} />
                              Search
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div
              className="flex items-center px-4 py-2.5"
              style={{ borderTop: "1px solid var(--hf-bd)" }}
            >
              <span className="hf-mono" style={{ fontSize: 11, color: "var(--hf-fg-3)" }}>
                Showing {rows.length} of {counts.all}
                {selectedIds.size > 0 && ` · ${selectedIds.size} selected`}
              </span>
            </div>
          </div>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 p-6 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading wishlist…
        </div>
      )}

      {downloadGame && (
        <Suspense fallback={<LazyModalFallback />}>
          <GameDownloadDialog
            game={downloadGame}
            open={!!downloadGame}
            onOpenChange={(open) => {
              if (!open) setDownloadGame(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
