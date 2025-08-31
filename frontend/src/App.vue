<template>
 <div :class="{ 'dark-mode': theme.isDark }" class="app-container">
    <router-view />
    <div class="floating-menu" ref="floatingMenu" :style="menuPosition">
      <button class="floating-menu-trigger" @click="toggleMenu" :class="{ 'has-notifications': unreadNotificationCount > 0 }">
        <i class="fas fa-ellipsis-v"></i>
        <!-- Optional: Add a small indicator on the main trigger too -->
        <span v-if="unreadNotificationCount > 0" class="trigger-notification-dot"></span>
      </button>
      
      <div class="floating-menu-items" :class="{ 'is-open': isMenuOpen }">
        <router-link to="/" class="menu-item" title="Home">
          <i class="fas fa-home"></i>
        </router-link>
        <button class="menu-item" @click="toggleNotifications" title="Notifications">
          <i class="fas fa-bell"></i>
          <span v-if="unreadNotificationCount > 0" class="notification-badge">
            {{ unreadNotificationCount > 99 ? '99+' : unreadNotificationCount }}
          </span>
        </button>
        <!-- Add admin-only sensor testing tool -->
        <button 
          v-if="isAdmin" 
          class="menu-item admin-tool" 
          @click="openSensorTestModal" 
          title="Sensor Testing (Admin)"
        >
          <i class="fas fa-flask"></i>
        </button>
        <!-- Add admin-only actuator reset tool -->
        <button 
          v-if="isAdmin" 
          class="menu-item admin-tool" 
          @click="openActuatorResetModal" 
          title="Actuator Reset (Admin)"
        >
          <i class="fas fa-power-off"></i>
        </button>
        <router-link to="/settings" class="menu-item" title="Settings">
          <i class="fas fa-cog"></i>
        </router-link>
        <button class="menu-item" @click="theme.toggleTheme" title="Theme">
          <i :class="themeIcon"></i>
        </button>
        <button class="menu-item" @click="confirmLogout" title="Logout">
          <i class="fas fa-sign-out-alt"></i>
        </button>
      </div>
    </div>
    <!-- Updated Notifications Panel -->
    <div class="notifications-panel" :class="{ 'is-open': showNotifications }">
      <div class="notifications-header">
        <h5 class="mb-0">
          <i class="fas fa-bell me-2"></i>
          Notifications
          <span v-if="notificationSummary.criticalCount > 0" class="critical-badge">
            {{ notificationSummary.criticalCount }}
          </span>
        </h5>
        <div class="header-actions">
          <button 
            v-if="notificationSummary.unreadCount > 0"
            class="btn btn-sm btn-outline-primary me-2" 
            @click="markAllNotificationsAsRead"
            title="Mark all as read"
          >
            <i class="fas fa-check-double"></i>
          </button>
          <div class="dropdown">
            <button 
              class="btn btn-sm btn-outline-secondary dropdown-toggle me-2" 
              type="button" 
              data-bs-toggle="dropdown" 
              aria-expanded="false"
              title="More actions"
            >
              <i class="fas fa-ellipsis-v"></i>
            </button>
            <ul class="dropdown-menu dropdown-menu-end">
              <li>
                <button 
                  class="dropdown-item" 
                  @click="clearAllNotifications"
                  :disabled="notifications.length === 0"
                >
                  <i class="fas fa-trash-alt me-2"></i>
                  Clear All
                </button>
              </li>
              <li>
                <button 
                  class="dropdown-item" 
                  @click="clearOldNotifications"
                >
                  <i class="fas fa-history me-2"></i>
                  Clear Old (30+ days)
                </button>
              </li>
              <li><hr class="dropdown-divider"></li>
              <li>
                <button 
                  class="dropdown-item" 
                  @click="refreshNotifications"
                >
                  <i class="fas fa-sync-alt me-2"></i>
                  Refresh
                </button>
              </li>
            </ul>
          </div>
          <button class="notification-close-btn" @click="toggleNotifications" title="Close">
            <i class="fas fa-times"></i>
          </button>
        </div>
      </div>
      <div class="notifications-list">
        <div v-if="notifications.length === 0" class="text-center text-muted py-3">
          <i class="fas fa-bell-slash mb-2 d-block" style="font-size: 2rem;"></i>
          No notifications
        </div>
 <div v-else v-for="notification in notifications" 
             :key="notification.id" 
             class="notification-item"
             :class="{ 
               'unread': !notification.isRead,
               'critical': notification.severity === 'critical',
               'warning': notification.severity === 'medium' && notification.type.includes('sensor'),
               'rule-notification': notification.type && notification.type.startsWith('rule_')
             }">
          <div class="notification-icon">
            <i :class="notification.icon || getNotificationIcon(notification)"></i>
          </div>
          <div class="notification-content" @click="markNotificationAsRead(notification.id)">
            <div class="notification-title">{{ notification.title }}</div>
            <div class="notification-message">{{ notification.message }}</div>
            <div class="notification-time">{{ notification.time }}</div>
          </div>
          <div class="notification-actions">
            <button 
              v-if="!notification.isRead"
              class="notification-action-btn notification-read-btn" 
              @click="markNotificationAsRead(notification.id)"
              title="Mark as read"
            >
              <i class="fas fa-check"></i>
            </button>
            <button 
              class="notification-action-btn notification-delete-btn" 
              @click="deleteNotification(notification.id)"
              title="Delete notification"
            >
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Confirmation Modal for Clear All -->
    <div v-if="showClearConfirm" class="confirmation-dialog">
      <div class="confirmation-content">
        <div class="confirmation-icon">
          <i class="fas fa-trash-alt"></i>
        </div>
        <h3>Clear All Notifications</h3>
        <p>Are you sure you want to delete all {{ notifications.length }} notifications? This action cannot be undone.</p>
        <div class="confirmation-buttons">
          <button @click="confirmClearAll" class="confirm-btn">
            <i class="fas fa-trash me-2"></i>
            Clear All
          </button>
          <button @click="showClearConfirm = false" class="cancel-btn">
            <i class="fas fa-times me-2"></i>
            Cancel
          </button>
        </div>
      </div>
    </div>

    <!-- Existing logout confirmation dialog -->
    <div v-if="showLogoutConfirm" class="confirmation-dialog">
      <div class="confirmation-content">
        <div class="confirmation-icon">
          <i class="fas fa-sign-out-alt"></i>
        </div>
        <h3>Confirm Logout</h3>
        <p>Are you sure you want to logout?</p>
        <div class="confirmation-buttons">
          <button @click="handleLogout" class="confirm-btn">
            <i class="fas fa-check me-2"></i>
            Yes
          </button>
          <button @click="showLogoutConfirm = false" class="cancel-btn">
            <i class="fas fa-times me-2"></i>
            Cancel
          </button>
        </div>
      </div>
    </div>

    <!-- Global toast notification system -->
    <div class="global-toast-container" v-if="toast.show">
      <div class="global-toast-message" :class="toast.type">
        <div class="global-toast-icon">
          <i :class="getToastIcon(toast.type)"></i>
        </div>
        <div class="global-toast-content">{{ toast.message }}</div>
        <button class="global-toast-close" @click="toast.show = false">&times;</button>
      </div>
    </div>

    <!-- Authentication Modal for Sensitive Actions -->
    <AuthenticationModal
      :show="showAuthModal"
      mode="verify"
      title="Authentication Required"
      subtitle="Please verify your identity to continue"
      :is-dark-mode="theme.isDark"
      :correct-pattern="[1, 2, 3, 6, 9]"
      correct-pin="1234"
      :allow-overlay-close="true"
      @success="handleAuthSuccess"
      @cancel="handleAuthCancel"
      @close="handleAuthCancel"
    />

    <!-- Add Sensor Test Modal -->
    <SensorTestModal
      :show="showSensorTestModal"
      @close="closeSensorTestModal"
      @success="handleSensorTestSuccess"
    />
        <ActuatorResetModal
      :show="showActuatorResetModal"
      @close="closeActuatorResetModal"
      @success="handleActuatorResetSuccess"
    />
  </div>

