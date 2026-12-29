export const INLINE = /(\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\))/g

export function plainText(source: string): string {
  return source.replace(INLINE, (match, _all, strong, em, label) => label ?? plainText(strong ?? em ?? match))
}

export function anchorId(text: string): string {
  return plainText(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}
