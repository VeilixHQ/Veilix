import Link from 'next/link'
import type { ReactNode } from 'react'
import { TableScroll } from '@/components/content/TableScroll'
import { markdownLink } from '@/lib/links'
import { INLINE, plainText } from '@/lib/markdown-text'

type Block = { type: 'p' | 'ul' | 'ol' | 'quote' | 'h3' | 'table'; lines: string[] }

function inline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let index = 0
  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0
    if (start > last) out.push(text.slice(last, start))
    const key = `${keyPrefix}-${index++}`
    if (match[2]) out.push(<strong key={key}>{inline(match[2], key)}</strong>)
    else if (match[3]) out.push(<em key={key}>{inline(match[3], key)}</em>)
    else if (match[4] && match[5]) {
      const link = markdownLink(match[5])
      if (link?.internal) out.push(<Link key={key} href={link.href}>{match[4]}</Link>)
      else if (link) out.push(<a key={key} href={link.href} target="_blank" rel="noopener noreferrer">{match[4]}</a>)
      else out.push(match[4])
    }
    last = start + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function lineType(line: string): Block['type'] {
  if (/^[-*] /.test(line)) return 'ul'
  if (/^\d+\. /.test(line)) return 'ol'
  if (line.startsWith('> ')) return 'quote'
  if (line.startsWith('### ')) return 'h3'
  if (/^\|.+\|$/.test(line)) return 'table'
  return 'p'
}

function parse(source: string): Block[] {
  const blocks: Block[] = []
  for (const chunk of source.replace(/\r/g, '').split(/\n{2,}/)) {
    for (const raw of chunk.split('\n')) {
      const line = raw.trim()
      if (!line) continue
      const type = lineType(line)
      const previous = blocks[blocks.length - 1]
      if (previous && previous.type === type && type !== 'h3' && !previous.lines.includes('\u0000')) previous.lines.push(line)
      else blocks.push({ type, lines: [line] })
    }
    const last = blocks[blocks.length - 1]
    if (last) last.lines.push('\u0000')
  }
  return blocks.map(b => ({ ...b, lines: b.lines.filter(l => l !== '\u0000') }))
}

const TABLE_RULE = /^\|(\s*:?-{3,}:?\s*\|)+$/

function cells(line: string): string[] {
  return line.slice(1, -1).split('|').map(cell => cell.trim())
}

function Table({ lines, id }: { lines: string[]; id: string }) {
  const [head, ...rows] = lines.filter(line => !TABLE_RULE.test(line)).map(cells)
  return (
    <TableScroll label={head.map(plainText).join(', ')}>
      <table className="table-stack" role="table">
        <thead role="rowgroup"><tr role="row">{head.map((cell, i) => <th key={i} scope="col" role="columnheader">{inline(cell, `${id}-h${i}`)}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map((row, i) => <tr key={i} role="row">{row.map((cell, j) => <td key={j} role="cell" data-label={plainText(head[j] ?? '')}>{inline(cell, `${id}-${i}-${j}`)}</td>)}</tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export function InlineMarkdown({ source }: { source: string }) {
  return <>{inline(source, 'i')}</>
}

export function Markdown({ source }: { source: string }) {
  return (
    <>
      {parse(source).map((block, i) => {
        const key = `b${i}`
        if (block.type === 'ul') return <ul key={key}>{block.lines.map((l, j) => <li key={j}>{inline(l.slice(2), `${key}-${j}`)}</li>)}</ul>
        if (block.type === 'ol') return <ol key={key}>{block.lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+\. /, ''), `${key}-${j}`)}</li>)}</ol>
        if (block.type === 'quote') return <blockquote key={key} style={{ borderLeft: '3px solid var(--ink)', margin: '18px 0', padding: '4px 0 4px 16px', color: 'var(--ink-2)' }}>{inline(block.lines.map(l => l.slice(2)).join(' '), key)}</blockquote>
        if (block.type === 'h3') return <h3 key={key}>{inline(block.lines[0].slice(4), key)}</h3>
        if (block.type === 'table') return <Table key={key} lines={block.lines} id={key} />
        return <p key={key}>{inline(block.lines.join(' '), key)}</p>
      })}
    </>
  )
}
