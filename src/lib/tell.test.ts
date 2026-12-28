import { afterEach, describe, expect, it, vi } from 'vitest'
import { draftDetails, draftProblem } from './draft'
import { setLanguage, t } from './i18n'
import { CATEGORY_ICONS } from './icons'
import { blankRow, isStarted, kindPatch, newList, rowDraft, type SeveralList, type SeveralRow } from './several'
import { supabase } from './supabase'
import { categoryCreated, existingCategory, newCategory, questions, reasonAnswered, reasonText, receive, tell, tellRequest, toldRow, type TellEntry } from './tell'
import type { Account, Card, Category, Transaction } from './types'

vi.mock('./supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }))

// Not in a beforeEach: the lines below are dated while this file loads.
vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) })

const account = (id: string, o: Partial<Account> = {}): Account => ({
  id: `id-${id}`, name: id, icon: 'icon:bank', color: '#000000', initial_balance_cents: 0, exclude_from_total: false, currency: 'BRL', archived: false, created_at: '', ...o,
})
const card = (id: string, o: Partial<Card> = {}): Card => ({
  id: `id-${id}`, name: id, icon: 'bank:nubank', color: '#820ad1', limit_cents: 100000,
  closing_day: 3, due_day: 10, payment_account_id: 'id-nubank', currency: 'BRL', archived: false, created_at: '', ...o,
})
const category = (id: string, o: Partial<Category> = {}): Category => ({
  id: `id-${id}`, kind: 'expense', name: id, icon: 'more', color: '#d4d4d4', parent_id: null, archived: false, created_at: '', ...o,
})

const active = [account('nubank'), account('inter'), account('savings'), account('wise', { currency: 'CAD' })]
const accounts = [account('closed', { archived: true }), ...active]
const cards = [card('nubank card'), card('lost card', { archived: true }), card('gold card')]
const activeCards = [cards[0], cards[2]]
const categories = [
  category('purchases'),
  category('groceries'),
  category('home', { icon: 'home', color: '#4a90e2' }),
  category('kids', { archived: true }),
  category('school', { parent_id: 'id-kids' }),
  category('bars'),
  category('rent', { parent_id: 'id-home', icon: 'home', color: '#4a90e2' }),
  category('other income', { kind: 'income' }),
]
// The refs those get, counting only the ones still in use.
const A = { nubank: 'a1', inter: 'a2', savings: 'a3', wise: 'a4' }
const C = { nubank: 'c1', gold: 'c2' }
const K = { purchases: 'k1', groceries: 'k2', home: 'k3', bars: 'k4', rent: 'k5', otherIncome: 'k6' }

const past = (o: Partial<Transaction>): Transaction => ({
  id: 'id-tx', created_at: '', kind: 'expense', description: '', amount_cents: 6490, date: '2026-12-20', paid: true,
  account_id: 'id-nubank', to_account_id: null, card_id: null, invoice_month: null, category_id: null, notes: 'secret',
  series_id: null, series_index: null, tag_ids: [], attachments: [], ...o,
})
const txs = [
  past({ description: 'Júlia', date: '2026-12-10', account_id: 'id-nubank', category_id: 'id-bars' }),
  past({ description: 'julia', date: '2026-12-01', account_id: 'id-inter', category_id: 'id-groceries' }),
  past({ description: 'Pinheiro', date: '2026-12-20', account_id: null, card_id: 'id-nubank card', category_id: 'id-groceries' }),
  past({ description: 'Sandelly', date: '2026-12-05', account_id: 'id-inter', category_id: 'id-groceries' }),
  past({ description: 'Farmácia', date: '2026-12-04', account_id: 'id-closed', category_id: 'id-kids' }),
  past({ description: 'Acme', date: '2026-12-03', kind: 'income', category_id: 'id-other income' }),
  past({ description: 'Transferência', date: '2026-12-02', kind: 'transfer', account_id: 'id-inter', to_account_id: 'id-savings' }),
]