</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useThemeStore } from '@/store/theme'
import { useRouter } from 'vue-router'
import { useAuth } from '@/composables/useAuth'
import axios from 'axios'
import AuthenticationModal from '@/components/modals/AuthenticationModal.vue'
import SensorTestModal from '@/components/modals/SensorTestModal.vue'
import ActuatorResetModal from '@/components/modals/ActuatorResetModal.vue'
const theme = useThemeStore()
const auth = useAuth()
const isLoading = ref(true)
const loadingProgress = ref(0)
const showClearConfirm = ref(false)
const API_URL = process.env.VUE_APP_API_URL;

// Add computed property for admin check
const isAdmin = computed(() => auth.isAdmin.value)

// Add sensor test modal state
const showSensorTestModal = ref(false)
const showActuatorResetModal = ref(false)

// Add methods for sensor test modal
const openSensorTestModal = () => {
  isMenuOpen.value = false
  showSensorTestModal.value = true
}

const closeSensorTestModal = () => {
  showSensorTestModal.value = false
}

const handleSensorTestSuccess = (data) => {
  console.log('Sensor test completed:', data)
  // Optionally refresh sensor data or show additional feedback
}

const onLoadingComplete = async () => {
  try {
    await Promise.all([
      // Add any initial data fetching here
    ])
    setTimeout(() => {
      isLoading.value = false
    }, 500)
  } catch (error) {
    console.error('Error during initialization:', error)
    isLoading.value = false
  }
}

const openActuatorResetModal = () => {
  isMenuOpen.value = false
  showActuatorResetModal.value = true
}

const closeActuatorResetModal = () => {
  showActuatorResetModal.value = false
}

const handleActuatorResetSuccess = (data) => {
  console.log('Actuator reset completed:', data)
  // Optionally refresh actuator data or show additional feedback
  if (typeof window.showToast === 'function') {
    window.showToast('Actuator configuration reset completed', 'success')
  }
}

const updateLoadingProgress = (progress) => {
  loadingProgress.value = progress
}

const getNotificationIcon = (notification) => {
  const iconMap = {
    sensor_warning: 'fas fa-exclamation-triangle text-warning',
    sensor_critical: 'fas fa-exclamation-circle text-danger',
    rule_activated: 'fas fa-robot text-info',
    rule_deactivated: 'fas fa-robot text-secondary',
    system_alert: 'fas fa-bell text-primary'
  };

  return iconMap[notification.type] || 'fas fa-info-circle text-info';
};

onMounted(async () => {
  try {
    await new Promise(resolve => setTimeout(resolve, 100))
    updateLoadingProgress(100)
  } catch (error) {
    console.error('Error during app initialization:', error)
    isLoading.value = false
  }
})

// Add notifications data
const notifications = ref([])
const notificationSummary = ref({
  unreadCount: 0,
  activeCount: 0,
  criticalCount: 0
})

const showNotifications = ref(false)

// Update toggleNotifications function
const toggleNotifications = () => {
  showNotifications.value = !showNotifications.value
}

const themeIcon = computed(() => theme.isDark ? 'fas fa-sun' : 'fas fa-moon')

const hasUnreadNotifications = ref(false)
const isMenuOpen = ref(false)
const floatingMenu = ref(null)
const menuPosition = ref({
  bottom: '2rem',
  right: '2rem'
})

