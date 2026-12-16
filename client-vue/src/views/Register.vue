<script setup>
import { ref } from 'vue'
import axios from 'axios'

const form = ref({
  firstName: '',
  lastName: '',
  middleName: '',
  dateOfBirth: '',
  civilStatus: 'Single',
  contactNumber: '',
  address: '',
  email: '',
  password: '',
  confirmPassword: ''
})
const errorMsg = ref('')
const submitted = ref(false)
const submitting = ref(false)
const idPicture = ref(null)
const otpSent = ref(false)
const otpCode = ref('')
const otpNotice = ref('')

const handleFileChange = (e) => {
  idPicture.value = e.target.files[0]
}

const sendOtp = async () => {
  errorMsg.value = ''
  otpNotice.value = ''
  try {
    submitting.value = true
    await axios.post('/api/auth/send-registration-otp', { email: form.value.email })
    otpSent.value = true
    otpNotice.value = `A 6-digit verification code was sent to ${form.value.email}.`
  } catch (err) {
    errorMsg.value = err.response?.data?.error || 'Failed to send verification code.'
  } finally {
    submitting.value = false
  }
}

const handleRegister = async () => {
  if (submitting.value || submitted.value) return
  if (form.value.password !== form.value.confirmPassword) {
    errorMsg.value = "Passwords do not match."
    return
  }

  if ([...form.value.password.trim()].length < 12 || new TextEncoder().encode(form.value.password).length > 72) {
    errorMsg.value = 'Use at least 12 characters and at most 72 UTF-8 bytes. Avoid common or repeated passwords.'
    return
  }
  if (!otpSent.value) {
    await sendOtp()
    return
  }

  if (!otpCode.value.trim()) {
    errorMsg.value = 'Enter the 6-digit verification code sent to your email.'
    return
  }

  errorMsg.value = ''
  
  const formData = new FormData()
  for (const key in form.value) {
    if (key !== 'confirmPassword') formData.append(key, form.value[key])
  }
  formData.append('otp', otpCode.value.trim())
  if (idPicture.value) {
    formData.append('id_proof', idPicture.value)
  }

  try {
    submitting.value = true
    await axios.post('/api/auth/register', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
    
    submitted.value = true
    form.value.password = ''
    form.value.confirmPassword = ''
    idPicture.value = null
  } catch (err) {
    errorMsg.value = err.response?.data?.error || err.response?.data?.message || 'Registration failed.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-brand-gray py-12 px-4 sm:px-6 lg:px-8 flex justify-center">
    <div class="max-w-3xl w-full dashboard-card p-8">
      <section v-if="submitted" role="status" class="space-y-4">
        <h1 class="text-2xl font-bold">Registration submitted</h1>
        <p>Your account is pending barangay approval. You can sign in after your registration is approved.</p>
        <RouterLink class="text-brand-blue font-bold" to="/">Return to sign in</RouterLink>
      </section>
      <template v-else>
      <div class="text-center mb-8">
        <h2 class="text-3xl font-extrabold text-gray-900">Resident Registration</h2>
        <p class="mt-2 text-sm text-gray-600">Fill in your details to create an account.</p>
      </div>

      <form @submit.prevent="handleRegister" class="space-y-6">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">First Name</label>
            <input type="text" v-model="form.firstName" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Last Name</label>
            <input type="text" v-model="form.lastName" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Middle Name</label>
            <input type="text" v-model="form.middleName" class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Date of Birth</label>
            <input type="date" v-model="form.dateOfBirth" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Civil Status</label>
            <select v-model="form.civilStatus" class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none bg-white">
              <option value="Single">Single</option>
              <option value="Married">Married</option>
              <option value="Widowed">Widowed</option>
            </select>
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Contact Number</label>
            <input type="text" v-model="form.contactNumber" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div class="md:col-span-2">
            <label class="block text-sm font-semibold text-gray-700 mb-1">Complete Address</label>
            <input type="text" v-model="form.address" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div class="md:col-span-2 mt-4 pt-4 border-t border-gray-200">
            <h3 class="text-lg font-bold text-gray-900 mb-4">Account Security</h3>
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Email Address</label>
            <input type="email" v-model="form.email" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Password</label>
            <input type="password" v-model="form.password" minlength="12" autocomplete="new-password" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
            <p class="mt-1 text-sm text-gray-600">Use at least 12 characters and at most 72 UTF-8 bytes. Avoid common or repeated passwords.</p>
          </div>
          <div>
            <label class="block text-sm font-semibold text-gray-700 mb-1">Confirm Password</label>
            <input type="password" v-model="form.confirmPassword" required class="w-full px-4 py-2 rounded-lg border border-gray-300 focus:ring-2 focus:ring-brand-blue outline-none" />
          </div>
          <div class="md:col-span-2 mt-2 bg-blue-50 p-4 rounded-lg border border-blue-100">
            <label class="block text-sm font-bold text-brand-blue mb-1">Upload Valid ID</label>
            <input type="file" @change="handleFileChange" accept=".jpg,.jpeg,.png" required class="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-brand-blue file:text-white hover:file:bg-brand-light-blue cursor-pointer" />
          </div>

          <!-- Mandatory Data Privacy Act Disclosure Box -->
          <div class="md:col-span-2 mt-2 bg-gray-50 border border-gray-200 p-4 rounded-xl">
            <h6 class="font-bold mb-2 text-sm text-gray-800 flex items-center gap-2">
              <svg class="w-5 h-5 text-brand-blue" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"></path></svg>
              Data Privacy Notice
            </h6>
            <div class="text-gray-600 text-xs mb-3 leading-relaxed">
              In line with the Data Privacy Act, the Barangay Fortune Management System protects your personal data. By signing up, you agree to let the system securely store and process your profile details. This info is used strictly for official barangay records and document request processing.
            </div>
            <div class="flex items-start gap-2">
              <input type="checkbox" required id="privacyCheck" class="mt-1 w-4 h-4 text-brand-blue bg-white border-gray-300 rounded focus:ring-brand-blue focus:ring-2 cursor-pointer" />
              <label for="privacyCheck" class="text-xs text-gray-700 cursor-pointer select-none leading-relaxed">
                I understand and agree to let Barangay Fortune collect and safely handle my personal information.
              </label>
            </div>
          </div>
        </div>

        <div v-if="otpSent" class="p-4 rounded-lg bg-blue-50 border border-blue-200 space-y-2">
          <p class="text-sm text-blue-900 font-semibold">{{ otpNotice }}</p>
          <div class="flex gap-2 items-center">
            <input v-model="otpCode" type="text" maxlength="6" placeholder="Enter 6-digit code" class="flex-1 px-3 py-2 border border-blue-300 rounded-lg bg-white text-sm tracking-widest font-bold" />
            <button type="button" @click="sendOtp" :disabled="submitting" class="px-3 py-2 text-xs font-bold text-brand-blue bg-white border border-blue-300 rounded-lg hover:bg-blue-100">Resend</button>
          </div>
        </div>

        <div v-if="errorMsg" class="p-3 rounded-lg bg-red-50 text-red-600 text-sm border border-red-100 flex items-center gap-2">
           <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
           {{ errorMsg }}
        </div>

        <button type="submit" :disabled="submitting" class="w-full bg-brand-blue hover:bg-brand-light-blue text-white font-bold py-3 px-4 rounded-lg transition-colors shadow-md mt-6">
          {{ submitting ? 'Please wait…' : otpSent ? 'Verify Email & Submit Registration' : 'Send Verification Code' }}
        </button>
      </form>
      
      <p class="text-center text-sm text-gray-600 mt-8">
        Already have an account? 
        <RouterLink to="/" class="text-brand-blue font-bold hover:underline">Sign in here</RouterLink>
      </p>
      </template>
    </div>
  </div>
</template>
