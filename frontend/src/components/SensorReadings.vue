<template>
  <div class="col-12 col-md-6 mb-4">
    <div class="card h-100 sensor-card">
      <div class="card-header d-flex align-items-center justify-content-between">
        <h5 class="mb-0">
          <i class="fas fa-microchip me-2"></i> 
          Sensor Readings
        </h5>
        <div class="header-actions">
          <span v-if="isLoading" class="loading-indicator">
            <i class="fas fa-spinner fa-spin"></i>
          </span>
          <button 
            class="btn btn-sm btn-outline-secondary"
            @click="showThresholds = true"
            data-bs-toggle="tooltip" 
            title="View Thresholds & Status Info"
          >
            <i class="fas fa-info-circle"></i>
          </button>
          <button 
            class="btn btn-sm btn-outline-secondary"
            @click="updateSensorValues"
            :disabled="isLoading"
            data-bs-toggle="tooltip" 
            title="Refresh"
          >
            <i class="fas fa-sync-alt"></i>
          </button>
        </div>
      </div>
      
      <div class="card-body">
        <div v-if="error" class="alert alert-danger">
          <i class="fas fa-exclamation-triangle me-2"></i>
          {{ error }}
        </div>
        
        <div v-else-if="!sensors.some(s => s.value !== '0.00' && s.value !== '0.0' && s.value !== '0')" class="alert alert-warning">
          <i class="fas fa-exclamation-triangle me-2"></i>
          Sensor module/s appears to be offline. Unable to detect current values. Please check your connections.
        </div>
        
        <div v-else class="sensor-grid">
          <div 
            v-for="sensor in sensors" 
            :key="sensor.name"
            class="sensor-item"
            @click="handleSensorClick(sensor.name)"
            :class="{ 'clickable': isClickableSensor(sensor.name) }"
          >
            <div class="sensor-header">
              <i :class="sensor.icon" class="sensor-icon"></i>
              <span class="sensor-name">{{ sensor.name }}</span>
              <i v-if="isClickableSensor(sensor.name)" class="fas fa-cog calibration-icon"></i>
            </div>
            <div class="sensor-data">
              <div class="sensor-value-container">
                <span 
                  class="sensor-value" 
                  :data-length="sensor.value.toString().length"
                >
                  {{ sensor.value }}
                </span>
                <span class="sensor-unit">{{ sensor.unit }}</span>
              </div>
              <i :class="[statusIcons[sensor.status], `status-${sensor.status}`]"></i>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Compact Thresholds Modal -->
    <div 
      v-if="showThresholds" 
      class="modal-overlay" 
      @click="showThresholds = false"
    >
      <div 
        class="modal-content threshold-modal compact" 
        @click.stop
      >
  <div class="modal-header">
  <h6 class="modal-title">
    <i class="fas fa-chart-line me-1"></i>
    Sensor Status Guide
  </h6>
  <button 
    type="button" 
    class="btn-close" 
    @click="showThresholds = false"
  >
    ×
  </button>
</div>
        <div class="modal-body">
          <!-- Compact Status Legend -->
       
   <div class="status-legend mb-4">
            <h6 class="section-title">
              <i class="fas fa-traffic-light me-2"></i>
              Status Indicators
            </h6>
            <div class="status-items">
              <div class="status-item">
                <i class="fas fa-check-circle status-optimal"></i>
                <div class="status-info">
                  <strong>Optimal</strong>
                  <small>Values are within the set optimal range</small>
                </div>
              </div>
              <div class="status-item">
                <i class="fas fa-exclamation-circle status-warning"></i>
                <div class="status-info">
                  <strong>Warning</strong>
                  <small>Values are outside the set optimal range</small>
                </div>
              </div>
              <div class="status-item">
                <i class="fas fa-times-circle status-critical"></i>
                <div class="status-info">
                  <strong>Critical</strong>
                  <small>Sensor malfunction, values that could harm plants</small>
                </div>
              </div>
            </div>
          </div>

          <!-- Compact Current Thresholds -->
       <!-- In the template, the threshold section remains the same -->
