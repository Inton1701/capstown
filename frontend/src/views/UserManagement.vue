<template>
 <div class="user-management-container">
    <div class="container py-4">
      <!-- Header with role-based actions -->
      <div class="page-header mb-4">
        <div class="d-flex align-items-center justify-content-between">
          <div>
            <h2 class="mb-1">
              <i class="fas fa-users me-2"></i>
              User Management
            </h2>
            <p class="text-muted mb-0">
              Manage user accounts, permissions, and communication preferences
            </p>
          </div>
          <div class="header-actions">
            <button class="btn bg-success me-2" @click="refreshUsers">
              <i class="fas fa-sync-alt me-2"></i>
              Refresh
            </button>
            <button 
              v-if="canCreateUsers"
              class="btn  bg-success"
              @click="showAddUserModal = true"
            >
              <i class="fas fa-plus me-2"></i>
              Add User
            </button>
          </div>
        </div>
      </div>

      <!-- Statistics Cards -->
      <div class="row g-3 mb-4">
        <div class="col-md-3">
          <div class="stat-card">
            <div class="stat-icon bg-primary">
              <i class="fas fa-users"></i>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ users.length }}</div>
              <div class="stat-label">Total Users</div>
            </div>
          </div>
        </div>
        <div class="col-md-3">
          <div class="stat-card">
            <div class="stat-icon bg-success">
              <i class="fas fa-user-check"></i>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ activeUsersCount }}</div>
              <div class="stat-label">Active Users</div>
            </div>
          </div>
        </div>
        <div class="col-md-3">
          <div class="stat-card">
            <div class="stat-icon bg-warning">
              <i class="fas fa-crown"></i>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ adminUsersCount }}</div>
              <div class="stat-label">Administrators</div>
            </div>
          </div>
        </div>
        <div class="col-md-3">
          <div class="stat-card">
            <div class="stat-icon bg-info">
              <i class="fas fa-comment-sms"></i>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ smsEnabledCount }}</div>
              <div class="stat-label">SMS Enabled</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Users Table -->
      <div class="users-table-container">
        <div class="table-header">
          <div class="d-flex justify-content-between align-items-center">
            <h5 class="mb-0">Users List</h5>
            <div class="search-box">
              <input 
                type="text" 
                v-model="searchQuery" 
                class="form-control" 
                placeholder="Search users..."
              >
            </div>
          </div>
        </div>

        <div class="table-responsive">
          <table class="table table-hover">
            <thead>
              <tr>
                <th>User</th>
                <th>Contact</th>
                <th>Role</th>
                <th>SMS Status</th>
                <th>Status</th>
                <th>Last Login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="isLoading">
                <td colspan="7" class="text-center py-4">
                  <div class="spinner-border text-primary" role="status">
                    <span class="visually-hidden">Loading...</span>
                  </div>
                </td>
              </tr>
              <tr v-else-if="filteredUsers.length === 0">
                <td colspan="7" class="text-center py-4">
                  <i class="fas fa-users me-2"></i>No users found
                </td>
              </tr>
              <tr v-else v-for="user in filteredUsers" :key="user._id">
                <td>
                  <div class="d-flex align-items-center">
                    <div class="user-avatar me-3">
                      <i class="fas fa-user"></i>
                    </div>
                    <div>
                      <div class="fw-semibold">{{ user.displayName }}</div>
                      <small class="text-muted">{{ user.username }}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="contact-info">
                    <div class="mb-1">
                      <i class="fas fa-envelope text-muted me-1"></i>
                      <small>{{ user.email }}</small>
                    </div>
                    <div v-if="user.phoneNumber">
                      <i class="fas fa-phone text-success me-1"></i>
                      <small class="text-success">{{ formatPhoneNumber(user.phoneNumber) }}</small>
                    </div>
                    <div v-else>
                      <i class="fas fa-phone-slash text-muted me-1"></i>
                      <small class="text-muted">No phone</small>
                    </div>
                  </div>
                </td>
                <td>
                  <span class="badge" :class="getRoleBadgeClass(user.role)">
                    <i :class="getRoleIcon(user.role)" class="me-1"></i>
                    {{ user.role?.toUpperCase() }}
                  </span>
                </td>
                <td>
                  <div class="sms-capabilities">
                    <div v-if="user.phoneNumber">
                      <div class="d-flex flex-wrap gap-1 mb-1">
                        <span v-if="user.permissions?.canReceiveAlerts" 
                              class="badge bg-success" 
                              title="Can receive sensor alerts">
                          <i class="fas fa-exclamation-triangle me-1"></i>Alert
                        </span>
                        <span v-if="user.permissions?.canReceiveRuleNotifications" 
                              class="badge bg-info" 
                              title="Can receive rule notifications">
                          <i class="fas fa-cogs me-1"></i>Rule
                        </span>
                        <span v-if="user.permissions?.canReplyToSMS" 
                              class="badge bg-primary" 
                              title="Can send SMS commands">
                          <i class="fas fa-reply me-1"></i>Reply
                        </span>
                      </div>
                      <div v-if="hasAnySMSPermission(user)" class="sms-status">
                        <small class="text-success">
                          <i class="fas fa-check-circle me-1"></i>Ready
                        </small>
                      </div>
                      <div v-else class="sms-status">
                        <small class="text-warning">
                          <i class="fas fa-exclamation-circle me-1"></i>Disabled
                        </small>
                      </div>
                    </div>
                    <div v-else class="text-muted">
                      <small>
                        <i class="fas fa-mobile-alt me-1"></i>Phone required
                      </small>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="status-toggle">
                    <span class="status-label me-2">{{ user.isActive ? 'Active' : 'Inactive' }}</span>
                    <label class="switch">
                      <input 
                        type="checkbox" 
                        :checked="user.isActive"
                        @change="toggleUserStatus(user)"
                        :disabled="!canEditUser(user) || user.role === 'admin'"
                      >
                      <span class="slider round"></span>
                    </label>
                  </div>
                </td>
                <td>{{ formatDate(user.lastLogin) }}</td>
                <td>
                  <div class="action-buttons">
                    <button 
                      v-if="canEditUser(user)"
                      class="btn btn-sm btn-outline-primary me-1"
                      @click="editUser(user)"
                      title="Edit user"
                    >
                      <i class="fas fa-edit"></i>
                    </button>
                    <button 
                      v-if="canViewUserActivity(user)"
                      class="btn btn-sm btn-outline-info me-1"
                      @click="viewUserActivity(user)"
                      title="View activity"
                    >
                      <i class="fas fa-history"></i>
                    </button>
                    <button 
                      v-if="canChangeUserCredentials(user)"
                      class="btn btn-sm btn-outline-warning me-1"
                      @click="initiateCredentialChange(user)"
                      title="Change credentials"
                    >
                      <i class="fas fa-key"></i>
                    </button>
                    <button 
                      v-if="canDeleteUser(user)"
                      class="btn btn-sm btn-outline-danger"
                      @click="deleteUser(user)"
                      title="Delete user"
                    >
                      <i class="fas fa-trash"></i>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

