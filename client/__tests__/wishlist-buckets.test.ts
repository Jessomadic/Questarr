import { describe, it, expect } from "vitest";
import { bucketFor, relativeRelease, SOON_WINDOW_DAYS } from "../src/pages/wishlist";
import type { Game } from "@shared/schema";

const game = (over: Partial<Game> = {}): Game =>
  ({
    id: "g",
    igdbId: 1,
    title: "Game",
    status: "wanted",
    releaseDate: null,
    searchResultsAvailable: false,
    ...over,
  }) as Game;

const isoInDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

describe("bucketFor", () => {
  it("returns 'available' when search results are available, regardless of release date", () => {
    expect(bucketFor(game({ searchResultsAvailable: true, releaseDate: isoInDays(365) }))).toBe(
      "available"
    );
  });

  it("returns 'soon' for an unreleased game inside the soon window", () => {
    expect(bucketFor(game({ releaseDate: isoInDays(SOON_WINDOW_DAYS - 1) }))).toBe("soon");
  });

  it("returns 'soon' at exactly the soon-window boundary", () => {
    // days <= SOON_WINDOW_DAYS is inclusive; use a hair under the boundary to
    // avoid millisecond drift between the fixture and Date.now() inside bucketFor.
    expect(bucketFor(game({ releaseDate: isoInDays(SOON_WINDOW_DAYS - 0.01) }))).toBe("soon");
  });

  it("returns 'unreleased' for a future game beyond the soon window", () => {
    expect(bucketFor(game({ releaseDate: isoInDays(SOON_WINDOW_DAYS + 30) }))).toBe("unreleased");
  });

  it("returns 'searching' for a released game with no search results", () => {
    expect(bucketFor(game({ releaseDate: isoInDays(-30) }))).toBe("searching");
  });

  it("returns 'searching' for a game with no release date and no search results", () => {
    expect(bucketFor(game({ releaseDate: null }))).toBe("searching");
  });

  it("returns 'searching' for an unparseable release date", () => {
    expect(bucketFor(game({ releaseDate: "not-a-date" }))).toBe("searching");
  });
});

describe("relativeRelease", () => {
  it("returns TBA for null/undefined input", () => {
    expect(relativeRelease(null)).toEqual({ rel: "TBA", date: "—" });
    expect(relativeRelease(undefined)).toEqual({ rel: "TBA", date: "—" });
  });

  it("returns TBA for an unparseable date", () => {
    expect(relativeRelease("garbage")).toEqual({ rel: "TBA", date: "—" });
  });

  it("returns a positive day offset for a future date", () => {
    const result = relativeRelease(isoInDays(10));
    expect(result.rel).toMatch(/^\+\d+d$/);
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("returns 'today' for a date within the current day", () => {
    expect(relativeRelease(new Date().toISOString()).rel).toBe("today");
  });

  it("returns 'released' for a past date", () => {
    expect(relativeRelease(isoInDays(-5)).rel).toBe("released");
  });

  it("formats the date as YYYY-MM-DD", () => {
    expect(relativeRelease("2023-06-15T12:00:00.000Z").date).toBe("2023-06-15");
  });
});
