import { addDays, today } from './dates'
import type { Draft } from './draft'
import { t } from './i18n'
import { CATEGORY_ICONS, PALETTE } from './icons'
import { currencyOf } from './money'
import { INSTALLMENT_COUNTS } from './series'
import { blankRow, closedBox, isStarted, type ProposedCategory, type SeveralList, type SeveralRow, type Told } from './several'
import { fold, suggestions } from './suggest'
import { supabase } from './supabase'
import type { Account, Card, Category, CategoryKind, NewCategory, Period, Transaction } from './types'

// "Tell Tally": Claude reads what was written, and these rules turn its answer
// into lines of "Add several". Claude sees names and refs, never database ids.

/** One thing that happened, as Claude read it. What the text doesn't say is null. */
export interface TellEntry {
  kind: Draft['kind']
  description: string
  notes: string | null
  /** In units, not cents. */
  amount: number | null
  currency: string | null
  landed: number | null
  date: string | null
  paid: boolean | null
  source: string | null
  to: string | null
  category: string | null
  category_from_text: boolean
  new_category: { name: string; under: string | null; icon: string } | null
  installments: number | null
  every: Period | null
  pix_to_person: boolean
}

/** What Claude gets, and what its refs stand for: kept with the request, since the lists can change while it reads. */
export function tellRequest(text: string, accounts: Account[], cards: Card[], categories: Category[], txs: Transaction[]) {
  const byRef = <T extends { archived: boolean }>(letter: string, rows: T[]) =>
    new Map(rows.filter((x) => !x.archived).map((x, i) => [`${letter}${i + 1}`, x]))
  const known = {
    today: today(),
    accounts: byRef('a', accounts),
    cards: byRef('c', cards),
    categories: byRef('k', categories.filter((c) => !categories.some((p) => p.id === c.parent_id && p.archived))),
    txs,
  }
  const categoryRefs = new Map([...known.categories].map(([ref, c]) => [c.id, ref]))
  const body = {
    text,
    today: known.today,
    accounts: [...known.accounts].map(([ref, { name, currency }]) => ({ ref, name, currency })),
    cards: [...known.cards].map(([ref, { name }]) => ({ ref, name })),
    categories: [...known.categories].map(([ref, { kind, name, parent_id }]) => ({ ref, kind, name, under: categoryRefs.get(parent_id ?? '') ?? null })),
    icons: Object.keys(CATEGORY_ICONS),
    names: (['expense', 'income'] as const).flatMap((kind) => suggestions(txs, kind, '', 100).map((s) => s.description)),
  }
  return { known, body }
}

type TellRequest = ReturnType<typeof tellRequest>

/** The entries Claude read in the text, or null when it couldn't be reached. */
export async function tell(body: TellRequest['body'], signal?: AbortSignal): Promise<TellEntry[] | null> {
  const { data, error } = await supabase.functions.invoke('tell-tally', { body, signal })
  return error ? null : data.entries
}

type CategoryIdentity = Pick<NewCategory, 'name' | 'parent_id'> & { kind: Draft['kind'] }
const sameCategory = (a: CategoryIdentity, b: CategoryIdentity) => a.kind === b.kind && a.parent_id === b.parent_id && fold(a.name) === fold(b.name)

/** The category in use with this kind, name and parent. */
export const existingCategory = (categories: Category[], wanted: CategoryIdentity) => categories.find((c) => !c.archived && sameCategory(c, wanted))

/** Claude's category, or else its proposal for a new one. A proposal that already exists is just used. */
function readCategory({ category, new_category }: TellEntry, kind: Draft['kind'], { categories }: TellRequest['known']) {
  const ofKind = new Map([...categories].filter(([, c]) => c.kind === kind))
  const given = ofKind.get(category ?? '')
  const name = new_category?.name.trim()
  if (given || !new_category || !name) return { categoryId: given?.id ?? null, proposed: null }
  const under = ofKind.get(new_category.under ?? '')
  const parentId = under ? under.parent_id ?? under.id : null
  const existing = existingCategory([...categories.values()], { kind, name, parent_id: parentId })
  return { categoryId: existing?.id ?? null, proposed: existing ? null : { name, parentId, icon: new_category.icon } }
}

function readRepeat({ installments, every }: TellEntry): Draft['repeat'] {
  if (installments === null) return every && { kind: 'fixed', period: every, installments: INSTALLMENT_COUNTS[0] }
  return INSTALLMENT_COUNTS.includes(installments) ? { kind: 'installment', period: every ?? 'monthly', installments } : null
}

/** Money that comes in can be in installments without a card. */
const needsCard = ({ kind, repeat }: Pick<Draft, 'kind' | 'repeat'>) => kind === 'expense' && repeat?.kind === 'installment'