<!-- Add/Edit User Modal -->
<div v-if="showAddUserModal || showEditUserModal" class="modal fade show d-block" tabindex="-1">
  <div class="modal-dialog modal-lg">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title">
          <i :class="showEditUserModal ? 'fas fa-edit' : 'fas fa-plus'" class="me-2"></i>
          {{ showEditUserModal ? 'Edit User' : 'Add New User' }}
        </h5>
        <button type="button" class="btn-close" @click="closeUserModal"></button>
      </div>
      <div class="modal-body">
        
        <!-- Basic Information Section -->
        <div class="form-section-divider">
          <h6 class="section-title">Basic Information</h6>
        </div>
        
        <div class="form-section-content">
          <div class="row g-3">
            <div class="col-md-6">
              <label class="form-label">Username</label>
              <input 
                type="text" 
                v-model="userForm.username" 
                class="form-control"
                :readonly="showEditUserModal"
                placeholder="Enter username"
              >
            </div>
            
            <div class="col-md-6">
              <label class="form-label">Display Name</label>
              <input 
                type="text" 
                v-model="userForm.displayName" 
                class="form-control"
                placeholder="Enter display name"
              >
            </div>
            
            <div class="col-md-8">
              <label class="form-label">Email Address</label>
              <input 
                type="email" 
                v-model="userForm.email" 
                class="form-control"
                placeholder="Enter email address"
              >
            </div>

            <div class="col-md-4">
              <label class="form-label">Role</label>
              <select 
                v-model="userForm.role" 
                @change="updatePermissions"
                class="form-select"
                :disabled="!availableRoles.length"
              >
                <option v-for="role in availableRoles" :key="role.value" :value="role.value">
                  {{ role.label }}
                </option>
              </select>
            </div>

            <div class="col-12">
              <label class="form-label">Phone Number</label>
              <input 
                type="tel" 
                v-model="userForm.phoneNumber" 
                class="form-control"
                placeholder="+1234567890"
                @input="validatePhoneNumber"
              >
              <div class="form-text">Include country code for SMS notifications</div>
              <div v-if="phoneValidation.message" 
                   :class="['validation-text', phoneValidation.isValid ? 'text-success' : 'text-danger']">
                <i :class="phoneValidation.isValid ? 'fas fa-check' : 'fas fa-times'" class="me-1"></i>
                {{ phoneValidation.message }}
              </div>
            </div>
          </div>
        </div>

  <!-- System Permissions Section -->
        <div class="form-section-divider">
          <h6 class="section-title">System Permissions</h6>
        </div>
        
        <div class="form-section-content">
          <div class="row g-3">
            <div 
              v-for="(permission, index) in navigationPermissions" 
              :key="permission.permission"
              class="col-md-6"
            >
              <div class="permission-card-responsive">
                <div class="d-flex justify-content-between align-items-start">
                  <div class="permission-info">
                    <div class="permission-name">
                      <i :class="permission.icon + ' me-2'"></i>
                      {{ permission.name }}
                    </div>
                    <small class="text-muted">{{ permission.description }}</small>
                  </div>
                  <div>
                    <label class="switch-small">
                      <input 
                        type="checkbox" 
                        v-model="userForm.permissions[permission.permission]"
                        :disabled="permission.disabled"
                      >
                      <span class="slider-small round"></span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- SMS Communication Section -->
        <div class="form-section-divider">
          <h6 class="section-title">SMS Communication</h6>
        </div>
        
        <div class="form-section-content">
          <div v-if="!userForm.phoneNumber" class="alert alert-warning mb-3">
            <i class="fas fa-exclamation-triangle me-2"></i>
            <strong>Phone Required:</strong> Add phone number in Basic Information to enable SMS features.
          </div>
          
          <div class="row g-3">
            <div class="col-md-4">
              <div class="sms-permission-card">
                <div class="sms-permission-header">
                  <i class="fas fa-exclamation-triangle text-warning me-2"></i>
                  <span class="sms-permission-title">Alert Notifications</span>
                </div>
                <p class="sms-permission-description">Receive SMS alerts for critical sensor readings and system warnings</p>
                <div class="sms-permission-toggle">
                  <div class="d-flex justify-content-between align-items-center">
                    <label for="smsAlerts" class="form-label mb-0">Enable Alerts</label>
                    <label class="switch-small">
                      <input 
                        type="checkbox" 
                        v-model="userForm.permissions.canReceiveAlerts"
                        :disabled="!userForm.phoneNumber"
                        id="smsAlerts"
                      >
                      <span class="slider-small round"></span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
            
            <div class="col-md-4">
              <div class="sms-permission-card">
                <div class="sms-permission-header">
                  <i class="fas fa-cogs text-info me-2"></i>
                  <span class="sms-permission-title">Rule Notifications</span>
                </div>
                <p class="sms-permission-description">Get notified when automation rules are triggered or executed</p>
                <div class="sms-permission-toggle">
                  <div class="d-flex justify-content-between align-items-center">
                    <label for="smsRules" class="form-label mb-0">Enable Rules</label>
                    <label class="switch-small">
                      <input 
                        type="checkbox" 
                        v-model="userForm.permissions.canReceiveRuleNotifications"
                        :disabled="!userForm.phoneNumber"
                        id="smsRules"
                      >
                      <span class="slider-small round"></span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
            
            <div class="col-md-4">
              <div class="sms-permission-card">
                <div class="sms-permission-header">
                  <i class="fas fa-reply text-primary me-2"></i>
                  <span class="sms-permission-title">SMS Commands</span>
                </div>
                <p class="sms-permission-description">Send system queries and commands via SMS messages. User can text the system and receive responses with current status information.</p>
                <div class="sms-permission-toggle">
                  <div class="d-flex justify-content-between align-items-center">
                    <label for="smsCommands" class="form-label mb-0">Enable Commands</label>
                    <label class="switch-small">
                      <input 
                        type="checkbox" 
                        v-model="userForm.permissions.canReplyToSMS"
                        :disabled="!userForm.phoneNumber"
                        id="smsCommands"
                      >
                      <span class="slider-small round"></span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>
          
          <div v-if="userForm.phoneNumber && getSMSFeatureCount() > 0" class="sms-summary-card">
            <div class="sms-summary-header">
              <i class="fas fa-check-circle text-success me-2"></i>
              <strong>SMS Configuration Summary</strong>
            </div>
            <div class="sms-summary-content">
              <div class="sms-summary-phone">
                <strong>Phone:</strong> {{ formatPhoneNumber(userForm.phoneNumber) }}
              </div>
              <div class="sms-summary-features">
                <strong>Enabled Features:</strong> {{ getSMSFeaturesList() }}
              </div>
            </div>
          </div>
        </div>

        <!-- Authentication Setup Section (for new users only) -->
        <div v-if="!showEditUserModal" class="form-section-divider">
          <h6 class="section-title">Authentication Setup</h6>
        </div>
        
        <div v-if="!showEditUserModal" class="form-section-content">
          <p class="text-muted mb-3">Configure user authentication methods (at least one required):</p>
          
          <div class="row g-3">
            <div class="col-md-6">
              <div class="credential-setup-card">
                <div class="credential-header">
                  <i class="fas fa-key me-2"></i>
                  <span class="credential-title">PIN Code</span>
                </div>
                <p class="credential-description">4-digit numerical PIN for quick access</p>
                <button 
                  type="button" 
                  class="btn btn-outline-primary btn-sm w-100"
                  @click="setupCredential('pin')"
                >
                  {{ userForm.credentials.pin ? 'Change PIN' : 'Setup PIN' }}
                </button>
                <div v-if="userForm.credentials.pin" class="credential-status">
                  <i class="fas fa-check-circle text-success me-1"></i>
                  <small class="text-success">PIN configured</small>
                </div>
              </div>
            </div>
            
            <div class="col-md-6">
              <div class="credential-setup-card">
                <div class="credential-header">
                  <i class="fas fa-draw-polygon me-2"></i>
                  <span class="credential-title">Pattern Lock</span>
                </div>
                <p class="credential-description">Draw a pattern for secure authentication</p>
                <button 
                  type="button" 
                  class="btn btn-outline-secondary btn-sm w-100"
                  @click="setupCredential('pattern')"
                >
                  {{ userForm.credentials.pattern.length ? 'Change Pattern' : 'Setup Pattern' }}
                </button>
                <div v-if="userForm.credentials.pattern.length" class="credential-status">
                  <i class="fas fa-check-circle text-success me-1"></i>
                  <small class="text-success">Pattern configured</small>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Account Status Section -->
        <div class="form-section-divider">
          <h6 class="section-title">Account Status</h6>
        </div>
        
        <div class="form-section-content">
          <div class="account-status-card">
            <div class="d-flex justify-content-between align-items-center">
              <div class="status-info">
                <div class="status-current">
                  Current Status: 
                  <span :class="userForm.isActive ? 'text-success' : 'text-danger'">
                    {{ userForm.isActive ? 'Active' : 'Inactive' }}
                  </span>
                </div>
                <small class="text-muted">
                  {{ userForm.isActive ? 'User can log in and access the system' : 'User cannot log in or access the system' }}
                </small>
              </div>
              <div class="status-toggle-section">
                <label class="switch">
                  <input 
                    type="checkbox" 
                    v-model="userForm.isActive"
                    :disabled="userForm.role === 'admin'"
                  >
                  <span class="slider round"></span>
                </label>
              </div>
            </div>
            
            <div v-if="userForm.role === 'admin'" class="admin-status-notice">
              <i class="fas fa-info-circle me-2"></i>
              Administrator accounts must always remain active for system security.
            </div>
          </div>
        </div>

      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" @click="closeUserModal">
          Cancel
        </button>
        <button 
          type="button" 
          class="btn btn-accent"
          @click="handleUserSave"
          :disabled="!canSaveUser"
        >
          <i class="fas fa-save me-2"></i>
          {{ showEditUserModal ? 'Update User' : 'Create User' }}
        </button>
      </div>
    </div>
  </div>
