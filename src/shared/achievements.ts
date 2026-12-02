export const ACHIEVEMENT_DEFINITIONS = [
  { key: "champion", name: "Champion of the round", rarity: "Common", rule: "Rank 1 in a complete round." },
  { key: "wooden_spoon", name: "Wooden spoon", rarity: "Common", rule: "Last in a complete round." },
  { key: "dream_team", name: "Dream team", rarity: "Common", rule: "Rank 1 in a Duo round." },
  { key: "beat_the_clock", name: "Beat the clock", rarity: "Common", rule: "In a time round, finish below the round's average time; N/A uses its failure time." },
  { key: "millionaire", name: "Millionaire", rarity: "Common", rule: "Score at least 1,000,000 in a score round." },
  { key: "iron_player", name: "Iron player", rarity: "Common", rule: "Play every active round and never get N/A (end of tournament)." },
  { key: "chatterbox", name: "Chatterbox", rarity: "Common", rule: "Post a comment with a player id." },
  { key: "famous", name: "Famous", rarity: "Common", rule: "Appear on the TV Spotlight." },
  { key: "whos_that", name: "Who's that?", rarity: "Common", rule: "Claim yourself in “Who are you?”." },
  { key: "plugged_in", name: "Plugged in", rarity: "Common", rule: "Have a push subscription." },
  { key: "iconic_player", name: "Iconic player", rarity: "Common", rule: "Choose a personal icon." },
  { key: "makeover", name: "Makeover", rarity: "Common", rule: "Change the app theme." },
  { key: "partners_in_crime", name: "Partners in crime", rarity: "Common", rule: "Have a Joker on a Duo round; a Duo Joker counts for both teammates." },
  { key: "curious", name: "Curious", rarity: "Common", rule: "Open the Achievements page." },
  { key: "podium_regular", name: "Podium regular", rarity: "Uncommon", rule: "Finish in the top 3 in five complete rounds." },
  { key: "rock_bottom_twice", name: "Rock bottom, twice", rarity: "Uncommon", rule: "Finish last in two complete rounds." },
  { key: "middle_of_the_road", name: "Middle of the road", rarity: "Uncommon", rule: "Share either middle player position in a complete round with an even player count; Duo teams occupy two positions." },
  { key: "so_close", name: "So close", rarity: "Uncommon", rule: "In a highest-score round, rank 2 and less than 5% below the winner's score." },
  { key: "steady_eddie", name: "Steady Eddie", rarity: "Uncommon", rule: "Finish at rank n/2 in every round played (end of tournament)." },
  { key: "comeback_kid", name: "Comeback kid", rarity: "Uncommon", rule: "Climb at least five Allround places after a complete round." },
  { key: "free_fall", name: "Free fall", rarity: "Uncommon", rule: "Drop at least five Allround places after a complete round." },
  { key: "king_of_the_hill", name: "King of the hill", rarity: "Uncommon", rule: "Reach Allround rank 1 with a total above zero after a complete round." },
  { key: "joker_paid_off", name: "Joker paid off", rarity: "Uncommon", rule: "Finish in the top 3 with a Joker." },
  { key: "no_show", name: "No-show", rarity: "Uncommon", rule: "Get an N/A (failure)." },
  { key: "all_for_the_team", name: "All for the team", rarity: "Uncommon", rule: "Hold the tournament maximum number of Jokers (max > 0), all on Duo rounds." },
  { key: "hat_trick", name: "Hat-trick", rarity: "Rare", rule: "Rank 1 in three complete rounds." },
  { key: "photo_finish", name: "Photo finish", rarity: "Rare", rule: "Share a rank with another entry in a single-player round." },
  { key: "rollercoaster", name: "Rollercoaster", rarity: "Rare", rule: "Win one complete round and finish last in another." },
  { key: "perfect_joker", name: "Perfect joker", rarity: "Rare", rule: "Rank 1 with a Joker." },
  { key: "joker_backfire", name: "Joker backfire", rarity: "Rare", rule: "Finish last with a Joker." },
  { key: "above_average", name: "Above average", rarity: "Rare", rule: "Beat the round's average sort key in every round played (end of tournament)." },
  { key: "early_bird", name: "Early bird", rarity: "Rare", rule: "Be among the earliest players whose Joker allocation became full; ties share it, and it can only be awarded once." },
  { key: "double_joker", name: "Double joker", rarity: "Very rare", rule: "Rank 1 with a Joker in two rounds." },
  { key: "collector", name: "Collector", rarity: "Very rare", rule: "Have at least 20 other achievements, stored or newly earned." },
] as const;

