// Loads the whole current tournament in ONE D1 batch (no N+1 queries) and maps it
// to the shared StateSnapshot read model.
import { computeAll } from '../shared/compute'
import {
  DEFAULT_TV_CONFIG,
  isThemeKey,
  parseCeremony,
  parseTvConfig,
  type AdminInfo,
  type GroupStatus,
  type PasswordSource,
  type SettingsInfo,
  type StateSnapshot,
} from '../shared/model'
import type { D1Database, Env } from './types'

interface TournamentRow {
  id: number
  name: string
  icon_key: string
  status: 'draft' | 'published'
  joker_allocation_open: number
  max_jokers_per_player: number
  next_round_number: number
  comments_enabled: number
  created_at: string
  published_at: string | null
}

export function parseJsonObject(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {}
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function parseIdList(value: string | null | undefined): number[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((v): v is number => Number.isSafeInteger(v)) : []
  } catch {
    return []
  }
}

export const DEFAULT_SETTINGS_INFO: SettingsInfo = {
  playerThemeDefault: 'the_zone',
  tvTheme: 'the_zone',
  tv: DEFAULT_TV_CONFIG,
  ceremony: null,
}

export interface LoadOptions {
  /** Include draft tournaments, all comments and admin info. */
  admin: boolean
  env?: Pick<Env, 'EVENT_PASSWORD' | 'ADMIN_PASSWORD'>
}

const T = `(SELECT id FROM tournaments WHERE singleton_key = 'active')`

