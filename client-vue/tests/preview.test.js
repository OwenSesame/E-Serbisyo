import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, ref } from 'vue'
import axios from 'axios'
import { useUploadPreview } from '../src/composables/useUploadPreview.js'

test('preview clears stale URLs, cancels closed requests and reports unreadable files', async t => {
  const pending = []
  const selected = ref(null)
  const scope = effectScope()
  t.after(() => scope.stop())
  t.mock.method(axios, 'get', (url, options) => new Promise((resolve, reject) => pending.push({url,options,resolve,reject})))
  const revoke = t.mock.method(URL, 'revokeObjectURL')
  const preview = scope.run(() => useUploadPreview(() => selected.value))
  const item = {url:'/api/review-files/request/1/requirement'}
  selected.value = item
  await nextTick()
  assert.match(preview.message.value,/Preparing/)
  assert.equal(pending[0].url,item.url)
  pending[0].resolve({data:new Blob(['sample'],{type:'application/pdf'})})
  await nextTick()
  const first = preview.url.value
  assert.match(first,/^blob:/)
  selected.value = null
  await nextTick()
  assert.equal(preview.url.value,null)
  assert.equal(revoke.mock.calls[0].arguments[0],first)
  selected.value = item
  await nextTick()
  selected.value = null
  await nextTick()
  assert.equal(pending[1].options.signal.aborted,true)
  selected.value = item
  await nextTick()
  pending[2].reject({response:{status:422}})
  await nextTick()
  assert.match(preview.message.value,/Unreadable/)
})