export type AchievementKey = (typeof ACHIEVEMENT_DEFINITIONS)[number]["key"];
export type AchievementRarity = (typeof ACHIEVEMENT_DEFINITIONS)[number]["rarity"];

export const ACHIEVEMENT_COUNT = ACHIEVEMENT_DEFINITIONS.length;

export const ACHIEVEMENT_COUNTS: Readonly<Record<AchievementRarity, number>> = {
  Common: 14,
  Uncommon: 11,
  Rare: 7,
  "Very rare": 2,
};

export interface AchievementPlayer {
  readonly id: number;
  readonly groupId: number;
}

/**
 * Ranks are competition ranks among real entries only (dummies are excluded);
 * tied entries share a rank. A Duo entry carries both player ids.
 */
export interface AchievementRoundEntry {
  readonly playerIds: readonly number[];
  readonly groupId: number;
  readonly rank: number | null;
  readonly isDummy?: boolean;
  readonly isNA?: boolean;
  readonly score?: number | null;
  /** Raw time, including the failure time for an N/A in a time round. */
  readonly timeMs?: number | null;
  /** Normalized sort key where smaller values are better. */
  readonly sortKey?: number | null;
}

export interface AchievementAllroundEntry {
  readonly playerIds: readonly number[];
  readonly total: number;
  readonly isDummy?: boolean;
}

export interface AchievementRound {
  readonly id: number;
  readonly roundNumber: number;
  /** False until all groups have confirmed this round. */
  readonly complete: boolean;
  readonly cancelled?: boolean;
  readonly playMode: "single" | "duo";
  readonly scoreKind: "score" | "time";
  readonly winningMethod: "highest" | "lowest" | "closest";
  /** Confirmation state for each group; used by Millionaire and No-show. */
  readonly confirmedGroups?: Readonly<Record<number, boolean>>;
  readonly entries: readonly AchievementRoundEntry[];
  /** Cumulative Allround totals after this round, when available. */
  readonly allroundEntries?: readonly AchievementAllroundEntry[];
}

export interface AchievementJokerAllocation {
  /** Both player ids are present for a Duo Joker. */
  readonly playerIds: readonly number[];
  readonly roundId: number;
  /** Unix epoch milliseconds, used to order full allocations. */
  readonly assignedAt: number;
}

export type AchievementPlayerAction = "claimed" | "theme" | "viewed";

export interface ExistingAchievementUnlock {
  readonly playerId: number;
  readonly key: AchievementKey;
}

export interface AchievementEvaluationInput {
  readonly players: readonly AchievementPlayer[];
  readonly rounds: readonly AchievementRound[];
  readonly jokerAllocations?: readonly AchievementJokerAllocation[];
  readonly maxJokers?: number;
  readonly existingUnlocks?: readonly ExistingAchievementUnlock[];
  readonly playerActions?: readonly {
    readonly playerId: number;
    readonly action: AchievementPlayerAction;
  }[];
  readonly commenterPlayerIds?: readonly number[];
  readonly spotlightPlayerIds?: readonly number[];
  readonly pushSubscriberPlayerIds?: readonly number[];
  readonly personalIconPlayerIds?: readonly number[];
}

export interface AchievementUnlock {
  readonly playerId: number;
  readonly key: AchievementKey;
  /** The earliest numbered round that triggered this unlock, when applicable. */
  readonly triggeringRoundNumber?: number;
}

const KEY_ORDER = new Map<AchievementKey, number>(
  ACHIEVEMENT_DEFINITIONS.map(({ key }, index) => [key, index]),
);

function isRealEntry(entry: { readonly playerIds: readonly number[]; readonly isDummy?: boolean }): boolean {
  return !entry.isDummy && entry.playerIds.length > 0;
}

function playerEntry<T extends { readonly playerIds: readonly number[]; readonly isDummy?: boolean }>(
  entries: readonly T[],
  playerId: number,
): T | undefined {
  return entries.find((entry) => isRealEntry(entry) && entry.playerIds.includes(playerId));
}

function roundOrder(left: AchievementRound, right: AchievementRound): number {
  return left.roundNumber - right.roundNumber || left.id - right.id;
}

type RankedAchievementRoundEntry = AchievementRoundEntry & { readonly rank: number };

function eligibleEntries(round: AchievementRound): RankedAchievementRoundEntry[] {
  return round.entries.filter(
    (entry): entry is RankedAchievementRoundEntry =>
      isRealEntry(entry) && entry.rank !== null && Number.isFinite(entry.rank),
  );
}

