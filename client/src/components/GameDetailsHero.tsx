import React from "react";
import { Star } from "lucide-react";
import type { Game } from "@shared/schema";
import { gradientForTitle } from "@/lib/cover-gradient";
import StatusBadge from "./StatusBadge";

interface GameDetailsHeroProps {
  game: Game;
  /** Buttons rendered along the bottom-left of the hero (Grab / Search / etc). */
  actions?: React.ReactNode;
  /** Optional right-aligned status text (e.g. "Auto-search on · last checked 11m ago"). */
  status?: React.ReactNode;
  /** Optional pre-title eyebrow label (e.g. "MAFIA · INSTALLMENT 04"). */
  eyebrow?: React.ReactNode;
}

function formatReleaseDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function GameDetailsHero({
  game,
  actions,
  status,
  eyebrow,
}: Readonly<GameDetailsHeroProps>) {
  const grad = gradientForTitle(game.title);
  const release = formatReleaseDate(game.releaseDate);
  const studios = [...(game.developers ?? []), ...(game.publishers ?? [])].slice(0, 2);
  const platforms = (game.platforms ?? []).slice(0, 4);
  const genres = (game.genres ?? []).slice(0, 3);

  return (
    <div
      className="relative overflow-hidden"
      style={{
        background: `linear-gradient(${grad.angle}deg, ${grad.from} 0%, ${grad.to} 100%)`,
        borderBottom: "1px solid var(--hf-bd)",
      }}
    >
      {/* radial vignette + bottom fade */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(circle at 20% 50%, rgba(0,0,0,0) 0%, rgba(0,0,0,.7) 100%)",
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "linear-gradient(180deg, rgba(10,12,18,0) 55%, rgba(10,12,18,.92) 100%)",
        }}
      />

      <div className="relative flex gap-6 p-6 md:p-7" style={{ minHeight: 260 }}>
        {/* Cover */}
        <div className="flex-shrink-0 hidden sm:block">
          {game.coverUrl ? (
            <img
              src={game.coverUrl}
              alt={`${game.title} cover`}
              data-testid={`img-cover-${game.id}`}
              className="block"
              style={{
                width: 170,
                aspectRatio: "3/4",
                objectFit: "cover",
                borderRadius: 8,
                boxShadow: "0 30px 70px -20px rgba(0,0,0,.85), 0 0 0 1px rgba(255,255,255,.08)",
              }}
            />
          ) : (
            <div
              style={{
                width: 170,
                aspectRatio: "3/4",
                borderRadius: 8,
                background: `linear-gradient(${grad.angle}deg, ${grad.from} 0%, ${grad.to} 100%)`,
                boxShadow: "0 30px 70px -20px rgba(0,0,0,.85), 0 0 0 1px rgba(255,255,255,.08)",
              }}
            />
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          {eyebrow && (
            <div
              className="hf-mono mb-2"
              style={{
                fontSize: 11,
                letterSpacing: ".18em",
                color: "rgba(255,255,255,.55)",
                textTransform: "uppercase",
              }}
            >
              {eyebrow}
            </div>
          )}
          <h1
            className="hf-display text-white m-0"
            style={{
              fontSize: 38,
              fontWeight: 600,
              lineHeight: 0.98,
              letterSpacing: "-.025em",
              marginBottom: 12,
            }}
            data-testid={`text-game-title-${game.id}`}
          >
            {game.title}
          </h1>

          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-3"
            style={{ color: "rgba(255,255,255,.75)", fontSize: 13 }}
          >
            {game.rating != null && (
              <span
                className="inline-flex items-center gap-1.5"
                data-testid={`text-rating-${game.id}`}
              >
                <Star size={13} style={{ color: "var(--hf-warn)" }} fill="currentColor" />
                <b className="hf-display" style={{ fontWeight: 600, fontSize: 16, color: "white" }}>
                  {game.rating.toFixed(1)}/10
                </b>
                <span style={{ color: "rgba(255,255,255,.5)", fontSize: 11 }}>IGDB</span>
              </span>
            )}
            {release && (
              <>
                {game.rating != null && <span style={{ color: "rgba(255,255,255,.25)" }}>·</span>}
                <span data-testid={`text-release-date-${game.id}`}>
                  Released <b style={{ color: "white", fontWeight: 500 }}>{release}</b>
                </span>
              </>
            )}
            {studios.length > 0 && (
              <>
                <span style={{ color: "rgba(255,255,255,.25)" }}>·</span>
                <span>{studios.join(" / ")}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 mb-4">
            <StatusBadge status={game.status} />
            {genres.map((g) => (
              <span key={g} className="hf-pill">
                {g}
              </span>
            ))}
            {platforms.map((p) => (
              <span
                key={p}
                className="hf-pill"
                style={{
                  background: "rgba(255,255,255,.08)",
                  color: "rgba(255,255,255,.85)",
                  borderColor: "rgba(255,255,255,.18)",
                }}
              >
                {p}
              </span>
            ))}
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-2">
            {actions}
            {status && (
              <>
                <span className="flex-1" />
                <span
                  className="hf-mono hidden md:inline"
                  style={{
                    fontSize: 10.5,
                    color: "rgba(255,255,255,.55)",
                    letterSpacing: ".06em",
                  }}
                >
                  {status}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
