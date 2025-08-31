<template>
  <div v-if="show" class="modal fade show d-block" tabindex="-1">
    <div class="modal-dialog modal-xl">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            <i class="fas fa-history me-2"></i>
            User Activity - {{ user?.displayName }}
          </h5>
          <button type="button" class="btn-close" @click="$emit('close')"></button>
        </div>
        <div class="modal-body">
          <!-- Activity Filters -->
          <div class="activity-filters mb-4">
            <div class="row g-3">
              <div class="col-md-3">
                <label class="form-label">Action Type</label>
                <select v-model="filters.action" class="form-select" @change="loadActivity">
                  <option value="">All Actions</option>
                  <option value="login">Login</option>
                  <option value="logout">Logout</option>
                  <option value="actuator_control">Actuator Control</option>
                  <option value="settings_change">Settings Change</option>
                  <option value="data_export">Data Export</option>
                </select>
              </div>
              <div class="col-md-3">
                <label class="form-label">From Date</label>
                <input type="date" v-model="filters.startDate" class="form-control" @change="loadActivity">
              </div>
              <div class="col-md-3">
                <label class="form-label">To Date</label>
                <input type="date" v-model="filters.endDate" class="form-control" @change="loadActivity">
              </div>
              <div class="col-md-3">
                <label class="form-label">Show</label>
                <select v-model="filters.limit" class="form-select" @change="loadActivity">
                  <option value="25">25 entries</option>
                  <option value="50">50 entries</option>
                  <option value="100">100 entries</option>
                </select>
              </div>
            </div>
          </div>

          <!-- Activity Table -->
          <div class="activity-table">
            <div v-if="isLoading" class="text-center py-4">
              <div class="spinner-border text-primary" role="status">
                <span class="visually-hidden">Loading...</span>
              </div>
            </div>
            
            <div v-else-if="activities.length === 0" class="text-center py-4">
              <i class="fas fa-clipboard-list fa-3x text-muted mb-3"></i>
              <h5 class="text-muted">No activity found</h5>
              <p class="text-muted">No activities match your current filters</p>
            </div>
            
            <div v-else class="table-responsive">
              <table class="table table-hover">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Status</th>
                    <th>Details</th>
                    <th>IP Address</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="activity in activities" :key="activity._id" :class="{ 'table-danger': !activity.success }">
                    <td>{{ formatDate(activity.createdAt) }}</td>
                    <td>
                      <span class="action-badge" :class="getActionClass(activity.action)">
                        <i :class="getActionIcon(activity.action)"></i>
                        {{ formatAction(activity.action) }}
                      </span>
                    </td>
                    <td>
                      <span class="badge" :class="activity.success ? 'bg-success' : 'bg-danger'">
                        {{ activity.success ? 'Success' : 'Failed' }}
                      </span>
                    </td>
                    <td>
                      <div class="activity-details">
                        <div v-if="activity.details && Object.keys(activity.details).length > 0" class="details-summary">
                          {{ formatDetails(activity.details) }}
                        </div>
                        <div v-if="activity.errorMessage" class="error-message">
                          {{ activity.errorMessage }}
                        </div>
                      </div>
                    </td>
                    <td>
                      <small class="text-muted">{{ activity.ipAddress || 'N/A' }}</small>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline-primary" @click="exportActivity">
            <i class="fas fa-download me-2"></i>
            Export Activity
          </button>
          <button type="button" class="btn btn-secondary" @click="$emit('close')">Close</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, defineEmits, defineProps } from 'vue'
import { useUserStore } from '@/store/user'

const props = defineProps({
  show: Boolean,
  user: Object
})

const emit = defineEmits(['close'])
const userStore = useUserStore()

const isLoading = ref(false)
const activities = ref([])

const filters = ref({
  action: '',
  startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
  endDate: new Date().toISOString().split('T')[0],
  limit: '50'
})

// Watch for user changes
watch(() => props.user, async (newUser) => {
  if (newUser && props.show) {
    await loadActivity()
  }
}, { immediate: true })

