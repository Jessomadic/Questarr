/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppSidebar from "../src/components/AppSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DownloadStatus, Game } from "@shared/schema";

const logoutMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    logout: logoutMock,
    user: { username: "tester" },
  }),
}));

beforeEach(() => {
  logoutMock.mockReset();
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

interface RenderSidebarOpts {
  storage?: Array<{
    downloaderId: string;
    downloaderName: string;
    freeSpace: number;
    totalSpace?: number;
  }>;
}

const renderSidebar = (activeItem = "/", opts: RenderSidebarOpts = {}) => {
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
  if (opts.storage) {
    queryClient.setQueryData(["/api/downloaders/storage"], opts.storage);
  }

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
    expect(screen.getByTestId("nav-downloads")).toBeInTheDocument();
    expect(screen.getByTestId("nav-wishlist")).toBeInTheDocument();
    expect(screen.getByTestId("nav-settings")).toBeInTheDocument();
    expect(screen.getByTestId("nav-system")).toBeInTheDocument();

    // Library + Wanted counts derived from games
    expect(screen.getByTestId("nav-library")).toHaveTextContent("1");
    expect(screen.getByTestId("nav-wishlist")).toHaveTextContent("1");

    // Queue count derives from active downloads
    expect(screen.getByTestId("nav-downloads")).toHaveTextContent("1");
  });

  it("navigates to consolidated routes when nav items are clicked", () => {
    const { navigate } = renderSidebar();

    fireEvent.click(screen.getByTestId("nav-settings"));
    expect(navigate).toHaveBeenCalledWith("/settings");

    fireEvent.click(screen.getByTestId("nav-system"));
    expect(navigate).toHaveBeenCalledWith("/system/status");

    fireEvent.click(screen.getByTestId("nav-downloads"));
    expect(navigate).toHaveBeenCalledWith("/activity/queue");
  });

  it("wires every primary nav button to the right route", () => {
    const { navigate } = renderSidebar();

    const expected: Array<[string, string]> = [
      ["nav-dashboard", "/"],
      ["nav-discover", "/discover"],
      ["nav-library", "/library"],
      ["nav-downloads", "/activity/queue"],
      ["nav-calendar", "/calendar"],
      ["nav-wishlist", "/wanted"],
      ["nav-xrel-to", "/xrel"],
      ["nav-rss-feeds", "/rss"],
      ["nav-stats", "/stats"],
      ["nav-settings", "/settings"],
      ["nav-system", "/system/status"],
    ];

    for (const [testId, url] of expected) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeEnabled();
      expect(btn).toHaveAttribute("type", "button");
      fireEvent.click(btn);
      expect(navigate).toHaveBeenLastCalledWith(url);
    }

    expect(navigate).toHaveBeenCalledTimes(expected.length);
  });

  it.each([
    ["/downloads", "nav-downloads"],
    ["/activity", "nav-downloads"],
    ["/activity/history", "nav-downloads"],
    ["/activity/blocklist", "nav-downloads"],
    ["/wishlist", "nav-wishlist"],
    ["/indexers", "nav-settings"],
    ["/downloaders", "nav-settings"],
    ["/settings/download-clients", "nav-settings"],
    ["/system/tasks", "nav-system"],
    ["/system/logs", "nav-system"],
  ])("marks %s as active under %s", (legacyUrl, activeTestId) => {
    renderSidebar(legacyUrl);
    expect(screen.getByTestId(activeTestId)).toHaveAttribute("aria-current", "page");
  });

  it("treats legacy routes as belonging to their consolidated parent", () => {
    renderSidebar("/settings/indexers");
    expect(screen.getByTestId("nav-settings")).toHaveAttribute("aria-current", "page");
  });

  it("marks deeper nested routes active via depth-based prefix matching", () => {
    // The System nav item points at `/system/status` (depth 2). The depth>1
    // prefix rule should make any `/system/status/...` child active.
    renderSidebar("/system/status/details");
    expect(screen.getByTestId("nav-system")).toHaveAttribute("aria-current", "page");
  });
});

describe("AppSidebar disk indicator", () => {
  it("hides the disk readout when no downloaders report storage", () => {
    renderSidebar("/");
    expect(screen.queryByLabelText("Disk usage")).not.toBeInTheDocument();
  });

  it("hides the disk readout when downloaders report only free space (no total)", () => {
    renderSidebar("/", {
      storage: [{ downloaderId: "d1", downloaderName: "qb", freeSpace: 100 * 1024 ** 3 }],
    });
    expect(screen.queryByLabelText("Disk usage")).not.toBeInTheDocument();
  });

  it("renders the disk readout in GB when totals stay under 1 TB", () => {
    renderSidebar("/", {
      storage: [
        {
          downloaderId: "d1",
          downloaderName: "qb",
          freeSpace: 100 * 1024 ** 3,
          totalSpace: 500 * 1024 ** 3,
        },
      ],
    });

    const disk = screen.getByLabelText("Disk usage");
    expect(disk).toBeInTheDocument();
    expect(disk).toHaveTextContent("GB");
    // Used = 400 GB, Total = 500 GB.
    expect(disk).toHaveTextContent("400");
    expect(disk).toHaveTextContent("500");
  });

  it("renders the disk readout in TB once aggregate total crosses one terabyte", () => {
    renderSidebar("/", {
      storage: [
        {
          downloaderId: "d1",
          downloaderName: "qb",
          freeSpace: 1 * 1024 ** 4,
          totalSpace: 2 * 1024 ** 4,
        },
      ],
    });

    const disk = screen.getByLabelText("Disk usage");
    expect(disk).toHaveTextContent("TB");
    // Used = 1.00 TB, Total = 2.00 TB.
    expect(disk).toHaveTextContent("1.00");
    expect(disk).toHaveTextContent("2.00");
  });
});

describe("AppSidebar user footer", () => {
  it("logs the user out when the user menu button is clicked", () => {
    renderSidebar("/");
    fireEvent.click(screen.getByTestId("button-user-menu"));
    expect(logoutMock).toHaveBeenCalledTimes(1);
  });
});
