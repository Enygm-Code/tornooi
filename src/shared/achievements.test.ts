import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENT_COUNT,
  ACHIEVEMENT_COUNTS,
  ACHIEVEMENT_DEFINITIONS,
  evaluateAchievements,
  type AchievementEvaluationInput,
  type AchievementKey,
  type AchievementRound,
} from "./achievements";

function keys(input: AchievementEvaluationInput): string[] {
  return evaluateAchievements(input).map(({ key }) => key);
}

function round(overrides: Partial<AchievementRound> = {}): AchievementRound {
  return {
    id: 1,
    roundNumber: 1,
    complete: true,
    playMode: "single",
    scoreKind: "score",
    winningMethod: "highest",
    entries: [],
    ...overrides,
  };
}

describe("achievement catalogue", () => {
  it("contains exactly the specified 34 keys and rarity totals", () => {
    expect(ACHIEVEMENT_COUNT).toBe(34);
    expect(ACHIEVEMENT_DEFINITIONS).toHaveLength(34);
    expect(
      ACHIEVEMENT_DEFINITIONS.reduce<Record<string, number>>((counts, item) => {
        counts[item.rarity] = (counts[item.rarity] ?? 0) + 1;
        return counts;
      }, {}),
    ).toEqual(ACHIEVEMENT_COUNTS);
    expect(ACHIEVEMENT_DEFINITIONS.map(({ key }) => key)).not.toContain(
      "jack_of_all_trades",
    );
  });
});

