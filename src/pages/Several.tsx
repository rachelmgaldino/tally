import { ArrowLeft, Check, CircleAlert, RotateCw } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AccountAvatar, AccountIcon } from '../components/Avatars'
import { orderedCategories } from '../components/Selects'
import { SeveralRow } from '../components/SeveralRow'
import { useToast } from '../components/Toast'
import { useTxForm } from '../components/TxFormContext'
import { monthName } from '../lib/dates'
import { draftDetails, draftProblem, draftRow } from '../lib/draft'
import { createEntries, planEntry, useRefresh } from '../lib/entries'
import { t } from '../lib/i18n'
import { currencyOf, formatSigned } from '../lib/money'
import { useAccounts, useCards, useCategories } from '../lib/queries'
import { blankRow, changeRow, isStarted, listChanges, rowDraft, type SeveralRow as Row } from '../lib/several'
import { tone } from '../lib/theme'
import type { CategoryKind } from '../lib/types'
import { CategoryModal } from './settings/Categories'

/** The list being filled in. App keeps it, so it survives a visit to another screen. */
export interface SeveralList {
  rows: Row[]
  status: 'editing' | 'saving' | 'failed'
}

export const newList = (): SeveralList => ({ rows: Array.from({ length: 5 }, blankRow), status: 'editing' })