const entry = (o: Partial<TellEntry> = {}): TellEntry => ({
  kind: 'expense', description: 'Padaria', notes: null, amount: 10, currency: null, landed: null, date: null, paid: null, source: null, to: null,
  category: null, category_from_text: false, new_category: null, installments: null, every: null, pix_to_person: false, ...o,
})
const { known } = tellRequest('', accounts, cards, categories, txs)
const fill = (o: Partial<TellEntry>) => toldRow(entry(o), tellRequest('', accounts, cards, categories, txs).known)
const asks = (row: SeveralRow) => questions(rowDraft(row, active, activeCards), row.told)
const moving = { name: 'Moving', under: K.home, icon: 'car' }

describe('what is sent to Claude', () => {
  it('names what the person has, under refs made for this request, and nothing else', () => {
    expect(tellRequest('pix julia 15', accounts, cards, categories, txs).body).toEqual({
      text: 'pix julia 15',
      today: '2026-12-28',
      accounts: [
        { ref: 'a1', name: 'nubank', currency: 'BRL' }, { ref: 'a2', name: 'inter', currency: 'BRL' },
        { ref: 'a3', name: 'savings', currency: 'BRL' }, { ref: 'a4', name: 'wise', currency: 'CAD' },
      ],
      cards: [{ ref: 'c1', name: 'nubank card' }, { ref: 'c2', name: 'gold card' }],
      categories: [
        { ref: 'k1', kind: 'expense', name: 'purchases', under: null }, { ref: 'k2', kind: 'expense', name: 'groceries', under: null },
        { ref: 'k3', kind: 'expense', name: 'home', under: null }, { ref: 'k4', kind: 'expense', name: 'bars', under: null },
        { ref: 'k5', kind: 'expense', name: 'rent', under: 'k3' }, { ref: 'k6', kind: 'income', name: 'other income', under: null },
      ],
      icons: Object.keys(CATEGORY_ICONS),
      // The most used first, then the latest; expenses, then income.
      names: ['Júlia', 'Pinheiro', 'Sandelly', 'Farmácia', 'Acme'],
    })
  })
  it('has up to 100 past names of expenses, and as many of income', () => {
    const shops = Array.from({ length: 101 }, (_, i) => past({ description: `Loja ${i}` }))
    const { names } = tellRequest('', accounts, cards, categories, [...shops, past({ description: 'Acme', kind: 'income' })]).body
    expect(names).toHaveLength(101)
    expect(names[100]).toBe('Acme')
  })
  it('goes to the function with the signal that can stop it', async () => {
    const invoke = vi.mocked(supabase.functions.invoke)
    const { signal } = new AbortController()
    invoke.mockResolvedValueOnce({ data: { entries: [entry()] }, error: null })
    const { body } = tellRequest('padaria 10', accounts, cards, categories, txs)
    expect(await tell(body, signal)).toEqual([entry()])
    expect(invoke).toHaveBeenCalledExactlyOnceWith('tell-tally', { body, signal })
  })
  it('gives null for any error, and an empty list when the text has no entries', async () => {
    const invoke = vi.mocked(supabase.functions.invoke)
    const { body } = tellRequest('oi', accounts, cards, categories, txs)
    invoke.mockResolvedValueOnce({ data: null, error: new Error('502') })
    expect(await tell(body)).toBeNull()
    invoke.mockResolvedValueOnce({ data: { entries: [] }, error: null })
    expect(await tell(body)).toEqual([])
  })
})

