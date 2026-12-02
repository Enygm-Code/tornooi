CREATE TABLE app_config (
  config_key   TEXT PRIMARY KEY,
  config_value TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE comments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  body          TEXT NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 255),
  -- SHA-256 of the poster's IP address, only used to limit posting frequency (never shown).
  client_hash   TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE "game_types" (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  name                 TEXT NOT NULL,
  short_description    TEXT NOT NULL,
  -- rule_kind selects the typed settings schema + player instructions (see shared/gameTypes.ts)
  rule_kind            TEXT NOT NULL CHECK (rule_kind IN (
    'one_ball','one_minute','start_multiball','start_mission','duo_blindfolded',
    'duo_one_ball_each','duo_one_flipper_each','duo_switch','limited_flips','one_handed',
    'rush_to_target','dead_flipper','closest_to_target','lowest_score','custom')),
  is_active            INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  play_type            TEXT NOT NULL CHECK (play_type IN ('single','duo')),
  table_game_setup     TEXT NOT NULL CHECK (table_game_setup IN ('one_player','two_player','four_player')),
  measurement          TEXT NOT NULL CHECK (measurement IN ('score','time')),
  winning_method       TEXT NOT NULL CHECK (winning_method IN ('highest','lowest','closest')),
  extra_ball_default   TEXT NOT NULL CHECK (extra_ball_default IN ('play','dont_play','just_plunge')),
  settings_json        TEXT NOT NULL DEFAULT '{}',  -- type-specific defaults, validated server-side
  created_at           TEXT NOT NULL,
  updated_at           TEXT,
  short_description_nl TEXT NOT NULL DEFAULT ''
);

CREATE TABLE group_confirmations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id   INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_id        INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id        INTEGER NOT NULL REFERENCES tournament_groups(id) ON DELETE CASCADE,
  confirmed_at    TEXT NOT NULL,
  UNIQUE(round_id, group_id)
);

CREATE TABLE group_teams (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  group_id      INTEGER NOT NULL REFERENCES tournament_groups(id) ON DELETE CASCADE,
  team_id       INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  UNIQUE(group_id, team_id),
  UNIQUE(tournament_id, team_id)
);

CREATE TABLE joker_allocations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_id      INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id       INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  assigned_at   TEXT NOT NULL,
  UNIQUE(round_id, player_id)
);

CREATE TABLE login_attempts (
  client_key    TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_start  TEXT NOT NULL
);

