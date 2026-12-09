import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'login',
      component: () => import('../views/Login.vue')
    },
    {
      path: '/register',
      name: 'register',
      component: () => import('../views/Register.vue')
    },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: () => import('../views/ForgotPassword.vue')
    },
    {
      path: '/reset-password/:token',
      name: 'reset-password',
      component: () => import('../views/ResetPassword.vue')
    },
    {
      path: '/admin-dashboard',
      name: 'admin-dashboard',
      meta: { roles: ['Admin'] },
      component: () => import('../views/AdminDashboard.vue')
    },
    {
      path: '/resident-dashboard',
      name: 'resident-dashboard',
      meta: { roles: ['Resident'] },
      component: () => import('../views/ResidentDashboard.vue')
    },
    {
      path: '/staff-home',
      name: 'staff-home',
      meta: { roles: ['Staff'] },
      component: () => import('../views/StaffHome.vue')
    },
    {
      path: '/audit-logs',
      name: 'audit-logs',
      meta: { roles: ['Admin'] },
      component: () => import('../views/AuditLogs.vue')
    },
    {
      path: '/system-settings',
      name: 'system-settings',
      meta: { roles: ['Admin'] },
      component: () => import('../views/SystemSettings.vue')
    },
    {
      path: '/resident-approvals',
      name: 'resident-approvals',
      meta: { roles: ['Admin'] },
      component: () => import('../views/ResidentApprovals.vue')
    },
    {
      path: '/account-management',
      name: 'account-management',
      meta: { roles: ['Admin'] },
      component: () => import('../views/AccountManagement.vue')
    },
    {
      path: '/document-management',
      name: 'document-management',
      meta: { roles: ['Admin'] },
      component: () => import('../views/DocumentManagement.vue')
    },
    {
      path: '/document-records',
      name: 'document-records',
      meta: { roles: ['Staff', 'Admin'] },
      component: () => import('../views/DocumentRecords.vue')
    },
    {
      path: '/staff-pending',
      name: 'staff-pending',
      meta: { roles: ['Staff', 'Admin'] },
      component: () => import('../views/StaffPendingReview.vue')
    },
    {
      path: '/staff-ready-to-print',
      name: 'staff-ready-to-print',
      meta: { roles: ['Staff', 'Admin'] },
      component: () => import('../views/StaffReadyToPrint.vue')
    },
    {
      path: '/print/:id',
      name: 'print',
      meta: { roles: ['Staff', 'Admin'] },
      component: () => import('../views/PrintCertificate.vue')
    },
    {
      path: '/profile',
      name: 'profile',
      meta: { roles: ['Resident'] },
      component: () => import('../views/Profile.vue')
    },
    {
      path: '/document-request',
      name: 'document-request',
      meta: { roles: ['Resident'] },
      component: () => import('../views/DocumentRequest.vue')
    },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})

const homes = { Resident: 'resident-dashboard', Staff: 'staff-home', Admin: 'admin-dashboard' }
router.beforeEach(to => {
  if (!to.meta.roles) return
  const role = localStorage.getItem('role')
  const token = localStorage.getItem('token')
  if (!token || token === 'undefined' || !Object.hasOwn(homes, role)) return { name: 'login' }
  if (!to.meta.roles.includes(role)) return { name: homes[role] }
})

export default router