describe('the account or card of a line', () => {
  it('is the one in the text, even when last time was another', () => {
    expect(fill({ description: 'Pinheiro', source: A.inter })).toMatchObject({ accountId: 'id-inter', touched: { source: true } })
    expect(fill({ description: 'Pinheiro', source: C.gold })).toMatchObject({ accountId: 'id-gold card', touched: { source: true } })
  })
  it('is otherwise the one of the latest entry with the same name, marked as last time', () => {
    const row = fill({ description: 'julia' })
    expect(row).toMatchObject({ description: 'Júlia', accountId: 'id-nubank', touched: { source: false } })
    expect(row.picked?.last.date).toBe('2026-12-10')
    expect(fill({ description: 'pinheiro' })).toMatchObject({ description: 'Pinheiro', accountId: 'id-nubank card' })
  })
  it('is the one of the same name, however many longer names come before it', () => {
    const longer = Array.from({ length: 101 }, (_, i) => past({ description: `Pinheiro ${i}`, date: '2026-12-21', account_id: 'id-inter' }))
    const { known } = tellRequest('', accounts, cards, categories, [...txs, ...longer])
    expect(toldRow(entry({ description: 'pinheiro' }), known)).toMatchObject({ description: 'Pinheiro', accountId: 'id-nubank card' })
  })
  it('is asked when the name only looks alike, or was of another kind', () => {
    expect(fill({ description: 'Pinheiro Centro' })).toMatchObject({ description: 'Pinheiro Centro', accountId: null, picked: null })
    expect(fill({ description: 'Pinh' })).toMatchObject({ description: 'Pinh', accountId: null, picked: null })
    expect(fill({ description: 'Pinheiro', kind: 'income' })).toMatchObject({ accountId: null, picked: null })
    expect(asks(fill({ description: 'Pinheiro Centro' }))).toEqual(['source'])
  })
  it('is asked for a purchase in installments whose last time was not on a card', () => {
    const shoes = fill({ description: 'Sandelly', installments: 2 })
    expect(shoes).toMatchObject({ accountId: null, touched: { source: false } })
    expect(asks(shoes)).toEqual(['card'])
    expect(fill({ description: 'Pinheiro', installments: 2 }).accountId).toBe('id-nubank card')
    expect(fill({ description: 'Sandelly', installments: 2, source: A.nubank }).accountId).toBe('id-nubank')
    expect(fill({ description: 'Sandelly' }).accountId).toBe('id-inter')
  })
  it('can be an account for income in installments, which never needs a card', () => {
    expect(fill({ kind: 'income', description: 'Acme', installments: 2 })).toMatchObject({ accountId: 'id-nubank', touched: { source: false } })
    expect(asks(fill({ kind: 'income', installments: 2 }))).toEqual(['source'])
  })
  it('is asked when it is unknown, or was archived since last time', () => {
    for (const source of ['a9', 'c9', 'id-inter', K.home]) expect(fill({ source }), source).toMatchObject({ accountId: null, touched: { source: false } })
    expect(asks(fill({ description: 'Farmácia' }))).toEqual(['source'])
  })
})

describe('the category of a line', () => {
  it('is what the text says it was for, even when last time was another', () => {
    expect(fill({ description: 'Pinheiro', notes: 'Vinho', category: K.bars, category_from_text: true })).toMatchObject({
      categoryId: 'id-bars', notes: 'Vinho', touched: { category: true }, accountId: 'id-nubank card',
    })
  })
  it('is a new one when the text says what it was for and none fits, even when there is a last time', () => {
    const row = fill({ description: 'Pinheiro', category_from_text: true, new_category: moving })
    expect(row).toMatchObject({ categoryId: null, told: { proposed: { name: 'Moving', parentId: 'id-home', icon: 'car' } } })
    expect(asks(row)).toEqual(['category'])
  })
  it('is the one of last time when only the name suggests it, before Claude and its proposal', () => {
    const lastTime = { categoryId: 'id-groceries', touched: { category: false }, told: { proposed: null } }
    expect(fill({ description: 'Pinheiro', category: K.bars })).toMatchObject(lastTime)
    expect(fill({ description: 'Pinheiro', new_category: moving })).toMatchObject(lastTime)
  })
  it('is the one Claude suggests when there was no last time, or it had none still in use', () => {
    expect(fill({ category: K.bars })).toMatchObject({ categoryId: 'id-bars', touched: { category: true } })
    expect(fill({ description: 'Farmácia', category: K.bars })).toMatchObject({ categoryId: 'id-bars', touched: { category: true } })
    expect(asks(fill({ source: A.inter, new_category: moving }))).toEqual(['category'])
  })
  it('stays empty, without a question, when nothing is known about it', () => {
    const row = fill({ source: A.inter })
    expect(row).toMatchObject({ categoryId: null, touched: { category: false } })
    expect(asks(row)).toEqual([])
  })
  it('is not one it does not know, or of the wrong kind', () => {
    expect(fill({ category: 'k9' }).categoryId).toBeNull()
    expect(fill({ category: K.otherIncome, category_from_text: true })).toMatchObject({ categoryId: null, touched: { category: false } })
    expect(fill({ kind: 'income', category: K.otherIncome }).categoryId).toBe('id-other income')
    expect(fill({ category: K.otherIncome, new_category: moving }).told?.proposed?.name).toBe('Moving')
  })
})

