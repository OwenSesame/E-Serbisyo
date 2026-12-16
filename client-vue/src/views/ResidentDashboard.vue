<script setup>
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import ResidentSidebar from '../components/ResidentSidebar.vue'
import ConfirmModal from '../components/Modals/ConfirmModal.vue'
import { useToast } from '../composables/useToast'

const router = useRouter()
const toast = useToast()

const history = ref([])
const loadState = ref('loading')
const lastUpdated = ref('')
let refreshId = 0
let interval = null

const isConfirmModalOpen = ref(false)
const requestToCancel = ref(null)

const getDisplayStatus = (dbStatus, orNumber) => {
  if (!dbStatus || dbStatus === 'undefined') return 'Pending'
  if (dbStatus === 'Waiting for Printing') return 'Waiting for Printing'
  if (dbStatus === 'Ready for Pickup') {
    return orNumber ? 'Ready for Pickup (Paid)' : 'Ready for Pickup (Unpaid)'
  }
  if (dbStatus === 'Released') return 'Completed / Picked Up'
  return dbStatus
}

const fetchMyData = async () => {
  const id = ++refreshId
  try {
    const myId = localStorage.getItem('userId')
    if (!myId) return router.push('/')

    const historyResponse = await axios.get(`/api/requests/history/${myId}`)
    if (id !== refreshId) return
    lastUpdated.value = new Date().toLocaleString('en-PH')
    history.value = historyResponse.data
    loadState.value = 'ready'
  } catch (error) {
    if (id !== refreshId) return
    loadState.value = 'error'
    console.error("Dashboard sync error:", error)
  }
}

onMounted(() => {
  fetchMyData()
  interval = setInterval(fetchMyData, 5000)
})

onUnmounted(() => {
  if (interval) clearInterval(interval)
})

const activeRequests = computed(() => {
  return history.value.filter(req => 
    !['Released', 'Cancelled', 'Rejected'].includes(req.status)
  )
})

const myStats = computed(() => ({
  total: history.value.length,
  completed: history.value.filter(r => r.status === 'Released').length,
  pending: history.value.filter(r => ['Pending', 'Waiting for Printing', 'Ready for Pickup', 'Ready to Print'].includes(r.status)).length
}))

const promptCancel = (requestId) => {
  requestToCancel.value = requestId
  isConfirmModalOpen.value = true
}

const confirmCancel = async () => {
  if (!requestToCancel.value) return
  
  try {
    await axios.put(`/api/requests/cancel/${requestToCancel.value}`)
    toast.success("Application Cancelled Successfully.")
    isConfirmModalOpen.value = false
    fetchMyData()
  } catch (error) {
    const errorMsg = error.response?.data?.error || "Error cancelling request."
    toast.error(errorMsg)
    isConfirmModalOpen.value = false
  }
}

</script>

