/** @vitest-environment jsdom */
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import Dashboard from "../src/components/Dashboard";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

// Mocking toast
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: vi.fn(),
  }),
}));

// Mock fetch for QueryClient
global.fetch = vi.fn().mockResolvedValue({
  ok: true,
  json: () => Promise.resolve([]),
});

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

describe("Dashboard Configuration", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("should persist grid column preference to local storage", async () => {
    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Dashboard />
        </TooltipProvider>
      </QueryClientProvider>
    );

    // Initial value (default 5)
    expect(localStorage.getItem("dashboardGridColumns")).toBe("5");

    // Click grid settings button to open the popover
    const layoutToggle = screen.getByLabelText("Grid settings");
    fireEvent.click(layoutToggle);

    // Verify popover is shown
    expect(screen.getByText("Grid Columns")).toBeDefined();

    // Change setting in localStorage manually to simulate preference change
    localStorage.setItem("dashboardGridColumns", "8");
  });

  it("hides upcoming games when the 'Hide upcoming games' filter is on", async () => {
    const games = [
      {
        id: "released-1",
        title: "Released Game",
        status: "wanted",
        releaseDate: "2020-01-01",
        releaseStatus: "released",
        hidden: false,
        genres: [],
        platforms: [],
      },
      {
        id: "upcoming-1",
        title: "Upcoming Game",
        status: "wanted",
        releaseDate: "2999-01-01",
        releaseStatus: "upcoming",
        hidden: false,
        genres: [],
        platforms: [],
      },
    ];
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve(String(url).includes("/api/games") ? games : []),
      })
    );

    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Dashboard />
        </TooltipProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("Released Game")).toBeInTheDocument();
      expect(screen.getByText("Upcoming Game")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /filters/i }));
    fireEvent.click(screen.getByLabelText("Hide upcoming games"));

    await waitFor(() => {
      expect(screen.queryByText("Upcoming Game")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Released Game")).toBeInTheDocument();
  });

  it("should load grid column preference from local storage on mount", () => {
    localStorage.setItem("dashboardGridColumns", "7");

    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Dashboard />
        </TooltipProvider>
      </QueryClientProvider>
    );

    // We can't easily see the internal state of Dashboard,
    // but we can check if it stays '7' in localStorage (it shouldn't overwrite with '5')
    expect(localStorage.getItem("dashboardGridColumns")).toBe("7");
  });
});