describe("round achievements", () => {
  it("counts Duo results for both teammates and excludes dummy entries from last-place rules", () => {
    const earned = evaluateAchievements({
      players: [1, 2, 3, 4].map((id) => ({ id, groupId: 1 })),
      rounds: [
        round({
          playMode: "duo",
          entries: [
            { playerIds: [1, 2], groupId: 1, rank: 1 },
            { playerIds: [3, 4], groupId: 1, rank: 2 },
            { playerIds: [], groupId: 1, rank: 3, isDummy: true },
          ],
        }),
      ],
    });

    expect(earned.filter(({ key }) => key === "champion" || key === "dream_team"))
      .toEqual([
        { playerId: 1, key: "champion", triggeringRoundNumber: 1 },
        { playerId: 2, key: "champion", triggeringRoundNumber: 1 },
        { playerId: 1, key: "dream_team", triggeringRoundNumber: 1 },
        { playerId: 2, key: "dream_team", triggeringRoundNumber: 1 },
      ]);
    expect(earned.filter(({ key }) => key === "wooden_spoon").map(({ playerId }) => playerId))
      .toEqual([3, 4]);
  });

  it("uses only complete rounds and requires a real second entry and a last rank above one", () => {
    const result = evaluateAchievements({
      players: [{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }],
      rounds: [
        round({
          id: 1,
          complete: false,
          entries: [{ playerIds: [2], groupId: 1, rank: 1 }],
        }),
        round({
          id: 2,
          roundNumber: 2,
          entries: [{ playerIds: [1], groupId: 1, rank: 1 }],
        }),
      ],
    });
    expect(result.filter(({ key }) => key === "champion").map(({ playerId }) => playerId))
      .toEqual([1]);
    expect(result.map(({ key }) => key)).not.toContain("wooden_spoon");
  });

  it("counts tied winners and tied last places among real entries only", () => {
    const result = evaluateAchievements({
      players: [1, 2, 3].map((id) => ({ id, groupId: 1 })),
      rounds: [
        round({
          entries: [
            { playerIds: [1], groupId: 1, rank: 1 },
            { playerIds: [2], groupId: 1, rank: 2 },
            { playerIds: [3], groupId: 1, rank: 2 },
            { playerIds: [], groupId: 1, rank: 99, isDummy: true },
          ],
        }),
      ],
    });
    expect(result.filter(({ key }) => key === "champion").map(({ playerId }) => playerId))
      .toEqual([1]);
    expect(result.filter(({ key }) => key === "wooden_spoon").map(({ playerId }) => playerId))
      .toEqual([2, 3]);
  });

  it("uses a group's confirmation for Millionaire and No-show without waiting for all groups", () => {
    const result = evaluateAchievements({
      players: [{ id: 1, groupId: 7 }, { id: 2, groupId: 7 }, { id: 3, groupId: 8 }],
      rounds: [
        round({
          complete: false,
          confirmedGroups: { 7: true, 8: false },
          entries: [
            { playerIds: [1], groupId: 7, rank: 1, score: 1_000_000 },
            { playerIds: [2], groupId: 7, rank: 2, isNA: true },
            { playerIds: [3], groupId: 8, rank: 3, score: 2_000_000 },
          ],
        }),
      ],
    });
    expect(result).toContainEqual({
      playerId: 1,
      key: "millionaire",
      triggeringRoundNumber: 1,
    });
    expect(result).toContainEqual({
      playerId: 2,
      key: "no_show",
      triggeringRoundNumber: 1,
    });
    expect(result.some(({ playerId }) => playerId === 3)).toBe(false);
  });

  it("checks So close against a strict five-percent threshold for second place", () => {
    const result = evaluateAchievements({
      players: [{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }, { id: 3, groupId: 1 }],
      rounds: [
        round({
          entries: [
            { playerIds: [1], groupId: 1, rank: 1, score: 100 },
            { playerIds: [2], groupId: 1, rank: 2, score: 96 },
            { playerIds: [3], groupId: 1, rank: 3, score: 80 },
          ],
        }),
      ],
    });
    expect(result).toContainEqual({
      playerId: 2,
      key: "so_close",
      triggeringRoundNumber: 1,
    });
  });

  it("counts N/A failure time in the time average", () => {
    const result = evaluateAchievements({
      players: [1, 2, 3].map((id) => ({ id, groupId: 1 })),
      rounds: [
        round({
          scoreKind: "time",
          winningMethod: "lowest",
          entries: [
            { playerIds: [1], groupId: 1, rank: 1, timeMs: 10_000 },
            { playerIds: [2], groupId: 1, rank: 2, timeMs: 20_000, isNA: true },
            { playerIds: [3], groupId: 1, rank: 3, timeMs: 30_000 },
          ],
        }),
      ],
    });
    expect(result).toContainEqual({
      playerId: 1,
      key: "beat_the_clock",
      triggeringRoundNumber: 1,
    });
    expect(result.some(({ key, playerId }) => key === "beat_the_clock" && playerId !== 1))
      .toBe(false);
  });
});

