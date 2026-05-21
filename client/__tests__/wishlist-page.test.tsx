/** @vitest-environment jsdom */
import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import WishlistPage from "../src/pages/wishlist";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@/components/GameDownloadDialog", () => ({
  default: ({ open, game }: { open: boolean; game: { id: string } }) =>
    open ? <div data-testid="download-dialog" data-game={game.id} /> : null,
}));

interface FakeGame {
  id: string;
  title: string;
  status: string;
  monitored?: boolean;
  releaseDate: string | null;
  searchResultsAvailable?: boolean;
  genres?: string[];
}

const isoInDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const available: FakeGame = {
  id: "available-1",
  title: "Available Game",
  status: "wanted",
  monitored: true,
  releaseDate: isoInDays(-10),
  searchResultsAvailable: true,
};
const soon: FakeGame = {
  id: "soon-1",
  title: "Soon Game",
  status: "wanted",
  monitored: false,
  releaseDate: isoInDays(15),
  searchResultsAvailable: false,
};
const unreleased: FakeGame = {
  id: "unreleased-1",
  title: "Unreleased Game",
  status: "wanted",
  monitored: true,
  releaseDate: isoInDays(200),
  searchResultsAvailable: false,
};
const searching: FakeGame = {
  id: "searching-1",
  title: "Searching Game",
  status: "wanted",
  monitored: false,
  releaseDate: isoInDays(-100),
  searchResultsAvailable: false,
};

const ALL = [available, soon, unreleased, searching];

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
        <WishlistPage />
      </TooltipProvider>
    </QueryClientProvider>
  );

const mockData = (games: FakeGame[], indexers: unknown[] = []) => {
  global.fetch = vi.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/indexers")) {
      return Promise.resolve({ ok: true, json: async () => indexers } as Response);
    }
    return Promise.resolve({ ok: true, json: async () => games } as Response);
  });
};

const rowIds = () =>
  screen
    .queryAllByTestId(/^row-wishlist-/)
    .map((el) => el.getAttribute("data-testid")?.replace("row-wishlist-", ""));

describe("WishlistPage buckets", () => {
  beforeEach(() => {
    gameFetchReset();
  });
  function gameFetchReset() {
    vi.clearAllMocks();
    mockData(ALL, [
      { id: "i1", enabled: true },
      { id: "i2", enabled: false },
    ]);
  }

  it("renders all wanted games in the table by default", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));
    expect(screen.getByTestId("chip-wishlist-all")).toHaveAttribute("aria-selected", "true");
  });

  it("filters to the available bucket", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-wishlist-available"));

    await waitFor(() => {
      expect(rowIds()).toEqual(["available-1"]);
    });
  });

  it("filters to the soon bucket", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-wishlist-soon"));

    await waitFor(() => expect(rowIds()).toEqual(["soon-1"]));
  });

  it("filters to the unreleased bucket", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-wishlist-unreleased"));

    await waitFor(() => expect(rowIds()).toEqual(["unreleased-1"]));
  });

  it("filters to the searching bucket", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("chip-wishlist-searching"));

    await waitFor(() => expect(rowIds()).toEqual(["searching-1"]));
  });
});

describe("WishlistPage monitored + search filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockData(ALL);
  });

  it("shows the monitored count and filters to monitored games", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    const chip = screen.getByTestId("chip-monitored");
    expect(chip).toHaveTextContent("2"); // available + unreleased

    fireEvent.click(chip);
    await waitFor(() => {
      expect(rowIds().sort()).toEqual(["available-1", "unreleased-1"]);
    });
    expect(chip).toHaveAttribute("aria-pressed", "true");
  });

  it("filters rows by the search query", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.change(screen.getByLabelText("Filter wishlist"), { target: { value: "soon" } });

    await waitFor(() => expect(rowIds()).toEqual(["soon-1"]));
  });

  it("shows the no-match empty state when filters exclude everything", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.change(screen.getByLabelText("Filter wishlist"), {
      target: { value: "zzz-no-match" },
    });

    await waitFor(() => {
      expect(screen.getByText("No games match your filters")).toBeInTheDocument();
    });
  });
});

describe("WishlistPage grab workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockData(ALL);
  });

  it("renders the available-now callout when there are ready games", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/available across your indexers right now/)).toBeInTheDocument();
    });
  });

  it("opens the download dialog from a row's Grab button", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("button-grab-available-1"));

    await waitFor(() => {
      const dialog = screen.getByTestId("download-dialog");
      expect(dialog).toHaveAttribute("data-game", "available-1");
    });
  });

  it("opens the download dialog from a row's Search button for non-available games", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    fireEvent.click(screen.getByTestId("button-search-soon-1"));

    await waitFor(() => {
      expect(screen.getByTestId("download-dialog")).toHaveAttribute("data-game", "soon-1");
    });
  });

  it("toggles a row checkbox and reflects the selected count in the footer", async () => {
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(4));

    const row = screen.getByTestId("row-wishlist-available-1");
    fireEvent.click(within(row).getByLabelText("Select Available Game"));

    await waitFor(() => {
      expect(screen.getByText(/1 selected/)).toBeInTheDocument();
    });
  });
});

describe("WishlistPage empty state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the empty wishlist state when there are no wanted games", async () => {
    mockData([]);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Your wishlist is empty")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("table-wishlist")).not.toBeInTheDocument();
  });
});
