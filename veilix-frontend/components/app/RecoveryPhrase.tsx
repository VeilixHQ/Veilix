'use client'
import { useEffect, useRef, useState } from 'react'
import { Eye } from 'lucide-react'
import { Button, Notice } from '@/components/ui'
import { copySecret } from '@/lib/clipboard'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import './recovery-phrase.css'

type RecoveryPhraseProps = {
  phrase: string
  lang: Lang
  shared: boolean
  concealed?: boolean
  onReveal?: () => void
  onCopied?: (message: string) => void
  onCopyFailed?: (message: string) => void
  autoFocusCopy?: boolean
}

export function RecoveryPhrase({ phrase, lang, shared, concealed = false, onReveal, onCopied, onCopyFailed, autoFocusCopy }: RecoveryPhraseProps) {
  const text = APP[lang].phrase
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const words = concealed ? Array<string>(12).fill('••••••') : phrase.split(' ')

  function copy() {
    copySecret(phrase).then(() => {
      setCopied(true)
      onCopied?.(text.copiedToast)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    }).catch(() => onCopyFailed?.(text.copyFailed))
  }

  return (
    <div className="seed-block">
      <div className="seed">
        <ol className="seed__grid" aria-label={text.label} data-hidden={concealed || undefined} aria-hidden={concealed || undefined}>
          {words.map((word, i) => (
            <li key={i} className="seed__word">
              <span className="seed__index" aria-hidden>{i + 1}</span>
              <span className="seed__text">{word}</span>
            </li>
          ))}
        </ol>
        {concealed && (
          <button type="button" className="seed__reveal" onClick={onReveal}>
            <span className="seed__reveal-icon" aria-hidden><Eye /></span>
            <span>{text.reveal}</span>
          </button>
        )}
      </div>
      {!concealed && (shared
        ? <p className="seed__note">{text.sharedNoCopy}</p>
        : (
          <Button variant="secondary" action="copy" block autoFocus={autoFocusCopy} state={copied ? 'success' : 'idle'} successLabel={text.copied} onClick={copy}>
            {text.copy}
          </Button>
        ))}
      <Notice tone="err">{text.warning}</Notice>
    </div>
  )
}
