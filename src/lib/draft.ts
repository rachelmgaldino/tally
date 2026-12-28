import { invoiceFor, shiftInvoice } from './cards'
import { today } from './dates'
import type { RepeatOptions } from './entries'
import { currencyOf } from './money'
import type { Account, Card, NewTransaction, TxKind } from './types'

// An entry while it's being filled in: what the picked accounts or card mean for
// it, what is still missing, and the row it saves.

export interface Draft {
  kind: Exclude<TxKind, 'payment'>
  description: string
  amount: number
  /** What landed, for a transfer between currencies. */
  toAmount: number
  date: string
  paid: boolean
  paidOn: string | null
  /** An account or, for expenses and income, a card. */
  accountId: string | null
  toAccountId: string | null
  /** "Fatura de …": months away from the invoice the date falls into. */
  invoiceShift: number
  categoryId: string | null
  notes: string
  tagIds: string[]
  repeat: RepeatOptions | null
}

/** The card or accounts picked, their currencies, and the invoice a card purchase goes to. */
export function draftDetails(d: Draft, accounts: Account[], cards: Card[]) {
  const card = d.kind === 'transfer' ? undefined : cards.find((c) => c.id === d.accountId)
  const fromAccount = accounts.find((a) => a.id === d.accountId)
  const toAccount = d.kind === 'transfer' ? accounts.find((a) => a.id === d.toAccountId) : undefined
  // The amount is in the currency of the account or card it comes from.
  const currency = currencyOf(card ?? fromAccount)
  const toCurrency = currencyOf(toAccount)
  // Between currencies a transfer keeps both sides: what left and what actually landed.
  const crossing = !!fromAccount && !!toAccount && currency !== toCurrency
  const invoice = card ? shiftInvoice(invoiceFor(card, d.date || today()), d.invoiceShift) : null
  return { card, fromAccount, toAccount, currency, toCurrency, crossing, invoice }
}

export type DraftDetails = ReturnType<typeof draftDetails>

/** What is still missing, as the key of its message in the form's texts. */
export type DraftProblem =
  | 'enterAmount' | 'enterDate' | 'pickFromAccount' | 'pickAccount' | 'pickToAccount' | 'pickTwoAccounts' | 'enterLanded' | 'tooManyInstallments'

export function draftProblem(d: Draft, { crossing }: DraftDetails): DraftProblem | null {
  if (d.amount <= 0) return 'enterAmount'
  if (!d.date) return 'enterDate'
  if (!d.accountId) return d.kind === 'transfer' ? 'pickFromAccount' : 'pickAccount'
  if (d.kind === 'transfer') {
    if (!d.toAccountId) return 'pickToAccount'
    if (d.toAccountId === d.accountId) return 'pickTwoAccounts'
    if (crossing && d.toAmount <= 0) return 'enterLanded'
  }
  if (d.repeat?.kind === 'installment' && d.amount < d.repeat.installments) return 'tooManyInstallments'
  return null
}

/** The new row a complete draft saves. */
export function draftRow(d: Draft, { card, crossing, invoice }: DraftDetails): NewTransaction {
  return {
    kind: d.kind,
    description: d.description.trim(),
    amount_cents: d.amount,
    date: d.date,
    paid: card ? true : d.paid,
    paid_on: d.paid && !card && d.kind !== 'transfer' ? d.paidOn || null : null,
    account_id: card ? null : d.accountId,
    to_account_id: d.kind === 'transfer' ? d.toAccountId : null,
    to_amount_cents: crossing ? d.toAmount : null,
    card_id: card?.id ?? null,
    invoice_month: invoice,
    category_id: d.kind === 'transfer' ? null : d.categoryId,
    notes: d.notes.trim() || null,
    series_id: null,
    series_index: null,
    tag_ids: d.tagIds,
    attachments: [],
  }
}