</div>

    <!-- Authentication Modal for Credential Changes -->
    <AuthenticationModal
      :show="showAuthModal"
      mode="verify"
      title="Verify Your Identity"
      subtitle="Please authenticate to change user credentials"
      :is-dark-mode="theme.isDark"
      :skip-local-validation="true"
      :show-actions="true"
      @success="handleAuthSuccess"
      @cancel="handleAuthCancel"
    />

    <!-- PIN Change Modal -->
    <AuthenticationModal
      :show="showPinChangeModal"
      mode="setup"
      auth-type="pin"
      title="Set New PIN"
      :subtitle="`Set new PIN for ${selectedUser?.displayName}`"
      :is-dark-mode="theme.isDark"
      :show-actions="true"
      @success="handlePinChange"
      @cancel="handleCredentialChangeCancel"
    />

    <!-- Pattern Change Modal -->
    <AuthenticationModal
      :show="showPatternChangeModal"
      mode="setup"
      auth-type="pattern"
      title="Set New Pattern"
      :subtitle="`Set new pattern for ${selectedUser?.displayName}`"
      :is-dark-mode="theme.isDark"
      :show-actions="true"
      @success="handlePatternChange"
      @cancel="handleCredentialChangeCancel"
    />

    <!-- Credential Setup Modal -->
    <AuthenticationModal
      :show="showCredentialModal"
      mode="setup"
      :auth-type="credentialType"
      :title="credentialModalTitle"
      :subtitle="credentialModalSubtitle"
      :show-actions="true"
      :is-dark-mode="theme.isDark"
      @success="handleCredentialSetup"
      @cancel="handleCredentialCancel"
    />

    <!-- Credential Selection Modal -->
    <div v-if="showCredentialSelectionModal" class="modal fade show d-block" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">
              <i class="fas fa-key me-2"></i>
              Change Credentials - {{ selectedUser?.displayName }}
            </h5>
            <button type="button" class="btn-close" @click="showCredentialSelectionModal = false"></button>
          </div>
          <div class="modal-body">
            <div v-if="isAdmin || isCoAdmin" class="alert alert-info mb-3">
              <i class="fas fa-info-circle me-2"></i>
              As an administrator, you can change any of this user's credentials without verification.
            </div>
            
            <p class="text-muted mb-4">Select which credential you want to change:</p>
            
            <div class="credential-options">
              <div class="row g-3">
                <div class="col-md-6">
                  <button class="btn btn-outline-primary w-100 credential-btn" @click="selectCredentialType('pin')">
                    <i class="fas fa-key mb-2"></i>
                    <div class="credential-title">PIN Code</div>
                    <small class="text-muted">4-digit numeric code</small>
                  </button>
                </div>
                <div class="col-md-6">
                  <button class="btn btn-outline-secondary w-100 credential-btn" @click="selectCredentialType('pattern')">
                    <i class="fas fa-draw-polygon mb-2"></i>
                    <div class="credential-title">Pattern Lock</div>
                    <small class="text-muted">Draw pattern to unlock</small>
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" @click="showCredentialSelectionModal = false">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Toast Notifications -->
    <div v-if="showToast" class="toast-notification" :class="toastType">
      <div class="toast-content">
        <i :class="getToastIcon(toastType) + ' me-2'"></i>
        {{ toastMessage }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useThemeStore } from '@/store/theme'
