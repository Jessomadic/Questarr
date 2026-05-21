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

const gameListSpy = vi.fn();
vi.mock("@/components/GameListTable", () => ({
  default: (props: { games: Array<{ id: string }> }) => {
    gameListSpy(props);
    return <div data-testid="game-list-table" data-count={props.games.length} />;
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

const mk = (over: Partial<FakeGame>): FakeGame => ({
  id: "x",
  title: "Game",
  status: "owned",
  hidden: false,
  monitored: false,
  releaseDate: null,
  addedAt: new Date().toISOString(),
  ...over,
});

const wanted1 = mk({ id: "wanted-1", title: "Wanted One", status: "wanted", monitored: true });
const owned1 = mk({ id: "owned-1", title: "Owned One", status: "owned", monitored: true });
const owned2 = mk({ id: "owned-2", title: "Owned Two", status: "owned" });
const completed1 = mk({ id: "completed-1", title: "Completed One", status: "completed" });
const downloading1 = mk({ id: "downloading-1", title: "Downloading One", status: "downloading" });

const ALL = [wanted1, owned1, owned2, completed1, downloading1];

const createClient = () =>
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
    <QueryClientProvider client={createClient()}>
      <TooltipProvider>
        <LibraryPage />
      </TooltipProvider>
    </QueryClientProvider>
  );

const mockGames = (games: FakeGame[]) => {
  global.fetch = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.includes("/api/downloads/summary")) {
      return Promise.resolve({ ok: true, json: async () => ({}) } as Response);
    }
    if (url.includes("/api/search/preload") && method === "POST") {
      return Promise.resolve({
        ok: true,
        json: async () => ({ searched: 1, cached: 0, skipped: 0, failed: 0 }),
      } as Response);
    }
    return Promise.resolve({ ok: true, json: async () => games } as Response);
  });
};

const gridGames = (): FakeGame[] => {
  const calls = gameGridSpy.mock.calls;
  return (calls[calls.length - 1]?.[0]?.games ?? []) as FakeGame[];
};

describe("LibraryPage status chips", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    gameListSpy.mockClear();
    mockGames(ALL);
  });

  it("renders per-status counts in the chip aria-labels", async () => {
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(5));
    expect(screen.getByLabelText("Wanted — 1 games")).toBeInTheDocument();
    expect(screen.getByLabelText("Owned — 2 games")).toBeInTheDocument();
    expect(screen.getByLabelText("Completed — 1 games")).toBeInTheDocument();
    expect(screen.getByLabelText("Downloading — 1 games")).toBeInTheDocument();
  });

  it("filters to wanted games", async () => {
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(5));
    fireEvent.click(screen.getByTestId("chip-library-wanted"));
    await waitFor(() => {
      const games = gridGames();
      expect(games).toHaveLength(1);
      expect(games[0].id).toBe("wanted-1");
    });
  });

  it("filters to owned games", async () => {
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(5));
    fireEvent.click(screen.getByTestId("chip-library-owned"));
    await waitFor(() => {
      const games = gridGames();
      expect(games).toHaveLength(2);
      expect(games.every((g) => g.status === "owned")).toBe(true);
    });
  });

  it("filters to downloading games", async () => {
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(5));
    fireEvent.click(screen.getByTestId("chip-library-downloading"));
    await waitFor(() => {
      expect(gridGames().map((g) => g.id)).toEqual(["downloading-1"]);
    });
  });
});

describe("LibraryPage monitored chip", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    mockGames(ALL);
  });

  it("shows the monitored count and filters to monitored games", async () => {
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(5));

    const chip = screen.getByTestId("chip-monitored");
    expect(chip).toHaveTextContent("2"); // wanted1 + owned1

    fireEvent.click(chip);
    await waitFor(() => {
      const games = gridGames();
      expect(games).toHaveLength(2);
      expect(games.every((g) => g.monitored)).toBe(true);
    });
  });
});

describe("LibraryPage view mode + Search all", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
    gameListSpy.mockClear();
    mockGames(ALL);
  });

  it("renders the grid view by default and the list table when list view is active", async () => {
    localStorage.setItem("libraryViewMode", "list");
    renderPage();
    await waitFor(() => {
      expect(screen.getByTestId("game-list-table")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("game-grid")).not.toBeInTheDocument();
  });

  it("triggers the preload search for the displayed games when Search all is clicked", async () => {
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(5));

    fireEvent.click(screen.getByRole("button", { name: /search all/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/search/preload"),
        expect.objectContaining({ method: "POST" })
      );
    });
  });
});

describe("LibraryPage empty states", () => {
  beforeEach(() => {
    localStorage.clear();
    gameGridSpy.mockClear();
  });

  it("shows the empty-library state when there are no games", async () => {
    mockGames([]);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("No games in library")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("chip-library-all")).not.toBeInTheDocument();
  });

  it("shows the no-match state when filters exclude everything", async () => {
    mockGames([owned1, owned2]);
    renderPage();
    await waitFor(() => expect(gridGames()).toHaveLength(2));

    fireEvent.click(screen.getByTestId("chip-library-downloading"));

    await waitFor(() => {
      expect(screen.getByText("No games match your filters")).toBeInTheDocument();
    });
  });
});
