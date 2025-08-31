<template>
  <div v-if="show" class="modal-overlay" @click="handleOverlayClick">
    <div class="modal-content actuator-reset-modal" @click.stop>
      <div class="modal-header">
        <h3>
          <i class="fas fa-power-off me-2"></i>
          Reset Actuator Configuration
        </h3>
        <button class="close-btn" @click="$emit('close')">&times;</button>
      </div>
      
      <div class="modal-body">
        <div class="reset-mode-tabs">
          <button 
            class="tab-btn" 
            :class="{ active: resetMode === 'individual' }"
            @click="resetMode = 'individual'"
          >
            <i class="fas fa-cog me-2"></i>
            Individual Reset
          </button>
          <button 
            class="tab-btn" 
            :class="{ active: resetMode === 'bulk' }"
            @click="resetMode = 'bulk'"
          >
            <i class="fas fa-cogs me-2"></i>
            Bulk Reset
          </button>
        </div>

        <!-- Individual Reset Mode -->
        <div v-if="resetMode === 'individual'" class="individual-mode">
          <div class="alert alert-warning">
            <i class="fas fa-exclamation-triangle me-2"></i>
            <strong>Warning:</strong> This will reset the selected actuator's configuration to default values. Active operations will be stopped.
          </div>

          <div class="actuator-selection">
            <h5>Select Actuator to Reset</h5>
            <div class="actuators-list">
              <div 
                v-for="actuator in actuators" 
                :key="actuator.id"
                class="actuator-item"
                :class="{ selected: selectedActuator?.id === actuator.id }"
                @click="selectedActuator = actuator"
              >
                <div class="actuator-info">
                  <i :class="actuator.icon || getActuatorIcon(actuator.type)" class="actuator-icon"></i>
                  <div class="actuator-details">
                    <span class="actuator-name">{{ actuator.name }}</span>
                    <span class="actuator-type">{{ formatActuatorType(actuator.type) }}</span>
                    <span class="actuator-status" :class="`status-${actuator.status}`">
                      {{ actuator.status }}
                    </span>
                  </div>
                </div>
                <div class="actuator-settings">
                  <small class="text-muted">
                    Mode: {{ actuator.mode || 'manual' }} | 
                    Schedule: {{ actuator.schedule?.enabled ? 'enabled' : 'disabled' }}
                  </small>
                </div>
              </div>
            </div>
          </div>

          <div v-if="selectedActuator" class="reset-options">
            <h5>Reset Options for {{ selectedActuator.name }}</h5>
            <div class="options-list">
              <label class="option-item">
                <input type="checkbox" v-model="resetOptions.status" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Status</strong>
                  <small>Stop operation and set to idle</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="resetOptions.mode" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Mode</strong>
                  <small>Set to manual mode</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="resetOptions.schedule" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Schedule</strong>
                  <small>Disable schedule and clear settings</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="resetOptions.timers" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Timers</strong>
                  <small>Clear remaining time and duration</small>
                </div>
              </label>
              
              <label v-if="selectedActuator.type === 'chiller'" class="option-item">
                <input type="checkbox" v-model="resetOptions.chillerSettings" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Chiller Settings</strong>
                  <small>Reset surge protection to defaults</small>
                </div>
              </label>
              
              <label v-if="['fertilizer-pump', 'ph-pump'].includes(selectedActuator.type)" class="option-item">
                <input type="checkbox" v-model="resetOptions.pumpSettings" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Pump Settings</strong>
                  <small>Reset flow rate and amounts to defaults</small>
                </div>
              </label>
            </div>
          </div>
        </div>

        <!-- Bulk Reset Mode -->
        <div v-if="resetMode === 'bulk'" class="bulk-mode">
          <div class="alert alert-danger">
            <i class="fas fa-exclamation-circle me-2"></i>
            <strong>Danger:</strong> This will reset ALL actuators to their default configuration. All active operations will be stopped immediately.
          </div>

          <div class="bulk-options">
            <h5>Bulk Reset Options</h5>
            <div class="options-list">
              <label class="option-item">
                <input type="checkbox" v-model="bulkResetOptions.stopAll" class="form-check-input">
                <div class="option-content">
                  <strong>Stop All Operations</strong>
                  <small>Set all actuators to idle status</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="bulkResetOptions.resetModes" class="form-check-input">
                <div class="option-content">
                  <strong>Reset All Modes</strong>
                  <small>Set all actuators to manual mode</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="bulkResetOptions.clearSchedules" class="form-check-input">
                <div class="option-content">
                  <strong>Clear All Schedules</strong>
                  <small>Disable and clear all schedule configurations</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="bulkResetOptions.resetSpecialSettings" class="form-check-input">
                <div class="option-content">
                  <strong>Reset Special Settings</strong>
                  <small>Reset chiller surge protection, pump flow rates, etc.</small>
                </div>
              </label>
              
              <label class="option-item">
                <input type="checkbox" v-model="bulkResetOptions.clearActivityLogs" class="form-check-input">
                <div class="option-content">
                  <strong>Clear Activity Logs</strong>
                  <small>Remove all historical activity data</small>
                </div>
              </label>
            </div>
          </div>

          <div class="affected-actuators">
            <h6>Affected Actuators ({{ actuators.length }})</h6>
            <div class="actuators-summary">
              <div v-for="actuator in actuators" :key="actuator.id" class="summary-item">
                <i :class="actuator.icon || getActuatorIcon(actuator.type)" class="summary-icon"></i>
                <span>{{ actuator.name }}</span>
                <span class="badge" :class="`bg-${getStatusColor(actuator.status)}`">
                  {{ actuator.status }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary" @click="$emit('close')">
          <i class="fas fa-times me-2"></i>
          Cancel
        </button>
        <button 
          class="btn btn-danger" 
          @click="performReset"
          :disabled="isResetting || !canReset"
        >
          <i class="fas fa-spinner fa-spin me-2" v-if="isResetting"></i>
          <i class="fas fa-power-off me-2" v-else></i>
          {{ isResetting ? 'Resetting...' : 'Reset Configuration' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'

const props = defineProps({
  show: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'success'])

const API_URL = process.env.VUE_APP_API_URL

const resetMode = ref('individual')
const isResetting = ref(false)
const actuators = ref([])
const selectedActuator = ref(null)

const resetOptions = ref({
  status: true,
  mode: true,
  schedule: true,
  timers: true,
  chillerSettings: false,
  pumpSettings: false
})

const bulkResetOptions = ref({
  stopAll: true,
  resetModes: true,
  clearSchedules: true,
  resetSpecialSettings: false,
  clearActivityLogs: false
})

// Create axios instance with auth interceptor
const apiClient = axios.create({
  baseURL: API_URL
})

// Add request interceptor to include auth token
apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('authToken')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
}, (error) => {
  return Promise.reject(error)
})

const canReset = computed(() => {
  if (resetMode.value === 'individual') {
    return selectedActuator.value && Object.values(resetOptions.value).some(v => v)
  } else {
    return Object.values(bulkResetOptions.value).some(v => v)
  }
})

const handleOverlayClick = (e) => {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}

const getActuatorIcon = (type) => {
  const iconMap = {
    'chiller': 'fas fa-snowflake',
    'fan': 'fas fa-fan',
    'pump': 'fas fa-tint',
    'sensor-pump': 'fas fa-microscope',
    'fertilizer-pump': 'fas fa-flask',
    'ph-pump': 'fas fa-balance-scale'
  }
  return iconMap[type] || 'fas fa-cog'
}

const formatActuatorType = (type) => {
  const typeMap = {
    'chiller': 'Chiller',
    'fan': 'Fan',
    'pump': 'Pump',
    'sensor-pump': 'Sensor Pump',
    'fertilizer-pump': 'Fertilizer Pump',
    'ph-pump': 'pH Pump'
  }
  return typeMap[type] || type
}

const getStatusColor = (status) => {
  const colorMap = {
    'active': 'success',
    'idle': 'warning',
    'paused': 'primary',
    'disabled': 'secondary'
  }
  return colorMap[status] || 'secondary'
}

const fetchActuators = async () => {
  try {
    const response = await apiClient.get('/actuators/status')
    if (response.data.success) {
      actuators.value = response.data.data
    }
  } catch (error) {
    console.error('Error fetching actuators:', error)
    window.showToast('Error loading actuators', 'error')
  }
}

const performReset = async () => {
  if (!canReset.value) return

  const confirmMessage = resetMode.value === 'individual' 
    ? `Are you sure you want to reset ${selectedActuator.value.name}? This action cannot be undone.`
    : `Are you sure you want to reset ALL ${actuators.value.length} actuators? This action cannot be undone and will stop all operations.`

  if (!confirm(confirmMessage)) return

  try {
    isResetting.value = true
    
    let response
    
    if (resetMode.value === 'individual') {
      // Individual reset
      const payload = {
        actuatorId: selectedActuator.value.id,
        options: { ...resetOptions.value }
      }
      
      response = await apiClient.post('/actuators/reset/individual', payload)
    } else {
      // Bulk reset
      const payload = {
        options: { ...bulkResetOptions.value }
      }
      
      response = await apiClient.post('/actuators/reset/bulk', payload)
    }
    
    if (response.data.success) {
      const message = resetMode.value === 'individual'
        ? `${selectedActuator.value.name} reset successfully`
        : `All actuators reset successfully`
      
      window.showToast(message, 'success')
      emit('success', response.data.data)
      emit('close')
    }
    
  } catch (error) {
    console.error('Error resetting actuators:', error)
    
    if (error.response?.status === 401) {
      window.showToast('Authentication required. Please login again.', 'error')
    } else if (error.response?.status === 403) {
      window.showToast('Admin access required for this action.', 'error')
    } else {
      window.showToast(
        error.response?.data?.message || 'Error resetting actuator configuration', 
        'error'
      )
    }
  } finally {
    isResetting.value = false
  }
}

onMounted(() => {
  if (props.show) {
    fetchActuators()
  }
})
</script>

<style scoped>
.modal-overlay {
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

.actuator-reset-modal {
  width: 90%;
  max-width: 900px;
  max-height: 90vh;
  background: var(--card-bg);
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
  display: flex;
  flex-direction: column;
}

.modal-header {
  padding: 1.5rem;
  border-bottom: 1px solid var(--border-color);
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--card-header);
  border-radius: 12px 12px 0 0;
  color: white;
}

.modal-header h3 {
  margin: 0;
  color: white;
}

.close-btn {
  background: transparent;
  border: none;
  color: white;
  font-size: 1.5rem;
  cursor: pointer;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.3s ease;
}

.close-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  transform: rotate(90deg);
}

