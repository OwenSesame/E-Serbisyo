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

axios.interceptors.response.use(response => response, error => {
  const token = localStorage.getItem('token')
  if (error.response?.status === 401 && token &&
      error.config?.headers?.Authorization === `Bearer ${token}`) {
    for (const key of ['token','role','userRole','userId','residentId','firstName','canReview']) {
      localStorage.removeItem(key)
    }
    if (router.currentRoute.value.meta.roles) router.replace({ name: 'login' })
  }
  return Promise.reject(error)
})

const app = createApp(App)

app.use(router)

app.mount('#app')
