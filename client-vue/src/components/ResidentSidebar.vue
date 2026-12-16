<script setup>
import { signOut } from '../session'
import { useRouter } from 'vue-router'

const router = useRouter()
const links = [
  { to: '/resident-dashboard', label: 'My requests', icon: 'M3 11 12 3l9 8v9H3z M9 20v-7h6v7' },
  { to: '/document-request', label: 'Request a document', icon: 'M5 3h9l5 5v13H5z M14 3v6h5 M8 14h8 M8 17h6' },
  { to: '/profile', label: 'Profile', icon: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2' }
]
function logout() {
  signOut(router)
}
</script>
<template>
  <nav aria-label="Resident navigation" class="resident-nav">
    <div class="nav-brand"><img src="/favicon.svg" alt="" width="36" height="36"><strong>Barangay Fortune</strong></div>
    <RouterLink v-for="link in links" :key="link.to" :to="link.to">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="link.icon"/></svg>{{ link.label }}
    </RouterLink>
    <button type="button" @click="logout">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 4H4v16h6 M9 12h12m-5-5 5 5-5 5"/></svg>Sign out
    </button>
  </nav>
</template>
<style scoped>
.resident-nav { position: sticky; top: 0; display: flex; flex-direction: column; flex: 0 0 clamp(11rem,19vw,16rem); height: 100dvh; overflow-y: auto; padding: 1.1rem .65rem; background: #102d46; color: #eef4fa; z-index: 10; }
.nav-brand,.resident-nav a,.resident-nav button { display: flex; align-items: center; gap: .7rem; }
.nav-brand { padding: .65rem; margin-bottom: 2rem; }
.resident-nav a,.resident-nav button { padding: .85rem; border-radius: .5rem; font-size: .92rem; font-weight: 600; cursor: pointer; }
.resident-nav a:hover,.resident-nav button:hover { background: #204560; }
.resident-nav a.router-link-active { background: #29516b; color: #ffe1a5; }
.resident-nav button { margin-top: auto; }
.resident-nav svg { width: 1.25rem; height: 1.25rem; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
@media(max-width: 767px) {
  .resident-nav { position: fixed; inset: auto 0 0; flex-direction: row; height: auto; padding: .25rem .25rem calc(.25rem + env(safe-area-inset-bottom)); }
  .nav-brand { display: none; }
  .resident-nav a,.resident-nav button { flex: 1; min-width: 0; overflow-wrap: anywhere; flex-direction: column; justify-content: center; gap: .25rem; padding: .25rem; min-height: 52px; font-size: .7rem; line-height: 1.2; text-align: center; margin: 0; }
}
</style>