let isDragging = false
let startX = 0
let startY = 0
let startPositionX = 0
let startPositionY = 0

const toggleMenu = () => {
  isMenuOpen.value = !isMenuOpen.value
}

const startDrag = (e) => {
  if (e.target.closest('.menu-item')) return
  isDragging = true
  startX = e.clientX || e.touches[0].clientX
  startY = e.clientY || e.touches[0].clientY
  
  const rect = floatingMenu.value.getBoundingClientRect()
  startPositionX = rect.right
  startPositionY = rect.bottom
  
  document.addEventListener('mousemove', onDrag)
  document.addEventListener('touchmove', onDrag)
  document.addEventListener('mouseup', stopDrag)
  document.addEventListener('touchend', stopDrag)
}

const onDrag = (e) => {
  if (!isDragging) return
  
  const clientX = e.clientX || e.touches[0].clientX
  const clientY = e.clientY || e.touches[0].clientY
  
  const deltaX = clientX - startX
  const deltaY = clientY - startY
  
  const newRight = Math.max(10, Math.min(window.innerWidth - 66, startPositionX + deltaX))
  const newBottom = Math.max(10, Math.min(window.innerHeight - 66, startPositionY + deltaY))
  
  menuPosition.value = {
    right: `${window.innerWidth - newRight}px`,
    bottom: `${window.innerHeight - newBottom}px`
  }
}

const stopDrag = () => {
  isDragging = false
  document.removeEventListener('mousemove', onDrag)
  document.removeEventListener('touchmove', onDrag)
  document.removeEventListener('mouseup', stopDrag)
  document.removeEventListener('touchend', stopDrag)
}

const deleteNotification = async (notificationId) => {
  try {
    await axios.delete(`${API_URL}/notifications/${notificationId}`)
    
    // Find and remove notification from local array
    const notificationIndex = notifications.value.findIndex(n => n.id === notificationId);
    if (notificationIndex !== -1) {
      const notification = notifications.value[notificationIndex];
      
      // If the deleted notification was unread, decrease the unread count
      if (!notification.isRead) {
        notificationSummary.value.unreadCount = Math.max(0, notificationSummary.value.unreadCount - 1);
      }
      
      // Remove from array
      notifications.value.splice(notificationIndex, 1);
    }
    
    // Update summary counts
    await fetchNotificationSummary()
    
    showToast('Notification deleted', 'success')
  } catch (error) {
    console.error('Error deleting notification:', error)
    showToast('Error deleting notification', 'error')
  }
}

// Clear all notifications (with confirmation)
const clearAllNotifications = () => {
  if (notifications.value.length === 0) {
    showToast('No notifications to clear', 'info')
    return
  }
  showClearConfirm.value = true
}

// Confirm clear all notifications
const confirmClearAll = async () => {
  try {
    showClearConfirm.value = false
    
    // Delete all notifications one by one (you could also create a bulk delete endpoint)
    const deletePromises = notifications.value.map(notification => 
      axios.delete(`${API_URL}/notifications/${notification.id}`)
    )
    
    await Promise.all(deletePromises)
    
    // Clear local notifications
    notifications.value = []
    
    // Reset summary counts
    notificationSummary.value = {
      unreadCount: 0,
      activeCount: 0,
      criticalCount: 0
    }
    
    showToast(`All notifications cleared`, 'success')
  } catch (error) {
    console.error('Error clearing all notifications:', error)
    showToast('Error clearing notifications', 'error')
    
    // Refresh notifications to get current state
    await fetchNotifications()
    await fetchNotificationSummary()
  }
}

const unreadNotificationCount = computed(() => {
  // Primary source: notificationSummary unreadCount
  if (notificationSummary.value.unreadCount > 0) {
    return notificationSummary.value.unreadCount;
  }
  
  // Fallback: count unread notifications from the array
  return notifications.value.filter(notification => !notification.isRead).length;
});

// Clear old notifications (30+ days)
const clearOldNotifications = async () => {
  try {
    const response = await axios.delete(`${API_URL}/notifications/clear-old?days=30`)
    
    if (response.data.success) {
      const deletedCount = response.data.data.deletedCount
      
      if (deletedCount > 0) {
        showToast(`${deletedCount} old notifications cleared`, 'success')
        
        // Refresh current notifications
        await fetchNotifications()
        await fetchNotificationSummary()
      } else {
        showToast('No old notifications to clear', 'info')
      }
    }
  } catch (error) {
    console.error('Error clearing old notifications:', error)
    showToast('Error clearing old notifications', 'error')
  }
}

// Refresh notifications manually
const refreshNotifications = async () => {
  try {
    await fetchNotifications()
    await fetchNotificationSummary()
    showToast('Notifications refreshed', 'success')
  } catch (error) {
    console.error('Error refreshing notifications:', error)
    showToast('Error refreshing notifications', 'error')
  }
}

const fetchNotifications = async () => {
  try {
    const response = await axios.get(`${API_URL}/notifications?limit=10&isActive=true`)
    if (response.data.success) {
      notifications.value = response.data.data.notifications
    }
  } catch (error) {
    console.error('Error fetching notifications:', error)
  }
}

// Fetch notification summary
const fetchNotificationSummary = async () => {
  try {
    const response = await axios.get(`${API_URL}/notifications/summary`)
    if (response.data.success) {
      notificationSummary.value = response.data.data
    }
  } catch (error) {
    console.error('Error fetching notification summary:', error)
  }
}

