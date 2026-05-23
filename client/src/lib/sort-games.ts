import { type Game } from "@shared/schema";

export type SortOption = "release-asc" | "release-desc" | "added-desc" | "title-asc";

/** Sort a list of games by release date, added date, or title. */
export const sortGames = (gameList: Game[], currentSortBy: SortOption): Game[] => {
  const sorted = [...gameList];

  return sorted.sort((a, b) => {
    switch (currentSortBy) {
      case "release-asc": {
        if (!a.releaseDate && !b.releaseDate) return 0;
        if (!a.releaseDate) return 1;
        if (!b.releaseDate) return -1;
        return new Date(a.releaseDate).getTime() - new Date(b.releaseDate).getTime();
      }
      case "release-desc": {
        if (!a.releaseDate && !b.releaseDate) return 0;
        if (!a.releaseDate) return 1;
        if (!b.releaseDate) return -1;
        return new Date(b.releaseDate).getTime() - new Date(a.releaseDate).getTime();
      }
      case "added-desc": {
        if (!a.addedAt && !b.addedAt) return 0;
        if (!a.addedAt) return 1;
        if (!b.addedAt) return -1;
        return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
      }
      case "title-asc":
        return a.title.localeCompare(b.title);
      default:
        return 0;
    }
  });
};
