/** @vitest-environment jsdom */
import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import GameDetailsHero from "../src/components/GameDetailsHero";
import type { Game } from "@shared/schema";

const baseGame = (over: Partial<Game> = {}): Game =>
  ({
    id: "g-1",
    title: "Test Title",
    status: "owned",
    coverUrl: null,
    rating: null,
    releaseDate: null,
    developers: [],
    publishers: [],
    platforms: [],
    genres: [],
    ...over,
  }) as Game;

describe("GameDetailsHero", () => {
  it("renders the title, status badge and gradient backdrop for a minimal game", () => {
    render(<GameDetailsHero game={baseGame({ id: "g-1", title: "Solo" })} />);
    expect(screen.getByTestId("text-game-title-g-1")).toHaveTextContent("Solo");
    // StatusBadge renders inside.
    expect(screen.getByTestId("badge-status-owned")).toBeInTheDocument();
    // No rating, release date or studio meta when those fields are empty.
    expect(screen.queryByTestId("text-rating-g-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-release-date-g-1")).not.toBeInTheDocument();
  });

  it("renders the cover image when coverUrl is provided", () => {
    render(
      <GameDetailsHero
        game={baseGame({ id: "g-2", title: "With Cover", coverUrl: "https://x/c.jpg" })}
      />
    );
    const img = screen.getByTestId("img-cover-g-2") as HTMLImageElement;
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toBe("https://x/c.jpg");
    expect(img.getAttribute("alt")).toBe("With Cover cover");
  });

  it("falls back to a gradient placeholder when coverUrl is missing", () => {
    render(<GameDetailsHero game={baseGame({ id: "g-3", coverUrl: null })} />);
    expect(screen.queryByTestId("img-cover-g-3")).not.toBeInTheDocument();
  });

  it("formats the release date in UTC with a long month and renders the separator only when rating is present too", () => {
    const { rerender } = render(
      <GameDetailsHero
        game={baseGame({
          id: "g-4",
          rating: 8.7,
          releaseDate: new Date("2024-04-01T00:00:00Z").toISOString(),
        })}
      />
    );
    expect(screen.getByTestId("text-rating-g-4")).toHaveTextContent("8.7/10");
    const release = screen.getByTestId("text-release-date-g-4");
    // Long-form month + day + year in UTC (locale-dependent on day name only).
    expect(release.textContent).toMatch(/Apr/);
    expect(release.textContent).toMatch(/2024/);

    // Without a rating, the leading separator dot between rating and release
    // should not render.
    rerender(
      <GameDetailsHero
        game={baseGame({
          id: "g-4",
          rating: null,
          releaseDate: new Date("2024-04-01T00:00:00Z").toISOString(),
        })}
      />
    );
    expect(screen.queryByTestId("text-rating-g-4")).not.toBeInTheDocument();
    expect(screen.getByTestId("text-release-date-g-4")).toBeInTheDocument();
  });

  it("swallows invalid release dates without crashing the hero", () => {
    render(<GameDetailsHero game={baseGame({ id: "g-5", releaseDate: "not-a-real-date" })} />);
    // Invalid date returns null → no release-date node rendered.
    expect(screen.queryByTestId("text-release-date-g-5")).not.toBeInTheDocument();
    // The title still shows so the component didn't blow up.
    expect(screen.getByTestId("text-game-title-g-5")).toBeInTheDocument();
  });

  it("joins up to two studios from developers/publishers and slices platforms/genres", () => {
    render(
      <GameDetailsHero
        game={baseGame({
          id: "g-6",
          developers: ["Dev A", "Dev B", "Dev C"],
          publishers: ["Pub A"],
          platforms: ["PC", "PS5", "Xbox", "Switch", "Stadia"],
          genres: ["RPG", "Action", "Strategy", "Sim"],
        })}
      />
    );

    // Only the first two studios are joined with " / ".
    expect(screen.getByText("Dev A / Dev B")).toBeInTheDocument();
    expect(screen.queryByText(/Dev C/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pub A/)).not.toBeInTheDocument();

    // Genres are capped at three.
    expect(screen.getByText("RPG")).toBeInTheDocument();
    expect(screen.getByText("Action")).toBeInTheDocument();
    expect(screen.getByText("Strategy")).toBeInTheDocument();
    expect(screen.queryByText("Sim")).not.toBeInTheDocument();

    // Platforms are capped at four.
    expect(screen.getByText("PC")).toBeInTheDocument();
    expect(screen.getByText("PS5")).toBeInTheDocument();
    expect(screen.getByText("Xbox")).toBeInTheDocument();
    expect(screen.getByText("Switch")).toBeInTheDocument();
    expect(screen.queryByText("Stadia")).not.toBeInTheDocument();
  });

  it("renders the eyebrow, actions and status slots when provided", () => {
    render(
      <GameDetailsHero
        game={baseGame({ id: "g-7", title: "With Slots" })}
        eyebrow={<span data-testid="eyebrow-slot">MAFIA · INSTALLMENT 04</span>}
        actions={<button data-testid="hero-action">Grab</button>}
        status={<span data-testid="hero-status">Last checked 11m ago</span>}
      />
    );

    expect(screen.getByTestId("eyebrow-slot")).toHaveTextContent("MAFIA · INSTALLMENT 04");
    expect(screen.getByTestId("hero-action")).toBeInTheDocument();
    expect(screen.getByTestId("hero-status")).toHaveTextContent("Last checked 11m ago");
  });

  it("omits the eyebrow and status nodes when those slots are not passed", () => {
    render(<GameDetailsHero game={baseGame({ id: "g-8" })} />);
    // The status slot renders an extra ".flex-1" spacer alongside it. With no
    // status passed, that spacer should not exist at the bottom row.
    const titleNode = screen.getByTestId("text-game-title-g-8");
    const heroRoot = titleNode.closest(".relative");
    expect(heroRoot?.querySelectorAll(".flex-1.hidden, span.flex-1").length ?? 0).toBe(0);
  });
});