// Mark notification as read
const markNotificationAsRead = async (notificationId) => {
  try {
    await axios.patch(`${API_URL}/notifications/${notificationId}/read`)
    
    // Update the local notification as read
    const notification = notifications.value.find(n => n.id === notificationId);
    if (notification && !notification.isRead) {
      notification.isRead = true;
      // Decrease unread count
      notificationSummary.value.unreadCount = Math.max(0, notificationSummary.value.unreadCount - 1);
    }
    
    // Refresh to ensure consistency
    await fetchNotifications()
    await fetchNotificationSummary()
  } catch (error) {
    console.error('Error marking notification as read:', error)
  }
}

// Mark all notifications as read
const markAllNotificationsAsRead = async () => {
  try {
    await axios.patch(`${API_URL}/notifications/read-all`)
    
    // Update all local notifications as read
    notifications.value.forEach(notification => {
      notification.isRead = true;
    });
    
    // Reset unread count
    notificationSummary.value.unreadCount = 0;
    
    await fetchNotifications()
    await fetchNotificationSummary()
    showToast('All notifications marked as read', 'success')
  } catch (error) {
    console.error('Error marking all notifications as read:', error)
    showToast('Error marking notifications as read', 'error')
  }
}

// WebSocket connection for real-time notifications
let socket = null
let reconnectAttempts = 0
const MAX_RECONNECT_ATTEMPTS = 10
let reconnectTimeout = null
let pingInterval = null

const connectWebSocket = () => {
  // Clear any existing reconnect timeout
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout)
    reconnectTimeout = null
  }

  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.log('Max reconnection attempts reached, will retry in 60 seconds')
    reconnectTimeout = setTimeout(() => {
      reconnectAttempts = 0
      connectWebSocket()
    }, 60000)
    return
  }

  try {
    // FIXED: Use the correct WebSocket URL with /ws path
    const wsUrl = process.env.VUE_APP_WS_URL || 'ws://192.168.1.8:5000/ws'
    console.log('Connecting to WebSocket:', wsUrl)
    
    socket = new WebSocket(wsUrl)
    
    socket.onopen = () => {
      console.log('WebSocket connected successfully')
      reconnectAttempts = 0
      
      // Start heartbeat
      startHeartbeat()
      
      // Send frontend identification
      socket.send(JSON.stringify({
        type: 'frontend_connect',
        data: { timestamp: Date.now() }
      }))
      
      if (typeof window.showToast === 'function') {
        window.showToast('Connected to server', 'success', 2000)
      }
    }
    
    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        console.log('WebSocket message received:', data.type)

        if (data.type === 'pong') {
          // Handle heartbeat response
          return
        }

        if (data.type === 'connection') {
          console.log('Connection established with ID:', data.data?.clientId)
          return
        }

        if (data.type === 'notification') {
          // Ensure rule notifications have robot icon
          if (data.notification.type && data.notification.type.startsWith('rule_')) {
            data.notification.icon = 'fas fa-robot text-info'
          }
          
          // Add new notification to the list (mark as unread by default)
          const newNotification = {
            ...data.notification,
            isRead: data.notification.isRead || false
          }
          
          notifications.value.unshift(newNotification)
          
          // Keep only latest 10 notifications
          if (notifications.value.length > 10) {
            notifications.value = notifications.value.slice(0, 10)
          }
          
          // Update summary counts - only increment if notification is unread
          if (!newNotification.isRead) {
            notificationSummary.value.unreadCount += 1
          }
          notificationSummary.value.activeCount += 1
          
          if (data.notification.severity === 'critical') {
            notificationSummary.value.criticalCount += 1
          }
          
          // Show toast notification for critical alerts
          if (data.notification.severity === 'critical') {
            showToast(data.notification.title, 'error', 5000)
          } else if (data.notification.severity === 'medium' || data.notification.severity === 'warning') {
            showToast(data.notification.title, 'warning', 3000)
          }
        }
        
        // Handle other WebSocket message types
        if (data.type === 'fertilizer_progress') {
          console.log('Fertilizer progress update received in App.vue')
        }
        
        if (data.type === 'actuator_update') {
          console.log('Actuator update received in App.vue')
        }
        
      } catch (parseError) {
        console.error('Error parsing WebSocket message:', parseError)
      }
    }
    
    socket.onclose = (event) => {
      console.log('WebSocket closed:', event.code, event.reason)
      stopHeartbeat()
      
      // Only show disconnection message if it wasn't a clean close
      if (event.code !== 1000 && typeof window.showToast === 'function') {
        window.showToast('Connection lost, attempting to reconnect...', 'warning', 3000)
      }
      
      // Attempt to reconnect
      reconnectAttempts++
      const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 10000)
      
      reconnectTimeout = setTimeout(() => {
        connectWebSocket()
      }, delay)
    }
    
    socket.onerror = (error) => {
      console.error('WebSocket error:', error)
      if (socket) {
        socket.close()
      }
    }
  } catch (error) {
    console.error('Error creating WebSocket connection:', error)
    reconnectAttempts++
    const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 10000)
    
    reconnectTimeout = setTimeout(() => {
      connectWebSocket()
    }, delay)
  }
}



const startHeartbeat = () => {
  stopHeartbeat()
  
  pingInterval = setInterval(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'ping' }))
    }
  }, 30000) // Send ping every 30 seconds
}

const stopHeartbeat = () => {
  if (pingInterval) {
    clearInterval(pingInterval)
    pingInterval = null
  }
}

const disconnectWebSocket = () => {
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout)
    reconnectTimeout = null
  }
  
  stopHeartbeat()
  
  if (socket) {
    socket.close(1000, 'App closing')
    socket = null
  }
}


