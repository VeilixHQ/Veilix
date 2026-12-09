'use client'
import { useEffect, useState } from 'react'

let hydrated = false

export default function Template({ children }: { children: React.ReactNode }) {
  const [enter] = useState(() => hydrated)

  useEffect(() => {
    hydrated = true
  }, [])

  return <div className="page-frame" data-enter={enter || undefined}>{children}</div>
}
