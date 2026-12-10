import { CalendarCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { today } from '../lib/dates'
import { t } from '../lib/i18n'
import { defaultPaidOn } from '../lib/paid'
import type { Transaction } from '../lib/types'

export type PaidOnQuestion = Pick<Transaction, 'kind' | 'date'>

/** "Você pagou hoje?": today, or the day it was really paid. Null when cancelled. */
export function PaidOnPrompt({ question, onAnswer }: { question: PaidOnQuestion; onAnswer: (paidOn: string | null) => void }) {
  const s = t().form
  const common = t().common
  const income = question.kind === 'income'
  const [otherDay, setOtherDay] = useState(false)
  const [day, setDay] = useState(defaultPaidOn(question.date))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onAnswer(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onAnswer])

  return (
    <div className="overlay confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onAnswer(null)}>
      <div className="modal confirm-box" role="alertdialog" aria-modal="true" aria-label={s.paidToday(income)}>
        <span className="confirm-icon paid-on-icon"><CalendarCheck size={22} /></span>
        <h2>{s.paidToday(income)}</h2>
        {otherDay ? (
          <>
            <div className="field paid-on-field">
              <label htmlFor="paid-on-day">{s.paidOnLabel(income)}</label>
              <input id="paid-on-day" className="input" type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} autoFocus />
            </div>
            <div className="confirm-foot">
              <button className="btn" onClick={() => onAnswer(null)}>{common.cancel}</button>
              <button className="btn btn-primary" disabled={!day || day > today()} onClick={() => onAnswer(day)}>{common.save}</button>
            </div>
          </>
        ) : (
          <div className="confirm-foot">
            <button className="btn" onClick={() => setOtherDay(true)}>{s.noOtherDay}</button>
            <button className="btn btn-primary" autoFocus onClick={() => onAnswer(today())}>{s.yesToday}</button>
          </div>
        )}
      </div>
    </div>
  )
}