onMounted(async() => {
  const trigger = floatingMenu.value.querySelector('.floating-menu-trigger')
  trigger.addEventListener('mousedown', startDrag)
  trigger.addEventListener('touchstart', startDrag)
  disconnectWebSocket()
   try {
    await new Promise(resolve => setTimeout(resolve, 100))
    updateLoadingProgress(100)
    
    // Fetch initial notifications
    await fetchNotifications()
    await fetchNotificationSummary()
    
    // Connect to WebSocket for real-time updates
    connectWebSocket()


  } catch (error) {
    console.error('Error during app initialization:', error)
    isLoading.value = false
  }
})

onUnmounted(() => {
  const trigger = floatingMenu.value?.querySelector('.floating-menu-trigger')
  trigger?.removeEventListener('mousedown', startDrag)
  trigger?.removeEventListener('touchstart', startDrag)

    if (socket) {
    socket.close()
  }
})

const notificationCount = computed(() => notificationSummary.value.unreadCount);

const router = useRouter()
const showLogoutConfirm = ref(false)

const confirmLogout = () => {
  isMenuOpen.value = false
  // Change this line to show logout confirmation instead of auth modal
  showLogoutConfirm.value = true
}

// Remove the authentication modal variables and add the missing variable
const showAuthModal = ref(false)
let pendingAction = null

const handleAuthSuccess = (authData) => {
  console.log('Authentication successful:', authData)
  showAuthModal.value = false
  
  if (pendingAction === 'logout') {
    handleLogout()
  }
  
  pendingAction = null
}

const handleAuthCancel = () => {
  showAuthModal.value = false
  pendingAction = null
}

const handleLogout = async () => {
  try {
    console.log('Logout initiated')
    
    // Clear all authentication data
    localStorage.removeItem('authToken')
    localStorage.removeItem('currentUser')
    localStorage.removeItem('isAuthenticated')
    localStorage.removeItem('authMethod')
    localStorage.removeItem('isMasterAccess')
    
    // Close any open modals/panels
    showLogoutConfirm.value = false
    showNotifications.value = false
    isMenuOpen.value = false
    
    // Disconnect WebSocket
    if (socket) {
      socket.close()
      socket = null
    }
    
    console.log('Auth data cleared, redirecting to login')
    
    // Force redirect to login page
    await router.push('/login')
    
    // Double-check the redirect worked
    setTimeout(() => {
      if (router.currentRoute.value.path !== '/login') {
        console.log('Router redirect failed, using window.location')
        window.location.href = '/login'
      }
    }, 100)
    
  } catch (error) {
    console.error('Logout error:', error)
    // Force redirect even if there's an error
    window.location.href = '/login'
  }
}

// Toast notification system
const toast = ref({
  show: false,
  message: '',
  type: 'info', // 'success', 'error', 'warning', 'info'
  timeout: null
});

// Function to show toast messages
const showToast = (message, type = 'info', duration = 3000) => {
  // Clear any existing timeout
  if (toast.value.timeout) {
    clearTimeout(toast.value.timeout);
  }
  
  // Set toast properties
  toast.value.message = message;
  toast.value.type = type;
  toast.value.show = true;
  
  // Auto-hide after duration
  toast.value.timeout = setTimeout(() => {
    toast.value.show = false;
  }, duration);
};

// Get icon for toast type
const getToastIcon = (type) => {
  switch (type) {
    case 'success': return 'fas fa-check-circle';
    case 'error': return 'fas fa-exclamation-circle';
    case 'warning': return 'fas fa-exclamation-triangle';
    default: return 'fas fa-info-circle';
  }
};

// Make showToast available globally
window.showToast = showToast;

watch(unreadNotificationCount, (newCount) => {
}, { immediate: true });

watch(notificationSummary, (newSummary) => {
}, { deep: true, immediate: true });
</script>

