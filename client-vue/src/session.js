export const idleMs = 15 * 60 * 1000
export function remaining(last, now = Date.now()) {
  return Math.max(0, Math.ceil((last + idleMs - now) / 1000))
}

export function clearSession() {
  for (const key of ['token','role','userRole','userId','residentId','firstName','canReview','activityAt','signedInAt']) {
    localStorage.removeItem(key)
  }
}

export function signOut(router, reason) {
  const token = localStorage.getItem('token')
  clearSession()
  if (token) {
    fetch('/api/auth/logout', {
      method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + token }
    }).catch(() => {}) // Local logout still works when offline.
  }
  router.replace({ name: 'login', query: reason ? { reason } : {} })
}

// User input drives activity. Timers and automated API reads never extend a session.
export function watchSession(router, notify, send) {
  let busy = false
  function check() {
    const token = localStorage.getItem('token')
    if (!token) { notify(0); return false }
    const last = Number(localStorage.getItem('activityAt'))
    const start = Number(localStorage.getItem('signedInAt'))
    const left = remaining(last)
    if (!left || !start || Date.now() >= start + 3600000) {
      notify(0)
      signOut(router, left ? 'expired' : 'idle')
      return false
    }
    notify(left <= 60 ? left : 0)
    return true
  }

  async function touch(force = false) {
    if (busy || !check()) return
    const now = Date.now()
    if (!force && now - Number(localStorage.getItem('activityAt')) < 30000) return
    const token = localStorage.getItem('token')
    busy = true
    try {
      await send()
      if (token === localStorage.getItem('token')) {
        localStorage.setItem('activityAt', String(now))
        notify(0)
      }
    } catch {
      // Keep the last confirmed deadline. The response interceptor handles 401.
    } finally { busy = false }
  }

  function activity(event) {
    if (!event.isTrusted || document.hidden || event.target?.closest?.('[data-session-warning]')) return
    touch()
  }
  function storage(event) {
    if (event.key === 'token' && event.oldValue !== event.newValue) {
      // Drop the previous user's in-memory view when another tab changes identity.
      window.location.reload()
    }
  }
  const events = ['pointerdown','keydown','wheel','touchstart','input']
  for (const e of events) window.addEventListener(e,activity,{passive:true})
  window.addEventListener('storage',storage)
  document.addEventListener('visibilitychange',check)
  const timer = setInterval(check,1000)
  check()
  return {
    stay: () => touch(true),
    stop() {
      clearInterval(timer)
      for (const e of events) window.removeEventListener(e,activity)
      window.removeEventListener('storage',storage)
      document.removeEventListener('visibilitychange',check)
    }
  }
}
