const REPO_API = 'https://api.github.com/repos/VeilixHQ/Veilix'

export const revalidate = 3600

export async function GET() {
  let stars: number | null = null
  try {
    const res = await fetch(REPO_API, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'veilix-site' },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) {
      const data: unknown = await res.json()
      const count = typeof data === 'object' && data !== null ? (data as { stargazers_count?: unknown }).stargazers_count : null
      if (typeof count === 'number' && Number.isFinite(count) && count >= 0) stars = count
    }
  } catch {
    stars = null
  }
  return Response.json(
    { stars },
    { headers: { 'Cache-Control': stars === null ? 'no-store' : 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400' } },
  )
}
