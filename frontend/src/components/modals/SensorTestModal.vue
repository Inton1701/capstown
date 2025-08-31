<template>
  <div v-if="show" class="modal-overlay" @click="handleOverlayClick">
    <div class="modal-content sensor-test-modal" @click.stop>
      <div class="modal-header">
        <h3>
          <i class="fas fa-flask me-2"></i>
          Sensor Testing Tool
        </h3>
        <button class="close-btn" @click="$emit('close')">&times;</button>
      </div>
      
      <div class="modal-body">
        <div class="test-mode-tabs">
          <button 
            class="tab-btn" 
            :class="{ active: testMode === 'custom' }"
            @click="testMode = 'custom'"
          >
            <i class="fas fa-edit me-2"></i>
            Custom Values
          </button>
          <button 
            class="tab-btn" 
            :class="{ active: testMode === 'random' }"
            @click="testMode = 'random'"
          >
            <i class="fas fa-random me-2"></i>
            Random Generation
          </button>
        </div>

        <!-- Custom Values Mode -->
        <div v-if="testMode === 'custom'" class="custom-mode">
          <div class="readings-header">
            <h5>Sensor Readings</h5>
            <div class="header-actions">
              <button class="btn btn-sm btn-outline-secondary me-2" @click="loadCurrentValues">
                <i class="fas fa-download me-1"></i>
                Load Current
              </button>
              <button class="btn btn-sm btn-outline-primary" @click="addReading">
                <i class="fas fa-plus me-1"></i>
                Add Reading
              </button>
            </div>
          </div>

          <div class="alert alert-info">
            <i class="fas fa-info-circle me-2"></i>
            <strong>Note:</strong> Only sensors with values will be updated. Empty fields will preserve existing sensor values.
          </div>

          <div class="readings-list">
            <div 
              v-for="(reading, index) in customReadings" 
              :key="index"
              class="reading-item"
            >
              <div class="reading-header">
                <span>Reading {{ index + 1 }}</span>
                <button 
                  class="btn btn-sm btn-outline-danger"
                  @click="removeReading(index)"
                  :disabled="customReadings.length === 1"
                >
                  <i class="fas fa-trash"></i>
                </button>
              </div>
              
              <div class="sensor-inputs">
                <div class="row">
                  <div class="col-md-6 mb-3">
                    <label class="form-label">
                      pH
                      <span v-if="reading.ph" class="text-success ms-1">
                        <i class="fas fa-check-circle"></i>
                      </span>
                    </label>
                    <input 
                      type="number" 
                      class="form-control" 
                      v-model="reading.ph"
                      step="0.1"
                      min="0"
                      max="14"
                      placeholder="Leave empty to preserve current value"
                    >
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label">
                      EC (mS/cm)
                      <span v-if="reading.ec" class="text-success ms-1">
                        <i class="fas fa-check-circle"></i>
                      </span>
                    </label>
                    <input 
                      type="number" 
                      class="form-control" 
                      v-model="reading.ec"
                      step="0.1"
                      min="0"
                      placeholder="Leave empty to preserve current value"
                    >
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label">
                      Water Temp (°C)
                      <span v-if="reading.waterTemp" class="text-success ms-1">
                        <i class="fas fa-check-circle"></i>
                      </span>
                    </label>
                    <input 
                      type="number" 
                      class="form-control" 
                      v-model="reading.waterTemp"
                      step="0.1"
                      placeholder="Leave empty to preserve current value"
                    >
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label">
                      Air Temp (°C)
                      <span v-if="reading.airTemp" class="text-success ms-1">
                        <i class="fas fa-check-circle"></i>
                      </span>
                    </label>
                    <input 
                      type="number" 
                      class="form-control" 
                      v-model="reading.airTemp"
                      step="0.1"
                      placeholder="Leave empty to preserve current value"
                    >
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label">
                      Humidity (%)
                      <span v-if="reading.humidity" class="text-success ms-1">
                        <i class="fas fa-check-circle"></i>
                      </span>
                    </label>
                    <input 
                      type="number" 
                      class="form-control" 
                      v-model="reading.humidity"
                      step="0.1"
                      min="0"
                      max="100"
                      placeholder="Leave empty to preserve current value"
                    >
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label">
                      Water Level (%)
                      <span v-if="reading.waterLevel" class="text-success ms-1">
                        <i class="fas fa-check-circle"></i>
                      </span>
                    </label>
                    <input 
                      type="number" 
                      class="form-control" 
                      v-model="reading.waterLevel"
                      step="0.1"
                      min="0"
                      max="100"
                      placeholder="Leave empty to preserve current value"
                    >
                  </div>
                </div>
                
                <!-- Show which sensors will be updated -->
                <div class="sensors-to-update">
                  <small class="text-muted">
                    <strong>Sensors to update:</strong>
                    <span v-if="getSensorsToUpdate(reading).length === 0" class="text-warning">
                      None (all current values will be preserved)
                    </span>
                    <span v-else class="text-success">
                      {{ getSensorsToUpdate(reading).join(', ') }}
                    </span>
                  </small>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Random Generation Mode -->
        <div v-if="testMode === 'random'" class="random-mode">
          <div class="mb-4">
            <label class="form-label">Number of Random Readings</label>
            <input 
              type="number" 
              class="form-control" 
              v-model="randomCount"
              min="1"
              max="100"
              placeholder="10"
            >
            <small class="form-text text-muted">
              Generates complete readings for all sensors within configured limit ranges
            </small>
          </div>
          
          <div class="random-preview">
            <h6>Random Generation Preview:</h6>
            <ul class="preview-list">
              <li>pH: Random values between configured limits</li>
              <li>EC: Random values between configured limits</li>
              <li>Water Temperature: Random values between configured limits</li>
              <li>Air Temperature: Random values between configured limits</li>
              <li>Humidity: Random values between configured limits</li>
              <li>Water Level: Random values between configured limits</li>
            </ul>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary" @click="$emit('close')">
          <i class="fas fa-times me-2"></i>
          Cancel
        </button>
        <button 
          class="btn btn-primary" 
          @click="submitTest"
          :disabled="isSubmitting || (testMode === 'custom' && !hasAnyValues())"
        >
          <i class="fas fa-spinner fa-spin me-2" v-if="isSubmitting"></i>
          <i class="fas fa-flask me-2" v-else></i>
          Run Test
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import axios from 'axios'

