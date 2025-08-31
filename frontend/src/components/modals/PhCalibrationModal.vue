<template>
  <div class="modal fade" id="phCalibrationModal" data-bs-backdrop="static" tabindex="-1">
    <div class="modal-dialog">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            <i class="fas fa-vial me-2"></i>
            pH Sensor Calibration
          </h5>
          <button type="button" class="btn-close" @click="closeModal"></button>
        </div>
        <div class="modal-body">
          <!-- Notification Banner -->
          <div v-if="phCalibration.notification.show" class="notification-banner"
            :class="phCalibration.notification.type">
            <i :class="phCalibration.notification.icon"></i>
            {{ phCalibration.notification.message }}
          </div>

          <!-- Calibration Info -->
          <div class="calibration-info mb-3">
            <i class="fas fa-info-circle me-2"></i>
            <div>
              <strong>Calibration Steps:</strong>
              <ol class="mb-0 mt-1">
                <li>Enter the pH value for each buffer solution (4.0, 7.0, 10.0)</li>
                <li>Dip the probe in the corresponding buffer solution</li>
                <li>Wait for the reading to stabilize</li>
                <li>Click the "Calibrate" button for that point</li>
                <li>Repeat for all three points</li>
              </ol>
            </div>
          </div>

          <!-- Calibration Status -->
          <div v-if="phCalibration.curve.available" class="calibration-status mb-3">
            <div v-if="phCalibration.lastUpdated" class="last-updated">
              <small>Last calibrated: {{ formatDateTime(phCalibration.lastUpdated) }}</small>
            </div>
          </div>

          <!-- Current Sensor Reading -->
          <div class="current-reading mb-3">
            <div class="alert alert-info">
              <i class="fas fa-tachometer-alt me-2"></i>
              <strong>Current pH Reading:</strong> 
              <span class="reading-value">{{ phCalibration.currentReading || 'N/A' }}</span>
              <small class="text-muted ms-2">(Live sensor value)</small>
            </div>
          </div>

          <!-- Calibration Points -->
          <div class="calibration-steps">
            <div v-for="(point, index) in phCalibration.points" :key="index" 
                 class="calibration-point" 
                 :class="{ 'active': phCalibration.currentPoint === index, 'completed': point.calibrated }">
              <div class="point-header">
                <div class="point-label">{{ point.label }}</div>
                <div class="point-status">{{ getPhPointStatus(index) }}</div>
              </div>

              <div class="point-content">
                <div class="point-description">
                  <i class="fas fa-vial me-2"></i>
                  Dip the probe in {{ point.label }} buffer solution
                </div>

                <div class="value-editor">
                  <div class="input-group mb-2">
                   <input 
                    type="number" 
                    class="form-control" 
                    :value="point.value.toFixed(2)"  
                    @input="updatePointValue(index, $event.target.value)"
                    step="0.01"  
                    min="0" 
                    max="14"
                    :disabled="point.isCalibrating || phCalibration.isCalibrating" 
                    placeholder="Enter pH value (0.0 - 14.0)">
                    <span class="input-group-text">pH</span>
                  </div>
                  <div v-if="point.voltage" class="sensor-info">
                    <small class="text-info">Current Voltage: {{ point.voltage.toFixed(3) }}V</small>
                  </div>
                  <div v-else class="sensor-info">
                    <small class="text-muted">Voltage reading will be captured during calibration</small>
                  </div>

                  <!-- Progress indicator for active calibration -->
                  <div v-if="point.isCalibrating" class="calibration-progress mt-2">
                    <div class="progress-info mb-1">
                      <small>Elapsed: {{ point.elapsedTime || 0 }}s (max 300s)</small>
                    </div>
                    <div class="progress">
                      <div class="progress-bar" role="progressbar" 
                           :style="{ width: `${Math.min((point.elapsedTime || 0) / 300 * 100, 100)}%` }">
                      </div>
                    </div>
                  </div>
                </div>

                <div class="action-buttons">
  <button class="btn-calibrate" 
          :disabled="(phCalibration.isCalibrating && phCalibration.currentPoint !== index) || (point.isCalibrating && point.phase === 'calibrating')"
          @click="startPhCalibration(index)">
    <i class="fas" :class="{
      'fa-clock': point.phase === 'stabilizing',
      'fa-vial': point.phase === 'calibrating',
      'fa-spinner fa-spin': point.isCalibrating && !point.phase,
      'fa-vial': !point.isCalibrating
    }"></i>
    {{ getPhButtonText(index) }}  
  </button>

                  <button v-if="point.calibrated" class="btn-reset" 
                          :disabled="phCalibration.isCalibrating"
                          @click="resetPhCalibrationPoint(index)">
                    <i class="fas fa-undo"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-reset" @click="resetAllPhCalibration" :disabled="phCalibration.isCalibrating">
            <i class="fas fa-redo me-2"></i>
            Reset All
          </button>
          <button class="btn-close-modal" @click="closeModal">
            <i class="fas fa-times me-2"></i>
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, onMounted, onUnmounted } from 'vue'
import axios from 'axios'
import { addSensorUpdateListener, removeSensorUpdateListener } from '../../services/websocket.js'

