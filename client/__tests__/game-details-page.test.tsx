/** @vitest-environment jsdom */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import GameDetailsPage from "../src/pages/game-details";

const navigateSpy = vi.fn();
let routeId: string | undefined = "g1";
vi.mock("wouter", () => ({
  useRoute: () => [true, { id: routeId }],
  useLocation: () => ["/game/g1", navigateSpy],
}));

vi.mock("@/components/GameDetailsModal", () => ({
  default: ({ game, variant }: { game: { id: string }; variant?: string }) => (
    <div data-testid="game-details-body" data-game={game.id} data-variant={variant} />
  ),
}));

const GAMES_KEY = "/api/games?includeHidden=true";

const renderWith = (opts: { games?: unknown[]; loading?: boolean }) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        queryFn: opts.loading ? () => new Promise(() => {}) : async () => opts.games ?? [],
      },
    },
  });
  if (!opts.loading) client.setQueryData([GAMES_KEY], opts.games ?? []);
  return render(
    <QueryClientProvider client={client}>
      <GameDetailsPage />
    </QueryClientProvider>
  );
};

describe("GameDetailsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeId = "g1";
  });

  it("shows a loading state while games are being fetched", () => {
    renderWith({ loading: true });
    expect(screen.getByText("Loading game…")).toBeInTheDocument();
  });

  it("shows a not-found state when the routed id is not in the library", () => {
    renderWith({ games: [{ id: "other", title: "Other" }] });
    expect(screen.getByText("Game not found.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /back to library/i }));
    expect(navigateSpy).toHaveBeenCalledWith("/library");
  });

  it("renders the breadcrumb and the page-variant details body for a found game", () => {
    renderWith({ games: [{ id: "g1", title: "Found Game" }] });
    expect(screen.getByText("/ Found Game")).toBeInTheDocument();
    const body = screen.getByTestId("game-details-body");
    expect(body).toHaveAttribute("data-game", "g1");
    expect(body).toHaveAttribute("data-variant", "page");
  });

  it("navigates back to the library from the breadcrumb back button", () => {
    renderWith({ games: [{ id: "g1", title: "Found Game" }] });
    fireEvent.click(screen.getByTestId("button-back-to-library"));
    expect(navigateSpy).toHaveBeenCalledWith("/library");
  });
});
