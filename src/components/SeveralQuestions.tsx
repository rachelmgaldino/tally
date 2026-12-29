import { Check, Plus } from 'lucide-react'
import { useState } from 'react'
import type { Draft } from '../lib/draft'
import { t } from '../lib/i18n'
import type { SeveralRow } from '../lib/several'
import { newCategory, type Ask } from '../lib/tell'
import type { Account, Card, Category, CategoryKind, NewCategory } from '../lib/types'
import { AccountAvatar, AccountIcon, CategoryIcon } from './Avatars'
import { CategorySelect, CurrencyTag } from './Selects'

export interface Question {
  row: SeveralRow
  draft: Draft
  ask: Ask
}

interface Props {
  accounts: Account[]
  cards: Card[]
  categories: Category[]
  onChange: (row: SeveralRow, patch: Partial<SeveralRow>) => void
  onReason: (row: SeveralRow, reason: string) => Promise<void>
  onCreate: (category: NewCategory) => void
  creating: boolean
  onNewCategory: (row: SeveralRow) => void
}

/** What Claude couldn't tell from the text, asked above the list. Each question goes away once its line has the answer. */
export function SeveralQuestions({ questions, inert, ...props }: Props & { questions: Question[]; inert: boolean }) {
  return (
    <section className="card sv-ask" inert={inert}>
      <h2>{t().several.questions(questions.length)}</h2>
      {questions.map((q) => <QuestionLine key={q.row.id + q.ask} {...q} {...props} />)}
    </section>
  )
}

function QuestionLine({ row, draft, ask, accounts, cards, categories, onChange, onReason, onCreate, creating, onNewCategory }: Props & Question) {
  const s = t().several
  const [reason, setReason] = useState('')
  const [reading, setReading] = useState(false)
  const name = draft.description || t().common.kinds[draft.kind]
  const pickSource = (accountId: string) => onChange(row, { accountId, touched: { ...row.touched, source: true } })
  async function answer(ev: React.SubmitEvent) {
    ev.preventDefault()
    if (!reason.trim()) return
    setReading(true)
    await onReason(row, reason.trim())
    setReading(false)
  }

  if (ask === 'reason') {
    return (
      <form className="sv-ask-line" onSubmit={answer}>
        <div><b>{name}:</b> {s.ask.reason}<small>{reading ? s.reading : s.reasonHint}</small></div>
        <div>
          <input className="input" aria-label={s.reasonLabel(name)} placeholder={s.reasonPlaceholder} value={reason} readOnly={reading} onChange={(ev) => setReason(ev.target.value)} />
          <button className="btn" disabled={reading}><Check size={18} /> {s.answer}</button>
        </div>
      </form>
    )
  }
  if (ask === 'category') {
    const kind = draft.kind as CategoryKind
    const category = newCategory(kind, row.told!.proposed!, categories)
    const parent = categories.find((c) => c.id === category.parent_id)
    return (
      <div className="sv-ask-line">
        <div>
          <b>{name}:</b> {s.ask.category(draft.notes.trim())}
          <div className="sv-ask-new">
            <CategoryIcon icon={category.icon} color={category.color} size={36} />
            <span><b>{category.name}</b><small>{parent ? s.newSub(parent.name) : s.newMain}</small></span>
          </div>
        </div>
        <div>
          <button type="button" className="btn" disabled={creating} onClick={() => onCreate(category)}><Plus size={18} /> {s.create(category.name)}</button>
          <CategorySelect categories={categories} kind={kind} value={null} placeholder={s.chooseAnother} onNew={() => onNewCategory(row)}
            onChange={(categoryId) => onChange(row, { categoryId, touched: { ...row.touched, category: true } })} />
        </div>
      </div>
    )
  }
  const grouped = ask === 'source' && cards.length > 0
  return (
    <div className="sv-ask-line">
      <div><b>{name}:</b> {s.ask[ask]}</div>
      <div>
        {grouped && <div className="picker-group">{t().form.accounts}</div>}
        {ask === 'source' && accounts.map((a) => (
          <button type="button" key={a.id} className="btn" onClick={() => pickSource(a.id)}><AccountAvatar account={a} size={24} /> {a.name}<CurrencyTag of={a} /></button>
        ))}
        {grouped && <div className="picker-group">{t().form.cards}</div>}
        {cards.map((c) => (
          <button type="button" key={c.id} className="btn" onClick={() => pickSource(c.id)}><AccountIcon icon={c.icon} color={c.color} size={24} square /> {c.name}<CurrencyTag of={c} /></button>
        ))}
      </div>
    </div>
  )
}
