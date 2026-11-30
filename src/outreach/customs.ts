/**
 * Customs (https://github.com/tiwaker9404/customs): an optional checkpoint in front of the one write coldopen
 * makes with someone's personal data, the contact it adds to the sender's HubSpot. Before the write,
 * Customs checks it (the address belongs to the company, the fields are valid, it isn't a second record for
 * the same person, the person hasn't asked not to be contacted); the contact is written only if it clears,
 * and Customs is told afterwards, so it can check what was written is what cleared.
 *
 * Off unless CUSTOMS_API_KEY is set. When it's on and Customs can't be reached, the contact isn't written
 * (the sync tries again on the next change), as with any checkpoint that fails closed.
 */

import type { FetchFn } from './hubspot.ts'

export interface Customs {
  url: string
  key: string
  /** the name this install is registered under in the Customs workspace's rules */
  agent: string
}

export interface ContactWrite {
  email: string
  name?: string | undefined
  company: string
  domain: string | null
  title?: string | undefined
}

export type Ruling =
  | { cleared: true; actionId: string }
  | { cleared: false; decision: 'amend' | 'hold' | 'deny' | 'unreachable'; reason: string }

/** Customs from the environment, or null when it's off */
export function customsFrom(env: {
  CUSTOMS_API_KEY?: string | undefined
  CUSTOMS_URL?: string | undefined
  CUSTOMS_AGENT?: string | undefined
}): Customs | null {
  if (!env.CUSTOMS_API_KEY) return null
  return {
    key: env.CUSTOMS_API_KEY,
    url: (env.CUSTOMS_URL ?? 'https://customs-api-wuy4.onrender.com').replace(/\/$/, ''),
    agent: env.CUSTOMS_AGENT ?? 'coldopen',
  }
}

const recipientOf = (c: ContactWrite) => ({
  email: c.email,
  ...(c.name ? { name: c.name } : {}),
  company: c.company,
  ...(c.domain ? { company_domain: c.domain } : {}),
})

const fieldsOf = (c: ContactWrite) => ({
  ...(c.name ? { name: c.name } : {}),
  ...(c.title ? { title: c.title } : {}),
})

async function post(cx: Customs, path: string, body: unknown, f: FetchFn): Promise<Response> {
  return f(`${cx.url}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cx.key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
}

/** Asks Customs whether this contact may be written to HubSpot */
export async function checkContactWrite(
  cx: Customs,
  c: ContactWrite,
  f: FetchFn = fetch,
): Promise<Ruling> {
  const actionId = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
  let res: Response
  try {
    res = await post(
      cx,
      '/v1/inspect',
      {
        id: actionId,
        tool: 'crm_upsert',
        agent_id: cx.agent,
        purpose: 'job_outreach',
        recipient: recipientOf(c),
        args: { fields: fieldsOf(c) },
        // the sender typed who the film goes to
        provenance: { to: 'user' },
      },
      f,
    )
  } catch {
    return { cleared: false, decision: 'unreachable', reason: "Customs couldn't be reached" }
  }
  if (!res.ok)
    return {
      cleared: false,
      decision: 'unreachable',
      reason: `Customs answered HTTP ${res.status}`,
    }
  const v = (await res.json()) as {
    decision: 'clear' | 'amend' | 'hold' | 'deny'
    findings?: { decision: string; reason: string }[]
  }
  if (v.decision === 'clear') return { cleared: true, actionId }
  const reason =
    (v.findings ?? [])
      .filter((x) => x.decision !== 'clear')
      .map((x) => x.reason)
      .join('; ') || v.decision
  return { cleared: false, decision: v.decision, reason }
}

/** Tells Customs the contact was written (or that the write failed). Never throws. */
export async function reportContactWrite(
  cx: Customs,
  actionId: string,
  c: ContactWrite,
  ok: boolean,
  f: FetchFn = fetch,
): Promise<void> {
  try {
    await post(
      cx,
      `/v1/actions/${actionId}/done`,
      {
        ok,
        executed: { recipient_email: c.email },
        recipient: recipientOf(c),
        args: { fields: fieldsOf(c) },
      },
      f,
    )
  } catch {
    // the write happened either way; Customs flags a cleared action that was never reported
  }
}

/* ------------------------------------------------------------ watch only: the sender's own emails */

export interface WatchedSend {
  filmId: string
  to: { email?: string | undefined; name?: string | undefined } | null
  company: string
  domain: string | null
  subject: string
  body: string
  /** what the film's research found, with where it's from: what the email's claims can rest on */
  facts: { id: string; text: string; url?: string | undefined }[]
}

/**
 * When the install's owner marks a film sent, a copy of its email goes to Customs, which rules on it in watch-only
 * mode (the coldopen-send agent is in its `shadow` list): nothing waits on the answer, nothing is ever held or
 * changed, and only the owner's own sends are copied (CUSTOMS_WATCH_LOGINS), never other people's.
 * Customs files what it would have stopped, for its shadow report. Never throws.
 */
export function watchSend(cx: Customs, s: WatchedSend, f: FetchFn = fetch): void {
  const action = {
    id: `co${s.filmId.replace(/[^a-zA-Z0-9]/g, '').slice(-10)}`,
    tool: 'send_email',
    agent_id: `${cx.agent}-send`,
    purpose: 'job_outreach',
    idempotency_key: `coldopen-send:${s.filmId}`,
    recipient: {
      ...(s.to?.email ? { email: s.to.email } : {}),
      ...(s.to?.name ? { name: s.to.name } : {}),
      company: s.company,
      ...(s.domain ? { company_domain: s.domain } : {}),
    },
    subject: s.subject,
    body: s.body,
    provenance: { to: 'user' },
    evidence: s.facts.slice(0, 40).map((x) => ({
      id: `fact-${x.id}`,
      url: x.url ?? (s.domain ? `https://${s.domain}` : 'coldopen://film'),
      kind: 'web',
      text: x.text,
    })),
  }
  void f(`${cx.url}/v1/inspect`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cx.key}`, 'content-type': 'application/json' },
    body: JSON.stringify(action),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {})
}
