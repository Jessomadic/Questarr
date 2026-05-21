/** @vitest-environment jsdom */
import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import GameListTable from "../src/components/GameListTable";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@/components/StatusBadge", () => ({
  default: ({ status }: { status: string }) => <span data-testid="status-badge">{status}</span>,
}));

vi.mock("@/components/MonitorBtn", () => ({
  default: ({ gameId, monitored }: { gameId: string; monitored: boolean }) => (
    <span data-testid={`monitor-${gameId}`} data-monitored={String(monitored)} />
  ),
}));

vi.mock("@/components/GameDetailsModal", () => ({
  default: ({ open, game }: { open: boolean; game: { id: string } }) =>
    open ? <div data-testid="details-modal" data-game={game.id} /> : null,
}));

vi.mock("@/components/GameDownloadDialog", () => ({
  default: ({ open, game }: { open: boolean; game: { id: string } }) =>
    open ? <div data-testid="download-dialog" data-game={game.id} /> : null,
}));

// Render the dropdown menu inline so its items are always clickable.
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: React.PropsWithChildren) => <>{children}</>,
  DropdownMenuTrigger: ({ children }: React.PropsWithChildren<{ asChild?: boolean }>) => (
    <>{children}</>
  ),
  DropdownMenuContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: React.PropsWithChildren<{ onClick?: () => void }>) => (
    <button role="menuitem" onClick={onClick}>
      {children}
    </button>
  ),
}));

interface FakeGame {
  id: string;
  title: string;
  status: string;
  hidden?: boolean;
  monitored?: boolean;
  rating?: number | null;
  releaseDate?: string | null;
  addedAt?: string | null;
  genres?: string[];
  platforms?: string[];
}

const gameA: FakeGame = {
  id: "a",
  title: "Alpha Game",
  status: "wanted",
  monitored: true,
  rating: 85,
  releaseDate: "2022-05-01T00:00:00.000Z",
  addedAt: "2024-01-02T00:00:00.000Z",
  genres: ["Action", "RPG", "Extra"],
  platforms: ["PC", "PS5"],
};
const gameB: FakeGame = {
  id: "b",
  title: "Beta Game",
  status: "owned",
  hidden: false,
  rating: null,
  releaseDate: null,
  addedAt: null,
  genres: [],
  platforms: [],
};

const renderTable = (props: Partial<React.ComponentProps<typeof GameListTable>> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <GameListTable games={[gameA, gameB] as never} {...props} />
      </TooltipProvider>
    </QueryClientProvider>
  );
};

describe("GameListTable", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders a row per game with title, monitor toggle and status", () => {
    renderTable();
    expect(screen.getByTestId("row-library-a")).toBeInTheDocument();
    expect(screen.getByTestId("row-library-b")).toBeInTheDocument();
    expect(screen.getByText("Alpha Game")).toBeInTheDocument();
    expect(screen.getByTestId("monitor-a")).toHaveAttribute("data-monitored", "true");
    expect(screen.getByTestId("monitor-b")).toHaveAttribute("data-monitored", "false");
  });

  it("formats rating, year, genres and platforms with fallbacks", () => {
    renderTable();
    const rowA = screen.getByTestId("row-library-a");
    // rating 85 → 8.5, year 2022, first two genres joined
    expect(within(rowA).getByText("8.5")).toBeInTheDocument();
    expect(within(rowA).getByText("2022")).toBeInTheDocument();
    expect(within(rowA).getByText("Action, RPG")).toBeInTheDocument();
    expect(within(rowA).getByText("PC, PS5")).toBeInTheDocument();

    const rowB = screen.getByTestId("row-library-b");
    // null rating, no release date, empty genres/platforms → em dashes
    expect(within(rowB).getAllByText("—").length).toBeGreaterThanOrEqual(3);
  });

  it("opens the details modal when a row is clicked", async () => {
    renderTable();
    fireEvent.click(screen.getByTestId("row-library-a"));
    await waitFor(() => {
      expect(screen.getByTestId("details-modal")).toHaveAttribute("data-game", "a");
    });
  });

  it("opens the download dialog from the row's grab button", async () => {
    renderTable();
    fireEvent.click(screen.getByTestId("button-grab-b"));
    await waitFor(() => {
      expect(screen.getByTestId("download-dialog")).toHaveAttribute("data-game", "b");
    });
  });

  it("cycles status via the status button", () => {
    const onStatusChange = vi.fn();
    renderTable({ onStatusChange });
    // gameA is "wanted" → next is "owned"
    const rowA = screen.getByTestId("row-library-a");
    fireEvent.click(within(rowA).getByTitle("Cycle status"));
    expect(onStatusChange).toHaveBeenCalledWith("a", "owned");
  });

  it("renders selection checkboxes only when selectable", () => {
    const { rerender } = renderTable({ selectable: false });
    expect(screen.queryByLabelText("Select Alpha Game")).not.toBeInTheDocument();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <GameListTable
            games={[gameA, gameB] as never}
            selectable
            selectedGameIds={new Set(["a"])}
            onToggleSelected={vi.fn()}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
    const checkbox = screen.getByLabelText("Select Alpha Game") as HTMLInputElement;
    expect(checkbox).toBeInTheDocument();
    expect(checkbox.checked).toBe(true);
  });

  it("invokes onToggleSelected when a selection checkbox changes", () => {
    const onToggleSelected = vi.fn();
    renderTable({ selectable: true, selectedGameIds: new Set(), onToggleSelected });
    fireEvent.click(screen.getByLabelText("Select Beta Game"));
    expect(onToggleSelected).toHaveBeenCalledWith("b", true);
  });

  it("opens details from the More-actions 'View details' menu item", async () => {
    renderTable();
    fireEvent.click(screen.getAllByRole("menuitem", { name: "View details" })[0]);
    await waitFor(() => {
      expect(screen.getByTestId("details-modal")).toHaveAttribute("data-game", "a");
    });
  });

  it("cycles status from the 'Mark as' menu item using nextStatus", () => {
    const onStatusChange = vi.fn();
    renderTable({ onStatusChange });
    // gameA "wanted" → "owned"
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark as owned" }));
    expect(onStatusChange).toHaveBeenCalledWith("a", "owned");
  });

  it("wraps a completed game back to wanted (nextStatus default branch)", () => {
    const onStatusChange = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <GameListTable
            games={[{ ...gameA, id: "c", title: "Done Game", status: "completed" }] as never}
            onStatusChange={onStatusChange}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark as wanted" }));
    expect(onStatusChange).toHaveBeenCalledWith("c", "wanted");
  });

  it("shows a Hide action and fires onToggleHidden when provided", () => {
    const onToggleHidden = vi.fn();
    renderTable({ onToggleHidden });
    // gameB is not hidden → label "Hide"
    const hideItems = screen.getAllByRole("menuitem", { name: "Hide" });
    fireEvent.click(hideItems[hideItems.length - 1]);
    expect(onToggleHidden).toHaveBeenCalledWith("b", true);
  });

  it("omits the hide action when onToggleHidden is not provided", () => {
    renderTable();
    expect(screen.queryByRole("menuitem", { name: "Hide" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Unhide" })).not.toBeInTheDocument();
  });
});
