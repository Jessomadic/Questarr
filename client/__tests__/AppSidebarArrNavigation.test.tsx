/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppSidebar from "../src/components/AppSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DownloadStatus, Game } from "@shared/schema";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    logout: vi.fn(),
    user: { username: "tester" },
  }),
}));

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

const renderSidebar = (activeItem = "/") => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        queryFn: async ({ queryKey }) => {
          if (queryKey[0] === "/api/downloads") return { downloads: [] };
          if (queryKey[0] === "/api/downloaders/storage") return [];
          return [];
        },
        staleTime: Infinity,
      },
    },
  });
  queryClient.setQueryData<Game[]>(
    ["/api/games"],
    [
      { id: "1", title: "Owned", status: "owned" } as Game,
      { id: "2", title: "Wanted", status: "wanted" } as Game,
    ]
  );
  queryClient.setQueryData<{ downloads: DownloadStatus[] }>(["/api/downloads"], {
    downloads: [
      { id: "dl-1", name: "Active", status: "downloading", progress: 50 } as DownloadStatus,
      { id: "dl-2", name: "Failed", status: "error", progress: 0 } as DownloadStatus,
    ],
  });

  const navigate = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppSidebar activeItem={activeItem} onNavigate={navigate} />
      </TooltipProvider>
    </QueryClientProvider>
  );

  return { navigate };
};

describe("AppSidebar hi-fi navigation", () => {
  it("renders the consolidated nav with status badges", () => {
    renderSidebar("/activity/queue");

    expect(screen.getByTestId("nav-dashboard")).toBeInTheDocument();
    expect(screen.getByTestId("nav-library")).toBeInTheDocument();
    expect(screen.getByTestId("nav-queue")).toBeInTheDocument();
    expect(screen.getByTestId("nav-wanted")).toBeInTheDocument();
    expect(screen.getByTestId("nav-settings")).toBeInTheDocument();
    expect(screen.getByTestId("nav-system")).toBeInTheDocument();

    // Library + Wanted counts derived from games
    expect(screen.getByTestId("nav-library")).toHaveTextContent("1");
    expect(screen.getByTestId("nav-wanted")).toHaveTextContent("1");

    // Queue count derives from active downloads
    expect(screen.getByTestId("nav-queue")).toHaveTextContent("1");
  });

  it("navigates to consolidated routes when nav items are clicked", () => {
    const { navigate } = renderSidebar();

    fireEvent.click(screen.getByTestId("nav-settings"));
    expect(navigate).toHaveBeenCalledWith("/settings");

    fireEvent.click(screen.getByTestId("nav-system"));
    expect(navigate).toHaveBeenCalledWith("/system/status");

    fireEvent.click(screen.getByTestId("nav-queue"));
    expect(navigate).toHaveBeenCalledWith("/activity/queue");
  });

  it("treats legacy routes as belonging to their consolidated parent", () => {
    renderSidebar("/settings/indexers");
    expect(screen.getByTestId("nav-settings")).toHaveAttribute("aria-current", "page");
  });
});
