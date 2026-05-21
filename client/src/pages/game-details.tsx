import { useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { ArrowLeft, Loader2 } from "lucide-react";
import { type Game } from "@shared/schema";
import GameDetailsModal from "@/components/GameDetailsModal";

/**
 * Full-screen game details page (design page 5). Renders inside the app shell
 * (sidebar + topbar) with a breadcrumb, reusing GameDetailsModal in its
 * inline "page" variant so the hero + tabs match the modal exactly.
 */
export default function GameDetailsPage() {
  const [, params] = useRoute("/game/:id");
  const [, navigate] = useLocation();
  const id = params?.id;

  const { data: games = [], isLoading } = useQuery<Game[]>({
    queryKey: ["/api/games?includeHidden=true"],
  });

  const game = games.find((g) => g.id === id) ?? null;

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading game…
      </div>
    );
  }

  if (!game) {
    return (
      <div className="p-6">
        <button type="button" className="hf-btn ghost mb-4" onClick={() => navigate("/library")}>
          <ArrowLeft size={14} />
          Back to library
        </button>
        <p className="text-muted-foreground">Game not found.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center gap-2 px-6 py-2.5"
        style={{ borderBottom: "1px solid var(--hf-bd)" }}
      >
        <button
          type="button"
          className="hf-btn sm ghost"
          onClick={() => navigate("/library")}
          data-testid="button-back-to-library"
        >
          <ArrowLeft size={13} />
          Library
        </button>
        <span className="hf-crumb">/ {game.title}</span>
      </div>
      <div className="flex-1 min-h-0">
        <GameDetailsModal
          game={game}
          open
          variant="page"
          onOpenChange={(open) => {
            if (!open) navigate("/library");
          }}
        />
      </div>
    </div>
  );
}
