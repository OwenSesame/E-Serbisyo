<script setup>
import { ref, onUnmounted, onMounted, computed } from 'vue'
import axios from 'axios'
import AdminSidebar from '../components/AdminSidebar.vue'
import ReceiptModal from '../components/ReceiptModal.vue'
import { useToast } from '../composables/useToast'

const logs = ref([])
const securityOnly = ref(false)
const securityActions = new Set(['Document Preview','Preview Denied','Upload Rejected','Resident Preview Denied','Resident Upload Rejected'])
const searchTerm = ref('')
const dateFilter = ref('')
const badgeCounts = ref({ pending: 0, ready: 0, residentApprovals: 0 })
const showReceipt = ref(false)
const receiptRequestId = ref(null)
const toast = useToast()

const exporting = ref(false)
let logVersion = 0
const fetchLogs = async () => {
  const version = ++logVersion
  try {
    const response = await axios.get('/api/admin/audit-logs')
    if (version !== logVersion) return false
    logs.value = response.data
    return true
  } catch (error) {
    toast.error('Audit logs could not be refreshed. Please try again.')
    return false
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

let interval
onUnmounted(() => {
  clearInterval(interval)
  window.removeEventListener('focus', refreshLogs)
})

function refreshLogs() {
  if (!exporting.value) fetchLogs()
}

onMounted(() => {
  window.addEventListener('focus', refreshLogs)
  fetchLogs()
  fetchCounts()
  interval = setInterval(fetchCounts, 5000)
})

const filteredLogs = computed(() => {
  return logs.value.filter(log => {
    if (securityOnly.value && !securityActions.has(log.action_type)) return false
    const matchesSearch =
      log.action_type.toLowerCase().includes(searchTerm.value.toLowerCase()) ||
      (log.details || '').toLowerCase().includes(searchTerm.value.toLowerCase()) ||
      (log.user_role || '').toLowerCase().includes(searchTerm.value.toLowerCase()) ||
      (log.user_name && log.user_name.toLowerCase().includes(searchTerm.value.toLowerCase()))
    
    const matchesDate = dateFilter.value === '' || new Date(log.timestamp).toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' }) === dateFilter.value
    
    return matchesSearch && matchesDate
  })
})

const exportToCSV = async () => {
  if (exporting.value) return
  exporting.value = true
  const refreshed = await fetchLogs()
  exporting.value = false
  if (!refreshed) return
  if (filteredLogs.value.length === 0) {
    toast.error("No logs to export.")
    return
  }
  const rows = [['Timestamp', 'User', 'Role', 'Action', 'Details'], ...filteredLogs.value.map(log => [
    new Date(log.timestamp).toLocaleString(), log.user_name || 'Unverified', log.user_role || '', log.action_type, log.details
  ])]
  const csvCell = value => {
    const text = String(value ?? '').replace(/^([=+@\-\t\r])/, "'$1")
    return '"' + text.replaceAll('"', '""') + '"'
  }
  const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'System_Audit_Logs.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const openReceipt = (details) => {
  const match = details?.match(/request #(\d+)/i)
  if (match && match[1]) {
    receiptRequestId.value = match[1]
    showReceipt.value = true
  }
}
</script>

<template>
  <div class="portal-shell flex h-screen bg-brand-gray font-sans overflow-hidden">
    
    <AdminSidebar activeMenu="Audit Logs" :badgeCounts="badgeCounts" />

    <div role="main" class="portal-workspace flex-1 p-8 overflow-y-auto">
      <div class="flex justify-between items-start mb-4">
        <div>
          <h1 class="text-[#0f172a] m-0 text-3xl font-bold">System Audit Logs</h1>
          <p class="text-[#64748b] mb-8 mt-1">Tracking every administrative action and system change.</p>
        </div>
        <button :disabled="exporting" @click="exportToCSV" class="self-end px-5 py-2.5 bg-emerald-500 text-white rounded-lg font-bold hover:bg-emerald-600 transition whitespace-nowrap shadow-sm">
          📥 Export CSV
        </button>
      </div>

      <!-- Filters -->
      <div class="flex flex-wrap items-end gap-4 mb-5 bg-white p-5 rounded-xl shadow-sm border border-gray-100">
        <div class="flex-[2]">
          <label for="AuditLogs-1" class="block text-xs font-bold text-gray-500 mb-1">SEARCH ACTIONS, USERS OR ROLES</label>
          <input id="AuditLogs-1"
            type="text" 
            placeholder="e.g. Privilege Change, Update, or Staff Name..." 
            v-model="searchTerm"
            class="w-full p-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-brand-blue"
          />
        </div>
        <div class="flex-1">
          <label for="AuditLogs-2" class="block text-xs font-bold text-gray-500 mb-1">FILTER BY DATE</label>
          <input id="AuditLogs-2"
            type="date" 
            v-model="dateFilter"
            class="w-full p-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-brand-blue"
          />
        </div>
        <label class="flex items-center gap-2 py-3 text-sm font-medium text-slate-700">
          <input v-model="securityOnly" type="checkbox" class="accent-blue-800" />
          Document security only
        </label>
        <button @click="() => { searchTerm = ''; dateFilter = ''; securityOnly = false }" class="self-end px-5 py-2.5 bg-gray-50 border border-gray-300 rounded-lg hover:bg-gray-100 transition font-medium text-gray-600">
          Reset
        </button>
      </div>

      <!-- Table -->
      <div class="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
        <table class="w-full text-left border-collapse table-fixed">
          <colgroup>
            <col class="w-[180px]" />
            <col class="w-[160px]" />
            <col class="w-[160px]" />
            <col />
          </colgroup>
          <thead>
            <tr class="bg-gray-50 border-b-2 border-gray-200">
              <th scope="col" class="py-4 px-5 text-gray-500 text-xs font-bold">TIMESTAMP</th>
              <th scope="col" class="py-4 px-5 text-gray-500 text-xs font-bold">USER</th>
              <th scope="col" class="py-4 px-5 text-gray-500 text-xs font-bold">ACTION</th>
              <th scope="col" class="py-4 px-5 text-gray-500 text-xs font-bold">DETAILS</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in filteredLogs" :key="log.log_id" class="border-b border-gray-50 hover:bg-gray-50/50">
              <td data-label="TIMESTAMP" class="py-4 px-5 align-top">
                <span class="block font-semibold text-gray-700">
                  {{ new Date(log.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) }}
                </span>
                <span class="text-xs text-gray-400">
                  {{ new Date(log.timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) }}
                </span>
              </td>
              <td data-label="USER" class="py-4 px-5 align-top font-bold text-sm text-gray-800">
                <span class="block break-words">{{ log.user_name || 'Unverified' }}</span>
                <span v-if="log.user_role && log.user_role !== 'System'"
                      class="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {{ log.user_role }}
                </span>
              </td>
              <td data-label="ACTION" class="py-4 px-5 align-top">
                <span :class="[
                  'px-2.5 py-1 rounded-[4px] text-[11px] font-bold whitespace-nowrap',
                  securityActions.has(log.action_type) ? (log.action_type === 'Document Preview' ? 'bg-blue-100 text-blue-800' : 'bg-red-100 text-red-800') :
                  log.action_type === 'Privilege Change' ? 'bg-amber-100 text-amber-800' :
                  log.action_type === 'Login' || log.action_type === 'Logout' ? 'bg-gray-100 text-gray-600' :
                  'bg-indigo-100 text-indigo-800'
                ]">
                  {{ log.action_type }}
                </span>
              </td>
              <td data-label="DETAILS" class="py-4 px-5 align-top text-gray-600 text-sm leading-relaxed break-words">
                {{ log.details }}
                <div v-if="log.action_type === 'Payment & OR Generated' && log.details?.includes('OR #')" class="mt-2.5">
                  <button 
                    @click="openReceipt(log.details)"
                    class="px-3 py-1.5 bg-blue-500 text-white border-none rounded cursor-pointer text-[11px] font-bold hover:bg-blue-600 transition"
                  >
                    👁️ View Receipt Slip
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="filteredLogs.length === 0">
              <td colspan="4" class="p-10 text-center text-gray-400 font-medium">No logs match your search criteria.</td>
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
