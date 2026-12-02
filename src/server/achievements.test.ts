import { describe, expect, it } from "vitest";
import type { D1Database, D1PreparedStatement, D1Result } from "./types";
import gameplayRoutes from "./gameplay";
import { recomputeAndPersistAchievements } from "./achievements";

type StoredUnlock = {
  player_id: number;
  achievement_key: string;
  round_id: number | null;
  earned_at: string;
};

class FixtureStatement implements D1PreparedStatement {
  values: unknown[] = [];

  constructor(
    readonly database: FixtureDatabase,
    readonly sql: string,
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    this.values = values;
    return this;
  }

  async all<T>(): Promise<D1Result<T>> {
    return { success: true, results: this.database.rows(this.sql) as T[] };
  }

  async first<T>(): Promise<T | null> {
    return this.database.first(this.sql, this.values) as T | null;
  }

  async run<T>(): Promise<D1Result<T>> {
    this.database.run(this.sql, this.values);
    return { success: true, meta: { changes: 1 } };
  }
}

class FixtureDatabase implements D1Database {
  readonly actions: { player_id: number; action: string }[] = [];
  readonly unlocks: StoredUnlock[] = [];
  readonly batchedStatements: FixtureStatement[] = [];
  commentPlayerIdColumn = true;
  commentPosted = false;
  commentInsertSql = "";

  prepare(query: string): D1PreparedStatement {
    return new FixtureStatement(this, query);
  }

  async batch<T>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    for (const statement of statements as FixtureStatement[]) {
      this.batchedStatements.push(statement);
      if (!statement.sql.includes("INSERT OR IGNORE INTO player_achievements")) continue;
      const [tournamentId, playerId, key, roundId, earnedAt] = statement.values as [
        number,
        number,
        string,
        number | null,
        string,
      ];
      if (!this.unlocks.some((unlock) => unlock.player_id === playerId && unlock.achievement_key === key)) {
        this.unlocks.push({
          player_id: playerId,
          achievement_key: key,
          round_id: roundId,
          earned_at: earnedAt,
        });
      }
      void tournamentId;
    }
    return statements.map(() => ({ success: true })) as D1Result<T>[];
  }

  rows(sql: string): unknown[] {
    if (sql.includes("PRAGMA table_info(comments)")) {
      return this.commentPlayerIdColumn ? [{ name: "player_id" }] : [{ name: "id" }];
    }
    if (sql.includes("FROM players p")) {
      return [
        { id: 1, icon_key: null, group_id: 1 },
        { id: 2, icon_key: null, group_id: 1 },
      ];
    }
    if (sql.includes("FROM rounds WHERE tournament_id")) {
      return [{
        id: 11,
        round_number: 1,
        play_type_snapshot: "single",
        measurement_snapshot: "score",
        winning_method_snapshot: "highest",
        target_score: null,
        type_settings_snapshot_json: "{}",
        round_settings_json: "{}",
        status: "active",
      }];
    }
    if (sql.includes("FROM round_group_status")) {
      return [{ round_id: 11, group_id: 1, status: "confirmed" }];
    }
    if (sql.includes("FROM group_teams gt")) {
      return [
        { group_id: 1, team_id: 101, player_id: 1, is_dummy: 0 },
        { group_id: 1, team_id: 102, player_id: 2, is_dummy: 0 },
      ];
    }
    if (sql.includes("FROM results WHERE tournament_id")) {
      return [
        {
          round_id: 11,
          group_id: 1,
          result_kind: "player",
          player_id: 1,
          team_id: null,
          raw_score: 2_000_000,
          raw_time_ms: null,
          is_failure: 0,
        },
        {
          round_id: 11,
          group_id: 1,
          result_kind: "player",
          player_id: 2,
          team_id: null,
          raw_score: 1_000_000,
          raw_time_ms: null,
          is_failure: 0,
        },
      ];
    }
    if (sql.includes("FROM joker_allocations")) return [];
    if (sql.includes("FROM player_actions")) return [...this.actions];
    if (sql.includes("SELECT DISTINCT player_id FROM comments")) {
      return this.commentPlayerIdColumn && this.commentPosted ? [{ player_id: 1 }] : [];
    }
    if (sql.includes("FROM push_subscriptions")) return [];
    if (sql.includes("FROM player_achievements WHERE")) {
      return this.unlocks.map(({ player_id, achievement_key }) => ({
        player_id,
        achievement_key,
      }));
    }
    if (sql.includes("FROM player_achievements pa")) {
      return this.unlocks.map((unlock) => ({
        achievement_key: unlock.achievement_key,
        earned_at: unlock.earned_at,
        round_number: unlock.round_id === 11 ? 1 : null,
      }));
    }
    return [];
  }

  first(sql: string, values: readonly unknown[]): unknown {
    if (sql.includes("FROM tournaments WHERE singleton_key")) {
      return {
        id: 1,
        status: "published",
        joker_allocation_open: 1,
        max_jokers_per_player: 2,
        comments_enabled: 1,
      };
    }
    if (sql.includes("FROM tournaments WHERE id")) {
      return { id: 1, status: "published", max_jokers_per_player: 2 };
    }
    if (sql.includes("FROM players WHERE tournament_id")) {
      return values[0] === 1 && values[1] === 1 ? { id: 1 } : null;
    }
    if (sql.includes("INSERT INTO comments")) {
      this.commentPosted = true;
      this.commentInsertSql = sql;
      return { id: 91 };
    }
    return null;
  }

  run(sql: string, values: readonly unknown[]): void {
    if (!sql.includes("INSERT OR IGNORE INTO player_actions")) return;
    const [playerId, , action] = values as [number, number, string, string];
    if (!this.actions.some((row) => row.player_id === playerId && row.action === action)) {
      this.actions.push({ player_id: playerId, action });
    }
  }
}

