import { ArrowLeftRight, ArrowRight, ChevronDown, ChevronUp, CreditCard, Minus, Paperclip, Plus, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { formatSize, MAX_ATTACHMENT_BYTES } from '../lib/attachments'
import { INVOICE_SHIFTS, invoiceFor, shiftInvoice, toMonth } from '../lib/cards'
import { dayMonth, monthName, monthTitle, shortDate, today } from '../lib/dates'
import type { Draft, DraftDetails } from '../lib/draft'
import { t } from '../lib/i18n'
import { formatCents, isForeign, MINUS, symbol } from '../lib/money'
import { useCategories, useTransactions } from '../lib/queries'
import { INSTALLMENT_COUNTS, PERIOD_ORDER, splitInstallments } from '../lib/series'
import { kindPatch, suggestionPatch, type Plan, type SeveralRow as Row } from '../lib/several'
import { fold } from '../lib/suggest'
import type { Ask } from '../lib/tell'
import { tone } from '../lib/theme'
import type { Account, Card, NewTransaction, Period } from '../lib/types'
import { CategoryAvatar } from './Avatars'
import { DescriptionField } from './DescriptionField'
import { Popover } from './Picker'
import { AccountSelect, CategorySelect, SourceSelect } from './Selects'
import { KINDS } from './Sidebar'
import { TagInput } from './TagInput'
import { useToast } from './Toast'
import { MoneyInput, Segmented } from './ui'

/** The square at the start of a line that has no category yet. */
const SQUARES = {
  expense: [Minus, 'var(--pink)'],
  income: [Plus, 'var(--green)'],
  transfer: [ArrowLeftRight, 'var(--blue)'],
} as const

/** One line of "Add several". Its cells are always fields; once the line is complete, the styles show them as plain text. */
export function SeveralRow({
  row, draft, details, plan, asks, done, accounts, cards, onChange, onRemove, onNewCategory,
}: {
  row: Row
  draft: Draft
  details: DraftDetails
  /** What the line saves; null while it's blank or missing something. */
  plan: Plan | null
  /** What Tally still asks about the line. */
  asks: Ask[]
  /** Nothing is missing, or only what is being asked. */
  done: boolean
  accounts: Account[]
  cards: Card[]
  onChange: (patch: Partial<Row>) => void
  /** Left out on the last line, which is always blank. */
  onRemove?: () => void
  onNewCategory: () => void
}) {
  const s = t().several
  const f = t().form
  const e = t().entries
  const kinds = t().common.kinds
  const { data: categories = [] } = useCategories()
  const { data: txs = [] } = useTransactions()
  const [more, setMore] = useState(false)
  const { kind } = draft
  const { card, fromAccount, toAccount, currency, toCurrency, crossing } = details
  const category = categories.find((c) => c.id === draft.categoryId)
  const parent = categories.find((c) => c.id === category?.parent_id)
  const picked = row.picked && fold(row.picked.description) === fold(row.description) ? row.picked : null
  const [Square, squareColor] = SQUARES[kind]
  const sign = kind === 'transfer' || !draft.amount ? '' : kind === 'income' ? '+' : MINUS
  const day = !draft.date ? f.date : draft.date === today() ? t().common.today
    : draft.date.slice(0, 4) === today().slice(0, 4) ? dayMonth(draft.date) : shortDate(draft.date)
  const askSource = asks.find((a) => a === 'card' || a === 'source')
  const askCategory = asks.find((a) => a === 'reason' || a === 'category')
  const proposed = askCategory === 'category' && row.told?.proposed
  const proposedParent = proposed && categories.find((c) => c.id === proposed.parentId)
  const categoryNote = category && (category.id === row.told?.createdId ? s.newCategoryNote : picked && !row.touched.category && s.lastTime)
  const sourceNote = !askSource && (picked && !row.touched.source ? s.lastTime : card && plan && billsNote(plan))
  const cell = (filled: boolean) => (filled ? 'filled' : undefined)

  return (
    <>
      <tr className={done ? 'done' : undefined}>
        <th scope="row" className={cell(!!draft.description)}>
          <div className="sv-what">
            <Popover
              popClassName="menu-dark kinds-menu"
              trigger={(on, toggle) => (
                <button type="button" onClick={toggle} aria-expanded={on} aria-label={s.changeKind(kinds[kind])} title={s.changeKind(kinds[kind])}>
                  {category || askCategory ? <CategoryAvatar category={parent ?? category} size={40} />
                    : <span className="avatar cat" style={{ width: 40, height: 40, background: squareColor }}><Square size={18} strokeWidth={2.5} /></span>}
                </button>
              )}
            >
              {(close) => KINDS.map(([k, Icon, color]) => (
                <button type="button" key={k} className="toned" style={tone(color)} onClick={() => { close(); onChange(kindPatch(row, k, accounts)) }}>
                  <Icon size={18} /> {kinds[k]}
                </button>
              ))}
            </Popover>
            <div className="sv-cell">
              <DescriptionField bare placeholder={s.namePlaceholder} value={draft.description} onChange={(description) => onChange({ description })}
                kind={kind} txs={txs} categories={categories} accounts={accounts} cards={cards}
                picked={picked} onPick={(sg) => onChange(suggestionPatch(row, sg, accounts, cards))} suggest={kind !== 'transfer'} />
              <button type="button" className="sv-note" onClick={() => setMore(true)}>{draft.notes.trim() || s.addNote}</button>
            </div>
          </div>
        </th>
        {kind === 'transfer' ? (
          <td colSpan={2} className={cell(true)}>
            <div className="sv-transfer">
              <AccountSelect accounts={accounts.filter((a) => a.id !== draft.toAccountId)} value={draft.accountId} placeholder={s.fromAccount} iconSize={26}
                onChange={(accountId) => onChange({ accountId, touched: { ...row.touched, source: true } })} />
              <ArrowRight size={16} aria-hidden="true" />
              <AccountSelect accounts={accounts.filter((a) => a.id !== draft.accountId)} value={draft.toAccountId} placeholder={s.toAccount} iconSize={26}
                onChange={(toAccountId) => onChange({ toAccountId })} />
            </div>
          </td>
        ) : (
          <>
            <td className={cell(!!category)}>
              <div className={`sv-cell sv-category ${askCategory ? 'sv-need' : ''}`}>
                <CategorySelect categories={categories} kind={kind} value={draft.categoryId} placeholder={askCategory ? s.askShort[askCategory] : f.category} onNew={onNewCategory}
                  onChange={(categoryId) => onChange({ categoryId, touched: { ...row.touched, category: true } })} />
                {categoryNote && <small>{categoryNote}</small>}
              </div>
              {proposed && <small className="sv-proposed">{proposedParent ? `${proposedParent.name} › ${proposed.name}` : proposed.name}</small>}
            </td>
            <td className={cell(!!draft.accountId)}>
              <div className={`sv-cell sv-source ${askSource ? 'sv-need' : ''}`}>
                <SourceSelect accounts={accounts} cards={cards} value={draft.accountId} iconSize={26}
                  placeholder={askSource ? <>{askSource === 'card' && <CreditCard size={16} />} {s.askShort[askSource]}</> : f.accountOrCardPhone}
                  onChange={(accountId) => onChange({ accountId, touched: { ...row.touched, source: true } })} />
                {sourceNote && <small>{sourceNote}</small>}
              </div>
            </td>
          </>
        )}
        <td className={cell(draft.date !== today())}>
          {/* The browser's own date field sits invisibly over the day, so a click opens its calendar and typing still works. */}
          <div className="input sv-date">
            <span>{day}</span>
            <input type="date" aria-label={f.date} value={draft.date} onChange={(ev) => onChange({ date: ev.target.value })} />
          </div>
        </td>
        <td className={`sv-amount ${kind === 'income' ? 'income' : ''} ${draft.amount ? 'filled' : ''}`}>
          <MoneyInput label={crossing ? f.leftFrom(fromAccount!.name) : f.amount} value={draft.amount} onChange={(amount) => onChange({ amount })}
            prefix={sign + (isForeign({ currency }) ? `${symbol(currency)}\u00a0` : '')} />
          {crossing && (
            <MoneyInput label={f.landedIn(toAccount!.name)} value={draft.toAmount} onChange={(toAmount) => onChange({ toAmount })} prefix={isForeign({ currency: toCurrency }) ? `${symbol(toCurrency)}\u00a0` : ''} />
          )}
        </td>
        <td className={cell(!!draft.repeat)}>
          <TypePicker draft={draft} plan={plan} onChange={(repeat) => onChange({ repeat })} />
        </td>
        <td className={cell(row.paid !== null)}>
          {!card && askSource !== 'card' && (
            <button type="button" className={`paid-btn ${draft.paid && (done || row.paid !== null) ? '' : 'pending'}`} aria-pressed={draft.paid} onClick={() => onChange({ paid: !draft.paid })}
              title={kind === 'transfer' ? (draft.paid ? e.doneTitle : e.pendingDoneTitle) : draft.paid ? e.paidTitle : e.pendingTitle}>
              {draft.paid ? <ThumbsUp size={17} /> : <ThumbsDown size={17} style={{ transform: 'scaleX(-1)' }} />}
            </button>
          )}
        </td>
        <td>
          <div className="sv-end">
            <button type="button" className={`sv-more ${more ? 'toned' : ''}`} style={tone('var(--yellow)')} aria-expanded={more} onClick={() => setMore((v) => !v)}>
              {f.more} {more ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {onRemove && <button type="button" className="sv-remove" aria-label={s.removeRow(draft.description || kinds[kind])} onClick={onRemove}><X size={18} /></button>}
          </div>
        </td>
      </tr>
      {more && (
        <tr className="sv-strip-row">
          <td colSpan={8}><MoreStrip row={row} draft={draft} card={card} onChange={onChange} /></td>
        </tr>
      )}
    </>
  )
}

/** "January bill", "Jan and Feb bills". A recurring purchase names its first one. */
function billsNote({ series, rows }: Plan): string {
  const named = series?.kind === 'installment' ? rows : rows.slice(0, 1)
  return t().several.bills(monthName(named[0].invoice_month!), monthName(named[named.length - 1].invoice_month!), named.length)
}

/** One-time, in installments or recurring. */
function TypePicker({ draft, plan, onChange }: { draft: Draft; plan: Plan | null; onChange: (repeat: Draft['repeat']) => void }) {
  const s = t().several
  const f = t().form
  const { repeat, amount } = draft
  const parts = repeat?.kind === 'installment' ? splitInstallments(amount, repeat.installments) : null
  const times = parts && s.times(parts.length, formatCents(parts[parts.length - 1]))
  const when = (r: NewTransaction) => (r.invoice_month ? s.bill(monthName(r.invoice_month)) : dayMonth(r.date))
  return (
    <div className="sv-cell sv-type-cell">
      <Popover
        popClassName="sv-type"
        trigger={(on, toggle) => (
          <button type="button" className="input" onClick={toggle} aria-expanded={on}>
            <span>{!repeat ? s.oneTime[draft.kind] : parts ? s.installments : s.recurring}</span>
            <ChevronDown size={14} />
          </button>
        )}
      >
        {() => (
          <>
            <b>{s.whatType}</b>
            <Segmented
              value={repeat?.kind ?? 'once'}
              options={[['once', s.oneTime[draft.kind]], ['installment', s.installments], ['fixed', s.recurring]]}
              onChange={(kind) => onChange(kind === 'once' ? null : { period: 'monthly', installments: INSTALLMENT_COUNTS[0], ...repeat, kind })}
            />
            {repeat && parts && (
              <div className="sv-type-line">
                {f.installments}
                <span className="sv-stepper">
                  <button type="button" className="icon-btn sm" aria-label={s.fewer} disabled={parts.length === INSTALLMENT_COUNTS[0]}
                    onClick={() => onChange({ ...repeat, installments: parts.length - 1 })}><Minus size={16} /></button>
                  <span className="money">{parts.length}</span>
                  <button type="button" className="icon-btn sm" aria-label={s.more} disabled={parts.length === INSTALLMENT_COUNTS[INSTALLMENT_COUNTS.length - 1]}
                    onClick={() => onChange({ ...repeat, installments: parts.length + 1 })}><Plus size={16} /></button>
                </span>
              </div>
            )}
            {repeat && (
              <label className="sv-type-line">
                {s.oneEvery}
                <select className="input" value={repeat.period} onChange={(ev) => onChange({ ...repeat, period: ev.target.value as Period })}>
                  {PERIOD_ORDER.map((p) => <option key={p} value={p}>{s.periods[p]}</option>)}
                </select>
              </label>
            )}
            {parts && amount > 0 && (
              <p>
                {amount < parts.length ? f.tooManyInstallments : (
                  <>{times}{parts[0] !== parts[1] && f.firstInstallment(formatCents(parts[0]))}{plan && s.spread(parts.length, when(plan.rows[0]), when(plan.rows[parts.length - 1]))}</>
                )}
              </p>
            )}
          </>
        )}
      </Popover>
      {repeat && <small>{times ?? s.every(s.periods[repeat.period])}</small>}
    </div>
  )
}

/** What "More" opens under the line. */
function MoreStrip({ row, draft, card, onChange }: { row: Row; draft: Draft; card?: Card; onChange: (patch: Partial<Row>) => void }) {
  const s = t().several
  const f = t().form
  const toast = useToast()
  const fileInput = useRef<HTMLInputElement>(null)
  const date = draft.date || today()

  function addFiles(list: File[]) {
    const tooBig = list.find((x) => x.size > MAX_ATTACHMENT_BYTES)
    if (tooBig) toast(f.fileTooBig(tooBig.name, Math.round(MAX_ATTACHMENT_BYTES / 1_000_000)))
    onChange({ files: [...row.files, ...list.filter((x) => x.size <= MAX_ATTACHMENT_BYTES)] })
  }

  return (
    <div className="sv-strip">
      <label className="field sv-strip-note">
        <span className="label">{f.note}</span>
        <input className="input" autoFocus placeholder={s.addNote} value={draft.notes} onChange={(ev) => onChange({ notes: ev.target.value })} />
      </label>
      {card && (
        <label className="field">
          <span className="label">{f.goesToInvoice}</span>
          <select className="input" value={draft.invoiceShift} onChange={(ev) => onChange({ invoiceShift: Number(ev.target.value) })}>
            {INVOICE_SHIFTS.map((n) => <option key={n} value={n}>{monthTitle(toMonth(shiftInvoice(invoiceFor(card, date), n)))}</option>)}
          </select>
        </label>
      )}
      {!card && draft.kind !== 'transfer' && draft.paid && draft.date && (
        <label className="field">
          <span className="label">{f.paidOnLabel(draft.kind === 'income')}</span>
          <input type="date" className="input" value={draft.paidOn ?? ''} max={today()}
            onChange={(ev) => onChange({ paidOn: ev.target.value > today() ? today() : ev.target.value || null })} />
        </label>
      )}
      <div className="field">
        <span className="label">{f.tags}</span>
        <TagInput value={draft.tagIds} onChange={(tagIds) => onChange({ tagIds })} />
      </div>
      <div className="field">
        <span className="label">{f.attachment}</span>
        {row.files.map((x, i) => (
          <div key={`${x.name}-${i}`} className="file-line">
            <Paperclip size={13} /> <span>{x.name}</span> <small>{formatSize(x.size)}</small>
            <button type="button" onClick={() => onChange({ files: row.files.filter((y) => y !== x) })} aria-label={f.remove(x.name)}><X size={13} /></button>
          </div>
        ))}
        <input ref={fileInput} type="file" multiple hidden onChange={(ev) => { addFiles(Array.from(ev.target.files ?? [])); ev.target.value = '' }} />
        <button type="button" className="input muted" onClick={() => fileInput.current?.click()}><Paperclip size={15} /> {s.addFile}</button>
      </div>
    </div>
  )
}