describe('a Pix to a person', () => {
  const pix = { description: 'julia', amount: 15, pix_to_person: true }
  it('asks what it was for, whatever the last time was or Claude suggests', () => {
    for (const o of [{}, { category: K.groceries }, { new_category: moving }]) {
      const row = fill({ ...pix, ...o })
      expect(row).toMatchObject({ categoryId: null, accountId: 'id-nubank', touched: { category: false, source: false }, told: { askReason: true, proposed: null } })
      expect(asks(row)).toEqual(['reason'])
    }
  })
  it('takes the category from the reason, never from last time', () => {
    const dinner = { ...pix, notes: 'Jantar', category_from_text: true }
    expect(fill({ ...dinner, category: K.groceries })).toMatchObject({ categoryId: 'id-groceries', touched: { category: true }, told: { askReason: false } })
    expect(asks(fill({ ...dinner, new_category: moving }))).toEqual(['category'])
    expect(fill(dinner)).toMatchObject({ categoryId: null, told: { askReason: false } })
  })
  it('has a reason only when the text says what it was for: a note alone is not one', () => {
    const row = fill({ ...pix, notes: 'Pix', category: K.bars })
    expect(row).toMatchObject({ notes: 'Pix', categoryId: null, told: { askReason: true, proposed: null } })
    expect(asks(row)).toEqual(['reason'])
    expect(asks(fill({ ...pix, category_from_text: true, category: K.bars }))).toEqual([])
  })
})

describe('a category Claude proposes', () => {
  const proposed = (o: Partial<typeof moving>) => fill({ source: A.inter, new_category: { ...moving, ...o } })
  it('is used, not asked, when it already exists in the same place', () => {
    expect(proposed({ name: ' RENT ', under: K.home })).toMatchObject({ categoryId: 'id-rent', touched: { category: true }, told: { proposed: null } })
    expect(proposed({ name: 'Bars', under: null as unknown as string })).toMatchObject({ categoryId: 'id-bars', told: { proposed: null } })
  })
  it('is still new under another category, or when only the other kind has it', () => {
    expect(proposed({ name: 'Rent', under: K.bars }).told?.proposed).toEqual({ name: 'Rent', parentId: 'id-bars', icon: 'car' })
    expect(proposed({ name: 'Other income', under: null as unknown as string }).told?.proposed).toEqual({ name: 'Other income', parentId: null, icon: 'car' })
  })
  it('goes under the main category when its parent is a subcategory', () => {
    expect(proposed({ under: K.rent }).told?.proposed?.parentId).toBe('id-home')
    expect(proposed({ name: 'rent', under: K.rent }).categoryId).toBe('id-rent')
  })
  it('is a main one when its parent is unknown or of the other kind', () => {
    expect([proposed({ under: 'k9' }), proposed({ under: K.otherIncome })].map((r) => r.told?.proposed?.parentId)).toEqual([null, null])
  })
  it('is ignored without a name', () => {
    expect(asks(proposed({ name: ' ' }))).toEqual([])
  })
})

describe('a transfer Claude read', () => {
  const move = { kind: 'transfer' as const, description: '', amount: 500 }
  it('has the usual name, both sides and nothing to ask', () => {
    const row = fill({ ...move, source: A.nubank, to: A.savings, category: K.home, new_category: moving, pix_to_person: true })
    expect(row).toMatchObject({
      kind: 'transfer', description: 'Transferência', amount: 50000, accountId: 'id-nubank', toAccountId: 'id-savings', categoryId: null, picked: null,
      touched: { category: false, source: true }, told: { askReason: false, proposed: null },
    })
    expect(asks(row)).toEqual([])
  })
  it('keeps what landed in the other currency', () => {
    expect(fill({ ...move, source: A.nubank, to: A.wise, landed: 57.35 }).toAmount).toBe(5735)
    expect(fill({ source: A.nubank, landed: 57.35, to: A.wise })).toMatchObject({ kind: 'expense', toAmount: 0, toAccountId: null })
  })
  it('leaves a side empty when it was not given, was a card, or was the same account', () => {
    expect(fill({ ...move, to: A.savings })).toMatchObject({ accountId: null, toAccountId: 'id-savings', touched: { source: false } })
    expect(fill({ ...move, source: C.nubank, to: C.gold })).toMatchObject({ accountId: null, toAccountId: null })
    expect(fill({ ...move, source: A.nubank, to: A.nubank })).toMatchObject({ accountId: 'id-nubank', toAccountId: null })
    expect(asks(fill(move))).toEqual([])
  })
})