<div class="thresholds-section">
  <h6 class="section-title">
    <i class="fas fa-sliders-h me-1"></i>
    Current Thresholds
  </h6>
  
  <div v-if="loadingThresholds" class="text-center py-2">
    <i class="fas fa-spinner fa-spin me-1"></i>
    Loading...
  </div>

  <div v-else-if="thresholdError" class="alert alert-warning compact-alert">
    <i class="fas fa-exclamation-triangle me-1"></i>
    {{ thresholdError }}
  </div>

  <div v-else class="threshold-grid">
    <div 
      v-for="threshold in sensorThresholds" 
      :key="threshold.sensorType"
      class="threshold-item"
    >
      <div class="threshold-info">
        <div class="threshold-header">
          <i :class="getSensorIconByType(threshold.sensorType)"></i>
          <span class="threshold-name">{{ getSensorDisplayName(threshold.sensorType) }}</span>
        </div>
        <div class="threshold-range">
          {{ threshold.minValue }} - {{ threshold.maxValue }} {{ getSensorUnit(threshold.sensorType) }}
        </div>
      </div>
      <div class="notification-status">
        <i :class="threshold.notificationsEnabled ? 'fas fa-bell' : 'fas fa-bell-slash'"></i>
      </div>
    </div>
  </div>
</div>

          <!-- Compact Calibration Note -->
          <div class="calibration-note">
            <div class="alert alert-info compact-alert">
              <i class="fas fa-info-circle me-1"></i>
              <strong>Tip:</strong> Click pH, EC, or Water Level sensors to calibrate.
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import axios from 'axios';
import { setupWebSocket, addSensorUpdateListener, removeSensorUpdateListener, addTempHumidityUpdateListener, removeTempHumidityUpdateListener } from '../services/websocket';

const API_URL = process.env.VUE_APP_API_URL;
const WS_URL = process.env.VUE_APP_WS_URL || `ws://${window.location.hostname}:5000/ws`;

const sensors = ref([
    { name: 'EC', icon: 'fas fa-bolt', value: '0.00', unit: 'mS/cm', status: 'critical', rawValue: null },
    { name: 'pH', icon: 'fas fa-flask', value: '0.00', unit: 'pH', status: 'critical', rawValue: null },
    { name: 'Water Temp', icon: 'fas fa-thermometer-half', value: '0.00', unit: '°C', status: 'critical', rawValue: null },
    { name: 'Air Temp', icon: 'fas fa-temperature-high', value: '0.00', unit: '°C', status: 'critical', rawValue: null },
    { name: 'Humidity', icon: 'fas fa-tint', value: '0.00', unit: '%', status: 'critical', rawValue: null },
    { name: 'Water Level', icon: 'fas fa-water', value: '0.00', unit: '%', status: 'critical', rawValue: null }
]);

const statusIcons = {
    optimal: 'fas fa-check-circle',
    warning: 'fas fa-exclamation-circle',
    critical: 'fas fa-times-circle'
};

const isLoading = ref(false);
const error = ref(null);
let ws = null;

// Sensor activity tracking
const sensorLastUpdate = ref({
    ec: 0,
    ph: 0,
    waterTemp: 0,
    airTemp: 0,
    humidity: 0,
    waterLevel: 0
});

const SENSOR_TIMEOUT = 10000; // 10 seconds

// Thresholds modal state
const showThresholds = ref(false);
const sensorThresholds = ref([]);
const loadingThresholds = ref(false);
const thresholdError = ref(null);

// Helper functions for threshold display
const getSensorIconByType = (sensorType) => {
    const iconMap = {
        ph: 'fas fa-flask',
        ec: 'fas fa-bolt',
        waterLevel: 'fas fa-water',
        airTemp: 'fas fa-temperature-high',
        humidity: 'fas fa-tint',
        waterTemp: 'fas fa-thermometer-half'
    };
    return iconMap[sensorType] || 'fas fa-gauge';
};

const getSensorDisplayName = (sensorType) => {
    const nameMap = {
        ph: 'pH Levels',
        ec: 'Electrical Conductivity',
        waterLevel: 'Water Level',
        airTemp: 'Air Temperature',
        humidity: 'Humidity',
        waterTemp: 'Water Temperature'
    };
    return nameMap[sensorType] || sensorType;
};

