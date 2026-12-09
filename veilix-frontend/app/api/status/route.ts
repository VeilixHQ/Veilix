import { STATUS_PAGE_URL, parseStatusPage } from '@/lib/status'

export const revalidate = 60

export async function GET() {
  let snapshot = null
  try {
    const res = await fetch(`${STATUS_PAGE_URL}/index.json`, {
      headers: { Accept: 'application/json', 'User-Agent': 'veilix-site' },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) snapshot = parseStatusPage(await res.json(), new Date().toISOString())
  } catch {
    snapshot = null
  }
  return Response.json(
    { status: snapshot },
    { headers: { 'Cache-Control': snapshot === null ? 'no-store' : 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' } },
  )
}