import AuthenticationModal from '@/components/modals/AuthenticationModal.vue'
import axios from 'axios'

const { currentUser, isAdmin, isCoAdmin, canCreateUsers, canDeleteUsers, canModifyRoles } = useAuth()
const theme = useThemeStore()
const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000/api'

// State
const users = ref([])
const isLoading = ref(false)
const isLoadingActivity = ref(false)
const searchQuery = ref('')

// Modal states
const showAddUserModal = ref(false)
const showEditUserModal = ref(false)
const showActivityModal = ref(false)
const showCredentialModal = ref(false)
const showAuthModal = ref(false)
const showCredentialSelectionModal = ref(false)
const showPinChangeModal = ref(false)
const showPatternChangeModal = ref(false)

const credentialType = ref('')

// Phone validation
const phoneValidation = ref({
  isValid: false,
  message: ''
})

// Enhanced form data with credentials and phone number
const userForm = ref({
  username: '',
  displayName: '',
  email: '',
  phoneNumber: '',
  role: 'user',
  permissions: {
    canViewDashboard: true,
    canControlActuators: false,
    canAccessAnalytics: false,
    canAccessSystemAnalytics: false,
    canManageUsers: false,
    canModifySettings: false,
    canReceiveAlerts: false,
    canReceiveRuleNotifications: false,
    canReplyToSMS: false
  },
  isActive: true,
  credentials: {
    pin: '',
    pattern: []
  }
})

const selectedUser = ref(null)
const userActivity = ref([])
const pendingCredentialUser = ref(null)


// Toast notifications
const showToast = ref(false)
const toastMessage = ref('')
const toastType = ref('success')

// Computed
const filteredUsers = computed(() => {
  if (!searchQuery.value) return users.value
  
  const query = searchQuery.value.toLowerCase()
  return users.value.filter(user => 
    user.displayName.toLowerCase().includes(query) ||
    user.username.toLowerCase().includes(query) ||
    user.email.toLowerCase().includes(query) ||
    (user.phoneNumber && user.phoneNumber.includes(query))
  )
})

const activeUsersCount = computed(() => 
  users.value.filter(user => user.isActive).length
)

const adminUsersCount = computed(() => 
  users.value.filter(user => user.role === 'admin').length
)

const onlineUsersCount = computed(() => {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)
  return users.value.filter(user => 
    user.lastLogin && new Date(user.lastLogin) > oneHourAgo
  ).length
})


const smsEnabledCount = computed(() => 
  users.value.filter(user => 
    user.phoneNumber && hasAnySMSPermission(user)
  ).length
)

