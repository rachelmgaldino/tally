import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountBalance } from './balances'
import { draftDetails, draftRow } from './draft'
import { planEntry } from './entries'
import { blankRow, changeRow, finalBalance, isStarted, kindPatch, listChanges, rowDraft, suggestionPatch, type SeveralRow } from './several'
import type { Suggestion } from './suggest'
import type { Account, Card, Transaction } from './types'

vi.mock('./api', () => ({}))
vi.mock('./attachments', () => ({}))

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) }) })
afterEach(() => { vi.useRealTimers() })

const account = (id: string, currency = 'BRL'): Account => ({
  id, name: id, icon: 'icon:bank', color: '#000000', initial_balance_cents: 0, exclude_from_total: false, currency, archived: false, created_at: '',
})
const accounts = [account('nubank'), account('inter'), account('savings'), account('wise', 'CAD')]
// Closes on the 3rd and is due on the 10th: December's purchases from the 3rd on go on the January bill.
const card: Card = {
  id: 'card', name: 'Nubank', icon: 'bank:nubank', color: '#820ad1', limit_cents: 100000,
  closing_day: 3, due_day: 10, payment_account_id: 'nubank', currency: 'BRL', archived: false, created_at: '',
}
const cards = [card, { ...card, id: 'gold' }]
const line = (o: Partial<SeveralRow>): SeveralRow => ({ ...blankRow(), accountId: 'nubank', ...o })
const draft = (o: Partial<SeveralRow>) => rowDraft(line(o), accounts, cards)
const last = (o: Partial<Transaction>): Suggestion => ({
  description: 'Pinheiro', count: 1,
  last: {
    id: 't', created_at: '', kind: 'expense', description: 'Pinheiro', amount_cents: 6490, date: '2026-12-20', paid: true,
    account_id: null, to_account_id: null, card_id: 'card', invoice_month: '2027-01-01', category_id: 'groceries', notes: null,
    series_id: null, series_index: null, tag_ids: [], attachments: [], ...o,
  },
})

describe('a line of the list', () => {
  it('is started once anything in it differs from a blank one', () => {
    expect(isStarted(blankRow())).toBe(false)
    const changes: Partial<SeveralRow>[] = [
      { kind: 'income' }, { description: 'J' }, { amount: 1 }, { date: '2026-12-27' }, { paid: false }, { accountId: 'nubank' }, { categoryId: 'food' },
      { notes: 'x' }, { tagIds: ['trip'] }, { repeat: { kind: 'fixed', period: 'monthly', installments: 2 } }, { files: [{ name: 'a.pdf' } as File] },
    ]
    for (const o of changes) expect(isStarted({ ...blankRow(), ...o }), JSON.stringify(o)).toBe(true)
  })
  it('is blank again once everything is put back', () => {
    expect(isStarted({ ...blankRow(), date: '2026-12-28', paid: true, touched: { category: true, source: true } })).toBe(false)
  })
  it('gets a new blank line under it only when it was the last one', () => {
    const rows = [blankRow(), blankRow()]
    const first = changeRow(rows, rows[0].id, { description: 'Julia' })
    expect(first.map((r) => r.description)).toEqual(['Julia', ''])
    const both = changeRow(first, rows[1].id, { amount: 100 })
    expect(both.map((r) => r.amount)).toEqual([0, 100, 0])
    expect(isStarted(both[2])).toBe(false)
    expect(changeRow(both, rows[1].id, { amount: 1000 })).toHaveLength(3)
  })
  it('keeps the day it was typed on when midnight passes; blank lines move on', () => {
    const typed = blankRow()
    const rows = changeRow([typed, blankRow()], typed.id, { amount: 1500 })
    vi.setSystemTime(new Date(2026, 11, 29, 0, 5))
    expect(rows.map((r) => rowDraft(r, accounts, [card]).date)).toEqual(['2026-12-28', '2026-12-29'])
  })
  it('keeps a cleared date empty when something else changes', () => {
    const cleared = line({ date: '' })
    expect(changeRow([cleared], cleared.id, { amount: 1500 })[0].date).toBe('')
  })
})

