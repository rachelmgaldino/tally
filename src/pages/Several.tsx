import { ArrowLeft, Check, CircleAlert, RotateCw } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AccountAvatar, AccountIcon } from '../components/Avatars'
import { orderedCategories } from '../components/Selects'
import { SeveralQuestions } from '../components/SeveralQuestions'
import { SeveralRow } from '../components/SeveralRow'
import { Mascot } from '../components/Sidebar'
import { TellMore, TellTally } from '../components/TellTally'
import { useToast } from '../components/Toast'
import { useTxForm } from '../components/TxFormContext'
import { monthName } from '../lib/dates'
import { draftDetails, draftProblem, draftRow } from '../lib/draft'
import { createEntries, planEntry, useRefresh } from '../lib/entries'
import { t } from '../lib/i18n'
import { currencyOf, formatMoney, formatSigned, symbol } from '../lib/money'
import { useAccounts, useCards, useCategories, useCategoryMutations, useTransactions } from '../lib/queries'
import { changeRow, finalBalance, isStarted, listChanges, newList, rowDraft, type SeveralList, type SeveralRow as Row, type TellBox } from '../lib/several'
import { categoryCreated, existingCategory, questions, reasonAnswered, reasonText, receive, tell, tellRequest, toldRow } from '../lib/tell'
import { tone } from '../lib/theme'
import type { Category, CategoryKind, NewCategory } from '../lib/types'
import { CategoryModal } from './settings/Categories'

