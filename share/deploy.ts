/**
 * Deploys the share worker:  pnpm share:deploy
 *
 * Adds anything newer versions of coldopen expect to an existing share/wrangler.toml first
 * (the daily cleanup schedule, and R2 for videos when it's switched on), so an older setup keeps
 * working without re-running share:setup. An older 10-minute keep-awake schedule becomes the daily
 * one: share pages are served from Cloudflare and never wait for the hosted app.
 */
import { spawnSync } from 'node:child_process'
import { closeSync, ftruncateSync, openSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { ensureR2 } from './r2.ts'

const dir = import.meta.dirname
const toml = join(dir, 'wrangler.toml')
// one open file for the read and any rewrite, so nothing can swap the file in between
let fd: number
try {
  fd = openSync(toml, 'r+')
} catch {
  console.error('No share/wrangler.toml yet. Run `pnpm share:setup` first.')
  process.exit(1)
}
const rewrite = (next: string) => {
  ftruncateSync(fd, 0)
  writeSync(fd, next, 0)
}
const DAILY = 'crons = ["0 4 * * *"]'
const OLD_KEEP_AWAKE = 'crons = ["*/10 * * * *"]'
const text = readFileSync(fd, 'utf8')
if (!/^\[triggers\]/m.test(text)) {
  rewrite(
    `${text.trimEnd()}\n\n# once a day at 04:00 UTC: delete expired files\n[triggers]\n${DAILY}\n`,
  )
  console.log('Added the daily cleanup schedule to share/wrangler.toml')
} else if (text.includes(OLD_KEEP_AWAKE)) {
  rewrite(
    text
      .replace(
        /^# every 10 minutes: visit the hosted app.*$/m,
        '# once a day at 04:00 UTC: delete expired files',
      )
      .replace(OLD_KEEP_AWAKE, DAILY),
  )
  console.log('share/wrangler.toml: the 10-minute keep-awake ping is now the daily cleanup only')
}
closeSync(fd)
ensureR2(dir)
// views recorded before button clicks were counted: add the column (once; already there is fine)
const col = spawnSync(
  'npx',
  [
    '--yes',
    'wrangler@4.149.0',
    'd1',
    'execute',
    'coldopen-views',
    '--remote',
    '--yes',
    '--command',
    'alter table film_views add column clicked integer not null default 0',
  ],
  { cwd: dir, encoding: 'utf8' },
)
if (col.status === 0) console.log('Views now count clicks on the button under each film')
else if (!/duplicate column/i.test(`${col.stdout}${col.stderr}`))
  console.warn(
    [
      "Couldn't add the clicked column to the views database. Views still count; clicks on the",
      'button under each film will count once you run this from the share folder:',
      '  npx wrangler d1 execute coldopen-views --remote --command "alter table film_views add column clicked integer not null default 0"',
      'If it says "not authorized", run `npx wrangler login` first.',
    ].join('\n'),
  )
const r = spawnSync('npx', ['--yes', 'wrangler@4.149.0', 'deploy'], { cwd: dir, stdio: 'inherit' })
process.exit(r.status ?? 1)
