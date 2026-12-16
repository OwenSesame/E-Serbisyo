<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import axios from 'axios'
import AdminSidebar from '../components/AdminSidebar.vue'
import { useToast } from '../composables/useToast'

const toast = useToast()
const route = useRoute()
const router = useRouter()
const activeTab = computed({
  get: () => route.query.tab === 'residents' ? 'Residents' : 'Staff',
  set: value => router.replace({ query: { ...route.query, tab: value.toLowerCase() } })
})
const staffList = ref([])
const residentList = ref([])
const badgeCounts = ref({ pending: 0, ready: 0, residentApprovals: 0 })
const isAddStaffOpen = ref(false)
const emptyForm = () => ({ full_name: '', username: '', password: '', email_address: '' })
const newStaff = ref(emptyForm())

function closeCreateForm() {
  isAddStaffOpen.value = false
  newStaff.value = emptyForm()
}

const generatePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*'
  const random = crypto.getRandomValues(new Uint32Array(18))
  newStaff.value.password = Array.from(random, n => chars[n % chars.length]).join('')
}

const editModal = ref({
  isOpen: false, id: null, type: '',
  full_name: '', username: '',
  first_name: '', last_name: '', contact_number: '', email_address: ''
})

let interval = null

const fetchData = async () => {
  try {
    const staffRes = await axios.get('/api/admin/staff-list')
    const accountsRes = await axios.get('/api/admin/accounts')
    
    const officialsOnly = accountsRes.data.filter(acc => acc.account_type === 'official' && acc.role === 'Staff')
    const residentsOnly = accountsRes.data.filter(acc => acc.account_type === 'resident')
    
    const mergedStaff = officialsOnly.map(official => {
      const toggleData = staffRes.data.find(s => s.user_id === official.id)
      return { ...official, can_review: toggleData ? toggleData.can_review : 0 }
    })

    staffList.value = mergedStaff
    residentList.value = residentsOnly
  } catch (error) {
    console.error("Failed to fetch accounts", error)
  }
}

const fetchCounts = async () => {
  try {
    const [requestsRes, residentsRes] = await Promise.all([
      axios.get('/api/staff/pending-requests'),
      axios.get('/api/admin/pending-residents')
    ])
    const pending = requestsRes.data.filter(req => req.status === 'Pending').length
    const ready = requestsRes.data.filter(req => ['Waiting for Printing', 'Ready to Print', 'Ready for Pickup'].includes(req.status)).length
    const residentApprovals = residentsRes.data.length
    badgeCounts.value = { pending, ready, residentApprovals }
  } catch (error) {
    console.error("Failed to fetch notification counts", error)
  }
}

onMounted(() => {
  fetchData()
  fetchCounts()
  interval = setInterval(fetchCounts, 5000)
})

onUnmounted(() => {
  if (interval) clearInterval(interval)
})

const handleAddStaff = async () => {
  try {
    await axios.post('/api/admin/create-staff', newStaff.value)
    closeCreateForm()
    fetchData()
    toast.success("New Staff Account Successfully Created!")
  } catch (error) {
    toast.error(error.response?.data?.error || "Could not create staff account.")
  }
}

const handleUpdateAccount = async () => {
  try {
    await axios.put('/api/admin/accounts/update', {
      id: editModal.value.id,
      account_type: editModal.value.type,
      full_name: editModal.value.full_name,
      username: editModal.value.username,
      first_name: editModal.value.first_name,
      last_name: editModal.value.last_name,
      contact_number: editModal.value.contact_number,
      email_address: editModal.value.email_address
    })
    closeEditModal()
    fetchData()
    toast.success("Account information updated successfully!")
  } catch (error) {
    toast.error(error.response?.data?.error || "Error updating account details.")
  }
}

const handleToggleAccess = async (staffId, currentAccess) => {
  try {
    const newAccess = currentAccess === 1 ? 0 : 1
    await axios.put(`/api/admin/staff/${staffId}/toggle-access`, { can_review: newAccess })
    fetchData()
  } catch (error) {
    toast.error("Error updating permissions.")
  }
}

const handleToggleStaffStatus = async (staffId, currentStatus) => {
  try {
    const newStatus = currentStatus === 'Active' ? 'Suspended' : 'Active'
    if (newStatus === 'Suspended' && !window.confirm("Are you sure you want to suspend this staff account? They will not be able to log in.")) return
    await axios.put(`/api/admin/staff/${staffId}/toggle-status`, { status: newStatus })
    fetchData()
    toast.success(`Staff account marked as ${newStatus}.`)
  } catch (error) {
    toast.error("Error updating account status.")
  }
}


