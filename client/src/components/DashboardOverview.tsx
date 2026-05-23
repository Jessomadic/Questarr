import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Pause, ExternalLink, ArrowRight, RefreshCw, MoreHorizontal } from "lucide-react";
import type { DownloadStatus, Game, Notification } from "@shared/schema";
import CoverBackdrop from "@/components/CoverBackdrop";

interface StorageInfo {
  downloaderId: string;
  downloaderName: string;
  freeSpace: number;
  totalSpace?: number;
  error?: string;
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const v = bytes / Math.pow(k, i);
  return `${v.toFixed(v >= 100 || i <= 2 ? 1 : 2)} ${sizes[i]}`;
}

function formatSpeed(bytesPerSec: number | undefined): string {
  if (!bytesPerSec || bytesPerSec <= 0) return "—";
  return `${formatBytes(bytesPerSec)}/s`;
}

function formatEta(seconds: number | undefined): string {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}h ${rm}m`;
}

interface CoverArtProps {
  game?: Game | null;
  width: number;
  height: number;
  title?: string;
  rounded?: number;
  shadow?: boolean;
  /** When true, render the title as visible text inside the placeholder gradient.
   *  Off by default — small covers should rely on the gradient and tooltip. */
  showLabel?: boolean;
}

function CoverArt({
  game,
  width,
  height,
  title,
  rounded = 6,
  shadow = false,
  showLabel = false,
}: Readonly<CoverArtProps>) {
  const label = title ?? game?.title ?? "—";
  const fontSize = Math.max(9, Math.min(20, width / 6));

  return (
    <div
      className="relative overflow-hidden flex-shrink-0"
      title={label}
      aria-label={label}
      style={{
        width,
        height,
        borderRadius: rounded,
        boxShadow: shadow
          ? "0 24px 60px -16px rgba(0,0,0,.7), 0 0 0 1px rgba(255,255,255,.08)"
          : undefined,
      }}
    >
      <CoverBackdrop title={label} showGrid={!game?.coverUrl} />
      {game?.coverUrl && (
        <img
          src={game.coverUrl}
          alt=""
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
      {!game?.coverUrl && showLabel && (
        <div className="absolute inset-0 flex items-center justify-center p-2 text-center">
          <div
            className="text-white font-semibold leading-tight"
            style={{
              fontFamily: "var(--font-display)",
              fontSize,
              textShadow: "0 2px 8px rgba(0,0,0,.5)",
              letterSpacing: "-0.015em",
              wordBreak: "break-word",
            }}
          >
            {label}
          </div>
        </div>
      )}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "linear-gradient(180deg, transparent 50%, rgba(0,0,0,.55) 100%)",
        }}
      />
    </div>
  );
}

interface DashboardOverviewProps {
  games: Game[];
}

export default function DashboardOverview({ games }: Readonly<DashboardOverviewProps>) {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();

  const { data: downloadsData } = useQuery<{ downloads: DownloadStatus[] }>({
    queryKey: ["/api/downloads"],
    refetchInterval: 5000,
  });

  const { data: storageInfo = [] } = useQuery<StorageInfo[]>({
    queryKey: ["/api/downloaders/storage"],
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
    refetchInterval: 30 * 1000,
  });

  const downloads = useMemo(() => downloadsData?.downloads ?? [], [downloadsData?.downloads]);

  const counts = useMemo(() => {
    const c = { library: 0, wanted: 0, owned: 0, completed: 0, downloading: 0 };
    for (const g of games) {
      if (g.hidden) continue;
      c.library++;
      if (g.status === "wanted") c.wanted++;
      else if (g.status === "owned") c.owned++;
      else if (g.status === "completed") c.completed++;
      else if (g.status === "downloading") c.downloading++;
    }
    return c;
  }, [games]);

  const activeDownloads = useMemo(
    () => downloads.filter((d) => d.status === "downloading"),
    [downloads]
  );

  const queueRows = useMemo(() => downloads.slice(0, 5), [downloads]);

  const featured = useMemo<{ game: Game | null; status?: DownloadStatus } | null>(() => {
    if (activeDownloads.length === 0) return null;
    const top = [...activeDownloads].sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0))[0];
    // Match the download to a game by name (best-effort).
    const lower = top.name?.toLowerCase() ?? "";
    const matched = games.find((g) => lower.includes(g.title.toLowerCase())) ?? null;
    return { game: matched, status: top };
  }, [activeDownloads, games]);

  const recentlyAdded = useMemo(() => {
    return [...games]
      .filter((g) => !g.hidden)
      .sort((a, b) => {
        const aDate = a.addedAt ? new Date(a.addedAt).getTime() : 0;
        const bDate = b.addedAt ? new Date(b.addedAt).getTime() : 0;
        return bDate - aDate;
      })
      .slice(0, 6);
  }, [games]);

  const disk = useMemo(() => {
    if (storageInfo.length === 0) return null;
    const free = storageInfo.reduce((sum, s) => sum + (s.freeSpace ?? 0), 0);
    const total = storageInfo.reduce((sum, s) => sum + (s.totalSpace ?? 0), 0);
    if (!total) return { free, total: 0, pct: 0 };
    const used = total - free;
    return { free, total, used, pct: Math.max(0, Math.min(100, (used / total) * 100)) };
  }, [storageInfo]);

  // Upcoming releases for wanted games, soonest first.
  const comingSoon = useMemo(() => {
    const now = Date.now();
    return [...games]
      .filter((g) => {
        if (g.status !== "wanted" || g.hidden || !g.releaseDate) return false;
        const t = new Date(g.releaseDate).getTime();
        return Number.isFinite(t) && t > now;
      })
      .sort((a, b) => new Date(a.releaseDate!).getTime() - new Date(b.releaseDate!).getTime())
      .slice(0, 6);
  }, [games]);

  // Most-recent notifications used as the system activity feed.
  const activityEvents = useMemo(() => notifications.slice(0, 7), [notifications]);

  return (
    <div className="space-y-3">
      {/* ── HERO ── (Cinemascope move) */}
      {featured && (
        <DashboardHero
          game={featured.game}
          status={featured.status!}
          title={featured.status?.name ?? ""}
        />
      )}

      {/* ── KPI STRIP ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard
          k="Library"
          v={counts.library.toLocaleString()}
          t={<span className="hf-fg3">games tracked</span>}
        />
        <KpiCard
          k="Wanted"
          v={counts.wanted.toLocaleString()}
          t={<span className="hf-fg3">to grab</span>}
        />
        <KpiCard
          k="Owned"
          v={counts.owned.toLocaleString()}
          t={<span className="hf-fg3">{counts.completed} completed</span>}
        />
        <KpiCard
          k="Downloading"
          v={activeDownloads.length.toLocaleString()}
          t={
            activeDownloads.length > 0 ? (
              <span style={{ color: "var(--hf-accent)" }}>active</span>
            ) : (
              <span className="hf-fg3">idle</span>
            )
          }
        />
        <KpiCard
          k="Disk free"
          v={
            disk ? (
              <>
                {formatBytes(disk.free).replace(/\s.*/, "")}
                <span className="ml-1 text-[14px] font-medium" style={{ color: "var(--hf-fg-3)" }}>
                  {formatBytes(disk.free).split(" ")[1]}
                </span>
              </>
            ) : (
              "—"
            )
          }
          t={
            disk && disk.total > 0 ? (
              <span>
                <span style={{ color: disk.pct >= 80 ? "var(--hf-warn)" : "var(--hf-fg-3)" }}>
                  {Math.round(disk.pct)}%
                </span>{" "}
                of {formatBytes(disk.total)} used
              </span>
            ) : (
              <span className="hf-fg3">no downloaders</span>
            )
          }
        />
      </div>

      {/* ── MAIN GRID ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-3">
        {/* Download queue card */}
        <div className="hf-card flex flex-col overflow-hidden">
          <div className="hf-card-h">
            <h3>Download queue</h3>
            {activeDownloads.length > 0 && (
              <span className="hf-pill dl">
                <span className="dot" />
                {activeDownloads.length} active
              </span>
            )}
            <span className="hf-spacer" />
            {queueRows.length > 0 && (
              <button
                type="button"
                className="hf-btn sm ghost"
                aria-label="Refresh queue"
                onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/downloads"] })}
              >
                <RefreshCw size={12} />
              </button>
            )}
          </div>
          {queueRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="hf-tbl">
                <thead>
                  <tr>
                    <th style={{ width: 50 }}></th>
                    <th>Game · Release</th>
                    <th style={{ width: 80 }}>Size</th>
                    <th style={{ width: 70 }}>ETA</th>
                    <th style={{ width: 160 }}>Progress</th>
                    <th style={{ width: 110 }}>Status</th>
                    <th style={{ width: 36 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {queueRows.map((row) => {
                    const matched = games.find((g) =>
                      row.name?.toLowerCase().includes(g.title.toLowerCase())
                    );
                    const statusPill =
                      row.status === "downloading"
                        ? "dl"
                        : row.status === "completed" || row.status === "seeding"
                          ? "ok"
                          : row.status === "error"
                            ? "err"
                            : "warn";
                    const statusLabel =
                      row.status === "downloading"
                        ? "active"
                        : row.status === "completed"
                          ? "complete"
                          : row.status === "seeding"
                            ? "seeding"
                            : row.status === "error"
                              ? "error"
                              : row.status;
                    return (
                      <tr key={row.id}>
                        <td>
                          {matched ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/game/${matched.id}`)}
                              aria-label={`Open ${matched.title}`}
                              className="cursor-pointer rounded-[4px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hf-accent)]"
                            >
                              <CoverArt
                                game={matched}
                                width={36}
                                height={48}
                                title={matched.title}
                                rounded={4}
                              />
                            </button>
                          ) : (
                            <CoverArt
                              game={matched}
                              width={36}
                              height={48}
                              title={row.name ?? ""}
                              rounded={4}
                            />
                          )}
                        </td>
                        <td>
                          <div className="font-medium truncate" style={{ maxWidth: 320 }}>
                            {matched?.title ?? row.name}
                          </div>
                          {row.name && (
                            <div
                              className="hf-mono hf-fg3 truncate"
                              style={{ fontSize: 10.5, marginTop: 2, maxWidth: 320 }}
                            >
                              {row.name}
                            </div>
                          )}
                        </td>
                        <td className="hf-mono hf-fg2">{formatBytes(row.size)}</td>
                        <td className="hf-mono hf-fg2">{formatEta(row.eta)}</td>
                        <td>
                          <div className={`hf-bar${row.status !== "downloading" ? " idle" : ""}`}>
                            <div
                              className="hf-bar-fill"
                              style={{ width: `${Math.max(0, Math.min(100, row.progress ?? 0))}%` }}
                            />
                          </div>
                          <div
                            className="hf-mono hf-fg3 flex justify-between"
                            style={{ fontSize: 10, marginTop: 4 }}
                          >
                            <span>{Math.round(row.progress ?? 0)}%</span>
                            <span>{formatSpeed(row.downloadSpeed)}</span>
                          </div>
                        </td>
                        <td>
                          <span className={`hf-pill ${statusPill}`}>
                            <span className="dot" />
                            {statusLabel}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="hf-btn sm ghost icon"
                            aria-label="More actions"
                          >
                            <MoreHorizontal size={12} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6 text-center" style={{ color: "var(--hf-fg-3)" }}>
              <p className="text-sm">No active downloads.</p>
              <p className="text-xs mt-1">Grab a release and it'll appear here.</p>
            </div>
          )}

          {/* Coming soon strip — lives inside the queue card, matching the design */}
          <div
            className="mt-auto"
            style={{ borderTop: "1px solid var(--hf-bd)", padding: "14px 16px" }}
          >
            <div className="flex items-center mb-2.5">
              <h3
                className="hf-display m-0"
                style={{ fontSize: 13, fontWeight: 600, color: "var(--hf-fg)" }}
              >
                Coming soon
              </h3>
              <span className="hf-mono hf-fg3 ml-2" style={{ fontSize: 10 }}>
                · {comingSoon.length} wishlist {comingSoon.length === 1 ? "release" : "releases"}
              </span>
              <span className="hf-spacer" />
              <button
                type="button"
                className="hf-btn sm ghost"
                aria-label="Open calendar"
                onClick={() => navigate("/calendar")}
              >
                View calendar
                <ArrowRight size={12} />
              </button>
            </div>
            {comingSoon.length === 0 ? (
              <div style={{ color: "var(--hf-fg-3)", fontSize: 12 }}>
                No upcoming wishlist releases.
              </div>
            ) : (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {comingSoon.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="cursor-pointer bg-transparent border-0 p-0 text-left"
                    style={{ width: 76, flexShrink: 0 }}
                    onClick={() => navigate(`/game/${g.id}`)}
                    aria-label={`Open ${g.title}`}
                  >
                    <CoverArt game={g} width={76} height={102} rounded={4} />
                    <div
                      className="hf-mono hf-fg3"
                      style={{ fontSize: 9.5, marginTop: 4, letterSpacing: ".04em" }}
                    >
                      {new Date(g.releaseDate!)
                        .toLocaleDateString(undefined, { month: "short", day: "numeric" })
                        .toUpperCase()}
                    </div>
                    <div
                      className="truncate"
                      style={{ fontSize: 11, lineHeight: 1.1, marginTop: 1, fontWeight: 500 }}
                    >
                      {g.title}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right column: system activity + recently added */}
        <div className="flex flex-col gap-3 min-h-0">
          {/* System activity card */}
          <div className="hf-card flex flex-col overflow-hidden flex-1 min-h-0">
            <div className="hf-card-h">
              <h3>System activity</h3>
              <span className="hf-spacer" />
              <button
                type="button"
                className="hf-btn sm ghost"
                aria-label="View all events"
                onClick={() => navigate("/activity/history")}
              >
                All events
                <ArrowRight size={12} />
              </button>
            </div>
            <div className="flex flex-col gap-2 p-3.5 overflow-hidden flex-1">
              {activityEvents.length === 0 ? (
                <div style={{ color: "var(--hf-fg-3)", fontSize: 12 }} className="py-2">
                  No recent activity.
                </div>
              ) : (
                activityEvents.map((event, i) => {
                  const tone =
                    event.type === "success" || event.type === "download_complete"
                      ? "var(--hf-ok)"
                      : event.type === "warning" || event.type === "error"
                        ? "var(--hf-warn)"
                        : "var(--hf-fg-3)";
                  const time = event.createdAt
                    ? new Date(event.createdAt).toLocaleTimeString(undefined, {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })
                    : "";
                  return (
                    <div
                      key={event.id}
                      className="flex gap-2.5 items-start"
                      style={{
                        paddingBottom: 8,
                        borderBottom:
                          i < activityEvents.length - 1 ? "1px solid var(--hf-bd)" : "none",
                      }}
                    >
                      <span
                        className="hf-mono hf-fg3 flex-shrink-0"
                        style={{ fontSize: 10.5, width: 38, paddingTop: 1 }}
                      >
                        {time}
                      </span>
                      <span
                        style={{
                          width: 4,
                          height: 4,
                          borderRadius: 2,
                          background: tone,
                          marginTop: 6,
                          flexShrink: 0,
                        }}
                      />
                      <div className="flex-1 min-w-0">
                        <span
                          className="hf-mono"
                          style={{
                            fontSize: 10,
                            letterSpacing: ".06em",
                            color: tone,
                            marginRight: 6,
                            textTransform: "uppercase",
                          }}
                        >
                          {event.title}
                        </span>
                        <span style={{ fontSize: 12, color: "var(--hf-fg-2)" }}>
                          {event.message}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Recently added card */}
          <div className="hf-card p-4">
            <div className="flex items-center mb-3">
              <h3
                className="hf-display m-0"
                style={{ fontSize: 13, fontWeight: 600, color: "var(--hf-fg)" }}
              >
                Recently added
              </h3>
              <span className="hf-mono hf-fg3 ml-2" style={{ fontSize: 10 }}>
                · {recentlyAdded.length} {recentlyAdded.length === 1 ? "title" : "titles"}
              </span>
              <span className="hf-spacer" />
              <button
                type="button"
                className="hf-btn sm ghost"
                aria-label="Open library"
                onClick={() => navigate("/library")}
              >
                Library
                <ArrowRight size={12} />
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {recentlyAdded.length === 0 ? (
                <div
                  className="text-center w-full py-6"
                  style={{ color: "var(--hf-fg-3)", fontSize: 12 }}
                >
                  Nothing added yet.
                </div>
              ) : (
                recentlyAdded.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="flex-shrink-0 cursor-pointer bg-transparent border-0 p-0"
                    onClick={() => navigate(`/game/${g.id}`)}
                    aria-label={`Open ${g.title}`}
                  >
                    <CoverArt game={g} width={60} height={80} rounded={4} />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface DashboardHeroProps {
  game: Game | null;
  status: DownloadStatus;
  title: string;
}

function DashboardHero({ game, status, title }: Readonly<DashboardHeroProps>) {
  const heroTitle = game?.title ?? title ?? status.name ?? "Downloading…";
  const progress = Math.max(0, Math.min(100, status.progress ?? 0));
  const downloaded = status.downloaded ?? 0;
  const total = status.size ?? 0;

  return (
    <div
      className="relative overflow-hidden"
      style={{
        height: 250,
        borderRadius: 14,
        border: "1px solid var(--hf-bd)",
      }}
    >
      <CoverBackdrop title={heroTitle} variant="hero" />
      {/* vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(circle at 20% 50%, rgba(0,0,0,0) 0%, rgba(0,0,0,.55) 100%)",
        }}
      />
      <div className="relative h-full flex items-center gap-6 px-7 py-6">
        <CoverArt
          game={game}
          title={heroTitle}
          width={150}
          height={200}
          rounded={8}
          shadow
          showLabel
        />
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
            Now downloading
          </div>
          <div
            className="hf-display text-white mb-2 truncate"
            style={{
              fontSize: 36,
              fontWeight: 600,
              lineHeight: 1,
              letterSpacing: "-.02em",
            }}
            title={heroTitle}
          >
            {heroTitle}
          </div>
          {game && (
            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-4"
              style={{ color: "rgba(255,255,255,.7)" }}
            >
              {game.developers && game.developers.length > 0 && (
                <span className="hf-display" style={{ fontSize: 13 }}>
                  {game.developers.slice(0, 2).join(" · ")}
                </span>
              )}
              {game.releaseDate && (
                <>
                  <span style={{ color: "rgba(255,255,255,.3)" }}>·</span>
                  <span className="hf-mono" style={{ fontSize: 11 }}>
                    {new Date(game.releaseDate).getFullYear()}
                  </span>
                </>
              )}
              {game.rating != null && (
                <>
                  <span style={{ color: "rgba(255,255,255,.3)" }}>·</span>
                  <span className="hf-mono" style={{ fontSize: 11, color: "var(--hf-warn)" }}>
                    ★ {(game.rating / 10).toFixed(1)}
                  </span>
                </>
              )}
              {game.genres && game.genres.length > 0 && (
                <>
                  <span style={{ color: "rgba(255,255,255,.3)" }}>·</span>
                  <span className="hf-mono" style={{ fontSize: 11, textTransform: "uppercase" }}>
                    {game.genres[0]}
                  </span>
                </>
              )}
            </div>
          )}

          {/* progress */}
          <div className="flex items-center gap-4 mb-4">
            <div
              className="flex-1 relative overflow-hidden"
              style={{
                height: 8,
                background: "rgba(0,0,0,.5)",
                borderRadius: 4,
                border: "1px solid rgba(255,255,255,.08)",
              }}
            >
              <div
                className="absolute inset-y-0 left-0"
                style={{
                  width: `${progress}%`,
                  background: "var(--hf-accent)",
                  borderRadius: 4,
                }}
              />
            </div>
            <div className="hf-display text-white" style={{ fontSize: 22, fontWeight: 600 }}>
              {Math.round(progress)}
              <span style={{ fontSize: 14, color: "rgba(255,255,255,.6)" }}>%</span>
            </div>
            <div
              className="hf-mono text-right"
              style={{ fontSize: 11, color: "rgba(255,255,255,.55)" }}
            >
              {total > 0 ? (
                <>
                  {formatBytes(downloaded)} / {formatBytes(total)}
                  {status.downloadSpeed ? ` · ${formatSpeed(status.downloadSpeed)}` : ""}
                  <br />
                  <span style={{ color: "rgba(255,255,255,.4)" }}>
                    ETA {formatEta(status.eta)}
                    {status.ratio != null ? ` · ratio ${status.ratio.toFixed(2)}` : ""}
                  </span>
                </>
              ) : (
                <span style={{ color: "rgba(255,255,255,.4)" }}>
                  {formatSpeed(status.downloadSpeed)}
                </span>
              )}
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              className="hf-btn"
              style={{
                background: "rgba(255,255,255,.12)",
                borderColor: "rgba(255,255,255,.18)",
                color: "white",
              }}
            >
              <Pause size={13} /> Pause
            </button>
            <button
              type="button"
              className="hf-btn ghost"
              style={{
                borderColor: "rgba(255,255,255,.18)",
                color: "rgba(255,255,255,.9)",
              }}
            >
              Open in client <ExternalLink size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface KpiCardProps {
  k: string;
  v: React.ReactNode;
  t: React.ReactNode;
}

function KpiCard({ k, v, t }: Readonly<KpiCardProps>) {
  return (
    <div className="hf-card hf-kpi">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      <div className="t">{t}</div>
    </div>
  );
}