/** "Adicionar vários" / "Add several": fill in a list of entries, see what it changes, add them all at once. */
export default function Several({ list, setList }: { list: SeveralList; setList: Dispatch<SetStateAction<SeveralList>> }) {
  const s = t().several
  const kinds = t().common.kinds
  const { data: accounts = [] } = useAccounts()
  const { data: cards = [] } = useCards()
  const { data: categories = [] } = useCategories()
  const navigate = useNavigate()
  const toast = useToast()
  const refresh = useRefresh()
  const { ask } = useTxForm()
  const [categoryFor, setCategoryFor] = useState<Row | null>(null)
  const activeAccounts = accounts.filter((a) => !a.archived)
  const activeCards = cards.filter((c) => !c.archived)

  const lines = list.rows.map((row) => {
    const draft = rowDraft(row, activeAccounts, activeCards)
    const details = draftDetails(draft, activeAccounts, activeCards)
    const started = isStarted(row)
    const entry = started && !draftProblem(draft, details) ? { row: draftRow(draft, details), repeat: draft.repeat, files: row.files } : null
    return { row, draft, details, started, entry, plan: entry && planEntry(entry, activeCards) }
  })
  const started = lines.filter((l) => l.started)
  const unfinished = started.filter((l) => !l.entry)
  const entries = lines.flatMap((l) => l.entry ?? [])
  const ready = entries.length > 0 && unfinished.length === 0
  const changes = listChanges(lines.flatMap((l) => l.plan ?? []))
  const failed = list.status === 'failed'

  // A tag or category created just before the click arrives while saving, and must not turn the button back on.
  const change = (id: string, patch: Partial<Row>) =>
    setList((l) => ({ rows: changeRow(l.rows, id, patch), status: l.status === 'saving' ? 'saving' : 'editing' }))
  const remove = (id: string) => setList((l) => ({ rows: l.rows.filter((r) => r.id !== id), status: 'editing' }))

  async function add() {
    setList((l) => ({ ...l, status: 'saving' }))
    let withoutFile
    try {
      withoutFile = await refresh(createEntries(entries, activeCards))
    } catch (e) {
      console.error(e)
      // Signing out meanwhile starts a new list, which has nothing to try again.
      setList((l) => (l.status === 'saving' ? { ...l, status: 'failed' } : l))
      return
    }
    setList(newList())
    navigate('/lancamentos')
    toast(s.added(entries.length))
    if (withoutFile.length) {
      ask({
        title: s.filesFailed,
        text: s.filesFailedText(withoutFile.map((e) => e.row.description || kinds[e.row.kind]).join(', ')),
        options: [{ label: s.gotIt, primary: true, onClick: () => {} }],
      })
    }
  }

  return (
    <main className="page">
      <header className="sv-head">
        <Link to="/lancamentos" className="icon-btn" aria-label={s.back} title={s.back}><ArrowLeft size={20} /></Link>
        <div>
          <h1>{s.title}</h1>
          <p>{ready ? s.ready(entries.length) : s.intro}</p>
        </div>
      </header>

      <section className="card sv-card" inert={list.status === 'saving'}>
        <table>
          <thead>
            <tr>
              <th scope="col">{s.what}</th>
              <th scope="col">{t().form.category}</th>
              <th scope="col">{t().form.accountOrCardPhone}</th>
              <th scope="col">{t().form.date}</th>
              <th scope="col">{t().form.amount}</th>
              <th scope="col">{s.type}</th>
              <th scope="col">{s.paid}</th>
              <th scope="col"><span className="sr-only">{s.moreAndRemove}</span></th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ row, draft, details, plan }, i) => (
              <SeveralRow key={row.id} row={row} draft={draft} details={details} plan={plan} accounts={activeAccounts} cards={activeCards}
                onChange={(patch) => change(row.id, patch)} onRemove={i < lines.length - 1 ? () => remove(row.id) : undefined} onNewCategory={() => setCategoryFor(row)} />
            ))}
          </tbody>
        </table>
      </section>

      {failed && <div className="sv-failed toned" style={tone('var(--pink)')} role="alert"><CircleAlert size={20} /> {s.notSaved}</div>}

      <section className="card sv-foot">
        <div>
          <span className="label">{s.whatChanges}</span>
          <div className="sv-changes">
            {entries.length === 0 && <span className="muted">{s.nothingYet}</span>}
            {accounts.filter((a) => changes.accounts.has(a.id)).map((a) => {
              const cents = changes.accounts.get(a.id)!
              return (
                <span key={a.id}>
                  <AccountAvatar account={a} size={24} /> <b>{a.name}</b>
                  <span className={`money ${cents > 0 ? 'income' : ''}`}>{formatSigned(cents, currencyOf(a))}</span>
                </span>
              )
            })}
            {cards.flatMap((c) => changes.bills.filter((b) => b.cardId === c.id).map((b) => (
              <span key={c.id + b.month} className="sv-bill" title={c.name}>
                <AccountIcon icon={c.icon} color={c.color} size={24} square /> <b>{s.bill(monthName(b.month))}</b>
                <span className="money">{formatSigned(b.cents, currencyOf(c))}</span>
              </span>
            )))}
            {changes.moreBills > 0 && <span className="muted">{s.moreBills(changes.moreBills)}</span>}
            {changes.unpaid > 0 && <span className="muted">{s.unpaid(changes.unpaid)}</span>}
          </div>
        </div>
        {ready ? (
          <button className="btn btn-primary" disabled={list.status === 'saving'} onClick={add}>
            {failed ? <><RotateCw size={20} strokeWidth={2.5} /> {s.tryAgain}</> : <><Check size={20} strokeWidth={2.5} /> {s.add(entries.length)}</>}
          </button>
        ) : (
          <button className="btn" disabled>
            {!started.length ? s.addNone : unfinished.length === 1 && unfinished[0].draft.kind === 'transfer' ? s.finishTransfer : s.finish(unfinished.length)}
          </button>
        )}
      </section>

      {categoryFor && (
        <CategoryModal
          kind={categoryFor.kind as CategoryKind}
          initial={{ mode: 'category' }}
          parents={orderedCategories(categories, categoryFor.kind as CategoryKind).filter((c) => c.depth === 0).map((c) => c.category)}
          onClose={() => setCategoryFor(null)}
          onCreated={(categoryId) => change(categoryFor.id, { categoryId, touched: { ...categoryFor.touched, category: true } })}
        />
      )}
    </main>
  )
}
