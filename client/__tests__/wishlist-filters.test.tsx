/** @vitest-environment jsdom */
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import WishlistPage from "../src/pages/wishlist";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const gameGridSpy = vi.fn();
vi.mock("@/components/GameGrid", () => ({
  default: (props: { games: Array<{ id: string }> }) => {
    gameGridSpy(props);
    return <div data-testid="game-grid" data-count={props.games.length} />;
  },
}));

interface FakeGame {
  id: string;
  title: string;
  status: string;
  hidden: boolean;
  monitored?: boolean;
  releaseDate: string | null;
  addedAt: string;
  searchResultsAvailable?: boolean;
}

const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

const releasedMonitored: FakeGame = {
  id: "released-monitored",
  title: "Released Monitored",
  status: "wanted",
  hidden: false,
  monitored: true,
  releaseDate: past,
  addedAt: new Date().toISOString(),
  searchResultsAvailable: true,
};
const releasedPlain: FakeGame = {
  id: "released-plain",
  title: "Released Plain",
  status: "wanted",
  hidden: false,
  monitored: false,
  releaseDate: past,
  addedAt: new Date().toISOString(),
  searchResultsAvailable: false,
};
const upcoming: FakeGame = {
  id: "upcoming-1",
  title: "Upcoming",
  status: "wanted",
  hidden: false,
  monitored: true,
  releaseDate: future,
  addedAt: new Date().toISOString(),
};
const tba: FakeGame = {
  id: "tba-1",
  title: "TBA",
  status: "wanted",
  hidden: false,
  monitored: false,
  releaseDate: null,
  addedAt: new Date().toISOString(),
};

const ALL_GAMES = [releasedMonitored, releasedPlain, upcoming, tba];

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        queryFn: async ({ queryKey }) => {
          const response = await fetch(queryKey.join(""));
          if (!response.ok) throw new Error("Network response was not ok");
          return response.json();
        },
      },
      mutations: { retry: false },
    },
  });

const renderPage = () =>
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <TooltipProvider>
        <WishlistPage />
      </TooltipProvider>
    </QueryClientProvider>
  );

const mockGames = (games: FakeGame[]) => {
  global.fetch = vi.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/downloads/summary")) {
      return Promise.resolve({ ok: true, json: async () => ({}) } as Response);
    }
    return Promise.resolve({ ok: true, json: async () => games } as Response);
  });
};

// Wishlist renders a separate GameGrid per section (released / upcoming / tba),
// so collect every game passed to any grid in the latest render pass.
const allGridGames = (): FakeGame[] => {
  const ids = new Set<string>();
  const games: FakeGame[] = [];
  for (const [props] of gameGridSpy.mock.calls) {
    for (const g of (props?.games ?? []) as FakeGame[]) {
      if (!ids.has(g.id)) {
        ids.add(g.id);
        games.push(g);
      }
    }
  }
  return games;
};

describe("WishlistPage monitored chip", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    mockGames(ALL_GAMES);
  });

  it("shows the monitored count in the chip", async () => {
    renderPage();
    await waitFor(() => expect(gameGridSpy).toHaveBeenCalled());
    // releasedMonitored + upcoming are monitored
    const chip = screen.getByTestId("chip-monitored");
    expect(chip).toHaveTextContent("2");
    expect(chip).toHaveAttribute("aria-pressed", "false");
  });

  it("filters to monitored games only when toggled on", async () => {
    renderPage();
    await waitFor(() => expect(allGridGames().length).toBeGreaterThan(0));

    // Clear the spy so we only read the grids rendered after the toggle.
    gameGridSpy.mockClear();
    fireEvent.click(screen.getByTestId("chip-monitored"));

    await waitFor(() => {
      const games = allGridGames();
      expect(games.length).toBe(2);
      expect(games.every((g) => g.monitored)).toBe(true);
    });
    expect(screen.getByTestId("chip-monitored")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("WishlistPage section split and unreleased toggle", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    mockGames(ALL_GAMES);
  });

  it("renders three sections (released, upcoming, TBA) when unreleased is shown", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Released")).toBeInTheDocument();
      expect(screen.getByText("Upcoming")).toBeInTheDocument();
      expect(screen.getByText("To Be Announced")).toBeInTheDocument();
    });
  });

  it("hides upcoming and TBA sections when the Unreleased chip is toggled off", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Upcoming")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("chip-unreleased"));

    await waitFor(() => {
      expect(screen.queryByText("Upcoming")).not.toBeInTheDocument();
      expect(screen.queryByText("To Be Announced")).not.toBeInTheDocument();
    });
    // Released section remains.
    expect(screen.getByText("Released")).toBeInTheDocument();
  });
});

describe("WishlistPage header stats", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
  });

  it("renders the ready-to-grab count when games have search results", async () => {
    mockGames(ALL_GAMES);
    renderPage();
    // releasedMonitored has searchResultsAvailable: true → 1 ready
    await waitFor(() => {
      expect(screen.getByText(/1 ready/)).toBeInTheDocument();
    });
  });

  it("shows the empty wishlist state when there are no games", async () => {
    mockGames([]);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Your wishlist is empty")).toBeInTheDocument();
    });
    // No GameGrid sections render for an empty wishlist.
    expect(screen.queryByTestId("game-grid")).not.toBeInTheDocument();
  });
});