.modal-body {
  padding: 1.5rem;
  overflow-y: auto;
  flex: 1;
}

.reset-mode-tabs {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1.5rem;
  border-bottom: 2px solid var(--border-color);
}

.tab-btn {
  padding: 0.75rem 1.5rem;
  background: transparent;
  border: none;
  color: var(--text-color-secondary);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: all 0.3s ease;
  font-weight: 500;
}

.tab-btn.active {
  color: var(--accent-color);
  border-bottom-color: var(--accent-color);
}

.tab-btn:hover {
  color: var(--text-color);
}

.alert {
  padding: 1rem;
  margin-bottom: 1.5rem;
  border: 1px solid transparent;
  border-radius: 8px;
}

.alert-warning {
  color: #856404;
  background-color: #fff3cd;
  border-color: #ffeaa7;
}

.alert-danger {
  color: #721c24;
  background-color: #f8d7da;
  border-color: #f5c6cb;
}

.dark-mode .alert-warning {
  color: #ffeaa7;
  background-color: rgba(255, 193, 7, 0.2);
  border-color: rgba(255, 193, 7, 0.4);
}

.dark-mode .alert-danger {
  color: #ff6b6b;
  background-color: rgba(220, 53, 69, 0.2);
  border-color: rgba(220, 53, 69, 0.4);
}