describe('what a line fills in by itself', () => {
  it('is paid when dated today or earlier, until flipped by hand', () => {
    expect([draft({}).paid, draft({ date: '2026-12-20' }).paid, draft({ date: '2026-12-29' }).paid]).toEqual([true, true, false])
    expect([draft({ date: '2026-12-20', paid: false }).paid, draft({ date: '2026-12-29', paid: true }).paid]).toEqual([false, true])
  })
  it('was paid on its own date, or today when that is still ahead', () => {
    expect([draft({ date: '2026-12-20' }).paidOn, draft({ date: '2027-01-05', paid: true }).paidOn]).toEqual(['2026-12-20', '2026-12-28'])
    expect(draft({ date: '2026-12-20', paidOn: '2026-12-22' }).paidOn).toBe('2026-12-22')
  })
  it('leaves a cleared date empty, and counts it as paid today meanwhile', () => {
    expect(draft({ date: '' })).toMatchObject({ date: '', paid: true, paidOn: '2026-12-28' })
  })
  it('forgets an account or card that was archived after it was picked', () => {
    expect(draft({ accountId: 'gone' }).accountId).toBeNull()
    expect(draft({ kind: 'transfer', toAccountId: 'gone' }).toAccountId).toBeNull()
    expect([draft({ accountId: 'card' }).accountId, draft({ toAccountId: 'savings' }).toAccountId]).toEqual(['card', 'savings'])
  })
})

describe('changing the type of a line', () => {
  const change = (row: SeveralRow, kind: SeveralRow['kind']) => ({ ...row, ...kindPatch(row, kind, accounts) })
  it('names a transfer and starts it from the first account, like the form', () => {
    expect(change(blankRow(), 'transfer')).toMatchObject({ kind: 'transfer', description: 'Transferência', accountId: 'nubank', toAccountId: null })
  })
  it('keeps the name and the account already there, but not the card or the category', () => {
    expect(change(line({ description: 'Pix', accountId: 'inter', categoryId: 'food' }), 'transfer')).toMatchObject({ description: 'Pix', accountId: 'inter', categoryId: null })
    expect(change(line({ accountId: 'card' }), 'transfer').accountId).toBe('nubank')
  })
  it('is blank again when an untouched transfer goes back to expense', () => {
    expect(isStarted(change(change(blankRow(), 'transfer'), 'expense'))).toBe(false)
  })
  it('keeps the account picked by hand on the way back, and drops the other one', () => {
    const picked = { ...change(blankRow(), 'transfer'), accountId: 'inter', toAccountId: 'savings', toAmount: 5, touched: { category: false, source: true } }
    expect(change(picked, 'income')).toMatchObject({ kind: 'income', description: '', accountId: 'inter', toAccountId: null, toAmount: 0 })
  })
  it('keeps an account chosen by hand through a transfer and back, but not the one that replaced a card', () => {
    const byHand = (accountId: string) => ({ accountId, touched: { category: false, source: true } })
    expect(change(change(line(byHand('inter')), 'transfer'), 'expense').accountId).toBe('inter')
    const fromCard = change(line(byHand('card')), 'transfer')
    expect(change(fromCard, 'expense').accountId).toBeNull()
    expect(change({ ...fromCard, ...byHand('savings') }, 'expense').accountId).toBe('savings')
  })
  it('drops the category between expense and income, which have different ones', () => {
    expect(change(line({ description: 'Julia', categoryId: 'food' }), 'income')).toMatchObject({ description: 'Julia', categoryId: null, accountId: 'nubank' })
    const byHand = line({ categoryId: 'food', touched: { category: true, source: true } })
    expect([change(byHand, 'income').touched, change(byHand, 'transfer').touched]).toEqual(Array(2).fill({ category: false, source: true }))
  })
  it('changes nothing when the same type is picked', () => {
    const row = line({ categoryId: 'food' })
    expect(change(row, 'expense')).toEqual(row)
  })
})

