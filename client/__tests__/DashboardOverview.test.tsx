/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import DashboardOverview from "../src/components/DashboardOverview";
import type { DownloadStatus, Game } from "@shared/schema";

const navigateSpy = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/", navigateSpy],
}));

interface StorageInfo {
  downloaderId: string;
  downloaderName: string;
  freeSpace: number;
  totalSpace?: number;
}

interface RenderOpts {
  games: Game[];
  downloads?: DownloadStatus[];
  storage?: StorageInfo[];
}

const renderDashboard = ({ games, downloads = [], storage = [] }: RenderOpts) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        // Default queryFn returns nothing so unmocked keys don't crash.
        queryFn: async () => undefined,
      },
    },
  });
  client.setQueryData<{ downloads: DownloadStatus[] }>(["/api/downloads"], { downloads });
  client.setQueryData<StorageInfo[]>(["/api/downloaders/storage"], storage);

  return render(
    <QueryClientProvider client={client}>
      <DashboardOverview games={games} />
    </QueryClientProvider>
  );
};

const baseGame = (over: Partial<Game> = {}): Game =>
  ({
    id: over.id ?? "g",
    title: over.title ?? "Game",
    status: over.status ?? "owned",
    coverUrl: over.coverUrl ?? null,
    hidden: over.hidden ?? false,
    addedAt: over.addedAt ?? new Date("2026-01-01").toISOString(),
    ...over,
  }) as Game;

describe("DashboardOverview KPIs", () => {
  it("counts library, wanted, owned, completed and downloading from games", () => {
    renderDashboard({
      games: [
        baseGame({ id: "1", title: "A", status: "owned" }),
        baseGame({ id: "2", title: "B", status: "owned" }),
        baseGame({ id: "3", title: "C", status: "completed" }),
        baseGame({ id: "4", title: "D", status: "downloading" }),
        baseGame({ id: "5", title: "E", status: "wanted" }),
        baseGame({ id: "6", title: "F", status: "wanted" }),
      ],
    });

    // The KPI label cell uses class "k"; scope lookups to that to avoid colliding
    // with the "Library" button rendered in the recently-added card.
    const kpiByLabel = (label: string) => {
      const labels = Array.from(document.querySelectorAll(".hf-kpi .k")) as HTMLElement[];
      const node = labels.find((el) => el.textContent === label);
      if (!node) throw new Error(`No KPI labelled ${label}`);
      return node.closest(".hf-kpi") as HTMLElement;
    };

    // Library KPI counts every non-hidden game (full catalog) = 6
    expect(kpiByLabel("Library")).toHaveTextContent("6");
    expect(kpiByLabel("Wanted")).toHaveTextContent("2");
    expect(kpiByLabel("Owned")).toHaveTextContent("2");
    // Owned card secondary line shows completed count.
    expect(kpiByLabel("Owned")).toHaveTextContent("1 completed");
  });

  it("shows idle text and dash when there are no active downloads or storage info", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "A", status: "owned" })],
    });

    const downloading = (Array.from(document.querySelectorAll(".hf-kpi .k")) as HTMLElement[])
      .find((el) => el.textContent === "Downloading")!
      .closest(".hf-kpi");
    expect(downloading).toHaveTextContent("idle");

    const diskFree = screen.getByText("Disk free").closest(".hf-kpi");
    expect(diskFree).toHaveTextContent("—");
    expect(diskFree).toHaveTextContent("no downloaders");
  });

  it("aggregates free/total disk across downloaders and surfaces percentage used", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "A", status: "owned" })],
      storage: [
        {
          downloaderId: "d1",
          downloaderName: "qb",
          freeSpace: 100 * 1024 ** 3,
          totalSpace: 500 * 1024 ** 3,
        },
        {
          downloaderId: "d2",
          downloaderName: "tr",
          freeSpace: 100 * 1024 ** 3,
          totalSpace: 500 * 1024 ** 3,
        },
      ],
    });

    const diskFree = screen.getByText("Disk free").closest(".hf-kpi");
    // 200 GB free total. Format trims to GB without a leading 0.x.
    expect(diskFree?.textContent).toMatch(/200/);
    // 800GB used of 1000GB = 80%
    expect(diskFree?.textContent).toMatch(/80%/);
    expect(diskFree?.textContent).toMatch(/used/);
  });

  it("treats a free-without-total disk report as zero percent used", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "A", status: "owned" })],
      storage: [{ downloaderId: "d1", downloaderName: "qb", freeSpace: 42 * 1024 ** 3 }],
    });

    const diskFree = screen.getByText("Disk free").closest(".hf-kpi");
    // Without totalSpace, the secondary line shows the "no downloaders" copy
    // (disk.total === 0 so the percent branch is skipped).
    expect(diskFree).toHaveTextContent("no downloaders");
  });
});

