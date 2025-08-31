<template>
  <div class="modal fade" id="waterLevelCalibrationModal" data-bs-backdrop="static" tabindex="-1">
    <div class="modal-dialog">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            <i class="fas fa-water me-2"></i>
            Water Level Calibration
          </h5>
          <button type="button" class="btn-close" @click="closeModal"></button>
        </div>
        <div class="modal-body">
          <!-- Notification Banner -->
          <div v-if="waterLevelCalibration.notification.show" class="notification-banner"
            :class="waterLevelCalibration.notification.type">
            <i :class="waterLevelCalibration.notification.icon"></i>
            {{ waterLevelCalibration.notification.message }}
          </div>

          <div class="calibration-info mb-3">
            <i class="fas fa-info-circle me-2"></i>
            <span>Configure your ultrasonic sensor empty and full readings to calculate water level percentage.</span>
          </div>

          <!-- Current Water Level Readings -->
          <div class="calculation-results mb-4">
            <div class="calculation-header">
              <h6 class="fw-bold">
                <i class="fas fa-broadcast-tower me-2 text-success" title="Live data via WebSocket"></i>
                Live Water Level Readings
                <small class="text-success ms-2">
                  <i class="fas fa-circle pulse-dot" style="font-size: 0.5rem;"></i>
                  LIVE
                </small>
              </h6>
              <button class="btn-refresh" @click="updateWaterLevelReadings" title="Manual refresh (auto-updates via WebSocket)">
                <i class="fas fa-sync-alt"></i>
              </button>
            </div>

            <div class="water-stats">
              <div class="stats-row">
                <div class="stat-item">
                  <div class="stat-label">Sensor Reading</div>
                  <div class="stat-value">{{ (waterLevelCalibration.currentReading || 0).toFixed(2) }} cm</div>
                </div>
                <div class="stat-item">
                  <div class="stat-label">Water Level</div>
                  <div class="stat-value">
                    {{ (waterLevelCalculation.percentage || 0).toFixed(2) }}%
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Sensor Calibration Points -->
          <div class="card mb-3">
            <div class="card-header">
              <h6 class="m-0">Ultrasonic Readings (Distance to Water Surface)</h6>
            </div>
            <div class="card-body">
              <div class="form-group row mb-2">
                <label class="col-sm-4 col-form-label">Empty Tank (0%):</label>
                <div class="col-sm-8">
                  <div class="input-group">
                    <input type="number" v-model="waterLevelCalibration.emptyReading" 
                           class="form-control" 
                           :class="{ 'is-invalid': validationErrors.some(error => error.includes('Empty')) }"
                           min="0" step="0.1">
                    <span class="input-group-text">cm</span>
                  </div>
                  <small class="text-muted">Distance reading when tank is empty (larger value)</small>
                </div>
              </div>
              <div class="form-group row mb-2">
                <label class="col-sm-4 col-form-label">Full Tank (100%):</label>
                <div class="col-sm-8">
                  <div class="input-group">
                    <input type="number" v-model="waterLevelCalibration.fullReading" 
                           class="form-control"
                           :class="{ 'is-invalid': validationErrors.some(error => error.includes('Full')) }"
                           min="0" step="0.1">
                    <span class="input-group-text">cm</span>
                  </div>
                  <small class="text-muted">Distance reading when tank is full (smaller value)</small>
                </div>
              </div>
              
              <!-- Validation Messages -->
              <div v-if="validationErrors.length > 0" class="alert alert-danger mt-3">
                <div class="d-flex align-items-start">
                  <i class="fas fa-exclamation-triangle me-2 mt-1"></i>
                  <div>
                    <strong>Validation Errors:</strong>
                    <ul class="mb-0 mt-1">
                      <li v-for="error in validationErrors" :key="error" class="small">{{ error }}</li>
                    </ul>
                  </div>
                </div>
              </div>
              
              <!-- Validation Warnings -->
              <div v-else-if="hasWarnings" class="alert alert-warning mt-3">
                <div class="d-flex align-items-start">
                  <i class="fas fa-exclamation-circle me-2 mt-1"></i>
                  <div>
                    <strong>Warning:</strong>
                    <div class="small mt-1">
                      <div v-if="(waterLevelCalibration.emptyReading - waterLevelCalibration.fullReading) < 10 && (waterLevelCalibration.emptyReading - waterLevelCalibration.fullReading) > 0">
                        Small range ({{ (waterLevelCalibration.emptyReading - waterLevelCalibration.fullReading).toFixed(1) }}cm) may reduce accuracy
                      </div>
                      <div v-if="waterLevelCalibration.emptyReading > 200 || waterLevelCalibration.fullReading > 200">
                        Large distance readings - verify sensor placement
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              
              <!-- Success Message -->
              <div v-else-if="waterLevelCalibration.emptyReading > 0 && waterLevelCalibration.fullReading > 0" class="alert alert-success mt-3">
                <div class="d-flex align-items-center">
                  <i class="fas fa-check-circle me-2"></i>
                  <div>
                    <strong>Valid Configuration</strong>
                    <div class="small mt-1">
                      Range: {{ (waterLevelCalibration.emptyReading - waterLevelCalibration.fullReading).toFixed(1) }}cm
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-reset" @click="resetWaterLevelCalibration">
            <i class="fas fa-redo me-2"></i>
            Reset
          </button>
          <button class="btn-save" @click="saveWaterLevelCalibration" :disabled="!isValidCalibration || waterLevelCalibration.isCalibrating">
            <i :class="waterLevelCalibration.isCalibrating ? 'fas fa-spinner fa-spin me-2' : 'fas fa-save me-2'"></i>
            {{ waterLevelCalibration.isCalibrating ? 'Saving...' : 'Save' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import axios from 'axios'
import { addSensorUpdateListener, removeSensorUpdateListener } from '../../services/websocket.js'

const API_URL = process.env.VUE_APP_API_URL;

export default {
  name: 'WaterLevelCalibrationModal',
  props: {
    isVisible: {
      type: Boolean,
      default: false
    }
  },
  emits: ['close', 'calibration-saved'],
  setup(props, { emit }) {
    const waterLevelCalibration = ref({
      emptyReading: 0,
      fullReading: 0,
      currentReading: 0,
      isCalibrating: false,
      notification: { show: false, message: '', type: 'success', icon: 'fas fa-check-circle me-2', timeout: null }
    });

    const waterLevelCalculation = ref({
      calculated: false, 
      percentage: 0, 
      rawReading: 0
    });

    // Validation computed properties
    const validationErrors = computed(() => {
      const errors = [];
      const { emptyReading, fullReading } = waterLevelCalibration.value;
      
      // Check if values are numbers
      if (isNaN(parseFloat(emptyReading)) || parseFloat(emptyReading) < 0) {
        errors.push('Empty reading must be a positive number');
      }
      
      if (isNaN(parseFloat(fullReading)) || parseFloat(fullReading) < 0) {
        errors.push('Full reading must be a positive number');
      }
      
      // Check if both values are provided
      if (!emptyReading || emptyReading === 0) {
        errors.push('Empty reading is required');
      }
      
      if (!fullReading || fullReading === 0) {
        errors.push('Full reading is required');
      }
      
      // Check the most important rule: empty > full
      if (parseFloat(emptyReading) <= parseFloat(fullReading)) {
        errors.push('Empty reading must be greater than full reading (ultrasonic sensor measures distance to water surface)');
      }
      
      // Check for reasonable range difference (at least 5cm difference)
      if (parseFloat(emptyReading) - parseFloat(fullReading) < 5) {
        errors.push('Range difference should be at least 5cm for accurate measurements');
      }
      
      // Check for extremely large values (over 500cm seems unreasonable)
      if (parseFloat(emptyReading) > 500 || parseFloat(fullReading) > 500) {
        errors.push('Readings over 500cm seem unreasonable for typical tank sizes');
      }
      
      return errors;
    });

    const isValidCalibration = computed(() => {
      return validationErrors.value.length === 0;
    });

    const hasWarnings = computed(() => {
      const { emptyReading, fullReading } = waterLevelCalibration.value;
      const range = parseFloat(emptyReading) - parseFloat(fullReading);
      
      // Warning for very small range (less than 10cm)
      if (range > 0 && range < 10) return true;
      
      // Warning for very large readings (over 200cm)
      if (parseFloat(emptyReading) > 200 || parseFloat(fullReading) > 200) return true;
      
      return false;
    });    const showNotification = (message, type = 'success') => {
      if (waterLevelCalibration.value.notification.timeout) {
        clearTimeout(waterLevelCalibration.value.notification.timeout);
      }
      waterLevelCalibration.value.notification.show = true;
      waterLevelCalibration.value.notification.message = message;
      waterLevelCalibration.value.notification.type = type;
      waterLevelCalibration.value.notification.icon = type === 'success' ? 'fas fa-check-circle me-2' :
        type === 'error' ? 'fas fa-exclamation-circle me-2' : 'fas fa-info-circle me-2';
      waterLevelCalibration.value.notification.timeout = setTimeout(() => {
        waterLevelCalibration.value.notification.show = false;
      }, 5000);
    };

    const fetchWaterLevelCalibrationData = async () => {
      try {
        waterLevelCalibration.value.isCalibrating = true;
        showNotification('Loading calibration data...', 'info');

        const response = await axios.get(`${API_URL}/sensors/calibration/water-level`);

        if (response.data.success) {
          const { exists, calibration, defaults } = response.data.data;
          const source = exists ? calibration : defaults;

          waterLevelCalibration.value.emptyReading = source.emptyReading;
          waterLevelCalibration.value.fullReading = source.fullReading;

          showNotification(exists ? 'Previous calibration data loaded' : 'No calibration data found. Using default values.', 'info');
        } else {
          showNotification('Failed to load calibration data', 'error');
        }
      } catch (error) {
        showNotification('Error loading calibration data', 'error');
      } finally {
        waterLevelCalibration.value.isCalibrating = false;
      }
    };

    const saveWaterLevelCalibration = async () => {
      if (waterLevelCalibration.value.isCalibrating) return;

      // Check validation before proceeding
      if (!isValidCalibration.value) {
        showNotification(validationErrors.value[0], 'error');
        return;
      }

      try {
        waterLevelCalibration.value.isCalibrating = true;
        const { emptyReading, fullReading } = waterLevelCalibration.value;

        const response = await axios.post(`${API_URL}/sensors/calibrate/water-level`, {
          emptyReading: parseFloat(emptyReading),
          fullReading: parseFloat(fullReading)
        });

        if (response.data.success) {
          showNotification('Water level calibration saved successfully', 'success');
          // Remove the API call that's failing - rely on WebSocket for live updates
          emit('calibration-saved');
        } else {
          showNotification(`Calibration failed: ${response.data.message}`, 'error');
        }
      } catch (error) {
        showNotification('Calibration failed: ' + (error.response?.data?.message || 'Server error'), 'error');
      } finally {
        waterLevelCalibration.value.isCalibrating = false;
      }
    };

    // Helper function to calculate percentage locally when calibration data is available
    const calculateLocalPercentage = (currentReading, emptyReading, fullReading) => {
      if (!emptyReading || !fullReading || emptyReading <= fullReading) {
        return 0;
      }
      
      // Clamp the reading between full and empty
      const clampedReading = Math.max(fullReading, Math.min(emptyReading, currentReading));
      
      // Calculate percentage (inverted because smaller distance = more water)
      const percentage = ((emptyReading - clampedReading) / (emptyReading - fullReading)) * 100;
      
      // Ensure percentage is between 0 and 100
      return Math.max(0, Math.min(100, percentage));
    };

    // WebSocket handler for live sensor updates - matches SensorReadings.vue format
    const handleSensorUpdate = (data) => {
      console.log('WaterLevelCalibrationModal - Received sensor update:', data);
      
      let readings;
      
      // Handle different data formats
      if (data.readings) {
        readings = data.readings;
      } else if (data.waterLevel) {
        readings = { waterLevel: data.waterLevel };
      } else {
        return;
      }
      
      // Process water level data
      if (readings.waterLevel) {
        const waterLevel = readings.waterLevel;
        console.log('WaterLevelCalibrationModal - Processing water level data:', waterLevel);
        
        // Initialize currentValue variable
        let currentValue = 0;
        
        // Update current reading from sensor distance value
        if (waterLevel.value !== undefined) {
          currentValue = parseFloat(waterLevel.value);
          console.log('WaterLevelCalibrationModal - Updating current reading to:', currentValue);
          waterLevelCalibration.value.currentReading = currentValue;
        }
        
        // Update calculated percentage if available from backend
        if (waterLevel.percentage !== undefined) {
          const currentPercentage = parseFloat(waterLevel.percentage);
          console.log('WaterLevelCalibrationModal - Updating percentage from backend:', currentPercentage);
          waterLevelCalculation.value.percentage = currentPercentage;
          waterLevelCalculation.value.calculated = true;
        } else if (waterLevelCalibration.value.emptyReading && waterLevelCalibration.value.fullReading && currentValue > 0) {
          // Calculate percentage locally if calibration data exists and we have a valid reading
          const localPercentage = calculateLocalPercentage(
            currentValue,
            waterLevelCalibration.value.emptyReading,
            waterLevelCalibration.value.fullReading
          );
          console.log('WaterLevelCalibrationModal - Calculating percentage locally:', localPercentage);
          waterLevelCalculation.value.percentage = localPercentage;
          waterLevelCalculation.value.calculated = true;
        }
        
        // Update raw reading for display
        waterLevelCalculation.value.rawReading = waterLevel.value || 0;
        
        console.log('WaterLevelCalibrationModal - Updated values:', {
          currentReading: waterLevelCalibration.value.currentReading,
          percentage: waterLevelCalculation.value.percentage,
          rawReading: waterLevelCalculation.value.rawReading
        });
      }
    };

    const updateWaterLevelReadings = async () => {
      // This function now shows a simple message since we rely on WebSocket for live data
      showNotification('Water level updates automatically via WebSocket connection', 'info');
    };

    const resetWaterLevelCalibration = () => {
      waterLevelCalibration.value = {
        emptyReading: 0,
        fullReading: 0,
        currentReading: 0,
        isCalibrating: false,
        notification: { show: false, message: '', type: 'success', icon: 'fas fa-check-circle me-2', timeout: null }
      };
      waterLevelCalculation.value = { calculated: false, percentage: 0, rawReading: 0 };
      showNotification('Calibration values reset', 'info');
    };

    const closeModal = () => {
      if (!waterLevelCalibration.value.isCalibrating) {
        if (waterLevelCalibration.value.notification.timeout) {
          clearTimeout(waterLevelCalibration.value.notification.timeout);
        }
        waterLevelCalibration.value.notification.show = false;
        emit('close');
      }
    };

    // Setup WebSocket listener on component mount
    onMounted(() => {
      addSensorUpdateListener(handleSensorUpdate);
      fetchWaterLevelCalibrationData();
      // Removed initial API call - rely purely on WebSocket for live data
      showNotification('Waiting for live sensor data via WebSocket...', 'info');
    });

    // Cleanup WebSocket listener on component unmount
    onUnmounted(() => {
      removeSensorUpdateListener(handleSensorUpdate);
    });

    return {
      waterLevelCalibration,
      waterLevelCalculation,
      validationErrors,
      isValidCalibration,
      hasWarnings,
      fetchWaterLevelCalibrationData,
      saveWaterLevelCalibration,
      updateWaterLevelReadings,
      resetWaterLevelCalibration,
      closeModal
    }
  }
}
</script>

<style scoped>
/* === ROOT CSS VARIABLES === */
:root {
  --card-bg: #ffffff;
  --border-color: rgba(0, 0, 0, 0.125);
  --text-color: #333333;
  --text-color-secondary: #6c757d;
  --accent-color: #40916c;
  --success-color: #2ecc71;
  --danger-color: #e74c3c;
  --warning-color: #f39c12;
  --info-color: #3498db;
  --card-header: linear-gradient(135deg, #40916c 0%, #52b788 100%);
  --bg-muted: #f8f9fa;
  --glass-effect: rgba(255, 255, 255, 0.1);
  --text-muted: #6c757d;
  --bg-input: #ffffff;
}

.dark-mode,
[data-theme="dark"],
[data-bs-theme="dark"] {
  --card-bg: #162447;
  --border-color: rgba(255, 255, 255, 0.15);
  --text-color: #ffffff;
  --text-color-secondary: rgba(255, 255, 255, 0.7);
  --accent-color: #0096c7;
  --card-header: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --card-header-dark: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --bg-muted: rgba(22, 36, 71, 0.6);
  --glass-effect: rgba(0, 150, 199, 0.1);
  --text-muted: rgba(255, 255, 255, 0.6);
  --bg-input: rgba(26, 26, 46, 0.7);
}

/* System preference support */
@media (prefers-color-scheme: dark) {
  :root:not(.light-mode) {
    --card-bg: #162447;
    --border-color: rgba(255, 255, 255, 0.15);
    --text-color: #ffffff;
    --text-color-secondary: rgba(255, 255, 255, 0.7);
    --accent-color: #0096c7;
    --card-header: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
    --bg-muted: rgba(22, 36, 71, 0.6);
    --glass-effect: rgba(0, 150, 199, 0.1);
    --text-muted: rgba(255, 255, 255, 0.6);
    --bg-input: rgba(26, 26, 46, 0.7);
  }
}

/* === CORE LAYOUT === */
.modal-content {
  background: var(--card-bg);
  border: none;
  border-radius: 12px;
  box-shadow: 0 10px 20px rgba(0, 0, 0, 0.1);
}

.modal-header {
  background: var(--card-header);
  color: white;
  border-bottom-color: var(--border-color);
  padding: 1rem 1.5rem;
}

.modal-body {
  max-height: 70vh;
  overflow-y: auto;
  padding: 1.5rem;
}

.modal-dialog {
  max-width: 500px;
}

.modal-footer {
  display: flex;
  justify-content: space-between;
  border-top: 1px solid var(--border-color);
  padding: 1rem 1.5rem;
}

/* === BUTTONS === */
.btn-save,
.btn-reset,
.btn-close-modal,
.btn-refresh {
  border: none;
  border-radius: 8px;
  padding: 0.75rem 1.5rem;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  font-weight: 500;
}

.btn-save {
  background: var(--accent-color);
  color: white;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

.btn-save:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 6px 10px rgba(0, 0, 0, 0.15);
  filter: brightness(1.05);
}

.btn-reset,
.btn-close-modal {
  background: var(--bg-muted, #f8f9fa);
  color: var(--text-color-secondary);
  border: 1px solid var(--border-color);
}

.btn-reset:hover:not(:disabled),
.btn-close-modal:hover {
  background: var(--glass-effect);
  color: var(--text-color);
}

.btn-refresh {
  background: transparent;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  width: 32px;
  height: 32px;
  padding: 0;
  color: var(--text-muted, #6c757d);
}

.btn-refresh:hover {
  background: var(--glass-effect);
  color: var(--accent-color);
}

button:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

/* === FORMS === */
.input-group {
  display: flex;
  align-items: center;
}

.input-group .form-control {
  text-align: center;
  padding: 0.375rem;
  border: 1px solid var(--border-color);
  border-radius: 6px 0 0 6px;
  color: var(--text-color);
  background: var(--bg-input);
}

.input-group .form-control:focus {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 3px rgba(64, 145, 108, 0.15);
  outline: none;
}

.input-group .input-group-text {
  padding: 0.375rem 0.5rem;
  background-color: var(--bg-muted, #f8f9fa);
  border: 1px solid var(--border-color);
  border-left: none;
  border-radius: 0 6px 6px 0;
  color: var(--text-color-secondary);
}

.form-group.row {
  margin-bottom: 0.5rem;
}

.col-form-label {
  color: var(--text-color);
  font-weight: 500;
}

/* === VALIDATION STYLES === */
.form-control.is-invalid {
  border-color: var(--danger-color, #e74c3c);
  box-shadow: 0 0 0 2px rgba(231, 76, 60, 0.15);
}

.form-control.is-invalid:focus {
  border-color: var(--danger-color, #e74c3c);
  box-shadow: 0 0 0 3px rgba(231, 76, 60, 0.25);
}

.alert {
  border-radius: 8px;
  border: none;
  font-size: 0.9rem;
}

.alert-danger {
  background-color: rgba(231, 76, 60, 0.1);
  color: var(--danger-color, #e74c3c);
  border-left: 4px solid var(--danger-color, #e74c3c);
}

.alert-warning {
  background-color: rgba(243, 156, 18, 0.1);
  color: var(--warning-color, #f39c12);
  border-left: 4px solid var(--warning-color, #f39c12);
}

.alert-success {
  background-color: rgba(46, 204, 113, 0.1);
  color: var(--success-color, #2ecc71);
  border-left: 4px solid var(--success-color, #2ecc71);
}

.alert ul {
  margin-bottom: 0;
  padding-left: 1.2rem;
}

.alert .small {
  font-size: 0.85rem;
  line-height: 1.3;
}

/* === CALIBRATION === */
.calibration-info {
  padding: 1rem;
  background: var(--bg-muted, #f8f9fa);
  border-radius: 8px;
  font-size: 0.95rem;
  color: var(--text-muted, #6c757d);
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  border: 1px solid var(--border-color);
  margin-bottom: 1rem;
}

.notification-banner {
  padding: 0.75rem 1rem;
  border-radius: 8px;
  margin-bottom: 1rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  animation: slideDown 0.3s ease-out;
}

.notification-banner.success {
  background-color: rgba(46, 204, 113, 0.2);
  border-left: 4px solid var(--success-color);
  color: var(--success-color);
}

.notification-banner.error {
  background-color: rgba(231, 76, 60, 0.2);
  border-left: 4px solid var(--danger-color);
  color: var(--danger-color);
}

.notification-banner.info {
  background-color: rgba(52, 152, 219, 0.2);
  border-left: 4px solid var(--info-color, #3498db);
  color: var(--info-color, #3498db);
}

.notification-banner.warning {
  background-color: rgba(243, 156, 18, 0.2);
  border-left: 4px solid var(--warning-color, #f39c12);
  color: var(--warning-color, #f39c12);
}

/* === WATER LEVEL SPECIFIC STYLES === */
.calculation-results {
  background: var(--bg-muted, #f8f9fa);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
}

.calculation-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.calculation-header h6 {
  color: var(--text-color);
  font-weight: 600;
  margin: 0;
}

.water-stats {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.stats-row {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.stat-item {
  flex: 1;
  text-align: center;
}

.stat-label {
  font-size: 0.875rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.25rem;
}

.stat-value {
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--accent-color);
}

.setting-group {
  margin-bottom: 1rem;
}

.setting-label {
  font-weight: 500;
  color: var(--text-color);
  display: block;
  margin-bottom: 0.5rem;
}

.shape-selector {
  display: flex;
  gap: 0.5rem;
}

.shape-button {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding: 1rem;
  border: 2px solid var(--border-color);
  border-radius: 8px;
  background: var(--card-bg);
  cursor: pointer;
  transition: all 0.2s ease;
}

.shape-button:hover {
  border-color: var(--accent-color);
}

.shape-button.active {
  border-color: var(--accent-color);
  background: var(--glass-effect);
  box-shadow: 0 0 10px rgba(64, 145, 108, 0.2);
}

.shape-button i {
  font-size: 1.5rem;
  color: var(--text-color-secondary);
}

.shape-button.active i {
  color: var(--accent-color);
}

.shape-button span {
  font-size: 0.875rem;
  color: var(--text-color);
  text-align: center;
}

.shape-button.active span {
  color: var(--accent-color);
  font-weight: 500;
}

.card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
}

.card-header {
  background: var(--bg-muted, #f8f9fa);
  border-bottom: 1px solid var(--border-color);
  padding: 0.75rem 1rem;
}

.card-header h6 {
  color: var(--text-color);
  font-weight: 600;
  margin: 0;
}

.card-body {
  padding: 1rem;
  color: var(--text-color);
}

.sensor-position-diagram {
  background: var(--bg-muted, #f8f9fa);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
}

.diagram-container {
  position: relative;
  height: 120px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
}

.diagram-ultrasonic {
  font-size: 1.5rem;
  color: var(--accent-color);
}

.diagram-distance {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: var(--text-color-secondary);
}

.arrow {
  font-size: 1.2rem;
  margin-bottom: 0.25rem;
}

.distance-label {
  font-size: 0.75rem;
}

.diagram-tank {
  width: 80px;
  height: 40px;
  border: 2px solid var(--accent-color);
  border-radius: 4px;
  position: relative;
  background: var(--bg-muted, #f8f9fa);
}

.diagram-water {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 60%;
  background: linear-gradient(180deg, rgba(64, 145, 108, 0.3) 0%, rgba(64, 145, 108, 0.6) 100%);
  border-top: 2px dashed rgba(64, 145, 108, 0.5);
}

small.text-muted {
  color: var(--text-muted) !important;
  font-size: 0.8rem;
}

/* === DARK MODE === */
.dark-mode .modal-content,
.dark-mode .modal-body {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .btn-save {
  background: var(--card-header-dark, linear-gradient(135deg, #0077b6 0%, #0096c7 100%));
}

.dark-mode .btn-reset,
.dark-mode .btn-close-modal {
  background-color: rgba(26, 26, 46, 0.6);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.8);
}

.dark-mode .form-control {
  background-color: rgba(26, 26, 46, 0.7);
  border-color: rgba(255, 255, 255, 0.2);
  color: white;
}

.dark-mode .form-control:focus {
  border-color: #0096c7;
  box-shadow: 0 0 0 3px rgba(0, 150, 199, 0.2);
}

.dark-mode .input-group-text {
  background-color: rgba(26, 26, 46, 0.9);
  border-color: rgba(255, 255, 255, 0.2);
  color: rgba(255, 255, 255, 0.8);
}

.dark-mode .card {
  background-color: rgba(26, 26, 46, 0.4);
  border-color: rgba(255, 255, 255, 0.15);
}

.dark-mode .card-header {
  background-color: rgba(22, 36, 71, 0.8);
  border-color: rgba(255, 255, 255, 0.1);
}

.dark-mode .card-body,
.dark-mode .col-form-label {
  color: rgba(255, 255, 255, 0.9);
}

.dark-mode small.text-muted {
  color: rgba(255, 255, 255, 0.6) !important;
}

.dark-mode .shape-button {
  background: rgba(22, 36, 71, 0.6);
  border-color: rgba(255, 255, 255, 0.15);
}

.dark-mode .shape-button i,
.dark-mode .shape-button span {
  color: rgba(255, 255, 255, 0.8);
}

.dark-mode .shape-button.active {
  background: rgba(0, 119, 182, 0.3);
  border-color: #0096c7;
  box-shadow: 0 0 10px rgba(0, 150, 199, 0.3);
}

.dark-mode .shape-button.active i,
.dark-mode .shape-button.active span {
  color: #90e0ef;
}

.dark-mode .sensor-position-diagram {
  background: rgba(22, 36, 71, 0.4);
  border-color: rgba(255, 255, 255, 0.15);
}

.dark-mode .diagram-ultrasonic {
  color: rgba(255, 255, 255, 0.8);
}

.dark-mode .diagram-distance {
  color: #90e0ef;
}

.dark-mode .diagram-tank {
  border-color: #0096c7;
  background: rgba(26, 26, 46, 0.3);
}

.dark-mode .diagram-water {
  background: linear-gradient(180deg, rgba(0, 119, 182, 0.3) 0%, rgba(0, 150, 199, 0.6) 100%);
  border-top: 2px dashed rgba(144, 224, 239, 0.5);
}

.dark-mode .calculation-results,
.dark-mode .calibration-info {
  background-color: rgba(22, 36, 71, 0.6);
  border: 1px solid rgba(0, 150, 199, 0.3);
  color: rgba(255, 255, 255, 0.9);
}

.dark-mode .calibration-info i {
  color: #90e0ef;
}

.dark-mode .calculation-header h6 {
  color: #90e0ef;
}

.dark-mode .stat-value {
  color: #90e0ef;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Pulse animation for live indicator */
.pulse-dot {
  animation: pulse-live 2s ease-in-out infinite;
}

@keyframes pulse-live {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.4;
    transform: scale(1.2);
  }
}
</style>
