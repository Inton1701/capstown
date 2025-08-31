<template>
  <div class="login-container" :class="{ 'dark-mode': theme.isDark }">
    <!-- Username Input Stage -->
    <div v-if="!showAuthModal" class="username-stage">
      <div class="login-card">
        <div class="login-header">
          <img src="@/assets/ecoponicslogo.png" alt="Ecoponics Logo" class="login-logo">
          <h2 class="login-title">ECOPONICS</h2>
          <p class="login-subtitle">Solar-Powered IoT-Based Hydroponics System</p>
        </div>
        
        <div class="login-form">
          <h4 class="form-title">Welcome Back</h4>
          <p class="form-subtitle">Enter your username to continue</p>
          
          <div class="username-input-section">
            <div class="input-group">
              <span class="input-group-text">
                <i class="fas fa-user"></i>
              </span>
              <input 
                type="text" 
                v-model="username" 
                class="form-control"
                placeholder="Enter username"
                @keypress.enter="handleUsernameSubmit"
                :disabled="isLoadingUser"
                autofocus
              >
            </div>
            
            <button 
              class="btn btn-primary w-100 mt-3"
              @click="handleUsernameSubmit"
              :disabled="!username.trim() || isLoadingUser"
            >
              <span v-if="isLoadingUser" class="spinner-border spinner-border-sm me-2" role="status"></span>
              <i v-else class="fas fa-arrow-right me-2"></i>
              {{ isLoadingUser ? 'Loading...' : 'Continue' }}
            </button>
          </div>
          
          <!-- Quick Access Options -->
          <div class="quick-access mt-4">
            <p class="text-muted small text-center mb-3">Quick Access</p>
            <div class="row g-2">
              <div class="col-6">
                <button 
                  class="btn btn-outline-secondary w-100 btn-sm"
                  @click="handleQuickAccess('admin')"
                  :disabled="isLoadingUser"
                >
                  <i class="fas fa-crown me-1"></i>
                  Admin
                </button>
              </div>
              <div class="col-6">
                <button 
                  class="btn btn-outline-info w-100 btn-sm"
                  @click="handleQuickAccess('master')"
                  :disabled="isLoadingUser"
                >
                  <i class="fas fa-key me-1"></i>
                  Master
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Authentication Modal Stage -->
    <AuthenticationModal
      :show="showAuthModal"
      mode="verify"
      :title="authModalTitle"
      :subtitle="authModalSubtitle"
      :show-logo="false"
      :is-dark-mode="theme.isDark"
      :correct-pattern="[]"
      :correct-pin="''"
      :skip-local-validation="true"
      :show-actions="true"
      @success="handleAuthSuccess"
      @cancel="handleAuthCancel"
    />
    
    <!-- User Info Display -->
    <div v-if="showAuthModal && currentUserInfo" class="user-info-overlay">
      <div class="user-info-card">
        <div class="user-avatar">
          <i class="fas fa-user"></i>
        </div>
        <div class="user-details">
          <h6 class="user-name">{{ currentUserInfo.displayName }}</h6>
          <p class="user-role">
            <span class="badge" :class="getRoleBadgeClass(currentUserInfo.role)">
              <i :class="getRoleIcon(currentUserInfo.role)" class="me-1"></i>
              {{ currentUserInfo.role.toUpperCase() }}
            </span>
          </p>
          <button class="btn btn-sm btn-outline-secondary" @click="changeUser">
            <i class="fas fa-user-switch me-1"></i>
            Switch User
          </button>
        </div>
      </div>
    </div>

    <!-- Master Credentials Info (Development Only) -->
    <div v-if="showMasterInfo" class="master-info">
      <div class="master-hint">
        <h6><i class="fas fa-key me-2"></i>Master Credentials</h6>
        <p><strong>PIN:</strong> 0000</p>
        <p><strong>Pattern:</strong> [1,2,3,6,9]</p>
        <p><em>(Top-Left → Top-Center → Top-Right → Center-Right → Bottom-Right)</em></p>
        <small class="text-muted">Use these if you forget your regular credentials</small>
      </div>
      <button @click="showMasterInfo = false" class="btn btn-sm btn-secondary">
        <i class="fas fa-times me-1"></i>Hide
      </button>
    </div>
    
    <button 
      v-if="!showMasterInfo && showAuthModal" 
      @click="showMasterInfo = true" 
      class="master-hint-toggle btn btn-sm btn-outline-info"
    >
      <i class="fas fa-question-circle me-1"></i>Need Help?
    </button>

    <!-- Login Error Message -->
    <div v-if="loginError" class="login-error alert alert-danger">
      <i class="fas fa-exclamation-triangle me-2"></i>
      {{ loginError }}
      <button type="button" class="btn-close" @click="loginError = ''"></button>
    </div>

    <!-- Loading Overlay -->
    <div v-if="isLoadingUser" class="loading-overlay">
      <div class="loading-content">
        <div class="spinner-border text-primary" role="status">
          <span class="visually-hidden">Loading...</span>
        </div>
        <p class="mt-3">Loading user information...</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useThemeStore } from '@/store/theme'
