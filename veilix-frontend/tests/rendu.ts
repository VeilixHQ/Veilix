import { createElement, Fragment, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

type Captured = { __pw_type: 'jsx'; type: Parameters<typeof createElement>[0]; props: Record<string, unknown>; key?: string | null }

function isCaptured(node: unknown): node is Captured {
  return typeof node === 'object' && node !== null && (node as { __pw_type?: unknown }).__pw_type === 'jsx'
}

function resolveType(type: unknown): Captured['type'] {
  if (typeof type === 'object' && type !== null && '__pw_jsx_fragment' in type) return Fragment
  return type as Captured['type']
}

function toReact(node: unknown): ReactNode {
  if (Array.isArray(node)) return node.map(toReact)
  if (!isCaptured(node)) return node as ReactNode
  const { children, ...props } = node.props
  const converted = Array.isArray(children) ? children.map(toReact) : toReact(children)
  return createElement(resolveType(node.type), { ...props, key: node.key ?? undefined }, ...(Array.isArray(converted) ? converted : converted === undefined ? [] : [converted]))
}

export function renderStatic<P>(component: (props: P) => unknown, props: P) {
  return renderToStaticMarkup(createElement('div', null, toReact(component(props)))).replace(/^<div>/, '').replace(/<\/div>$/, '')
}
