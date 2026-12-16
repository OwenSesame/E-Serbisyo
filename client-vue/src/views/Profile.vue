<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import ResidentSidebar from '../components/ResidentSidebar.vue'
import { useToast } from '../composables/useToast'

const router = useRouter()
const toast = useToast()

const profile = ref({
  first_name: '', last_name: '', email_address: '', 
  contact_number: '', addres_street: '', civil_status: ''
})

const passwordForm = ref({
  currentPassword: '',
  newPassword: '',
  confirmPassword: ''
})

onMounted(async () => {
  try {
    const myId = localStorage.getItem('userId')
    if (!myId) return router.push('/')

    const response = await axios.get(`/api/auth/profile/${myId}`)
    profile.value = response.data
  } catch (error) {
    console.error("Failed to load profile", error)
  }
})

const handleUpdate = async () => {
  try {
    const myId = localStorage.getItem('userId')
    await axios.put(`/api/auth/profile/update/${myId}`, {
      contact_number: profile.value.contact_number,
      addres_street: profile.value.addres_street
    })
    toast.success("Profile updated successfully!")
  } catch (error) {
    toast.error("Failed to update profile.")
  }
}

const handlePasswordChange = async () => {
  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    return toast.error("New passwords do not match!")
  }
  
  try {
    const myId = localStorage.getItem('userId')
    const response = await axios.put(`/api/auth/profile/change-password/${myId}`, {
      currentPassword: passwordForm.value.currentPassword,
      newPassword: passwordForm.value.newPassword
    })
    toast.success("Password changed. Please sign in again.")
    passwordForm.value = { currentPassword: '', newPassword: '', confirmPassword: '' }
  } catch (error) {
    if (error.response && error.response.data && error.response.data.error) {
      toast.error(error.response.data.error)
    } else {
      toast.error("Failed to update password.")
    }
  }
}
</script>

<template>
  <div class="flex flex-col md:flex-row min-h-screen bg-brand-gray font-sans pb-[calc(75px+env(safe-area-inset-bottom))] md:pb-0">
    
    <ResidentSidebar />

    <div class="flex-1 min-w-0 px-3 py-4 sm:p-6 lg:p-10 flex justify-center w-full">
      <div class="bg-white min-w-0 p-4 sm:p-7 lg:p-10 rounded-2xl shadow-sm border border-gray-200 w-full max-w-[600px] h-fit mb-10">
        
        <h2 class="m-0 mb-2 text-gray-900 text-2xl font-bold tracking-tight">Account Profile</h2>
        <p class="text-gray-500 mb-8 mt-0 text-sm">Keep your contact information up to date so the Barangay can reach you.</p>
        
        <!-- Read-Only Official Information -->
        <div class="bg-gray-50 p-3 sm:p-6 rounded-xl border border-gray-200 mb-8 relative">
          <h4 class="text-gray-600 uppercase text-xs font-bold tracking-wide">Official records</h4>
          <details class="my-3 text-sm text-gray-600">
            <summary class="cursor-pointer py-2 font-semibold text-brand-blue">Why can’t I edit these?</summary>
            <p>To prevent identity fraud, core personal details cannot be changed online. If you have married or legally changed your name, please visit the Barangay Hall with your supporting documents.</p>
          </details>
          <div class="flex flex-col md:grid md:grid-cols-2 gap-5">
            <div>
              <label class="text-xs text-gray-500 font-bold tracking-wide">Full Name</label>
              <div class="font-bold text-gray-900 mt-1">{{ profile.first_name }} {{ profile.last_name }}</div>
            </div>
            <div>
              <label class="text-xs text-gray-500 font-bold tracking-wide">Civil Status</label>
              <div class="font-bold text-gray-900 mt-1">{{ profile.civil_status }}</div>
            </div>
            <div class="md:col-span-2">
              <label class="text-xs text-gray-500 font-bold tracking-wide">Registered Email</label>
              <div class="break-all font-bold text-gray-900 mt-1">{{ profile.email_address }}</div>
            </div>
          </div>
        </div>

        <!-- Editable Form -->
        <form @submit.prevent="handleUpdate" class="flex flex-col gap-5 mb-10">
          <div>
            <label class="block mb-2 text-gray-700 font-bold text-sm">Contact Number</label>
            <input 
              type="text" 
              v-model="profile.contact_number" 
              class="w-full p-3 rounded-lg border border-gray-300 text-base outline-none focus:ring-2 focus:ring-brand-blue"
            />
          </div>

          <div>
            <label class="block mb-2 text-gray-700 font-bold text-sm">Complete Address</label>
            <input 
              type="text" 
              v-model="profile.addres_street" 
              class="w-full p-3 rounded-lg border border-gray-300 text-base outline-none focus:ring-2 focus:ring-brand-blue"
            />
          </div>

          <button type="submit" class="w-full p-4 bg-emerald-500 hover:bg-emerald-600 text-white border-none rounded-lg text-base font-bold cursor-pointer mt-2 transition-colors shadow-sm">
            💾 Save Updates
          </button>
        </form>

        <!-- Change Password Form -->
        <h3 class="m-0 mb-5 text-gray-900 border-t border-gray-200 pt-8 text-xl font-bold tracking-tight">Change Password</h3>
        <form @submit.prevent="handlePasswordChange" class="flex flex-col gap-5">
          <div>
            <label class="block mb-2 text-gray-700 font-bold text-sm">Current Password</label>
            <input 
              type="password" 
              v-model="passwordForm.currentPassword" 
              required
              class="w-full p-3 rounded-lg border border-gray-300 text-base outline-none focus:ring-2 focus:ring-brand-blue"
            />
          </div>

          <div>
            <label class="block mb-2 text-gray-700 font-bold text-sm">New Password</label>
            <input 
              type="password" 
              v-model="passwordForm.newPassword" minlength="12" autocomplete="new-password"
              required
              class="w-full p-3 rounded-lg border border-gray-300 text-base outline-none focus:ring-2 focus:ring-brand-blue"
            />
            <p class="mt-1 text-sm text-gray-600">Use at least 12 characters and at most 72 UTF-8 bytes. Avoid common or repeated passwords.</p>
          </div>

          <div>
            <label class="block mb-2 text-gray-700 font-bold text-sm">Confirm New Password</label>
            <input 
              type="password" 
              v-model="passwordForm.confirmPassword" 
              required
              class="w-full p-3 rounded-lg border border-gray-300 text-base outline-none focus:ring-2 focus:ring-brand-blue"
            />
          </div>

          <button type="submit" class="w-full p-4 bg-brand-blue hover:bg-brand-light-blue text-white border-none rounded-lg text-base font-bold cursor-pointer mt-2 transition-colors shadow-sm">
            🔒 Update Password
          </button>
        </form>

      </div>
    </div>


  </div>
</template>