import AuthenticationModal from '@/components/modals/AuthenticationModal.vue'
import axios from 'axios'

const router = useRouter()
const theme = useThemeStore()

// State
const username = ref('')
const showAuthModal = ref(false)
const showMasterInfo = ref(false)
const loginError = ref('')
const isLoadingUser = ref(false)
const currentUserInfo = ref(null)

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000/api'

// Computed properties
const authModalTitle = computed(() => {
  if (currentUserInfo.value) {
    return `Welcome, ${currentUserInfo.value.displayName}`
  }
  return 'Authentication Required'
})

const authModalSubtitle = computed(() => {
  if (currentUserInfo.value) {
    return 'Please authenticate to continue'
  }
  return 'Please verify your identity'
})

// Methods
const handleUsernameSubmit = async () => {
  if (!username.value.trim()) return
  
  try {
    isLoadingUser.value = true
    loginError.value = ''
    
    // Check if user exists and get user info
    const response = await axios.post(`${API_URL}/auth/user-info`, {
      username: username.value.trim()
    })
    
    if (response.data.success) {
      currentUserInfo.value = response.data.user
      showAuthModal.value = true
    } else {
      loginError.value = response.data.message || 'User not found'
    }
  } catch (error) {
    console.error('Error checking user:', error)
    if (error.response?.status === 404) {
      loginError.value = 'User not found. Please check your username.'
    } else if (error.response?.status === 403) {
      loginError.value = 'User account is disabled. Please contact administrator.'
    } else {
      loginError.value = error.response?.data?.message || 'Error checking user information'
    }
  } finally {
    isLoadingUser.value = false
  }
}

const handleQuickAccess = async (type) => {
  if (type === 'admin') {
    username.value = 'admin'
    await handleUsernameSubmit()
  } else if (type === 'master') {
    // For master access, we can use any username since master credentials override
    username.value = 'admin'
    currentUserInfo.value = {
      displayName: 'Master Access',
      role: 'master',
      username: 'master'
    }
    showAuthModal.value = true
  }
}

const handleAuthSuccess = async (authData) => {
  try {
    console.log('Login attempt with:', authData)
    loginError.value = ''

    // Prepare authentication payload
    const payload = {
      username: username.value.trim()
    }
    
    if (authData.type === 'pattern') {
      payload.pattern = authData.value
    } else if (authData.type === 'pin') {
      payload.pin = authData.value
    } else if (authData.type === 'password') {
      payload.password = authData.value
    }

    console.log('Making request to:', `${API_URL}/auth/login`)

    const response = await axios.post(`${API_URL}/auth/login`, payload)
    
    console.log('Response:', response.data)

    if (response.data.success) {
      console.log('Authentication successful')
      
      // Store authentication data
      localStorage.setItem('authToken', response.data.token)
      localStorage.setItem('currentUser', JSON.stringify(response.data.user))
      localStorage.setItem('authMethod', response.data.authMethod)
      localStorage.setItem('isMasterAccess', response.data.isMasterAccess || 'false')
      localStorage.setItem('isAuthenticated', 'true')
      
      // Show different message for master access
      if (response.data.isMasterAccess) {
        console.log('🔓 Master access granted - Emergency login successful')
      }
      
      // Redirect to home
      await router.push('/home')
    } else {
      console.error('Authentication failed:', response.data.message)
      loginError.value = response.data.message
    }
  } catch (error) {
    console.error('Authentication error:', error)
    
    if (error.response?.status === 401) {
      loginError.value = 'Invalid credentials. Please try again.'
    } else if (error.response?.status === 423) {
      loginError.value = 'Account is temporarily locked due to too many failed attempts.'
    } else {
      loginError.value = error.response?.data?.message || 'Authentication failed. Please try again.'
    }
  }
}

const handleAuthCancel = () => {
  showAuthModal.value = false
  currentUserInfo.value = null
  username.value = ''
}

const changeUser = () => {
  showAuthModal.value = false
  currentUserInfo.value = null
  username.value = ''
  loginError.value = ''
}

// Utility functions
const getRoleBadgeClass = (role) => {
  switch (role) {
    case 'admin': return 'bg-danger'
    case 'co-admin': return 'bg-warning'
    case 'user': return 'bg-primary'
    case 'viewer': return 'bg-secondary'
    case 'master': return 'bg-success'
    default: return 'bg-secondary'
  }
}

const getRoleIcon = (role) => {
  switch (role) {
    case 'admin': return 'fas fa-crown'
    case 'co-admin': return 'fas fa-user-shield'
    case 'user': return 'fas fa-user'
    case 'viewer': return 'fas fa-eye'
    case 'master': return 'fas fa-key'
    default: return 'fas fa-user'
  }
}

onMounted(async () => {
  try {
    // Check if new auth system is available
    const response = await axios.get(`${API_URL}/settings/login-credentials`)
    console.log('Available auth methods:', response.data)
  } catch (error) {
    console.error('Error loading auth methods:', error)
  }
})
</script>

<style scoped>
.login-container {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--bg-color);
  padding: 1rem;
  position: relative;
}

