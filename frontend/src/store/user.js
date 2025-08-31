import { defineStore } from 'pinia'
import axios from 'axios'

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000/api'

// Create axios instance with auth interceptor
const apiClient = axios.create({
  baseURL: API_URL
})

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('authToken')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export const useUserStore = defineStore('user', {
  state: () => ({
    currentUser: null,
    users: [],
    userActivity: [],
    activityAnalytics: null,
    isLoading: false,
    error: null
  }),

  getters: {
    isAdmin: (state) => state.currentUser?.role === 'admin',
    isMasterAccess: () => localStorage.getItem('isMasterAccess') === 'true',
    canManageUsers: (state) => state.currentUser?.role === 'admin' || localStorage.getItem('isMasterAccess') === 'true'
  },

  actions: {
    // Set current user (needed by useAuth composable)
    setCurrentUser(user) {
      this.currentUser = user
      if (user) {
        localStorage.setItem('currentUser', JSON.stringify(user))
      }
    },

    // Initialize user from localStorage
    initializeUser() {
      const userStr = localStorage.getItem('currentUser')
      if (userStr) {
        try {
          this.currentUser = JSON.parse(userStr)
        } catch (error) {
          console.error('Error parsing user data:', error)
          localStorage.removeItem('currentUser')
        }
      }
    },

    // Load current user profile
    async loadCurrentUser() {
      try {
        this.isLoading = true
        const response = await apiClient.get('/users/me')
        this.currentUser = response.data.data
        localStorage.setItem('currentUser', JSON.stringify(this.currentUser))
        return this.currentUser
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to load user profile'
        console.error('Error loading current user:', error)
        return null
      } finally {
        this.isLoading = false
      }
    },

    // Load all users
    async loadUsers() {
      try {
        this.isLoading = true
        const response = await apiClient.get('/users')
        this.users = response.data.data
        return this.users
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to load users'
        console.error('Error loading users:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Create new user
    async createUser(userData) {
      try {
        this.isLoading = true
        const response = await apiClient.post('/users', userData)
        this.users.push(response.data.data)
        return response.data.data
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to create user'
        console.error('Error creating user:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Update user
    async updateUser(userId, userData) {
      try {
        this.isLoading = true
        const response = await apiClient.put(`/users/${userId}`, userData)
        const index = this.users.findIndex(u => u._id === userId)
        if (index !== -1) {
          this.users[index] = response.data.data
        }
        // Update current user if it's the same user
        if (this.currentUser?._id === userId) {
          this.currentUser = response.data.data
          localStorage.setItem('currentUser', JSON.stringify(this.currentUser))
        }
        return response.data.data
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to update user'
        console.error('Error updating user:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Delete user
    async deleteUser(userId) {
      try {
        this.isLoading = true
        await apiClient.delete(`/users/${userId}`)
        this.users = this.users.filter(u => u._id !== userId)
        return true
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to delete user'
        console.error('Error deleting user:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Change user credentials
    async changeUserCredentials(userId, credentialsData) {
      try {
        this.isLoading = true
        const response = await apiClient.post(`/users/${userId}/change-credentials`, credentialsData)
        return response.data
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to change credentials'
        console.error('Error changing credentials:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Unlock user account
    async unlockUser(userId) {
      try {
        this.isLoading = true
        const response = await apiClient.post(`/users/${userId}/unlock`)
        return response.data
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to unlock user'
        console.error('Error unlocking user:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Load user activity
    async loadUserActivity(userId, params = {}) {
      try {
        this.isLoading = true
        const response = await apiClient.get(`/users/${userId}/activity`, { params })
        this.userActivity = response.data.data.activities
        return response.data.data
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to load user activity'
        console.error('Error loading user activity:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Load activity analytics
    async loadActivityAnalytics(params = {}) {
      try {
        this.isLoading = true
        const response = await apiClient.get('/users/analytics/activity', { params })
        this.activityAnalytics = response.data.data
        return response.data.data
      } catch (error) {
        this.error = error.response?.data?.message || 'Failed to load activity analytics'
        console.error('Error loading activity analytics:', error)
        throw error
      } finally {
        this.isLoading = false
      }
    },

    // Clear error
    clearError() {
      this.error = null
    },

    // Logout
    async logout() {
      try {
        console.log('User store logout called')
        
        // Clear local storage completely
        localStorage.removeItem('authToken')
        localStorage.removeItem('currentUser')
        localStorage.removeItem('isAuthenticated')
        localStorage.removeItem('authMethod')
        localStorage.removeItem('isMasterAccess')
        
        // Clear store state
        this.currentUser = null
        this.users = []
        this.userActivity = []
        this.activityAnalytics = null
        this.error = null
        
        console.log('User store state cleared')
        
        return true
      } catch (error) {
        console.error('Logout error in store:', error)
        // Even if there's an error, clear everything
        localStorage.clear()
        this.currentUser = null
        this.users = []
        return false
      }
    }
  }
})
