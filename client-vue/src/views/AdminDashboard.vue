<script setup>
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { Doughnut } from 'vue-chartjs'
import { Chart as ChartJS, Tooltip, ArcElement } from 'chart.js'
import AdminSidebar from '../components/AdminSidebar.vue'

ChartJS.register(Tooltip, ArcElement)

const router = useRouter()
const stats = ref({
  totalResidents: 0,
  activeQueue: 0,
  awaitingApproval: 0,
  topReasons: [],
  frequentDocs: []
})
const isStatsLoading = ref(true)
const badgeCounts = ref({ pending: 0, ready: 0, residentApprovals: 0 })
const currentTime = ref('')
const currentDate = ref('')
let timeInterval = null

const searchQuery = ref('')
const showSearchDropdown = ref(false)
const searchOptions = [
  { name: 'Dashboard', path: '/admin-dashboard' },
  { name: 'Account Management', path: '/account-management' },
  { name: 'Residents', path: '/account-management?tab=residents' },
  { name: 'Staff', path: '/account-management?tab=staff' },
  { name: 'Document Management', path: '/document-management' },
  { name: 'Resident Approvals', path: '/resident-approvals' },
  { name: 'Pending Review', path: '/staff-pending' },
  { name: 'Printing & Releases', path: '/staff-ready-to-print' },
  { name: 'System Settings', path: '/system-settings' },
  { name: 'Audit Logs', path: '/audit-logs' }
]

const filteredSearch = computed(() => {
  if (!searchQuery.value) return []
  const q = searchQuery.value.toLowerCase()
  return searchOptions.filter(opt => opt.name.toLowerCase().includes(q))
})

const handleSearchSelect = (path) => {
  router.push(path)
  searchQuery.value = ''
  showSearchDropdown.value = false
}

const closeSearch = () => { showSearchDropdown.value = false }

const updateDateTime = () => {
  const now = new Date()
  currentTime.value = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  currentDate.value = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

const fetchStats = async () => {
  try {
    const response = await axios.get('/api/admin/dashboard-stats')
    stats.value = response.data
  } catch (error) {
    console.error("Failed to fetch admin stats", error)
  } finally {
    isStatsLoading.value = false
  }
}

const fetchCounts = async () => {
  try {
    const [requestsRes, residentsRes] = await Promise.all([
      axios.get('/api/staff/pending-requests'),
      axios.get('/api/admin/pending-residents')
    ])
    const pending = requestsRes.data.filter(req => req.status === 'Pending').length
    const printAndPickup = requestsRes.data.filter(req => 
      ['Ready to Print', 'Waiting for Printing', 'Ready for Pickup'].includes(req.status)
    ).length
    const residentApprovals = residentsRes.data.length
    badgeCounts.value = { pending, ready: printAndPickup, residentApprovals }
  } catch (error) {
    console.error("Failed to fetch notification counts", error)
  }
}

onMounted(() => {
  updateDateTime()
  timeInterval = setInterval(updateDateTime, 1000)
  
  fetchStats()
  fetchCounts()
  const dataInterval = setInterval(() => {
    fetchStats()
    fetchCounts()
  }, 10000)

  onUnmounted(() => {
    clearInterval(timeInterval)
    clearInterval(dataInterval)
  })
})

const largestCount = computed(() => Math.max(1, ...stats.value.frequentDocs.map(doc => Number(doc.value))))
const colors = ['#2563eb', '#0e8069', '#b45309', '#7956b5']
const hiddenReasons = ref([])
function toggleReason(name) {
  hiddenReasons.value = hiddenReasons.value.includes(name)
    ? hiddenReasons.value.filter(reason => reason !== name)
    : [...hiddenReasons.value, name]
}
const donutChartData = computed(() => ({
  labels: stats.value.topReasons.map(reason => reason.name),
  datasets: [{
    data: stats.value.topReasons.map(reason => hiddenReasons.value.includes(reason.name) ? 0 : Number(reason.value)),
    backgroundColor: colors,
    borderWidth: 0
  }]
}))
const visibleTotal = computed(() => donutChartData.value.datasets[0].data.reduce((sum, count) => sum + count, 0))
const donutChartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  cutout: '75%',
  plugins: { legend: { display: false } }
}
</script>