const getSensorUnit = (sensorType) => {
    const unitMap = {
        ph: 'pH',
        ec: 'mS/cm',
        waterLevel: '%',
        airTemp: '°C',
        humidity: '%',
        waterTemp: '°C'
    };
    return unitMap[sensorType] || '';
};

// Fetch sensor thresholds
const fetchSensorThresholds = async () => {
    loadingThresholds.value = true;
    thresholdError.value = null;
    
    try {
        const response = await axios.get(`${API_URL}/readings/sensor-limits`);
        if (response.data.success) {
            sensorThresholds.value = response.data.data;
        } else {
            thresholdError.value = 'Failed to load sensor thresholds';
        }
    } catch (err) {
        thresholdError.value = 'Error loading sensor thresholds';
    } finally {
        loadingThresholds.value = false;
    }
};

// Watch for threshold modal opening
const watchThresholds = () => {
    if (showThresholds.value) {
        fetchSensorThresholds();
    }
};

// Watch threshold modal state
import { watch } from 'vue';
watch(showThresholds, watchThresholds);

// Handle WebSocket sensor updates
const handleSensorUpdate = (data, isInitialData = false) => {
    let readings;
    
    if (data.readings) {
        readings = data.readings;
    } else if (data.airTemp || data.humidity) {
        readings = data;
    } else {
        return;
    }
    
    const now = Date.now();
    
    sensors.value = sensors.value.map(sensor => {
        let newValue = sensor.value; // Keep existing value as default
        let rawValue = sensor.rawValue; // Keep existing raw value
        let reading = null;
        let status = sensor.status; // Keep existing status as default
        
        switch(sensor.name) {
            case 'EC': 
                reading = readings.ec; 
                if (reading && reading.value !== undefined) {
                    // Only update timestamp if this is real-time data, not initial cached data
                    if (!isInitialData) {
                        sensorLastUpdate.value.ec = now;
                    } else {
                        // For initial data, use the actual timestamp if available
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.ec = dataTimestamp;
                    }
                    let parsedValue = parseFloat(reading.value);
                    if (parsedValue > 100) {
                        parsedValue = parsedValue / 1000;
                    }
                    newValue = parsedValue.toFixed(2);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                }
                break;
            case 'pH': 
                reading = readings.ph; 
                if (reading && reading.value !== undefined) {
                    if (!isInitialData) {
                        sensorLastUpdate.value.ph = now;
                    } else {
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.ph = dataTimestamp;
                    }
                    const parsedValue = parseFloat(reading.value);
                    newValue = parsedValue.toFixed(2);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                }
                break;
            case 'Water Temp': 
                reading = readings.waterTemp; 
                if (reading && reading.value !== undefined) {
                    if (!isInitialData) {
                        sensorLastUpdate.value.waterTemp = now;
                    } else {
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.waterTemp = dataTimestamp;
                    }
                    const parsedValue = parseFloat(reading.value);
                    newValue = parsedValue.toFixed(2);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                }
                break;
            case 'Air Temp': 
                reading = readings.airTemp; 
                if (reading && reading.value !== undefined) {
                    if (!isInitialData) {
                        sensorLastUpdate.value.airTemp = now;
                    } else {
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.airTemp = dataTimestamp;
                    }
                    const parsedValue = parseFloat(reading.value);
                    newValue = parsedValue.toFixed(2);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                }
                break;
            case 'Humidity': 
                reading = readings.humidity; 
                if (reading && reading.value !== undefined) {
                    if (!isInitialData) {
                        sensorLastUpdate.value.humidity = now;
                    } else {
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.humidity = dataTimestamp;
                    }
                    const parsedValue = parseFloat(reading.value);
                    newValue = parsedValue.toFixed(2);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                }
                break;
            case 'Water Level': 
                reading = readings.waterLevel;
                if (reading && reading.percentage !== undefined) {
                    if (!isInitialData) {
                        sensorLastUpdate.value.waterLevel = now;
                    } else {
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.waterLevel = dataTimestamp;
                    }
                    const parsedValue = parseFloat(reading.percentage);
                    newValue = parsedValue.toFixed(1);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                } else if (reading && reading.value !== undefined) {
                    if (!isInitialData) {
                        sensorLastUpdate.value.waterLevel = now;
                    } else {
                        const dataTimestamp = reading.timestamp ? new Date(reading.timestamp).getTime() : 0;
                        sensorLastUpdate.value.waterLevel = dataTimestamp;
                    }
                    const parsedValue = parseFloat(reading.value);
                    newValue = parsedValue.toFixed(1);
                    rawValue = parsedValue;
                    status = reading.status || 'critical';
                }
                break;
        }
        
        return {
            ...sensor,
            value: newValue,
            rawValue: rawValue,
            status: status
        };
    });
};

