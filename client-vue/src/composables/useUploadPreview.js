import { ref, watch } from 'vue'
import axios from 'axios'


export function useUploadPreview(getPath) {
  const url = ref(null)
  const message = ref('')

  watch(getPath, async (path, _, onCleanup) => {
    url.value = null
    message.value = path ? 'Preparing preview…' : ''
    if (!path) return
    const controller = new AbortController()
    let preview
    onCleanup(() => {
      controller.abort()
      if (preview) URL.revokeObjectURL(preview)
    })
    try {
      if (!path.url?.startsWith('/api/review-files/')) throw new Error('Invalid preview reference')
      const { data } = await axios.get(path.url, {
        responseType: 'blob',
        signal: controller.signal
      })
      if (controller.signal.aborted) return
      if (!['application/pdf', 'image/png', 'image/jpeg'].includes(data.type)) {
        throw new Error('Unsupported document format')
      }
      preview = URL.createObjectURL(data)
      message.value = ''
      url.value = preview
    } catch (error) {
      if (controller.signal.aborted) return
      message.value = error.response?.status === 422
        ? 'Unreadable document. Request a valid, unlocked copy.'
        : 'Preview unavailable. Close and reopen to retry.'
    }
  })
  return { url, message }
}
