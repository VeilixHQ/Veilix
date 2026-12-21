import { ApiError } from '@/lib/api'

export function isNetworkFailure(error: unknown) {
  return !(error instanceof ApiError)
}

export function retryLater(run: () => void, delayMs = 4000) {
  let done = false
  const fire = () => {
    if (done) return
    done = true
    window.clearTimeout(timer)
    window.removeEventListener('online', fire)
    run()
  }
  const timer = window.setTimeout(fire, delayMs)
  window.addEventListener('online', fire)
  return () => {
    done = true
    window.clearTimeout(timer)
    window.removeEventListener('online', fire)
  }
}
