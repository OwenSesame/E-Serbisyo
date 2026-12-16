<script setup>
import { onUnmounted, ref } from 'vue'
import { signOut } from '../session'
import { useRouter } from 'vue-router'
import PersonnelPassword from './PersonnelPassword.vue'

defineProps({ title: String })
const router = useRouter()
const media = window.matchMedia('(max-width: 1023px)')
const compact = ref(media.matches)
const drawer = ref(null)
function resize() {
  if (drawer.value?.open) drawer.value.close()
  compact.value = media.matches
}
function close() {
  if (drawer.value?.open) drawer.value.close()
}
media.addEventListener('change', resize)
onUnmounted(() => media.removeEventListener('change', resize))
</script>

<template>
  <header v-if="compact" class="portal-bar">
    <button type="button" aria-label="Open navigation" aria-haspopup="dialog" @click="drawer.showModal()">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
      Menu
    </button>
    <strong>{{ title }}</strong>
  </header>
  <component :is="compact ? 'dialog' : 'aside'" ref="drawer" :aria-label="title" class="portal-drawer" @click.self="close">
    <div class="portal-inner">
      <div class="flex items-center justify-between gap-2 px-4 py-3">
        <strong class="text-lg">{{ title }}</strong>
        <button v-if="compact" type="button" class="px-3 rounded-lg bg-white/15" aria-label="Close navigation" autofocus @click="close">Close</button>
      </div>
      <nav class="flex-1 min-h-0 overflow-y-auto overscroll-contain" :aria-label="title" @click="$event.target.closest('a') && close()">
        <slot />
      </nav>
      <div class="portal-account">
        <PersonnelPassword />
        <button type="button" class="w-full text-left px-3 rounded-lg border border-white/40 font-semibold hover:bg-white/10" @click="signOut(router)">Logout Account</button>
      </div>
    </div>
  </component>
</template>

<style scoped>
.portal-bar,.portal-drawer { background: #2946a4; color: white; }
.portal-bar { display:flex; align-items:center; justify-content:space-between; padding:.25rem 1rem .25rem .5rem; }
.portal-bar button { display:flex; align-items:center; gap:.5rem; padding-inline:.6rem; font-weight:600; }
.portal-drawer { width:clamp(14rem,19vw,17rem); flex:none; }
dialog.portal-drawer { position:fixed; inset:0 auto 0 0; margin:0; max-width:92vw; width:18rem; max-height:none; padding:0; border:none; }
dialog::backdrop { background:rgb(13 26 54 / 55%); }
.portal-inner { height:100dvh; display:flex; flex-direction:column; }
.portal-account { padding:.6rem .8rem max(.6rem,env(safe-area-inset-bottom)); border-top:1px solid #ffffff42; }
button { min-height:44px; cursor:pointer; }
@media(max-height:520px) {
  .portal-account { display:flex; gap:.35rem; padding:.35rem; }
  .portal-account :deep(button) { margin:0; padding:.4rem; text-align:center; font-size:.8rem; }
  .portal-inner > div:first-child { padding-block:.25rem; }
}
</style>
