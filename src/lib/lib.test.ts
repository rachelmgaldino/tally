import { describe, expect, it } from 'vitest'
import { accountBalance, balanceAsOf, endOfDayBalances, periodSummary, withoutPrevious } from './balances'
import { addDays, addMonths, monthEnd, monthLabel, shortDate } from './dates'
import { centsFromTyping, formatMoney, formatCents, formatSigned } from './money'
import { asksPaidOn, countsFrom, defaultPaidOn, paidPatch, showsPaidOn } from './paid'
import { seriesRows } from './series'
import { matchAt, suggestions } from './suggest'
import type { Account, Transaction } from './types'

describe('money', () => {
  it('formats pt-BR', () => {
    expect(formatCents(123456)).toBe('1.234,56')
    expect(formatCents(-4450)).toBe('-44,50')
    expect(formatSigned(180000)).toBe('+1.800,00')
    expect(formatSigned(-4450)).toBe('\u221244,50')
    expect(formatMoney(-23900)).toBe('\u2212R$ 239,00')
  })
  it('puts the symbol of another currency in front', () => {
    expect(formatMoney(49730, 'CAD')).toBe('C$ 497,30')
    expect(formatSigned(-8420, 'CAD')).toBe('\u2212C$ 84,20')
    expect(formatSigned(-8420, 'BRL')).toBe('\u221284,20')
  })
  it('reads typing from the right like a bank app', () => {
    expect(centsFromTyping('0,001')).toBe(1)
    expect(centsFromTyping('1.234,567')).toBe(1234567)
    expect(centsFromTyping('')).toBe(0)
  })
})

describe('dates', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-10-28', 7)).toBe('2026-11-04')
    expect(addDays('2026-12-25', 14)).toBe('2027-01-08')
  })

  it('moves across years', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
    expect(monthEnd({ year: 2026, month: 12 })).toBe('2027-01-01')
    expect(monthLabel({ year: 2026, month: 10 })).toBe('Outubro 2026')
    expect(shortDate('2026-10-01')).toBe('01/10/26')
  })
})

const acc = (id: string, initial = 0, currency = 'BRL'): Account => ({
  id, name: id, icon: 'icon:bank', color: '#000', initial_balance_cents: initial,
  exclude_from_total: false, currency, archived: false, created_at: '',
})
let n = 0
const tx = (o: Partial<Transaction>): Transaction => ({
  id: String(n++), kind: 'expense', description: '', amount_cents: 0, date: '2026-10-01', paid: true,
  account_id: 'nu', to_account_id: null, category_id: null, notes: null, created_at: '',
  series_id: null, series_index: null, tag_ids: [], attachments: [], card_id: null, invoice_month: null, ...o,
})

// Mirrors Rachel's Organizze screenshots for October 2026.
const accounts = [acc('nu'), acc('inter'), acc('poupanca', 60000)]
const txs = [
  tx({ kind: 'income', amount_cents: 180000, date: '2026-10-01' }),
  tx({ kind: 'expense', amount_cents: 12400, date: '2026-10-02' }),
  tx({ kind: 'expense', amount_cents: 4450, date: '2026-10-17' }),
  tx({ kind: 'income', amount_cents: 20000, date: '2026-10-18' }),
  tx({ kind: 'transfer', amount_cents: 20000, date: '2026-10-18', account_id: 'inter', to_account_id: 'nu' }),
  tx({ kind: 'income', amount_cents: 180000, date: '2026-11-01', paid: false }),
]