<style>
.app-container {
  min-height: 100vh;
  background: var(--bg-color);
  transition: background-color 0.3s ease;
}
:root {
  /* Light Mode - Forest/Mint Theme */
  --bg-color: #f4f9f4;
  --card-bg: rgba(255, 255, 255, 0.95);
  --card-header: linear-gradient(135deg, #52b788 0%, #40916c 100%);
  --text-color: #2d3047;
  --text-color-secondary: #495057;
  --accent-color: #40916c;
  --success-color: #52b788;
  --warning-color: #ffd166;
  --danger-color: #ef476f;
  --glass-effect: rgba(82, 183, 136, 0.1);
  --border-color: #e9ecef;
  --btn-control-light: linear-gradient(135deg, #52b788 0%, #40916c 100%);

  /* Keep existing dark mode specific variables */
  --card-header-dark: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --input-bg-dark: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --text-color-dark: #caf0f8;
  --text-muted-dark: #90e0ef;
}

body {
  background: var(--bg-color);
  color: var(--text-color);
  transition: all 0.3s ease;
}

.card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  transition: all 0.3s ease;
}

.dark-mode {
  --bg-color: #1a1a2e;
  --card-bg: #162447;
  --card-header: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --text-color: #e9ecef;
  --text-color-secondary: #adb5bd;
  --accent-color: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --border-color: #2a2a4a;
  --glass-effect: rgba(0, 0, 0, 0.2);
}

.dark-mode body {
  background: var(--bg-color);
  color: var(--text-color);
}

.dark-mode .card {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .card-header {
  background: var(--card-header);
  color: var(--text-color);
  border-bottom: 1px solid var(--border-color);
}

.dark-mode .card-body {
  color: var(--text-color);
}

.dark-mode h1, 
.dark-mode h2, 
.dark-mode h3, 
.dark-mode h4, 
.dark-mode h5, 
.dark-mode h6 {
  color: var(--text-color);
}

  /* Dark Mode (Sun) */
  .dark-mode #theme-icon.fa-sun {
    color: yellow;
  }
  
  .dark-mode #theme-toggle:hover {
    background: yellow;
  }
  
  .dark-mode #theme-toggle:hover #theme-icon.fa-sun {
    color: black;
  }
  
  .dark-mode .form-select, .dark-mode .form-control, .dark-mode .list-group .list-group-item {
    background-color: var(--card-header-dark) !important;
    border: 1px solid #0096c7;
    color: var(--text-color-dark) !important;
  }
  
  .dark-mode select option {
    background-color: #023e8a !important;
    color: var(--text-color-dark) !important;
  }
  
  .dark-mode .form-control:focus {
    background-color: var(--input-bg-dark);
    border-color: #90e0ef;
    box-shadow: 0 0 0 0.2rem rgba(144, 224, 239, 0.25);
  }
  
    /* Adjust the plus/minus buttons */
    .dark-mode .btn-control {
    background: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
    border: none;
    color: white;
    transition: all 0.3s ease;
  }
  
  .dark-mode .btn-control:hover {
    background: linear-gradient(135deg, #028dd8 0%, #0ab2eb 100%);
    transform: translateY(-2px);
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  }
  
  .dark-mode .text-muted {
    color: var(--text-muted-dark) !important;
  }
  
  .dark-mode .form-label, .dark-mode .form-control::placeholder {
    color: var(--text-color-dark) !important;
  }
  
  .dark-mode input[type="number"], .dark-mode input[type="time"], .dark-mode input[type="text"], .dark-mode input[type="password"], .dark-mode input[type="email"], .dark-mode input[type="url"], .dark-mode input[type="search"], .dark-mode input[type="tel"], .dark-mode input[type="date"], .dark-mode input[type="month"], .dark-mode input[type="week"], .dark-mode input[type="datetime-local"], .dark-mode select, .dark-mode textarea {
    background-color: var(--card-header-dark);
    border: 1px solid #0096c7;
    color: var(--text-color-dark);
  }
  
  .dark-mode input[type="number"]::placeholder, .dark-mode input[type="time"]::placeholder, .dark-mode input[type="text"]::placeholder, .dark-mode input[type="password"]::placeholder, .dark-mode input[type="email"]::placeholder, .dark-mode input[type="url"]::placeholder, .dark-mode input[type="search"]::placeholder, .dark-mode input[type="tel"]::placeholder, .dark-mode input[type="date"]::placeholder, .dark-mode input[type="month"]::placeholder, .dark-mode input[type="week"]::placeholder, .dark-mode input[type="datetime-local"]::placeholder, .dark-mode select::placeholder, .dark-mode textarea::placeholder {
    color: var(--text-color-dark);
  }
  
  .dark-mode input[type="number"]:focus, .dark-mode input[type="time"]:focus, .dark-mode input[type="text"]:focus, .dark-mode input[type="password"]:focus, .dark-mode input[type="email"]:focus, .dark-mode input[type="url"]:focus, .dark-mode input[type="search"]:focus, .dark-mode input[type="tel"]:focus, .dark-mode input[type="date"]:focus, .dark-mode input[type="month"]:focus, .dark-mode input[type="week"]:focus, .dark-mode input[type="datetime-local"]:focus, .dark-mode select:focus, .dark-mode textarea:focus {
    background-color: var(--input-bg-dark);
    border-color: #90e0ef;
    box-shadow: 0 0 0 0.2rem rgba(144, 224, 239, 0.25);
  }
/* Custom Switch Styles */
.switch {
  position: relative;
  display: inline-block;
  width: 46px;
  height: 24px;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--text-color-secondary);
  transition: .4s;
}

.slider:before {
  position: absolute;
  content: "";
  height: 18px;
  width: 18px;
  left: 3px;
  bottom: 3px;
  background-color: white;
  transition: .4s;
}

.switch input:checked + .slider {
  background: var(--accent-color);
}

.dark-mode .switch input:checked + .slider {
  background: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
}

.switch input:checked + .slider:before {
  transform: translateX(22px);
}

.slider.round {
  border-radius: 34px;
}

.slider.round:before {
  border-radius: 50%;
}

/* Remove the old form-check-input styles */
.form-check-input {
  display: none;
}

/* Add to existing styles */
.floating-menu {
  position: fixed;
  z-index: 1000;
  user-select: none;
  touch-action: none;
}

.floating-menu-trigger {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--accent-color);
  color: white;
  border: none;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  cursor: move;
  transition: all 0.3s ease;
  position: relative;
}

.floating-menu-items {
  position: absolute;
  bottom: 70px;
  right: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  opacity: 0;
  transform: scale(0.5);
  transform-origin: bottom right;
  transition: all 0.3s ease;
  pointer-events: none;
}

.floating-menu-items.is-open {
  opacity: 1;
  transform: scale(1);
  pointer-events: all;
}

.menu-item {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--card-bg);
  color: var(--text-color);
  border: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.2rem;
  cursor: pointer;
  position: relative;
  text-decoration: none;
  transition: all 0.3s ease;
}

.menu-item:hover {
  transform: scale(1.1);
  background: var(--card-header);
  color: white;
}

.notification-badge {
  position: absolute;
  top: -5px;
  right: -5px;
  background: var(--danger-color);
  color: white;
  border-radius: 50%;
  width: 20px;
  height: 20px;
  font-size: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);

}

/* Notifications Panel */
.notifications-panel {
  position: fixed;
  top: 0;
  right: -350px;
  width: 350px;
  height: 100vh;
  background: var(--card-bg);
  box-shadow: -2px 0 8px rgba(0, 0, 0, 0.1);
  transition: right 0.3s ease;
  z-index: 1100;
}

.notifications-panel.is-open {
  right: 0;
}

