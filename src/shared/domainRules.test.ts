import { describe, expect, it } from "vitest";
import {
  applyPlayingOrder,
  buildRankHistory,
  countRealPlayers,
  dummyPointsForRound,
  formatPoints,
  formatScore,
  formatTime,
  getNextRound,
  getRoundSortKey,
  pointsForRank,
  rankResultsBySortKey,
  rankTotals,
  roundedTotal,
  type GroupRoundState,
  type TournamentGroup,
  type TournamentRound,
} from "./domainRules";

describe("reproducible playing order", () => {
  it("uses the seed and ascending ids for a reproducible shuffle", () => {
    expect(applyPlayingOrder([5, 1, 4, 2, 3], { orderSeed: 123, playingOrder: [] })).toEqual([
      3, 5, 2, 1, 4,
    ]);
  });

  it("preserves input order without state and uses a frozen order only for matching ids", () => {
    expect(applyPlayingOrder([3, 1, 2], null)).toEqual([3, 1, 2]);
    expect(
      applyPlayingOrder([3, 1, 2], { orderSeed: 1, playingOrder: [2, 3, 1] }),
    ).toEqual([2, 3, 1]);
    expect(
      applyPlayingOrder([3, 1, 4], { orderSeed: 1, playingOrder: [2, 3, 1] }),
    ).not.toEqual([2, 3, 1]);
  });
});

describe("round sort keys, ranking, and points", () => {
  it("uses the correct raw value and winning direction, ignoring missing values", () => {
    expect(
      getRoundSortKey({ scoreKind: "score", winningMethod: "highest" }, { rawScore: 100 }),
    ).toBe(-100);
    expect(
      getRoundSortKey({ scoreKind: "time", winningMethod: "lowest" }, { rawTimeMs: 12000 }),
    ).toBe(12000);
    expect(
      getRoundSortKey(
        { scoreKind: "score", winningMethod: "closest", targetScore: 100 },
        { rawScore: 80 },
      ),
    ).toBe(20);
    expect(
      getRoundSortKey({ scoreKind: "time", winningMethod: "highest" }, { rawScore: 100 }),
    ).toBeNull();
  });

  it("assigns competition ranks across tied keys and leaves null results unranked", () => {
    const ranked = rankResultsBySortKey(
      { scoreKind: "score", winningMethod: "highest" },
      [{ rawScore: 90 }, { rawScore: 90 }, { rawScore: 80 }, { rawScore: null }],
    );
    expect(ranked.map(({ rank }) => rank)).toEqual([1, 1, 3, null]);
  });

  it("counts only real players and complete Duo teams in non-cancelled groups", () => {
    const groups = [
      { cancelled: false, realPlayers: 3, completeRealTeams: 2 },
      { cancelled: true, realPlayers: 4, completeRealTeams: 2 },
      { cancelled: false, realPlayers: 2, completeRealTeams: 1 },
    ];
    expect(countRealPlayers("single", groups)).toBe(5);
    expect(countRealPlayers("duo", groups)).toBe(6);
  });

  it("applies points floors, Duo step size, Joker rounding, and fixed dummy points", () => {
    expect(pointsForRank("single", 1, 4)).toBe(4);
    expect(pointsForRank("single", 9, 4)).toBe(1);
    expect(pointsForRank("duo", 2, 8)).toBe(6);
    expect(pointsForRank("duo", 8, 8)).toBe(2);
    expect(pointsForRank("duo", 1, 15, true)).toBe(22.5);
    expect(dummyPointsForRound(true, false)).toBe(2);
    expect(dummyPointsForRound(false, false)).toBe(0);
    expect(dummyPointsForRound(true, true)).toBe(0);
  });
});

describe("totals and rank history", () => {
  it("rounds totals before competition ranking and leaves dummies unranked", () => {
    const ranked = rankTotals([
      { id: 1, total: 10.004 },
      { id: 2, total: 10.003 },
      { id: 3, total: 8, isDummy: true },
      { id: 4, total: 9.99 },
    ]);
    expect(ranked.map(({ roundedTotal, rank }) => [roundedTotal, rank])).toEqual([
      [10, 1],
      [10, 1],
      [8, null],
      [9.99, 3],
    ]);
    expect(roundedTotal([0.1, 0.2])).toBe(0.3);
  });

  it("accumulates rank history in round order with competition ranks", () => {
    const history = buildRankHistory(
      [
        {
          roundNumber: 2,
          roundId: 20,
          complete: true,
          pointsByPlayer: { 1: 5, 2: 5, 3: 1 },
        },
        {
          roundNumber: 1,
          roundId: 10,
          complete: true,
          pointsByPlayer: { 1: 2, 2: 1, 3: 1 },
        },
        {
          roundNumber: 3,
          roundId: 30,
          complete: false,
          pointsByPlayer: { 1: 100, 2: 100, 3: 100 },
        },
      ],
      [1, 2, 3],
    );
    expect(history.map(({ roundId, playerId, total, rank }) => [roundId, playerId, total, rank]))
      .toEqual([
        [10, 1, 2, 1],
        [10, 2, 1, 2],
        [10, 3, 1, 2],
        [20, 1, 7, 1],
        [20, 2, 6, 2],
        [20, 3, 2, 3],
      ]);
  });
});