const props = defineProps({
  show: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'success'])

const API_URL = process.env.VUE_APP_API_URL

const testMode = ref('custom')
const isSubmitting = ref(false)
const randomCount = ref(10)

const customReadings = ref([
  {
    ph: '',
    ec: '',
    waterTemp: '',
    airTemp: '',
    humidity: '',
    waterLevel: ''
  }
])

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

const addReading = () => {
  customReadings.value.push({
    ph: '',
    ec: '',
    waterTemp: '',
    airTemp: '',
    humidity: '',
    waterLevel: ''
  })
}

const removeReading = (index) => {
  if (customReadings.value.length > 1) {
    customReadings.value.splice(index, 1)
  }
}

const handleOverlayClick = (e) => {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}

// Get list of sensors that will be updated for a reading
const getSensorsToUpdate = (reading) => {
  const sensors = []
  if (reading.ph !== '' && reading.ph !== null && reading.ph !== undefined) sensors.push('pH')
  if (reading.ec !== '' && reading.ec !== null && reading.ec !== undefined) sensors.push('EC')
  if (reading.waterTemp !== '' && reading.waterTemp !== null && reading.waterTemp !== undefined) sensors.push('Water Temp')
  if (reading.airTemp !== '' && reading.airTemp !== null && reading.airTemp !== undefined) sensors.push('Air Temp')
  if (reading.humidity !== '' && reading.humidity !== null && reading.humidity !== undefined) sensors.push('Humidity')
  if (reading.waterLevel !== '' && reading.waterLevel !== null && reading.waterLevel !== undefined) sensors.push('Water Level')
  return sensors
}

// Check if any reading has at least one value
const hasAnyValues = () => {
  return customReadings.value.some(reading => 
    getSensorsToUpdate(reading).length > 0
  )
}

// Load current sensor values
const loadCurrentValues = async () => {
  try {
    const response = await apiClient.get('/readings/latest')
    if (response.data.success && response.data.data && response.data.data.readings) {
      const readings = response.data.data.readings
      
      // Update the first reading with current values
      if (customReadings.value.length > 0) {
        const reading = customReadings.value[0]
        reading.ph = readings.ph?.value || ''
        reading.ec = readings.ec?.value || ''
        reading.waterTemp = readings.waterTemp?.value || ''
        reading.airTemp = readings.airTemp?.value || ''
        reading.humidity = readings.humidity?.value || ''
        reading.waterLevel = readings.waterLevel?.percentage || readings.waterLevel?.value || ''
      }
      
      window.showToast('Current sensor values loaded', 'success')
    } else {
      window.showToast('No current sensor data available', 'warning')
    }
  } catch (error) {
    console.error('Error loading current values:', error)
    window.showToast('Error loading current sensor values', 'error')
  }
}