.notifications-header {
  padding: 1rem;
  border-bottom: 1px solid var(--border-color);
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--card-header);
  color: white;
}

.notifications-header h5 {
  color: white;
  margin: 0;
}

.notifications-list {
  overflow-y: auto;
  height: calc(100vh - 80px);
  padding: 0;
}

.notification-item {
  padding: 1rem;
  border-bottom: 1px solid var(--border-color);
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  transition: all 0.3s ease;
  position: relative;
}

.notification-item.unread {
  background: var(--glass-effect);
}

.notification-item:hover {
  background: var(--glass-effect);
  transform: translateX(5px);
}

.notification-item.critical {
  border-left: 4px solid var(--danger-color);
  background: rgba(239, 71, 111, 0.1);
}

.notification-item.warning {
  border-left: 4px solid var(--warning-color);
  background: rgba(255, 193, 7, 0.1);
}

.notification-item.rule-notification {
  border-left: 4px solid #0096c7;
  background: rgba(0, 150, 199, 0.1);
}

.notification-icon {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--card-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.2rem;
  flex-shrink: 0;
}

.notification-icon .fa-robot {
  color: #0096c7;
  font-size: 1.3rem;
}

.notification-icon .fa-robot.text-info {
  color: #0096c7 !important;
}

.notification-icon .fa-robot.text-secondary {
  color: #6c757d !important;
}

.notification-icon .fa-robot:hover {
  animation: robot-wiggle 0.5s ease-in-out;
}

@keyframes robot-wiggle {
  0%, 100% { transform: rotate(0deg); }
  25% { transform: rotate(-5deg); }
  75% { transform: rotate(5deg); }
}

.notification-content {
  flex: 1;
  cursor: pointer;
  min-width: 0;
}

.notification-title {
  font-weight: 600;
  margin-bottom: 0.25rem;
  color: var(--text-color);
}

.notification-message {
  font-size: 0.9rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.25rem;
  line-height: 1.4;
}

.notification-time {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}

.notification-actions {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex-shrink: 0;
}

.notification-action-btn {
  background: transparent;
  border: 1px solid var(--border-color);
  color: var(--text-color-secondary);
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.3s ease;
  font-size: 0.8rem;
}

.notification-read-btn:hover {
  background: var(--success-color);
  color: white;
  border-color: var(--success-color);
  transform: scale(1.1);
}

.notification-delete-btn:hover {
  background: var(--danger-color);
  color: white;
  border-color: var(--danger-color);
  transform: scale(1.1);
}

.notification-close-btn {
  background: transparent;
  border: none;
  color: white;
  width: 32px;
  height: 32px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.3s ease;
  font-size: 1.1rem;
}

.notification-close-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  transform: rotate(90deg);
}

.critical-badge {
  background: var(--danger-color);
  color: white;
  border-radius: 50%;
  width: 20px;
  height: 20px;
  font-size: 0.7rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 0.5rem;
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0% { box-shadow: 0 0 0 0 rgba(239, 71, 111, 0.7); }
  70% { box-shadow: 0 0 0 10px rgba(239, 71, 111, 0); }
  100% { box-shadow: 0 0 0 0 rgba(239, 71, 111, 0); }
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.header-actions .btn {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.3);
  color: white;
  font-size: 0.85rem;
  padding: 0.375rem 0.75rem;
  border-radius: 6px;
}

.header-actions .btn:hover {
  background: rgba(255, 255, 255, 0.3);
  border-color: rgba(255, 255, 255, 0.5);
  color: white;
  transform: translateY(-1px);
}

.header-actions .dropdown-toggle {
  padding: 0.375rem 0.5rem;
  min-width: auto;
}

.header-actions .dropdown-toggle::after {
  display: none;
}

/* Dropdown menu styling */
.dropdown-menu {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  padding: 0.5rem 0;
  min-width: 200px;
}

.dropdown-item {
  background: transparent;
  border: none;
  color: var(--text-color);
  padding: 0.5rem 1rem;
  width: 100%;
  text-align: left;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
}

.dropdown-item:hover:not(:disabled) {
  background: var(--glass-effect);
  color: var(--text-color);
}

.dropdown-item:disabled {
  color: var(--text-color-secondary);
  cursor: not-allowed;
  opacity: 0.6;
}

.dropdown-divider {
  border-color: var(--border-color);
  margin: 0.5rem 0;
}

/* Dark mode adjustments for notifications */
.dark-mode .notifications-panel {
  background: var(--card-bg);
  border-left: 1px solid var(--border-color);
}

.dark-mode .notifications-header {
  background: var(--card-header);
  border-bottom-color: var(--border-color);
}

.dark-mode .notification-item {
  border-bottom-color: var(--border-color);
}

.dark-mode .notification-item.critical {
  background: rgba(239, 71, 111, 0.2);
}

.dark-mode .notification-item.warning {
  background: rgba(255, 193, 7, 0.2);
}

.dark-mode .notification-item.rule-notification {
  background: rgba(0, 150, 199, 0.2);
}

.dark-mode .notification-icon {
  background: var(--card-header);
}

.dark-mode .notification-title {
  color: var(--text-color);
}

.dark-mode .notification-message,
.dark-mode .notification-time {
  color: var(--text-color-secondary);
}

.dark-mode .notification-action-btn {
  border-color: var(--border-color);
  color: var(--text-color-secondary);
}

.dark-mode .notification-read-btn:hover {
  background: var(--success-color);
  color: white;
  border-color: var(--success-color);
}

.dark-mode .notification-delete-btn:hover {
  background: var(--danger-color);
  color: white;
  border-color: var(--danger-color);
}