/** The line Claude's entry becomes. What it left out comes from the latest entry with the same name, or is asked. */
export function toldRow(entry: TellEntry, known: TellRequest['known']): SeveralRow {
  const { kind, date } = entry
  const cents = (units: number | null) => Math.max(0, Math.round((units ?? 0) * 100))
  // Nothing is converted: an amount in another currency is left to be typed.
  const amountFrom = (from: Account | Card | undefined) => (entry.currency && entry.currency !== currencyOf(from) ? 0 : cents(entry.amount))
  const row: SeveralRow = {
    ...blankRow(),
    kind,
    // A day that doesn't exist comes back from addDays as another one.
    date: date === null ? known.today : addDays(date, 0) === date ? date : '',
    paid: entry.paid,
    notes: entry.notes ?? '',
    repeat: readRepeat(entry),
    told: { askReason: false, proposed: null, createdId: null },
  }
  const account = known.accounts.get(entry.source ?? '')
  if (kind === 'transfer') {
    const to = known.accounts.get(entry.to ?? '')
    return {
      ...row,
      description: t().common.kinds.transfer,
      amount: amountFrom(account),
      accountId: account?.id ?? null,
      toAccountId: to === account ? null : to?.id ?? null,
      toAmount: cents(entry.landed),
      touched: { category: false, source: !!account },
    }
  }

  const picked = suggestions(known.txs, kind, entry.description, Infinity).find((s) => fold(s.description) === fold(entry.description)) ?? null
  const source = account ?? known.cards.get(entry.source ?? '')
  const lastSource = [...known.cards.values(), ...(needsCard(row) ? [] : known.accounts.values())]
    .find((x) => x.id === (picked?.last.card_id ?? picked?.last.account_id))

  const askReason = entry.pix_to_person && !entry.category_from_text
  // The last Pix to someone says nothing about this one.
  const lastCategory = entry.pix_to_person || entry.category_from_text ? undefined
    : [...known.categories.values()].find((c) => c.id === picked?.last.category_id)
  const read = askReason || lastCategory ? { categoryId: null, proposed: null } : readCategory(entry, kind, known)
  return {
    ...row,
    description: picked?.description ?? entry.description,
    amount: amountFrom(source ?? lastSource),
    picked,
    accountId: (source ?? lastSource)?.id ?? null,
    categoryId: lastCategory?.id ?? read.categoryId,
    touched: { category: !!read.categoryId, source: !!source },
    told: { askReason, proposed: read.proposed, createdId: null },
  }
}

export type Ask = 'card' | 'source' | 'reason' | 'category'

/** What is still to be answered on a line. Worked out from the line, so an answer counts wherever it was given. */
export function questions(draft: Draft, told: Told | null): Ask[] {
  if (!told || draft.kind === 'transfer') return []
  const asks: Ask[] = []
  if (!draft.accountId) asks.push(needsCard(draft) ? 'card' : 'source')
  if (!draft.categoryId && told.askReason) asks.push('reason')
  if (!draft.categoryId && told.proposed) asks.push('category')
  return asks
}

/** What Claude reads once the reason of a Pix is given: "pix Julia 15.00: dinner". */
export const reasonText = ({ description, amount }: SeveralRow, reason: string) => `pix ${description} ${(amount / 100).toFixed(2)}: ${reason}`

/** The line once the reason of its Pix, already its note, is read. Without an entry (Claude couldn't be reached) it only stops asking. */
export function reasonAnswered(row: SeveralRow, reason: string, entry: TellEntry | undefined, known: TellRequest['known']): SeveralRow {
  if (!row.told?.askReason) return row
  const answered = { ...row, notes: row.notes === reason && entry?.notes ? entry.notes : row.notes, told: { ...row.told, askReason: false } }
  if (!entry || row.categoryId) return answered
  const { categoryId, proposed } = readCategory(entry, row.kind, known)
  return { ...answered, categoryId, touched: { ...row.touched, category: !!categoryId }, told: { ...answered.told, proposed } }
}

/** The category a proposal creates. A subcategory takes the icon and color of its parent. */
export function newCategory(kind: CategoryKind, { name, parentId, icon }: ProposedCategory, categories: Category[]): NewCategory {
  const parent = categories.find((c) => c.id === parentId)
  return {
    kind, name, parent_id: parentId, archived: false,
    icon: parent?.icon ?? (Object.hasOwn(CATEGORY_ICONS, icon) ? icon : 'more'),
    color: parent?.color ?? PALETTE[1],
  }
}

/** Puts the category just created on every line that was proposed the same one. */
export function categoryCreated(rows: SeveralRow[], created: Category): SeveralRow[] {
  return rows.map((r) => {
    const proposed = r.told?.proposed
    const same = proposed && sameCategory(created, { kind: r.kind, name: proposed.name, parent_id: proposed.parentId })
    return same && !r.categoryId ? { ...r, categoryId: created.id, touched: { ...r.touched, category: true }, told: { ...r.told!, createdId: created.id } } : r
  })
}

/** The list once Claude answers. `rows` is null when it couldn't be reached. */
export function receive(list: SeveralList, reading: AbortController, rows: SeveralRow[] | null): SeveralList {
  if (list.tell.reading !== reading) return list
  const found = rows?.filter(isStarted)
  if (!found?.length) return { ...list, tell: { ...list.tell, reading: null, problem: found ? 'nothing' : 'failed' } }
  return { rows: [...list.rows.filter(isStarted), ...found, blankRow()], status: 'editing', tell: closedBox }
}
