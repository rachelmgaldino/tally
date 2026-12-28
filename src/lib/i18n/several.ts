// "Adicionar vários" / "Add several": the list that adds many entries at once.

type Kind = 'expense' | 'income' | 'transfer'

export const pt = {
  title: 'Adicionar vários',
  back: 'Voltar para Lançamentos',
  intro: 'Preencha a lista e adicione tudo de uma vez.',
  ready: (n: number): string => (n === 1 ? '1 lançamento, pronto para adicionar.' : `${n} lançamentos, prontos para adicionar.`) + ' Clique no que quiser mudar.',

  // Columns and cells
  what: 'O quê',
  type: 'Tipo',
  paid: 'Pago',
  moreAndRemove: 'Mais detalhes e remover',
  changeKind: (kind: string) => `${kind}. Clique para mudar`,
  namePlaceholder: 'Nome…',
  addNote: 'Pôr observação',
  lastTime: 'como da última',
  fromAccount: 'De onde',
  toAccount: 'Para onde',
  newCategory: 'Nova categoria',
  addFile: 'Adicionar arquivo',
  removeRow: (name: string) => `Remover ${name}`,

  // The type of an entry: one-time, in installments or recurring
  whatType: 'Qual é o tipo?',
  oneTime: { expense: 'À vista', income: 'Única', transfer: 'Única' } as Record<Kind, string>,
  installments: 'Parcelada',
  recurring: 'Fixa',
  fewer: 'Uma a menos',
  more: 'Uma a mais',
  oneEvery: 'Uma a cada',
  every: (period: string) => `a cada ${period}`,
  periods: {
    yearly: 'ano', semiannual: '6 meses', quarterly: '3 meses', bimonthly: '2 meses',
    monthly: 'mês', biweekly: '15 dias', weekly: 'semana', daily: 'dia',
  },
  times: (n: number, amount: string) => `${n}x de ${amount}`,
  spread: (n: number, first: string, last: string) => (n === 2 ? `: ${first}, depois ${last}.` : `: ${first} até ${last}.`),
  bill: (month: string) => `fatura de ${month}`,
  /** Goes under the card's name, where only short months fit. */
  bills: (first: string, last: string, n: number) => (n === 1 ? `fatura de ${first.slice(0, 3)}` : `faturas ${first.slice(0, 3)} ${n === 2 ? 'e' : 'a'} ${last.slice(0, 3)}`),

  // What changes, and the button
  whatChanges: 'O que muda',
  nothingYet: 'Nada para adicionar ainda.',
  moreBills: (n: number) => (n === 1 ? 'e mais 1 fatura' : `e mais ${n} faturas`),
  unpaid: (n: number) => (n === 1 ? '1 lançamento ainda não pago' : `${n} lançamentos ainda não pagos`),
  addNone: 'Adicionar lançamentos',
  add: (n: number) => (n === 1 ? 'Adicionar 1 lançamento' : `Adicionar ${n} lançamentos`),
  finishTransfer: 'Termine a transferência para adicionar',
  finish: (n: number) => (n === 1 ? 'Termine 1 lançamento para adicionar' : `Termine ${n} lançamentos para adicionar`),
  tryAgain: 'Tentar de novo',

  // After adding
  added: (n: number) => (n === 1 ? '1 lançamento adicionado.' : `${n} lançamentos adicionados.`),
  notSaved: 'Não deu para salvar, então nada foi adicionado. Sua lista continua aqui.',
  filesFailed: 'Faltou enviar um anexo',
  filesFailedText: (names: string) => `Os lançamentos foram adicionados, mas o anexo não foi enviado em: ${names}. Abra o lançamento para anexar de novo.`,
  gotIt: 'Entendi',
}

export const en: typeof pt = {
  title: 'Add several',
  back: 'Back to Transactions',
  intro: 'Type them in, then add them all at once.',
  ready: (n) => `${n === 1 ? '1 entry' : `${n} entries`}, ready to add. Click anything to change it.`,

  what: 'What',
  type: 'Type',
  paid: 'Paid',
  moreAndRemove: 'More details and remove',
  changeKind: (kind) => `${kind}. Click to change`,
  namePlaceholder: 'Type a name…',
  addNote: 'Add a note',
  lastTime: 'as last time',
  fromAccount: 'From account',
  toAccount: 'To account',
  newCategory: 'New category',
  addFile: 'Add a file',
  removeRow: (name) => `Remove ${name}`,

  whatType: 'What type is it?',
  oneTime: { expense: 'One-time', income: 'One-time', transfer: 'One-time' },
  installments: 'Installments',
  recurring: 'Recurring',
  fewer: 'One less',
  more: 'One more',
  oneEvery: 'One every',
  every: (period) => `every ${period}`,
  periods: {
    yearly: 'year', semiannual: '6 months', quarterly: '3 months', bimonthly: '2 months',
    monthly: 'month', biweekly: '15 days', weekly: 'week', daily: 'day',
  },
  times: (n, amount) => `${n}x of ${amount}`,
  spread: (n, first, last) => (n === 2 ? `: ${first}, then ${last}.` : `: ${first} to ${last}.`),
  bill: (month) => `${month} bill`,
  bills: (first, last, n) => (n === 1 ? `${first} bill` : `${first.slice(0, 3)} ${n === 2 ? 'and' : 'to'} ${last.slice(0, 3)} bills`),

  whatChanges: 'What changes',
  nothingYet: 'Nothing to add yet.',
  moreBills: (n) => (n === 1 ? 'and 1 more bill' : `and ${n} more bills`),
  unpaid: (n) => (n === 1 ? '1 entry not paid yet' : `${n} entries not paid yet`),
  addNone: 'Add entries',
  add: (n) => (n === 1 ? 'Add 1 entry' : `Add ${n} entries`),
  finishTransfer: 'Finish the transfer to add',
  finish: (n) => (n === 1 ? 'Finish 1 entry to add' : `Finish ${n} entries to add`),
  tryAgain: 'Try again',

  added: (n) => (n === 1 ? '1 entry added.' : `${n} entries added.`),
  notSaved: "Couldn't save, so nothing was added. Your list is still here.",
  filesFailed: "A file didn't upload",
  filesFailedText: (names) => `The entries were added, but the attachment didn't upload for: ${names}. Open the entry to attach it again.`,
  gotIt: 'Got it',
}