describe('the amount, date, type and payment of a line', () => {
  it('turns the amount into cents, and leaves it empty when there is none', () => {
    expect([230.4, 19.99, 1200, 0.1 + 0.2].map((amount) => fill({ amount }).amount)).toEqual([23040, 1999, 120000, 30])
    expect([null, 0, -15].map((amount) => fill({ amount }).amount)).toEqual([0, 0, 0])
    expect(fill({ amount: 100, installments: 2 }).amount).toBe(10000)
  })
  it('is dated on the day it was written, unless the text gives another', () => {
    const yesterday = { ...known, today: '2026-12-27' }
    expect(toldRow(entry(), yesterday).date).toBe('2026-12-27')
    expect(toldRow(entry({ date: '2026-12-20' }), yesterday).date).toBe('2026-12-20')
  })
  it('asks for the date to be finished when the day does not exist', () => {
    for (const date of ['2026-02-30', '2026-13-01', '20/12', '']) {
      const draft = rowDraft(fill({ date, source: A.nubank }), active, activeCards)
      expect(draft.date, date).toBe('')
      expect(draftProblem(draft, draftDetails(draft, active, activeCards))).toBe('enterDate')
    }
    expect(fill({ date: '2028-02-29' }).date).toBe('2028-02-29')
  })
  it('is in installments only for a number the form offers', () => {
    const repeats = [0, 1, 2, 72, 73, 2.5].map((installments) => fill({ installments }).repeat)
    expect(repeats).toEqual([
      null, null, { kind: 'installment', period: 'monthly', installments: 2 }, { kind: 'installment', period: 'monthly', installments: 72 }, null, null,
    ])
    expect(fill({ installments: 3, every: 'weekly' }).repeat).toEqual({ kind: 'installment', period: 'weekly', installments: 3 })
  })
  it('is recurring when only how often is given', () => {
    expect(fill({ every: 'yearly' }).repeat).toMatchObject({ kind: 'fixed', period: 'yearly' })
    expect(fill({ every: 'monthly', installments: 73 }).repeat).toBeNull()
    expect(fill({}).repeat).toBeNull()
  })
  it('is paid or not only when the text says so', () => {
    expect([true, false, null].map((paid) => fill({ paid }).paid)).toEqual([true, false, null])
  })
})

describe('an amount and the currency the text gives it in', () => {
  const usd = { account: 'a5', card: 'c3' }
  const { known } = tellRequest(
    '', [...accounts, account('dollars', { currency: 'USD' })], [...cards, card('dollar card', { currency: 'USD' })], categories, [...txs, past({ description: 'Uber', account_id: 'id-dollars' })],
  )
  const row = (o: Partial<TellEntry>) => toldRow(entry({ amount: 20, ...o }), known)
  it('stays when the text names no currency, or the one of the account or card', () => {
    expect(row({ description: 'Uber' })).toMatchObject({ accountId: 'id-dollars', amount: 2000 })
    expect(row({ description: 'Uber', currency: 'USD' })).toMatchObject({ accountId: 'id-dollars', amount: 2000 })
    expect(row({ currency: 'USD', source: usd.card })).toMatchObject({ accountId: 'id-dollar card', amount: 2000 })
    expect(row({ description: 'Uber', currency: 'BRL', source: A.nubank })).toMatchObject({ accountId: 'id-nubank', amount: 2000 })
  })
  it('is left empty when the account or card, named or of last time, is in another', () => {
    expect(row({ description: 'Uber', currency: 'BRL' })).toMatchObject({ accountId: 'id-dollars', amount: 0 })
    expect(row({ description: 'Uber', currency: 'USD', source: A.nubank })).toMatchObject({ accountId: 'id-nubank', amount: 0 })
    expect(row({ currency: 'BRL', source: usd.card })).toMatchObject({ accountId: 'id-dollar card', amount: 0 })
    expect(row({ currency: 'JPY', source: A.nubank })).toMatchObject({ accountId: 'id-nubank', amount: 0 })
  })
  it('is in reais when there is no account or card yet', () => {
    expect(row({ currency: 'USD' })).toMatchObject({ accountId: null, amount: 0 })
    expect(row({ currency: 'BRL' })).toMatchObject({ accountId: null, amount: 2000 })
  })
  it('is, in a transfer, in the currency of the account the money leaves', () => {
    const move = { kind: 'transfer' as const, description: '', source: A.nubank, to: usd.account, landed: 4 }
    expect(row({ ...move, currency: 'BRL' })).toMatchObject({ amount: 2000, toAmount: 400 })
    expect(row({ ...move, currency: 'USD' })).toMatchObject({ amount: 0, toAmount: 400 })
    expect(row({ ...move, currency: 'USD', source: usd.account, to: A.nubank })).toMatchObject({ accountId: 'id-dollars', amount: 2000 })
  })
})