CREATE TABLE players (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name          TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE results (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_id      INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id      INTEGER NOT NULL REFERENCES tournament_groups(id) ON DELETE CASCADE,
  team_id       INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  player_id     INTEGER REFERENCES players(id) ON DELETE CASCADE,
  result_kind   TEXT NOT NULL CHECK (result_kind IN ('player','team')),
  raw_score     INTEGER,
  raw_time_ms   INTEGER,
  is_failure    INTEGER NOT NULL DEFAULT 0 CHECK (is_failure IN (0,1)),  -- timed type "Not achieved" (= time cap)
  notes         TEXT,
  entered_at    TEXT NOT NULL,
  updated_at    TEXT,
  CHECK ((result_kind = 'player' AND player_id IS NOT NULL AND team_id IS NULL)
      OR (result_kind = 'team'   AND team_id IS NOT NULL   AND player_id IS NULL)),
  CHECK (raw_score IS NULL OR raw_score >= 0),
  CHECK (raw_time_ms IS NULL OR raw_time_ms >= 0),
  CHECK (raw_score IS NULL OR raw_time_ms IS NULL),
  UNIQUE(round_id, player_id),
  UNIQUE(round_id, team_id)
);

CREATE TABLE round_group_status (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id      INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_id           INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id           INTEGER NOT NULL REFERENCES tournament_groups(id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'not_started'
                       CHECK (status IN ('not_started','in_progress','confirmed','cancelled')),
  playing_order_json TEXT NOT NULL DEFAULT '[]',
  order_seed         INTEGER NOT NULL DEFAULT 0,
  confirmed_at       TEXT,
  updated_at         TEXT,
  UNIQUE(round_id, group_id)
);

CREATE TABLE rounds (
  id                             INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id                  INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_number                   INTEGER NOT NULL,
  game_type_id                   INTEGER REFERENCES game_types(id) ON DELETE SET NULL,
  game_type_name_snapshot        TEXT NOT NULL,
  game_type_description_snapshot TEXT NOT NULL,
  rule_kind_snapshot             TEXT NOT NULL,
  table_id                       INTEGER REFERENCES tables_library(id) ON DELETE SET NULL,
  table_name_snapshot            TEXT NOT NULL,
  play_type_snapshot             TEXT NOT NULL CHECK (play_type_snapshot IN ('single','duo')),
  table_game_setup_snapshot      TEXT NOT NULL CHECK (table_game_setup_snapshot IN
    ('one_player','two_player','four_player')),
  measurement_snapshot           TEXT NOT NULL CHECK (measurement_snapshot IN ('score','time')),
  winning_method_snapshot        TEXT NOT NULL CHECK (winning_method_snapshot IN ('highest','lowest','closest')),
  extra_ball_rule                TEXT NOT NULL CHECK (extra_ball_rule IN ('play','dont_play','just_plunge')),
  target_score                   INTEGER CHECK (target_score IS NULL OR target_score >= 0),
  type_settings_snapshot_json    TEXT NOT NULL DEFAULT '{}',
  round_settings_json            TEXT NOT NULL DEFAULT '{}',
  notes                          TEXT NOT NULL DEFAULT '',
  joker_eligible                 INTEGER NOT NULL DEFAULT 1 CHECK (joker_eligible IN (0,1)),
  status                         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  created_at                     TEXT NOT NULL,
  updated_at                     TEXT,
  game_type_description_nl_snapshot TEXT NOT NULL DEFAULT '',
  UNIQUE(tournament_id, round_number)
);

CREATE TABLE score_corrections (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_id      INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id      INTEGER NOT NULL REFERENCES tournament_groups(id) ON DELETE CASCADE,
  description   TEXT NOT NULL,
  before_json   TEXT NOT NULL,
  after_json    TEXT NOT NULL,
  corrected_at  TEXT NOT NULL
);

CREATE TABLE tables_library (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name  TEXT NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT
);

CREATE TABLE team_members (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  team_id       INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  member_slot   INTEGER NOT NULL CHECK (member_slot IN (1,2)),
  UNIQUE(team_id, member_slot),
  UNIQUE(tournament_id, player_id),
  UNIQUE(team_id, player_id)
);

CREATE TABLE teams (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  team_name     TEXT NOT NULL CHECK (length(trim(team_name)) > 0),
  color_hex     TEXT NOT NULL DEFAULT '#64748b',
  icon_key      TEXT NOT NULL DEFAULT 'pinball',
  is_dummy      INTEGER NOT NULL DEFAULT 0 CHECK (is_dummy IN (0,1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE tournament_groups (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  group_name    TEXT NOT NULL CHECK (length(trim(group_name)) > 0),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT
);

CREATE TABLE tournament_settings (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id        INTEGER NOT NULL UNIQUE REFERENCES tournaments(id) ON DELETE CASCADE,
  player_theme_default TEXT NOT NULL DEFAULT 'the_zone',
  tv_theme             TEXT NOT NULL DEFAULT 'the_zone',
  settings_json        TEXT NOT NULL DEFAULT '{}',
  updated_at           TEXT
);

CREATE TABLE tournaments (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  singleton_key         TEXT NOT NULL UNIQUE CHECK (singleton_key = 'active'),
  name                  TEXT NOT NULL,
  icon_key              TEXT NOT NULL DEFAULT 'pinball',
  status                TEXT NOT NULL CHECK (status IN ('draft','published')),
  joker_allocation_open INTEGER NOT NULL DEFAULT 0 CHECK (joker_allocation_open IN (0,1)),
  max_jokers_per_player INTEGER NOT NULL DEFAULT 2 CHECK (max_jokers_per_player BETWEEN 0 AND 10),
  next_round_number     INTEGER NOT NULL DEFAULT 1 CHECK (next_round_number >= 1),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  published_at          TEXT,
  comments_enabled      INTEGER NOT NULL DEFAULT 1 CHECK (comments_enabled IN (0,1))
);

CREATE INDEX idx_comments_client_created     ON comments(client_hash, created_at);
CREATE INDEX idx_comments_tournament_created ON comments(tournament_id, created_at);
CREATE UNIQUE INDEX idx_game_types_name_unique ON game_types(lower(name));
CREATE INDEX idx_group_conf_tournament     ON group_confirmations(tournament_id);
CREATE INDEX idx_group_confirmations_group ON group_confirmations(group_id);
CREATE INDEX idx_group_teams_team          ON group_teams(team_id);
CREATE UNIQUE INDEX idx_groups_name_unique ON tournament_groups(tournament_id, lower(group_name));
CREATE INDEX idx_groups_tournament_sort    ON tournament_groups(tournament_id, sort_order);
CREATE INDEX idx_jokers_player             ON joker_allocations(player_id);
CREATE INDEX idx_jokers_team_round         ON joker_allocations(team_id, round_id);
CREATE INDEX idx_jokers_tournament_target  ON joker_allocations(tournament_id, player_id, team_id);
CREATE UNIQUE INDEX idx_one_dummy_team_per_tournament ON teams(tournament_id) WHERE is_dummy = 1;
CREATE UNIQUE INDEX idx_players_name_unique ON players(tournament_id, lower(trim(name)));
CREATE INDEX idx_players_tournament        ON players(tournament_id);
CREATE INDEX idx_results_group             ON results(group_id);
CREATE INDEX idx_results_player            ON results(player_id);
CREATE INDEX idx_results_round_group       ON results(round_id, group_id);
CREATE INDEX idx_results_team              ON results(team_id);
CREATE INDEX idx_results_tournament        ON results(tournament_id);
CREATE INDEX idx_round_group_group         ON round_group_status(group_id);
CREATE INDEX idx_round_group_round_status  ON round_group_status(round_id, status);
CREATE INDEX idx_round_group_tournament    ON round_group_status(tournament_id);
CREATE INDEX idx_rounds_game_type          ON rounds(game_type_id);
CREATE INDEX idx_rounds_table              ON rounds(table_id);
CREATE INDEX idx_score_corr_tournament     ON score_corrections(tournament_id);
CREATE INDEX idx_score_corrections_group   ON score_corrections(group_id);
CREATE INDEX idx_score_corrections_round   ON score_corrections(round_id);
CREATE UNIQUE INDEX idx_tables_library_name_unique ON tables_library(lower(table_name));
CREATE INDEX idx_team_members_player       ON team_members(player_id);
CREATE UNIQUE INDEX idx_teams_name_unique ON teams(tournament_id, lower(team_name));
CREATE INDEX idx_teams_tournament          ON teams(tournament_id);

-- ===== Added by later migrations (already applied remotely) =====
-- Migration 0009: every player can choose a personal icon on their profile page (honour system, like Jokers).
-- NULL = no icon chosen yet (the team icon is shown instead where an icon is needed).
ALTER TABLE players ADD COLUMN icon_key TEXT;
-- Migration 0010: Web Push notifications ("your next round is free").
-- No existing data changes. The VAPID key pair is generated on first use and stored in app_config (like the
-- session-signing key), so no new secret is needed.
-- One row per device (browser push subscription). A device that switches to another player name re-points its
-- endpoint (upsert on endpoint). Removed with the tournament or the player; also when the push service answers
-- 404/410.
CREATE TABLE push_subscriptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  endpoint      TEXT NOT NULL UNIQUE,
  p256dh        TEXT NOT NULL,
  auth          TEXT NOT NULL,
  lang          TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en','nl')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_player ON push_subscriptions(player_id);
-- Groups that were told "all machines are busy": re-evaluated (oldest first) after every later confirmation and
-- notified as soon as a round frees up.
CREATE TABLE push_waiting_groups (
  group_id      INTEGER PRIMARY KEY REFERENCES tournament_groups(id) ON DELETE CASCADE,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  waiting_since TEXT NOT NULL
);
-- Migration 0011: achievements.
-- No existing data changes. Old comments keep player_id NULL (they stay anonymous and do not count for Chatterbox).
-- Comments are still shown anonymously; the author picked in "who are you" is stored only for the Chatterbox
-- achievement.
ALTER TABLE comments ADD COLUMN player_id INTEGER REFERENCES players(id) ON DELETE SET NULL;
-- One-off player actions that unlock an achievement: 'claimed' (picked themselves in "who are you"), 'theme'
-- (changed the app theme).
CREATE TABLE player_actions (
  player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  action        TEXT NOT NULL CHECK (action IN ('claimed','theme')),
  created_at    TEXT NOT NULL,
  PRIMARY KEY (player_id, action)
);
-- Unlocked achievements. Permanent: rows are only added, never removed by the rules (only with the player/tournament).
CREATE TABLE player_achievements (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id   INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id       INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  achievement_key TEXT NOT NULL,
  round_id        INTEGER REFERENCES rounds(id) ON DELETE SET NULL,
  earned_at       TEXT NOT NULL,
  UNIQUE (player_id, achievement_key)
);
CREATE INDEX idx_player_achievements_tournament ON player_achievements(tournament_id, earned_at);
-- Migration 0012: achievements change round (v10).
-- - player_actions accepts 'viewed' (opened the Achievements page → "Curious"). SQLite cannot change a CHECK
--   constraint, so the table is rebuilt (no other table references it).
-- - "Jack of all trades" is removed: its stored unlocks are deleted.
CREATE TABLE player_actions_new (
  player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  action        TEXT NOT NULL CHECK (action IN ('claimed','theme','viewed')),
  created_at    TEXT NOT NULL,
  PRIMARY KEY (player_id, action)
);
INSERT INTO player_actions_new (player_id, tournament_id, action, created_at)
  SELECT player_id, tournament_id, action, created_at FROM player_actions;
DROP TABLE player_actions;
ALTER TABLE player_actions_new RENAME TO player_actions;
DELETE FROM player_achievements WHERE achievement_key = 'jack_of_all_trades';
