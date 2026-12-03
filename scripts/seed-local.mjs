// Seeds the LOCAL D1 database with the 14 Game Type templates and a few Tables.
// It never touches the remote database: both libraries already exist there.
// Usage: node scripts/seed-local.mjs --local
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
if (args.length !== 1 || args[0] !== '--local') {
  console.error('Refusing to run without the explicit --local flag.')
  console.error('Usage: node scripts/seed-local.mjs --local')
  process.exit(1)
}

// Node strips the TypeScript types of this dependency-free module.
const { TEMPLATES, DEFAULT_SETTINGS } = await import('../src/shared/gameTypes.ts')

const TABLES = ['Attack from Mars', 'Medieval Madness', 'The Addams Family', 'Twilight Zone', 'Theatre of Magic', 'Monster Bash']

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`
const now = new Date().toISOString()

const statements = [
  // Only seed an empty library so re-running never creates duplicates.
  ...TEMPLATES.map(
    (t) => `INSERT INTO game_types (name, short_description, short_description_nl, rule_kind, is_active, play_type,
      table_game_setup, measurement, winning_method, extra_ball_default, settings_json, created_at, updated_at)
      SELECT ${[
        t.name,
        t.shortDescription,
        t.shortDescriptionNl,
        t.ruleKind,
      ]
        .map(quote)
        .join(', ')}, 1, ${[
        t.playType,
        t.tableGameSetup,
        t.measurement,
        t.winningMethod,
        t.extraBallDefault,
        JSON.stringify(DEFAULT_SETTINGS[t.ruleKind] ?? {}),
        now,
        now,
      ]
        .map(quote)
        .join(', ')}
      WHERE NOT EXISTS (SELECT 1 FROM game_types WHERE name = ${quote(t.name)});`,
  ),
  ...TABLES.map(
    (name) => `INSERT INTO tables_library (table_name, is_active, created_at, updated_at)
      SELECT ${quote(name)}, 1, ${quote(now)}, ${quote(now)}
      WHERE NOT EXISTS (SELECT 1 FROM tables_library WHERE table_name = ${quote(name)});`,
  ),
]

const wranglerPath = path.join(projectRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
if (!existsSync(wranglerPath)) {
  console.error('Wrangler is not installed locally. Install the project dependencies first.')
  process.exit(1)
}
const dir = mkdtempSync(path.join(os.tmpdir(), 'tornooi-seed-'))
const file = path.join(dir, 'seed.sql')
writeFileSync(file, statements.join('\n'))
const result = spawnSync(
  process.execPath,
  [wranglerPath, 'd1', 'execute', 'tournament', '--local', '--file', file],
  { cwd: projectRoot, stdio: 'inherit' },
)
rmSync(dir, { recursive: true, force: true })
process.exit(result.status ?? 1)
