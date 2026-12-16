import { onMounted, onUnmounted, ref } from 'vue'
import axios from 'axios'

// Poll reads only. Never replay a payment, booking or cancellation.
export function useDashboardSync(url, apply, period = 5000) {
  const loadState = ref('loading')
  const lastUpdated = ref('')
  let timer, controller, stopped = false, failures = 0

  function pause() {
    clearTimeout(timer)
    controller?.abort()
  }

  async function refresh() {
    pause()
    if (stopped || document.hidden) return
    const current = controller = new AbortController()
    try {
      const { data } = await axios.get(url, { timeout: 12000, signal: current.signal })
      if (current.signal.aborted) return
      apply(data)
      failures = 0
      lastUpdated.value = new Date().toLocaleString('en-PH')
      loadState.value = 'ready'
    } catch {
      if (current.signal.aborted) return
      failures++
      loadState.value = 'error'
    } finally {
      if (!current.signal.aborted && !stopped) {
        timer = setTimeout(refresh, Math.min(60000, period * 2 ** failures))
      }
    }
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    refresh()
  })
  onUnmounted(() => {
    stopped = true
    pause()
    document.removeEventListener('visibilitychange', refresh)
    window.removeEventListener('online', refresh)
  })
  return { loadState, lastUpdated, refresh }
}
