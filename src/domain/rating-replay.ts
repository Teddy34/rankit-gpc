import { calculateRatingChange, type GameScore } from "./elo";

/**
 * `registeredOn` (YYYY-MM-DD, Europe/Brussels) places the player's starting rating on the timeline so
 * ranking tie-breaks can tell how long they have held it. Without it, the starting rating counts as
 * held from before the first event.
 */
export type ReplayPlayer = { id: number; initialRating: number; registeredOn?: string };

export type ReplayGame = {
  id: number;
  playerOneId: number;
  playerTwoId: number;
  result: "player_one" | "player_two" | "draw";
  playedOn: string;
  playerOneName: string;
  sequence: number;
};

export type ReplayReset = {
  id: number;
  userId: number;
  rating: number;
  effectiveOn: string;
  sequence: number;
};

export type ReplayedGame = ReplayGame & { playerOneDelta: number; playerTwoDelta: number };
export type ReplayedReset = ReplayReset & { previousRating: number };

export type ReplayEvent =
  | { kind: "game"; date: string; sequence: number; game: ReplayedGame }
  | { kind: "reset"; date: string; sequence: number; reset: ReplayedReset };

function scoreFor(result: ReplayGame["result"]): GameScore {
  if (result === "player_one") return 1;
  if (result === "player_two") return 0;
  return 0.5;
}

/**
 * Replays games and rating resets in chronological order to derive every player's current rating.
 *
 * A game's delta is always computed from the ratings in effect at that point in the timeline, so
 * inserting or editing a past game still recalculates everything after it, as before. A reset event
 * is different: it sets its player's rating directly, without going through the Elo formula. That
 * means a reset never needs to be "solved for" to hit a target value, and — because it only ever
 * touches its own player's slot in the ratings map — it never rewrites the deltas of games that
 * happened before it, and never affects any other player except through games *they* play against
 * this player *after* the reset.
 */
export function replayRatings(players: ReplayPlayer[], games: ReplayGame[], resets: ReplayReset[] = []) {
  const ratings = new Map(players.map((player) => [player.id, player.initialRating]));

  const events: (
    | { kind: "game"; date: string; sequence: number; game: ReplayGame }
    | { kind: "reset"; date: string; sequence: number; reset: ReplayReset }
  )[] = [
    ...games.map((game) => ({ kind: "game" as const, date: game.playedOn, sequence: game.sequence, game })),
    ...resets.map((reset) => ({ kind: "reset" as const, date: reset.effectiveOn, sequence: reset.sequence, reset })),
  ];

  events.sort((a, b) =>
    a.date.localeCompare(b.date) ||
    (a.kind === "game" && b.kind === "game"
      ? a.game.playerOneName.localeCompare(b.game.playerOneName, "en", { sensitivity: "base" })
      : 0) ||
    a.sequence - b.sequence,
  );

  // Rating history per player as (position, rating) pairs, used to derive `heldSince`. Event i
  // (1-based) sits at position 2i; a starting rating sits at an odd position between events, just
  // before the first event dated on or after registration (and never after the player's own first
  // event), so it never coincides with an event.
  const history = new Map(players.map((player) => {
    let eventsBefore = player.registeredOn === undefined
      ? 0
      : events.filter((event) => event.date < (player.registeredOn as string)).length;
    const firstOwnEvent = events.findIndex((event) => event.kind === "game"
      ? event.game.playerOneId === player.id || event.game.playerTwoId === player.id
      : event.reset.userId === player.id);
    if (firstOwnEvent !== -1) eventsBefore = Math.min(eventsBefore, firstOwnEvent);
    return [player.id, [{ position: 2 * eventsBefore + 1, rating: player.initialRating }]];
  }));
  function record(playerId: number, eventIndex: number, rating: number) {
    history.get(playerId)?.push({ position: 2 * (eventIndex + 1), rating });
  }

  const replayedGames: ReplayedGame[] = [];
  const replayedResets: ReplayedReset[] = [];
  const timeline: ReplayEvent[] = [];

  for (const [eventIndex, event] of events.entries()) {
    if (event.kind === "game") {
      const { game } = event;
      const playerOneRating = ratings.get(game.playerOneId);
      const playerTwoRating = ratings.get(game.playerTwoId);
      if (playerOneRating === undefined || playerTwoRating === undefined) throw new Error("Game references an unknown player");
      const change = calculateRatingChange(playerOneRating, playerTwoRating, scoreFor(game.result));
      ratings.set(game.playerOneId, change.playerOneRating);
      ratings.set(game.playerTwoId, change.playerTwoRating);
      record(game.playerOneId, eventIndex, change.playerOneRating);
      record(game.playerTwoId, eventIndex, change.playerTwoRating);
      const replayed = { ...game, playerOneDelta: change.playerOneDelta, playerTwoDelta: change.playerTwoDelta };
      replayedGames.push(replayed);
      timeline.push({ kind: "game", date: event.date, sequence: event.sequence, game: replayed });
    } else {
      const { reset } = event;
      const previousRating = ratings.get(reset.userId);
      if (previousRating === undefined) throw new Error("Reset references an unknown player");
      ratings.set(reset.userId, reset.rating);
      record(reset.userId, eventIndex, reset.rating);
      const replayed = { ...reset, previousRating };
      replayedResets.push(replayed);
      timeline.push({ kind: "reset", date: event.date, sequence: event.sequence, reset: replayed });
    }
  }

  // heldSince: timeline position from which the player has been continuously at or above their
  // current rating. Lower means they got there first. Used as the ranking tie-break.
  const heldSince = new Map<number, number>();
  for (const [playerId, entries] of history) {
    const current = ratings.get(playerId) as number;
    let since = entries[entries.length - 1].position;
    for (let index = entries.length - 1; index >= 0 && entries[index].rating >= current; index--) {
      since = entries[index].position;
    }
    heldSince.set(playerId, since);
  }

  return { ratings, heldSince, games: replayedGames, resets: replayedResets, timeline };
}