// Methods
const loadUsers = async () => {
  try {
    isLoading.value = true
    const token = localStorage.getItem('authToken')
    const response = await axios.get(`${API_URL}/users`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    users.value = response.data.data
  } catch (error) {
    showToastMessage('Failed to load users', 'error')
    console.error('Error loading users:', error)
  } finally {
    isLoading.value = false
  }
}

// Helper methods for SMS features
const hasAnySMSPermission = (user) => {
  return user.permissions?.canReceiveAlerts || 
         user.permissions?.canReceiveRuleNotifications || 
         user.permissions?.canReplyToSMS
}

const getSMSFeatureCount = () => {
  let count = 0
  if (userForm.value.permissions.canReceiveAlerts) count++
  if (userForm.value.permissions.canReceiveRuleNotifications) count++
  if (userForm.value.permissions.canReplyToSMS) count++
  return count
}

const getSMSFeaturesList = () => {
  const features = []
  if (userForm.value.permissions.canReceiveAlerts) features.push('Alerts')
  if (userForm.value.permissions.canReceiveRuleNotifications) features.push('Rules')
  if (userForm.value.permissions.canReplyToSMS) features.push('Commands')
  return features.join(', ')
}

const formatPhoneNumber = (phone) => {
  if (!phone) return ''
  
  // Clean the number first
  const cleaned = phone.replace(/[^\d+]/g, '')
  
  // Philippine numbers: +63 + 10-digit subscriber
  if (cleaned.startsWith('+63') && cleaned.length === 13) {
    const subscriber = cleaned.slice(3)
    // Format as +63 9XXX XXX XXXX
    return `+63 ${subscriber.slice(0,4)} ${subscriber.slice(4,7)} ${subscriber.slice(7)}`
  }
  
  // US numbers: +1 + 10-digit number
  if (cleaned.startsWith('+1') && cleaned.length === 12) {
    const number = cleaned.slice(2)
    return `+1 (${number.slice(0,3)}) ${number.slice(3,6)}-${number.slice(6)}`
  }
  
  // Generic international format
  if (cleaned.startsWith('+') && cleaned.length > 10) {
    const countryCode = cleaned.slice(0, cleaned.length - 10)
    const number = cleaned.slice(-10)
    return `${countryCode} ${number.slice(0,4)} ${number.slice(4,7)} ${number.slice(7)}`
  }
  
  return phone // Return original if no format matches
}

const validatePhoneNumber = () => {
  const phone = userForm.value.phoneNumber
  if (!phone) {
    phoneValidation.value = { isValid: false, message: '' }
    return
  }
  
  // Enhanced validation for different formats
  const cleaned = phone.replace(/[^\d+]/g, '')
  
  // Philippine mobile number validation
  const philippineRegex = /^\+63[9]\d{9}$/
  if (philippineRegex.test(cleaned)) {
    phoneValidation.value = { 
      isValid: true, 
      message: 'Valid Philippine mobile number' 
    }
    return
  }
  
  // International format validation
  const internationalRegex = /^\+[1-9]\d{1,14}$/
  if (internationalRegex.test(cleaned)) {
    phoneValidation.value = { 
      isValid: true, 
      message: 'Valid international format' 
    }
    return
  }
  
  // Local Philippine format (needs conversion)
  if (/^(09|9)\d{9}$/.test(cleaned)) {
    phoneValidation.value = { 
      isValid: false, 
      message: 'Use international format: +639XXXXXXXXX' 
    }
    return
  }
  
  phoneValidation.value = { 
    isValid: false, 
    message: 'Use international format (+country code + number)' 
  }
}

const refreshUsers = () => {
  loadUsers()
  showToastMessage('Users refreshed', 'success')
}

const editUser = (user) => {
  userForm.value = { 
    ...user,
    phoneNumber: user.phoneNumber || '',
    permissions: {
      ...user.permissions,
      // Ensure SMS permissions exist with defaults
      canReceiveAlerts: user.permissions?.canReceiveAlerts || false,
      canReceiveRuleNotifications: user.permissions?.canReceiveRuleNotifications || false,
      canReplyToSMS: user.permissions?.canReplyToSMS || false
    }
  }
  selectedUser.value = user
  showEditUserModal.value = true
  
  // Validate phone number if it exists
  if (user.phoneNumber) {
    validatePhoneNumber()
  }
}
const viewUserActivity = async (user) => {
  try {
    selectedUser.value = user
    userActivity.value = []
    isLoadingActivity.value = true
    showActivityModal.value = true
    
    const token = localStorage.getItem('authToken')
    const response = await axios.get(`${API_URL}/users/${user._id}/activity`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success) {
      userActivity.value = response.data.data.activities || []
    } else {
      console.error('Failed to load user activity:', response.data.message)
      userActivity.value = []
    }
  } catch (error) {
    console.error('Error loading user activity:', error)
    showToastMessage('Failed to load user activity', 'error')
    userActivity.value = []
  } finally {
    isLoadingActivity.value = false
  }
}

const deleteUser = async (user) => {
  if (!confirm(`Are you sure you want to delete user "${user.displayName}"?`)) {
    return
  }
  
  try {
    const token = localStorage.getItem('authToken')
    await axios.delete(`${API_URL}/users/${user._id}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    await loadUsers()
    showToastMessage('User deleted successfully', 'success')
  } catch (error) {
    showToastMessage('Failed to delete user', 'error')
  }
}

const setupCredential = (type) => {
  credentialType.value = type
  showCredentialModal.value = true
}

const handleCredentialSetup = (authData) => {
  if (authData.type === 'pin') {
    userForm.value.credentials.pin = authData.value
  } else if (authData.type === 'pattern') {
    userForm.value.credentials.pattern = authData.value
  }
  showCredentialModal.value = false
  showToastMessage(`${authData.type.toUpperCase()} credential set successfully`, 'success')
}

const handleCredentialCancel = () => {
  showCredentialModal.value = false
}

const closeUserModal = () => {
  showAddUserModal.value = false
  showEditUserModal.value = false
  phoneValidation.value = { isValid: false, message: '' }
  userForm.value = {
    username: '',
    displayName: '',
    email: '',
    phoneNumber: '',
    role: 'user',
    permissions: {
      canViewDashboard: true,
      canControlActuators: false,
      canAccessAnalytics: false,
      canAccessSystemAnalytics: false,
      canManageUsers: false,
      canModifySettings: false,
      canReceiveAlerts: false,
      canReceiveRuleNotifications: false,
      canReplyToSMS: false
    },
    isActive: true,
    credentials: {
      pin: '',
      pattern: []
    }
  }
}


// Available roles based on current user
const availableRoles = computed(() => {
  if (isAdmin.value) {
    return [
      { value: 'viewer', label: 'Viewer' },
      { value: 'user', label: 'User' },
      { value: 'co-admin', label: 'Co-Administrator' },
      { value: 'admin', label: 'Administrator' }
    ]
  } else if (isCoAdmin.value) {
    return [
      { value: 'viewer', label: 'Viewer' },
      { value: 'user', label: 'User' }
    ]
  }
  return []
})

// Check if user can be edited/deleted
const canEditUser = (user) => {
  if (isAdmin.value) {
    return true // Admin can edit anyone
  } else if (isCoAdmin.value) {
    return user.role !== 'admin' && user.role !== 'co-admin' // Co-admin cannot edit admins
  }
  return user._id === currentUser.value?._id // Users can only edit themselves
}

const canDeleteUser = (user) => {
  if (!canDeleteUsers.value) return false
  if (user._id === currentUser.value?._id) return false // Cannot delete self
  if (user.role === 'admin') return false // Cannot delete admins
  return true
}

const canViewUserActivity = (user) => {
  if (isAdmin.value) {
    return true // Admin can view all activities
  } else if (isCoAdmin.value) {
    return user.role !== 'admin' && user.role !== 'co-admin' // Co-admin can view regular user activities
  }
  return user._id === currentUser.value?._id // Users can view their own
}

// Check if user can change credentials
const canChangeUserCredentials = (user) => {
  if (isAdmin.value) {
    return true // Admin can change credentials of anyone
  } else if (isCoAdmin.value) {
    return user.role !== 'admin' // Co-admin cannot change admin credentials
  }
  return user._id === currentUser.value?._id // Users can change their own credentials
}

// Update permissions based on role to include SMS permissions
const updatePermissions = () => {
  switch (userForm.value.role) {
    case 'admin':
      userForm.value.permissions = {
        canViewDashboard: true,
        canControlActuators: true,
        canAccessAnalytics: true,
        canAccessSystemAnalytics: true,
        canManageUsers: true,
        canModifySettings: true,
        canReceiveAlerts: true,
        canReceiveRuleNotifications: true,
        canReplyToSMS: true
      }
      userForm.value.isActive = true
      break
    case 'co-admin':
      userForm.value.permissions = {
        canViewDashboard: true,
        canControlActuators: true,
        canAccessAnalytics: true,
        canAccessSystemAnalytics: true,
        canManageUsers: true,
        canModifySettings: false,
        canReceiveAlerts: true,
        canReceiveRuleNotifications: true,
        canReplyToSMS: true
      }
      break
    case 'user':
      userForm.value.permissions = {
        canViewDashboard: true,
        canControlActuators: true,
        canAccessAnalytics: true,
        canAccessSystemAnalytics: false,
        canManageUsers: false,
        canModifySettings: false,
        canReceiveAlerts: false,
        canReceiveRuleNotifications: false,
        canReplyToSMS: false
      }
      break
    case 'viewer':
      userForm.value.permissions = {
        canViewDashboard: true,
        canControlActuators: false,
        canAccessAnalytics: true,
        canAccessSystemAnalytics: false,
        canManageUsers: false,
        canModifySettings: false,
        canReceiveAlerts: false,
        canReceiveRuleNotifications: false,
        canReplyToSMS: false
      }
      break
  }
}

// Toggle user status (disabled for admin)
const toggleUserStatus = async (user) => {
  // Prevent status change for admin users
  if (user.role === 'admin') {
    showToastMessage('Admin users must always be active', 'warning')
    return
  }
  
  if (!canEditUser(user)) return
  
  try {
    const token = localStorage.getItem('authToken')
    await axios.put(`${API_URL}/users/${user._id}`, {
      isActive: !user.isActive
    }, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    user.isActive = !user.isActive
    showToastMessage(`User ${user.isActive ? 'activated' : 'deactivated'} successfully`, 'success')
  } catch (error) {
    showToastMessage('Failed to update user status', 'error')
  }
}

// Navigation-based permissions
const navigationPermissions = computed(() => {
  const basePermissions = [
    {
      permission: 'canViewDashboard',
      name: 'Dashboard & Monitoring',
      description: 'Access to dashboard and real-time monitoring',
      icon: 'fas fa-desktop',
      disabled: false
    },
    {
      permission: 'canControlActuators',
      name: 'Automation Rules & Sensors',
      description: 'Access to automation and sensor controls',
      icon: 'fas fa-microchip',
      disabled: false
    },
    {
      permission: 'canAccessAnalytics',
      name: 'Historical Data',
      description: 'View historical sensor data and trends',
      icon: 'fas fa-chart-line',
      disabled: false
    },
    {
      permission: 'canAccessSystemAnalytics',
      name: 'System Analytics',
      description: 'Access to system performance analytics',
      icon: 'fas fa-chart-bar',
      disabled: false
    }
  ]

  // Add Users permission for co-admin and above
  if (isAdmin.value || isCoAdmin.value) {
    basePermissions.push({
      permission: 'canManageUsers',
      name: 'Users',
      description: 'Manage user accounts and permissions',
      icon: 'fas fa-users',
      disabled: userForm.value.role === 'user' || userForm.value.role === 'viewer'
    })
  }

  // Add Settings permission for admin only
  if (isAdmin.value) {
    basePermissions.push({
      permission: 'canModifySettings',
      name: 'Settings',
      description: 'System configuration and preferences',
      icon: 'fas fa-cog',
      disabled: userForm.value.role !== 'admin'
    })
  }

  return basePermissions
})

// Credential setup modal state
const credentialModalTitle = computed(() => {
  return credentialType.value === 'pin' ? 'Setup PIN Code' : 'Setup Pattern Lock'
})
const credentialModalSubtitle = computed(() => {
  return credentialType.value === 'pin' 
    ? 'Enter a 4-digit PIN for this user' 
    : 'Draw a pattern for this user'
})

// Check if user can be saved
const canSaveUser = computed(() => {
  const hasBasicInfo = userForm.value.username && userForm.value.displayName && userForm.value.email
  
  // For new users, require at least one credential
  if (!showEditUserModal.value && canCreateUsers.value) {
    const hasCredentials = userForm.value.credentials.pin || userForm.value.credentials.pattern.length > 0
    return hasBasicInfo && hasCredentials
  }
  
  return hasBasicInfo
})

// Utility functions
const getRoleBadgeClass = (role) => {
  switch (role) {
    case 'admin': return 'bg-danger'
    case 'co-admin': return 'bg-warning'
    case 'user': return 'bg-primary'
    case 'viewer': return 'bg-secondary'
    default: return 'bg-secondary'
  }
}

const getRoleIcon = (role) => {
  switch (role) {
    case 'admin': return 'fas fa-crown'
    case 'co-admin': return 'fas fa-user-shield'
    case 'user': return 'fas fa-user'
    case 'viewer': return 'fas fa-eye'
    default: return 'fas fa-user'
  }
}

const formatDate = (dateString) => {
  if (!dateString) return 'Never'
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(dateString))
}

const formatAction = (action) => {
  return action.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())
}

const formatDetails = (details) => {
  if (!details || typeof details !== 'object') return ''
  return Object.entries(details).map(([key, value]) => `${key}: ${value}`).join(', ')
}

const showToastMessage = (message, type = 'success') => {
  toastMessage.value = message
  toastType.value = type
  showToast.value = true
  setTimeout(() => {
    showToast.value = false
  }, 3000)
}

const getToastIcon = (type) => {
  switch (type) {
    case 'success': return 'fas fa-check-circle'
    case 'error': return 'fas fa-exclamation-circle'
    case 'warning': return 'fas fa-exclamation-triangle'
    default: return 'fas fa-info-circle'
  }
}

// Lifecycle
onMounted(() => {
  loadUsers()
})

const initiateCredentialChange = (user) => {
  selectedUser.value = user
  
  // Check if current user is admin/co-admin changing another user's credentials
  if ((isAdmin.value || isCoAdmin.value) && currentUser.value?._id !== user._id) {
    // Direct credential selection without authentication for admins/co-admins
    showCredentialSelectionModal.value = true
  } else {
    // Require authentication for users changing their own credentials
    pendingCredentialUser.value = user
    showAuthModal.value = true
  }
}

const handleAuthSuccess = (authData) => {
  showAuthModal.value = false
  if (pendingCredentialUser.value) {
    selectedUser.value = pendingCredentialUser.value
    showCredentialSelectionModal.value = true
    pendingCredentialUser.value = null
  }
}

const handleAuthCancel = () => {
  showAuthModal.value = false
  pendingCredentialUser.value = null
  selectedUser.value = null
}

const selectCredentialType = (type) => {
  showCredentialSelectionModal.value = false
  
  switch (type) {
    case 'pin':
      showPinChangeModal.value = true
      break
    case 'pattern':
      showPatternChangeModal.value = true
      break
  }
}

const handlePinChange = async (authData) => {
  try {
    const token = localStorage.getItem('authToken')
    
    await axios.post(`${API_URL}/users/${selectedUser.value._id}/change-credentials`, {
      newPin: authData.value
    }, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    showToastMessage('PIN updated successfully', 'success')
    showPinChangeModal.value = false
    selectedUser.value = null
  } catch (error) {
    console.error('Error updating PIN:', error)
    showToastMessage('Failed to update PIN', 'error')
  }
}

const handlePatternChange = async (authData) => {
  try {
    const token = localStorage.getItem('authToken')
    
    await axios.post(`${API_URL}/users/${selectedUser.value._id}/change-credentials`, {
      newPattern: authData.value
    }, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    showToastMessage('Pattern updated successfully', 'success')
    showPatternChangeModal.value = false
    selectedUser.value = null
  } catch (error) {
    console.error('Error updating pattern:', error)
    showToastMessage('Failed to update pattern', 'error')
  }
}

// Add the missing handleCredentialChangeCancel method
const handleCredentialChangeCancel = () => {
  showPinChangeModal.value = false
  showPatternChangeModal.value = false
  selectedUser.value = null
}

// Make sure all modal handlers are properly defined
const handleUserSave = async () => {
  try {
    const token = localStorage.getItem('authToken')
    
    // Prepare user data
    const userData = {
      ...userForm.value
    }
    
    // Admin users must always be active
    if (userData.role === 'admin') {
      userData.isActive = true
    }
    
    // Include credentials for new users
    if (!showEditUserModal.value) {
      if (userForm.value.credentials.pin) {
        userData.pinCode = userForm.value.credentials.pin
      }
      if (userForm.value.credentials.pattern.length > 0) {
        userData.patternLock = userForm.value.credentials.pattern
      }
    }
    
    // Remove credentials object from payload
    delete userData.credentials
    
    if (showEditUserModal.value) {
      await axios.put(`${API_URL}/users/${selectedUser.value._id}`, userData, {
        headers: { Authorization: `Bearer ${token}` }
      })
      showToastMessage('User updated successfully', 'success')
    } else {
      await axios.post(`${API_URL}/users`, userData, {
        headers: { Authorization: `Bearer ${token}` }
      })
      showToastMessage('User created successfully', 'success')
    }
    
    closeUserModal()
    await loadUsers()
  } catch (error) {
    console.error('Error saving user:', error)
    showToastMessage(error.response?.data?.message || 'Failed to save user', 'error')
  }
}
</script>
<style scoped>
/* Base Layout */
.user-management-container {
  min-height: 100vh;
  background: var(--bg-color);
}

.page-header {
  background: var(--card-bg);
  padding: 1.5rem;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  border: 1px solid var(--border-color);
}

/* Statistics Cards */
.stat-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  padding: 1.5rem;
  display: flex;
  align-items: center;
  gap: 1rem;
  transition: all 0.3s ease;
}

.stat-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

.stat-icon {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 1.5rem;
}

.stat-value {
  font-size: 2rem;
  font-weight: 700;
  color: var(--text-color);
  line-height: 1;
}

.stat-label {
  color: var(--text-color-secondary);
  font-size: 0.9rem;
}

/* Users Table */
.users-table-container {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  overflow: hidden;
}

.table-header {
  padding: 1.5rem;
  background: var(--card-header);
  border-bottom: 1px solid var(--border-color);
}

.user-avatar {
  width: 40px;
  height: 40px;
  background: var(--accent-color);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
}

.contact-info {
  min-width: 120px;
}

.sms-capabilities {
  min-width: 100px;
}

.sms-status {
  margin-top: 4px;
}

.action-buttons {
  white-space: nowrap;
}

/* Status Toggle (Main Size) */
.status-toggle {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.status-label {
  font-size: 0.85rem;
  font-weight: 500;
}

.switch {
  position: relative;
  display: inline-block;
  width: 50px;
  height: 28px;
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
  background-color: #ccc;
  transition: .4s;
  border-radius: 28px;
}

.slider:before {
  position: absolute;
  content: "";
  height: 22px;
  width: 22px;
  left: 3px;
  bottom: 3px;
  background-color: white;
  transition: .4s;
  border-radius: 50%;
}

input:checked + .slider {
  background-color: var(--success-color);
}

input:checked + .slider:before {
  transform: translateX(22px);
}

input:disabled + .slider {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Small Switch for Form Permissions */
.switch-small {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
}

.switch-small input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider-small {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #ccc;
  transition: .4s;
  border-radius: 20px;
}

.slider-small:before {
  position: absolute;
  content: "";
  height: 14px;
  width: 14px;
  left: 3px;
  bottom: 3px;
  background-color: white;
  transition: .4s;
  border-radius: 50%;
}

input:checked + .slider-small {
  background-color: var(--accent-color);
}

input:checked + .slider-small:before {
  transform: translateX(16px);
}

input:disabled + .slider-small {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Modal */
.modal {
  background: rgba(0, 0, 0, 0.5);
}

.modal-content {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
}

/* Form Section Structure */
.form-section-divider {
  margin: 2rem 0 1rem 0;
  position: relative;
}

.form-section-divider:first-child {
  margin-top: 0;
}

.section-title {
  color: var(--accent-color);
  font-size: 1.1rem;
  font-weight: 600;
  margin-bottom: 0;
  padding: 0.75rem 0;
  border-bottom: 2px solid var(--accent-color);
  background: linear-gradient(90deg, var(--accent-color) 0%, transparent 100%);
  background-size: 100% 2px;
  background-repeat: no-repeat;
  background-position: bottom;
  position: relative;
}

.section-title::before {
  content: '';
  position: absolute;
  bottom: -2px;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--border-color);
}

.form-section-content {
  padding: 1.5rem 0;
}

/* Form Controls */
.form-control, .form-select {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  border-radius: 6px;
}

.form-control:focus, .form-select:focus {
  background: var(--card-bg);
  border-color: var(--accent-color);
  color: var(--text-color);
  box-shadow: 0 0 0 0.2rem rgba(var(--accent-color-rgb), 0.25);
}

.validation-text {
  font-size: 0.8rem;
  margin-top: 0.25rem;
}

/* System Permissions Cards */
.permission-card-responsive {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  height: 100%;
  transition: all 0.2s ease;
}

.permission-card-responsive:hover {
  background: var(--glass-effect);
  border-color: var(--accent-color);
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.permission-info .permission-name {
  font-size: 0.9rem;
  font-weight: 500;
  color: var(--text-color);
  margin-bottom: 0.5rem;
}

.permission-info i {
  color: var(--accent-color);
}

.permission-info small {
  font-size: 0.8rem;
  line-height: 1.3;
}

/* SMS Permission Cards */
.sms-permission-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  height: 100%;
  display: flex;
  flex-direction: column;
  transition: all 0.2s ease;
}

.sms-permission-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.sms-permission-header {
  display: flex;
  align-items: center;
  margin-bottom: 0.75rem;
}

.sms-permission-title {
  font-weight: 600;
  color: var(--text-color);
  font-size: 0.9rem;
}

.sms-permission-description {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
  margin-bottom: 1rem;
  flex-grow: 1;
  line-height: 1.4;
}

.sms-permission-toggle {
  margin-top: auto;
}

.sms-summary-card {
  background: rgba(40, 167, 69, 0.1);
  border: 1px solid var(--success-color);
  border-radius: 8px;
  padding: 1rem;
  margin-top: 1rem;
}

.sms-summary-header {
  font-size: 0.9rem;
  margin-bottom: 0.5rem;
  color: var(--success-color);
}

.sms-summary-content {
  font-size: 0.85rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

/* Credential Setup Cards */
.credential-setup-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  text-align: center;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.credential-header {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 0.75rem;
}

.credential-title {
  font-weight: 600;
  color: var(--text-color);
  font-size: 0.9rem;
}

.credential-description {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
  margin-bottom: 1rem;
  flex-grow: 1;
}

.credential-status {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border-color);
}

/* Account Status Card */
.account-status-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1.5rem;
}

.status-info .status-current {
  font-weight: 500;
  color: var(--text-color);
  margin-bottom: 0.25rem;
}

.admin-status-notice {
  background: rgba(220, 53, 69, 0.1);
  border: 1px solid var(--danger-color);
  border-radius: 6px;
  padding: 0.75rem;
  margin-top: 1rem;
  font-size: 0.85rem;
  color: var(--danger-color);
}

/* Credential Selection Modal */
.credential-btn {
  height: 120px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  transition: all 0.3s ease;
  border-width: 2px;
}

.credential-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}

.credential-btn i {
  font-size: 2rem;
  margin-bottom: 0.5rem;
}

.credential-btn .credential-title {
  font-weight: 600;
  margin-bottom: 0.25rem;
  color: var(--text-color);
}

.credential-btn small {
  font-size: 0.75rem;
  margin-top: 0.25rem;
}

/* Buttons */
.btn-accent {
  background-color: var(--accent-color);
  border-color: var(--accent-color);
  color: white;
}

.btn-accent:hover {
  background-color: var(--accent-color);
  border-color: var(--accent-color);
  opacity: 0.9;
  color: white;
}

/* Toast Notifications */
.toast-notification {
  position: fixed;
  top: 20px;
  right: 20px;
  padding: 1rem 1.5rem;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  z-index: 1050;
  animation: slideIn 0.3s ease;
}

.toast-notification.success {
  background: var(--success-color);
  color: white;
}

.toast-notification.error {
  background: var(--danger-color);
  color: white;
}

@keyframes slideIn {
  from {
    transform: translateX(100%);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

/* Dark Mode Adjustments */
.dark-mode .users-table-container,
.dark-mode .stat-card,
.dark-mode .page-header,
.dark-mode .modal-content,
.dark-mode .permission-card-responsive,
.dark-mode .sms-permission-card,
.dark-mode .credential-setup-card,
.dark-mode .account-status-card,
.dark-mode .credential-btn {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .table-header {
  background: var(--card-header);
}

.dark-mode .permission-card-responsive:hover {
  background: var(--glass-effect);
  border-color: var(--accent-color);
}

.dark-mode .sms-summary-card {
  background: rgba(40, 167, 69, 0.2);
  border-color: var(--success-color);
}

.dark-mode .admin-status-notice {
  background: rgba(220, 53, 69, 0.2);
  border-color: var(--danger-color);
}

.dark-mode .credential-status {
  border-color: var(--border-color);
}

.dark-mode .slider,
.dark-mode .slider-small {
  background-color: #555;
}

.dark-mode .credential-btn:hover {
  background: var(--glass-effect);
  border-color: var(--accent-color);
}

.dark-mode .credential-btn .credential-title {
  color: var(--text-color);
}

/* Responsive Design */
@media (max-width: 768px) {
  .form-section-content {
    padding: 1rem 0;
  }
  
  .permission-card-responsive,
  .sms-permission-card,
  .credential-setup-card {
    margin-bottom: 1rem;
  }
  
  .section-title {
    font-size: 1rem;
  }
}

</style>