describe("Joker and final-round achievements", () => {
  it("counts a Duo Joker for both partners, grants tied Early birds together, and respects stored unlocks", () => {
    const input: AchievementEvaluationInput = {
      players: [{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }],
      rounds: [round({ playMode: "duo" })],
      maxJokers: 1,
      jokerAllocations: [{ playerIds: [1, 2], roundId: 1, assignedAt: 50 }],
    };
    const result = evaluateAchievements(input);
    for (const playerId of [1, 2]) {
      expect(result).toContainEqual({ playerId, key: "partners_in_crime", triggeringRoundNumber: 1 });
      expect(result).toContainEqual({ playerId, key: "early_bird" });
      expect(result).toContainEqual({ playerId, key: "all_for_the_team" });
    }

    expect(
      keys({
        ...input,
        existingUnlocks: [{ playerId: 1, key: "early_bird" }],
      }).filter((key) => key === "early_bird"),
    ).toEqual([]);
  });

  it("only grants All for the team when every allocated Joker is on a Duo round", () => {
    const result = keys({
      players: [{ id: 1, groupId: 1 }],
      rounds: [
        round({ id: 1, playMode: "duo" }),
        round({ id: 2, roundNumber: 2, playMode: "single" }),
      ],
      maxJokers: 2,
      jokerAllocations: [
        { playerIds: [1], roundId: 1, assignedAt: 1 },
        { playerIds: [1], roundId: 2, assignedAt: 2 },
      ],
    });
    expect(result).not.toContain("all_for_the_team");
  });

  it("counts Joker wins by round and records the first threshold-triggering round", () => {
    const result = evaluateAchievements({
      players: [{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }],
      rounds: [1, 2].map((id) =>
        round({
          id,
          roundNumber: id,
          entries: [
            { playerIds: [1], groupId: 1, rank: 1 },
            { playerIds: [2], groupId: 1, rank: 2 },
          ],
        }),
      ),
      jokerAllocations: [
        { playerIds: [1], roundId: 1, assignedAt: 1 },
        { playerIds: [1], roundId: 2, assignedAt: 2 },
        { playerIds: [2], roundId: 2, assignedAt: 2 },
      ],
    });
    expect(result).toContainEqual({
      playerId: 1,
      key: "double_joker",
      triggeringRoundNumber: 2,
    });
    expect(result).toContainEqual({
      playerId: 2,
      key: "joker_backfire",
      triggeringRoundNumber: 2,
    });
    expect(result).toContainEqual({
      playerId: 2,
      key: "joker_paid_off",
      triggeringRoundNumber: 2,
    });
  });

  it("expands Duo teams into two middle player positions", () => {
    const result = evaluateAchievements({
      players: [1, 2, 3, 4].map((id) => ({ id, groupId: 1 })),
      rounds: [
        round({
          playMode: "duo",
          entries: [
            { playerIds: [1, 2], groupId: 1, rank: 1 },
            { playerIds: [3, 4], groupId: 1, rank: 2 },
          ],
        }),
      ],
    });
    expect(result.filter(({ key }) => key === "middle_of_the_road").map(({ playerId }) => playerId))
      .toEqual([1, 2, 3, 4]);
  });

  it("waits for all active rounds before awarding end-of-tournament achievements", () => {
    const players = [{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }];
    const rounds: AchievementRound[] = [
      round({
        id: 1,
        roundNumber: 1,
        entries: [
          { playerIds: [1], groupId: 1, rank: 1, sortKey: -10 },
          { playerIds: [2], groupId: 1, rank: 2, sortKey: -5 },
        ],
      }),
      round({
        id: 2,
        roundNumber: 2,
        complete: false,
        entries: [{ playerIds: [1], groupId: 1, rank: 1, sortKey: -10 }],
      }),
    ];
    const unfinished = keys({ players, rounds });
    expect(unfinished).not.toContain("iron_player");
    expect(unfinished).not.toContain("above_average");
    expect(unfinished).not.toContain("steady_eddie");
  });

  it("awards end-of-tournament achievements after every active round is complete", () => {
    const players = [{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }];
    const rounds = [1, 2].map((id) =>
      round({
        id,
        roundNumber: id,
        entries: [
          { playerIds: [1], groupId: 1, rank: 1, sortKey: -10 },
          { playerIds: [2], groupId: 1, rank: 2, sortKey: -5 },
        ],
      }),
    );
    const result = keys({ players, rounds });
    expect(result).toContain("iron_player");
    expect(result).toContain("above_average");
    expect(result).toContain("steady_eddie");
  });

  it("allows Collector to count achievements earned in this evaluation", () => {
    const existing = ACHIEVEMENT_DEFINITIONS
      .map(({ key }) => key)
      .filter((key): key is AchievementKey => key !== "collector" && key !== "chatterbox")
      .slice(0, 19)
      .map((key) => ({ playerId: 1, key }));
    const result = evaluateAchievements({
      players: [{ id: 1, groupId: 1 }],
      rounds: [],
      existingUnlocks: existing,
      commenterPlayerIds: [1],
    });
    expect(result).toContainEqual({ playerId: 1, key: "chatterbox" });
    expect(result).toContainEqual({ playerId: 1, key: "collector" });
  });
});