describe("score and time formatting", () => {
  it("formats scores, million-scale scores, points, and whole-second times", () => {
    expect(formatScore(145784472)).toBe("145.784.472");
    expect(formatScore(145784472, { millions: true })).toBe("145,78");
    expect(formatPoints(22.5)).toBe("22,5");
    expect(formatTime(728000)).toBe("12:08");
    expect(formatTime(90000)).toBe("1:30");
    expect(formatTime(1599)).toBe("0:01");
    expect(formatTime(900000, true)).toBe("N/A");
    expect(formatTime(null)).toBe("—");
  });
});

describe("next-round rules", () => {
  const groups: TournamentGroup[] = [
    { id: 3, sortOrder: 20 },
    { id: 1, sortOrder: 10 },
    { id: 2, sortOrder: 10 },
  ];
  const rounds: TournamentRound[] = [
    { id: 30, roundNumber: 3, cancelled: false },
    { id: 10, roundNumber: 1, cancelled: false },
    { id: 20, roundNumber: 2, cancelled: false },
    { id: 40, roundNumber: 4, cancelled: true },
  ];

  it("returns none when there is no group or no active round", () => {
    expect(getNextRound(null, groups, rounds, [])).toEqual({ status: "none" });
    expect(
      getNextRound(1, groups, [{ id: 40, roundNumber: 4, cancelled: true }], []),
    ).toEqual({ status: "none" });
    expect(getNextRound(99, groups, rounds, [])).toEqual({ status: "none" });
  });

  it("starts groups on their rotated round after sorting groups and rounds", () => {
    expect(getNextRound(2, groups, rounds, [])).toEqual({
      status: "round",
      round: { id: 20, roundNumber: 2, cancelled: false },
    });
    expect(
      getNextRound(2, groups, rounds, [
        { groupId: 1, roundId: 20, status: "not_started" },
      ]),
    ).toEqual({
      status: "round",
      round: { id: 20, roundNumber: 2, cancelled: false },
    });
    expect(getNextRound(1, groups, rounds, [])).toEqual({
      status: "round",
      round: { id: 10, roundNumber: 1, cancelled: false },
    });
  });

  it("breaks equal round-number ties by id before applying the staggered start", () => {
    const tiedRounds: TournamentRound[] = [
      { id: 70, roundNumber: 1, cancelled: false },
      { id: 20, roundNumber: 2, cancelled: false },
      { id: 10, roundNumber: 1, cancelled: false },
    ];
    expect(getNextRound(2, groups, tiedRounds, [])).toEqual({
      status: "round",
      round: { id: 70, roundNumber: 1, cancelled: false },
    });
  });

  it("scans cyclically before confirmation and from the lowest round afterward", () => {
    const busy: GroupRoundState[] = [{ groupId: 1, roundId: 20, status: "in_progress" }];
    expect(getNextRound(2, groups, rounds, busy)).toEqual({
      status: "round",
      round: { id: 30, roundNumber: 3, cancelled: false },
    });

    const confirmed: GroupRoundState[] = [
      { groupId: 2, roundId: 30, status: "confirmed" },
      { groupId: 1, roundId: 10, status: "in_progress" },
    ];
    expect(getNextRound(2, groups, rounds, confirmed)).toEqual({
      status: "round",
      round: { id: 20, roundNumber: 2, cancelled: false },
    });
  });

  it("skips a round cancelled for this group while preserving the cyclic scan", () => {
    expect(
      getNextRound(2, groups, rounds, [
        { groupId: 2, roundId: 20, status: "cancelled" },
      ]),
    ).toEqual({
      status: "round",
      round: { id: 30, roundNumber: 3, cancelled: false },
    });
  });

  it("reports own drafts, waiting, and done while skipping cancelled rounds", () => {
    const ownDraft: GroupRoundState[] = [
      { groupId: 2, roundId: 20, status: "in_progress" },
    ];
    expect(getNextRound(2, groups, rounds, ownDraft)).toEqual({
      status: "playing",
      round: { id: 20, roundNumber: 2, cancelled: false },
    });

    const allBusy: GroupRoundState[] = [
      { groupId: 1, roundId: 10, status: "in_progress" },
      { groupId: 1, roundId: 20, status: "in_progress" },
      { groupId: 1, roundId: 30, status: "in_progress" },
    ];
    expect(getNextRound(2, groups, rounds, allBusy)).toEqual({ status: "wait" });

    const completed: GroupRoundState[] = [
      { groupId: 2, roundId: 10, status: "confirmed" },
      { groupId: 2, roundId: 20, status: "cancelled" },
      { groupId: 2, roundId: 30, status: "confirmed" },
    ];
    expect(getNextRound(2, groups, rounds, completed)).toEqual({ status: "done" });
  });
});
