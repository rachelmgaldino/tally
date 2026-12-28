import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { t } from '../lib/i18n'
import type { Transaction, TxKind } from '../lib/types'
import { PaidOnPrompt, type PaidOnQuestion } from './PaidOnPrompt'
import { PromptCard, type PromptConfig } from './Prompt'
import { PayInvoiceModal } from './PayInvoiceModal'
import { TransactionForm } from './TransactionForm'

interface FormState {
  kind: TxKind
  editing?: Transaction
  /** Pre-filled values for a copy. */
  copyOf?: Transaction
  accountId?: string
  /** Open with the Repetir section showing ("Repetir" in the side panel). */
  repeat?: boolean
  /** kind "payment": the invoice being paid. */
  cardId?: string
  invoiceMonth?: string
}

interface Ctx {
  open: (state: FormState) => void
  /** Show a question card in the corner; it stays up after the form closes. */
  ask: (prompt: PromptConfig) => void
  /** "Você pagou hoje?" before marking something not dated today as paid: the day it was paid, or null if cancelled. */
  askPaidOn: (question: PaidOnQuestion) => Promise<string | null>
}

const TxFormContext = createContext<Ctx>({ open: () => {}, ask: () => {}, askPaidOn: async () => null })

function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export function TxFormProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FormState | null>(null)
  const [prompt, setPrompt] = useState<PromptConfig | null>(null)
  const open = useCallback((s: FormState) => setState(s), [])
  const ask = useCallback((p: PromptConfig) => setPrompt(p), [])
  const closePrompt = useCallback(() => setPrompt(null), [])
  const [paidOnQuestion, setPaidOnQuestion] = useState<PaidOnQuestion | null>(null)
  const paidOnResolver = useRef<((paidOn: string | null) => void) | undefined>(undefined)
  const askPaidOn = useCallback((question: PaidOnQuestion) => {
    paidOnResolver.current?.(null)
    setPaidOnQuestion(question)
    return new Promise<string | null>((resolve) => { paidOnResolver.current = resolve })
  }, [])
  const answerPaidOn = useCallback((paidOn: string | null) => {
    paidOnResolver.current?.(paidOn)
    paidOnResolver.current = undefined
    setPaidOnQuestion(null)
  }, [])

  // Organizze's shortcuts: D = despesa, R = receita, T = transferência (E, I, T in English). Tally's own: V = vários (S).
  const navigate = useNavigate()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      if (document.querySelector('.overlay')) return
      const keys = t().entries.keys
      const key = e.key.toUpperCase()
      const kind = key === keys.expense ? 'expense' : key === keys.income ? 'income' : key === keys.transfer ? 'transfer' : null
      if (kind) {
        e.preventDefault()
        setState({ kind })
      } else if (key === keys.several) {
        e.preventDefault()
        navigate('/lancamentos/varios')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state, navigate])

  return (
    <TxFormContext.Provider value={{ open, ask, askPaidOn }}>
      {children}
      {state?.kind === 'payment' && (
        <PayInvoiceModal
          key={state.editing?.id ?? 'new-payment'}
          cardId={state.editing?.card_id ?? state.cardId ?? ''}
          invoiceMonth={state.editing?.invoice_month ?? state.invoiceMonth ?? ''}
          editing={state.editing}
          onClose={() => setState(null)}
        />
      )}
      {state && state.kind !== 'payment' && (
        <TransactionForm
          key={`${state.kind}-${state.editing?.id ?? state.copyOf?.id ?? 'new'}`}
          kind={state.kind}
          editing={state.editing}
          copyOf={state.copyOf}
          defaultAccountId={state.accountId}
          startRepeat={state.repeat}
          onClose={() => setState(null)}
          onKind={state.editing || state.copyOf ? undefined : (kind) => setState({ ...state, kind })}
        />
      )}
      {prompt && <PromptCard prompt={prompt} onClose={closePrompt} />}
      {paidOnQuestion && <PaidOnPrompt question={paidOnQuestion} onAnswer={answerPaidOn} />}
    </TxFormContext.Provider>
  )
}

export const useTxForm = () => useContext(TxFormContext)
