export type PlayMode = "single" | "duo";
export type ScoreKind = "score" | "time";
export type WinningMethod = "highest" | "lowest" | "closest";

export interface PlayingOrderState {
  readonly playingOrder: readonly number[];
  readonly orderSeed: number;
}

export interface RoundSortDefinition {
  readonly scoreKind: ScoreKind;
  readonly winningMethod: WinningMethod;
  readonly targetScore?: number | null;
}

export interface RoundResultValue {
  readonly rawScore?: number | null;
  readonly rawTimeMs?: number | null;
}

export interface KeyedResult<T> {
  readonly result: T;
  readonly sortKey: number | null;
  readonly rank: number | null;
}

export interface RoundGroupSize {
  readonly cancelled: boolean;
  readonly realPlayers: number;
  readonly completeRealTeams: number;
}

export interface TotalEntry {
  readonly id: number;
  readonly total: number;
  readonly isDummy?: boolean;
}

export interface RankedTotal<T extends TotalEntry> {
  readonly entry: T;
  readonly roundedTotal: number;
  readonly rank: number | null;
}

export interface RankHistoryRound {
  readonly roundNumber: number;
  readonly roundId: number;
  readonly complete: boolean;
  readonly pointsByPlayer: Readonly<Record<number, number>>;
}

export interface RankHistoryEntry {
  readonly roundNumber: number;
  readonly roundId: number;
  readonly playerId: number;
  readonly total: number;
  readonly rank: number;
}

export interface TournamentGroup {
  readonly id: number;
  readonly sortOrder: number;
}

export interface TournamentRound {
  readonly id: number;
  readonly roundNumber: number;
  readonly cancelled: boolean;
}

export type GroupRoundStatus = "not_started" | "in_progress" | "confirmed" | "cancelled";

export interface GroupRoundState {
  readonly groupId: number;
  readonly roundId: number;
  readonly status: GroupRoundStatus;
}