describe('picking a past entry', () => {
  const pick = (row: SeveralRow, s: Suggestion) => ({ ...row, ...suggestionPatch(row, s, accounts, [card]) })
  it('copies its name, category and account or card', () => {
    expect(pick(blankRow(), last({}))).toMatchObject({ description: 'Pinheiro', categoryId: 'groceries', accountId: 'card' })
    expect(pick(blankRow(), last({ card_id: null, account_id: 'inter' })).accountId).toBe('inter')
  })
  it('leaves what was chosen by hand', () => {
    const row = line({ categoryId: 'food', accountId: 'inter', touched: { category: true, source: true } })
    expect(pick(row, last({}))).toMatchObject({ description: 'Pinheiro', categoryId: 'food', accountId: 'inter' })
  })
  it('does not copy an archived account, or clear a category the past entry did not have', () => {
    expect(pick(line({ categoryId: 'food' }), last({ card_id: null, account_id: 'gone', category_id: null }))).toMatchObject({ accountId: 'nubank', categoryId: 'food' })
  })
})

describe('what the list changes', () => {
  const changes = (...list: Partial<SeveralRow>[]) => {
    const c = listChanges(list.map((o) => {
      const d = draft(o)
      return planEntry({ row: draftRow(d, draftDetails(d, accounts, cards)), repeat: d.repeat, files: [] }, cards)
    }))
    return { ...c, accounts: Object.fromEntries(c.accounts), bills: c.bills.map((b) => [b.cardId, b.month, b.cents]) }
  }
  const installments = (n: number): SeveralRow['repeat'] => ({ kind: 'installment', period: 'monthly', installments: n })
  const monthly: SeveralRow['repeat'] = { kind: 'fixed', period: 'monthly', installments: 2 }

  // The list and the totals of the approved screen.
  const approved: Partial<SeveralRow>[] = [
    { description: 'Sandelly', amount: 10000, date: '2026-12-20', accountId: 'card', repeat: installments(2) },
    { description: 'Julia', amount: 1500 },
    { description: 'Pinheiro', amount: 23040, date: '2026-12-27', accountId: 'card' },
    { kind: 'transfer', amount: 50000, toAccountId: 'savings' },
    { description: 'Zé Fretes', amount: 35000, accountId: 'inter' },
    { kind: 'income', amount: 120000, accountId: 'inter' },
  ]

  it('adds up each account and each bill', () => {
    expect(changes(...approved)).toEqual({
      accounts: { nubank: -51500, savings: 50000, inter: 85000 },
      bills: [['card', '2027-01-01', 28040], ['card', '2027-02-01', 5000]],
      moreBills: 0,
      unpaid: 0,
    })
  })
  it('adds an unpaid entry and a recurring one without touching what they do not change yet', () => {
    expect(changes(
      ...approved,
      { description: 'Electricity', amount: 14812, date: '2027-01-05', accountId: 'inter' },
      { description: 'Rent', amount: 185000, accountId: 'inter', repeat: monthly },
    )).toEqual({
      accounts: { nubank: -51500, savings: 50000, inter: -100000 },
      bills: [['card', '2027-01-01', 28040], ['card', '2027-02-01', 5000]],
      moreBills: 0,
      unpaid: 1,
    })
  })
  it('shows only the first bill of a recurring purchase', () => {
    expect(changes({ amount: 2390, accountId: 'card', repeat: monthly })).toEqual({ accounts: {}, bills: [['card', '2027-01-01', 2390]], moreBills: 0, unpaid: 0 })
  })
  it('counts everything that lands on a bill it shows', () => {
    const { bills } = changes(approved[0], { amount: 2390, accountId: 'card', repeat: monthly })
    expect(bills).toEqual([['card', '2027-01-01', 7390], ['card', '2027-02-01', 7390]])
  })
  it('shows two bills per purchase in installments and counts the others once', () => {
    const sofa = { amount: 50000, accountId: 'card', repeat: installments(5) }
    const shoes = { amount: 40000, accountId: 'card', repeat: installments(4) }
    expect(changes(sofa, shoes)).toMatchObject({ bills: [['card', '2027-01-01', 20000], ['card', '2027-02-01', 20000]], moreBills: 3 })
    // Moved two bills ahead, this one brings March into view.
    expect(changes(sofa, { amount: 1000, accountId: 'card', invoiceShift: 2 })).toMatchObject({
      bills: [['card', '2027-01-01', 10000], ['card', '2027-02-01', 10000], ['card', '2027-03-01', 11000]], moreBills: 2,
    })
  })
  it('keeps the bills of two cards apart when they fall in the same month', () => {
    expect(changes({ amount: 1000, accountId: 'card' }, { amount: 2000, accountId: 'gold' }).bills).toEqual([['card', '2027-01-01', 1000], ['gold', '2027-01-01', 2000]])
  })
  it('lists the bills by month, whatever the order of the lines', () => {
    const { bills } = changes({ amount: 1000, accountId: 'card', invoiceShift: 2 }, { amount: 2000, accountId: 'card' }, { amount: 3000, accountId: 'card', invoiceShift: 1 })
    expect(bills).toEqual([['card', '2027-01-01', 2000], ['card', '2027-02-01', 3000], ['card', '2027-03-01', 1000]])
  })
  it('takes a refund off the bill', () => {
    expect(changes(approved[2], { kind: 'income', amount: 3040, accountId: 'card' }).bills).toEqual([['card', '2027-01-01', 20000]])
  })
  it('keeps each side of a transfer in its own currency', () => {
    expect(changes({ kind: 'transfer', amount: 23040, toAccountId: 'wise', toAmount: 5700 }).accounts).toEqual({ nubank: -23040, wise: 5700 })
  })
  it('counts a bill paid ahead today, but a transfer only on its date', () => {
    expect(changes({ amount: 1000, date: '2027-01-05', paid: true }).accounts).toEqual({ nubank: -1000 })
    expect(changes({ kind: 'transfer', amount: 1000, date: '2027-01-05', paid: true, toAccountId: 'savings' })).toEqual({ accounts: {}, bills: [], moreBills: 0, unpaid: 0 })
  })
  it('counts an unpaid recurring entry once', () => {
    expect(changes({ amount: 1000, paid: false, repeat: monthly }, { amount: 1000, paid: false })).toEqual({ accounts: {}, bills: [], moreBills: 0, unpaid: 2 })
  })
})

