import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useUserStore } from '@/store/user'

export function useAuth() {
  const router = useRouter()
  const userStore = useUserStore()
  
  const isAuthenticated = computed(() => {
    return !!localStorage.getItem('authToken')
  })
  
  const currentUser = computed(() => {
    // First try to get from store
    if (userStore.currentUser) {
      return userStore.currentUser
    }
    
    // Fallback to localStorage if store is not populated
    try {
      const storedUser = localStorage.getItem('currentUser')
      if (storedUser) {
        const user = JSON.parse(storedUser)
        // Update the store with the localStorage data
        userStore.setCurrentUser(user)
        return user
      }
    } catch (error) {
      console.error('Error parsing stored user:', error)
    }
    
    return null
  })
  
  const isMasterAccess = computed(() => {
    return localStorage.getItem('isMasterAccess') === 'true'
  })
  
  const hasPermission = (permission) => {
    // Master access has all permissions
    if (isMasterAccess.value) {
      return true
    }
    
    // Admin has all permissions
    if (currentUser.value?.role === 'admin') {
      return true
    }
    
    // Check user's specific permissions from backend
    if (currentUser.value?.permissions) {
      return currentUser.value.permissions[permission] || false
    }
    
    // Default permissions for regular users
    const defaultPermissions = ['canViewDashboard']
    return defaultPermissions.includes(permission)
  }
  
  const isAdmin = computed(() => {
    return currentUser.value?.role === 'admin' || isMasterAccess.value
  })
  
  const isCoAdmin = computed(() => {
    return currentUser.value?.role === 'co-admin'
  })
  
  const canManageUsers = computed(() => {
    return hasPermission('canManageUsers')
  })
  
  const canCreateUsers = computed(() => {
    return currentUser.value?.role === 'admin' || isMasterAccess.value
  })
  
  const canDeleteUsers = computed(() => {
    return currentUser.value?.role === 'admin' || isMasterAccess.value
  })
  
  const canModifyRoles = computed(() => {
    return currentUser.value?.role === 'admin' || isMasterAccess.value
  })
  
  const canAccessSettings = computed(() => {
    return hasPermission('canModifySettings')
  })
  
  const canControlActuators = computed(() => {
    return hasPermission('canControlActuators')
  })
  
  const canAccessAnalytics = computed(() => {
    return hasPermission('canAccessAnalytics')
  })
  
  const canViewDashboard = computed(() => {
    return hasPermission('canViewDashboard')
  })
  
  const canViewHistory = computed(() => {
    return hasPermission('canViewHistory') || hasPermission('canViewDashboard')
  })
  
  const canExportData = computed(() => {
    return hasPermission('canExportData')
  })
  
  const canViewUserActivities = computed(() => {
    return hasPermission('canViewUserActivities')
  })
  
  const canModifyUserCredentials = computed(() => {
    return hasPermission('canModifyUserCredentials')
  })
  
  const canModifyUserPermissions = computed(() => {
    return hasPermission('canModifyUserPermissions')
  })
  
  const logout = async () => {
    try {
      console.log('useAuth logout called')
      
      // Clear user store first
      await userStore.logout()
      
      // Ensure all auth data is cleared
      localStorage.removeItem('authToken')
      localStorage.removeItem('currentUser')
      localStorage.removeItem('isAuthenticated')
      localStorage.removeItem('authMethod')
      localStorage.removeItem('isMasterAccess')
      
      console.log('Navigating to login...')
      
      // Use replace to prevent back navigation to authenticated pages
      await router.replace('/login')
      
      // Verify we're on the login page
      setTimeout(() => {
        if (router.currentRoute.value.path !== '/login') {
          console.log('Router navigation failed, using window.location')
          window.location.replace('/login')
        }
      }, 50)
      
    } catch (error) {
      console.error('Logout error in useAuth:', error)
      // Force redirect even if there's an error
      window.location.replace('/login')
    }
  }
  
  const checkAuth = () => {
    if (!isAuthenticated.value) {
      router.push('/login')
      return false
    }
    return true
  }
  
  return {
    isAuthenticated,
    currentUser,
    isMasterAccess,
    isAdmin,
    isCoAdmin,
    hasPermission,
    canManageUsers,
    canCreateUsers,
    canDeleteUsers,
    canModifyRoles,
    canAccessSettings,
    canControlActuators,
    canAccessAnalytics,
    canViewDashboard,
    canViewHistory,
    canExportData,
    canViewUserActivities,
    canModifyUserCredentials,
    canModifyUserPermissions,
    logout,
    checkAuth
  }
}