/** @vitest-environment jsdom */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import IndexersPage from "../src/pages/indexers";
import DownloadersPage from "../src/pages/downloaders";

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

// Minimal indexer/downloader fixtures so the dense tables render rows.
const INDEXERS = [
  {
    id: "ix-1",
    name: "Prowlarr",
    url: "https://prowlarr.lan:9696/api/v1",
    apiKey: "secret-key-8b3e",
    protocol: "torznab",
    enabled: true,
    priority: 25,
    categories: ["PC Games"],
    rssEnabled: true,
    autoSearchEnabled: true,
  },
];

const DOWNLOADERS = [
  {
    id: "dl-1",
    name: "qBittorrent",
    type: "qbittorrent",
    url: "http://qbit.lan:8080",
    enabled: true,
    priority: 20,
    category: "games",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn().mockImplementation((url: string) => {
    const u = String(url);
    let body: unknown = [];
    if (u.includes("/api/indexers")) body = INDEXERS;
    else if (u.includes("/api/downloaders")) body = DOWNLOADERS;
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
  });
});

function renderWithProviders(node: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["/api/indexers"], INDEXERS);
  queryClient.setQueryData(["/api/downloaders"], DOWNLOADERS);
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>{node}</TooltipProvider>
    </QueryClientProvider>
  );
}

describe("Settings sub-pages render", () => {
  it("renders the Indexers page with the settings sub-nav and its table", async () => {
    renderWithProviders(<IndexersPage />);
    // Settings sub-nav (so the page is reachable from Settings)
    expect(screen.getByTestId("settings-tab-indexers")).toBeInTheDocument();
    expect(screen.getByTestId("settings-tab-downloaders")).toBeInTheDocument();
    // Page heading + the dense table with the seeded indexer
    expect(screen.getByRole("heading", { name: "Indexers" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("table-indexers")).toBeInTheDocument();
      expect(screen.getByText("Prowlarr")).toBeInTheDocument();
    });
  });

  it("renders the Downloaders page with the settings sub-nav and its table", async () => {
    renderWithProviders(<DownloadersPage />);
    expect(screen.getByTestId("settings-tab-downloaders")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Downloaders" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("table-downloaders")).toBeInTheDocument();
      // "qBittorrent" appears as both the name and the type label, so assert ≥1.
      expect(screen.getAllByText("qBittorrent").length).toBeGreaterThan(0);
    });
  });
});