describe('balances', () => {
  it('matches the Organizze October footer for all accounts', () => {
    const s = periodSummary(accounts, txs, '2026-10-01', '2026-11-01')
    expect(s.previous).toBe(60000)
    expect(s.incomePaid).toBe(200000)
    expect(s.expensePaid).toBe(16850)
    expect(s.balance).toBe(243150)
    expect(s.forecast).toBe(243150)
  })
  it('counts a transfer into the filtered account', () => {
    const s = periodSummary([accounts[0]], txs, '2026-10-01', '2026-11-01')
    expect(s.balance).toBe(180000 - 12400 - 4450 + 20000 + 20000)
  })
  it('separates paid from forecast', () => {
    const s = periodSummary([accounts[0]], txs, '2026-11-01', '2026-12-01')
    expect(s.previous).toBe(203150)
    expect(s.incomePaid).toBe(0)
    expect(s.balance).toBe(203150)
    expect(s.incomeAll).toBe(180000)
    expect(s.forecast).toBe(383150)
  })
  it('leaves the Saldo anterior out when asked', () => {
    const nov = withoutPrevious(periodSummary([accounts[0]], txs, '2026-11-01', '2026-12-01'))
    expect(nov.previous).toBe(0)
    expect(nov.balance).toBe(0)
    expect(nov.forecast).toBe(180000)
    expect(nov.incomeAll).toBe(180000)
  })
  it('starts a month from the last one\'s Previsto, unpaid bills included', () => {
    const late = [...txs, tx({ kind: 'expense', amount_cents: 35792, date: '2026-10-05', paid: false })]
    const oct = periodSummary([accounts[0]], late, '2026-10-01', '2026-11-01')
    const nov = periodSummary([accounts[0]], late, '2026-11-01', '2026-12-01')
    expect(nov.previous).toBe(oct.forecast)
    expect(nov.balance).toBe(oct.forecast)
    expect(nov.forecast).toBe(oct.forecast + 180000)
  })
  it('ends past days with only what is paid and future days with the forecast', () => {
    const on = '2026-10-21'
    const base = endOfDayBalances([accounts[0]], txs, [on], on).get(on)!
    const late = [...txs,
      tx({ kind: 'expense', amount_cents: 30000, date: '2026-10-15', paid: false }),
      tx({ kind: 'expense', amount_cents: 5000, date: on, paid: false }),
      tx({ kind: 'transfer', amount_cents: 7000, date: '2026-10-25', account_id: 'nu', to_account_id: 'inter', paid: false }),
    ]
    const days = endOfDayBalances([accounts[0]], late, ['2026-10-15', on, '2026-10-22', '2026-10-25'], on)
    // Unpaid bills, overdue or due today, leave past days and today alone...
    expect(days.get(on)).toBe(base)
    expect(days.get('2026-10-15')).toBe(endOfDayBalances([accounts[0]], txs, ['2026-10-15'], on).get('2026-10-15'))
    // ...and count from tomorrow on, with pending transfers too.
    expect(days.get('2026-10-22')).toBe(base - 35000)
    expect(days.get('2026-10-25')).toBe(base - 35000 - 7000)
  })
  it('leads the card with the bank balance: a past month\'s last day, else today', () => {
    const on = '2026-11-07'
    const late = [...txs,
      tx({ kind: 'expense', amount_cents: 35792, date: '2026-10-05', paid: false }),
      tx({ kind: 'expense', amount_cents: 1000, date: '2026-11-03' }),
    ]
    const oct = balanceAsOf([accounts[0]], late, '2026-11-01', on)
    expect(oct).toEqual({ cents: 180000 - 12400 - 4450 + 20000 + 20000, on: '2026-10-31' })
    // November and December both show today's balance: paid only, so the unpaid
    // October bill and the pending November income stay out.
    const nov = balanceAsOf([accounts[0]], late, '2026-12-01', on)
    expect(nov).toEqual({ cents: oct.cents - 1000, on: null })
    expect(balanceAsOf([accounts[0]], late, '2027-01-01', on)).toEqual(nov)
  })
  it('computes account balances', () => {
    expect(accountBalance(accounts[1], txs, undefined, '2026-10-18')).toEqual({ current: -20000, forecast: -20000 })
    expect(accountBalance(accounts[0], txs, undefined, '2026-10-18').forecast).toBe(383150)
  })
  it('leaves transfers dated later out of the current balance', () => {
    const later = [...txs, tx({ kind: 'transfer', amount_cents: 50000, date: '2026-11-06', account_id: 'nu', to_account_id: 'inter' })]
    expect(accountBalance(accounts[1], later, undefined, '2026-10-18')).toEqual({ current: -20000, forecast: 30000 })
    expect(accountBalance(accounts[1], later, undefined, '2026-11-06').current).toBe(30000)
  })
  it('shows money moved into a kept account as saved, not spent', () => {
    const saving = [...txs,
      tx({ kind: 'transfer', amount_cents: 50000, date: '2026-10-06', account_id: 'nu', to_account_id: 'poupanca' }),
      tx({ kind: 'transfer', amount_cents: 10000, date: '2026-10-20', account_id: 'poupanca', to_account_id: 'nu' }),
    ]
    const plain = periodSummary(accounts.slice(0, 2), txs, '2026-10-01', '2026-11-01')
    const s = periodSummary(accounts.slice(0, 2), saving, '2026-10-01', '2026-11-01', new Set(['poupanca']))
    expect(s.saved).toBe(40000)
    expect(s.expenseAll).toBe(plain.expenseAll)
    expect(s.incomeAll).toBe(plain.incomeAll)
    expect(s.forecast).toBe(plain.forecast - 40000)
  })
  it('waits for a pending transfer before moving the balance', () => {
    const resgate = [...txs, tx({ kind: 'transfer', amount_cents: 30000, date: '2026-10-10', account_id: 'poupanca', to_account_id: 'nu', paid: false })]
    expect(accountBalance(accounts[0], resgate, undefined, '2026-10-18')).toEqual({ current: 203150, forecast: 413150 })
    const s = periodSummary(accounts.slice(0, 2), resgate, '2026-10-01', '2026-11-01', new Set(['poupanca']))
    const plain = periodSummary(accounts.slice(0, 2), txs, '2026-10-01', '2026-11-01')
    expect(s.balance).toBe(plain.balance)
    expect(s.forecast).toBe(plain.forecast + 30000)
  })
  it('lands a transfer between currencies with the amount that arrived', () => {
    const wise = acc('wise', 10000, 'CAD')
    const sent = [tx({ kind: 'transfer', amount_cents: 200000, to_amount_cents: 49730, date: '2026-10-08', account_id: 'nu', to_account_id: 'wise' })]
    expect(accountBalance(wise, sent, undefined, '2026-10-31').current).toBe(59730)
    expect(accountBalance(acc('nu'), sent, undefined, '2026-10-31').current).toBe(-200000)
  })
  it('keeps money changed into another currency apart from spending', () => {
    const abroad = [...txs, tx({ kind: 'transfer', amount_cents: 200000, to_amount_cents: 49730, date: '2026-10-08', account_id: 'nu', to_account_id: 'wise' })]
    const plain = periodSummary(accounts.slice(0, 2), txs, '2026-10-01', '2026-11-01')
    const s = periodSummary(accounts.slice(0, 2), abroad, '2026-10-01', '2026-11-01', new Set(), new Set(['wise']))
    expect(s.sent).toBe(200000)
    expect(s.expenseAll).toBe(plain.expenseAll)
    expect(s.forecast).toBe(plain.forecast - 200000)
  })
})

