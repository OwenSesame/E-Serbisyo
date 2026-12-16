<script setup>
import { ref } from 'vue'
import axios from 'axios'
import { useToast } from '../composables/useToast'

const dialog = ref(null)
const current = ref('')
const replacement = ref('')
const confirmation = ref('')
const error = ref('')
const saving = ref(false)
const toast = useToast()

function reset() {
  current.value = ''
  replacement.value = ''
  confirmation.value = ''
  error.value = ''
}

async function save() {
  if (saving.value) return
  if (replacement.value !== confirmation.value) {
    error.value = 'The new passwords do not match.'
    return
  }
  error.value = ''
  saving.value = true
  try {
    await axios.put('/api/auth/personnel/password', {
      currentPassword: current.value,
      newPassword: replacement.value
    })
    dialog.value.close()
    toast.success('Password changed. Please sign in again.')
  } catch (err) {
    error.value = err.response?.data?.error || 'Unable to change your password. Please try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button type="button" class="mb-2 w-full text-left rounded-lg px-3 py-3 text-sm font-semibold hover:bg-white/10" @click="dialog.showModal()">Change password</button>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="password-title" class="password-dialog" @close="reset" @cancel="saving && $event.preventDefault()">
      <h2 id="password-title" class="text-2xl font-bold">Change password</h2>
      <form @submit.prevent="save">
        <fieldset :disabled="saving" class="space-y-4 mt-5">
          <label>Current password<input v-model="current" type="password" autocomplete="current-password" required autofocus></label>
          <label>New password<input v-model="replacement" type="password" autocomplete="new-password" minlength="12" required aria-describedby="password-hint"></label>
          <p id="password-hint" class="text-sm text-gray-600">Use at least 12 characters and at most 72 UTF-8 bytes. Avoid common or repeated passwords.</p>
          <label>Confirm new password<input v-model="confirmation" type="password" autocomplete="new-password" required></label>
          <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
          <div class="flex justify-end flex-wrap gap-3">
            <button type="button" class="px-4 py-3" @click="dialog.close()">Cancel</button>
            <button class="bg-brand-blue text-white rounded-lg px-4 py-3 font-semibold">{{ saving ? 'Saving…' : 'Save password' }}</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.password-dialog { margin: auto; width: min(28rem, calc(100% - 2rem)); max-height: calc(100dvh - 2rem); overflow-y: auto; border-radius: 1rem; padding: clamp(1.25rem, 4vw, 2rem); color: #182c45; background: white; }
.password-dialog::backdrop { background: rgb(14 33 56 / 65%); }
.password-dialog label { display: block; font-size: .9rem; font-weight: 600; }
.password-dialog input { display: block; margin-top: .4rem; width: 100%; min-height: 44px; padding: .6rem .8rem; border: 1px solid #9aabbc; border-radius: .5rem; font-size: 1rem; }
</style>