.dark-mode .dropdown-menu {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .dropdown-item {
  color: var(--text-color);
}

.dark-mode .dropdown-item:hover:not(:disabled) {
  background: var(--glass-effect);
  color: var(--text-color);
}

.dark-mode .dropdown-item:disabled {
  color: var(--text-color-secondary);
}

.dark-mode .dropdown-divider {
  border-color: var(--border-color);
}

/* Confirmation Dialog Styles */
.confirmation-dialog {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1200;
}

.confirmation-content {
  background: var(--card-bg);
  padding: 2rem;
  border-radius: 12px;
  text-align: center;
  max-width: 400px;
  width: 90%;
  border: 1px solid var(--border-color);
}

.confirmation-icon {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: var(--danger-color);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 1rem;
  font-size: 1.5rem;
}

.confirmation-content h3 {
  color: var(--text-color);
  margin-bottom: 1rem;
}

.confirmation-content p {
  color: var(--text-color-secondary);
  margin-bottom: 1.5rem;
  line-height: 1.5;
}

.confirmation-buttons {
  display: flex;
  gap: 1rem;
  justify-content: center;
  margin-top: 1.5rem;
}

.confirm-btn,
.cancel-btn {
  padding: 0.75rem 1.5rem;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.3s ease;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.confirm-btn {
  background: var(--danger-color);
  color: white;
}

.confirm-btn:hover {
  background: #ff5c8a;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(239, 71, 111, 0.3);
}

.cancel-btn {
  background: var(--border-color);
  color: var(--text-color);
}

.cancel-btn:hover {
  background: var(--glass-effect);
  transform: translateY(-2px);
}

.dark-mode .confirmation-content {
  background: var(--card-bg);
  color: var(--text-color);
  border-color: var(--border-color);
}

.dark-mode .confirmation-content h3 {
  color: var(--text-color);
}

.dark-mode .confirmation-content p {
  color: var(--text-color-secondary);
}

.dark-mode .cancel-btn {
  background: var(--card-header);
  color: var(--text-color);
}

.dark-mode .cancel-btn:hover {
  background: var(--glass-effect);
}

/* Global Toast notification system */
.global-toast-container {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 9999;
  max-width: 350px;
  width: 100%;
}

.global-toast-message {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  margin-bottom: 10px;
  animation: toast-slide-in 0.3s ease-out forwards;
  background: white;
  border-left: 4px solid;
}

.global-toast-message.success {
  border-left-color: var(--success-color, #52b788);
}

.global-toast-message.error {
  border-left-color: var(--danger-color, #e63946);
}

.global-toast-message.warning {
  border-left-color: var(--warning-color, #ffb703);
}

.global-toast-message.info {
  border-left-color: var(--info-color, #00b4d8);
}

.global-toast-icon {
  margin-right: 12px;
  font-size: 18px;
}

.global-toast-message.success .global-toast-icon {
  color: var(--success-color, #52b788);
}

.global-toast-message.error .global-toast-icon {
  color: var(--danger-color, #e63946);
}

.global-toast-message.warning .global-toast-icon {
  color: var(--warning-color, #ffb703);
}

.global-toast-message.info .global-toast-icon {
  color: var(--info-color, #00b4d8);
}

.global-toast-content {
  flex: 1;
  font-size: 14px;
}

.global-toast-close {
  background: transparent;
  border: none;
  font-size: 18px;
  cursor: pointer;
  margin-left: 8px;
  color: #666;
}

@keyframes toast-slide-in {
  from {
    transform: translateX(100%);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

.dark-mode .global-toast-message {
  background-color: #333;
  color: #eee;
}

.dark-mode .global-toast-close {
  color: #bbb;
}

.notification-icon .fa-robot {
  color: #0096c7;
  font-size: 1.3rem;
}

.notification-icon .fa-robot.text-info {
  color: #0096c7 !important;
}

.notification-icon .fa-robot.text-secondary {
  color: #6c757d !important;
}

.notification-icon .fa-robot:hover {
  animation: robot-wiggle 0.5s ease-in-out;
}

/* Dark mode robot icon adjustments */
.dark-mode .notification-icon .fa-robot {
  color: white !important;
  font-size: 1.3rem;
}

.dark-mode .notification-icon .fa-robot.text-info {
  color: white !important;
}

.dark-mode .notification-icon .fa-robot.text-secondary {
  color: rgba(255, 255, 255, 0.7) !important;
}

.dark-mode .notification-icon .fa-robot:hover {
  color: #caf0f8 !important;
  animation: robot-wiggle 0.5s ease-in-out;
}


/* Dark mode notification badge */
.dark-mode .notification-badge {
  background: var(--danger-color);
  color: white;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.4);
}

/* Ensure the badge is properly visible on the bell icon */
.menu-item {
  position: relative; /* Ensure this is set for proper badge positioning */
}
.floating-menu-trigger {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--accent-color);
  color: white;
  border: none;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  cursor: move;
  transition: all 0.3s ease;
  position: relative;
}



.trigger-notification-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 12px;
  height: 12px;
  background: var(--danger-color);
  border-radius: 50%;
  border: 2px solid white;

}



.dark-mode .trigger-notification-dot {
  border-color: var(--card-bg);
}

/* Admin tool styling */
.menu-item.admin-tool {
  background: var(--warning-color, #ffc107);
  color: var(--text-color);
  border-color: var(--warning-color, #ffc107);
}

.menu-item.admin-tool:hover {
  background: #e0a800;
  color: white;
  transform: scale(1.1);
}

.dark-mode .menu-item.admin-tool {
  background: #ffc107;
  color: #212529;
}

.dark-mode .menu-item.admin-tool:hover {
  background: #e0a800;
  color: white;
}
</style>