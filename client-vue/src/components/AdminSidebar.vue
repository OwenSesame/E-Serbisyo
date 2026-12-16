<script setup>
import PersonnelNavigation from './PersonnelNavigation.vue'
defineProps({
  activeMenu: {
    type: String,
    default: 'Dashboard Overview'
  },
  badgeCounts: {
    type: Object,
    default: () => ({ pending: 0, ready: 0, residentApprovals: 0 })
  }
})
</script>

<template>
  <PersonnelNavigation title="Admin Portal">
    <div class="admin-navigation mt-4 flex flex-col">
      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Dashboard Overview' }"
        to="/admin-dashboard"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Dashboard Overview' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"></path></svg>
        Dashboard Overview
      </RouterLink>
      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Resident Approvals' }"
        to="/resident-approvals"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Resident Approvals' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"></path></svg>
        Resident Approvals
        <span v-if="badgeCounts.residentApprovals > 0" class="ml-auto bg-red-700 text-white text-xs font-bold px-2 py-0.5 rounded-full">{{ badgeCounts.residentApprovals }}</span>
      </RouterLink>
      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Account Management' }"
        to="/account-management"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Account Management' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
        Account Management
      </RouterLink>
      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Document Management' }"
        to="/document-management"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Document Management' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
        Document Management
      </RouterLink>

      <div class="mt-2 mb-2 mx-5 border-t border-white/10"></div>
      <div class="px-5 mb-2">
        <span class="text-[11px] uppercase tracking-widest text-blue-100 font-bold">Operations</span>
      </div>

      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Pending Review' }"
        to="/staff-pending"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Pending Review' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
        Pending Review
        <span v-if="badgeCounts.pending > 0" class="ml-auto bg-red-700 text-white text-xs font-bold px-2 py-0.5 rounded-full">{{ badgeCounts.pending }}</span>
      </RouterLink>
      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Printing & Releases' }"
        to="/staff-ready-to-print"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Printing & Releases' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"></path></svg>
        Printing & Releases
        <span v-if="badgeCounts.ready > 0" class="ml-auto bg-red-700 text-white text-xs font-bold px-2 py-0.5 rounded-full">{{ badgeCounts.ready }}</span>
      </RouterLink>
      <RouterLink to="/document-records" class="sidebar-nav-item" active-class="active">
        <svg aria-hidden="true" class="w-5 h-5 mr-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v16H4zM8 9h8M8 14h8"/></svg>
        Document Records
      </RouterLink>

      <div class="mt-2 mb-2 mx-5 border-t border-white/10"></div>
      <div class="px-5 mb-2">
        <span class="text-[11px] uppercase tracking-widest text-blue-100 font-bold">System</span>
      </div>

      <RouterLink
        class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Audit Logs' }"
        :to="{ name: 'audit-logs' }"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'Audit Logs' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"></path></svg>
        Audit Logs
      </RouterLink>
      <RouterLink
        class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'System Settings' }"
        :to="{ name: 'system-settings' }"
      >
        <svg class="w-5 h-5 mr-3" :class="activeMenu === 'System Settings' ? 'text-white' : 'text-blue-200 group-hover:text-white'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
        System Settings
      </RouterLink>
    </div>
  </PersonnelNavigation>
</template>