// Check for inactive sensors and reset to 0.00
const checkSensorActivity = () => {
    const now = Date.now();
    const sensorMap = {
        'EC': 'ec',
        'pH': 'ph',
        'Water Temp': 'waterTemp',
        'Air Temp': 'airTemp',
        'Humidity': 'humidity',
        'Water Level': 'waterLevel'
    };
    
    let hasStaleData = false;
    
    sensors.value = sensors.value.map(sensor => {
        const sensorKey = sensorMap[sensor.name];
        const lastUpdate = sensorLastUpdate.value[sensorKey];
        
        // If no timestamp recorded (never received data) or data is older than timeout
        if (!lastUpdate || (now - lastUpdate > SENSOR_TIMEOUT)) {
            hasStaleData = true;
            
            // Special handling for Water Level to maintain percentage display
            const resetValue = sensor.name === 'Water Level' ? '0.0' : '0.00';
            
            return {
                ...sensor,
                value: resetValue,
                rawValue: 0,
                status: 'critical'
            };
        }
        return sensor;
    });
    
    // If we detected stale data, log it for debugging
    if (hasStaleData) {
        console.log('Detected stale sensor data, resetting affected sensors to 0');
    }
};

// Add emit declaration
const emit = defineEmits(['openPhCalibration', 'openEcCalibration', 'openWaterLevelCalibration']);

// Fix the handleSensorClick function to be case-insensitive
function handleSensorClick(sensorType) {
  const sensorLower = sensorType.toLowerCase();
  
  if (sensorLower === 'ph' || sensorLower === 'pH'.toLowerCase()) {
    emit('openPhCalibration');
  } 
  else if (sensorLower === 'ec' || sensorLower === 'EC'.toLowerCase()) {
    emit('openEcCalibration');
  }
  else if (sensorLower === 'water level' || sensorLower === 'waterlevel') {
    emit('openWaterLevelCalibration');
  }
}

// Helper function to determine if a sensor is clickable (can be calibrated)
function isClickableSensor(sensorName) {
  const clickableSensors = ['pH', 'EC', 'Water Level'];
  return clickableSensors.includes(sensorName);
}

// Initial data fetch function
const fetchInitialData = async () => {
    try {
        const response = await axios.get(`${API_URL}/readings/latest`);
        if (response.data.success && response.data.data) {
            // Pass true to indicate this is initial cached data, not real-time
            handleSensorUpdate({ readings: response.data.data.readings }, true);
        }
    } catch (error) {
        console.error('Error fetching initial sensor data:', error);
    }
};

onMounted(async () => {
    // Fetch initial data
    await fetchInitialData();
    
    // Immediately check sensor activity after loading initial data
    // This will reset stale values to 0 if they're older than the timeout
    setTimeout(() => {
        checkSensorActivity();
    }, 100);
    
    // Set up WebSocket connection
    ws = setupWebSocket(WS_URL);
    
    // Listen for sensor updates
    addSensorUpdateListener(handleSensorUpdate);
    addTempHumidityUpdateListener(handleSensorUpdate);
    
    // Check sensor activity every 5 seconds
    const activityInterval = setInterval(checkSensorActivity, 5000);
    
    // Store interval for cleanup
    ws.activityInterval = activityInterval;
});