watch(() => props.show, async (show) => {
  if (show && props.user) {
    await loadActivity()
  }
})

const loadActivity = async () => {
  if (!props.user) return
  
  try {
    isLoading.value = true
    const result = await userStore.loadUserActivity(props.user._id, filters.value)
    activities.value = result.activities
  } catch (error) {
    console.error('Error loading user activity:', error)
    activities.value = []
  } finally {
    isLoading.value = false
  }
}

const getActionClass = (action) => {
  const classes = {
    login: 'action-login',
    logout: 'action-logout',
    login_failed: 'action-failed',
    actuator_control: 'action-control',
    settings_change: 'action-settings',
    data_export: 'action-export',
    user_created: 'action-create',
    user_updated: 'action-update'
  }
  return classes[action] || 'action-default'
}

const getActionIcon = (action) => {
  const icons = {
    login: 'fas fa-sign-in-alt',
    logout: 'fas fa-sign-out-alt',
    login_failed: 'fas fa-exclamation-triangle',
    actuator_control: 'fas fa-sliders-h',
    settings_change: 'fas fa-cog',
    data_export: 'fas fa-download',
    user_created: 'fas fa-user-plus',
    user_updated: 'fas fa-user-edit'
  }
  return icons[action] || 'fas fa-info-circle'
}

const formatAction = (action) => {
  return action.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())
}

const formatDetails = (details) => {
  if (!details || typeof details !== 'object') return ''
  
  const keys = Object.keys(details)
  if (keys.length === 0) return ''
  
  return keys.map(key => `${key}: ${details[key]}`).join(', ')
}

const formatDate = (dateString) => {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date(dateString))
}

const exportActivity = () => {
  const headers = ['Timestamp', 'Action', 'Status', 'Details', 'IP Address'].join(',')
  const rows = activities.value.map(activity => [
    formatDate(activity.createdAt),
    formatAction(activity.action),
    activity.success ? 'Success' : 'Failed',
    formatDetails(activity.details),
    activity.ipAddress || 'N/A'
  ].join(','))
  
  const csvContent = [headers, ...rows].join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  
  const a = document.createElement('a')
  a.href = url
  a.download = `user-activity-${props.user?.username}-${new Date().toISOString().split('T')[0]}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.modal {
  background: rgba(0, 0, 0, 0.5);
}

.modal-content {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
}

.modal-header, .modal-footer {
  border-color: var(--border-color);
}

.form-control, .form-select {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
}

.table {
  color: var(--text-color);
}

.table th {
  background: var(--card-header);
  border-color: var(--border-color);
}

.table td {
  border-color: var(--border-color);
}

.action-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
  font-size: 0.85rem;
  font-weight: 500;
}

.action-login { background: rgba(40, 167, 69, 0.1); color: #28a745; }
.action-logout { background: rgba(108, 117, 125, 0.1); color: #6c757d; }
.action-failed { background: rgba(220, 53, 69, 0.1); color: #dc3545; }
.action-control { background: rgba(0, 123, 255, 0.1); color: #007bff; }
.action-settings { background: rgba(255, 193, 7, 0.1); color: #ffc107; }
.action-export { background: rgba(23, 162, 184, 0.1); color: #17a2b8; }
.action-create { background: rgba(40, 167, 69, 0.1); color: #28a745; }
.action-update { background: rgba(255, 193, 7, 0.1); color: #ffc107; }
.action-default { background: rgba(108, 117, 125, 0.1); color: #6c757d; }

.activity-details {
  max-width: 200px;
}

.details-summary {
  font-size: 0.85rem;
  color: var(--text-color-secondary);
}

.error-message {
  font-size: 0.8rem;
  color: #dc3545;
  font-style: italic;
}

.table-responsive {
  max-height: 400px;
  overflow-y: auto;
}

/* Dark mode adjustments */
.dark-mode .modal-content {
  background: var(--card-bg);
}

.dark-mode .table th {
  background: var(--card-header);
}

.dark-mode .form-control,
.dark-mode .form-select {
  background: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
}
</style>
