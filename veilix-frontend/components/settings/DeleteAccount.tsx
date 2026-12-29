'use client'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { AccuseRecu, Faits, contratDe, issueDe, jour, montant, type Accuse } from '@/components/retractation/AccuseRecu'
import { Button, ButtonLink, DeleteButton, Input, Notice, Panel } from '@/components/ui'
import type { LeaveAccount, LeaveChoice } from '@/hooks/useLeaveAccount'
import { localizedHref } from '@/lib/i18n-routes'
import { RETRACTATION } from '@/lib/retractation'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

function Outcome({ receipt, lang }: { receipt: Accuse; lang: Lang }) {
  const legal = RETRACTATION[lang]
  return (
    <>
      <Notice tone="ok" role="status" title={receipt.resultat.status === 'done' ? legal.doneTitle : legal.receivedTitle}>
        <p>{issueDe(receipt, legal)}</p>
      </Notice>
      <AccuseRecu accuse={receipt} t={legal} />
    </>
  )
}

function Refusal({ leave, lang }: { leave: LeaveAccount; lang: Lang }) {
  const legal = RETRACTATION[lang]
  const reason = leave.contract?.reason
  if (leave.withdrawalError) return <Notice tone="err" role="alert">{legal.errors[leave.withdrawalError]}</Notice>
  if (leave.error) return <Notice tone="err" role="alert">{leave.error}</Notice>
  if (reason === 'received') return <Notice tone="info" role="status" title={legal.alreadyTitle}>{legal.already}</Notice>
  if (reason === 'ended' || reason === 'none') return <Notice tone="info" role="status" title={legal.endedTitle}>{legal.ended}</Notice>
  return <Notice tone="err" role="alert">{legal.errors.expired}</Notice>
}

export function AccountLeft({ leave, lang }: { leave: LeaveAccount; lang: Lang }) {
  const text = APP[lang].beta
  const legal = RETRACTATION[lang]
  const { receipt, keyGone } = leave
  const deleted = leave.step === 'deleted'
  const heading = deleted ? text.deletedTitle : keyGone ? text.leaveKeyGone : receipt ? legal.receiptTitle : text.leaveStopped
  const explanation = deleted ? text.deletedText : keyGone ? text.leaveKeyGoneText : leave.failed ? text.leaveReopen : `${text.leaveNotDeleted} ${text.leaveReopen}`
  const title = useRef<HTMLHeadingElement>(null)

  useEffect(() => { title.current?.focus() }, [])

  return (
    <div className="retract">
      <div>
        <h1 className="ui-h1 leave-title" ref={title} tabIndex={-1}>{heading}</h1>
        <p className="leave-title__text">{explanation}</p>
      </div>
      {!deleted && !keyGone && leave.failed && <Refusal leave={leave} lang={lang} />}
      {receipt && <Outcome receipt={receipt} lang={lang} />}
      <div><ButtonLink href={localizedHref('/', lang)} variant="secondary">{text.backHome}</ButtonLink></div>
    </div>
  )
}

function RefundForm({ leave, lang }: { leave: LeaveAccount; lang: Lang }) {
  const text = APP[lang].beta
  const legal = RETRACTATION[lang]
  const name = useRef<HTMLInputElement>(null)
  const email = useRef<HTMLInputElement>(null)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    void leave.withdraw({ name: name.current?.value.trim() ?? '', email: email.current?.value.trim() ?? '' })
  }

  return (
    <form className="contact-form leave-confirm__form" method="post" onSubmit={submit}>
      <Faits lignes={[contratDe(leave.contract?.offer ?? null, leave.contract?.subscribed_on ?? null, legal)]} />
      <p className="leave-confirm__note">{legal.statement}</p>
      <p className="leave-confirm__note">{text.leaveRefundText}</p>
      <Input ref={name} label={legal.name} type="text" autoComplete="name" maxLength={100} required />
      <Input ref={email} label={legal.email} type="email" autoComplete="email" required />
      <p className="retract__privacy">{legal.privacy}</p>
      {leave.withdrawalError && <Notice tone="err" role="alert">{legal.errors[leave.withdrawalError]}</Notice>}
      <span className="leave-confirm__warning">{text.irreversible}</span>
      <Button type="submit" variant="danger-solid" loading={leave.working} pendingLabel={legal.confirming}>{text.leaveRefundConfirm}</Button>
    </form>
  )
}