/** "Adicionar vários" / "Add several": fill in a list of entries, see what it changes, add them all at once. */
export default function Several({ list, setList, canTell }: {
  list: SeveralList
  setList: Dispatch<SetStateAction<SeveralList>>
  /** The account can use Tell Tally. */
  canTell: boolean
}) {
  const s = t().several
  const kinds = t().common.kinds
  const { data: accounts = [], isSuccess: hasAccounts } = useAccounts()
  const { data: cards = [], isSuccess: hasCards } = useCards()
  const { data: categories = [], isSuccess: hasCategories } = useCategories()
  const { data: txs = [], isSuccess: hasTxs } = useTransactions()
  const { insert } = useCategoryMutations()
  const navigate = useNavigate()
  const toast = useToast()
  const refresh = useRefresh()
  const { ask } = useTxForm()
  const [categoryFor, setCategoryFor] = useState<Row | null>(null)
  // Same switch as the eye on Início.
  const [hidden] = useState(() => {
    try { return localStorage.getItem('tally-hide-balance') === '1' } catch { return false }
  })
  const activeAccounts = accounts.filter((a) => !a.archived)
  const activeCards = cards.filter((c) => !c.archived)

  const lines = list.rows.map((row) => {
    const draft = rowDraft(row, activeAccounts, activeCards)
    const details = draftDetails(draft, activeAccounts, activeCards)
    const started = isStarted(row)
    const problem = draftProblem(draft, details)
    const asks = started ? questions(draft, row.told) : []
    const entry = started && !problem ? { row: draftRow(draft, details), repeat: draft.repeat, files: row.files } : null
    const done = !!entry || (asks.length > 0 && problem === 'pickAccount')
    return { row, draft, details, started, asks, entry, done, plan: entry && planEntry(entry, activeCards) }
  })
  const started = lines.filter((l) => l.started)
  const asked = lines.flatMap(({ row, draft, asks }) => asks.map((ask) => ({ row, draft, ask })))
  const unfinished = started.filter((l) => !l.entry)
  const entries = lines.flatMap((l) => l.entry ?? [])
  const ready = entries.length > 0 && unfinished.length === 0 && asked.length === 0
  const changes = listChanges(lines.flatMap((l) => l.plan ?? []))
  const failed = list.status === 'failed'
  const saving = list.status === 'saving'
  const reading = !!list.tell.reading
  const tellMore = !list.tell.open && (reading || !!list.tell.problem || list.rows.some((r) => r.told))

  // A tag or category created just before the click arrives while saving, and must not turn the button back on.
  const change = (id: string, patch: Partial<Row>) =>
    setList((l) => ({ ...l, rows: changeRow(l.rows, id, patch), status: l.status === 'saving' ? 'saving' : 'editing' }))
  const remove = (id: string) => setList((l) => ({ ...l, rows: l.rows.filter((r) => r.id !== id), status: 'editing' }))
  const setTell = (patch: Partial<TellBox>) => setList((l) => ({ ...l, tell: { ...l.tell, ...patch } }))

  async function fill() {
    const controller = new AbortController()
    const { known, body } = tellRequest(list.tell.text, accounts, cards, categories, txs)
    setTell({ reading: controller, problem: null })
    const entries = await tell(body, controller.signal)
    const rows = entries && entries.map((e) => toldRow(e, known))
    setList((l) => receive(l, controller, rows))
  }
  function stop() {
    list.tell.reading?.abort()
    setTell({ reading: null })
  }
  async function answerReason(row: Row, reason: string) {
    const { known, body } = tellRequest(reasonText(row, reason), accounts, cards, categories, txs)
    // The line can be added before Claude answers, so the reason is already its note.
    change(row.id, { notes: reason })
    const entry = (await tell(body))?.[0]
    setList((l) => ({ ...l, rows: l.rows.map((r) => (r.id === row.id ? reasonAnswered(r, reason, entry, known) : r)) }))
    if (!entry) toast(s.pickCategory)
  }
  const fillCreated = (created: Category) => setList((l) => ({ ...l, rows: categoryCreated(l.rows, created) }))
  async function createCategory(category: NewCategory) {
    try {
      fillCreated(existingCategory(categories, category) ?? (await insert.mutateAsync([category]))[0])
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const tellBox = {
    box: list.tell,
    ready: !!list.tell.text.trim() && hasAccounts && hasCards && hasCategories && hasTxs,
    inert: saving,
    onText: (text: string) => setTell({ text }),
    onSend: fill,
    onStop: stop,
  }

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
          <p>{list.tell.open ? s.tellIntro : asked.length ? s.found(started.length) : ready ? s.ready(entries.length) : canTell ? s.introTell : s.intro}</p>
        </div>
        {canTell && !list.tell.open && !tellMore && (
          <button type="button" className="btn" onClick={() => setTell({ open: true })}><Mascot size={32} /> {s.tell}</button>
        )}
      </header>

      {list.tell.open && <TellTally {...tellBox} onClose={() => { stop(); setTell({ open: false, problem: null }) }} />}
      {asked.length > 0 && (
        <SeveralQuestions questions={asked} inert={saving} accounts={activeAccounts} cards={activeCards} categories={categories}
          onChange={(row, patch) => change(row.id, patch)} onReason={answerReason} onCreate={createCategory} creating={insert.isPending} onNewCategory={setCategoryFor} />
      )}

      <section className="card sv-card" inert={saving}>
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
            {lines.map(({ row, draft, details, plan, started, asks, done }, i) => (reading && !started ? (
              <tr key={row.id} className="sv-loading" aria-hidden="true">
                <th scope="row"><div className="sv-what"><i /><i /></div></th>
                <td><i /></td><td><i /></td><td><i /></td><td><i /></td><td><i /></td><td /><td />
              </tr>
            ) : (
              <SeveralRow key={row.id} row={row} draft={draft} details={details} plan={plan} asks={asks} done={done} accounts={activeAccounts} cards={activeCards}
                onChange={(patch) => change(row.id, patch)} onRemove={i < lines.length - 1 ? () => remove(row.id) : undefined} onNewCategory={() => setCategoryFor(row)} />
            )))}
          </tbody>
        </table>
      </section>

      {tellMore && <TellMore {...tellBox} />}

      {failed && <div className="sv-failed toned" style={tone('var(--pink)')} role="alert"><CircleAlert size={20} /> {s.notSaved}</div>}

      <section className="card sv-foot">
        <div>
          <span className="label">{s.whatChanges}</span>
          <div className="sv-changes">
            {entries.length === 0 && <span className="muted">{s.nothingYet}</span>}
            {accounts.filter((a) => changes.accounts.has(a.id)).map((a) => {
              const cents = changes.accounts.get(a.id)!
              const balance = finalBalance(a, txs, cents)
              return (
                <span key={a.id}>
                  <AccountAvatar account={a} size={24} /> <b>{a.name}</b>
                  {/* Not while saving: the entries just saved would count twice until the list empties. */}
                  {hasTxs && !saving && (
                    <span className={`money ${!hidden && balance < 0 ? 'expense' : ''}`}>{hidden ? `${symbol(currencyOf(a))} •••••` : formatMoney(balance, currencyOf(a))}</span>
                  )}
                  <small className={`money ${cents > 0 ? 'income' : 'muted'}`}>{formatSigned(cents, currencyOf(a))}</small>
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
        {ready && !reading ? (
          <button className="btn btn-primary" disabled={saving} onClick={add}>
            {failed ? <><RotateCw size={20} strokeWidth={2.5} /> {s.tryAgain}</> : <><Check size={20} strokeWidth={2.5} /> {s.add(entries.length)}</>}
          </button>
        ) : (
          <button className="btn" disabled>
            {ready ? s.add(entries.length) : !started.length ? s.addNone : asked.length ? s.answerToAdd(asked.length)
              : unfinished.length === 1 && unfinished[0].draft.kind === 'transfer' ? s.finishTransfer : s.finish(unfinished.length)}
          </button>
        )}
      </section>

      {categoryFor && (
        <CategoryModal
          kind={categoryFor.kind as CategoryKind}
          initial={{ mode: 'category' }}
          parents={orderedCategories(categories, categoryFor.kind as CategoryKind).filter((c) => c.depth === 0).map((c) => c.category)}
          onClose={() => setCategoryFor(null)}
          onCreated={(created) => {
            fillCreated(created)
            change(categoryFor.id, { categoryId: created.id, touched: { ...categoryFor.touched, category: true } })
          }}
        />
      )}
    </main>
  )
}