<template>
  <div class="flex flex-col md:flex-row min-h-screen font-sans pb-[calc(75px+env(safe-area-inset-bottom))] md:pb-0 bg-brand-gray">
    
    <ResidentSidebar />

    <div class="resident-workspace flex-1 min-w-0 p-4 md:p-6 xl:p-10">
      
      <header class="request-header">
        <div><p class="portal-name">Barangay Fortune E-Services</p><h1>My requests</h1></div>
        <RouterLink class="request-action" to="/document-request">Request a document <span aria-hidden="true">→</span></RouterLink>
      </header>
      <section class="mb-8" aria-labelledby="active-title">
        <h2 id="active-title" class="text-xl font-bold mb-4">Active requests</h2>
        <p v-if="lastUpdated" class="mb-2 text-sm text-gray-600">Last updated {{ lastUpdated }}</p>
        <p v-if="loadState === 'error'" role="status" class="mb-3 text-sm font-semibold text-amber-800">Unable to refresh your requests. Retrying automatically.</p>
        <div v-if="activeRequests.length" class="request-grid">
          <article v-for="queue in activeRequests" :key="queue.request_id" class="request-card">
            <h3>{{ queue.doc_name && queue.doc_name !== 'undefined' ? queue.doc_name : 'Document request' }}</h3>
            <p v-if="queue.requested_for_others && queue.requested_for_name">For {{ queue.requested_for_name }}</p>
            <div class="next-step" :class="{ ready: queue.status === 'Ready for Pickup' }">
              <strong>{{ getDisplayStatus(queue.status, queue.or_number) }}</strong>
              <p v-if="queue.status === 'Ready for Pickup' && queue.or_number">Collect your document. Official receipt {{ queue.or_number }}.</p>
              <p v-else-if="queue.status === 'Ready for Pickup'">Pay ₱{{ queue.base_fee || 0 }} at the cashier.</p>
              <p v-else-if="queue.status === 'Pending' || !queue.status || queue.status === 'undefined'">Wait for barangay staff to review your request.</p>
              <p v-else-if="['Waiting for Printing','Ready to Print'].includes(queue.status)">Check back here for pickup.</p>
            </div>
            <dl><div><dt>Pickup date</dt><dd>{{ queue.pick_up_date || queue.scheduled_date ? new Date(queue.pick_up_date || queue.scheduled_date).toLocaleDateString('en-PH', {month:'short',day:'numeric',year:'numeric'}) : 'To be scheduled' }}</dd></div>
            <div><dt>Queue number</dt><dd>{{ queue.daily_sequence_no ?? 'Unassigned' }}</dd></div></dl>
          </article>
        </div>
        <p v-else-if="loadState !== 'error'" class="empty-state">{{ loadState === 'loading' ? 'Loading requests…' : 'You have no active requests.' }}</p>
        <p v-if="history.length" class="summary">{{ myStats.total }} submitted · {{ myStats.pending }} in progress · {{ myStats.completed }} completed</p>
      </section>

      <!-- Transaction History Table -->
      <div class="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
        <div class="p-5 md:p-6 border-b border-gray-100">
          <h3 class="m-0 text-gray-900 text-xl font-bold tracking-tight">Request History</h3>
        </div>
        
        <div class="overflow-x-auto">
          <table class="history-table w-full border-collapse text-left">
            <thead class="bg-gray-50">
              <tr>
                <th class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wider font-bold border-b-2 border-gray-200">Date</th>
                <th class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wider font-bold border-b-2 border-gray-200">Document</th>
                <th class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wider font-bold border-b-2 border-gray-200">Payment</th>
                <th class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wider font-bold border-b-2 border-gray-200">Status</th>
                <th class="py-4 px-6 text-gray-500 text-xs uppercase tracking-wider font-bold border-b-2 border-gray-200">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="req in history" :key="req.request_id" class="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                <td class="py-4 px-6 text-gray-500 text-sm">
                  {{ new Date(req.date_requested).toLocaleDateString() }}
                  <div v-if="req.pick_up_date" class="text-[10px] text-gray-400 mt-1 uppercase tracking-wider font-bold">
                    For: {{ new Date(req.pick_up_date).toLocaleDateString() }}
                  </div>
                </td>
                <td class="py-4 px-6">
                  <div class="font-bold text-gray-900 text-sm">{{ req.doc_name === 'undefined' ? 'Official Document' : req.doc_name }}</div>
                  <div v-if="req.requested_for_others && req.requested_for_name" class="text-xs text-purple-700 font-semibold mt-0.5">
                    For: {{ req.requested_for_name }}
                  </div>
                  <div class="text-[11px] text-gray-500 font-medium mt-1 uppercase tracking-wider">Queue: {{ req.daily_sequence_no || '--' }}</div>
                </td>
                <td class="py-4 px-6">
                  <span v-if="req.or_number" class="px-2.5 py-1 rounded-md text-[10px] font-bold bg-green-50 text-green-700 border border-green-200 tracking-widest">
                    {{ req.or_number }}
                  </span>
                  <div v-else class="text-gray-900 text-sm font-bold">₱{{ req.base_fee || 0 }}</div>
                </td>
                <td class="py-4 px-6">
                  <span 
                    class="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border"
                    :class="[
                      (!req.status || req.status === 'undefined' || req.status === 'Pending' || req.status === 'Waiting for Printing') ? 'bg-amber-50 text-amber-700 border-amber-200' : '',
                      req.status === 'Ready for Pickup' ? 'bg-green-50 text-green-700 border-green-200' : '',
                      req.status === 'Released' ? 'bg-brand-blue/10 text-brand-blue border-brand-blue/20' : '',
                      (req.status === 'Cancelled' || req.status === 'Rejected') ? 'bg-red-50 text-red-700 border-red-200' : ''
                    ]"
                  >
                    {{ getDisplayStatus(req.status, req.or_number) }}
                  </span>
                  
                  <div v-if="req.status === 'Rejected' && req.remarks" class="text-red-500 text-xs mt-2 font-medium bg-red-50 p-2 rounded-md border border-red-100">
                    <span class="font-bold uppercase text-[9px] tracking-wider block mb-1">Reason for Rejection:</span>
                    {{ req.remarks }}
                  </div>
                </td>
                <td class="py-4 px-6">
                  <button 
                    v-if="!req.status || req.status === 'undefined' || req.status === 'Pending'"
                    @click="promptCancel(req.request_id)" 
                    class="px-3 py-1.5 text-xs rounded-lg border border-red-300 bg-white text-red-500 hover:bg-red-50 hover:border-red-400 font-bold transition-colors shadow-sm cursor-pointer"
                  >
                    Cancel
                  </button>
                  <span v-else class="text-gray-300 text-sm font-bold">--</span>
                </td>
              </tr>
              <tr v-if="history.length === 0 && loadState === 'ready'">
                <td colspan="5" class="p-12 text-center text-gray-400 text-sm font-medium">You have no historical requests.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

    </div>
    


    <!-- Cancellation Modal -->
    <ConfirmModal 
      :isOpen="isConfirmModalOpen"
      title="Cancel Request"
      message="Are you sure you want to cancel this document request? This action cannot be undone."
      confirmText="Yes, Cancel it"
      @confirm="confirmCancel"
      @cancel="isConfirmModalOpen = false"
    />
  </div>