describe("DashboardOverview hero", () => {
  it("renders the Now downloading hero when there is an active download and matches it to a game", () => {
    const games = [
      baseGame({
        id: "1",
        title: "Cyber Quest",
        status: "downloading",
        developers: ["Studio A", "Studio B", "Studio C"],
        releaseDate: new Date("2024-04-01").toISOString(),
        rating: 90,
        genres: ["RPG", "Action"],
      }),
    ];
    renderDashboard({
      games,
      downloads: [
        {
          // The matcher uses a case-insensitive `name.includes(title)`, so the
          // release name has to contain the game title verbatim (spaces intact).
          id: "dl-1",
          name: "Cyber Quest GOTY-GROUP",
          status: "downloading",
          progress: 42,
          downloadSpeed: 5 * 1024 * 1024,
          eta: 90,
          size: 10 * 1024 ** 3,
          downloaded: 4 * 1024 ** 3,
          ratio: 1.23,
        },
      ],
    });

    expect(screen.getByText("Now downloading")).toBeInTheDocument();
    // Hero shows resolved game title (not the release file name).
    expect(screen.getAllByText("Cyber Quest").length).toBeGreaterThan(0);
    // Developers are sliced to two and joined with separator.
    expect(screen.getByText(/Studio A · Studio B/)).toBeInTheDocument();
    expect(screen.queryByText(/Studio C/)).not.toBeInTheDocument();
    // Release year and first genre.
    expect(screen.getByText("2024")).toBeInTheDocument();
    expect(screen.getByText("RPG")).toBeInTheDocument();
    // Star rating renders as / 10 → 9.0
    expect(screen.getByText(/★\s*9\.0/)).toBeInTheDocument();
    // Progress reading uses a rounded integer.
    expect(screen.getByText("42")).toBeInTheDocument();
    // ETA renders in minutes when seconds < 3600.
    expect(screen.getByText(/ETA 1m/)).toBeInTheDocument();
    // Ratio is shown to two decimals.
    expect(screen.getByText(/ratio 1\.23/)).toBeInTheDocument();
  });

  it("falls back to the download name when no game matches, and shows speed only when size is unknown", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "Other Game", status: "owned" })],
      downloads: [
        {
          id: "dl-1",
          name: "Untracked.Release",
          status: "downloading",
          progress: 12,
          downloadSpeed: 2 * 1024 * 1024,
        },
      ],
    });

    // Hero title is the raw download name, twice (placeholder label + heading).
    expect(screen.getAllByText("Untracked.Release").length).toBeGreaterThan(0);
    // No 'developers · year' meta row when game is null — but we still show progress.
    expect(screen.getByText("12")).toBeInTheDocument();
    // Speed appears in the queue and (when size=0) the hero meta.
    expect(screen.getAllByText(/MB\/s/).length).toBeGreaterThan(0);
  });

  it("does not render the hero when there is nothing actively downloading", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "A", status: "owned" })],
      downloads: [{ id: "dl-1", name: "Paused", status: "paused", progress: 0 }],
    });

    expect(screen.queryByText("Now downloading")).not.toBeInTheDocument();
  });

  it("formats hours-long ETAs as 'Xh Ym' in the hero meta line", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "Long Game", status: "downloading" })],
      downloads: [
        {
          id: "dl-1",
          name: "Long Game release",
          status: "downloading",
          progress: 5,
          size: 100 * 1024 ** 3,
          downloaded: 5 * 1024 ** 3,
          // 2h 30m worth of seconds.
          eta: 2 * 3600 + 30 * 60,
        },
      ],
    });

    expect(screen.getByText(/ETA 2h 30m/)).toBeInTheDocument();
  });
});

