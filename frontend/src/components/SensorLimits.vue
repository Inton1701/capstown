<template>
  <div class="col-md-6">
    <div class="card h-100">
      <div class="card-header d-flex align-items-center justify-content-between">
        <h5 class="mb-0">
          <i class="fas fa-sliders-h me-2"></i>
          Sensor Limits
        </h5>
        <div class="header-info">
          <small class="text-light">
            {{ sensors.filter(s => s.notify).length }}/{{ sensors.length }} notifications enabled
          </small>
        </div>
      </div>
      <div class="card-body">
        <div v-if="isLoading" class="text-center py-3">
          <i class="fas fa-spinner fa-spin me-2"></i>
          Loading sensor limits...
        </div>
        
        <div v-else-if="error" class="alert alert-danger">
          <i class="fas fa-exclamation-triangle me-2"></i>
          {{ error }}
        </div>
        
        <div v-else class="limits-grid">
          <div v-for="sensor in sensors" 
               :key="sensor.name" 
               class="limit-card"
               :class="{ 
                 'warning': isOutOfRange(sensor),
                 'notifications-disabled': !sensor.notify 
               }">
            <div class="limit-header">
              <div class="sensor-info">
                <i :class="[sensor.icon, 'sensor-icon']"></i>
                <div class="sensor-details">
                  <span class="sensor-name">{{ sensor.name }}</span>
                </div>
              </div>
              <div class="notify-switch">
                <button 
                  class="btn-notify" 
                  @click="toggleNotification(sensor)"
                  :title="sensor.notify ? 'Disable notifications' : 'Enable notifications'"
                >
                  <i :class="[
                    'fas',
                    sensor.notify ? 'fa-bell' : 'fa-bell-slash',
                    sensor.notify ? 'active' : ''
                  ]"></i>
                </button>
              </div>
            </div>

            <div class="limit-controls">
              <div class="limit-input">
                <label>Min {{ sensor.unit }}</label>
                <div class="control-group">
                  <input type="number" 
                         v-model="sensor.min" 
                         :step="sensor.step"
                         :readonly="!sensor.isEditing"
                         class="limit-value"
                         @input="validateRange(sensor)">
                </div>
              </div>

              <div class="limit-input">
                <label>Max {{ sensor.unit }}</label>
                <div class="control-group">
                  <input type="number" 
                         v-model="sensor.max" 
                         :step="sensor.step"
                         :readonly="!sensor.isEditing"
                         class="limit-value"
                         @input="validateRange(sensor)">
                </div>
              </div>
            </div>

            <div v-if="isOutOfRange(sensor)" class="validation-warning">
              <i class="fas fa-exclamation-triangle me-1"></i>
              Min value must be less than max value
            </div>

            <div class="edit-controls">
              <button @click="toggleEdit(sensor)" 
                      class="btn-edit"
                      :class="{ 'btn-save': sensor.isEditing }"
                      :disabled="sensor.isEditing && isOutOfRange(sensor)">
                <i :class="sensor.isEditing ? 'fas fa-save' : 'fas fa-edit'"></i>
                {{ sensor.isEditing ? 'Save' : 'Edit' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// ... all JavaScript code remains exactly the same ...
import { ref, onMounted } from 'vue'
import axios from 'axios'

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:3000'

const sensors = ref([])
const isLoading = ref(false)
const error = ref(null)

const fetchSensorLimits = async () => {
  try {
    isLoading.value = true
    error.value = null
    const response = await axios.get(`${API_URL}/readings/sensor-limits`)
    
    if (response.data.success) {
      // Map backend data to frontend format
      sensors.value = response.data.data.map(limit => ({
        name: limit.displayName,
        icon: getSensorIcon(limit.sensorType),
        min: limit.minValue,
        max: limit.maxValue,
        step: getStepValue(limit.sensorType),
        notify: limit.notificationsEnabled,
        isEditing: false,
        sensorType: limit.sensorType,
        unit: limit.unit,
        lastSaved: limit.lastUpdated
      }))
    }
  } catch (err) {
    console.error('Error fetching sensor limits:', err)
    error.value = 'Failed to load sensor limits'
    
    // Use default values if API fails
    sensors.value = getDefaultSensors()
  } finally {
    isLoading.value = false
  }
}

const saveSensorLimits = async (sensor) => {
  try {
    // Validate before saving
    if (isOutOfRange(sensor)) {
      if (typeof window.showToast === 'function') {
        window.showToast('Cannot save: Min value must be less than max value', 'error')
      }
      return false
    }

    const response = await axios.put(`${API_URL}/readings/sensor-limits`, {
      sensorType: sensor.sensorType,
      minValue: parseFloat(sensor.min),
      maxValue: parseFloat(sensor.max),
      notificationsEnabled: sensor.notify
    })
    
    if (response.data.success) {
      sensor.isEditing = false
      sensor.lastSaved = new Date()
      
      if (typeof window.showToast === 'function') {
        const notificationStatus = sensor.notify ? 'with notifications enabled' : 'with notifications disabled'
        window.showToast(`${sensor.name} limits updated successfully ${notificationStatus}`, 'success')
      }
      return true
    }
  } catch (err) {
    console.error('Error saving sensor limits:', err)
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to save sensor limits', 'error')
    }
    return false
  }
}

const toggleEdit = async (sensor) => {
  if (sensor.isEditing) {
    // Save when switching from edit to view mode
    const saved = await saveSensorLimits(sensor)
    if (!saved && isOutOfRange(sensor)) {
      // Keep in edit mode if validation failed
      return
    }
  } else {
    sensor.isEditing = true
  }
}

const toggleNotification = async (sensor) => {
  const previousState = sensor.notify
  sensor.notify = !sensor.notify
  
  // Save the notification change immediately
  try {
    const response = await axios.put(`${API_URL}/readings/sensor-limits`, {
      sensorType: sensor.sensorType,
      minValue: parseFloat(sensor.min),
      maxValue: parseFloat(sensor.max),
      notificationsEnabled: sensor.notify
    })
    
    if (response.data.success) {
      if (typeof window.showToast === 'function') {
        const status = sensor.notify ? 'enabled' : 'disabled'
        window.showToast(`${sensor.name} notifications ${status}`, 'success')
      }
    } else {
      // Revert on failure
      sensor.notify = previousState
      if (typeof window.showToast === 'function') {
        window.showToast('Failed to update notification setting', 'error')
      }
    }
  } catch (err) {
    console.error('Error updating notification setting:', err)
    // Revert on error
    sensor.notify = previousState
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to update notification setting', 'error')
    }
  }
}