describe('the six sentences of the design', () => {
  const rows = [
    entry({ description: 'sandelly', notes: 'Rasteirinha', amount: 100, date: '2026-12-20', category: K.purchases, category_from_text: true, installments: 2 }),
    entry({ description: 'Julia', amount: 15, pix_to_person: true }),
    entry({ description: 'Pinheiro', amount: 230.4, date: '2026-12-27', source: C.nubank, category: K.groceries, category_from_text: true }),
    entry({ kind: 'transfer', description: '', amount: 500, source: A.nubank, to: A.savings }),
    entry({ description: 'Zé Fretes', notes: 'Moving truck', amount: 350, source: A.inter, category_from_text: true, new_category: moving }),
    entry({ kind: 'income', description: 'Design freelance', amount: 1200, source: A.inter, category: K.otherIncome, category_from_text: true }),
  ].map((e) => toldRow(e, known))

  it('become six lines', () => {
    const line = (r: SeveralRow) => [r.kind, r.description, r.notes, r.amount, r.date, r.accountId, r.toAccountId, r.categoryId, r.repeat?.installments ?? null]
    expect(rows.map(line)).toEqual([
      ['expense', 'Sandelly', 'Rasteirinha', 10000, '2026-12-20', null, null, 'id-purchases', 2],
      ['expense', 'Júlia', '', 1500, '2026-12-28', 'id-nubank', null, null, null],
      ['expense', 'Pinheiro', '', 23040, '2026-12-27', 'id-nubank card', null, 'id-groceries', null],
      ['transfer', 'Transferência', '', 50000, '2026-12-28', 'id-nubank', 'id-savings', null, null],
      ['expense', 'Zé Fretes', 'Moving truck', 35000, '2026-12-28', 'id-inter', null, null, null],
      ['income', 'Design freelance', '', 120000, '2026-12-28', 'id-inter', null, 'id-other income', null],
    ])
  })
  it('leave three questions: the card, the reason and the new category', () => {
    expect(rows.map(asks)).toEqual([['card'], ['reason'], [], [], ['category'], []])
  })
})

describe('the questions of a line', () => {
  const both = fill({ installments: 2, new_category: moving })
  it('can be two, and each goes away when its field is filled', () => {
    expect(asks(both)).toEqual(['card', 'category'])
    expect(asks({ ...both, accountId: 'id-gold card' })).toEqual(['category'])
    expect(asks({ ...both, categoryId: 'id-bars' })).toEqual(['card'])
    expect(asks({ ...both, accountId: 'id-inter', categoryId: 'id-bars' })).toEqual([])
    expect(asks({ ...fill({ description: 'julia', pix_to_person: true }), categoryId: 'id-bars' })).toEqual([])
  })
  it('follow the line: one-time asks for an account or card, and an archived card is asked again', () => {
    expect(asks({ ...both, repeat: null })).toEqual(['source', 'category'])
    expect(asks({ ...both, accountId: 'id-lost card' })).toEqual(['card', 'category'])
  })
  it('are gone when the kind is changed by hand', () => {
    expect(asks({ ...both, ...kindPatch(both, 'income', active) })).toEqual([])
    expect(asks({ ...both, ...kindPatch(both, 'transfer', active) })).toEqual([])
    expect(asks({ ...both, ...kindPatch(both, 'expense', active) })).toEqual(['card', 'category'])
  })
  it('are never asked on a line typed by hand, which Claude leaves blank', () => {
    expect(asks({ ...blankRow(), description: 'Padaria' })).toEqual([])
    expect(isStarted({ ...blankRow(), told: { askReason: true, proposed: null, createdId: null } })).toBe(false)
  })
})