describe("DashboardOverview queue table", () => {
  it("renders queue rows with formatted size, progress, eta and the right status pill per status", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "MyGame", status: "downloading" })],
      downloads: [
        {
          id: "row-1",
          name: "mygame.iso",
          status: "downloading",
          progress: 30,
          size: 2 * 1024 ** 3,
          downloaded: 600 * 1024 ** 2,
          downloadSpeed: 1024 * 1024,
          eta: 120,
        },
        { id: "row-2", name: "done.iso", status: "completed", progress: 100, size: 1024 ** 3 },
        { id: "row-3", name: "seed.iso", status: "seeding", progress: 100, size: 1024 ** 3 },
        { id: "row-4", name: "broken.iso", status: "error", progress: 10, size: 1024 ** 3 },
        { id: "row-5", name: "stopped.iso", status: "paused", progress: 50, size: 1024 ** 3 },
      ],
    });

    const table = screen.getByRole("table");
    // 5 rows + header.
    expect(within(table).getAllByRole("row").length).toBe(6);
    // Status labels per row.
    expect(within(table).getByText("active")).toBeInTheDocument();
    expect(within(table).getByText("complete")).toBeInTheDocument();
    expect(within(table).getByText("seeding")).toBeInTheDocument();
    expect(within(table).getByText("error")).toBeInTheDocument();
    expect(within(table).getByText("paused")).toBeInTheDocument();
    // Active count badge in the queue header.
    expect(screen.getByText(/1 active/)).toBeInTheDocument();
    // ETA 120s renders as 2m.
    expect(within(table).getByText("2m")).toBeInTheDocument();
    // 30% progress label.
    expect(within(table).getByText("30%")).toBeInTheDocument();
  });

  it("renders the empty state when there are no downloads", () => {
    renderDashboard({ games: [baseGame({ id: "1", title: "A", status: "owned" })] });
    expect(screen.getByText("No active downloads.")).toBeInTheDocument();
    expect(screen.getByText(/Grab a release/)).toBeInTheDocument();
  });

  it("renders the queue header refresh button and per-row action buttons as enabled", () => {
    renderDashboard({
      games: [baseGame({ id: "1", title: "MyGame", status: "downloading" })],
      downloads: [
        { id: "row-1", name: "mygame.iso", status: "downloading", progress: 30, size: 1024 ** 3 },
        { id: "row-2", name: "done.iso", status: "completed", progress: 100, size: 1024 ** 3 },
      ],
    });

    const refresh = screen.getByRole("button", { name: "Refresh queue" });
    expect(refresh).toBeEnabled();
    expect(refresh).toHaveAttribute("type", "button");
    // The button doesn't navigate — it should at least be safely clickable
    // without throwing.
    fireEvent.click(refresh);

    const more = screen.getAllByRole("button", { name: "More actions" });
    // One per queue row.
    expect(more).toHaveLength(2);
    more.forEach((btn) => {
      expect(btn).toBeEnabled();
      expect(btn).toHaveAttribute("type", "button");
      fireEvent.click(btn);
    });
  });

  it("does not render the queue refresh button when there are no queue rows", () => {
    renderDashboard({ games: [baseGame({ id: "1", title: "A", status: "owned" })] });
    expect(screen.queryByRole("button", { name: "Refresh queue" })).not.toBeInTheDocument();
  });
});

