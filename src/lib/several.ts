import { effectOn } from './balances'
import { cardEffect } from './cards'
import { today } from './dates'
import type { Draft } from './draft'
import { t } from './i18n'
import { countsFrom, defaultPaidOn } from './paid'
import type { Suggestion } from './suggest'
import type { Account, Card, NewTransaction, Series } from './types'

// "Add several": the lines of the list, and what adding them changes.

export interface SeveralRow extends Omit<Draft, 'date' | 'paid' | 'paidOn'> {
  id: string
  /** These three are null until picked: today, and what the form fills in for the date. */
  date: string | null
  paid: boolean | null
  paidOn: string | null
  files: File[]
  /** The past entry this line was copied from. */
  picked: Suggestion | null
  /** Chosen by hand, so picking a past entry leaves them alone. */
  touched: { category: boolean; source: boolean }
}

export const blankRow = (): SeveralRow => ({
  id: crypto.randomUUID(), kind: 'expense', description: '', amount: 0, toAmount: 0, date: null, paid: null, paidOn: null,
  accountId: null, toAccountId: null, invoiceShift: 0, categoryId: null, notes: '', tagIds: [], repeat: null,
  files: [], picked: null, touched: { category: false, source: false },
})

function fillIn<T extends Pick<SeveralRow, 'date' | 'paid' | 'paidOn'>>(row: T) {
  const date = row.date ?? today()
  return { ...row, date, paid: row.paid ?? date <= today(), paidOn: row.paidOn ?? defaultPaidOn(date || today()) }
}

/** The line as the form would have it. An account or card archived after it was picked counts as not picked. */
export function rowDraft(row: SeveralRow, accounts: Account[], cards: Card[]): Draft {
  const usable = (id: string | null) => ([...accounts, ...cards].some((x) => x.id === id) ? id : null)
  return { ...fillIn(row), accountId: usable(row.accountId), toAccountId: usable(row.toAccountId) }
}

/** Anything in the line differs from a blank one. */
export function isStarted(row: SeveralRow): boolean {
  const content = ({ id: _id, picked: _picked, touched: _touched, files, ...rest }: SeveralRow) => JSON.stringify([files.length, fillIn(rest)])
  return content(row) !== content(blankRow())
}

/** Changes a line, and keeps a blank one at the end. */
export function changeRow(rows: SeveralRow[], id: string, patch: Partial<SeveralRow>): SeveralRow[] {
  // The day is kept from the first change on, so a list left open past midnight doesn't move to the next day.
  const next = rows.map((r) => (r.id === id ? { ...r, date: r.date ?? today(), ...patch } : r))
  return isStarted(next[next.length - 1]) ? [...next, blankRow()] : next
}

/** Expense, income or transfer: keeps what still fits the new kind. */
export function kindPatch(row: SeveralRow, kind: Draft['kind'], accounts: Account[]): Partial<SeveralRow> {
  if (kind === row.kind) return {}
  const transferName = t().common.kinds.transfer
  const cleared = { kind, categoryId: null, touched: { ...row.touched, category: false } }
  if (kind === 'transfer') {
    const kept = accounts.find((a) => a.id === row.accountId)
    return {
      ...cleared,
      description: row.description || transferName,
      accountId: (kept ?? accounts[0])?.id ?? null,
      touched: { category: false, source: !!kept && row.touched.source },
    }
  }
  return {
    ...cleared,
    description: row.description === transferName ? '' : row.description,
    accountId: row.kind === 'transfer' && !row.touched.source ? null : row.accountId,
    toAccountId: null,
    toAmount: 0,
  }
}

/** A past entry's name, with its category and account or card where none was chosen by hand. */
export function suggestionPatch(row: SeveralRow, picked: Suggestion, accounts: Account[], cards: Card[]): Partial<SeveralRow> {
  const { category_id, card_id, account_id } = picked.last
  const source = [...accounts, ...cards].find((x) => x.id === (card_id ?? account_id))
  return {
    description: picked.description,
    picked,
    categoryId: row.touched.category ? row.categoryId : category_id ?? row.categoryId,
    accountId: row.touched.source ? row.accountId : source?.id ?? row.accountId,
  }
}

export interface Plan {
  series: Pick<Series, 'kind'> | null
  rows: NewTransaction[]
}

/** "What changes": what these entries do to the balances today, and to the card bills. */
export function listChanges(plans: Plan[], on = today()) {
  const accounts = new Map<string, number>()
  const bills = new Map<string, { cardId: string; month: string; cents: number }>()
  const shown = new Set<string>()
  const inInstallments = new Set<string>()
  for (const { series, rows } of plans) {
    const own: string[] = []
    for (const row of rows) {
      if (row.card_id && row.invoice_month) {
        const key = `${row.card_id} ${row.invoice_month}`
        bills.set(key, { cardId: row.card_id, month: row.invoice_month, cents: (bills.get(key)?.cents ?? 0) + cardEffect(row) })
        own.push(key)
      } else if (row.paid && countsFrom(row) <= on) {
        for (const id of [row.account_id, row.to_account_id]) if (id) accounts.set(id, (accounts.get(id) ?? 0) + effectOn(row, id))
      }
    }
    own.slice(0, series?.kind === 'fixed' ? 1 : 2).forEach((key) => shown.add(key))
    if (series?.kind === 'installment') own.forEach((key) => inInstallments.add(key))
  }
  return {
    accounts,
    bills: [...bills].filter(([key]) => shown.has(key)).map(([, bill]) => bill).sort((a, b) => a.month.localeCompare(b.month)),
    moreBills: [...inInstallments].filter((key) => !shown.has(key)).length,
    unpaid: plans.filter((p) => !p.rows[0].paid).length,
  }
}