describe('the final balance of an account', () => {
  const nubank = { ...accounts[0], initial_balance_cents: 100000 }
  const past = (o: Partial<Transaction>) => last({ card_id: null, invoice_month: null, account_id: 'nubank', ...o }).last
  const txs = [
    past({ amount_cents: 20000 }),
    past({ amount_cents: 7000, paid: false }),
    past({ amount_cents: 3000, account_id: 'inter' }),
    past({ amount_cents: 400, kind: 'transfer', account_id: 'inter', to_account_id: 'nubank' }),
  ]
  it('is today\'s balance, without what is not paid yet, plus what the list changes', () => {
    // 1.000,00 to start with, −200,00 paid and +4,00 received.
    expect(finalBalance(nubank, txs, -51500)).toBe(28900)
    expect(finalBalance(nubank, txs, 51500)).toBe(131900)
    expect(finalBalance(nubank, txs, -90000)).toBe(-9600)
  })
  it('is the balance the account has after the list is added', () => {
    const plans = [
      { amount: 1500 }, { kind: 'income' as const, amount: 120000 }, { kind: 'transfer' as const, amount: 50000, toAccountId: 'savings' },
      { amount: 14812, paid: false }, { amount: 2300, date: '2027-01-05', paid: true }, { amount: 9900, accountId: 'card' },
      { kind: 'transfer' as const, amount: 800, date: '2027-01-05', paid: true, toAccountId: 'savings' },
    ].map((o) => {
      const d = draft(o)
      return planEntry({ row: draftRow(d, draftDetails(d, accounts, cards)), repeat: null, files: [] }, cards)
    })
    const added = plans.flatMap((p) => p.rows.map((row) => ({ ...past({}), ...row })))
    const { accounts: changed } = listChanges(plans)
    expect(finalBalance(nubank, txs, changed.get('nubank')!)).toBe(accountBalance(nubank, [...txs, ...added]).current)
    expect(finalBalance(accounts[2], txs, changed.get('savings')!)).toBe(accountBalance(accounts[2], [...txs, ...added]).current)
  })
})