describe('paid on', () => {
  const nu = acc('nu')
  it('counts a bill paid early from the day it was paid', () => {
    const on = '2026-10-20'
    const early = [tx({ kind: 'expense', amount_cents: 5000, date: '2026-11-05', paid_on: on })]
    expect(accountBalance(nu, early, undefined, on)).toEqual({ current: -5000, forecast: -5000 })
    const days = endOfDayBalances([nu], early, ['2026-10-19', on, '2026-11-05'], on)
    expect(days.get('2026-10-19')).toBe(0)
    expect(days.get(on)).toBe(-5000)
    expect(days.get('2026-11-05')).toBe(-5000)
  })
  it('counts a bill paid late only from the day it was paid', () => {
    const on = '2026-10-20'
    const late = [tx({ kind: 'expense', amount_cents: 5000, date: '2026-10-05', paid_on: '2026-10-15' })]
    const days = endOfDayBalances([nu], late, ['2026-10-05', '2026-10-14', '2026-10-15'], on)
    expect(days.get('2026-10-05')).toBe(0)
    expect(days.get('2026-10-14')).toBe(0)
    expect(days.get('2026-10-15')).toBe(-5000)
    expect(accountBalance(nu, late, undefined, '2026-10-14').current).toBe(0)
    expect(accountBalance(nu, late, undefined, on).current).toBe(-5000)
  })
  it('counts older entries without a paid date from their own date, as before', () => {
    const old = [tx({ kind: 'expense', amount_cents: 5000, date: '2026-10-05' })]
    expect(endOfDayBalances([nu], old, ['2026-10-04', '2026-10-05'], '2026-10-20')).toEqual(new Map([['2026-10-04', 0], ['2026-10-05', -5000]]))
    expect(accountBalance(nu, old, undefined, '2026-10-05').current).toBe(-5000)
  })
  it('ignores a paid date left on a pending entry', () => {
    const pending = [tx({ kind: 'expense', amount_cents: 5000, date: '2026-10-25', paid: false, paid_on: '2026-10-10' })]
    expect(accountBalance(nu, pending, undefined, '2026-10-20').current).toBe(0)
    expect(endOfDayBalances([nu], pending, ['2026-10-20', '2026-10-25'], '2026-10-20')).toEqual(new Map([['2026-10-20', 0], ['2026-10-25', -5000]]))
    expect(countsFrom(pending[0])).toBe('2026-10-25')
  })
  it('stamps account expenses, income and bill payments, never transfers or card purchases', () => {
    expect(paidPatch({ kind: 'expense', card_id: null }, true, '2026-10-20')).toEqual({ paid: true, paid_on: '2026-10-20' })
    expect(paidPatch({ kind: 'income', card_id: null }, true, '2026-10-20')).toEqual({ paid: true, paid_on: '2026-10-20' })
    expect(paidPatch({ kind: 'payment', card_id: 'card' }, true, '2026-10-20')).toEqual({ paid: true, paid_on: '2026-10-20' })
    expect(paidPatch({ kind: 'transfer', card_id: null }, true, '2026-10-20')).toEqual({ paid: true, paid_on: null })
    expect(paidPatch({ kind: 'expense', card_id: 'card' }, true, '2026-10-20')).toEqual({ paid: true, paid_on: null })
    expect(paidPatch({ kind: 'expense', card_id: null }, false, '2026-10-20')).toEqual({ paid: false, paid_on: null })
  })
  it('defaults to the entry date, or today when that is still ahead', () => {
    expect(defaultPaidOn('2026-10-05', '2026-10-20')).toBe('2026-10-05')
    expect(defaultPaidOn('2026-10-20', '2026-10-20')).toBe('2026-10-20')
    expect(defaultPaidOn('2026-11-05', '2026-10-20')).toBe('2026-10-20')
  })
  it('asks only when an account entry is not dated today', () => {
    const on = '2026-10-20'
    expect(asksPaidOn({ kind: 'expense', card_id: null, date: '2026-10-05' }, on)).toBe(true)
    expect(asksPaidOn({ kind: 'income', card_id: null, date: '2026-11-05' }, on)).toBe(true)
    expect(asksPaidOn({ kind: 'expense', card_id: null, date: on }, on)).toBe(false)
    expect(asksPaidOn({ kind: 'transfer', card_id: null, date: '2026-10-05' }, on)).toBe(false)
    expect(asksPaidOn({ kind: 'expense', card_id: 'card', date: '2026-10-05' }, on)).toBe(false)
    expect(asksPaidOn({ kind: 'payment', card_id: 'card', date: '2026-10-05' }, on)).toBe(true)
  })
  it('shows "Pago em" only when paid on another day', () => {
    expect(showsPaidOn({ paid: true, paid_on: '2026-10-15', date: '2026-10-05' })).toBe(true)
    expect(showsPaidOn({ paid: true, paid_on: '2026-10-05', date: '2026-10-05' })).toBe(false)
    expect(showsPaidOn({ paid: true, paid_on: null, date: '2026-10-05' })).toBe(false)
    expect(showsPaidOn({ paid: false, paid_on: '2026-10-15', date: '2026-10-05' })).toBe(false)
  })
  it('gives repeating entries paid because their date passed their own date as paid date', () => {
    const series = { id: 's', kind: 'fixed' as const, period: 'monthly' as const, start_date: '2020-01-05', installments: null }
    const { id: _id, created_at: _c, ...template } = tx({ kind: 'expense', amount_cents: 1000, date: '2020-01-05', paid_on: '2020-01-07' })
    const rows = seriesRows(template, series, 0, '2020-04-01', true)
    expect(rows.map((r) => r.paid_on)).toEqual(['2020-01-07', '2020-02-05', '2020-03-05'])
    expect(seriesRows({ ...template, paid: false, paid_on: null }, series, 0, '2020-04-01', false).map((r) => r.paid_on)).toEqual([null, null, null])
    expect(seriesRows({ ...template, card_id: 'card', account_id: null }, series, 0, '2020-04-01', true).map((r) => r.paid_on)).toEqual([null, null, null])
  })
})

