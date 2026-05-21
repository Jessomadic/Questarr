import React, { lazy, Suspense, useState } from "react";
import { Download, MoreHorizontal } from "lucide-react";
import { type Game } from "@shared/schema";
import { type GameStatus } from "./StatusBadge";
import StatusBadge from "./StatusBadge";
import MonitorBtn from "./MonitorBtn";
import CoverBackdrop from "./CoverBackdrop";
import LazyModalFallback from "./LazyModalFallback";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const GameDetailsModal = lazy(() => import("./GameDetailsModal"));
const GameDownloadDialog = lazy(() => import("./GameDownloadDialog"));

interface GameListTableProps {
  games: Game[];
  onStatusChange?: (gameId: string, newStatus: GameStatus) => void;
  onToggleHidden?: (gameId: string, hidden: boolean) => void;
  selectable?: boolean;
  selectedGameIds?: Set<string>;
  onToggleSelected?: (gameId: string, selected: boolean) => void;
}

function nextStatus(status: GameStatus): GameStatus {
  if (status === "wanted") return "owned";
  if (status === "owned") return "completed";
  return "wanted";
}

/**
 * Dense, table-based list view for the Library (design page 4):
 * checkbox · cover · title+series · monitor · status · rating · year ·
 * genre · platform · added · grab · more. Row click opens details.
 */
export default function GameListTable({
  games,
  onStatusChange,
  onToggleHidden,
  selectable = false,
  selectedGameIds,
  onToggleSelected,
}: Readonly<GameListTableProps>) {
  const [detailsGame, setDetailsGame] = useState<Game | null>(null);
  const [downloadGame, setDownloadGame] = useState<Game | null>(null);

  return (
    <div className="hf-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="hf-tbl" data-testid="table-library-list">
          <thead>
            <tr>
              {selectable && <th style={{ width: 32 }}></th>}
              <th style={{ width: 44 }}></th>
              <th>Title</th>
              <th style={{ width: 120 }}>Status</th>
              <th style={{ width: 70 }}>Rating</th>
              <th style={{ width: 64 }}>Year</th>
              <th style={{ width: 150 }}>Genre</th>
              <th style={{ width: 120 }}>Platform</th>
              <th style={{ width: 110 }}>Added</th>
              <th style={{ width: 90 }}></th>
            </tr>
          </thead>
          <tbody>
            {games.map((game) => {
              const year = game.releaseDate ? new Date(game.releaseDate).getFullYear() : null;
              const added = game.addedAt ? new Date(game.addedAt).toISOString().slice(0, 10) : "—";
              return (
                <tr
                  key={game.id}
                  onClick={() => setDetailsGame(game)}
                  style={{ cursor: "pointer" }}
                  data-testid={`row-library-${game.id}`}
                >
                  {selectable && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedGameIds?.has(game.id) ?? false}
                        onChange={(e) => onToggleSelected?.(game.id, e.target.checked)}
                        aria-label={`Select ${game.title}`}
                      />
                    </td>
                  )}
                  <td>
                    <div
                      className="relative overflow-hidden"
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
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <div onClick={(e) => e.stopPropagation()}>
                        <MonitorBtn
                          gameId={game.id}
                          monitored={game.monitored ?? false}
                          variant="compact"
                        />
                      </div>
                      <span className="font-medium truncate" style={{ maxWidth: 320 }}>
                        {game.title}
                      </span>
                    </div>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => onStatusChange?.(game.id, nextStatus(game.status))}
                      title="Cycle status"
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}
                    >
                      <StatusBadge status={game.status} />
                    </button>
                  </td>
                  <td className="hf-mono hf-fg2">
                    {game.rating != null ? (game.rating / 10).toFixed(1) : "—"}
                  </td>
                  <td className="hf-mono hf-fg2">{year ?? "—"}</td>
                  <td className="hf-fg2 truncate" style={{ maxWidth: 150 }}>
                    {(game.genres ?? []).slice(0, 2).join(", ") || "—"}
                  </td>
                  <td className="hf-fg2 truncate" style={{ maxWidth: 120 }}>
                    {(game.platforms ?? []).slice(0, 2).join(", ") || "—"}
                  </td>
                  <td className="hf-mono hf-fg3" style={{ fontSize: 11 }}>
                    {added}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        className="hf-btn sm ghost icon"
                        onClick={() => setDownloadGame(game)}
                        aria-label={`Grab ${game.title}`}
                        data-testid={`button-grab-${game.id}`}
                      >
                        <Download size={12} />
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="hf-btn sm ghost icon"
                            aria-label={`More actions for ${game.title}`}
                          >
                            <MoreHorizontal size={12} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setDetailsGame(game)}>
                            View details
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => onStatusChange?.(game.id, nextStatus(game.status))}
                          >
                            Mark as {nextStatus(game.status)}
                          </DropdownMenuItem>
                          {onToggleHidden && (
                            <DropdownMenuItem onClick={() => onToggleHidden(game.id, !game.hidden)}>
                              {game.hidden ? "Unhide" : "Hide"}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {detailsGame && (
        <Suspense fallback={<LazyModalFallback />}>
          <GameDetailsModal
            game={detailsGame}
            open={!!detailsGame}
            onOpenChange={(open) => {
              if (!open) setDetailsGame(null);
            }}
          />
        </Suspense>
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
