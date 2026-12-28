import { describe, expect, it } from 'vitest'
import { draftDetails, draftProblem, draftRow, type Draft } from './draft'
import type { Account, Card } from './types'

const account = (id: string, currency = 'BRL'): Account => ({
  id, name: id, icon: 'icon:bank', color: '#000000', initial_balance_cents: 0, exclude_from_total: false, currency, archived: false, created_at: '',
})
const accounts = [account('nubank'), account('savings'), account('wise', 'CAD')]
// Closes on the 29th and is due on the 5th of the next month.
const card: Card = {
  id: 'card', name: 'Inter', icon: 'bank:inter', color: '#ff7a00', limit_cents: 100000,
  closing_day: 29, due_day: 5, payment_account_id: 'nubank', currency: 'BRL', archived: false, created_at: '',
}

const expense: Draft = {
  kind: 'expense', description: ' Pinheiro ', amount: 23040, toAmount: 0, date: '2026-09-22', paid: true, paidOn: '2026-09-23',
  accountId: 'nubank', toAccountId: null, invoiceShift: 0, categoryId: 'groceries', notes: ' weekly ', tagIds: ['trip'], repeat: null,
}
const transfer: Draft = { ...expense, kind: 'transfer', description: 'Transfer', toAccountId: 'savings' }

const problem = (d: Draft) => draftProblem(d, draftDetails(d, accounts, [card]))
const row = (d: Draft) => draftRow(d, draftDetails(d, accounts, [card]))

describe('what an entry is missing', () => {
  it('asks for nothing when an entry of each kind is complete', () => {
    expect(problem(expense)).toBeNull()
    expect(problem({ ...expense, accountId: 'card' })).toBeNull()
    expect(problem({ ...expense, kind: 'income' })).toBeNull()
    expect(problem(transfer)).toBeNull()
    expect(problem({ ...transfer, toAccountId: 'wise', toAmount: 5700 })).toBeNull()
  })
  it('does not ask for a name or a category', () => {
    expect(problem({ ...expense, description: '', categoryId: null })).toBeNull()
  })
  it('asks for the amount, the date and the account, in this order', () => {
    const empty = { ...expense, amount: 0, date: '', accountId: null }
    expect(problem(empty)).toBe('enterAmount')
    expect(problem({ ...empty, amount: 1 })).toBe('enterDate')
    expect(problem({ ...empty, amount: 1, date: '2026-09-22' })).toBe('pickAccount')
  })
  it('asks a transfer for both accounts, and for two different ones', () => {
    expect(problem({ ...transfer, accountId: null })).toBe('pickFromAccount')
    expect(problem({ ...transfer, toAccountId: null })).toBe('pickToAccount')
    expect(problem({ ...transfer, toAccountId: 'nubank' })).toBe('pickTwoAccounts')
  })
  it('asks what landed only between currencies', () => {
    expect(problem({ ...transfer, toAccountId: 'wise' })).toBe('enterLanded')
  })
  it('needs at least a cent for each installment', () => {
    const installments = (amount: number): Draft => ({ ...expense, amount, repeat: { kind: 'installment', period: 'monthly', installments: 3 } })
    expect(problem(installments(2))).toBe('tooManyInstallments')
    expect(problem(installments(3))).toBeNull()
    expect(problem({ ...installments(2), repeat: { kind: 'fixed', period: 'monthly', installments: 3 } })).toBeNull()
  })
})

describe('the row an entry saves', () => {
  it('account expense', () => {
    expect(row({ ...expense, toAmount: 5700, toAccountId: 'wise' })).toEqual({
      kind: 'expense', description: 'Pinheiro', amount_cents: 23040, date: '2026-09-22', paid: true, paid_on: '2026-09-23',
      account_id: 'nubank', to_account_id: null, to_amount_cents: null, card_id: null, invoice_month: null, category_id: 'groceries',
      notes: 'weekly', series_id: null, series_index: null, tag_ids: ['trip'], attachments: [],
    })
  })
  it('card expense: settled by its bill, so always paid and with no paid day', () => {
    expect(row({ ...expense, accountId: 'card', paid: false })).toEqual({
      kind: 'expense', description: 'Pinheiro', amount_cents: 23040, date: '2026-09-22', paid: true, paid_on: null,
      account_id: null, to_account_id: null, to_amount_cents: null, card_id: 'card', invoice_month: '2026-10-01', category_id: 'groceries',
      notes: 'weekly', series_id: null, series_index: null, tag_ids: ['trip'], attachments: [],
    })
    expect(row({ ...expense, accountId: 'card' }).paid_on).toBeNull()
  })
  it('income', () => {
    expect(row({ ...expense, kind: 'income', notes: '  ', tagIds: [] })).toEqual({
      kind: 'income', description: 'Pinheiro', amount_cents: 23040, date: '2026-09-22', paid: true, paid_on: '2026-09-23',
      account_id: 'nubank', to_account_id: null, to_amount_cents: null, card_id: null, invoice_month: null, category_id: 'groceries',
      notes: null, series_id: null, series_index: null, tag_ids: [], attachments: [],
    })
  })
  it('not paid yet: no paid day', () => {
    const { paid, paid_on } = row({ ...expense, paid: false })
    expect([paid, paid_on]).toEqual([false, null])
  })
  it('paid, with the paid day cleared: saves no paid day', () => {
    expect(row({ ...expense, paidOn: '' }).paid_on).toBeNull()
  })
  it('transfer: no category and no paid day', () => {
    expect(row({ ...transfer, toAmount: 5700 })).toEqual({
      kind: 'transfer', description: 'Transfer', amount_cents: 23040, date: '2026-09-22', paid: true, paid_on: null,
      account_id: 'nubank', to_account_id: 'savings', to_amount_cents: null, card_id: null, invoice_month: null, category_id: null,
      notes: 'weekly', series_id: null, series_index: null, tag_ids: ['trip'], attachments: [],
    })
  })
  it('transfer between currencies: keeps what left and what landed', () => {
    const { amount_cents, to_account_id, to_amount_cents } = row({ ...transfer, toAccountId: 'wise', toAmount: 5700 })
    expect([amount_cents, to_account_id, to_amount_cents]).toEqual([23040, 'wise', 5700])
  })
  it('puts a card purchase on the bill of its date, or on the one it was moved to', () => {
    const bill = (date: string, invoiceShift = 0) => row({ ...expense, accountId: 'card', date, invoiceShift }).invoice_month
    expect(bill('2026-09-28')).toBe('2026-10-01')
    expect(bill('2026-09-29')).toBe('2026-11-01') // the closing day already goes to the next one
    expect(bill('2026-09-28', 3)).toBe('2027-01-01')
    expect(bill('2026-09-28', -1)).toBe('2026-09-01')
  })
})

describe('the currencies of an entry', () => {
  it('come from the card or the accounts it moves money between', () => {
    const toWise = draftDetails({ ...transfer, toAccountId: 'wise' }, accounts, [card])
    expect([toWise.currency, toWise.toCurrency, toWise.crossing]).toEqual(['BRL', 'CAD', true])
    expect(draftDetails({ ...expense, accountId: 'wise' }, accounts, [card])).toMatchObject({ currency: 'CAD', crossing: false })
    expect(draftDetails({ ...expense, accountId: 'usd' }, accounts, [{ ...card, id: 'usd', currency: 'USD' }]).currency).toBe('USD')
    expect(draftDetails({ ...transfer, accountId: 'card' }, accounts, [card]).card).toBeUndefined()
  })
})
