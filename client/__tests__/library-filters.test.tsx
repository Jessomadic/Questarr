/** @vitest-environment jsdom */
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import LibraryPage from "../src/pages/library";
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

const owned1: FakeGame = {
  id: "owned-1",
  title: "Owned One",
  status: "owned",
  hidden: false,
  monitored: true,
  releaseDate: null,
  addedAt: new Date().toISOString(),
};
const owned2: FakeGame = {
  id: "owned-2",
  title: "Owned Two",
  status: "owned",
  hidden: false,
  monitored: false,
  releaseDate: null,
  addedAt: new Date().toISOString(),
};
const completed1: FakeGame = {
  id: "completed-1",
  title: "Completed One",
  status: "completed",
  hidden: false,
  monitored: true,
  releaseDate: null,
  addedAt: new Date().toISOString(),
};
const downloading1: FakeGame = {
  id: "downloading-1",
  title: "Downloading One",
  status: "downloading",
  hidden: false,
  monitored: false,
  releaseDate: null,
  addedAt: new Date().toISOString(),
};

const ALL_GAMES = [owned1, owned2, completed1, downloading1];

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
        <LibraryPage />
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

const lastGames = (): FakeGame[] => {
  const calls = gameGridSpy.mock.calls;
  return (calls[calls.length - 1]?.[0]?.games ?? []) as FakeGame[];
};

describe("LibraryPage status filter chips", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    mockGames(ALL_GAMES);
  });

  it("renders the header status counts derived from the library games", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    // 2 owned, 1 completed, 1 downloading — asserted via the chip aria-labels,
    // which embed the per-status counts.
    expect(screen.getByLabelText("Owned — 2 games")).toBeInTheDocument();
    expect(screen.getByLabelText("Completed — 1 games")).toBeInTheDocument();
    expect(screen.getByLabelText("Downloading — 1 games")).toBeInTheDocument();
  });

  it("defaults to the All chip showing every non-hidden game", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));
    expect(screen.getByTestId("chip-library-all")).toHaveAttribute("aria-selected", "true");
  });

  it("filters to owned games when the Owned chip is clicked", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-library-owned"));

    await waitFor(() => {
      const games = lastGames();
      expect(games).toHaveLength(2);
      expect(games.every((g) => g.status === "owned")).toBe(true);
    });
    expect(screen.getByTestId("chip-library-owned")).toHaveAttribute("aria-selected", "true");
  });

  it("filters to completed games when the Completed chip is clicked", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-library-completed"));

    await waitFor(() => {
      const games = lastGames();
      expect(games).toHaveLength(1);
      expect(games[0].id).toBe("completed-1");
    });
  });

  it("filters to downloading games when the Downloading chip is clicked", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-library-downloading"));

    await waitFor(() => {
      const games = lastGames();
      expect(games).toHaveLength(1);
      expect(games[0].id).toBe("downloading-1");
    });
  });

  it("returns to the full list when All is clicked after another chip", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-library-owned"));
    await waitFor(() => expect(lastGames()).toHaveLength(2));

    fireEvent.click(screen.getByTestId("chip-library-all"));
    await waitFor(() => expect(lastGames()).toHaveLength(4));
  });
});

describe("LibraryPage monitored chip", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    mockGames(ALL_GAMES);
  });

  it("shows the monitored count in the chip", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));
    // owned1 + completed1 are monitored
    const chip = screen.getByTestId("chip-monitored");
    expect(chip).toHaveTextContent("2");
    expect(chip).toHaveAttribute("aria-pressed", "false");
  });

  it("filters to monitored games only when toggled on", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-monitored"));

    await waitFor(() => {
      const games = lastGames();
      expect(games).toHaveLength(2);
      expect(games.every((g) => g.monitored)).toBe(true);
    });
    expect(screen.getByTestId("chip-monitored")).toHaveAttribute("aria-pressed", "true");
  });

  it("combines the monitored chip with a status chip", async () => {
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-monitored"));
    fireEvent.click(screen.getByTestId("chip-library-owned"));

    await waitFor(() => {
      const games = lastGames();
      expect(games).toHaveLength(1);
      expect(games[0].id).toBe("owned-1");
    });
  });

  it("shows the no-match empty state when the monitored filter excludes everything", async () => {
    mockGames([owned2, downloading1]); // none monitored
    renderPage();
    await waitFor(() => expect(lastGames()).toHaveLength(2));

    fireEvent.click(screen.getByTestId("chip-monitored"));

    await waitFor(() => {
      expect(screen.getByText("No games match your filters")).toBeInTheDocument();
    });
  });
});

describe("LibraryPage empty states", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
  });

  it("shows the empty library state when there are no games", async () => {
    mockGames([]);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("No games in library")).toBeInTheDocument();
    });
    // The status chip row only renders when games exist.
    expect(screen.queryByTestId("chip-library-all")).not.toBeInTheDocument();
  });
});
