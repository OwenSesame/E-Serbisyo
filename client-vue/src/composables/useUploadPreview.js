import { ref, watch } from 'vue'
import axios from 'axios'
import { useToast } from './useToast'

export function useUploadPreview(getPath) {
  const url = ref(null)
  const toast = useToast()

  watch(getPath, async (path, _, onCleanup) => {
    url.value = null
    if (!path) return
    const controller = new AbortController()
    let preview
    onCleanup(() => {
      controller.abort()
      if (preview) URL.revokeObjectURL(preview)
    })
    try {
      const filename = path.split(/[\\/]/).pop()
      const { data } = await axios.get('/uploads/' + encodeURIComponent(filename), {
        responseType: 'blob',
        signal: controller.signal
      })
      if (controller.signal.aborted) return
      if (!['application/pdf', 'image/png', 'image/jpeg'].includes(data.type)) {
        throw new Error('Unsupported document format')
      }
      preview = URL.createObjectURL(data)
      url.value = preview
    } catch {
      if (!controller.signal.aborted) toast.error('Unable to open the uploaded document.')
    }
  })
  return url
}