function rankForTotal(
  entries: readonly AchievementAllroundEntry[],
  playerId: number,
): { rank: number; total: number } | undefined {
  const realEntries = entries.filter(isRealEntry);
  const ownEntry = realEntries.find((entry) => entry.playerIds.includes(playerId));
  if (!ownEntry) return undefined;
  return {
    rank: 1 + realEntries.filter((entry) => entry.total > ownEntry.total).length,
    total: ownEntry.total,
  };
}

/**
 * Evaluates all achievements from supplied tournament summaries. This function
 * has no persistence or clock side effects; callers store its returned unlocks.
 */
export function evaluateAchievements(input: AchievementEvaluationInput): AchievementUnlock[] {
  const existing = input.existingUnlocks ?? [];
  const existingByPlayer = new Map<number, Set<AchievementKey>>();
  for (const unlock of existing) {
    const keys = existingByPlayer.get(unlock.playerId) ?? new Set<AchievementKey>();
    keys.add(unlock.key);
    existingByPlayer.set(unlock.playerId, keys);
  }

  const candidates = new Map<string, AchievementUnlock>();
  const add = (playerId: number, key: AchievementKey, roundNumber?: number): void => {
    const id = `${playerId}:${key}`;
    const previous = candidates.get(id);
    if (
      !previous ||
      (roundNumber !== undefined &&
        (previous.triggeringRoundNumber === undefined ||
          roundNumber < previous.triggeringRoundNumber))
    ) {
      candidates.set(id, {
        playerId,
        key,
        ...(roundNumber === undefined ? {} : { triggeringRoundNumber: roundNumber }),
      });
    }
  };

  const rounds = [...input.rounds]
    .filter((round) => !round.cancelled)
    .sort(roundOrder);
  const completeRounds = rounds.filter((round) => round.complete);
  const activeRoundsComplete = rounds.length > 0 && rounds.every((round) => round.complete);
  const allocations = input.jokerAllocations ?? [];
  const roundById = new Map(input.rounds.map((round) => [round.id, round]));
  const playerIds = input.players.map((player) => player.id);

  for (const playerId of input.commenterPlayerIds ?? []) add(playerId, "chatterbox");
  for (const playerId of input.spotlightPlayerIds ?? []) add(playerId, "famous");
  for (const playerId of input.pushSubscriberPlayerIds ?? []) add(playerId, "plugged_in");
  for (const playerId of input.personalIconPlayerIds ?? []) add(playerId, "iconic_player");
  for (const action of input.playerActions ?? []) {
    if (action.action === "claimed") add(action.playerId, "whos_that");
    if (action.action === "theme") add(action.playerId, "makeover");
    if (action.action === "viewed") add(action.playerId, "curious");
  }

  for (const playerId of playerIds) {
    const playerAllocations = allocations.filter((allocation) =>
      allocation.playerIds.includes(playerId),
    );
    const duoJokerRounds = new Set(
      playerAllocations
        .filter((allocation) => roundById.get(allocation.roundId)?.playMode === "duo")
        .map((allocation) => allocation.roundId),
    );
    for (const roundId of duoJokerRounds) {
      const round = roundById.get(roundId);
      if (round) add(playerId, "partners_in_crime", round.roundNumber);
    }

    const maxJokers = input.maxJokers ?? 0;
    if (
      maxJokers > 0 &&
      playerAllocations.length === maxJokers &&
      playerAllocations.every(
        (allocation) => roundById.get(allocation.roundId)?.playMode === "duo",
      )
    ) {
      add(playerId, "all_for_the_team");
    }
  }

  for (const player of input.players) {
    const lastRounds: number[] = [];
    const podiumRounds: number[] = [];
    const winningRounds: number[] = [];
    const jokerWins: number[] = [];
    const jokerLasts: number[] = [];
    const nearWins: number[] = [];
    const middleRounds: number[] = [];
    const roundsPlayed: AchievementRound[] = [];
    let ironPlayerEligible = activeRoundsComplete;
    let aboveAverageEligible = activeRoundsComplete;
    let aboveAverageRounds = 0;
    let steadyEddieEligible = activeRoundsComplete;
    let steadyEddieRounds = 0;
    let previousAllroundRank: number | undefined;

    for (const round of completeRounds) {
      const allEntries = round.entries.filter(isRealEntry);
      const entries = eligibleEntries(round);
      const ownResult = playerEntry(allEntries, player.id);
      const own = playerEntry(entries, player.id);
      const ownJoker = allocations.some(
        (allocation) =>
          allocation.roundId === round.id && allocation.playerIds.includes(player.id),
      );
      if (ownResult) {
        roundsPlayed.push(round);
        if (round.scoreKind === "time") {
          const times = allEntries
            .map((entry) => entry.timeMs)
            .filter((time): time is number => time != null && Number.isFinite(time));
          const averageTime = times.length > 0
            ? times.reduce((sum, time) => sum + time, 0) / times.length
            : undefined;
          if (
            averageTime !== undefined &&
            ownResult.timeMs != null &&
            ownResult.timeMs < averageTime
          ) {
            add(player.id, "beat_the_clock", round.roundNumber);
          }
        }

        if (ownResult.sortKey == null || !Number.isFinite(ownResult.sortKey)) {
          aboveAverageEligible = false;
        } else {
          const sortKeys = allEntries
            .map((entry) => entry.sortKey)
            .filter((sortKey): sortKey is number => sortKey != null && Number.isFinite(sortKey));
          if (sortKeys.length === 0) {
            aboveAverageEligible = false;
          } else {
            aboveAverageRounds += 1;
            const averageSortKey =
              sortKeys.reduce((sum, sortKey) => sum + sortKey, 0) / sortKeys.length;
            if (!(ownResult.sortKey < averageSortKey)) aboveAverageEligible = false;
          }
        }
      }

      if (own) {
        const lastRank = Math.max(...entries.map((entry) => entry.rank as number));
        if (own.rank === 1) {
          add(player.id, "champion", round.roundNumber);
          winningRounds.push(round.roundNumber);
          if (round.playMode === "duo") add(player.id, "dream_team", round.roundNumber);
          if (ownJoker) jokerWins.push(round.roundNumber);
        }
        if (
          round.scoreKind === "score" &&
          round.winningMethod === "highest" &&
          own.rank === 2
        ) {
          const scores = entries
            .map((entry) => entry.score)
            .filter((score): score is number => score != null && Number.isFinite(score));
          const winnerScore = scores.length > 0 ? Math.max(...scores) : undefined;
          if (
            winnerScore !== undefined &&
            own.score != null &&
            (winnerScore - own.score) < winnerScore * 0.05
          ) {
            nearWins.push(round.roundNumber);
          }
        }
        if (own.rank !== null && own.rank <= 3) podiumRounds.push(round.roundNumber);
        if (entries.length >= 2 && own.rank === lastRank && lastRank > 1) {
          add(player.id, "wooden_spoon", round.roundNumber);
          lastRounds.push(round.roundNumber);
          if (ownJoker) jokerLasts.push(round.roundNumber);
        }
        if (round.playMode === "single" && entries.some(
          (entry) => entry !== own && entry.rank === own.rank,
        )) {
          add(player.id, "photo_finish", round.roundNumber);
        }

        const middlePositions = entries.flatMap((entry) =>
          Array.from({ length: entry.playerIds.length }, () => entry.rank as number),
        );
        if (middlePositions.length > 0 && middlePositions.length % 2 === 0) {
          const orderedPositions = [...middlePositions].sort((a, b) => a - b);
          const middleRanks = new Set([
            orderedPositions[middlePositions.length / 2 - 1],
            orderedPositions[middlePositions.length / 2],
          ]);
          if (middleRanks.has(own.rank)) middleRounds.push(round.roundNumber);
        }

        if (ownJoker && own.rank <= 3) add(player.id, "joker_paid_off", round.roundNumber);
      }

      if (round.allroundEntries) {
        const standings = rankForTotal(round.allroundEntries, player.id);
        if (standings) {
          if (standings.rank === 1 && standings.total > 0) {
            add(player.id, "king_of_the_hill", round.roundNumber);
          }
          if (previousAllroundRank !== undefined) {
            if (previousAllroundRank - standings.rank >= 5) {
              add(player.id, "comeback_kid", round.roundNumber);
            }
            if (standings.rank - previousAllroundRank >= 5) {
              add(player.id, "free_fall", round.roundNumber);
            }
          }
          previousAllroundRank = standings.rank;
        }
      }
    }

    for (const round of rounds) {
      if (round.confirmedGroups?.[player.groupId] !== true) continue;
      const ownGroupEntry = round.entries.find(
        (entry) =>
          isRealEntry(entry) &&
          entry.groupId === player.groupId &&
          entry.playerIds.includes(player.id),
      );
      if (!ownGroupEntry) continue;
      if (
        round.scoreKind === "score" &&
        ownGroupEntry.score != null &&
        ownGroupEntry.score >= 1_000_000
      ) {
        add(player.id, "millionaire", round.roundNumber);
      }
      if (ownGroupEntry.isNA) add(player.id, "no_show", round.roundNumber);
    }

    if (podiumRounds.length >= 5) {
      add(player.id, "podium_regular", podiumRounds[4]);
    }
    if (lastRounds.length >= 2) {
      add(player.id, "rock_bottom_twice", lastRounds[1]);
    }
    if (winningRounds.length >= 3) add(player.id, "hat_trick", winningRounds[2]);
    if (winningRounds.length > 0 && lastRounds.length > 0) {
      const win = winningRounds[0];
      const last = lastRounds[0];
      add(player.id, "rollercoaster", Math.max(win, last));
    }
    for (const roundNumber of jokerWins) add(player.id, "perfect_joker", roundNumber);
    for (const roundNumber of jokerLasts) add(player.id, "joker_backfire", roundNumber);
    if (jokerWins.length >= 2) add(player.id, "double_joker", jokerWins[1]);
    for (const roundNumber of nearWins) add(player.id, "so_close", roundNumber);
    for (const roundNumber of middleRounds) add(player.id, "middle_of_the_road", roundNumber);

    if (activeRoundsComplete) {
      const activeRoundIds = new Set(rounds.map((round) => round.id));
      ironPlayerEligible =
        ironPlayerEligible &&
        rounds.length > 0 &&
        rounds.every((round) => {
          const entry = playerEntry(round.entries, player.id);
          return activeRoundIds.has(round.id) && entry !== undefined && !entry.isNA;
        });
      if (ironPlayerEligible) add(player.id, "iron_player");

      if (
        aboveAverageEligible &&
        aboveAverageRounds > 0 &&
        roundsPlayed.length > 0
      ) {
        add(player.id, "above_average");
      }

      const playedRanks = roundsPlayed.map((round) => {
        const entries = eligibleEntries(round);
        const own = playerEntry(entries, player.id);
        return { rank: own?.rank, entryCount: entries.length };
      });
      steadyEddieRounds = playedRanks.length;
      steadyEddieEligible =
        steadyEddieEligible &&
        steadyEddieRounds > 0 &&
        playedRanks.every(
          ({ rank, entryCount }) => rank === Math.ceil(entryCount / 2),
        );
      if (steadyEddieEligible) add(player.id, "steady_eddie");
    }
  }

  const existingEarlyBird = existing.some((unlock) => unlock.key === "early_bird");
  const maxJokers = input.maxJokers ?? 0;
  if (!existingEarlyBird && maxJokers > 0) {
    const fullAllocations = input.players.flatMap((player) => {
      const playerAllocations = allocations.filter((allocation) =>
        allocation.playerIds.includes(player.id),
      );
      if (
        playerAllocations.length !== maxJokers ||
        playerAllocations.some((allocation) => !Number.isFinite(allocation.assignedAt))
      ) {
        return [];
      }
      return [{
        playerId: player.id,
        fullSince: Math.max(...playerAllocations.map((allocation) => allocation.assignedAt)),
      }];
    });
    if (fullAllocations.length > 0) {
      const earliest = Math.min(...fullAllocations.map(({ fullSince }) => fullSince));
      for (const allocation of fullAllocations) {
        if (allocation.fullSince === earliest) add(allocation.playerId, "early_bird");
      }
    }
  }

  const knownPlayers = new Set(playerIds);
  const earnedKeysByPlayer = new Map<number, Set<AchievementKey>>();
  for (const unlock of existing) {
    if (!knownPlayers.has(unlock.playerId)) continue;
    const keys = earnedKeysByPlayer.get(unlock.playerId) ?? new Set<AchievementKey>();
    keys.add(unlock.key);
    earnedKeysByPlayer.set(unlock.playerId, keys);
  }
  for (const unlock of candidates.values()) {
    if (!knownPlayers.has(unlock.playerId)) continue;
    const keys = earnedKeysByPlayer.get(unlock.playerId) ?? new Set<AchievementKey>();
    keys.add(unlock.key);
    earnedKeysByPlayer.set(unlock.playerId, keys);
  }
  for (const [playerId, keys] of earnedKeysByPlayer) {
    const otherAchievements = [...keys].filter((key) => key !== "collector").length;
    if (otherAchievements >= 20) add(playerId, "collector");
  }

  return [...candidates.values()]
    .filter(
      ({ playerId, key }) =>
        knownPlayers.has(playerId) && !existingByPlayer.get(playerId)?.has(key),
    )
    .sort(
      (left, right) =>
        (KEY_ORDER.get(left.key) ?? 0) - (KEY_ORDER.get(right.key) ?? 0) ||
        left.playerId - right.playerId,
    );
}