</template>

<style scoped>
.resident-workspace { width: 100%; container-type: inline-size; max-width: 95rem; margin-inline: auto; }
.request-header { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; background: #173953; color: white; border-radius: 1rem; padding: clamp(1.35rem,4vw,3.5rem); margin-bottom: 2rem; }
.portal-name { color: #f6cd85; font-size: .9rem; font-weight: 600; }
.request-header h1 { font: 500 clamp(2.3rem,5vw,4rem)/1.12 Georgia,serif; letter-spacing: -.04em; margin-top: .4rem; }
.request-action { display: inline-flex; gap: 1rem; align-items: center; background: #f6cd85; color: #18334a; font-weight: 700; padding: .8rem 1rem; border-radius: .55rem; }
.request-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,18rem),1fr)); gap: 1rem; }
.request-card,.empty-state { background: white; padding: 1.25rem; border: 1px solid #d5dee4; border-radius: .9rem; }
.request-card h3 { font-size: 1.25rem; font-weight: 700; overflow-wrap: anywhere; }
.next-step { background: #f7f3ea; padding: .9rem; border-radius: .55rem; margin-block: 1rem; color: #61471e; }
.next-step.ready { background: #e5f2eb; color: #17553f; }
.request-card dl { display: flex; flex-wrap: wrap; gap: 1rem 2rem; }
.request-card dt,.summary { font-size: .875rem; color: #495b68; }
.request-card dd { font-weight: 650; }
.summary { margin: .8rem 0; }
@container (max-width: 48rem) {
  .history-table,.history-table tbody { display: block; }
  .history-table thead { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  .history-table tr { display: flex; flex-direction: column; padding: 1rem; border-bottom: 1px solid #d5dee4; }
  .history-table td { display: block; padding: .25rem 0; overflow-wrap: anywhere; }
  .history-table td:nth-child(2) { order: -1; }
  .history-table td:nth-child(3)::before { content: 'Payment'; display: inline-block; margin-right: .45rem; font-size: .8rem; color: #495b68; }
  .history-table td:nth-child(3) > div { display: inline; }
  .history-table td:last-child > span { display: none; }
  .history-table button { min-height: 44px; }
}
</style>
