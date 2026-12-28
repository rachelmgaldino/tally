import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createEntries, planEntry, type NewEntry } from './entries'
import type { Card, NewTransaction } from './types'

const { transactionsTable, seriesTable, uploadAttachment } = vi.hoisted(() => ({
  transactionsTable: { insert: vi.fn(), update: vi.fn(), removeMany: vi.fn() },
  seriesTable: { insert: vi.fn(), update: vi.fn(), removeMany: vi.fn() },
  uploadAttachment: vi.fn(),
}))
vi.mock('./api', () => ({ transactionsTable, seriesTable }))
vi.mock('./attachments', () => ({ uploadAttachment, removeAttachments: vi.fn() }))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) })
  // The tables answer like the real ones: a row keeps the id it came with, or gets one.
  let made = 0
  const answer = async (rows: object[]) => rows.map((r) => ({ id: `made-${++made}`, created_at: '', ...r }))
  transactionsTable.insert.mockImplementation(answer)
  seriesTable.insert.mockImplementation(answer)
  transactionsTable.removeMany.mockResolvedValue(undefined)
  seriesTable.removeMany.mockResolvedValue(undefined)
  uploadAttachment.mockImplementation(async (id: string, f: File) => ({ path: `${id}/${f.name}`, name: f.name, size: 1 }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

// Closes on the 3rd and is due on the 10th: a purchase on 20/12 goes on the January bill.
const card: Card = {
  id: 'card', name: 'Nubank', icon: 'bank:nubank', color: '#820ad1', limit_cents: 100000,
  closing_day: 3, due_day: 10, payment_account_id: 'nubank', currency: 'BRL', archived: false, created_at: '',
}
const row = (o: Partial<NewTransaction>): NewTransaction => ({
  kind: 'expense', description: '', amount_cents: 1500, date: '2026-12-28', paid: true, paid_on: '2026-12-28',
  account_id: 'nubank', to_account_id: null, to_amount_cents: null, card_id: null, invoice_month: null, category_id: null, notes: null,
  series_id: null, series_index: null, tag_ids: [], attachments: [], ...o,
})
const entry = (o: Partial<NewTransaction>, repeat: NewEntry['repeat'] = null, files: File[] = []): NewEntry => ({ row: row(o), repeat, files })

const julia = entry({ description: 'Julia' })
const sandelly = entry(
  { description: 'Sandelly', amount_cents: 10000, date: '2026-12-20', paid_on: null, account_id: null, card_id: 'card', invoice_month: '2027-01-01' },
  { kind: 'installment', period: 'monthly', installments: 3 },
)
const rent = entry({ description: 'Rent', amount_cents: 185000 }, { kind: 'fixed', period: 'monthly', installments: 2 })
const receipt = { name: 'receipt.pdf' } as File
const broken = { name: 'broken.pdf' } as File

describe('planEntry', () => {
  it('splits a card purchase over bills in a row, with the remainder on the first', () => {
    const { series, rows } = planEntry(sandelly, [card])
    expect(rows.map((r) => [r.date, r.amount_cents, r.invoice_month, r.series_index])).toEqual([
      ['2026-12-20', 3334, '2027-01-01', 1],
      ['2026-12-20', 3333, '2027-02-01', 2],
      ['2026-12-20', 3333, '2027-03-01', 3],
    ])
    expect(series).toMatchObject({ kind: 'installment', period: 'monthly', start_date: '2026-12-20', installments: 3, generated_count: 3, ended: false })
    expect(rows.every((r) => r.series_id === series!.id)).toBe(true)
  })
  it('keeps the bill the first installment was moved to, and counts from it', () => {
    const { rows } = planEntry({ ...sandelly, row: { ...sandelly.row, invoice_month: '2027-02-01' } }, [card])
    expect(rows.map((r) => r.invoice_month)).toEqual(['2027-02-01', '2027-03-01', '2027-04-01'])
  })
  it('creates a recurring entry through the end of the month a year from now', () => {
    const { series, rows } = planEntry(rent, [card])
    expect(rows).toHaveLength(13)
    expect([rows[0].date, rows[12].date]).toEqual(['2026-12-28', '2027-12-28'])
    expect(rows.map((r) => r.paid)).toEqual([true, ...Array(12).fill(false)])
    expect(series).toMatchObject({ kind: 'fixed', installments: null, generated_count: 13 })
  })
  it('creates the first entry of a recurring one that starts after that', () => {
    for (const date of ['2028-01-01', '2028-03-10']) {
      const { series, rows } = planEntry({ ...rent, row: { ...rent.row, date } }, [card])
      expect([rows.map((r) => r.date), series!.generated_count]).toEqual([[date], 1])
    }
  })
  it('leaves a one-time entry as it is, with no series', () => {
    const { series, rows } = planEntry(julia, [card])
    expect(series).toBeNull()
    expect(rows).toEqual([{ ...julia.row, id: expect.any(String) }])
  })
})

describe('createEntries', () => {
  it('saves a mixed list with one call for the series and then one for the entries', async () => {
    expect(await createEntries([julia, sandelly, rent], [card])).toEqual([])

    expect(seriesTable.insert).toHaveBeenCalledTimes(1)
    expect(transactionsTable.insert).toHaveBeenCalledTimes(1)
    expect(seriesTable.insert.mock.invocationCallOrder[0]).toBeLessThan(transactionsTable.insert.mock.invocationCallOrder[0])
    const series = seriesTable.insert.mock.calls[0][0]
    const rows = transactionsTable.insert.mock.calls[0][0]
    expect(series.map((s: { generated_count: number }) => s.generated_count)).toEqual([3, 13])
    expect(seriesTable.update).not.toHaveBeenCalled()
    expect(rows.map((r: NewTransaction) => r.series_id)).toEqual([null, ...Array(3).fill(series[0].id), ...Array(13).fill(series[1].id)])
    expect(new Set(rows.map((r: { id: string }) => r.id)).size).toBe(17)
    // A field missing from one row of a call would be saved as null in it.
    for (const call of [series, rows]) expect(new Set(call.map((r: object) => Object.keys(r).sort().join())).size).toBe(1)
  })
  it('makes no series call when nothing repeats', async () => {
    await createEntries([julia], [card])
    expect(seriesTable.insert).not.toHaveBeenCalled()
    expect(transactionsTable.insert).toHaveBeenCalledTimes(1)
  })
  it('saves no entry when the series fail', async () => {
    seriesTable.insert.mockRejectedValue(new Error('offline'))
    await expect(createEntries([julia, sandelly], [card])).rejects.toThrow('offline')
    expect(transactionsTable.insert).not.toHaveBeenCalled()
  })
  it('removes the series when the entries fail, and passes on the first error even if that fails too', async () => {
    transactionsTable.insert.mockRejectedValue(new Error('offline'))
    seriesTable.removeMany.mockRejectedValue(new Error('still offline'))
    await expect(createEntries([{ ...julia, files: [receipt] }, sandelly, rent], [card])).rejects.toThrow(/^offline$/)
    expect(seriesTable.removeMany).toHaveBeenCalledTimes(1)
    const series = seriesTable.insert.mock.calls[0][0]
    expect(seriesTable.removeMany.mock.calls).toEqual([[series.map((s: { id: string }) => s.id)]])
    expect(uploadAttachment).not.toHaveBeenCalled()
  })
  // A failed call may still have saved its rows, when only the reply was lost.
  const sentIds = ({ insert }: { insert: Mock }) => insert.mock.calls[0][0].map((r: { id: string }) => r.id)
  it('removes the entries too when they fail, before their series', async () => {
    transactionsTable.insert.mockRejectedValue(new Error('offline'))
    await expect(createEntries([julia, sandelly, rent], [card])).rejects.toThrow(/^offline$/)
    expect(transactionsTable.removeMany.mock.calls).toEqual([[sentIds(transactionsTable)]])
    expect(seriesTable.removeMany.mock.calls).toEqual([[sentIds(seriesTable)]])
    expect(transactionsTable.removeMany.mock.invocationCallOrder[0]).toBeLessThan(seriesTable.removeMany.mock.invocationCallOrder[0])
  })
  it('removes the series when they are the ones that fail', async () => {
    seriesTable.insert.mockRejectedValue(new Error('offline'))
    await expect(createEntries([julia, sandelly, rent], [card])).rejects.toThrow(/^offline$/)
    expect(seriesTable.removeMany.mock.calls).toEqual([[sentIds(seriesTable)]])
  })
  it('leaves the series alone when the entries cannot be removed, and passes on the first error', async () => {
    transactionsTable.insert.mockRejectedValue(new Error('offline'))
    transactionsTable.removeMany.mockRejectedValue(new Error('still offline'))
    await expect(createEntries([julia, sandelly], [card])).rejects.toThrow(/^offline$/)
    expect(seriesTable.removeMany).not.toHaveBeenCalled()
  })
  it('keeps every entry when an upload fails, still sends the other files, and says which entry it was', async () => {
    uploadAttachment.mockImplementation(async (id: string, f: File) => {
      if (f === broken) throw new Error('too big')
      return { path: `${id}/${f.name}`, name: f.name, size: 1 }
    })
    const failing = { ...julia, files: [broken] }
    expect(await createEntries([failing, { ...sandelly, files: [receipt] }], [card])).toEqual([failing])

    expect(transactionsTable.insert).toHaveBeenCalledTimes(1)
    expect(seriesTable.removeMany).not.toHaveBeenCalled()
    // The receipt goes on the first installment.
    const first = transactionsTable.insert.mock.calls[0][0][1]
    expect(first.series_index).toBe(1)
    expect(transactionsTable.update.mock.calls).toEqual([[first.id, { attachments: [{ path: `${first.id}/receipt.pdf`, name: 'receipt.pdf', size: 1 }] }]])
  })
})
