/** @vitest-environment jsdom */
import { render, screen, waitFor } from "@testing-library/react";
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

// The Dashboard is now an overview-only surface (hero + KPI strip + queue +
// system activity + recently-added + coming-soon). The library grid moved to
// the Library page, so these tests just assert the overview renders.

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

function renderDashboard(games: unknown[] = []) {
  global.fetch = vi.fn().mockImplementation((url: string) =>
    Promise.resolve({
      ok: true,
      json: () => Promise.resolve(String(url).includes("/api/games") ? games : []),
    })
  );

  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Dashboard />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

describe("Dashboard overview", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("renders the overview shell", () => {
    renderDashboard();
    expect(screen.getByTestId("layout-dashboard")).toBeInTheDocument();
  });

  it("renders the overview section headers", async () => {
    renderDashboard([
      {
        id: "g1",
        title: "Owned Game",
        status: "owned",
        hidden: false,
        genres: [],
        platforms: [],
      },
      {
        id: "g2",
        title: "Wanted Game",
        status: "wanted",
        hidden: false,
        genres: [],
        platforms: [],
      },
    ]);

    await waitFor(() => {
      // Library appears in both the KPI strip and the recently-added "Library"
      // link, so assert the unique section headers instead.
      expect(screen.getByText("Download queue")).toBeInTheDocument();
      expect(screen.getByText("System activity")).toBeInTheDocument();
      expect(screen.getByText("Recently added")).toBeInTheDocument();
      expect(screen.getByText("Coming soon")).toBeInTheDocument();
    });
  });

  it("does not render the library cover grid on the dashboard", () => {
    renderDashboard([
      {
        id: "g1",
        title: "Some Owned Game",
        status: "owned",
        hidden: false,
        genres: [],
        platforms: [],
      },
    ]);

    // The "My library" section heading lived on the old combined dashboard and
    // must not appear now that the dashboard is overview-only.
    expect(screen.queryByText("My library")).not.toBeInTheDocument();
  });
});
