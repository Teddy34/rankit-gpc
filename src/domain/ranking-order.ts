export type RankedPlayer = { id: number; displayName: string; rating: number; heldSince: number };

/**
 * Ranking order: highest rating first. On equal ratings, whoever reached that rating (or higher)
 * first and has stayed at or above it since ranks higher (`heldSince` from replayRatings). If that
 * is also equal, display name, then id, keeps the order deterministic.
 */
export function compareRankedPlayers(a: RankedPlayer, b: RankedPlayer): number {
  return b.rating - a.rating ||
    a.heldSince - b.heldSince ||
    a.displayName.localeCompare(b.displayName, "en", { sensitivity: "base" }) ||
    a.id - b.id;
}
