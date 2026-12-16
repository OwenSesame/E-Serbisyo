import test from 'node:test'
import assert from 'node:assert/strict'
import { watchSession, clearSession } from '../src/session.js'

test('idle warning, explicit continuation and expiry without background renewal', async t => {
  const values = new Map()
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key,value) => values.set(key,value),
    removeItem: key => values.delete(key)
  }
  globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  let time = 10000000
  t.mock.method(Date,'now',()=>time)
  const logout = t.mock.method(globalThis,'fetch',async () => ({}))
  let route, warning, pulses = 0
  function start() {
    localStorage.setItem('token','fixture')
    localStorage.setItem('activityAt',String(time))
    localStorage.setItem('signedInAt',String(time))
  }
  start()
  const watcher = watchSession({replace: to => {route=to}}, n => {warning=n}, async () => { pulses++ })
  t.after(() => {
    watcher.stop()
    delete globalThis.localStorage
    delete globalThis.document
    delete globalThis.window
  })
  const tick = () => document.dispatchEvent(new Event('visibilitychange'))
  time += 840000
  tick()
  assert.equal(warning,60)
  assert.equal(pulses,0)
  await watcher.stay()
  assert.equal(pulses,1)
  assert.equal(warning,0)
  time += 900000
  tick()
  assert.equal(route.query.reason,'idle')
  assert.equal(logout.mock.callCount(),1)
  assert.equal(localStorage.getItem('token'),null)
  start()
  time += 3600000
  localStorage.setItem('activityAt',String(time))
  tick()
  assert.equal(route.query.reason,'expired')
  clearSession()
})
