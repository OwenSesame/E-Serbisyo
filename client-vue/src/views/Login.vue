<script setup>
import { ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import axios from 'axios'

const router = useRouter()
const route = useRoute()
const credentials = ref({
  role: 'Resident',
  identifier: '',
  password: ''
})
const errorMsg = ref('')
const isLoading = ref(false)

const showPassword = ref(false)

function switchPortal() {
  credentials.value = { role: credentials.value.role === 'Resident' ? 'Staff' : 'Resident', identifier: '', password: '' }
  errorMsg.value = ''
  showPassword.value = false
}

const handleLogin = async () => {
  errorMsg.value = ''
  isLoading.value = true
  try {
    const res = await axios.post('/api/auth/login', credentials.value)
    const userId = res.data.id || res.data.userId
    
    localStorage.setItem('signedInAt', String(Date.now()))
    localStorage.setItem('activityAt', String(Date.now()))
    localStorage.removeItem('canReview')
    localStorage.setItem('token', res.data.token)
    localStorage.setItem('userId', userId)
    localStorage.setItem('role', res.data.role) // Vue pages expect 'role'
    localStorage.setItem('userRole', res.data.role) // For backwards compatibility
    localStorage.setItem('firstName', res.data.firstName || '')
    localStorage.setItem('residentId', res.data.residentId || '')
    
    if (res.data.role === 'Admin') router.push('/admin-dashboard')
    else if (res.data.role === 'Staff') router.push('/staff-home')
    else router.push('/resident-dashboard')
  } catch (err) {
    errorMsg.value = err.response?.data?.error || err.response?.data?.message || 'Login failed. Please try again.'
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <main class="entry">
    <section class="identity" aria-labelledby="portal-title">
      <div class="wordmark"><img src="/favicon.svg" width="38" height="38" alt="">Barangay Fortune</div>
      <div class="introduction">
        <h1 id="portal-title">Barangay Fortune<br><em>E-Services</em></h1>
        <p>Request barangay documents and check when they’re ready for pickup.</p>
      </div>
    </section>
    <section class="access" aria-labelledby="form-title">
      <div class="access-form">
        <p v-if="route.query.reason === 'idle'" role="status" class="text-sm mb-3 text-amber-800">Signed out after 15 minutes of inactivity. Please sign in again.</p>
        <p v-else-if="route.query.reason === 'expired'" role="status" class="text-sm mb-3 text-amber-800">Your session expired. Please sign in again.</p>
        <h2 id="form-title">{{ credentials.role === 'Resident' ? 'Resident sign in' : 'Personnel sign in' }}</h2>
        <p v-if="credentials.role === 'Resident'" class="register-link">New here? <RouterLink to="/register">Create a resident account</RouterLink></p>
        <form @submit.prevent="handleLogin">
          <fieldset :disabled="isLoading">
            <template v-if="credentials.role !== 'Resident'">
              <label for="role">Account type</label>
              <select id="role" v-model="credentials.role"><option value="Staff">Barangay staff</option><option value="Admin">Administrator</option></select>
            </template>
            <label for="identifier">{{ credentials.role === 'Resident' ? 'Email address' : 'Username' }}</label>
            <input id="identifier" v-model="credentials.identifier" :type="credentials.role === 'Resident' ? 'email' : 'text'" autocomplete="username" required>
            <div class="password-label"><label for="password">Password</label><RouterLink v-if="credentials.role === 'Resident'" to="/forgot-password">Forgot password?</RouterLink></div>
            <div class="password-field">
              <input id="password" v-model="credentials.password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" required>
              <button type="button" aria-label="Show password" :aria-pressed="showPassword" @click="showPassword = !showPassword">{{ showPassword ? 'Hide' : 'Show' }}</button>
            </div>
            <p v-if="errorMsg" role="alert" class="form-error">{{ errorMsg }}</p>
            <button type="submit" class="submit">{{ isLoading ? 'Signing in…' : 'Sign in' }} <span aria-hidden="true">→</span></button>
          </fieldset>
        </form>
        <button class="switch" :disabled="isLoading" @click="switchPortal">{{ credentials.role === 'Resident' ? 'Staff or administrator sign in' : 'Back to resident sign in' }} <span aria-hidden="true">↗</span></button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.entry { min-height: 100svh; display: grid; grid-template-columns: 1.05fr 1fr; background: #faf9f5; color: #182c45; }
.identity { isolation: isolate; overflow: hidden; position: relative; display: flex; flex-direction: column; justify-content: space-between; padding: clamp(2rem,5vw,6rem); color: #fff; background: linear-gradient(145deg,#102b4c,#174665 75%,#1d5771); }
.identity::after { content: ''; position: absolute; z-index: -1; width: 125%; aspect-ratio: 1; top: -22%; right: -60%; border-radius: 50%; background: repeating-radial-gradient(ellipse at center,transparent 0 17px,#9dcac73b 18px 19px,transparent 20px 28px); transform: rotate(-22deg) scaleX(.8); }
.wordmark { display: flex; gap: .75rem; align-items: center; font-weight: 650; }
.introduction { margin: 8rem 0 7vh; }
.introduction h1 { font: 500 clamp(2.8rem,5.2vw,6rem)/1.01 Georgia,serif; letter-spacing: -.055em; }
.introduction em { color: #f6cd85; }
.introduction p { max-width: 26rem; font-size: clamp(1rem,1.35vw,1.25rem); line-height: 1.6; margin-top: 1.5rem; }
.access { display: grid; align-items: center; justify-items: center; padding: clamp(2rem,5vw,6rem); }
.access-form { width: min(100%,26rem); }
.access h2 { font: 500 clamp(2.1rem,3.8vw,3.6rem)/1.1 Georgia,serif; letter-spacing: -.045em; }
.register-link { margin-top: .85rem; color: #546375; }
.access a,.switch,.password-field button { color: #254d83; font-weight: 650; }
.access a:hover,.switch:hover { text-decoration: underline; }
form { margin: 2rem 0 1.1rem; }
fieldset { min-width: 0; }
label { display: block; font-weight: 650; font-size: .92rem; margin-bottom: .45rem; }
input,select { width: 100%; min-height: 3rem; padding: .65rem .9rem; border: 1px solid #a6b4bf; border-radius: .55rem; background: white; font-size: 1rem; }
select { margin-bottom: 1rem; }
.password-label { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; margin-top: 1.2rem; }
.password-label a,.password-field button,.switch { font-size: .875rem; }
.password-field { position: relative; }
.password-field input { padding-right: 4.2rem; }
.password-field button { position: absolute; right: .3rem; inset-block: 0; padding-inline: .8rem; cursor: pointer; }
.submit { display: flex; justify-content: space-between; align-items: center; width: 100%; padding: .8rem 1rem; min-height: 3rem; margin-top: 1.5rem; background: #244b87; color: white; border-radius: .55rem; font-weight: 700; cursor: pointer; }
.submit:hover { background: #193a68; }
.switch { min-height: 44px; cursor: pointer; }
.form-error { margin-top: .75rem; color: #992434; }
.entry :focus-visible { outline: 3px solid #3576ae; outline-offset: 3px; }
@media(max-width: 820px) {
  .entry { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .identity { padding: 1.4rem max(1.4rem,calc((100vw - 32rem)/2)); }
  .identity::after { width: 75%; top: -55%; right: -28%; }
  .introduction { margin: 1.8rem 0 .4rem; }
  .introduction h1 { font-size: clamp(2.4rem,7vw,3.5rem); }
  .introduction h1 br { display: none; }
  .introduction em::before { content: ' '; }
  .introduction p { margin-top: .65rem; }
  .access { padding: 2rem 1.4rem max(2rem,env(safe-area-inset-bottom)); align-items: start; }
  .access-form { max-width: 32rem; width: 100%; }
}
</style>