describe("DashboardOverview recently added", () => {
  it("orders by addedAt descending, hides hidden games, and caps at six titles", () => {
    const games: Game[] = [];
    for (let i = 0; i < 8; i++) {
      games.push(
        baseGame({
          id: String(i),
          title: `Title ${i}`,
          status: "owned",
          // Older indices have older addedAt; index 7 is newest.
          addedAt: new Date(2026, 0, i + 1).toISOString(),
        })
      );
    }
    // Hidden games should not show up at all.
    games.push(
      baseGame({
        id: "hidden",
        title: "Hidden Title",
        status: "owned",
        hidden: true,
        addedAt: new Date(2026, 5, 1).toISOString(),
      })
    );

    renderDashboard({ games });

    // Six titles surfaced.
    expect(screen.getByText(/· 6 titles/)).toBeInTheDocument();
    // Hidden game stays hidden — no DOM node uses its title as a label/title attr.
    expect(document.querySelector('[title="Hidden Title"]')).toBeNull();
    // Most recent non-hidden (index 7) is present.
    expect(document.querySelector('[title="Title 7"]')).not.toBeNull();
    // Oldest two should be sliced off — indexes 0 and 1.
    expect(document.querySelector('[title="Title 0"]')).toBeNull();
    expect(document.querySelector('[title="Title 1"]')).toBeNull();
  });

  it("shows the recently-added empty state when no games are present", () => {
    renderDashboard({ games: [] });
    expect(screen.getByText("Nothing added yet.")).toBeInTheDocument();
    expect(screen.getByText(/· 0 titles/)).toBeInTheDocument();
  });

  it("uses the singular noun when exactly one title is recent", () => {
    renderDashboard({ games: [baseGame({ id: "1", title: "Solo", status: "owned" })] });
    expect(screen.getByText(/· 1 title$/)).toBeInTheDocument();
  });

  it("renders an enabled Library jump button on the recently-added card", () => {
    renderDashboard({ games: [baseGame({ id: "1", title: "A", status: "owned" })] });
    const libraryBtn = screen.getByRole("button", { name: "Open library" });
    expect(libraryBtn).toBeEnabled();
    expect(libraryBtn).toHaveAttribute("type", "button");
    expect(libraryBtn).toHaveTextContent("Library");
    fireEvent.click(libraryBtn);
  });
});

describe("DashboardOverview hero buttons", () => {
  const renderWithActiveDownload = () =>
    renderDashboard({
      games: [baseGame({ id: "1", title: "Hero", status: "downloading" })],
      downloads: [
        {
          id: "dl-1",
          name: "Hero release",
          status: "downloading",
          progress: 50,
          size: 1024 ** 3,
          downloaded: 512 * 1024 ** 2,
        },
      ],
    });

  it("renders an enabled Pause control in the hero", () => {
    renderWithActiveDownload();
    const pause = screen.getByRole("button", { name: /Pause/ });
    expect(pause).toBeEnabled();
    expect(pause).toHaveAttribute("type", "button");
    fireEvent.click(pause);
  });

  it("renders an enabled Open-in-client control in the hero", () => {
    renderWithActiveDownload();
    const openInClient = screen.getByRole("button", { name: /Open in client/ });
    expect(openInClient).toBeEnabled();
    expect(openInClient).toHaveAttribute("type", "button");
    fireEvent.click(openInClient);
  });
});

describe("DashboardOverview cover art", () => {
  it("renders the cover image when a coverUrl is provided", () => {
    renderDashboard({
      games: [
        baseGame({
          id: "1",
          title: "Hero Cover",
          status: "downloading",
          coverUrl: "https://example.com/cover.jpg",
        }),
      ],
      downloads: [
        {
          id: "dl-1",
          name: "Hero Cover release",
          status: "downloading",
          progress: 10,
          size: 1024 ** 3,
        },
      ],
    });

    const images = document.querySelectorAll('img[src="https://example.com/cover.jpg"]');
    // Image appears in the hero and the queue row.
    expect(images.length).toBeGreaterThan(0);
  });
});

describe("DashboardOverview navigation", () => {
  beforeEach(() => navigateSpy.mockClear());

  it("navigates to the library when the Library button is clicked", () => {
    renderDashboard({ games: [baseGame({ id: "1", title: "A", status: "owned" })] });
    fireEvent.click(screen.getByRole("button", { name: "Open library" }));
    expect(navigateSpy).toHaveBeenCalledWith("/library");
  });

  it("navigates to a game's details page when its recently-added cover is clicked", () => {
    renderDashboard({
      games: [baseGame({ id: "recent-1", title: "Recent Game", status: "owned" })],
    });
    fireEvent.click(screen.getByRole("button", { name: "Open Recent Game" }));
    expect(navigateSpy).toHaveBeenCalledWith("/game/recent-1");
  });

  it("navigates to the calendar from the Coming soon section", () => {
    renderDashboard({
      games: [
        baseGame({
          id: "soon-1",
          title: "Soon Game",
          status: "wanted",
          releaseDate: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        }),
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
    expect(navigateSpy).toHaveBeenCalledWith("/calendar");
  });
});
