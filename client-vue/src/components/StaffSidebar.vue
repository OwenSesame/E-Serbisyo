<script setup>
import PersonnelNavigation from './PersonnelNavigation.vue'
defineProps({
  activeMenu: {
    type: String,
    default: 'Home Dashboard'
  },
  canReview: {
    type: Boolean,
    default: false
  },
  counts: {
    type: Object,
    default: () => ({ pending: 0, ready: 0 })
  }
})
</script>

<template>
  <PersonnelNavigation title="Front Desk">
    <div class="mt-4 flex flex-col">
      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Home Dashboard' }"
        to="/staff-home"
      >
        <span class="mr-3 text-lg">🏠</span>
        Home Dashboard
      </RouterLink>

      <RouterLink v-if="canReview"
        class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Pending Review' }"
        to="/staff-pending"
      >
        <span class="mr-3 text-lg">📋</span>
        Pending Review
        <span v-if="counts.pending > 0" class="ml-auto bg-red-700 text-white text-xs font-bold px-2 py-0.5 rounded-full">{{ counts.pending }}</span>
      </RouterLink>

      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Ready to Print' }"
        to="/staff-ready-to-print"
      >
        <span class="mr-3 text-lg">🔖</span>
        Printing & Releases
        <span v-if="counts.ready > 0" class="ml-auto bg-red-700 text-white text-xs font-bold px-2 py-0.5 rounded-full">{{ counts.ready }}</span>
      </RouterLink>

      <RouterLink class="sidebar-nav-item group"
        :class="{ 'active': activeMenu === 'Document Records' }"
        to="/document-records"
      >
        <span class="mr-3 text-lg">📁</span>
        Document Records
      </RouterLink>
    </div>
  </PersonnelNavigation>
</template>
