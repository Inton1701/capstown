<template>
  <div v-if="show" class="modal-overlay" @click="handleOverlayClick">
    <div class="modal-content sensor-test-modal" @click.stop>
      <div class="modal-header">
        <h3>
          <i class="fas fa-flask me-2"></i>
          Continuous Sensor Testing
        </h3>
        <button class="close-btn" @click="$emit('close')">&times;</button>
      </div>
      
      <div class="modal-body">
        <!-- Configuration -->
        <div class="config-section">
          <h5>Test Configuration</h5>
          
          <div class="row mb-3">
            <div class="col-md-12">
              <label class="form-label">Update Interval (seconds)</label>
              <input 
                type="number" 
                class="form-control" 
                v-model="updateInterval"
                min="1"
                max="60"
                :disabled="isRunning"
              >
            </div>
          </div>

          <!-- Individual Sensor Configuration -->
          <div class="sensor-config">
            <h6>Sensor Value Ranges</h6>
            <div class="row">
              <div class="col-md-6 mb-3">
                <label class="form-label">pH (0-14)</label>
                <div class="input-group">
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.ph.min"
                    step="0.1"
                    min="0"
                    max="14"
                    :disabled="isRunning"
                    placeholder="Min"
                  >
                  <span class="input-group-text">-</span>
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.ph.max"
                    step="0.1"
                    min="0"
                    max="14"
                    :disabled="isRunning"
                    placeholder="Max"
                  >
                </div>
              </div>
              
              <div class="col-md-6 mb-3">
                <label class="form-label">EC (mS/cm)</label>
                <div class="input-group">
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.ec.min"
                    step="0.1"
                    min="0"
                    :disabled="isRunning"
                    placeholder="Min"
                  >
                  <span class="input-group-text">-</span>
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.ec.max"
                    step="0.1"
                    min="0"
                    :disabled="isRunning"
                    placeholder="Max"
                  >
                </div>
              </div>
              
              <div class="col-md-6 mb-3">
                <label class="form-label">Water Temperature (°C)</label>
                <div class="input-group">
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.waterTemp.min"
                    step="0.1"
                    :disabled="isRunning"
                    placeholder="Min"
                  >
                  <span class="input-group-text">-</span>
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.waterTemp.max"
                    step="0.1"
                    :disabled="isRunning"
                    placeholder="Max"
                  >
                </div>
              </div>
              
              <div class="col-md-6 mb-3">
                <label class="form-label">Air Temperature (°C)</label>
                <div class="input-group">
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.airTemp.min"
                    step="0.1"
                    :disabled="isRunning"
                    placeholder="Min"
                  >
                  <span class="input-group-text">-</span>
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.airTemp.max"
                    step="0.1"
                    :disabled="isRunning"
                    placeholder="Max"
                  >
                </div>
              </div>
              
              <div class="col-md-6 mb-3">
                <label class="form-label">Humidity (%)</label>
                <div class="input-group">
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.humidity.min"
                    step="0.1"
                    min="0"
                    max="100"
                    :disabled="isRunning"
                    placeholder="Min"
                  >
                  <span class="input-group-text">-</span>
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.humidity.max"
                    step="0.1"
                    min="0"
                    max="100"
                    :disabled="isRunning"
                    placeholder="Max"
                  >
                </div>
              </div>
              
              <div class="col-md-6 mb-3">
                <label class="form-label">Water Level (%)</label>
                <div class="input-group">
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.waterLevel.min"
                    step="0.1"
                    min="0"
                    max="100"
                    :disabled="isRunning"
                    placeholder="Min"
                  >
                  <span class="input-group-text">-</span>
                  <input 
                    type="number" 
                    class="form-control" 
                    v-model="sensorRanges.waterLevel.max"
                    step="0.1"
                    min="0"
                    max="100"
                    :disabled="isRunning"
                    placeholder="Max"
                  >
                </div>
              </div>
            </div>
          </div>
          
          <div class="alert alert-info">
            <i class="fas fa-info-circle me-2"></i>
            <strong>Note:</strong> Random sensor values will be generated within each sensor's range and sent to the server every {{ updateInterval }} seconds.
            <div v-if="isRunning" class="mt-2">
              <div class="test-status">
                <div class="status-item">
                  <i class="fas fa-play-circle me-1 text-success"></i>
                  <strong>Testing Active</strong>
                </div>
                <div class="status-item">
                  <i class="fas fa-chart-line me-1"></i>
                  <span>{{ readingCount }} readings generated</span>
                </div>
                <div class="status-item">
                  <i class="fas fa-clock me-1"></i>
                  <span>Duration: {{ formatDuration(testingDuration) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary" @click="$emit('close')">
          <i class="fas fa-times me-2"></i>
          Close
        </button>
        <button 
          class="btn" 
          :class="isRunning ? 'btn-danger' : 'btn-success'"
          @click="toggleTesting"
          :disabled="!isRunning && !isConfigValid"
        >
          <i class="fas me-2" :class="isRunning ? 'fa-stop' : 'fa-play'"></i>
          {{ isRunning ? 'Stop Testing' : 'Start Testing' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import axios from 'axios'

const props = defineProps({
  show: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'success'])

const API_URL = process.env.VUE_APP_API_URL

// Testing state
const isRunning = ref(false)
const readingCount = ref(0)
const updateInterval = ref(5) // seconds
const testingStartTime = ref(null)
const testingDuration = ref(0)

// Individual sensor ranges
const sensorRanges = ref({
  ph: { min: 6.0, max: 8.0 },
  ec: { min: 1.0, max: 3.0 },
  waterTemp: { min: 18.0, max: 26.0 },
  airTemp: { min: 20.0, max: 30.0 },
  humidity: { min: 40.0, max: 80.0 },
  waterLevel: { min: 20.0, max: 100.0 }
})

// Current test values (received from WebSocket)
const currentValues = ref({
  ph: 0,
  ec: 0,
  waterTemp: 0,
  airTemp: 0,
  humidity: 0,
  waterLevel: 0
})

// Timer for duration tracking
let durationInterval = null

// Validation for sensor ranges
const isConfigValid = computed(() => {
  return Object.values(sensorRanges.value).every(range => 
    range.min !== null && range.max !== null && 
    parseFloat(range.max) > parseFloat(range.min)
  )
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

const handleOverlayClick = (e) => {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}

// WebSocket message handler for sensor test updates
const handleSensorTestUpdate = (data) => {
  console.log('Sensor test update received:', data)
  
  switch (data.type) {
    case 'testing_started':
      isRunning.value = true
      readingCount.value = 0
      testingStartTime.value = new Date(data.startTime)
      startDurationTimer()
      window.showToast('Sensor testing started from another device', 'info')
      break
      
    case 'testing_stopped':
      isRunning.value = false
      readingCount.value = data.finalState?.readingCount || readingCount.value
      testingDuration.value = data.finalState?.duration || testingDuration.value
      stopDurationTimer()
      window.showToast('Sensor testing stopped', 'info')
      break
      
    case 'reading_generated':
      readingCount.value = data.readingCount
      if (data.values) {
        currentValues.value = { ...currentValues.value, ...data.values }
      }
      break
      
    case 'config_updated':
      if (data.ranges) {
        sensorRanges.value = { ...sensorRanges.value, ...data.ranges }
      }
      window.showToast('Testing configuration updated', 'info')
      break
  }
}

// Start duration timer
const startDurationTimer = () => {
  if (durationInterval) clearInterval(durationInterval)
  
  durationInterval = setInterval(() => {
    if (testingStartTime.value) {
      testingDuration.value = Math.floor((new Date() - testingStartTime.value) / 1000)
    }
  }, 1000)
}

// Stop duration timer
const stopDurationTimer = () => {
  if (durationInterval) {
    clearInterval(durationInterval)
    durationInterval = null
  }
}

// Check current testing status from backend
const checkTestingStatus = async () => {
  try {
    const response = await apiClient.get('/admin/sensor-testing/status')
    
    if (response.data.success && response.data.data.active) {
      isRunning.value = true
      readingCount.value = response.data.data.readingCount || 0
      
      if (response.data.data.startTime) {
        testingStartTime.value = new Date(response.data.data.startTime)
        startDurationTimer()
      }
      
      if (response.data.data.ranges) {
        sensorRanges.value = { ...sensorRanges.value, ...response.data.data.ranges }
      }
    }
  } catch (error) {
    console.error('Error checking testing status:', error)
  }
}

// Start testing via backend API
const startTesting = async () => {
  if (!isConfigValid.value) {
    window.showToast('Please ensure all sensor ranges have valid min/max values', 'warning')
    return
  }

  try {
    const payload = {
      updateInterval: updateInterval.value,
      ranges: sensorRanges.value
    }

    const response = await apiClient.post('/admin/sensor-testing/start', payload)
    
    if (response.data.success) {
      isRunning.value = true
      readingCount.value = 0
      testingStartTime.value = new Date()
      startDurationTimer()
      window.showToast('Continuous sensor testing started', 'success')
    }
  } catch (error) {
    console.error('Error starting sensor testing:', error)
    
    if (error.response?.status === 401) {
      window.showToast('Authentication required. Please login again.', 'error')
    } else if (error.response?.data?.message) {
      window.showToast(`Error: ${error.response.data.message}`, 'error')
    } else {
      window.showToast('Error starting sensor testing', 'error')
    }
  }
}

// Stop testing via backend API
const stopTesting = async () => {
  try {
    const response = await apiClient.post('/admin/sensor-testing/stop')
    
    if (response.data.success) {
      isRunning.value = false
      stopDurationTimer()
      window.showToast('Sensor testing stopped', 'info')
    }
  } catch (error) {
    console.error('Error stopping sensor testing:', error)
    
    if (error.response?.status === 401) {
      window.showToast('Authentication required. Please login again.', 'error')
    } else if (error.response?.data?.message) {
      window.showToast(`Error: ${error.response.data.message}`, 'error')
    } else {
      window.showToast('Error stopping sensor testing', 'error')
    }
  }
}

// Toggle testing (single button functionality)
const toggleTesting = () => {
  if (isRunning.value) {
    stopTesting()
  } else {
    startTesting()
  }
}

// Format duration for display
const formatDuration = (seconds) => {
  const hours = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  
  if (hours > 0) {
    return `${hours}h ${mins}m ${secs}s`
  } else if (mins > 0) {
    return `${mins}m ${secs}s`
  } else {
    return `${secs}s`
  }
}

// WebSocket setup
let sensorTestUpdateHandler = null

const setupWebSocketListener = () => {
  // Create a bound handler function
  sensorTestUpdateHandler = (event) => {
    handleSensorTestUpdate(event.detail)
  }
  
  // Add event listener
  window.addEventListener('sensor_test_update', sensorTestUpdateHandler)
}

const removeWebSocketListener = () => {
  if (sensorTestUpdateHandler) {
    window.removeEventListener('sensor_test_update', sensorTestUpdateHandler)
    sensorTestUpdateHandler = null
  }
}

// Component lifecycle
onMounted(() => {
  setupWebSocketListener()
  checkTestingStatus()
})

onUnmounted(() => {
  removeWebSocketListener()
  stopDurationTimer()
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

.sensor-test-modal {
  width: 90%;
  max-width: 700px;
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

.config-section {
  margin-bottom: 2rem;
}

.config-section h5 {
  color: var(--text-color);
  margin-bottom: 1rem;
  font-weight: 600;
}

.sensor-config {
  margin-bottom: 1rem;
}

.sensor-config h6 {
  color: var(--text-color);
  margin-bottom: 1rem;
  font-weight: 600;
  font-size: 1rem;
}

.input-group {
  display: flex;
  align-items: stretch;
}

.input-group .form-control {
  border-radius: 6px 0 0 6px;
  border-right: none;
}

.input-group .form-control:last-child {
  border-radius: 0 6px 6px 0;
  border-left: none;
}

.input-group-text {
  background: var(--glass-effect);
  border: 1px solid var(--border-color);
  color: var(--text-color-secondary);
  padding: 0.75rem 0.5rem;
  font-weight: 500;
  border-left: none;
  border-right: none;
}

.form-label {
  color: var(--text-color);
  font-weight: 500;
  margin-bottom: 0.5rem;
}

.form-control {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  border-radius: 6px;
  padding: 0.75rem;
  transition: all 0.3s ease;
}

.form-control:focus {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 0.2rem rgba(64, 145, 108, 0.25);
  outline: none;
}

.form-control:disabled {
  background: var(--glass-effect);
  opacity: 0.7;
  cursor: not-allowed;
}

.alert {
  padding: 0.75rem 1rem;
  margin-bottom: 1rem;
  border: 1px solid transparent;
  border-radius: 6px;
}

.alert-info {
  color: #0c5460;
  background-color: #d1ecf1;
  border-color: #bee5eb;
}

.dark-mode .alert-info {
  color: #9eeaf9;
  background-color: rgba(13, 84, 96, 0.2);
  border-color: #0c5460;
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

.btn-success {
  background: var(--success-color);
  color: white;
}

.btn-success:hover:not(:disabled) {
  background: #28a745;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(40, 167, 69, 0.3);
}

.btn-danger {
  background: var(--danger-color);
  color: white;
}

.btn-danger:hover:not(:disabled) {
  background: #dc3545;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(220, 53, 69, 0.3);
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* Dark mode adjustments */
.dark-mode .form-control {
  background: var(--card-header-dark);
  border-color: #0096c7;
  color: var(--text-color-dark);
}

.dark-mode .form-control:focus {
  border-color: #90e0ef;
  box-shadow: 0 0 0 0.2rem rgba(144, 224, 239, 0.25);
}

.dark-mode .btn-success {
  background: linear-gradient(135deg, #20c997 0%, #17a2b8 100%);
}

.dark-mode .btn-success:hover:not(:disabled) {
  background: linear-gradient(135deg, #1dd1a1 0%, #20c997 100%);
}

.dark-mode .btn-danger {
  background: linear-gradient(135deg, #e74c3c 0%, #c0392b 100%);
}

.dark-mode .btn-danger:hover:not(:disabled) {
  background: linear-gradient(135deg, #ec7063 0%, #e74c3c 100%);
}

.test-status {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  margin-top: 0.5rem;
}

.status-item {
  display: flex;
  align-items: center;
  font-size: 0.9rem;
}

.status-item i {
  margin-right: 0.25rem;
}

.text-success {
  color: #28a745 !important;
}

/* Responsive design */
@media (max-width: 768px) {
  .modal-footer {
    flex-direction: column;
  }
  
  .test-status {
    flex-direction: column;
    gap: 0.5rem;
  }
}
</style>