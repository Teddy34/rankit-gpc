import { describe, expect, it } from "vitest";
import { compareRankedPlayers } from "./ranking-order";
import { replayRatings, type ReplayGame, type ReplayReset } from "./rating-replay";

function game(id: number, playerOneId: number, playerTwoId: number, playedOn: string, result: ReplayGame["result"] = "player_one"): ReplayGame {
  return { id, playerOneId, playerTwoId, playerOneName: "", playedOn, result, sequence: id };
}

function reset(sequence: number, userId: number, rating: number, effectiveOn: string): ReplayReset {
  return { id: sequence, userId, rating, effectiveOn, sequence };
}

describe("rating tenure (heldSince)", () => {
  const players = [1, 2, 3, 4].map((id) => ({ id, initialRating: 1500 }));

  it("keeps the player who reached a tied rating first on top", () => {
    // 1 beats 3 first, then 2 beats 4: both end on 1518, but 1 got there first.
    const replay = replayRatings(players, [game(1, 1, 3, "2026-07-01"), game(2, 2, 4, "2026-07-02")]);
    expect(replay.ratings.get(1)).toBe(1518);
    expect(replay.ratings.get(2)).toBe(1518);
    expect(replay.heldSince.get(1)).toBe(2);
    expect(replay.heldSince.get(2)).toBe(4);
  });

  it("does not let a player pass by dropping onto a rating someone else reached later", () => {
    const replay = replayRatings(players, [], [
      reset(1, 1, 1600, "2026-07-01"), // 1 reaches 1600
      reset(2, 1, 1700, "2026-07-02"), // climbs higher
      reset(3, 2, 1600, "2026-07-03"), // 2 reaches 1600
      reset(4, 1, 1600, "2026-07-04"), // 1 falls back onto 1600
    ]);
    expect(replay.heldSince.get(1)).toBe(2); // at or above 1600 since the first reset
    expect(replay.heldSince.get(2)).toBe(6);
  });

  it("restarts tenure once a player has been below the rating", () => {
    const replay = replayRatings(players, [], [
      reset(1, 1, 1600, "2026-07-01"), // 1 reaches 1600
      reset(2, 2, 1600, "2026-07-02"), // 2 reaches 1600
      reset(3, 1, 1550, "2026-07-03"), // 1 drops below
      reset(4, 1, 1600, "2026-07-04"), // and comes back
    ]);
    expect(replay.heldSince.get(1)).toBe(8);
    expect(replay.heldSince.get(2)).toBe(4);
  });

  it("places a starting rating at the registration date", () => {
    const registered = [
      { id: 1, initialRating: 1500, registeredOn: "2026-07-01" },
      { id: 2, initialRating: 1600, registeredOn: "2026-07-05" },
    ];
    const replay = replayRatings(registered, [], [reset(1, 1, 1600, "2026-07-02")]);
    expect(replay.heldSince.get(1)).toBe(2);
    expect(replay.heldSince.get(2)).toBe(3); // registered after that reset
  });

  it("never places a starting rating after the player's own first event", () => {
    const registered = [{ id: 1, initialRating: 1500, registeredOn: "2026-08-01" }, { id: 2, initialRating: 1500 }];
    const replay = replayRatings(registered, [game(1, 2, 1, "2026-07-01", "draw")]);
    expect(replay.heldSince.get(1)).toBe(1);
  });
});

describe("compareRankedPlayers", () => {
  const base = { rating: 1500, heldSince: 3 };
  it("orders by rating, then tenure, then name, then id", () => {
    const players = [
      { ...base, id: 1, displayName: "Zed", heldSince: 1 },
      { ...base, id: 2, displayName: "Amy", rating: 1600, heldSince: 9 },
      { ...base, id: 3, displayName: "bob" },
      { ...base, id: 4, displayName: "Bob" },
      { ...base, id: 5, displayName: "Al" },
    ];
    expect([...players].sort(compareRankedPlayers).map((player) => player.id)).toEqual([2, 1, 5, 3, 4]);
  });
});