<template>
  <div class="flex h-screen bg-brand-gray font-sans overflow-hidden">
    
    <AdminSidebar activeMenu="Dashboard Overview" :badgeCounts="badgeCounts" />

    <!-- Main Content -->
    <div class="dashboard-content flex-1 min-w-0 p-4 lg:p-6 2xl:p-8 overflow-y-auto">
      
      <!-- Top Header -->
      <div class="flex flex-wrap gap-3 justify-between items-center mb-5">
        <h1 class="text-3xl font-bold text-[#1e293b] m-0">Dashboard Overview</h1>
        
        <div class="flex flex-wrap items-center gap-2 max-w-full">
          <div class="relative">
            <div class="flex items-center bg-white border border-gray-200 rounded-lg shadow-sm px-3 gap-2 focus-within:border-brand-blue transition-colors">
              <svg class="w-4 h-4 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
              <input 
                type="text" 
                v-model="searchQuery"
                @focus="showSearchDropdown = true"
                @blur="closeSearch"
                placeholder="Navigate to... (e.g. 'Settings')" 
                class="py-2 text-sm focus:outline-none bg-transparent min-w-0 w-[min(14rem,55vw)] text-gray-700 placeholder-gray-400"
              >
            </div>
            <div v-if="showSearchDropdown && filteredSearch.length > 0" class="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-50 max-h-60 overflow-y-auto">
              <div 
                v-for="item in filteredSearch" 
                :key="item.path"
                @mousedown.prevent @click="handleSearchSelect(item.path)"
                class="px-4 py-2.5 hover:bg-gray-50 cursor-pointer text-sm text-gray-700 font-medium flex items-center gap-2"
              >
                <svg class="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6"></path></svg>
                {{ item.name }}
              </div>
            </div>
            <div v-else-if="showSearchDropdown && searchQuery" class="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-50 p-4 text-sm text-gray-500 text-center">
              No matching pages found.
            </div>
          </div>
          
          <div class="dashboard-card py-2 px-4 shadow-sm border border-gray-100 flex flex-col justify-center items-end bg-white rounded-lg">
            <span class="text-xs text-gray-500 font-medium">{{ currentDate }}</span>
            <span class="text-base font-bold text-gray-800">{{ currentTime }}</span>
          </div>
        </div>
      </div>

      <!-- Quick Metrics -->
      <div class="metric-grid mb-5">
        <RouterLink :to="{ name: 'account-management', query: { tab: 'residents' } }" class="dashboard-card flex items-center gap-4 cursor-pointer hover:shadow-md transition-all border border-transparent hover:border-brand-blue bg-white p-4 rounded-xl">
          <div class="w-12 h-12 rounded-full bg-blue-50 flex items-center justify-center text-blue-500">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
          </div>
          <div>
            <h4 class="text-sm font-semibold text-gray-500 m-0 uppercase tracking-wide">Total Registered</h4>
            <p class="text-3xl font-bold text-gray-800 m-0 mt-1">{{ stats.totalResidents }}</p>
          </div>
        </RouterLink>
        
        <div class="dashboard-card flex items-center gap-4 bg-white p-4 rounded-xl border border-transparent">
          <div class="w-12 h-12 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-500">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
          </div>
          <div>
            <h4 class="text-sm font-semibold text-gray-500 m-0 uppercase tracking-wide">Active Queue</h4>
            <p class="text-3xl font-bold text-gray-800 m-0 mt-1">{{ stats.activeQueue }}</p>
          </div>
        </div>

        <div @click="router.push('/resident-approvals')" class="dashboard-card flex items-center gap-4 cursor-pointer hover:shadow-md transition-all border border-transparent hover:border-brand-blue bg-white p-4 rounded-xl">
          <div class="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-500">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"></path></svg>
          </div>
          <div>
            <h4 class="text-sm font-semibold text-gray-500 m-0 uppercase tracking-wide">Awaiting Approval</h4>
            <p class="text-3xl font-bold text-gray-800 m-0 mt-1">{{ stats.awaitingApproval }}</p>
          </div>
        </div>
      </div>

      <!-- Charts Section -->
      <div class="chart-grid">
        
        <!-- Bar Chart -->
        <div class="dashboard-card min-w-0">
          <div class="flex items-center gap-2 mb-6 border-b border-gray-100 pb-4">
            <svg class="w-5 h-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"></path></svg>
            <h3 class="text-lg font-bold text-gray-700 m-0">Most requested documents</h3>
          </div>
          <p v-if="isStatsLoading">Loading chart data…</p>
          <ol v-else-if="stats.frequentDocs.length" class="bars">
            <li v-for="doc in stats.frequentDocs" :key="doc.name">
              <div class="bar-label"><span>{{ doc.name }}</span><strong>{{ doc.value }}</strong></div>
              <div class="bar-track" aria-hidden="true"><div :style="{ width: (100 * doc.value / largestCount) + '%' }"></div></div>
            </li>
          </ol>
          <p v-else>No document requests found.</p>
        </div>

        <!-- Donut Chart -->
        <div class="dashboard-card">
          <div class="flex items-center gap-2 mb-6 border-b border-gray-100 pb-4">
            <svg class="w-5 h-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z"></path></svg>
            <h3 class="text-lg font-bold text-gray-700 m-0">Top request purposes</h3>
          </div>
          <p v-if="isStatsLoading">Loading chart data…</p>
          <div v-else-if="stats.topReasons.length" class="reason-layout">
            <div class="purpose-chart">
              <Doughnut :data="donutChartData" :options="donutChartOptions" aria-label="Requests by purpose" />
              <div class="ring-total"><strong>{{ visibleTotal }}</strong><small>Requests</small></div>
            </div>
            <ul class="reason-list">
              <li v-for="(reason, index) in stats.topReasons" :key="reason.name">
                <button type="button" :aria-pressed="!hiddenReasons.includes(reason.name)" @click="toggleReason(reason.name)">
                  <i aria-hidden="true" :style="{ background: colors[index] }"></i><span>{{ reason.name }}</span><strong>{{ reason.value }}</strong>
                </button>
              </li>
            </ul>
          </div>
          <p v-else>No request purposes available.</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dashboard-content { container-type: inline-size; }
