<script setup>
const isAdmin = localStorage.getItem('role') === 'Admin'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import axios from 'axios'
import AdminSidebar from '../components/AdminSidebar.vue'
import StaffSidebar from '../components/StaffSidebar.vue'
import ReceiptModal from '../components/ReceiptModal.vue'

const refreshFailed = ref(false)
const records = ref([])
const searchTerm = ref('')
const counts = ref({ pending: 0, ready: 0 })
const canReview = ref(false)

const showReceipt = ref(false)
const receiptRequestId = ref(null)

let interval = null

const fetchDataAndSync = async () => {
  const staffId = localStorage.getItem('userId')
  if (!staffId) return
  
  try {
    if (!isAdmin) {
      const profileRes = await axios.get(`/api/staff/profile/${staffId}`)
      const currentPermission = Number(profileRes.data.can_review) === 1
      canReview.value = currentPermission
      localStorage.setItem('canReview', profileRes.data.can_review)
    }

    const recordsRes = await axios.get('/api/staff/document-records')
    records.value = recordsRes.data
    refreshFailed.value = false
    if (isAdmin) return

    const requestsRes = await axios.get('/api/staff/pending-requests')
    counts.value = {
      pending: requestsRes.data.filter(req => req.status === 'Pending').length,
      ready: requestsRes.data.filter(req => ['Waiting for Printing', 'Ready to Print', 'Ready for Pickup'].includes(req.status)).length
    }
  } catch (error) {
    refreshFailed.value = true
    console.error("Failed to fetch data", error)
  }
}

onMounted(() => {
  canReview.value = localStorage.getItem('canReview') === '1'
  fetchDataAndSync()
  interval = setInterval(fetchDataAndSync, 5000)
})

onUnmounted(() => {
  if (interval) clearInterval(interval)
})

const filteredRecords = computed(() => {
  if (!searchTerm.value) return records.value
  const term = searchTerm.value.trim().toLowerCase().replace(/\s+/g, ' ')
  return records.value.filter(rec => 
    [rec.first_name, rec.last_name].filter(Boolean).join(' ').toLowerCase().includes(term) ||
    (rec.doc_name?.toLowerCase().includes(term)) ||
    (rec.request_id?.toString().includes(term)) ||
    (rec.or_number?.toLowerCase().includes(term)) ||
    (rec.requested_for_name?.toLowerCase().includes(term))
  )
})

const openReceipt = (requestId) => {
  receiptRequestId.value = requestId
  showReceipt.value = true
}
</script>

<template>
  <div class="portal-shell flex h-screen bg-brand-gray font-sans overflow-hidden">
    
    <AdminSidebar v-if="isAdmin" activeMenu="Document Records" />
    <StaffSidebar v-else activeMenu="Document Records" :counts="counts" :canReview="canReview" />

    <div role="main" class="portal-workspace flex-1 p-8 overflow-y-auto">
      <div class="mb-8">
        <h1 class="m-0 text-gray-900 text-3xl font-bold tracking-tight">Transaction History</h1>
        <p class="text-gray-500 mt-1">Search and view all completed or rejected document requests.</p>
      </div>

      <div class="bg-white p-5 rounded-xl mb-6 shadow-sm border border-gray-100">
        <div class="relative">
          <div class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <svg class="h-5 w-5 text-gray-400" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clip-rule="evenodd" />
            </svg>
          </div>
          <input 
            type="text" 
            v-model="searchTerm"
            aria-label="Search by resident name, document type, OR number..."
            placeholder="Search by resident name, document type, OR number..." 
            class="w-full pl-10 pr-4 py-3 rounded-lg border border-gray-300 outline-none focus:ring-2 focus:ring-brand-blue focus:border-brand-blue transition-colors text-sm"
          />
        </div>
      </div>

      <p v-if="refreshFailed" role="alert" class="mb-4 p-3 bg-amber-50 text-amber-900">Unable to refresh transaction history. Records may be outdated. <button class="underline" @click="fetchDataAndSync">Retry now</button></p>
      <div class="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead class="bg-gray-50">
            <tr>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Date</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Resident / Applicant</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Document Type</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Status</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">OR Number</th>
              <th scope="col" class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wide font-bold border-b-2 border-gray-200">Processed By</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredRecords" :key="rec.request_id" class="border-b border-gray-50 hover:bg-gray-50">
              <td data-label="Date" class="py-4 px-6 text-gray-500 text-sm">
                {{ new Date(rec.date_requested).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) }}
              </td>
              <td data-label="Resident / Applicant" class="py-4 px-6">
                <div class="font-bold text-gray-900 text-sm">{{ rec.first_name }} {{ rec.last_name }}</div>
                <div v-if="rec.requested_for_others && rec.requested_for_name" class="mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                  👥 For: {{ rec.requested_for_name }}
                </div>
              </td>
              <td data-label="Document Type" class="py-4 px-6 font-semibold text-brand-blue text-sm">{{ rec.doc_name }}</td>
              <td data-label="Status" class="py-4 px-6">
                <span :class="['px-3 py-1.5 rounded-full text-xs font-bold border', rec.status === 'Released' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200']">
                  {{ rec.status }}
                </span>
              </td>
              <td data-label="OR Number" class="py-4 px-6">
                <button 
                  v-if="rec.or_number"
                  @click="openReceipt(rec.request_id)"
                  class="px-3 py-1.5 bg-green-50 text-green-700 border border-green-200 rounded font-bold text-xs hover:bg-green-100 transition-colors flex items-center gap-1"
                  title="Click to view receipt"
                >
                  📄 {{ rec.or_number }}
                </button>
                <span v-else class="text-gray-400 font-bold">-</span>
              </td>
              <td data-label="Processed By" class="py-4 px-6 text-gray-500 text-xs font-mono bg-gray-50/50">
                #{{ rec.processed_by || 'N/A' }}
              </td>
            </tr>
            <tr v-if="!refreshFailed && filteredRecords.length === 0">
              <td colspan="6" class="p-12 text-center text-gray-400 text-sm font-medium">No records found matching your search.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <ReceiptModal 
      :isOpen="showReceipt"
      @close="showReceipt = false"
      :requestId="receiptRequestId"
      mode="audit"
    />
  </div>
</template>