onUnmounted(() => {
    // Clean up WebSocket connection
    if (ws) {
        if (ws.activityInterval) {
            clearInterval(ws.activityInterval);
        }
        ws.close();
        ws = null;
    }
    
    // Remove event listeners
    removeSensorUpdateListener(handleSensorUpdate);
    removeTempHumidityUpdateListener(handleSensorUpdate);
});
</script>

<style scoped>
.loading-indicator {
  color: var(--accent-color);
}

/* --- SENSOR GRID LAYOUT --- */
.sensor-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1.5rem;
  padding: 0.5rem;
  max-width: 1200px;
  margin: 0 auto;
}

.sensor-item {
  background: var(--card-bg);
  border-radius: 12px;
  padding: 1rem;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;
  min-width: 0;
  overflow: hidden;
  width: 100%;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.sensor-item:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}

/* --- SENSOR ITEM CONTENT --- */
.sensor-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  position: relative;
}

.sensor-header i {
  font-size: 1.25rem;
}

.sensor-name {
  font-size: 1rem;
  font-weight: 500;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: calc(100% - 2rem);
}

.sensor-data {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  flex-grow: 1;
}

.sensor-value-container {
  display: flex;
  align-items: baseline;
  gap: 0.35rem;
  flex: 1;
  min-height: 3.5rem;
}

.sensor-value {
  font-size: 2.5rem;
  font-weight: 700;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.1;
  letter-spacing: -0.02em;
  transition: font-size 0.3s ease;
}

.sensor-unit {
  font-size: 1rem;
  color: var(--text-color-secondary);
  white-space: nowrap;
  margin-left: 0.25rem;
  font-weight: 500;
  align-self: flex-start;
  margin-top: 0.75rem;
}

/* --- STATUS COLORS --- */
.status-optimal {
  color: var(--success-color);
}

.status-warning {
  color: var(--warning-color);
}

.status-critical {
  color: var(--danger-color);
}

/* --- ANIMATIONS --- */
.icon-animate {
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0% { opacity: 1; }
  50% { opacity: 0.6; }
  100% { opacity: 1; }
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* --- CLICKABLE SENSOR STYLES --- */
.clickable {
  cursor: pointer;
  position: relative;
  border: 1px solid transparent;
  transition: all 0.2s ease;
}

.clickable:hover {
  border-color: var(--accent-color);
  background-color: rgba(0, 123, 255, 0.05);
}

.calibration-icon {
  position: absolute;
  right: 0;
  top: 0;
  font-size: 0.85rem;
  color: var(--text-muted);
  opacity: 0.7;
}

.clickable:hover .calibration-icon {
  color: var(--accent-color);
  opacity: 1;
  animation: spin 2s infinite linear;
}

/* --- COMPACT MODAL STYLES --- */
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
  z-index: 1050;
  padding: 0.5rem;
}

.modal-content.compact {
  background: var(--card-bg);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  max-width: 600px;
  width: 100%;
  max-height: 85vh;
  overflow-y: auto;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--border-color);
}

.modal-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-color);
}

.btn-close {
  background: none;
  border: none;
  color: white;
  font-size: 2rem;
  cursor: pointer;
  padding: 0.125rem 0.25rem;
  border-radius: 4px;
  font-weight: 700;
  line-height: 1;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
}


.modal-body {
  padding: 1rem;
}

.section-title {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--text-color);
  margin-bottom: 0.5rem;
  display: flex;
  align-items: center;
}

/* --- COMPACT STATUS LEGEND STYLES --- */
.status-legend {
  margin-bottom: 1rem;
}

.status-items {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem;
  background: var(--hover-bg);
  border-radius: 6px;
}

.status-item i {
  font-size: 1.25rem;
  flex-shrink: 0;
}

.status-info {
  display: flex;
  flex-direction: column;
}

.status-info strong {
  color: var(--text-color);
  font-size: 0.875rem;
  margin-bottom: 0.125rem;
}

.status-info small {
  color: var(--text-color-secondary);
  font-size: 0.75rem;
  line-height: 1.3;
}