/** One batch: every row of the active tournament plus the libraries and config. */
export async function loadSnapshot(db: D1Database, options: LoadOptions): Promise<StateSnapshot> {
  const q = (sql: string) => db.prepare(sql)
  const results = await db.batch([
    q(`SELECT id, name, icon_key, status, joker_allocation_open, max_jokers_per_player,
              next_round_number, comments_enabled, created_at, published_at
         FROM tournaments WHERE singleton_key = 'active' LIMIT 1`),
    q(`SELECT player_theme_default, tv_theme, settings_json FROM tournament_settings WHERE tournament_id = ${T}`),
    q(`SELECT id, name, icon_key FROM players WHERE tournament_id = ${T} ORDER BY name COLLATE NOCASE, id`),
    q(`SELECT id, team_name, color_hex, icon_key, is_dummy FROM teams
        WHERE tournament_id = ${T} ORDER BY is_dummy, team_name COLLATE NOCASE, id`),
    q(`SELECT team_id, player_id FROM team_members WHERE tournament_id = ${T} ORDER BY team_id, member_slot`),
    q(`SELECT id, group_name, sort_order FROM tournament_groups WHERE tournament_id = ${T} ORDER BY sort_order, id`),
    q(`SELECT group_id, team_id FROM group_teams WHERE tournament_id = ${T} ORDER BY group_id, sort_order, id`),
    q(`SELECT id, round_number, game_type_id, game_type_name_snapshot, game_type_description_snapshot,
              game_type_description_nl_snapshot, rule_kind_snapshot, table_id, table_name_snapshot,
              play_type_snapshot, table_game_setup_snapshot, measurement_snapshot, winning_method_snapshot,
              extra_ball_rule, target_score, type_settings_snapshot_json, round_settings_json, notes,
              joker_eligible, status, created_at
         FROM rounds WHERE tournament_id = ${T} ORDER BY round_number, id`),
    q(`SELECT round_id, group_id, status, playing_order_json, order_seed, confirmed_at
         FROM round_group_status WHERE tournament_id = ${T}`),
    q(`SELECT round_id, group_id, result_kind, player_id, team_id, raw_score, raw_time_ms, is_failure, notes
         FROM results WHERE tournament_id = ${T} ORDER BY round_id, group_id, id`),
    q(`SELECT round_id, player_id, team_id, assigned_at FROM joker_allocations
        WHERE tournament_id = ${T} ORDER BY assigned_at, id`),
    q(`SELECT id, body, created_at FROM comments WHERE tournament_id = ${T}
        ORDER BY created_at DESC, id DESC LIMIT 300`),
    q(`SELECT player_id, achievement_key, round_id, earned_at FROM player_achievements
        WHERE tournament_id = ${T} ORDER BY earned_at, id`),
    q(`SELECT t.id, t.table_name, t.is_active,
              (SELECT COUNT(*) FROM rounds r WHERE r.table_id = t.id) AS used
         FROM tables_library t ORDER BY t.table_name COLLATE NOCASE, t.id`),
    q(`SELECT g.id, g.name, g.short_description, g.short_description_nl, g.rule_kind, g.is_active,
              g.play_type, g.table_game_setup, g.measurement, g.winning_method, g.extra_ball_default,
              g.settings_json, (SELECT COUNT(*) FROM rounds r WHERE r.game_type_id = g.id) AS used
         FROM game_types g ORDER BY g.name COLLATE NOCASE, g.id`),
    q(`SELECT config_key FROM app_config WHERE config_key IN ('event_password_hash','admin_password_hash')`),
  ])
  const rows = <R>(index: number) => (results[index]?.results ?? []) as R[]

  const tournamentRow = rows<TournamentRow>(0)[0] ?? null
  const settingsRow = rows<{ player_theme_default: string; tv_theme: string; settings_json: string }>(1)[0]
  const settingsJson = parseJsonObject(settingsRow?.settings_json)
  const settings: SettingsInfo = settingsRow
    ? {
        playerThemeDefault: isThemeKey(settingsRow.player_theme_default) ? settingsRow.player_theme_default : 'the_zone',
        tvTheme: isThemeKey(settingsRow.tv_theme) ? settingsRow.tv_theme : 'the_zone',
        tv: parseTvConfig(settingsJson.tv),
        ceremony: parseCeremony(settingsJson.ceremony),
      }
    : DEFAULT_SETTINGS_INFO

  const members = rows<{ team_id: number; player_id: number }>(4)
  const groupTeams = rows<{ group_id: number; team_id: number }>(6)

  let admin: AdminInfo | null = null
  if (options.admin) {
    const hashes = new Set(rows<{ config_key: string }>(15).map((r) => r.config_key))
    const source = (kind: 'event' | 'admin', secret: string | undefined): PasswordSource =>
      hashes.has(`${kind}_password_hash`) ? 'hash' : secret ? 'secret' : 'none'
    admin = {
      eventPassword: source('event', options.env?.EVENT_PASSWORD),
      adminPassword: source('admin', options.env?.ADMIN_PASSWORD),
    }
  }

  const snapshot: StateSnapshot = {
    tournament: tournamentRow
      ? {
          id: tournamentRow.id,
          name: tournamentRow.name,
          iconKey: tournamentRow.icon_key,
          status: tournamentRow.status,
          jokerAllocationOpen: Boolean(tournamentRow.joker_allocation_open),
          maxJokersPerPlayer: tournamentRow.max_jokers_per_player,
          nextRoundNumber: tournamentRow.next_round_number,
          commentsEnabled: Boolean(tournamentRow.comments_enabled),
          createdAt: tournamentRow.created_at,
          publishedAt: tournamentRow.published_at,
        }
      : null,
    settings,
    players: rows<{ id: number; name: string; icon_key: string | null }>(2).map((r) => ({
      id: r.id,
      name: r.name,
      iconKey: r.icon_key,
    })),
    teams: rows<{ id: number; team_name: string; color_hex: string; icon_key: string; is_dummy: number }>(3).map(
      (r) => ({
        id: r.id,
        name: r.team_name,
        colorHex: r.color_hex,
        iconKey: r.icon_key,
        isDummy: Boolean(r.is_dummy),
        memberIds: members.filter((m) => m.team_id === r.id).map((m) => m.player_id),
      }),
    ),
    groups: rows<{ id: number; group_name: string; sort_order: number }>(5).map((r) => ({
      id: r.id,
      name: r.group_name,
      sortOrder: r.sort_order,
      teamIds: groupTeams.filter((g) => g.group_id === r.id).map((g) => g.team_id),
    })),
    rounds: rows<{
      id: number
      round_number: number
      game_type_id: number | null
      game_type_name_snapshot: string
      game_type_description_snapshot: string
      game_type_description_nl_snapshot: string
      rule_kind_snapshot: string
      table_id: number | null
      table_name_snapshot: string
      play_type_snapshot: 'single' | 'duo'
      table_game_setup_snapshot: 'one_player' | 'two_player' | 'four_player'
      measurement_snapshot: 'score' | 'time'
      winning_method_snapshot: 'highest' | 'lowest' | 'closest'
      extra_ball_rule: 'play' | 'dont_play' | 'just_plunge'
      target_score: number | null
      type_settings_snapshot_json: string
      round_settings_json: string
      notes: string
      joker_eligible: number
      status: 'active' | 'cancelled'
      created_at: string
    }>(7).map((r) => ({
      id: r.id,
      roundNumber: r.round_number,
      gameTypeId: r.game_type_id,
      gameTypeName: r.game_type_name_snapshot,
      descriptionEn: r.game_type_description_snapshot,
      descriptionNl: r.game_type_description_nl_snapshot ?? '',
      ruleKind: r.rule_kind_snapshot,
      tableId: r.table_id,
      tableName: r.table_name_snapshot,
      playType: r.play_type_snapshot,
      tableGameSetup: r.table_game_setup_snapshot,
      measurement: r.measurement_snapshot,
      winningMethod: r.winning_method_snapshot,
      extraBallRule: r.extra_ball_rule,
      targetScore: r.target_score,
      typeSettings: parseJsonObject(r.type_settings_snapshot_json),
      roundSettings: parseJsonObject(r.round_settings_json),
      notes: r.notes ?? '',
      jokerEligible: Boolean(r.joker_eligible),
      status: r.status,
      createdAt: r.created_at,
    })),
    roundGroups: rows<{
      round_id: number
      group_id: number
      status: GroupStatus
      playing_order_json: string
      order_seed: number
      confirmed_at: string | null
    }>(8).map((r) => ({
      roundId: r.round_id,
      groupId: r.group_id,
      status: r.status,
      playingOrder: parseIdList(r.playing_order_json),
      orderSeed: r.order_seed,
      confirmedAt: r.confirmed_at,
    })),
    results: rows<{
      round_id: number
      group_id: number
      result_kind: 'player' | 'team'
      player_id: number | null
      team_id: number | null
      raw_score: number | null
      raw_time_ms: number | null
      is_failure: number
      notes: string | null
    }>(9).map((r) => ({
      roundId: r.round_id,
      groupId: r.group_id,
      kind: r.result_kind,
      playerId: r.player_id,
      teamId: r.team_id,
      rawScore: r.raw_score,
      rawTimeMs: r.raw_time_ms,
      isFailure: Boolean(r.is_failure),
      notes: r.notes,
    })),
    jokers: rows<{ round_id: number; player_id: number; team_id: number | null; assigned_at: string }>(10).map(
      (r) => ({ roundId: r.round_id, playerId: r.player_id, teamId: r.team_id, assignedAt: r.assigned_at }),
    ),
    commentsEnabled: Boolean(tournamentRow?.comments_enabled),
    comments:
      tournamentRow && (tournamentRow.comments_enabled || options.admin)
        ? rows<{ id: number; body: string; created_at: string }>(11).map((r) => ({
            id: r.id,
            body: r.body,
            createdAt: r.created_at,
          }))
        : [],
    achievements: rows<{ player_id: number; achievement_key: string; round_id: number | null; earned_at: string }>(
      12,
    ).map((r) => ({ playerId: r.player_id, key: r.achievement_key, roundId: r.round_id, earnedAt: r.earned_at })),
    tables: rows<{ id: number; table_name: string; is_active: number; used: number }>(13).map((r) => ({
      id: r.id,
      name: r.table_name,
      isActive: Boolean(r.is_active),
      usedByRounds: r.used,
    })),
    gameTypes: rows<{
      id: number
      name: string
      short_description: string
      short_description_nl: string
      rule_kind: string
      is_active: number
      play_type: 'single' | 'duo'
      table_game_setup: 'one_player' | 'two_player' | 'four_player'
      measurement: 'score' | 'time'
      winning_method: 'highest' | 'lowest' | 'closest'
      extra_ball_default: 'play' | 'dont_play' | 'just_plunge'
      settings_json: string
      used: number
    }>(14).map((r) => ({
      id: r.id,
      name: r.name,
      shortDescription: r.short_description,
      shortDescriptionNl: r.short_description_nl ?? '',
      ruleKind: r.rule_kind,
      isActive: Boolean(r.is_active),
      playType: r.play_type,
      tableGameSetup: r.table_game_setup,
      measurement: r.measurement,
      winningMethod: r.winning_method,
      extraBallDefault: r.extra_ball_default,
      settings: parseJsonObject(r.settings_json),
      usedByRounds: r.used,
    })),
    standings: { allround: [], bestSingle: [], bestTeam: [] },
    admin,
    serverTime: new Date().toISOString(),
  }
  snapshot.standings = computeAll(snapshot).standings
  return snapshot
}

/**
 * What a session may see: a Draft tournament is returned as null to non-admins,
 * but comments are still included (when enabled).
 */
export function visibleSnapshot(snapshot: StateSnapshot, admin: boolean): StateSnapshot {
  if (admin || !snapshot.tournament || snapshot.tournament.status === 'published') {
    return admin ? snapshot : { ...snapshot, admin: null }
  }
  return {
    ...snapshot,
    tournament: null,
    settings: { ...snapshot.settings, ceremony: null },
    players: [],
    teams: [],
    groups: [],
    rounds: [],
    roundGroups: [],
    results: [],
    jokers: [],
    achievements: [],
    standings: { allround: [], bestSingle: [], bestTeam: [] },
    comments: snapshot.comments,
    admin: null,
  }
}
