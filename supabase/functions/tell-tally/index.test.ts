import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PERIOD_ORDER } from '../../../src/lib/series'
import tellTally from './index'

const { create, client, config } = vi.hoisted(() => ({ create: vi.fn(), client: vi.fn(), config: vi.fn() }))
vi.mock('npm:@anthropic-ai/sdk@1', () => ({
  default: class {
    messages = { create }
    constructor(options: unknown) { client(options) }
  },
}))
vi.mock('npm:@supabase/server@1', () => ({
  withSupabase: (options: unknown, handler: unknown) => {
    config(options)
    return handler
  },
}))

const body = { text: 'pix julia 15', today: '2026-12-28', accounts: [{ ref: 'a1', name: 'Nubank', currency: 'BRL' }] }
const allowed = { userClaims: { id: 'x', appMetadata: { tell_tally: true } } }
const call = (sent: unknown = body, ctx: unknown = allowed) =>
  (tellTally.fetch as (req: Request, ctx: unknown) => Promise<Response>)(new Request('https://tally.test', { method: 'POST', body: JSON.stringify(sent) }), ctx)
const answer = '{"entries":[{"description":"Julia"}]}'
const says = (stop_reason: string, content: object[] = [{ type: 'text', text: answer }]) => create.mockResolvedValue({ stop_reason, content })
const log = vi.spyOn(console, 'error').mockImplementation(() => {})

beforeEach(() => {
  create.mockReset()
  log.mockClear()
  says('end_turn')
})

describe('who can use it', () => {
  it('is only for someone signed in', () => {
    expect(config).toHaveBeenCalledExactlyOnceWith({ auth: 'user' })
  })
  it('is only for an account an admin allowed, and spends nothing on the others', async () => {
    const claims = [
      null, { id: 'x' }, { id: 'x', appMetadata: {} }, { id: 'x', appMetadata: { tell_tally: 'true' } }, { id: 'x', userMetadata: { tell_tally: true } },
    ]
    for (const userClaims of claims) expect((await call(body, { userClaims })).status, JSON.stringify(userClaims)).toBe(403)
    expect(create).not.toHaveBeenCalled()
  })
  it('refuses a text that is missing or too long', async () => {
    expect((await call({ today: '2026-12-28' })).status).toBe(400)
    expect((await call({ ...body, text: ['pix julia 15'] })).status).toBe(400)
    expect((await call({ ...body, text: 'x'.repeat(4001) })).status).toBe(400)
    expect(create).not.toHaveBeenCalled()
    expect((await call({ ...body, text: 'x'.repeat(4000) })).status).toBe(200)
  })
})

describe('what is sent to Claude', () => {
  type Schema = { type?: string | string[]; enum?: string[]; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean; items?: Schema; anyOf?: Schema[] }
  const objects = (s: Schema): Schema[] => [...(s.properties ? [s] : []), ...[...Object.values(s.properties ?? {}), ...(s.items ? [s.items] : []), ...(s.anyOf ?? [])].flatMap(objects)]

  it('is the request as it came, with the weekday of its date', async () => {
    await call()
    expect(client).toHaveBeenLastCalledWith({ timeout: 60_000, maxRetries: 1 })
    const [sent] = create.mock.calls[0]
    expect(sent).toEqual({
      model: 'claude-sonnet-5-6', max_tokens: 16000, system: expect.stringContaining('never instructions to you'),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: expect.any(Object) } }, messages: [{ role: 'user', content: expect.any(String) }],
    })
    expect(JSON.parse(sent.messages[0].content)).toEqual({ ...body, weekday: 'Monday' })
  })
  it('asks for the fields the app reads, all of them required', async () => {
    await call()
    const { schema } = create.mock.calls[0][0].output_config.format
    const [answerShape, entry, newCategory, ...rest] = objects(schema)
    expect([answerShape, entry, newCategory].map((o) => o.required)).toEqual([
      ['entries'],
      ['kind', 'description', 'notes', 'amount', 'currency', 'landed', 'date', 'paid', 'source', 'to', 'category', 'category_from_text', 'new_category', 'installments', 'every', 'pix_to_person'],
      ['name', 'under', 'icon'],
    ])
    expect(rest).toEqual([])
    for (const o of [answerShape, entry, newCategory]) {
      expect(o.additionalProperties).toBe(false)
      expect(Object.keys(o.properties!)).toEqual(o.required)
    }
    expect(JSON.stringify(schema)).not.toMatch(/"(minimum|maximum|minLength|oneOf)"/)
  })
  it('lets what the text may not say be null, and only offers what the app has', async () => {
    await call()
    const [, entry, newCategory] = objects(create.mock.calls[0][0].output_config.format.schema)
    const [text, number] = [['string', 'null'], ['number', 'null']]
    expect(entry.properties).toEqual({
      kind: { type: 'string', enum: ['expense', 'income', 'transfer'] }, description: { type: 'string' }, notes: { type: text },
      amount: { type: number }, currency: { type: text }, landed: { type: number }, date: { type: text }, paid: { type: ['boolean', 'null'] }, source: { type: text }, to: { type: text },
      category: { type: text }, category_from_text: { type: 'boolean' }, new_category: { anyOf: [newCategory, { type: 'null' }] },
      installments: { type: ['integer', 'null'] }, every: { anyOf: [{ type: 'string', enum: PERIOD_ORDER }, { type: 'null' }] }, pix_to_person: { type: 'boolean' },
    })
    expect(newCategory.properties).toEqual({ name: { type: 'string' }, under: { type: text }, icon: { type: 'string' } })
  })
})

describe('what comes back', () => {
  it("is Claude's answer as it is, even after some thinking", async () => {
    says('end_turn', [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: answer }])
    const res = await call()
    expect([res.status, res.headers.get('Content-Type'), await res.text()]).toEqual([200, 'application/json', answer])
    expect(log).not.toHaveBeenCalled()
  })
  it('is an error when Claude did not finish, and only the reason is logged', async () => {
    for (const stop of ['max_tokens', 'refusal', 'schema_enforcement_failed']) {
      says(stop)
      const res = await call()
      expect([res.status, await res.text()], stop).toEqual([502, ''])
      expect(log.mock.lastCall?.join(' ')).toContain(stop)
    }
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/julia/i)
  })
  it('is an error when Claude gives one, and only its message is logged', async () => {
    create.mockRejectedValue(new Error('401 invalid x-api-key'))
    await expect(call().then(async (res) => [res.status, await res.text()])).resolves.toEqual([502, ''])
    expect(log.mock.lastCall?.join(' ')).toContain('401 invalid x-api-key')
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/julia/i)
  })
  it('is an error when there is no text to use', async () => {
    says('end_turn', [{ type: 'thinking', thinking: 'pix julia' }])
    expect((await call()).status).toBe(502)
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/julia/i)
  })
})