const validateRange = (sensor) => {
  // Real-time validation feedback
  sensor.min = parseFloat(sensor.min)
  sensor.max = parseFloat(sensor.max)
}

const isOutOfRange = (sensor) => {
  return parseFloat(sensor.min) >= parseFloat(sensor.max)
}

const getSensorIcon = (sensorType) => {
  const iconMap = {
    ph: 'fas fa-flask',
    ec: 'fas fa-bolt',
    waterLevel: 'fas fa-water',
    airTemp: 'fas fa-temperature-high',
    humidity: 'fas fa-tint',
    waterTemp: 'fas fa-thermometer-half'
  }
  return iconMap[sensorType] || 'fas fa-gauge'
}

const getStepValue = (sensorType) => {
  const stepMap = {
    ph: 0.1,
    ec: 0.1,
    waterLevel: 1,
    airTemp: 1,
    humidity: 1,
    waterTemp: 1
  }
  return stepMap[sensorType] || 1
}

const getDefaultSensors = () => {
  return [
    {
      name: 'pH Levels',
      icon: 'fas fa-flask',
      min: 5.5,
      max: 6.5,
      step: 0.1,
      notify: true,
      isEditing: false,
      sensorType: 'ph',
      unit: 'pH'
    },
    {
      name: 'Electronic Conductivity',
      icon: 'fas fa-bolt',
      min: 1.2,
      max: 2.0,
      step: 0.1,
      notify: true,
      isEditing: false,
      sensorType: 'ec',
      unit: 'mS/cm'
    },
    {
      name: 'Water Level',
      icon: 'fas fa-water',
      min: 30,
      max: 100,
      step: 1,
      notify: true,
      isEditing: false,
      sensorType: 'waterLevel',
      unit: '%'
    },
    {
      name: 'Air Temperature',
      icon: 'fas fa-temperature-high',
      min: 20,
      max: 30,
      step: 1,
      notify: true,
      isEditing: false,
      sensorType: 'airTemp',
      unit: '°C'
    },
    {
      name: 'Humidity',
      icon: 'fas fa-tint',
      min: 50,
      max: 70,
      step: 1,
      notify: true,
      isEditing: false,
      sensorType: 'humidity',
      unit: '%'
    },
    {
      name: 'Water Temperature',
      icon: 'fas fa-thermometer-half',
      min: 20,
      max: 26,
      step: 1,
      notify: true,
      isEditing: false,
      sensorType: 'waterTemp',
      unit: '°C'
    }
  ]
}

onMounted(async () => {
  await fetchSensorLimits()
})
</script>

<style scoped>
/* Updated card header to match AutomationRules */
.card-header {
  padding: 1rem 1.5rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.card-header h5 {
  font-size: 1.25rem;
  font-weight: 600;
  margin: 0;
  display: flex;
  align-items: center;
  color: white;
}

.card-header h5 i {
  color: white;
}

.limits-grid {
  display: grid;
  gap: 1.25rem;
  grid-template-columns: repeat(2, 1fr);
}

.limit-card {
  background: var(--card-bg);
  border-radius: 12px;
  padding: 1.25rem;
  box-shadow: 0 4px 6px -1px var(--glass-effect);
  transition: all 0.3s ease;
  border: 2px solid transparent;
}

.limit-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 12px -2px var(--glass-effect);
}