function SubscriptionNote({ leave, lang }: { leave: LeaveAccount; lang: Lang }) {
  const text = APP[lang].beta
  const legal = RETRACTATION[lang]
  const reason = leave.contract?.reason
  if (leave.receipt) return leave.error || leave.keyGone ? null : <p className="leave-confirm__note">{text.leaveAfterWithdrawal}</p>
  if (reason === 'received') {
    return (
      <>
        <Notice tone="info" role="status" title={legal.alreadyTitle}>{legal.already}</Notice>
        <p className="leave-confirm__note">{text.leaveAfterWithdrawal}</p>
      </>
    )
  }
  if (reason === 'ended' || (leave.refused && reason === 'none')) {
    return <Notice tone="info" role="status" title={legal.endedTitle}>{legal.ended}</Notice>
  }
  return (
    <>
      {leave.refused && leave.contract && <Notice tone="err" role="alert">{legal.errors.expired}</Notice>}
      {!leave.contract && (
        <Notice tone="warn" role="status" title={text.leaveUnchecked} actions={<Button size="sm" variant="secondary" action="refresh" disabled={leave.working} onClick={leave.open}>{APP[lang].common.retry}</Button>}>
          {text.leaveUncheckedText}
        </Notice>
      )}
      <p className="leave-confirm__note">{text.leaveSubscription} <Link href={localizedHref('/retractation', lang)} className="ui-link">{text.leaveWithdrawal}</Link></p>
    </>
  )
}

export function DeleteAccount({ leave, lang = 'fr' }: { leave: LeaveAccount; lang?: Lang }) {
  const text = APP[lang].beta
  const legal = RETRACTATION[lang]
  const { step, contract, choice, receipt, working, error, refused, keyGone } = leave
  const panel = useRef<HTMLDivElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const previous = useRef(step)

  useEffect(() => {
    if (step === 'open' && (previous.current === 'checking' || refused)) panel.current?.focus({ preventScroll: true })
    if (step === 'closed' && previous.current === 'open') opener.current?.focus({ preventScroll: true })
    previous.current = step
  }, [step, refused])

  useEffect(() => {
    if (receipt) result.current?.focus()
  }, [receipt])

  const refund = !receipt && contract?.eligible && contract.refundable > 0 && contract.last_day
    ? { amount: montant(contract.refundable, contract.currency ?? 'eur', legal), until: jour(contract.last_day, legal) }
    : null

  return (
    <Panel tone="danger" title={text.leaveTitle} description={text.leaveText}>
      {receipt && <div className="retract leave-receipt" ref={result} tabIndex={-1}><Outcome receipt={receipt} lang={lang} /></div>}
      {step !== 'open' && (
        <DeleteButton ref={opener} label={text.deleteAll} openWidth={lang === 'fr' ? 300 : 250} loading={step === 'checking'} onClick={leave.open} />
      )}
      {step === 'open' && (
        <div className="leave-confirm" ref={panel} tabIndex={-1} role="group" aria-label={text.leaveTitle}>
          {refund ? (
            <fieldset className="choice leave-confirm__choice" disabled={working}>
              <legend className="ui-label">{text.leaveQuestion(refund.amount, refund.until)}</legend>
              <div className="choice__options choice__options--column">
                {([['refund', text.leaveRefund], ['delete', text.leaveNoRefund]] as [LeaveChoice, string][]).map(([id, label]) => (
                  <label key={id} className="choice__option">
                    <input type="radio" name="leave-choice" value={id} checked={choice === id} onChange={() => leave.choose(id)} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : <SubscriptionNote leave={leave} lang={lang} />}
          {refund && choice === 'refund' && <RefundForm leave={leave} lang={lang} />}
          {refund && choice === 'delete' && <p className="leave-confirm__note">{text.leaveNoRefundText(refund.until)}</p>}
          {(!refund || choice === 'delete') && <span className="leave-confirm__warning">{text.irreversible}</span>}
          {!receipt && <Button variant="ghost" size="sm" disabled={working} onClick={leave.close}>{APP[lang].common.cancel}</Button>}
          {(!refund || choice === 'delete') && <DeleteButton size="sm" label={text.deleteForever} openWidth={210} open loading={working} onClick={leave.remove} />}
        </div>
      )}
      {keyGone && <div className="leave-error"><Notice tone="err" role="alert" title={text.leaveKeyGone}>{text.leaveKeyGoneText}</Notice></div>}
      {error && <div className="leave-error"><Notice tone="err" role="alert">{error}</Notice></div>}
    </Panel>
  )
}