describe("achievement persistence", () => {
  it("recomputes confirmed results and inserts only permanent unlock rows", async () => {
    const db = new FixtureDatabase();
    const now = "2026-12-02T20:00:00.000Z";
    const unlocks = await recomputeAndPersistAchievements(db, 1, now);

    expect(unlocks).toContainEqual({
      playerId: 1,
      key: "champion",
      triggeringRoundNumber: 1,
    });
    expect(unlocks).toContainEqual({
      playerId: 2,
      key: "millionaire",
      triggeringRoundNumber: 1,
    });
    expect(db.unlocks).toContainEqual({
      player_id: 1,
      achievement_key: "champion",
      round_id: 11,
      earned_at: now,
    });
    expect(db.batchedStatements.every((statement) =>
      statement.sql.includes("INSERT OR IGNORE INTO player_achievements"),
    )).toBe(true);
  });

  it("records claimed/theme actions and marks achievements-page GETs as viewed", async () => {
    const db = new FixtureDatabase();
    for (const action of ["claimed", "theme"] as const) {
      const response = await gameplayRoutes.request(
        "http://localhost/api/players/1/actions",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        },
        { tournament: db },
      );
      expect(response.status).toBe(200);
      expect(db.actions).toContainEqual({ player_id: 1, action });
    }

    const page = await gameplayRoutes.request(
      "http://localhost/api/players/1/achievements",
      { method: "GET" },
      { tournament: db },
    );
    const payload = await page.json() as {
      catalogue: readonly unknown[];
      unlocked: readonly { key: string; earnedAt: string }[];
    };
    expect(payload.catalogue).toHaveLength(34);
    expect(db.actions).toContainEqual({ player_id: 1, action: "viewed" });
    expect(payload.unlocked).toContainEqual(expect.objectContaining({
      key: "curious",
      earnedAt: expect.any(String),
      roundNumber: null,
    }));
  });

  it("attributes comments when the column exists and safely falls back when absent", async () => {
    for (const hasPlayerIdColumn of [true, false]) {
      const db = new FixtureDatabase();
      db.commentPlayerIdColumn = hasPlayerIdColumn;
      const response = await gameplayRoutes.request(
        "http://localhost/api/comments",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ body: "Nice game", playerId: 1 }),
        },
        { tournament: db },
      );
      expect(response.status).toBe(201);
      expect(db.commentInsertSql.includes("player_id")).toBe(hasPlayerIdColumn);
      expect(db.unlocks).toContainEqual(expect.objectContaining({
        player_id: 1,
        achievement_key: "chatterbox",
      }));
    }
  });
});
