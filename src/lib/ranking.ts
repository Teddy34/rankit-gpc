import "server-only";

import { isNull } from "drizzle-orm";
import { db } from "@/db";
import { games, ratingResets, users } from "@/db/schema";
import { replayRatings } from "@/domain/rating-replay";
import { dateInBrussels } from "@/lib/dates";

/**
 * Replays the full active history and returns, per player, the timeline position from which they
 * have held their current rating or higher (see replayRatings). Used as the ranking tie-break.
 */
export async function loadRatingHeldSince(): Promise<Map<number, number>> {
  const allPlayers = await db.select().from(users).all();
  const activeGames = await db.select().from(games).where(isNull(games.deletedAt)).all();
  const activeResets = await db.select().from(ratingResets).where(isNull(ratingResets.deletedAt)).all();
  const names = new Map(allPlayers.map((player) => [player.id, player.displayName]));

  return replayRatings(
    allPlayers.map((player) => ({ id: player.id, initialRating: player.initialRating, registeredOn: dateInBrussels(player.createdAt) })),
    activeGames.map((game) => ({
      id: game.id,
      playerOneId: game.playerOneId,
      playerTwoId: game.playerTwoId,
      result: game.result,
      playedOn: game.playedOn,
      sequence: game.sequence,
      playerOneName: names.get(game.playerOneId) ?? "",
    })),
    activeResets.map((reset) => ({
      id: reset.id,
      userId: reset.userId,
      rating: reset.rating,
      effectiveOn: reset.effectiveOn,
      sequence: reset.sequence,
    })),
  ).heldSince;
}