describe('the reason of a Pix', () => {
  // The answer is already the note while Claude reads it.
  const row = { ...fill({ description: 'julia', amount: 15, pix_to_person: true }), id: 'julia', notes: 'dinner' }
  const answered = (e: TellEntry | undefined, from: SeveralRow = row) => reasonAnswered(from, 'dinner', e, known)
  it('is read together with the line', () => {
    expect(reasonText({ ...row, description: 'Julia' }, 'dinner')).toBe('pix Julia 15.00: dinner')
  })
  it('becomes the note, and brings only the category', () => {
    const read = entry({ description: 'Bar do Zé', notes: 'Dinner', amount: 99, date: '2026-01-01', source: A.inter, category: K.bars, paid: false })
    expect(answered(read)).toEqual({ ...row, notes: 'Dinner', categoryId: 'id-bars', touched: { category: true, source: false }, told: { askReason: false, proposed: null, createdId: null } })
    expect(answered({ ...read, notes: null }).notes).toBe('dinner')
  })
  it('can lead to a new category, asked next', () => {
    const next = answered(entry({ notes: 'Moving truck', new_category: moving }))
    expect(next).toMatchObject({ notes: 'Moving truck', categoryId: null, told: { proposed: { name: 'Moving', parentId: 'id-home', icon: 'car' } } })
    expect(asks(next)).toEqual(['category'])
  })
  it('is still the note when Claude does not answer, and the category is left to pick', () => {
    expect(answered(undefined)).toMatchObject({ notes: 'dinner', categoryId: null, touched: { category: false } })
    expect(asks(answered(undefined))).toEqual([])
  })
  it('leaves a category picked meanwhile, and a line whose kind changed meanwhile', () => {
    const picked = { ...row, categoryId: 'id-groceries', touched: { category: true, source: false } }
    expect(answered(entry({ notes: 'Dinner', category: K.bars }), picked)).toMatchObject({ notes: 'Dinner', categoryId: 'id-groceries', touched: { category: true } })
    const income = { ...row, ...kindPatch(row, 'income', active) }
    expect(answered(entry({ notes: 'Dinner', category: K.bars }), income)).toEqual(income)
  })
  it('leaves a note changed meanwhile', () => {
    for (const notes of ['Dinner with Ana', '']) {
      expect(answered(entry({ notes: 'Dinner', category: K.bars }), { ...row, notes })).toMatchObject({ notes, categoryId: 'id-bars', told: { askReason: false } })
      expect(answered(undefined, { ...row, notes }).notes).toBe(notes)
    }
  })
  it('is read once, even if it was sent twice', () => {
    const once = answered(entry({ notes: 'Dinner', category: K.bars }))
    expect(answered(entry({ notes: 'Lunch', category: K.groceries }), once)).toEqual(once)
    const uncategorized = answered(entry())
    expect(answered(entry({ category: K.groceries }), uncategorized)).toEqual(uncategorized)
  })
})