.metric-grid,.chart-grid { display: grid; gap: 1rem; }
.metric-grid { grid-template-columns: repeat(auto-fit,minmax(min(100%,12rem),1fr)); }
.chart-grid { grid-template-columns: 1fr; align-items: start; }
.chart-grid > div { min-width: 0; padding: clamp(1rem,2cqw,1.5rem); }
.bars,.reason-list { list-style: none; padding: 0; margin: 0; }
.bars { display: grid; gap: .9rem; }
.bar-label { display: flex; justify-content: space-between; gap: 1rem; font-size: .9rem; }
.bar-label span,.reason-list span { overflow-wrap: anywhere; }
.bar-track { height: .55rem; margin-top: .3rem; border-radius: 1rem; background: #edf1f7; }
.bar-track div { height: 100%; background: #3961aa; border-radius: inherit; }
.reason-layout { display: flex; align-items: center; flex-wrap: wrap; gap: 1rem; }
.purpose-chart { --diameter: clamp(7rem,14cqw,10rem); flex: 0 0 var(--diameter); width: var(--diameter); height: var(--diameter); position: relative; margin-inline: auto; }
.purpose-chart :deep(canvas) { position: absolute; inset: 0; }
.ring-total { position: absolute; inset: 0; pointer-events: none; display: grid; align-content: center; justify-items: center; }
.ring-total strong { font-size: 1.25rem; }
.reason-list { flex: 1 1 10rem; min-width: 0; }
.reason-list button { display: grid; grid-template-columns: .65rem 1fr auto; align-items: baseline; gap: .5rem; width: 100%; text-align: left; padding: .4rem 0; font-size: .875rem; cursor: pointer; }
.reason-list i { width: .65rem; height: .65rem; border-radius: 50%; }
.reason-list [aria-pressed="false"] span { text-decoration: line-through; color: #626d7d; }
@container (min-width: 50rem) { .chart-grid { grid-template-columns: repeat(2,minmax(0,1fr)); } }
</style>
