import { CircleAlert, ListPlus, RotateCw, Sparkles, X } from 'lucide-react'
import { t } from '../lib/i18n'
import type { TellBox } from '../lib/several'
import { tone } from '../lib/theme'
import { Mascot } from './Sidebar'

interface Props {
  box: TellBox
  /** There is something written, and what goes with it has loaded. */
  ready: boolean
  inert: boolean
  onText: (text: string) => void
  onSend: () => void
  onStop: () => void
}

const Problem = ({ text }: { text: string }) => (
  <span className="sv-problem toned" style={tone('var(--pink)')} role="alert"><CircleAlert size={18} /> {text}</span>
)

/** The lilac box where everything is written at once, for Claude to turn into lines of the list. */
export function TellTally({ box, ready, inert, onText, onSend, onStop, onClose }: Props & { onClose: () => void }) {
  const s = t().several
  const failed = box.problem === 'failed'
  return (
    <section className="card sv-tell" inert={inert}>
      <Mascot size={60} lookUp={!!box.reading} />
      <div>
        <div className="sv-tell-line">
          <h2>{s.tellTitle}</h2>
          <button type="button" className="sv-remove" aria-label={s.closeTell} title={s.closeTell} onClick={onClose}><X size={20} /></button>
        </div>
        <textarea className="input" autoFocus aria-label={s.tellTitle} placeholder={s.tellPlaceholder} maxLength={4000}
          value={box.text} readOnly={!!box.reading} onChange={(ev) => onText(ev.target.value)} />
        <div className="sv-tell-line">
          {box.problem ? <Problem text={failed ? s.tellFailed : s.tellNothing} /> : <small>{box.reading ? s.reading : s.tellNote}</small>}
          {box.reading ? <button type="button" className="btn" onClick={onStop}>{s.stop}</button> : (
            <button type="button" className={`btn ${ready ? 'btn-primary' : ''}`} disabled={!ready} onClick={onSend}>
              {failed ? <><RotateCw size={18} /> {s.tryAgain}</> : <><Sparkles size={18} /> {s.fill}</>}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

/** The same in one line, under a list Claude already filled. */
export function TellMore({ box, ready, inert, onText, onSend, onStop }: Props) {
  const s = t().several
  const failed = box.problem === 'failed'
  return (
    <form className="card sv-tell sv-tell-more" inert={inert} onSubmit={(ev) => { ev.preventDefault(); if (ready && !box.reading) onSend() }}>
      <Mascot size={36} lookUp={!!box.reading} />
      <input className="input" aria-label={s.tellMore} placeholder={s.tellMorePlaceholder} maxLength={4000}
        value={box.text} readOnly={!!box.reading} onChange={(ev) => onText(ev.target.value)} />
      {/* Without the keys, the Stop being clicked would become the submit button and send the text again. */}
      {box.reading ? <button key="stop" type="button" className="btn" onClick={onStop}>{s.stop}</button> : (
        <button key="send" className="btn">{failed ? <><RotateCw size={17} /> {s.tryAgain}</> : <><ListPlus size={17} /> {s.addToList}</>}</button>
      )}
      {box.problem && <Problem text={failed ? s.tellMoreFailed : s.tellNothing} />}
      {box.reading && <small>{s.reading}</small>}
    </form>
  )
}