describe('creating the proposed category', () => {
  it('copies the icon and color of its parent', () => {
    expect(newCategory('expense', { name: 'Moving', parentId: 'id-home', icon: 'car' }, categories)).toEqual({
      kind: 'expense', name: 'Moving', icon: 'home', color: '#4a90e2', parent_id: 'id-home', archived: false,
    })
  })
  it('gives a main one the proposed icon, or the usual one when there is no such icon', () => {
    const main = (icon: string) => newCategory('income', { name: 'Prizes', parentId: null, icon }, categories)
    expect(main('trophy')).toEqual({ kind: 'income', name: 'Prizes', icon: 'trophy', color: '#d4d4d4', parent_id: null, archived: false })
    expect([main('truck').icon, main('toString').icon]).toEqual(['more', 'more'])
  })
  it('finds it when it was made meanwhile, so it is not made twice', () => {
    const rent = newCategory('expense', { name: ' RENT ', parentId: 'id-home', icon: 'car' }, categories)
    expect(existingCategory(categories, rent)?.id).toBe('id-rent')
    for (const other of [{ kind: 'income' as const }, { parent_id: null }, { parent_id: 'id-bars' }, { name: 'Rents' }]) {
      expect(existingCategory(categories, { ...rent, ...other }), JSON.stringify(other)).toBeUndefined()
    }
    expect(existingCategory(categories, { ...rent, name: 'kids', parent_id: null }), 'archived').toBeUndefined()
  })
  it('answers every line that was proposed the same one, and no other', () => {
    const line = (o: Partial<TellEntry>, more: Partial<SeveralRow> = {}) => ({ ...fill({ source: A.inter, new_category: moving, ...o }), ...more })
    const prizes = { name: 'Prizes', under: null, icon: 'trophy' }
    const rows = [
      line({}), line({ new_category: { ...moving, name: 'MOVING', icon: 'bus' } }), line({}, { categoryId: 'id-bars' }), line({ new_category: { ...moving, under: K.bars } }),
      line({ new_category: { ...moving, name: 'Tools' } }), line({ new_category: prizes }), line({ kind: 'income', new_category: prizes }), blankRow(),
    ]
    const created = (o: Partial<Category>) => categoryCreated(rows, category('new', o))
    const underHome = created({ name: 'Moving', parent_id: 'id-home' })
    expect(underHome.map((r) => r.categoryId)).toEqual(['id-new', 'id-new', 'id-bars', null, null, null, null, null])
    expect(underHome[1]).toMatchObject({ touched: { category: true, source: true }, told: { createdId: 'id-new' } })
    expect(created({ name: 'Prizes', kind: 'income' }).map((r) => r.categoryId)).toEqual([null, null, 'id-bars', null, null, null, 'id-new', null])
  })
})

describe('the list when Claude answers', () => {
  const typed = { ...blankRow(), description: 'Padaria' }
  const reading = new AbortController()
  const waiting: SeveralList = {
    rows: [blankRow(), typed, blankRow(), blankRow()], status: 'failed', tell: { open: true, text: 'pix julia 15', problem: null, reading },
  }
  const julia = fill({ description: 'julia' })
  const mercado = fill({ description: 'Mercado' })

  it('gets the new lines after the ones already started, with one blank line at the end', () => {
    const next = receive(waiting, reading, [julia, mercado])
    expect(next.rows.slice(0, 3)).toEqual([typed, julia, mercado])
    expect(next.rows).toHaveLength(4)
    expect(isStarted(next.rows[3])).toBe(false)
    expect(next).toMatchObject({ status: 'editing', tell: { open: false, text: '', problem: null, reading: null } })
  })
  it('stays as it was when Claude fails or finds nothing, with the text kept', () => {
    expect(receive(waiting, reading, null)).toEqual({ ...waiting, tell: { open: true, text: 'pix julia 15', problem: 'failed', reading: null } })
    expect(receive(waiting, reading, [])).toEqual({ ...waiting, tell: { open: true, text: 'pix julia 15', problem: 'nothing', reading: null } })
  })
  it('counts entries with nothing in them as nothing found', () => {
    const empty = fill({ description: '', amount: null })
    expect(receive(waiting, reading, [empty, empty])).toEqual({ ...waiting, tell: { open: true, text: 'pix julia 15', problem: 'nothing', reading: null } })
    expect(receive(waiting, reading, [empty, julia]).rows.slice(0, -1)).toEqual([typed, julia])
  })
  it('ignores an answer after Stop, after another request started and after signing out', () => {
    const stopped = { ...waiting, tell: { ...waiting.tell, reading: null } }
    const again = { ...waiting, tell: { ...waiting.tell, reading: new AbortController() } }
    for (const list of [stopped, again, newList()]) {
      expect(receive(list, reading, [julia])).toBe(list)
      expect(receive(list, reading, null)).toBe(list)
    }
  })
})

describe('the texts that count questions', () => {
  afterEach(() => setLanguage('pt-BR'))
  it('spell the number up to ten', () => {
    expect([1, 2, 10, 11].map(t().several.questions)).toEqual(['Uma pergunta rápida', 'Duas perguntas rápidas', 'Dez perguntas rápidas', '11 perguntas rápidas'])
    setLanguage('en')
    expect([1, 3, 10, 11].map(t().several.questions)).toEqual(['One quick question', 'Three quick questions', 'Ten quick questions', '11 quick questions'])
  })
})
