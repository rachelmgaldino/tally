import { ChevronDown, Plus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { Account, Card, Category, CategoryKind } from '../lib/types'
import { AccountAvatar, AccountIcon, CategoryAvatar } from './Avatars'
import { Popover } from './Picker'
import { locale, t } from '../lib/i18n'
import { currencyOf, isForeign } from '../lib/money'

/** A small "CAD" tag after the name of an account or card that isn't in the Moeda principal. */
export const CurrencyTag = ({ of }: { of: { currency?: string | null } }) => (isForeign(of) ? <span className="cur-code">{currencyOf(of)}</span> : null)

export function AccountSelect({
  accounts, value, onChange, placeholder = t().form.select, iconSize = 20,
}: {
  accounts: Account[]
  value: string | null
  onChange: (id: string) => void
  placeholder?: string
  iconSize?: number
}) {
  const selected = accounts.find((a) => a.id === value)
  return (
    <Popover
      trigger={(_, toggle) => (
        <button type="button" className="input" onClick={toggle}>
          {selected ? <><AccountAvatar account={selected} size={iconSize} /> <span>{selected.name}</span><CurrencyTag of={selected} /></> : <span className="muted">{placeholder}</span>}
        </button>
      )}
    >
      {(close) =>
        accounts.length === 0 ? (
          <div className="picker-group">{t().form.noAccounts}</div>
        ) : (
          accounts.map((a) => (
            <button type="button" key={a.id} className={`picker-item ${a.id === value ? 'on' : ''}`} onClick={() => { onChange(a.id); close() }}>
              <AccountAvatar account={a} size={22} /> {a.name}<CurrencyTag of={a} />
            </button>
          ))
        )
      }
    </Popover>
  )
}

/** Parents in name order, each followed by its subcategories. */
export function orderedCategories(categories: Category[], kind?: CategoryKind): { category: Category; depth: number }[] {
  const active = categories.filter((c) => !c.archived && (!kind || c.kind === kind))
  const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, locale())
  const out: { category: Category; depth: number }[] = []
  for (const parent of active.filter((c) => !c.parent_id).sort(byName)) {
    out.push({ category: parent, depth: 0 })
    for (const child of active.filter((c) => c.parent_id === parent.id).sort(byName)) {
      out.push({ category: child, depth: 1 })
    }
  }
  return out
}

export function CategorySelect({
  categories, kind, value, onChange, placeholder = t().form.searchCategory, onNew,
}: {
  categories: Category[]
  kind: CategoryKind
  value: string | null
  onChange: (id: string) => void
  placeholder?: string
  /** Ends the list with "Nova categoria". */
  onNew?: () => void
}) {
  const [q, setQ] = useState('')
  const selected = categories.find((c) => c.id === value)
  const parent = selected?.parent_id ? categories.find((c) => c.id === selected.parent_id) : undefined
  const items = useMemo(() => {
    const all = orderedCategories(categories, kind)
    const needle = q.trim().toLowerCase()
    return needle ? all.filter(({ category }) => category.name.toLowerCase().includes(needle)) : all
  }, [categories, kind, q])
  return (
    <Popover
      trigger={(_, toggle) => (
        <button type="button" className="input" onClick={() => { setQ(''); toggle() }}>
          {selected ? (
            <><CategoryAvatar category={parent ?? selected} size={20} /> <span>{selected.name}</span></>
          ) : (
            <span className="muted">{placeholder}</span>
          )}
          <span className="spacer" />
          <ChevronDown size={16} className="muted" />
        </button>
      )}
    >
      {(close) => (
        <>
          <input className="search" placeholder={t().form.search} autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
          {items.map(({ category, depth }) => (
            <button
              type="button"
              key={category.id}
              className={`picker-item ${depth ? 'sub' : ''} ${category.id === value ? 'on' : ''}`}
              onClick={() => { onChange(category.id); close() }}
            >
              {depth === 0 && <CategoryAvatar category={category} size={22} />}
              {category.name}
            </button>
          ))}
          {onNew && (
            <button type="button" className="picker-item picker-new" onClick={() => { close(); onNew() }}>
              <Plus size={18} /> {t().several.newCategory}
            </button>
          )}
        </>
      )}
    </Popover>
  )
}

/** "Conta/Cartão": accounts, then cards (square icons) for expenses and income. */
export function SourceSelect({
  accounts, cards, value, onChange, placeholder = t().form.select, iconSize = 20,
}: {
  accounts: Account[]
  cards: Card[]
  value: string | null
  onChange: (id: string) => void
  placeholder?: ReactNode
  iconSize?: number
}) {
  const account = accounts.find((a) => a.id === value)
  const card = cards.find((c) => c.id === value)
  return (
    <Popover
      trigger={(_, toggle) => (
        <button type="button" className="input" onClick={toggle}>
          {account && <><AccountAvatar account={account} size={iconSize} /> <span>{account.name}</span><CurrencyTag of={account} /></>}
          {card && <><AccountIcon icon={card.icon} color={card.color} size={iconSize} square /> <span>{card.name}</span><CurrencyTag of={card} /></>}
          {!account && !card && <span className="muted">{placeholder}</span>}
        </button>
      )}
    >
      {(close) => (
        <>
          {cards.length > 0 && <div className="picker-group">{t().form.accounts}</div>}
          {accounts.map((a) => (
            <button type="button" key={a.id} className={`picker-item ${a.id === value ? 'on' : ''}`} onClick={() => { onChange(a.id); close() }}>
              <AccountAvatar account={a} size={22} /> {a.name}<CurrencyTag of={a} />
            </button>
          ))}
          {cards.length > 0 && <div className="picker-group">{t().form.cards}</div>}
          {cards.map((c) => (
            <button type="button" key={c.id} className={`picker-item ${c.id === value ? 'on' : ''}`} onClick={() => { onChange(c.id); close() }}>
              <AccountIcon icon={c.icon} color={c.color} size={22} square /> {c.name}<CurrencyTag of={c} />
            </button>
          ))}
        </>
      )}
    </Popover>
  )
}
