import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().url().default('postgres://postgres@127.0.0.1:5432/coldopen'),
  API_KEYS: z
    .string()
    .default('')
    .transform((s) =>
      s
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
    ),
  PORT: z.coerce.number().int().default(8080),
  HOST: z.string().default('0.0.0.0'),
  /** public base URL used in share links (e.g. https://films.example.com) */
  PUBLIC_URL: z.string().default('http://localhost:8080'),
  /** Slack or Discord incoming webhook: posted to when someone starts watching a film */
  NOTIFY_WEBHOOK_URL: z.string().url().optional(),
  /** secret mixed into viewer hashes; set it so they can't be recomputed from public data */
  VIEW_SALT: z.string().default('coldopen-views'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),

  /** where films, frames and screenshots are written (shared volume if workers are on several hosts) */
  FILMS_DIR: z.string().default('./films'),

  /** films rendered at once per worker; each holds a Chromium page */
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  /** scenes of one film rendered at once (one Chromium page each); default: CPUs - 1, max 4 */
  RENDER_PAGES: z.coerce.number().int().min(1).max(8).optional(),
  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1000),
  LEASE_MS: z.coerce.number().int().min(1000).default(60_000),
  RUN_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  RETRY_BASE_MS: z.coerce.number().int().positive().default(5_000),
  RETRY_MAX_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 60 * 1000),
  EXECUTION_MODE: z.enum(['durable', 'naive']).default('durable'),

  /** none = deterministic writer (free, no model); openai = any OpenAI-compatible API (Ollama, Groq, OpenAI...) */
  LLM_PROVIDER: z.enum(['none', 'openai']).default('none'),
  LLM_BASE_URL: z.string().default('http://localhost:11434/v1'),
  LLM_MODEL: z.string().default('qwen2.5:7b'),
  LLM_API_KEY: z.string().default('ollama'),
  // optional second model, tried when the first is rate limited or down (e.g. Groq -> local Ollama)
  LLM_FALLBACK_MODEL: z.string().optional(),
  LLM_FALLBACK_BASE_URL: z.string().default('http://localhost:11434/v1'),
  LLM_FALLBACK_API_KEY: z.string().default('ollama'),
  /** Google AI Studio key, for "gemini:..." models in LLM_FALLBACK_MODEL (free tier) */
  GEMINI_API_KEY: z.string().optional(),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),

  /** Slack app (optional): mention the bot with a URL, the film comes back in the thread */
  /** Customs checks each HubSpot contact write before it happens; off unless the key is set */
  CUSTOMS_API_KEY: z.string().optional(),
  CUSTOMS_URL: z.string().url().optional(),
  CUSTOMS_AGENT: z.string().optional(),
  /** sign-in names (comma-separated) whose sent emails are copied to Customs, watch-only; nobody else's are */
  CUSTOMS_WATCH_LOGINS: z.string().optional(),
  SLACK_BOT_TOKEN: z.string().optional(),
  SLACK_SIGNING_SECRET: z.string().optional(),

  /** let the research browser open localhost / private-network URLs. Only for local development. */
  ALLOW_PRIVATE_NETWORKS: z
    .enum(['true', 'false', '1', '0'])
    .default('false')
    .transform((v) => v === 'true' || v === '1'),

  CHAOS_KILL_AFTER_EFFECT: z.coerce.number().min(0).max(1).default(0),

  /**
   * The public, hosted app: visitors try it without an account, sign in with GitHub to keep
   * their work, and daily limits apply. Off (the default) is one team's private install.
   */
  HOSTED: z
    .enum(['true', 'false', '1', '0'])
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
  /** where the privacy page says to send questions (else it points to GitHub issues) */
  CONTACT_EMAIL: z.string().email().optional(),
  /** signs session cookies; required when HOSTED. A long random string. */
  SESSION_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  /** Sign in with Google (an OAuth web client; redirect URI <PUBLIC_URL>/auth/google/callback) */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** a share worker (share/worker.ts): hosted films are stored there, so they outlive restarts */
  SHARE_URL: z.string().url().optional(),
  SHARE_TOKEN: z.string().optional(),
  /**
   * render on GitHub Actions instead of a worker in this process: a token allowed to start
   * workflows (fine-grained, "Contents: read and write" on the repo) and "owner/repo"
   */
  RENDER_DISPATCH_TOKEN: z.string().optional(),
  /** most GitHub Actions renderers to run at once; each renders one film with all its cores */
  RENDER_RUNNERS: z.coerce.number().int().min(1).max(20).default(4),
  RENDER_DISPATCH_REPO: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .optional(),
  /** daily limits in hosted mode */
  ANON_DAILY_FILMS: z.coerce.number().int().min(0).default(1),
  /** GitHub logins with no daily limits on the hosted app (the owner), comma-separated */
  UNLIMITED_GITHUB_USERS: z
    .string()
    .default('')
    .transform((s) =>
      s
        .split(',')
        .map((u) => u.trim().toLowerCase())
        .filter(Boolean),
    ),
  USER_DAILY_FILMS: z.coerce.number().int().min(0).default(5),
  IP_DAILY_FILMS: z.coerce.number().int().min(0).default(8),
  GLOBAL_DAILY_FILMS: z.coerce.number().int().min(0).default(80),
  DAILY_DRAFTS: z.coerce.number().int().min(0).default(6),
  /** "Write it again" on a job seeker's messages: one model call each, counted on its own */
  DAILY_REWRITES: z.coerce.number().int().min(0).default(10),
})

export type Config = z.infer<typeof schema>

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid configuration: ${issues}`)
  }
  const cfg = parsed.data
  if (cfg.HOSTED && (!cfg.SESSION_SECRET || cfg.SESSION_SECRET.length < 32))
    throw new Error('Invalid configuration: HOSTED needs SESSION_SECRET (32+ random characters)')
  return cfg
}
