import { today } from './dates'
import type { Transaction } from './types'

type Entry = Pick<Transaction, 'kind' | 'card_id'>

/**
 * Account expenses, income and bill payments keep the day they were paid; transfers and
 * card purchases don't. A bill payment always names its card, so only purchases are left out by it.
 */
export function stampsPaidOn(tx: Entry): boolean {
  if (tx.kind === 'payment') return true
  return (tx.kind === 'expense' || tx.kind === 'income') && !tx.card_id
}

/** Paid on its own date, unless that date hasn't come yet: then it was paid early, today. */
export function defaultPaidOn(date: string, on = today()): string {
  return date < on ? date : on
}

/** Marking paid something not dated today asks whether it was paid today. */
export function asksPaidOn(tx: Entry & Pick<Transaction, 'date'>, on = today()): boolean {
  return stampsPaidOn(tx) && tx.date !== on
}

/** The patch that marks an entry paid (on `paidOn`) or pending. */
export function paidPatch(tx: Entry, paid: boolean, paidOn = today()): Pick<Transaction, 'paid' | 'paid_on'> {
  return { paid, paid_on: paid && stampsPaidOn(tx) ? paidOn : null }
}

/** The day a paid entry starts counting in the bank balance. */
export function countsFrom(tx: Pick<Transaction, 'paid' | 'paid_on' | 'date'>): string {
  return tx.paid && tx.paid_on ? tx.paid_on : tx.date
}

/** "Pago em …" shows only when it was paid on another day than its own date. */
export function showsPaidOn(tx: Pick<Transaction, 'paid' | 'paid_on' | 'date'>): boolean {
  return tx.paid && !!tx.paid_on && tx.paid_on !== tx.date
}
