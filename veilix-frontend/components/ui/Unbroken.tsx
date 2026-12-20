import { Fragment } from 'react'

export function Unbroken({ children }: { children: string }) {
  return <>{children.split(/(\S+-\S+)/).map((part, i) => i % 2 ? <span key={i} className="ui-nowrap">{part}</span> : <Fragment key={i}>{part}</Fragment>)}</>
}
