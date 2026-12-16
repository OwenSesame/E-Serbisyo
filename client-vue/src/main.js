import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import router from './router'
import axios from 'axios'

// Set up global Axios interceptor for JWT authentication
axios.interceptors.request.use(config => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
}, error => {
  return Promise.reject(error)
})

function endSession() {
  for (const key of ['token','role','userRole','userId','residentId','firstName','canReview']) {
    localStorage.removeItem(key)
  }
  router.replace({ name: 'login' })
}

axios.interceptors.response.use(response => {
  const { url, method, headers } = response.config
  if (method === 'put' && (url === '/api/auth/personnel/password' || url.startsWith('/api/auth/profile/change-password/')) &&
      headers.Authorization === 'Bearer ' + localStorage.getItem('token')) endSession()
  return response
}, error => {
  const token = localStorage.getItem('token')
  if (error.response?.status === 401 && token &&
      error.config?.headers?.Authorization === `Bearer ${token}`) {
    endSession()
  }
  return Promise.reject(error)
})

const app = createApp(App)

app.use(router)

app.mount('#app')
