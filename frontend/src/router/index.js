import { createRouter, createWebHistory } from 'vue-router'
import Home from '@/views/Home.vue'

const routes = [
  {
    path: '/',
    redirect: '/login'
  },
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/Login.vue'),
    meta: {
      requiresAuth: false
    }
  },
  {
    path: '/home',
    name: 'Home',
    component: Home,
    meta: {
      requiresAuth: true
    }
  },
  {
    path: '/dashboard',
    name: 'Dashboard',
    component: () => import('@/views/Dashboard.vue'),
    meta: {
      requiresAuth: true
    }
  },
  {
    path: '/monitoring',
    name: 'Monitoring',
    component: () => import('@/views/Sensors.vue'),
    meta: {
      requiresAuth: true
    }
  },
  {
    path: '/control',
    name: 'Control',
    component: () => import('@/views/Actuators.vue'),
    meta: {
      requiresAuth: true,
      permission: 'canControlActuators'
    }
  },
  {
    path: '/analytics',
    name: 'Analytics',
    component: () => import('@/views/Analytics.vue'),
    meta: {
      requiresAuth: true,
      permission: 'canAccessSystemAnalytics' // Use separate permission
    }
  },
  {
    path: '/history',
    name: 'History',
    component: () => import('@/views/HistoryView.vue'),
    meta: {
      requiresAuth: true,
      permission: 'canAccessAnalytics' // Keep historical data permission
    }
  },
  {
    path: '/automation',
    name: 'Automation',
    component: () => import('@/views/Sensors.vue'),
    meta: {
      requiresAuth: true
    }
  },
  {
    path: '/users',
    name: 'UserManagement',
    component: () => import('@/views/UserManagement.vue'),
    meta: {
      requiresAuth: true,
      permission: 'canManageUsers'
    }
  },
  {
    path: '/settings',
    name: 'Settings',
    component: () => import('@/views/Settings.vue'),
    meta: {
      requiresAuth: true,
      permission: 'canModifySettings'
    }
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/login'
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

// Cache token validation to avoid repeated API calls
let tokenValidationCache = {
  token: null,
  isValid: false,
  timestamp: 0
}

const CACHE_DURATION = 5 * 60 * 1000 // 5 minutes

// Enhanced navigation guard with JWT and permissions
router.beforeEach(async (to, from, next) => {
  const token = localStorage.getItem('authToken')
  const userStr = localStorage.getItem('currentUser')
  
  console.log('Router guard:', { 
    to: to.path, 
    from: from.path, 
    hasToken: !!token,
    hasUser: !!userStr 
  })
  
  // Handle login page access
  if (to.path === '/login') {
    // Only validate token if coming from external navigation or refresh
    if (token && from.path !== '/login') {
      // Check cache first
      const now = Date.now()
      if (tokenValidationCache.token === token && 
          (now - tokenValidationCache.timestamp) < CACHE_DURATION) {
        if (tokenValidationCache.isValid) {
          console.log('Valid cached token, redirecting to home')
          next('/home')
          return
        }
      } else if (await isTokenValid(token)) {
        console.log('Valid token found, redirecting to home')
        next('/home')
        return
      }
    }
    
    // Clear any invalid/expired token data
    if (token) {
      console.log('Invalid token found, clearing auth data')
      localStorage.removeItem('authToken')
      localStorage.removeItem('currentUser')
      localStorage.removeItem('isAuthenticated')
      localStorage.removeItem('authMethod')
      localStorage.removeItem('isMasterAccess')
      tokenValidationCache = { token: null, isValid: false, timestamp: 0 }
    }
    next()
    return
  }

  // For root path, redirect to login
  if (to.path === '/') {
    next('/login')
    return
  }

  // Check authentication for protected routes
  if (to.matched.some(record => record.meta.requiresAuth)) {
    if (!token) {
      console.log('No token for protected route, redirecting to login')
      next('/login')
      return
    }

    // Only validate token if cache is expired or token changed
    const now = Date.now()
    let isValid = false
    
    if (tokenValidationCache.token === token && 
        (now - tokenValidationCache.timestamp) < CACHE_DURATION) {
      // Use cached validation
      isValid = tokenValidationCache.isValid
      console.log('Using cached token validation:', isValid)
    } else {
      // Validate and update cache
      isValid = await isTokenValid(token)
      tokenValidationCache = {
        token,
        isValid,
        timestamp: now
      }
    }

    if (!isValid) {
      console.log('Invalid token for protected route, clearing auth and redirecting to login')
      localStorage.removeItem('authToken')
      localStorage.removeItem('currentUser')
      localStorage.removeItem('isAuthenticated')
      localStorage.removeItem('authMethod')
      localStorage.removeItem('isMasterAccess')
      tokenValidationCache = { token: null, isValid: false, timestamp: 0 }
      next('/login')
      return
    }

    // Check permissions
    if (to.meta.permission) {
      const user = userStr ? JSON.parse(userStr) : null
      const isMasterAccess = localStorage.getItem('isMasterAccess') === 'true'
      
      if (!user && !isMasterAccess) {
        console.log('No user data for permission check, redirecting to login')
        next('/login')
        return
      }

      // Admin or master access has all permissions
      if (user?.role === 'admin' || isMasterAccess) {
        next()
        return
      }

      // Check specific permission
      if (!user?.permissions?.[to.meta.permission]) {
        console.log('Insufficient permissions, redirecting to home')
        next('/home')
        return
      }
    }

    next()
  } else {
    next()
  }
})

// Helper function to validate token
async function isTokenValid(token) {
  try {
    const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000/api'
    const response = await fetch(`${API_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    const isValid = response.ok
    console.log('Token validation result:', isValid)
    return isValid
  } catch (error) {
    console.error('Token validation error:', error)
    return false
  }
}

export default router