const API_URL = process.env.VUE_APP_API_URL;

export default {
  name: 'PhCalibrationModal',
  props: {
    isVisible: {
      type: Boolean,
      default: false
    }
  },
  emits: ['close', 'calibration-saved'],
  setup(props, { emit }) {
    const phCalibration = ref({
        points: [
      { 
        label: 'Low (Acid)', 
        value: 4.00, 
        raw_adc: null, 
        calibrated: false, 
        isCalibrating: false, 
        phase: null,
        startTime: 0, 
        elapsedTime: 0, 
        currentReading: null 
      },
      { 
        label: 'Mid (Neutral)', 
        value: 7.00, 
        raw_adc: null, 
        calibrated: false, 
        isCalibrating: false, 
        phase: null,
        startTime: 0, 
        elapsedTime: 0, 
        currentReading: null 
      },
      { 
        label: 'High (Base)', 
        value: 10.00, 
        raw_adc: null, 
        calibrated: false, 
        isCalibrating: false, 
        phase: null,
        startTime: 0, 
        elapsedTime: 0, 
        currentReading: null 
      }
    ],
      currentPoint: -1, isCalibrating: false, isCalibrated: false, lastUpdated: null,
      currentReading: null,
      curve: { available: false },
      notification: { show: false, message: '', type: 'success', icon: 'fas fa-check-circle me-2', timeout: null }
    });

    const formatDateTime = (date) => {
      if (!date) return 'Never';
      const dateObj = typeof date === 'string' ? new Date(date) : date;
      return dateObj.toLocaleString('en-US', {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    };


    const updatePointValue = (index, value) => {
      const numValue = parseFloat(value);
      if (!isNaN(numValue) && numValue >= 0 && numValue <= 14) {
        phCalibration.value.points[index].value = numValue;
      }
    };
    const showNotification = (message, type = 'success') => {
      if (phCalibration.value.notification.timeout) {
        clearTimeout(phCalibration.value.notification.timeout);
      }
      phCalibration.value.notification.show = true;
      phCalibration.value.notification.message = message;
      phCalibration.value.notification.type = type;
      phCalibration.value.notification.icon = type === 'success' ? 'fas fa-check-circle me-2' :
        type === 'error' ? 'fas fa-exclamation-circle me-2' : 'fas fa-info-circle me-2';
      phCalibration.value.notification.timeout = setTimeout(() => {
        phCalibration.value.notification.show = false;
      }, 5000);
    };

    const getPhButtonText = (index) => {
      const point = phCalibration.value.points[index];
      
      if (point.isCalibrating) {
        if (point.phase === 'stabilizing') {
          return 'Stabilizing...';
        } else if (point.phase === 'calibrating') {
          return 'Calibrating...';
        } else {
          return 'Cancel';
        }
      }
      
      if (point.calibrated) {
        return 'Recalibrate';
      }
      
      return `Calibrate ${point.label}`;
    };

    const getPhPointStatus = (index) => {
      const point = phCalibration.value.points[index];
      if (point.isCalibrating) {
        if (point.phase === 'stabilizing') {
          return 'Stabilizing...';
        } else if (point.phase === 'calibrating') {
          return 'Calibrating...';
        }
        return 'Processing...';
      }
      if (point.calibrated) return 'Calibrated';
      return 'Not Calibrated';
    };

    const isValidCalibrationPoint = (point) => point.value >= 0 && point.value <= 14;

    const fetchPhCalibrationData = async () => {
      try {
        showNotification('Loading calibration data...', 'info');
        const response = await axios.get(`${API_URL}/sensors/calibration/ph`);
        if (response.data.success) {
          const { exists, isCalibrated, calibrationPoints, lastUpdated } = response.data.data;
          if (exists) {
            phCalibration.value.isCalibrated = isCalibrated;
            phCalibration.value.lastUpdated = new Date(lastUpdated);
            phCalibration.value.curve = { available: true };

            ['low', 'mid', 'high'].forEach((type, index) => {
              const point = calibrationPoints[type];
              if (point.calibrated) {
                phCalibration.value.points[index].value = point.ph_value;
                phCalibration.value.points[index].raw_adc = point.raw_adc;
                phCalibration.value.points[index].calibrated = true;
                // Reset calibration state for this point
                phCalibration.value.points[index].isCalibrating = false;
                phCalibration.value.points[index].phase = null;
              }
            });
            showNotification('Previous calibration data loaded', 'info');
          } else {
            resetPhCalibrationPoints();
            showNotification('No calibration data found. Starting with default values.', 'info');
          }
        } else {
          showNotification('Failed to load calibration data', 'error');
        }
      } catch (error) {
        showNotification('Error loading calibration data', 'error');
      }
    };


 const startPhCalibration = async (pointIndex) => {
      const point = phCalibration.value.points[pointIndex];

      // Handle cancellation during stabilization phase
      if (point.isCalibrating) {
        point.isCalibrating = false;
        point.phase = null;
        point.elapsedTime = 0;
        point.startTime = 0;
        phCalibration.value.isCalibrating = false;
        phCalibration.value.currentPoint = -1;
        showNotification('Calibration cancelled', 'info');
        return;
      }

      if (!isValidCalibrationPoint(point)) {
        showNotification('Please enter a valid pH value (0-14)', 'error');
        return;
      }

      phCalibration.value.isCalibrating = true;
      phCalibration.value.currentPoint = pointIndex;
      point.isCalibrating = true;
      point.phase = 'calibrating';
      point.startTime = Date.now();
      point.elapsedTime = 0;

      // Start elapsed time tracking
      const elapsedInterval = setInterval(() => {
        if (point.isCalibrating) {
          point.elapsedTime = Math.floor((Date.now() - point.startTime) / 1000);
        } else {
          clearInterval(elapsedInterval);
        }
      }, 1000);

      try {
        const pointType = pointIndex === 0 ? 'low' : pointIndex === 1 ? 'mid' : 'high';
        
        showNotification(`Starting ${point.label} calibration...`, 'info');

        // Start calibration request to ESP32
  const response = await axios.post(`${API_URL}/sensors/calibrate/ph/request`, {
          point: pointType,
          ph_value: point.value
        });

        if (response.data.success) {
          // Now monitor the ESP32 calibration process
          const calibrationId = response.data.calibrationId;
          showNotification(`Calibration request sent to ESP32. Please wait for sensor stabilization...`, 'info');
          point.phase = 'stabilizing';
          
          // Set up polling to check calibration status
          const pollInterval = setInterval(async () => {
            try {
              const statusResponse = await axios.get(`${API_URL}/sensors/calibration/ph/status/point/${pointType}`);
              
              if (statusResponse.data.success) {
                const status = statusResponse.data.status;
                
                if (status === 'stabilizing') {
                  point.phase = 'stabilizing';
                } else if (status === 'active' || status === 'pending') {
                  point.phase = 'calibrating';
                } else if (status === 'completed' || status === 'success') {
                  clearInterval(pollInterval);
                  clearInterval(elapsedInterval);
                  
                  point.calibrated = true;
                  point.phase = null;
                  point.isCalibrating = false;
                  point.elapsedTime = 0;
                  point.startTime = 0;
                  
                  phCalibration.value.isCalibrated = checkOverallCalibrationStatus();
                  phCalibration.value.lastUpdated = new Date();
                  phCalibration.value.curve.available = true;
                  
                  showNotification(`${point.label} calibration completed successfully!`, 'success');
                  await fetchPhCalibrationData();
                  
                  phCalibration.value.isCalibrating = false;
                  phCalibration.value.currentPoint = -1;
                } else if (status === 'failed' || status === 'error') {
                  clearInterval(pollInterval);
                  clearInterval(elapsedInterval);
                  throw new Error(statusResponse.data.message || 'Calibration failed');
                }
              }
            } catch (pollError) {
              clearInterval(pollInterval);
              clearInterval(elapsedInterval);
              throw pollError;
            }
          }, 2000); // Check every 2 seconds
          
          // Set timeout to prevent infinite polling
          setTimeout(() => {
            clearInterval(pollInterval);
            clearInterval(elapsedInterval);
            if (point.isCalibrating) {
              point.isCalibrating = false;
              point.phase = null;
              point.elapsedTime = 0;
              point.startTime = 0;
              phCalibration.value.isCalibrating = false;
              showNotification('Calibration timeout. Please try again.', 'error');
            }
          }, 180000); // 3 minute timeout
        } else {
          throw new Error(response.data.message || 'Calibration failed');
        }

      } catch (error) {
        clearInterval(elapsedInterval);
        showNotification('Calibration failed: ' + (error.response?.data?.message || error.message || 'Server error'), 'error');
        point.isCalibrating = false;
        point.phase = null;
        point.elapsedTime = 0;
        point.startTime = 0;
        phCalibration.value.isCalibrating = false;
        phCalibration.value.currentPoint = -1;
      }
    };


    // Helper function to check overall calibration status
    const checkOverallCalibrationStatus = () => {
      const calibratedCount = phCalibration.value.points.filter(p => p.calibrated).length;
      return calibratedCount >= 2; // Need at least 2 points for calibration
    };

    const resetPhCalibrationPoint = (index) => {
      if (phCalibration.value.isCalibrating) return;
      const point = phCalibration.value.points[index];
      const pointType = index === 0 ? 'low' : index === 1 ? 'mid' : 'high';

      axios.post(`${API_URL}/sensors/calibration/ph/reset`, { point: pointType })
        .then(response => {
          if (response.data.success) {
            point.calibrated = false;
            point.raw_adc = null;
            point.isCalibrating = false;
            point.phase = null;
            
            // Update overall calibration status
            phCalibration.value.isCalibrated = checkOverallCalibrationStatus();
            
            showNotification(`${point.label} calibration point reset`, 'info');
          } else {
            showNotification('Failed to reset calibration point', 'error');
          }
        })
        .catch(error => {
          showNotification('Error resetting calibration point', 'error');
        });
    };

    const resetAllPhCalibration = () => {
      if (phCalibration.value.isCalibrating) return;
      axios.post(`${API_URL}/sensors/calibration/ph/reset`)
        .then(response => {
          if (response.data.success) {
            resetPhCalibrationPoints();
            showNotification('All pH calibration points reset', 'info');
          } else {
            showNotification('Failed to reset calibration', 'error');
          }
        })
        .catch(error => {
          showNotification('Error resetting calibration', 'error');
        });
    };

    const resetPhCalibrationPoints = () => {
      const defaultValues = [4.00, 7.00, 10.00];
      phCalibration.value.points.forEach((point, index) => {
        point.value = defaultValues[index];
        point.raw_adc = null;
        point.calibrated = false;
        point.isCalibrating = false;
        point.phase = null;
      });
      phCalibration.value.isCalibrated = false;
      phCalibration.value.curve.available = false;
      phCalibration.value.isCalibrating = false;
      phCalibration.value.currentPoint = -1;
    };

    const closeModal = () => {
      if (!phCalibration.value.isCalibrating) {
        if (phCalibration.value.notification.timeout) {
          clearTimeout(phCalibration.value.notification.timeout);
        }
        phCalibration.value.notification.show = false;
        emit('close');
      }
    };

    // WebSocket sensor update handler
    const handleSensorUpdate = (data) => {
      if (data.ph && data.ph.value !== undefined) {
        phCalibration.value.currentReading = data.ph.value.toFixed(2);
      }
    };

    // Setup WebSocket on mount
    onMounted(() => {
      fetchPhCalibrationData();
      addSensorUpdateListener(handleSensorUpdate);
    });

    // Cleanup on unmount
    onUnmounted(() => {
      removeSensorUpdateListener(handleSensorUpdate);
    });

    return {
      phCalibration,
      formatDateTime,
      getPhPointStatus,
      fetchPhCalibrationData,
      startPhCalibration,
      resetPhCalibrationPoint,
      resetAllPhCalibration,
      closeModal,
      getPhButtonText,
      updatePointValue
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
.btn-calibrate {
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

.btn-save,
.btn-calibrate {
  background: var(--accent-color);
  color: white;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

.btn-save:hover:not(:disabled),
.btn-calibrate:hover:not(:disabled) {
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

.calibration-point {
  border: 1px solid var(--border-color);
  border-radius: 8px;
  overflow: hidden;
  transition: all 0.3s ease;
  margin-bottom: 1rem;
  background: var(--card-bg);
}

.calibration-point.active {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 1px var(--accent-color);
}

.calibration-point.completed {
  border-color: var(--success-color);
}

.point-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem 1rem;
  background: var(--bg-muted, #f8f9fa);
  border-bottom: 1px solid var(--border-color);
}

.point-label {
  font-weight: 600;
  color: var(--text-color);
}

.point-status {
  font-size: 0.875rem;
  color: var(--text-muted);
}

.point-content {
  padding: 1rem;
}

.point-description {
  margin-bottom: 1rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--text-color);
}

.value-editor {
  margin-bottom: 1rem;
}

.action-buttons {
  display: flex;
  justify-content: center;
  gap: 0.75rem;
  align-items: center;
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

/* === CALIBRATION STATUS === */
.calibration-status {
  padding: 0.75rem 1rem;
  border-radius: 8px;
  border: 1px solid var(--border-color);
}

.status-indicator {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 500;
  margin-bottom: 0.25rem;
}

.status-indicator.success {
  color: var(--success-color);
}

.status-indicator.warning {
  color: var(--warning-color, #f39c12);
}

.last-updated {
  color: var(--text-muted, #6c757d);
}

.sensor-info {
  margin-top: 0.5rem;
}

.calibration-progress {
  padding: 0.5rem 0;
}

.progress-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.progress {
  height: 6px;
  background-color: var(--bg-muted, #f8f9fa);
  border-radius: 3px;
  overflow: hidden;
}

.progress-bar {
  height: 100%;
  background: linear-gradient(90deg, var(--accent-color) 0%, var(--success-color) 100%);
  transition: width 0.3s ease;
}

/* === DARK MODE === */
.dark-mode .modal-content,
.dark-mode .modal-body {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .btn-calibrate,
.dark-mode .btn-save {
  background: var(--card-header-dark, linear-gradient(135deg, #0077b6 0%, #0096c7 100%));
}

.dark-mode .btn-reset,
.dark-mode .btn-close-modal {
  background-color: rgba(26, 26, 46, 0.6);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.8);
}

.dark-mode .calibration-point {
  border-color: rgba(255, 255, 255, 0.15);
  background-color: rgba(22, 36, 71, 0.5);
}

.dark-mode .point-header {
  background-color: rgba(22, 36, 71, 0.8);
  border-color: rgba(255, 255, 255, 0.1);
}

.dark-mode .point-label {
  color: white;
}

.dark-mode .point-status {
  color: rgba(144, 224, 239, 0.9);
}

.dark-mode .point-description {
  color: rgba(255, 255, 255, 0.9);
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

.dark-mode .calibration-info {
  background-color: rgba(22, 36, 71, 0.6);
  border: 1px solid rgba(0, 150, 199, 0.3);
  color: rgba(255, 255, 255, 0.9);
}

.dark-mode .calibration-info i {
  color: #90e0ef;
}

.dark-mode .calibration-status {
  background-color: rgba(22, 36, 71, 0.6);
  border-color: rgba(255, 255, 255, 0.15);
}

.dark-mode .status-indicator.success {
  color: #2ecc71;
}

.dark-mode .status-indicator.warning {
  color: #f39c12;
}

.dark-mode .last-updated {
  color: rgba(255, 255, 255, 0.6);
}

.dark-mode .progress {
  background-color: rgba(26, 26, 46, 0.8);
}

.dark-mode .progress-bar {
  background: linear-gradient(90deg, #0096c7 0%, #2ecc71 100%);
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
</style>