/* --- COMPACT THRESHOLD STYLES --- */
.thresholds-section {
  margin-bottom: 1rem;
}

.threshold-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
}

.threshold-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem;
  background: var(--hover-bg);
  border-radius: 6px;
  border: 1px solid var(--border-color);
}

.threshold-info {
  flex: 1;
  min-width: 0; /* Allow text truncation */
}

.threshold-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
}

.threshold-header i {
  font-size: 1rem;
  color: var(--accent-color);
  flex-shrink: 0;
}

.threshold-name {
  font-weight: 600;
  color: var(--text-color);
  font-size: 0.8rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.threshold-range {
  color: var(--text-color);
  font-weight: 500;
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.notification-status {
  flex-shrink: 0;
  margin-left: 0.5rem;
}

.notification-status i {
  font-size: 0.9rem;
  color: var(--text-color-secondary);
}

/* --- COMPACT ALERTS --- */
.compact-alert {
  padding: 0.5rem 0.75rem;
  margin-bottom: 0;
  font-size: 0.85rem;
  border-radius: 6px;
}

.calibration-note {
  margin-top: 0.5rem;
}

/* --- HEADER ACTIONS --- */
.sensor-card {
  transition: all 0.3s ease;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.header-actions .btn {
  padding: 0.25rem 0.5rem;
  color: white;
  border-color: rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.1);
  transition: all 0.2s ease;
}

.header-actions .btn:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.5);
}

.header-actions .btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.loading-indicator {
  color: rgba(255, 255, 255, 0.8);
}

.card-header {
  padding: 1rem 1.5rem;
}

.card-header h5 {
  font-size: 1.25rem;
  font-weight: 600;
  margin: 0;
  display: flex;
  align-items: center;
}

/* Remove the pulsing animation from header icons */
.card-header .fas:not(.fa-spinner) {
  animation: none;
}

/* --- RESPONSIVE ADJUSTMENTS --- */
@media (max-width: 1200px) {
  .sensor-grid {
    gap: 1rem;
  }
  
  .sensor-item {
    padding: 1.25rem;
  }
  
  .sensor-value {
    font-size: 2.25rem;
  }
}

@media (max-width: 768px) {
  .card-header h5 {
    font-size: 1.125rem;
  }
  
  .sensor-grid {
    gap: 0.75rem;
  }
  
  .sensor-header i {
    font-size: 1rem;
  }
  
  .sensor-name {
    font-size: 0.875rem;
  }
  
  .sensor-value-container {
    min-height: 3rem;
  }
  
  .sensor-value {
    font-size: 2rem;
  }
  
  .sensor-unit {
    font-size: 0.875rem;
    margin-top: 0.5rem;
  }

  .modal-content.compact {
    margin: 0.25rem;
    max-height: 95vh;
  }

  .modal-header,
  .modal-body {
    padding: 0.75rem;
  }

  .threshold-item {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
  }

  .notification-status {
    align-self: flex-end;
    margin-left: 0;
  }
}

@media (max-width: 576px) {
  .sensor-grid {
    gap: 0.5rem;
  }
  
  .sensor-item {
    padding: 0.875rem;
  }
  
  .sensor-name {
    font-size: 0.75rem;
  }
  
  .sensor-value-container {
    min-height: 2.5rem;
  }
  
  .sensor-value {
    font-size: 1.75rem;
  }
  
  .sensor-unit {
    font-size: 0.75rem;
    margin-top: 0.375rem;
  }

  .header-actions .btn {
    padding: 0.125rem 0.375rem;
  }

  .modal-header,
  .modal-body {
    padding: 0.5rem;
  }

  .section-title {
    font-size: 0.9rem;
  }

  .status-items,
  .threshold-list {
    gap: 0.375rem;
  }
}

/* --- DARK MODE ADJUSTMENTS --- */
:deep(.dark-mode) .sensor-item {
  background: var(--card-bg-dark);
}

:deep(.dark-mode) .modal-content {
  background: var(--card-bg-dark);
}

:deep(.dark-mode) .threshold-item {
  background: var(--hover-bg-dark);
  border-color: var(--border-color-dark);
}
</style>