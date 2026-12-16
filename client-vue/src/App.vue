<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import axios from 'axios'
import ToastProvider from './components/ToastProvider.vue'
import { watchSession, signOut } from './session'

const router = useRouter()
const seconds = ref(0)
let session
onMounted(() => {
  session = watchSession(router, n => { seconds.value = n },
    () => axios.post('/api/auth/session/activity', null, { timeout: 8000 }))
})
onUnmounted(() => session?.stop())
</script>

<template>
  <ToastProvider />
  <RouterView />
  <aside v-if="seconds" data-session-warning role="alert" class="fixed bottom-4 inset-x-4 mx-auto z-[9999] max-w-md rounded-xl border border-amber-300 bg-white p-5 text-slate-900 shadow-xl print:hidden">
    <h2 class="font-bold text-lg">Still working?</h2>
    <p class="mt-1 text-sm">You’ll be signed out in {{ seconds }} seconds due to inactivity. Unsaved changes may be lost.</p>
    <div class="flex items-center gap-4 mt-4">
      <button type="button" class="rounded-lg bg-blue-800 px-4 py-2 text-white font-semibold" @click="session.stay()">Stay signed in</button>
      <button type="button" class="font-semibold text-slate-700" @click="signOut(router)">Sign out</button>
    </div>
  </aside>
</template>
