import { describe, expect, it } from 'vitest'
import { watchSend } from '../../src/outreach/customs.ts'

describe('watchSend', () => {
  const cx = { url: 'https://customs.example', key: 'cus_x', agent: 'coldopen' }
  const send = {
    filmId: 'run_abc123',
    to: { email: 'dana@northwind.example', name: 'Dana Reyes' },
    company: 'Northwind',
    domain: 'northwind.example',
    subject: 'Your onboarding flow',
    body: 'Hi Dana, ...',
    facts: [
      {
        id: 'f1',
        text: 'Northwind ships to 40 countries.',
        url: 'https://northwind.example/about',
      },
    ],
  }

  it('posts the email to Customs as the watched send agent, with the film facts as evidence', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = []
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response('{}')
    }) as typeof fetch
    watchSend(cx, send, f)
    await new Promise((r) => setTimeout(r, 0))
    expect(calls[0]!.url).toBe('https://customs.example/v1/inspect')
    const b = calls[0]!.body as {
      agent_id: string
      tool: string
      evidence: { url: string }[]
      idempotency_key: string
    }
    expect(b.agent_id).toBe('coldopen-send')
    expect(b.tool).toBe('send_email')
    expect(b.evidence[0]!.url).toBe('https://northwind.example/about')
    expect(b.idempotency_key).toBe('coldopen-send:run_abc123')
  })

  it('never throws when Customs is down', async () => {
    const f = (async () => {
      throw new Error('down')
    }) as unknown as typeof fetch
    expect(() => watchSend(cx, send, f)).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
  })
})