.limit-card.warning {
  border-color: var(--warning-color);
  animation: pulse 2s infinite;
}

.limit-card.notifications-disabled {
  border-color: var(--text-color-secondary);
  opacity: 0.85;
}

.limit-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 1.25rem;
}

.sensor-info {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  flex: 1;
}

.sensor-icon {
  font-size: 1.5rem;
  width: 32px;
  text-align: center;
  margin-top: 0.25rem;
}

.sensor-details {
  flex: 1;
}

.sensor-name {
  font-weight: 600;
  color: var(--text-color);
  display: block;
  margin-bottom: 0.25rem;
}

.header-info {
  font-size: 0.8rem;
}

.limit-controls {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.5rem;
  margin-bottom: 1rem;
}

.limit-input {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.limit-input label {
  font-size: 0.85rem;
  color: var(--text-color-secondary);
  font-weight: 500;
}

.control-group {
  display: flex;
  width: 100%;
}

.limit-value {
  width: 100%;
  height: 36px;
  text-align: center;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--card-bg);
  color: var(--text-color);
  font-weight: 600;
  transition: all 0.3s ease;
}

.limit-value:read-only {
  background: var(--glass-effect);
  cursor: not-allowed;
}

.limit-value:not(:read-only) {
  background: var(--card-bg);
  cursor: text;
  border-color: var(--accent-color);
}

.limit-value:not(:read-only):focus {
  outline: none;
  border-color: var(--accent-color);
  box-shadow: 0 0 0 2px rgba(0, 123, 255, 0.25);
}

.validation-warning {
  background: rgba(255, 193, 7, 0.1);
  border: 1px solid var(--warning-color);
  border-radius: 6px;
  padding: 0.5rem;
  margin-bottom: 1rem;
  font-size: 0.85rem;
  color: var(--warning-color);
  display: flex;
  align-items: center;
}

.edit-controls {
  display: flex;
  justify-content: flex-end;
  padding-top: 1rem;
  border-top: 1px solid var(--border-color);
}

.btn-edit {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 8px;
  background: var(--card-header);
  color: white;
  font-size: 0.9rem;
  cursor: pointer;
  transition: all 0.3s ease;
}

.btn-edit:hover:not(:disabled) {
  opacity: 0.9;
  transform: translateY(-1px);
}

.btn-edit:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.btn-edit.btn-save {
  background: var(--success-color);
}

.btn-edit.btn-save:disabled {
  background: var(--text-color-secondary);
}

.notify-switch {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}

.btn-notify {
  background: transparent;
  border: 2px solid var(--border-color);
  cursor: pointer;
  padding: 0.5rem;
  font-size: 1.1rem;
  color: var(--text-color-secondary);
  transition: all 0.3s ease;
  border-radius: 8px;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-notify:hover {
  background: var(--glass-effect);
  transform: scale(1.05);
  border-color: var(--accent-color);
}

.btn-notify i.active {
  color: var(--success-color);
}

.btn-notify:hover i.active {
  color: var(--success-color);
}

@keyframes pulse {
  0% { box-shadow: 0 0 0 0 rgba(255, 209, 102, 0.4); }
  70% { box-shadow: 0 0 0 10px rgba(255, 209, 102, 0); }
  100% { box-shadow: 0 0 0 0 rgba(255, 209, 102, 0); }
}

/* Keep 2-column grid at all screen sizes */
@media (max-width: 768px) {
  .limits-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: 1rem;
  }
  
  .limit-card {
    padding: 1rem;
  }
  
  .limit-controls {
    gap: 1rem;
  }
  
  .btn-edit {
    width: 100%;
    justify-content: center;
    font-size: 0.8rem;
    padding: 0.4rem 0.8rem;
  }
  
  .header-info {
    display: none;
  }
  
  .sensor-name {
    font-size: 0.9rem;
  }
  
  .sensor-icon {
    font-size: 1.3rem;
    width: 28px;
  }
  
  .card-header h5 {
    font-size: 1.125rem;
  }
}

@media (max-width: 576px) {
  .limits-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: 0.8rem;
  }
  
  .limit-card {
    padding: 0.8rem;
  }
  
  .limit-header {
    margin-bottom: 1rem;
  }
  
  .sensor-name {
    font-size: 0.8rem;
  }
  
  .sensor-icon {
    font-size: 1.2rem;
    width: 24px;
  }
  
  .btn-notify {
    width: 32px;
    height: 32px;
    font-size: 1rem;
  }
  
  .limit-controls {
    gap: 0.8rem;
  }
  
  .limit-input label {
    font-size: 0.75rem;
  }
  
  .limit-value {
    height: 32px;
    font-size: 0.85rem;
  }
}

@media (max-width: 400px) {
  .limits-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: 0.6rem;
  }
  
  .limit-card {
    padding: 0.6rem;
  }
  
  .sensor-name {
    font-size: 0.75rem;
  }
}
</style>