const handleDeleteAccount = async (id, type) => {
  if (!window.confirm(`Are you sure you want to archive this ${type} account? They will no longer be able to log in, while transaction records remain intact.`)) return
  try {
    await axios.put('/api/admin/accounts/archive', { id, account_type: type })
    fetchData()
    toast.success("Account archived successfully.")
  } catch (error) {
    toast.error(error.response?.data?.error || "Failed to archive account.")
  }
}

const openEditModal = (user) => {
  editModal.value = {
    isOpen: true,
    id: user.id,
    type: user.account_type,
    full_name: user.name || user.full_name || '',
    username: user.username || '',
    first_name: user.first_name || '',
    last_name: user.last_name || '',
    contact_number: user.contact_number || '',
    email_address: user.email_address || ''
  }
}

const closeEditModal = () => {
  editModal.value = {
    isOpen: false, id: null, type: '',
    full_name: '', username: '',
    first_name: '', last_name: '', contact_number: '', email_address: ''
  }
}
</script>

<template>
  <div class="portal-shell flex h-screen bg-brand-gray font-sans overflow-hidden">
    
    <AdminSidebar activeMenu="Account Management" :badgeCounts="badgeCounts" />

    <div role="main" class="portal-workspace flex-1 p-8 overflow-y-auto">
      <div class="flex justify-between items-start mb-8">
        <div>
          <h1 class="m-0 text-gray-900 text-3xl font-bold tracking-tight">Account Management</h1>
          <p class="text-gray-500 mt-1">Control system access, update profiles, and manage permissions.</p>
        </div>
        <button 
          v-if="activeTab === 'Staff'"
          @click="isAddStaffOpen = true"
          class="px-6 py-3 bg-brand-blue hover:bg-brand-light-blue text-white rounded-lg font-bold shadow-md transition-colors text-sm"
        >
          + Add Front Desk Staff
        </button>
      </div>

      <div class="flex gap-2 mb-6 bg-gray-200 p-1.5 rounded-full w-max max-w-full flex-wrap">
        <button 
          @click="activeTab = 'Staff'" 
          :class="['px-6 py-2.5 rounded-full font-bold text-sm transition-all outline-none', activeTab === 'Staff' ? 'bg-brand-blue text-white shadow-sm' : 'bg-transparent text-gray-500 hover:bg-gray-300 hover:text-gray-700']"
        >
          👨‍💼 Front Desk Team
        </button>
        <button 
          @click="activeTab = 'Residents'" 
          :class="['px-6 py-2.5 rounded-full font-bold text-sm transition-all outline-none', activeTab === 'Residents' ? 'bg-brand-blue text-white shadow-sm' : 'bg-transparent text-gray-500 hover:bg-gray-300 hover:text-gray-700']"
        >
          🏘️ Registered Residents
        </button>
      </div>

      <div class="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead class="bg-gray-50">
            <tr>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Profile Name</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">System Role</th>
              <th scope="col" v-if="activeTab === 'Staff'" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Pending Review Access</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200 text-right">Management Actions</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="activeTab === 'Staff'">
              <tr v-for="staff in staffList" :key="staff.id" class="border-b border-gray-50 hover:bg-gray-50">
                <td data-label="Profile Name" class="py-4 px-6 align-middle">
                  <div class="font-bold text-gray-900 text-sm">{{ staff.name }}</div>
                  <div class="text-gray-500 text-xs mt-1">@{{ staff.username }}</div>
                </td>
                <td data-label="System Role" class="py-4 px-6 align-middle">
                  <span class="px-3 py-1.5 rounded-full text-xs font-bold border bg-gray-100 text-gray-600 border-gray-300">
                    Front Desk Staff
                  </span>
                </td>
                <td data-label="Pending Review Access" class="py-4 px-6 align-middle">
                  <button 
                    @click="handleToggleAccess(staff.id, staff.can_review)" 
                    :class="['px-4 py-2 rounded-full border-none cursor-pointer text-xs font-bold transition-colors', staff.can_review === 1 ? 'bg-green-100 text-green-800 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200']"
                  >
                    {{ staff.can_review === 1 ? '🟢 Access Granted' : '🔒 Access Revoked' }}
                  </button>
                </td>
                <td data-label="Management Actions" class="py-4 px-6 align-middle text-right">
                  <div class="flex gap-2 justify-end">
                    <button 
                      @click="handleToggleStaffStatus(staff.id, staff.account_status)" 
                      :class="['px-4 py-2 rounded-lg text-xs font-bold border transition-colors', staff.account_status === 'Active' ? 'bg-red-50 text-red-800 border-red-200 hover:bg-red-100' : 'bg-emerald-500 text-white hover:bg-emerald-600']"
                    >
                      {{ staff.account_status === 'Active' ? 'Suspend' : 'Activate' }}
                    </button>
                    <button @click="openEditModal(staff)" class="px-4 py-2 rounded-lg text-xs font-bold bg-gray-50 text-brand-blue border border-gray-300 hover:bg-blue-50 transition-colors">Edit</button>
                    <button @click="handleDeleteAccount(staff.id, 'official')" class="px-4 py-2 rounded-lg text-xs font-bold bg-red-50 text-red-500 border border-red-200 hover:bg-red-100 transition-colors">Archive</button>
                  </div>
                </td>
              </tr>
              <tr v-if="staffList.length === 0">
                <td colspan="4" class="p-12 text-center text-gray-400 text-sm font-medium">No staff members found.</td>
              </tr>
            </template>

            <template v-else>
              <tr v-for="res in residentList" :key="res.id" class="border-b border-gray-50 hover:bg-gray-50">
                <td data-label="Profile Name" class="py-4 px-6 align-middle">
                  <div class="font-bold text-gray-900 text-sm">{{ res.first_name }} {{ res.last_name }}</div>
                  <div class="text-gray-500 text-xs mt-1">{{ res.email_address }} | {{ res.contact_number }}</div>
                </td>
                <td data-label="System Role" class="py-4 px-6 align-middle">
                  <span class="px-3 py-1.5 bg-blue-50 text-blue-700 rounded-full text-xs font-bold border border-blue-200">Resident</span>
                </td>
                <td data-label="Management Actions" class="py-4 px-6 align-middle text-right">
                  <div class="flex gap-2 justify-end">
                    <button @click="openEditModal(res)" class="px-4 py-2 rounded-lg text-xs font-bold bg-gray-50 text-brand-blue border border-gray-300 hover:bg-blue-50 transition-colors">Edit Profile</button>
                    <button @click="handleDeleteAccount(res.id, 'resident')" class="px-4 py-2 rounded-lg text-xs font-bold bg-red-50 text-red-500 border border-red-200 hover:bg-red-100 transition-colors">Archive</button>
                  </div>
                </td>
              </tr>
              <tr v-if="residentList.length === 0">
                <td colspan="3" class="p-12 text-center text-gray-400 text-sm font-medium">No registered residents found.</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ADD NEW STAFF MODAL -->
    <div v-if="isAddStaffOpen" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center z-[1000]">
      <div class="bg-white p-10 rounded-2xl w-[420px] shadow-2xl">
        <h2 class="m-0 mb-6 text-gray-900 text-2xl font-bold">Register New Staff</h2>
        <form @submit.prevent="handleAddStaff" class="flex flex-col gap-5">
          <div>
            <label for="AccountManagement-1" class="block mb-2 text-sm text-gray-600 font-bold uppercase tracking-wide">Full Name</label>
            <input id="AccountManagement-1" type="text" v-model="newStaff.full_name" required class="w-full p-3 rounded-lg border border-gray-300 bg-gray-50 outline-none focus:ring-2 focus:ring-brand-blue focus:border-brand-blue transition-colors" />
          </div>
          <div>
            <label for="AccountManagement-2" class="block mb-2 text-sm text-gray-600 font-bold uppercase tracking-wide">Username</label>
            <input id="AccountManagement-2" type="text" v-model="newStaff.username" required class="w-full p-3 rounded-lg border border-gray-300 bg-gray-50 outline-none focus:ring-2 focus:ring-brand-blue focus:border-brand-blue transition-colors" />
          </div>
          <div>
            <label class="block mb-2 text-sm text-gray-600 font-bold uppercase tracking-wide">Password</label>
            <div class="flex gap-2">
              <input type="text" v-model="newStaff.password" minlength="12" autocomplete="new-password" required class="flex-1 p-3 rounded-lg border border-gray-300 bg-gray-50 outline-none focus:ring-2 focus:ring-brand-blue focus:border-brand-blue transition-colors font-mono" />
              <button type="button" @click="generatePassword" class="px-4 bg-gray-100 text-gray-700 rounded-lg font-bold hover:bg-gray-200 transition-colors text-xs border-none cursor-pointer border border-gray-300">
                Generate
              </button>
            </div>
            <p class="mt-1 text-sm text-gray-600">Use at least 12 characters and at most 72 UTF-8 bytes. Avoid common or repeated passwords.</p>
          </div>
          <div>
            <label class="block mb-2 text-sm text-gray-600 font-bold uppercase tracking-wide">Email Address <span class="lowercase text-gray-400 font-normal">(optional)</span></label>
            <input type="email" v-model="newStaff.email_address" class="w-full p-3 rounded-lg border border-gray-300 bg-gray-50 outline-none focus:ring-2 focus:ring-brand-blue focus:border-brand-blue transition-colors" />
          </div>
          <div class="flex gap-3 mt-2">
            <button type="button" @click="closeCreateForm" class="flex-1 p-3 bg-gray-100 text-gray-600 rounded-lg font-bold hover:bg-gray-200 transition-colors">Cancel</button>
            <button type="submit" class="flex-1 p-3 bg-brand-blue text-white rounded-lg font-bold hover:bg-brand-light-blue transition-colors">Create</button>
          </div>
        </form>
      </div>
    </div>

    <!-- DYNAMIC EDIT ACCOUNT MODAL -->
    <div v-if="editModal.isOpen" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center z-[1000]">
      <div class="bg-white p-10 rounded-2xl w-[480px] shadow-2xl">
        <div class="flex items-center gap-3 mb-6">
          <span class="text-2xl">✏️</span>
          <h2 class="m-0 text-gray-900 text-2xl font-bold">Edit {{ editModal.type === 'official' ? 'Staff' : 'Resident' }} Profile</h2>
        </div>
        
        <form @submit.prevent="handleUpdateAccount" class="flex flex-col gap-4">
          
          <template v-if="editModal.type === 'official'">
            <div>
              <label for="AccountManagement-3" class="block mb-2 text-xs text-gray-500 font-bold uppercase tracking-wide">Full Name</label>
              <input id="AccountManagement-3" type="text" v-model="editModal.full_name" required class="w-full p-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue text-sm" />
            </div>
            <div>
              <label for="AccountManagement-4" class="block mb-2 text-xs text-gray-500 font-bold uppercase tracking-wide">Username</label>
              <input id="AccountManagement-4" type="text" v-model="editModal.username" required class="w-full p-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue text-sm" />
            </div>
          </template>

          <template v-if="editModal.type === 'resident'">
            <div class="flex gap-3">
              <div class="flex-1">
                <label for="AccountManagement-5" class="block mb-2 text-xs text-gray-500 font-bold uppercase tracking-wide">First Name</label>
                <input id="AccountManagement-5" type="text" v-model="editModal.first_name" required class="w-full p-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue text-sm" />
              </div>
              <div class="flex-1">
                <label for="AccountManagement-6" class="block mb-2 text-xs text-gray-500 font-bold uppercase tracking-wide">Last Name</label>
                <input id="AccountManagement-6" type="text" v-model="editModal.last_name" required class="w-full p-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue text-sm" />
              </div>
            </div>
            <div>
              <label for="AccountManagement-7" class="block mb-2 text-xs text-gray-500 font-bold uppercase tracking-wide">Contact Number</label>
              <input id="AccountManagement-7" type="text" v-model="editModal.contact_number" required class="w-full p-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue text-sm" />
            </div>
            <div>
              <label for="AccountManagement-8" class="block mb-2 text-xs text-gray-500 font-bold uppercase tracking-wide">Email Address</label>
              <input id="AccountManagement-8" type="email" v-model="editModal.email_address" required class="w-full p-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue text-sm" />
            </div>
          </template>
          
          <div class="flex gap-3 mt-4">
            <button type="button" @click="closeEditModal" class="flex-1 p-3 bg-gray-100 text-gray-600 rounded-lg font-bold hover:bg-gray-200 transition-colors text-sm">Cancel</button>
            <button type="submit" class="flex-1 p-3 bg-emerald-500 text-white rounded-lg font-bold hover:bg-emerald-600 transition-colors text-sm shadow-sm">Save Changes</button>
          </div>
        </form>
      </div>
    </div>

  </div>
</template>