const submitTest = async () => {
  try {
    isSubmitting.value = true
    
    let payload = {}
    
    if (testMode.value === 'random') {
      payload = {
        generateRandom: true,
        randomCount: parseInt(randomCount.value) || 10
      }
    } else {
      // Filter out readings that have no values
      const validReadings = customReadings.value.filter(reading => {
        return getSensorsToUpdate(reading).length > 0
      })
      
      if (validReadings.length === 0) {
        window.showToast('Please provide at least one sensor value', 'warning')
        return
      }
      
      payload = {
        sensors: validReadings.map(reading => {
          const processedReading = {}
          
          // Only include non-empty values
          Object.keys(reading).forEach(key => {
            const value = reading[key]
            if (value !== '' && value !== null && value !== undefined) {
              processedReading[key] = value
            }
          })
          
          return processedReading
        }),
        preserveExisting: true // Flag to indicate we want to preserve existing values
      }
    }
    
    const response = await apiClient.post('/admin/test-sensors', payload)
    
    if (response.data.success) {
      const message = testMode.value === 'random' 
        ? `Successfully created ${response.data.data.count} random test readings`
        : `Successfully created ${response.data.data.count} test readings with selected sensor values`
      
      window.showToast(message, 'success')
      emit('success', response.data.data)
      emit('close')
    }
    
  } catch (error) {
    console.error('Error submitting sensor test:', error)
    
    if (error.response?.status === 401) {
      window.showToast('Authentication required. Please login again.', 'error')
    } else if (error.response?.status === 403) {
      window.showToast('Admin access required for this action.', 'error')
    } else {
      window.showToast(
        error.response?.data?.message || 'Error running sensor test', 
        'error'
      )
    }
  } finally {
    isSubmitting.value = false
  }
}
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
  max-width: 800px;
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

.test-mode-tabs {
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

.readings-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.header-actions {
  display: flex;
  gap: 0.5rem;
}

.sensors-to-update {
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: var(--glass-effect);
  border-radius: 4px;
  border: 1px solid var(--border-color);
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

.text-success {
  color: var(--success-color) !important;
}

.text-warning {
  color: var(--warning-color) !important;
}

.reading-item {
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
  background: var(--glass-effect);
}

.reading-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  font-weight: 600;
  color: var(--text-color);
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

.form-control::placeholder {
  color: var(--text-color-secondary);
}

.random-preview {
  background: var(--glass-effect);
  border-radius: 8px;
  padding: 1rem;
  border: 1px solid var(--border-color);
}

.random-preview h6 {
  color: var(--text-color);
  margin-bottom: 0.75rem;
}

.preview-list {
  list-style: none;
  padding: 0;
  margin: 0;
}

.preview-list li {
  padding: 0.25rem 0;
  color: var(--text-color-secondary);
  font-size: 0.9rem;
}

.preview-list li::before {
  content: "•";
  color: var(--accent-color);
  margin-right: 0.5rem;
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

.btn-primary {
  background: var(--accent-color);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: #369968;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(64, 145, 108, 0.3);
}

.btn-secondary {
  background: var(--border-color);
  color: var(--text-color);
}

.btn-secondary:hover {
  background: var(--glass-effect);
  transform: translateY(-2px);
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-outline-primary {
  background: transparent;
  border: 1px solid var(--accent-color);
  color: var(--accent-color);
}

.btn-outline-primary:hover {
  background: var(--accent-color);
  color: white;
}

.btn-outline-danger {
  background: transparent;
  border: 1px solid var(--danger-color);
  color: var(--danger-color);
}

.btn-outline-danger:hover:not(:disabled) {
  background: var(--danger-color);
  color: white;
}

.btn-outline-danger:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.form-text {
  font-size: 0.875rem;
  color: var(--text-color-secondary);
  margin-top: 0.25rem;
}

/* Dark mode adjustments */
.dark-mode .tab-btn.active {
  color: #0096c7;
  border-bottom-color: #0096c7;
}

.dark-mode .form-control {
  background: var(--card-header-dark);
  border-color: #0096c7;
  color: var(--text-color-dark);
}

.dark-mode .form-control:focus {
  border-color: #90e0ef;
  box-shadow: 0 0 0 0.2rem rgba(144, 224, 239, 0.25);
}

.dark-mode .btn-primary {
  background: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
}

.dark-mode .btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, #028dd8 0%, #0ab2eb 100%);
}

.dark-mode .btn-outline-primary {
  border-color: #0096c7;
  color: #0096c7;
}

.dark-mode .btn-outline-primary:hover {
  background: #0096c7;
  color: white;
}
</style>