.username-stage {
  width: 100%;
  max-width: 400px;
  z-index: 1;
}

.login-card {
  background: var(--card-bg);
  border-radius: 20px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
  overflow: hidden;
  border: 1px solid var(--border-color);
}

.login-header {
  background: var(--card-header);
  color: white;
  text-align: center;
  padding: 2rem 1.5rem 1.5rem;
}

.login-logo {
  width: 80px;
  height: 80px;
  margin-bottom: 1rem;
  animation: float 3s ease-in-out infinite;
}

.login-title {
  font-size: 1.8rem;
  font-weight: 700;
  margin-bottom: 0.5rem;
}

.login-subtitle {
  font-size: 0.9rem;
  opacity: 0.9;
  margin-bottom: 0;
}

.login-form {
  padding: 2rem 1.5rem;
}

.form-title {
  color: var(--text-color);
  font-size: 1.4rem;
  font-weight: 600;
  margin-bottom: 0.5rem;
}

.form-subtitle {
  color: var(--text-color-secondary);
  font-size: 0.95rem;
  margin-bottom: 1.5rem;
}

.username-input-section {
  margin-bottom: 1.5rem;
}

.input-group-text {
  background: var(--glass-effect);
  border-color: var(--border-color);
  color: var(--accent-color);
}

.form-control {
  background: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
  padding: 0.75rem 1rem;
  font-size: 1rem;
}

.form-control:focus {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 0.2rem rgba(64, 145, 108, 0.25);
  background: var(--card-bg);
  color: var(--text-color);
}

.btn-primary {
  background: var(--card-header);
  border-color: transparent;
  padding: 0.75rem 1.5rem;
  font-weight: 600;
  font-size: 1rem;
}

.btn-primary:hover:not(:disabled) {
  background: var(--accent-color);
  transform: translateY(-1px);
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.quick-access {
  border-top: 1px solid var(--border-color);
  padding-top: 1rem;
}

.btn-outline-secondary,
.btn-outline-info {
  border-width: 1px;
  font-size: 0.875rem;
  padding: 0.5rem 0.75rem;
}

.user-info-overlay {
  position: fixed;
  top: 20px;
  left: 20px;
  z-index: 1200;
}

.user-info-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  padding: 1rem;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  display: flex;
  align-items: center;
  gap: 1rem;
  min-width: 250px;
}

.user-avatar {
  width: 50px;
  height: 50px;
  background: var(--accent-color);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 1.2rem;
  flex-shrink: 0;
}

.user-details {
  flex: 1;
}

.user-name {
  color: var(--text-color);
  margin-bottom: 0.25rem;
  font-weight: 600;
}

.user-role {
  margin-bottom: 0.5rem;
}

.master-info {
  position: fixed;
  top: 20px;
  right: 20px;
  background: var(--card-bg);
  border: 2px solid var(--accent-color);
  border-radius: 12px;
  padding: 1rem;
  max-width: 300px;
  z-index: 1000;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}

.master-hint h6 {
  color: var(--text-color);
  margin-bottom: 0.75rem;
}

.master-hint p {
  margin: 0.25rem 0;
  font-size: 0.9rem;
  color: var(--text-color);
}

.master-hint em {
  color: var(--text-color-secondary);
  font-size: 0.8rem;
}

.master-hint-toggle {
  position: fixed;
  bottom: 20px;
  right: 20px;
  z-index: 1000;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
}

.login-error {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1000;
  max-width: 400px;
  border-radius: 8px;
  border: none;
  box-shadow: 0 4px 12px rgba(220, 53, 69, 0.3);
}

.loading-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
}

.loading-content {
  background: var(--card-bg);
  padding: 2rem;
  border-radius: 12px;
  text-align: center;
  border: 1px solid var(--border-color);
}

.loading-content p {
  color: var(--text-color);
  margin: 0;
}

@keyframes float {
  0%, 100% { transform: translateY(0px); }
  50% { transform: translateY(-5px); }
}

/* Dark mode adjustments */
.dark-mode .login-card {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .input-group-text {
  background: var(--glass-effect);
  border-color: var(--border-color);
  color: var(--accent-color);
}

.dark-mode .form-control {
  background: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
}

.dark-mode .form-control:focus {
  background: var(--card-bg);
  color: var(--text-color);
}

.dark-mode .quick-access {
  border-color: var(--border-color);
}

.dark-mode .user-info-card {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .master-info {
  background: var(--card-bg);
  border-color: var(--accent-color);
}

.dark-mode .loading-content {
  background: var(--card-bg);
  border-color: var(--border-color);
}

/* Responsive adjustments */
@media (max-width: 480px) {
  .login-container {
    padding: 0.5rem;
  }
  
  .username-stage {
    max-width: 100%;
  }
  
  .login-form {
    padding: 1.5rem 1rem;
  }
  
  .user-info-overlay {
    position: fixed;
    top: 10px;
    left: 10px;
    right: 10px;
  }
  
  .user-info-card {
    min-width: auto;
    width: 100%;
  }
  
  .master-info {
    top: 10px;
    right: 10px;
    left: 10px;
    max-width: none;
  }
}
</style>