describe('description suggestions', () => {
  const tx = (description: string, date: string, extra: Partial<Transaction> = {}): Transaction => ({
    id: `${description}-${date}`, created_at: `${date}T12:00:00Z`, kind: 'expense', description, amount_cents: 1000, date, paid: true,
    account_id: 'a', to_account_id: null, card_id: null, invoice_month: null, category_id: 'c', notes: null,
    series_id: null, series_index: null, tag_ids: [], attachments: [], ...extra,
  })
  const now = '2026-10-21'
  const txs = [
    tx('Pinheiro Supermercado', '2026-10-01', { category_id: 'old' }),
    tx('pinheiro supermercado', '2026-10-20', { category_id: 'groceries', card_id: 'nu', account_id: null }),
    tx('Padaria Pinheiro', '2026-10-18'),
    tx('Padaria Pinheiro', '2026-10-10'),
    tx('Padaria Pinheiro', '2026-10-03'),
    tx('Café com a Bia', '2026-10-15'),
    tx('Aluguel', '2026-10-10', { series_id: 's' }),
    tx('Pinheiro Futuro', '2026-11-10'),
    tx('Pinheiro Salário', '2026-10-05', { kind: 'income' }),
  ]

  it('matches the start of any word, ignoring case and accents', () => {
    expect(matchAt('Pinheiro Supermercado', 'SUPER')).toEqual([9, 14])
    expect(matchAt('Café com a Bia', 'cafe')).toEqual([0, 4])
    expect(matchAt('Pinheiro Supermercado', 'ermer')).toBeNull()
  })
  it('puts whole-name matches first and merges the same name, keeping the latest entry', () => {
    const list = suggestions(txs, 'expense', 'pinh', 5, now)
    expect(list.map((s) => s.description)).toEqual(['pinheiro supermercado', 'Padaria Pinheiro'])
    expect(list[0].count).toBe(2)
    expect(list[0].last.category_id).toBe('groceries')
  })
  it('skips future entries and other kinds', () => {
    expect(suggestions(txs, 'expense', 'futuro', 5, now)).toEqual([])
    expect(suggestions(txs, 'income', 'pinh', 5, now).map((s) => s.description)).toEqual(['Pinheiro Salário'])
  })
  it('lists the most used as Frequentes, leaving out repeating entries', () => {
    expect(suggestions(txs, 'expense', '', 4, now).map((s) => s.description)).toEqual(['Padaria Pinheiro', 'pinheiro supermercado', 'Café com a Bia'])
  })
})
