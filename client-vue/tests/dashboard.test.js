import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, h } from 'vue'
import axios from 'axios'
import { useDashboardSync } from '../src/composables/useDashboardSync.js'

test('dashboard reads pause, recover and ignore late responses', async t => {
  const original = axios.get
  const calls = []
  globalThis.document = Object.assign(new EventTarget(), {hidden: false})
  globalThis.window = new EventTarget()
  axios.get = (url, config) => new Promise((resolve, reject) => calls.push({url, config, resolve, reject}))
  const renderer = createRenderer({createElement: () => ({}), insert() {}, remove() {}, patchProp() {}})
  const shown = []
  let sync
  const app = renderer.createApp({
    setup() {
      sync = useDashboardSync('/fixture', data => shown.push(data))
      return () => h('div')
    }
  })
  app.mount({})
  t.after(() => {
    app.unmount()
    axios.get = original
    delete globalThis.document
    delete globalThis.window
  })
  assert.equal(calls.length,1)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(calls[0].config.signal.aborted)
  assert.equal(calls.length,1)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  calls[1].resolve({data: 'first'})
  await Promise.resolve()
  calls[0].resolve({data: 'late'})
  await Promise.resolve()
  assert.deepEqual(shown,['first'])
  const retry = sync.refresh()
  calls[2].reject(new Error('offline'))
  await retry
  assert.equal(sync.loadState.value,'error')
  assert.deepEqual(shown,['first'])
  window.dispatchEvent(new Event('online'))
  calls[3].resolve({data:'updated'})
  await Promise.resolve()
  assert.equal(sync.loadState.value,'ready')
  assert.deepEqual(shown,['first','updated'])
})