export type NextRoundResult =
  | { readonly status: "playing"; readonly round: TournamentRound }
  | { readonly status: "round"; readonly round: TournamentRound }
  | { readonly status: "wait" | "done" | "none" };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function applyPlayingOrder(
  ids: readonly number[],
  state: PlayingOrderState | null,
): number[] {
  if (!state) return [...ids];

  if (
    state.playingOrder.length > 0 &&
    state.playingOrder.length === ids.length &&
    state.playingOrder.every((id) => ids.includes(id))
  ) {
    return [...state.playingOrder];
  }

  const shuffled = [...ids].sort((a, b) => a - b);
  const random = mulberry32(state.orderSeed);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function getRoundSortKey(
  round: RoundSortDefinition,
  result: RoundResultValue,
): number | null {
  const raw = round.scoreKind === "time" ? result.rawTimeMs : result.rawScore;
  if (raw == null) return null;

  switch (round.winningMethod) {
    case "highest":
      return -raw;
    case "lowest":
      return raw;
    case "closest":
      return Math.abs(raw - (round.targetScore ?? 0));
  }
}

export function rankResultsBySortKey<T extends RoundResultValue>(
  round: RoundSortDefinition,
  results: readonly T[],
): KeyedResult<T>[] {
  const keys = results.map((result) => getRoundSortKey(round, result));
  return results.map((result, index) => {
    const sortKey = keys[index];
    return {
      result,
      sortKey,
      rank:
        sortKey === null
          ? null
          : 1 + keys.filter((otherKey) => otherKey !== null && otherKey < sortKey).length,
    };
  });
}

export function countRealPlayers(
  playMode: PlayMode,
  groups: readonly RoundGroupSize[],
): number {
  return groups.reduce((count, group) => {
    if (group.cancelled) return count;
    return count + (playMode === "duo" ? group.completeRealTeams * 2 : group.realPlayers);
  }, 0);
}

export function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function pointsForRank(
  playMode: PlayMode,
  rank: number,
  realPlayerCount: number,
  joker = false,
): number {
  const basePoints =
    playMode === "duo"
      ? Math.max(realPlayerCount - 2 * (rank - 1), 2)
      : Math.max(realPlayerCount - (rank - 1), 1);
  return roundToTwoDecimals(basePoints * (joker ? 1.5 : 1));
}

export function dummyPointsForRound(groupConfirmed: boolean, roundCancelled: boolean): number {
  return groupConfirmed && !roundCancelled ? 2 : 0;
}

export function roundedTotal(points: readonly number[]): number {
  return roundToTwoDecimals(points.reduce((sum, point) => sum + point, 0));
}

export function rankTotals<T extends TotalEntry>(entries: readonly T[]): RankedTotal<T>[] {
  const roundedTotals = entries.map((entry) => roundToTwoDecimals(entry.total));
  return entries.map((entry, index) => {
    const total = roundedTotals[index];
    return {
      entry,
      roundedTotal: total,
      rank: entry.isDummy
        ? null
        : 1 +
          entries.filter(
            (other, otherIndex) =>
              !other.isDummy && roundedTotals[otherIndex] > total,
          ).length,
    };
  });
}

export function buildRankHistory(
  rounds: readonly RankHistoryRound[],
  playerIds: readonly number[],
): RankHistoryEntry[] {
  const cumulative = new Map<number, number>(playerIds.map((id) => [id, 0]));
  const history: RankHistoryEntry[] = [];

  const orderedRounds = rounds.filter((round) => round.complete).sort(
    (left, right) => left.roundNumber - right.roundNumber || left.roundId - right.roundId,
  );

  for (const round of orderedRounds) {
    for (const playerId of playerIds) {
      cumulative.set(
        playerId,
        roundToTwoDecimals(
          (cumulative.get(playerId) ?? 0) + (round.pointsByPlayer[playerId] ?? 0),
        ),
      );
    }

    const ranked = rankTotals(
      playerIds.map((id) => ({ id, total: cumulative.get(id) ?? 0 })),
    );
    for (const item of ranked) {
      history.push({
        roundNumber: round.roundNumber,
        roundId: round.roundId,
        playerId: item.entry.id,
        total: item.roundedTotal,
        rank: item.rank as number,
      });
    }
  }

  return history;
}

export function formatScore(
  score: number,
  options: { readonly millions?: boolean } = {},
): string {
  return new Intl.NumberFormat("de-DE", {
    maximumFractionDigits: options.millions ? 2 : 0,
    minimumFractionDigits: options.millions ? 2 : 0,
  }).format(options.millions ? score / 1_000_000 : score);
}

export function formatPoints(points: number): string {
  return new Intl.NumberFormat("de-DE", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(points);
}

export function formatTime(rawTimeMs: number | null, isFailure = false): string {
  if (isFailure) return "N/A";
  if (rawTimeMs === null) return "—";

  const totalSeconds = Math.floor(rawTimeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function getNextRound(
  groupId: number | null,
  groups: readonly TournamentGroup[],
  rounds: readonly TournamentRound[],
  states: readonly GroupRoundState[],
): NextRoundResult {
  if (groupId === null) return { status: "none" };

  const orderedGroups = [...groups].sort(
    (left, right) => left.sortOrder - right.sortOrder || left.id - right.id,
  );
  const groupIndex = orderedGroups.findIndex((group) => group.id === groupId);
  const orderedRounds = rounds
    .filter((round) => !round.cancelled)
    .sort((left, right) => left.roundNumber - right.roundNumber || left.id - right.id);
  if (groupIndex < 0 || orderedRounds.length === 0) return { status: "none" };

  const groupStates = states.filter((state) => state.groupId === groupId);
  const ownStateByRound = new Map(groupStates.map((state) => [state.roundId, state.status]));
  const activeRoundIds = new Set(orderedRounds.map((round) => round.id));
  const playingRound = orderedRounds.find(
    (round) => ownStateByRound.get(round.id) === "in_progress",
  );
  if (playingRound) return { status: "playing", round: playingRound };

  const hasConfirmed = groupStates.some((state) => state.status === "confirmed");
  const startIndex = hasConfirmed ? 0 : groupIndex % orderedRounds.length;
  const roundsToCheck = orderedRounds.map(
    (_, offset) => orderedRounds[(startIndex + offset) % orderedRounds.length],
  );

  let hasUnplayedRound = false;
  for (const round of roundsToCheck) {
    const ownStatus = ownStateByRound.get(round.id);
    if (ownStatus === "confirmed" || ownStatus === "cancelled") continue;
    hasUnplayedRound = true;

    const busy = states.some(
      (state) =>
        state.groupId !== groupId &&
        state.roundId === round.id &&
        state.status === "in_progress",
    );
    if (!busy) return { status: "round", round };
  }

  if (hasUnplayedRound) return { status: "wait" };

  // Only active rounds determine whether the group has finished.
  const allActiveRoundsPlayed = [...activeRoundIds].every((roundId) => {
    const status = ownStateByRound.get(roundId);
    return status === "confirmed" || status === "cancelled";
  });
  return { status: allActiveRoundsPlayed ? "done" : "wait" };
}