.actuator-selection h5,
.reset-options h5,
.bulk-options h5 {
  color: var(--text-color);
  margin-bottom: 1rem;
}

.actuators-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 0.5rem;
}

.actuator-item {
  padding: 1rem;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.3s ease;
  background: var(--glass-effect);
}

.actuator-item:hover {
  background: var(--card-bg);
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.actuator-item.selected {
  border-color: var(--accent-color);
  background: var(--accent-color);
  color: white;
}

.actuator-info {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 0.5rem;
}

.actuator-icon {
  font-size: 1.5rem;
  width: 32px;
  text-align: center;
}

.actuator-details {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.actuator-name {
  font-weight: 600;
  font-size: 1rem;
}

.actuator-type {
  font-size: 0.875rem;
  opacity: 0.8;
}

.actuator-status {
  font-size: 0.75rem;
  text-transform: uppercase;
  font-weight: 600;
  padding: 0.125rem 0.5rem;
  border-radius: 12px;
  width: fit-content;
}

.status-active {
  background: var(--success-color);
  color: white;
}

.status-idle {
  background: var(--warning-color);
  color: var(--text-color);
}

.status-paused {
  background: var(--primary-color, #007bff);
  color: white;
}

.actuator-settings {
  font-size: 0.8rem;
  opacity: 0.7;
}

.options-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.option-item {
  display: flex;
  align-items: flex-start;
  gap: 1rem;
  padding: 1rem;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.3s ease;
  background: var(--glass-effect);
}

.option-item:hover {
  background: var(--card-bg);
  border-color: var(--accent-color);
}

.form-check-input {
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.125rem;
}

.option-content {
  flex: 1;
}

.option-content strong {
  display: block;
  color: var(--text-color);
  margin-bottom: 0.25rem;
}

.option-content small {
  color: var(--text-color-secondary);
  font-size: 0.875rem;
}

.affected-actuators {
  margin-top: 1.5rem;
}

.affected-actuators h6 {
  color: var(--text-color);
  margin-bottom: 1rem;
}

.actuators-summary {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 0.5rem;
  max-height: 200px;
  overflow-y: auto;
  padding: 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--glass-effect);
}

.summary-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem;
  border-radius: 6px;
  background: var(--card-bg);
  font-size: 0.875rem;
}

.summary-icon {
  width: 20px;
  text-align: center;
}

.badge {
  font-size: 0.7rem;
  padding: 0.125rem 0.5rem;
  border-radius: 12px;
  text-transform: uppercase;
  font-weight: 600;
}

.bg-success {
  background-color: var(--success-color);
  color: white;
}

.bg-warning {
  background-color: var(--warning-color);
  color: var(--text-color);
}

.bg-primary {
  background-color: var(--primary-color, #007bff);
  color: white;
}

.bg-secondary {
  background-color: var(--secondary-color, #6c757d);
  color: white;
}

.modal-footer {
  padding: 1.5rem;
  border-top: 1px solid var(--border-color);
  display: flex;
  gap: 1rem;
  justify-content: flex-end;
}

.btn {
  padding: 0.75rem 1.5rem;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-weight: 500;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
  text-decoration: none;
}

.btn-secondary {
  background: var(--border-color);
  color: var(--text-color);
}

.btn-secondary:hover {
  background: var(--glass-effect);
  transform: translateY(-2px);
}

.btn-danger {
  background: var(--danger-color);
  color: white;
}

.btn-danger:hover:not(:disabled) {
  background: #c82333;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(220, 53, 69, 0.3);
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none !important;
}

/* Dark mode adjustments */
.dark-mode .tab-btn.active {
  color: #0096c7;
  border-bottom-color: #0096c7;
}

.dark-mode .btn-danger {
  background: linear-gradient(135deg, #dc3545 0%, #c82333 100%);
}

.dark-mode .btn-danger:hover:not(:disabled) {
  background: linear-gradient(135deg, #e4606d 0%, #d52a3a 100%);
}

/* Responsive adjustments */
@media (max-width: 768px) {
  .actuators-summary {
    grid-template-columns: 1fr;
  }
  
  .modal-footer {
    flex-direction: column;
  }
  
  .btn {
    width: 100%;
    justify-content: center;
  }
}
</style>