import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)

if (args.includes('--remote') || args.some((arg) => arg !== '--local') || args.length !== 1) {
  console.error('Refusing to run without the explicit --local flag.')
  console.error('Usage: node scripts/setup-local-db.mjs --local')
  process.exit(1)
}

const wranglerPath = path.join(projectRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const schemaPath = path.join(projectRoot, 'db', 'schema.sql')

if (!existsSync(wranglerPath)) {
  console.error('Wrangler is not installed locally. Install the project dependencies first.')
  process.exit(1)
}

const result = spawnSync(
  process.execPath,
  [wranglerPath, 'd1', 'execute', 'tournament', '--local', '--file', schemaPath],
  { cwd: projectRoot, stdio: 'inherit' },
)

if (result.error) {
  console.error(`Unable to run local D1 setup: ${result.error.message}`)
  process.exit(1)
}

process.exit(result.status ?? 1)
