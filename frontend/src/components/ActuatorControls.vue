<template>
  <div class="col-12 col-md-6 mb-4">
    <div v-if="showChillerWarning" class="chiller-surge-warning mb-3">
      <div class="alert alert-warning d-flex align-items-center">
        <i class="fas fa-exclamation-triangle me-2"></i>
        <span>{{ chillerWarningMessage }}</span>
        <button class="btn-close ms-auto" @click="showChillerWarning = false"></button>
      </div>
    </div>

    <div class="card h-100">
      <div class="card-header d-flex justify-content-between align-items-center">
        <h5 class="mb-0">
          <i class="fas fa-cogs me-2"></i> Actuator Controls
        </h5>
        <div class="status-help">
          <button class="btn btn-sm btn-outline-secondary" @click="toggleLegendModal" data-bs-toggle="tooltip"
            title="Status Guide">
            <i class="fas fa-circle-question"></i>
          </button>
        </div>
      </div>
      <div class="card-body">
        <div class="actuators-grid">
          <div class="actuator-card">
            <div class="mode-badge manual">
              <i class="fas fa-hand"></i>
            </div>

            <div class="actuator-content clickable" @click="openCombinedFertilizerModal">
              <div class="actuator-header">
                <span class="status-bullet status-idle"></span>
                <i class="fas fa-vials actuator-icon" style="color: #4361ee;"></i>
                <span class="actuator-name">Fertilizer & pH Stabilizer</span>
                <!-- Fertilizer & pH Stabilizer Status Badge -->
                <span v-if="autoDosingStatus" class="combined-fertilizer-status ms-2">
                  <span class="badge" :class="statusBadgeClass">
                    {{ getStatusText() }}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div class="actuator-card" v-for="actuator in actuators" :key="actuator.id"
            :data-actuator-type="actuator.type" :class="{
              'rule-controlled': actuator.mode === 'rule',
              'dispensing-disabled': (actuator.type === 'fertilizer-pump' && isDispensingFertilizers) ||
                (actuator.type === 'ph-pump' && isPhStabilizerActive) ||
                (actuator.type === 'pump' && actuator.name === 'Irrigation Pump' && (isDispensingFertilizers || isPhStabilizerActive)) ||
                (actuator.type === 'sensor-pump' && (actuator.disabledControls || isDispensingFertilizers || isPhStabilizerActive))
            }">

            <div class="mode-badge" :class="getModeClass(actuator)">
              <i :class="getActuatorModeIcon(actuator)"></i>
            </div>

            <div class="actuator-content" @click="handleActuatorClick(actuator)" :class="{
              'clickable': isClickable(actuator.id),
              'disabled': actuator.mode === 'rule' ||
                (actuator.type === 'fertilizer-pump' && isDispensingFertilizers) ||
                (actuator.type === 'ph-pump' && isPhStabilizerActive) ||
                (actuator.type === 'pump' && actuator.name === 'Irrigation Pump' && (isDispensingFertilizers || isPhStabilizerActive)) ||
                (actuator.type === 'sensor-pump' && (actuator.disabledControls || isDispensingFertilizers || isPhStabilizerActive)),
              'waiting-fertilizer': actuator.type === 'fertilizer-pump' && isDispensingFertilizers && isWaitingForDispensing(actuator)
            }">
              <div class="actuator-header">
                <span class="status-bullet" :class="getStatusClass(actuator)"></span>
                <i :class="[actuator.icon, 'actuator-icon']"></i>
                <span class="actuator-name">
                  {{
                  actuator.type === 'fertilizer-pump'
                  ? `${actuator.nutrientType || 'Fertilizer'} (${actuator.name.slice(-1)})`
                  : actuator.name
                  }}
                </span>
                <span v-if="isPumpActive(actuator)" class="status-label">dispensing</span>
                <span
                  v-else-if="actuator.type === 'fertilizer-pump' && isDispensingFertilizers && isWaitingForDispensing(actuator)"
                  class="status-label waiting">waiting</span>

                <!-- Add dose amount display for fertilizer pumps -->
                <span v-if="actuator.type === 'fertilizer-pump' && getActiveFertilizerAmount(actuator.id)"
                  class="dose-amount">
                  {{ getActiveFertilizerAmount(actuator.id) }} mL
                </span>
              </div>
              <!-- Display rule control message when in rule mode -->
              <div v-if="actuator.mode === 'rule'" class="rule-control-message">
                <div class="rule-info">
                  <i class="fas fa-robot me-1"></i>
                  {{ actuator.overrideMessage || 'Rule Controlled' }}
                </div>
                <!-- Add Force Stop Button -->
                <button class="btn btn-sm btn-force-stop" @click.stop="forceStopRule(actuator)"
                  :disabled="isStoppingRule" title="Force stop rule and disable automation">
                  <i class="fas" :class="isStoppingRule ? 'fa-spinner fa-spin' : 'fa-stop-circle'"></i>
                  {{ isStoppingRule ? 'Stopping...' : 'Force Stop' }}
                </button>
              </div>

              <!-- Timer display for manual mode - hide for active AND waiting fertilizer pumps -->
              <div
                v-else-if="actuator.mode === 'manual' && actuator.status !== 'idle' && !(actuator.type === 'fertilizer-pump' && (isPumpActive(actuator) || (isDispensingFertilizers && isWaitingForDispensing(actuator))))"
                class="timer-display text-success">
                <!-- Show clock icon for non-pump types (chiller, fan) when active, or for all types when paused -->
                <template
                  v-if="(actuator.status === 'active' && !['fertilizer-pump', 'ph-pump', 'sensor-pump'].includes(actuator.type)) || actuator.status === 'paused'">
                  <i class="fas fa-clock me-2"></i>
                </template>
                {{ formatTime(actuator.remainingTime) }}
              </div>

              <!-- Timer display for auto mode with schedule enabled - add condition to hide for waiting fertilizers -->
              <div
                v-else-if="actuator.mode === 'auto' && actuator.schedule.enabled && !(actuator.type === 'fertilizer-pump' && (isPumpActive(actuator) || (isDispensingFertilizers && isWaitingForDispensing(actuator))))"
                class="timer-display">
                <!-- For schedule mode actuators (fan, chiller, irrigation pump), show static time displays -->
                <template v-if="['fan', 'chiller', 'pump'].includes(actuator.type)">
                  <template v-if="actuator.status === 'active'">
                    <div class="schedule-time-display">
                      <i class="fas fa-play-circle me-2" style="color: #52b788;"></i>
                      <span class="timer-label">Running Until:</span>
                      <span class="timer-value">{{ formatScheduleTime(getRunningUntilTime(actuator)) }}</span>
                    </div>
                  </template>
                  <template v-else>
                    <template v-if="isScheduledToday(actuator)">
                      <div class="schedule-time-display">
                        <i class="fas fa-clock me-2" style="color: #4361ee;"></i>
                        <span class="timer-label">Idle Until:</span>
                        <span class="timer-value">{{ formatScheduleTime(getIdleUntilTime(actuator)) }}</span>
                      </div>
                    </template>
                    <template v-else>
                      <span class="timer-label">Not Scheduled Today</span>
                    </template>
                  </template>
                </template>
                <!-- For other actuators (fertilizer pumps, etc.), keep the original countdown -->
                <template v-else>
                  <template v-if="actuator.status === 'active'">
                    <i class="fas fa-play-circle me-2" style="color: #52b788;"></i>
                    <span class="timer-label">Running:</span>
                    <span class="timer-value">{{ formatTime(actuator.remainingTime) }}</span>
                  </template>
                  <template v-else>
                    <template v-if="isScheduledToday(actuator)">
                      <i class="fas fa-hourglass-start me-2" style="color: #4361ee;"></i>
                      <span class="timer-label">Interval:</span>
                      <span class="timer-value">{{ formatTime(getNextRunCountdown(actuator)) }}</span>
                    </template>
                    <template v-else>
                      <span class="timer-label">Not Scheduled Today</span>
                    </template>
                  </template>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

  <!-- Status Legend Modal -->
  <div class="legend-modal" v-if="showLegendModal">
    <div class="legend-modal-content">
      <div class="legend-modal-header">
        <h5>Status Indicator Guide</h5>
        <button class="legend-modal-close" @click="toggleLegendModal">&times;</button>
      </div>
      <div class="legend-modal-body">
        <div class="status-legend">
          <div class="legend-item">
            <span class="legend-dot status-active"></span>
            <div>
              <strong>Active:</strong>
              <div class="legend-description">Device is currently running</div>
            </div>
          </div>
          <div class="legend-item">
            <span class="legend-dot status-paused"></span>
            <div>
              <strong>Paused:</strong>
              <div class="legend-description">Operation temporarily suspended</div>
            </div>
          </div>
          <div class="legend-item">
            <span class="legend-dot status-idle"></span>
            <div>
              <strong>Idle:</strong>
              <div class="legend-description">Device is enabled but not running</div>
            </div>
          </div>
          <div class="legend-item">
            <span class="legend-dot status-disabled"></span>
            <div>
              <strong>Disabled:</strong>
              <div class="legend-description">Device is turned off</div>
            </div>
          </div>
          <div class="legend-item">
            <span class="legend-dot surge-protection-active"></span>
            <div>
              <strong>Surge Protection:</strong>
              <div class="legend-description">Chiller cooling down to prevent damage</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Fertilizer & pH Stabilizer Modal -->
  <CombinedFertilizerModal ref="combinedFertilizerModalRef" :fertilizerPumps="fertilizerPumps"
    :isDispensingFertilizers="isDispensingFertilizers" :autoDosingActive="autoDosingActive"
    :currentDispensingStep="currentDispensingStep" :totalDispensingSteps="totalDispensingSteps"
    :dispensingTimerId="dispensingTimerId" :autoDosingStatus="autoDosingStatus" :autoDosingProgress="autoDosingProgress"
    :targetEC="targetEC" :currentEC="currentEC" :currentWaterLevel="currentWaterLevel"
    :nextCheckCountdown="nextCheckCountdown" :delayCountdown="delayCountdown" :mixingCountdown="mixingCountdown"
    :currentAutoStep="currentAutoStep" :totalAutoSteps="totalAutoSteps" @close-modal="closeCombinedFertilizerModal"
    @start-dispensing="startFertilizerDispensing" @emergency-stop="emergencyStopDispensing"
    @stop-auto-dosing="stopAutoDosing" />

  <!-- Surge Protection Modal -->
  <SurgeProtectionModal ref="surgeProtectionModalRef" @bypass-confirmed="handleSurgeProtectionBypass"
    @modal-closed="handleSurgeProtectionModalClosed" />
  </div>
</template>

<script setup>
import { ref, onMounted, inject, computed, onUnmounted, watch } from 'vue'
import { Modal } from 'bootstrap'
import axios from 'axios'
import CombinedFertilizerModal from './modals/CombinedFertilizerModal.vue'
import SurgeProtectionModal from './modals/SurgeProtectionModal.vue'
import { addSensorUpdateListener, removeSensorUpdateListener } from '../services/websocket'

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000'

// Component refs
const combinedFertilizerModalRef = ref(null)
const surgeProtectionModalRef = ref(null)

// Data
const actuators = ref([])
let countdownInterval

// Icon mapping helper
const getActuatorIcon = (type, direction) => {
  const iconMap = {
    'chiller': 'fas fa-snowflake',
    'fan': 'fas fa-fan',
    'pump': 'fas fa-tint',
    'sensor-pump': 'fas fa-microscope',
    'fertilizer-pump': 'fas fa-flask',
    'ph-pump': direction === 'up' ? 'fas fa-arrow-up' : 'fas fa-arrow-down'
  }
  return iconMap[type] || 'fas fa-cog'
}

const getActuatorModeIcon = (actuator) => {
  if (actuator.type === 'chiller' && getChillerSurgeStatus(actuator)?.active) {
    return 'fas fa-shield-alt'
  }
  return getModeIcon(actuator.mode)
}

// Injected modal functions
const openSensorPumpModal = inject('openSensorPumpModal')
const openActuatorModal = inject('openActuatorModal')
const openPhPumpModal = inject('openPhPumpModal')
const openFertilizerPumpModal = inject('openFertilizerPumpModal')

// State
const showChillerWarning = ref(false)
const chillerWarningMessage = ref('')
const isStoppingRule = ref(false)
const showLegendModal = ref(false)

// Fertilizer state
const fertilizerPumps = ref([])
const isDispensingFertilizers = ref(false)
const isPhStabilizerActive = ref(false)
const currentDispensingStep = ref(0)
const totalDispensingSteps = ref(0)
const dispensingTimerId = ref(null)
const currentWaterLevel = ref(0) // Water level percentage - no fallback value
const targetEC = ref(1.5) // Set default like old implementation
const currentEC = ref(null)
const autoDosingActive = ref(false)
const autoDosingStatus = ref(null)
const autoDosingProgress = ref(0)
const waitingFertilizerIds = ref([])
const activeFertilizerAmounts = ref({})
const activePhPumpAmounts = ref({})

// Timer state
const dispensingCountdown = ref(0)
const nextCheckCountdown = ref(0)
const delayCountdown = ref(0)
const mixingCountdown = ref(0)
const nextCheckTimerId = ref(null)
const mixingTimerId = ref(null)
const currentAutoStep = ref(0)
const totalAutoSteps = ref(0)
const autoStatusRefreshInterval = ref(null)
const dispensingInitiator = ref(false)

// Computed properties
const formattedEC = computed(() => {
  if (currentEC.value === null || currentEC.value === undefined) return 'N/A'
  let ecValue = Number(currentEC.value)
  if (ecValue > 100) ecValue = ecValue / 1000
  return ecValue.toFixed(2) + ' mS/cm'
})

const ecGap = computed(() => {
  if (currentEC.value === null || targetEC.value === null) return null
  let current = Number(currentEC.value)
  const target = Number(targetEC.value)
  if (current > 100) current = current / 1000
  return target - current
})

// WebSocket sensor update handler (similar to SensorReadings.vue)
const handleSensorUpdate = (data) => {
  // Reduced logging - only log on errors or important updates
  
  let readings;
  
  // Handle different data formats
  if (data.readings) {
    readings = data.readings;
  } else if (data.airTemp || data.humidity) {
    readings = data;
  } else {
    return;
  }
  
  // Handle EC updates
  if (readings.ec && readings.ec.value !== undefined) {
    let ecValue = parseFloat(readings.ec.value);
    if (ecValue > 100) {
      ecValue = ecValue / 1000;
    }
    const previousValue = currentEC.value;
    currentEC.value = ecValue;
    // Only log significant changes
    if (!previousValue || Math.abs(ecValue - previousValue) > 0.1) {

    }
  }
  
  // Handle water level updates
  if (readings.waterLevel) {
    const waterLevel = readings.waterLevel;
    
    if (waterLevel.percentage !== undefined) {
      const previousLevel = currentWaterLevel.value;
      currentWaterLevel.value = parseFloat(waterLevel.percentage);
      // Only log significant level changes
      if (!previousLevel || Math.abs(currentWaterLevel.value - previousLevel) > 1) {

      }
    }
  }
};

// Check if actuator is clickable
const isClickable = (id) => {
  const actuator = actuators.value.find(a => a.id === id)
  
  // Check if fertilizer dispensing is active (either from frontend state OR persistent database flags)
  const fertilizerDispensingActive = isDispensingFertilizers.value || 
    actuators.value.some(a => a.manualDispensingActive || a.partOfCombinedDispensing)
  
  if (fertilizerDispensingActive && actuator &&
    (actuator.type === 'fertilizer-pump' ||
      (actuator.type === 'pump' && actuator.name === 'Irrigation Pump'))) {
    return false
  }
  if (actuator && actuator.type === 'sensor-pump' && (actuator.disabledControls || isDispensingFertilizers.value || isPhStabilizerActive.value)) {
    return false
  }
  return actuator && ['pump', 'fertilizer-pump', 'ph-pump', 'sensor-pump', 'fan', 'chiller'].includes(actuator.type)
}

// Chiller surge protection removed
const checkChillerSurgeProtection = async (actuatorId) => {
  // Always allow chiller activation now
  return { canStart: true, remainingDelay: 0 }
}

// Handle chiller activation with surge check - only for actual activation, not modal opening
const handleChillerActivation = async (actuator, isActualStart = false) => {
  if (actuator.type !== 'chiller') {
    return true
  }

  // Only check surge protection when actually starting the chiller, not when opening modal
  if (isActualStart) {
    try {
      const surgeCheck = await checkChillerSurgeProtection(actuator.id)

      if (!surgeCheck.canStart) {
        chillerWarningMessage.value = surgeCheck.message
        showChillerWarning.value = true

        setTimeout(() => {
          showChillerWarning.value = false
        }, 5000)

        return false
      }

      return true
    } catch (error) {
      console.warn('Surge protection check failed, allowing activation:', error)
      return true
    }
  }

  // For modal opening, always allow
  return true
}

// Main actuator click handler
const handleActuatorClick = async (actuator) => {
  if (actuator.mode === 'rule') {
    return
  }

  if (!isClickable(actuator.id)) return

  // SIMPLIFIED: Always allow modal access for chillers
  // Surge protection will be checked when actually starting, not when opening modal
  
  // Open appropriate modal based on actuator type
  switch (actuator.type) {
    case 'chiller':
      openActuatorModal(actuator, handleActuatorUpdate)
      break
    case 'ph-pump':
      openPhPumpModal(actuator, handleActuatorUpdate)
      break
    case 'fertilizer-pump':
      openFertilizerPumpModal(actuator, handleActuatorUpdate)
      break
    case 'sensor-pump':
      openSensorPumpModal(actuator, handleActuatorUpdate)
      break
    default:
      openActuatorModal(actuator, handleActuatorUpdate)
  }
}


const statusBadgeClass = computed(() => {
  // Use the same status logic as the modal
  const status = autoDosingStatus.value
  
  if (mixingCountdown.value > 0) {
    return 'bg-primary'
  }
  
  switch (status) {
    case 'dispensing':
      return 'bg-success'
    case 'mixing':
      return 'bg-primary'
    case 'waiting':
      return 'bg-warning text-dark'
    case 'delay':
      return 'bg-warning text-dark'
    case 'checking':
      return 'bg-info'
    case 'complete':
      return 'bg-success'
    case 'inactive':
      return 'bg-secondary'
    case 'test-pulse':
      return 'bg-info'
    case 'error':
      return 'bg-danger'
    default:
      return 'bg-secondary'
  }
})
// Get chiller surge status - handles sequential idle time + surge protection
const getChillerSurgeStatus = (actuator) => {
  // Surge protection removed - return inactive status
  return {
    active: false,
    message: 'Surge protection removed'
  }
}

// WebSocket connection
const WS_URL = process.env.VUE_APP_WS_URL || 'ws://localhost:5000/ws'
const ws = ref(null)
let reconnectAttempts = 0
const MAX_RECONNECT_ATTEMPTS = 5

// CRITICAL FIX: Add local countdown timer to ensure UI updates
let localCountdownInterval = null

const startLocalCountdown = () => {
  if (localCountdownInterval) {
    clearInterval(localCountdownInterval)
  }
  
  localCountdownInterval = setInterval(() => {
    let updated = false
    
    actuators.value.forEach((actuator, index) => {
      // Skip countdown for schedule mode actuators (fan, chiller, pump) to reduce system processing
      if (actuator.mode === 'auto' && actuator.schedule?.enabled && 
          ['fan', 'chiller', 'pump'].includes(actuator.type)) {
        return // Skip live countdown for these actuators in schedule mode
      }
      
      if (actuator.status === 'active' && actuator.remainingTime > 0) {
        actuators.value[index].remainingTime = Math.max(0, actuator.remainingTime - 1)
        updated = true
        
        // Auto-stop when timer reaches zero
        if (actuators.value[index].remainingTime <= 0) {
          // The backend scheduler will handle the actual stop, we just update the UI
        }
      }
    })
    
    // Force Vue reactivity if we updated any timers
    if (updated) {
      actuators.value = [...actuators.value]
    }
  }, 1000)
}

const stopLocalCountdown = () => {
  if (localCountdownInterval) {
    clearInterval(localCountdownInterval)
    localCountdownInterval = null
  }
}

// REMOVED: fetchLatestSensorReadings - now using WebSocket for real-time data
// This function previously polled /readings/latest but is no longer needed since
// sensor data comes via WebSocket in real-time through handleSensorUpdate()

const connectWebSocket = () => {
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    setTimeout(() => {
      reconnectAttempts = 0
      connectWebSocket()
    }, 60000)
    return
  }

  try {
    ws.value = new WebSocket(WS_URL)

    ws.value.onopen = () => {
      reconnectAttempts = 0
    }

    let pingTimeout
    const heartbeat = () => {
      clearTimeout(pingTimeout)
      pingTimeout = setTimeout(() => {
        ws.value.close()
      }, 45000)
    }



    ws.value.onmessage = (event) => {
      heartbeat()
      try {
        const message = JSON.parse(event.data)
        if (message.type === 'actuator_update') {
          const updatedActuator = message.data
          const index = actuators.value.findIndex(a => a.id === updatedActuator.id)
          if (index !== -1) {            
            // Simple update with icon
            actuators.value[index] = {
              ...updatedActuator,
              icon: getActuatorIcon(updatedActuator.type, updatedActuator.direction)
            }
            
            // Handle timer state changes
            const nowActive = updatedActuator.status === 'active'
            const nowPaused = updatedActuator.status === 'paused'
            
            if (nowActive) {
              // Starting fresh - use the remainingTime from backend
              actuators.value[index].remainingTime = Number(updatedActuator.remainingTime) || Number(updatedActuator.duration) || 0
           
            } else if (nowActive && wasPaused) {
              // CRITICAL: Resuming from pause - force update with backend remainingTime
              actuators.value[index].remainingTime = Number(updatedActuator.remainingTime) || 0
            
              
              // Force Vue reactivity update
              actuators.value = [...actuators.value]
            } else if (nowPaused && wasActive) {
              // Pausing - use backend remainingTime if available, otherwise preserve existing
              actuators.value[index].remainingTime = Number(updatedActuator.remainingTime) !== undefined ? 
                Number(updatedActuator.remainingTime) : Number(existingActuator.remainingTime) || 0
             
            } else if (updatedActuator.status === 'idle') {
              // Stopping - reset timer
              actuators.value[index].remainingTime = 0
            
            } else if (nowActive && wasActive) {
              // Already active - prefer backend remainingTime for accuracy
              if (updatedActuator.remainingTime !== undefined) {
                actuators.value[index].remainingTime = Number(updatedActuator.remainingTime)
              
              }
            }
              // Ensure remainingTime is always a valid number
            if (isNaN(actuators.value[index].remainingTime)) {
              actuators.value[index].remainingTime = 0
            }
            
            // CRITICAL FIX: Restart local countdown timer when status changes to active
            if (nowActive && !wasActive) {
              // Restart the countdown timer to ensure UI updates
              stopLocalCountdown()
              startLocalCountdown()
            } else if (nowActive && wasPaused) {
              // Restart the countdown timer for resume scenario
              stopLocalCountdown()
              startLocalCountdown()
            }
          } else {
            // New actuator
            actuators.value.push({
              ...updatedActuator,
              icon: getActuatorIcon(updatedActuator.type, updatedActuator.direction),
              remainingTime: updatedActuator.remainingTime || 0
            })
          }
        } else if (message.type === 'fertilizer_progress') {
          handleFertilizerProgressUpdate(message.data)
        }
        // Note: sensor_update is now handled by the WebSocket service listener
      } catch (error) {

      }
    }

    ws.value.onclose = (event) => {
      clearTimeout(pingTimeout)
      reconnectAttempts++
      setTimeout(connectWebSocket, 3000)
    }

    ws.value.onerror = (error) => {
      ws.value.close()
    }
  } catch (error) {
    reconnectAttempts++
    setTimeout(connectWebSocket, Math.min(1000 * Math.pow(2, reconnectAttempts), 10000))
  }
}

// Force stop rule
const forceStopRule = async (actuator) => {
  if (!actuator.triggeredByRule) {
    return
  }

  try {
    isStoppingRule.value = true

    const response = await axios.patch(`${API_URL}/rules/${actuator.triggeredByRule}/toggle`)

    if (response.data.success) {
      if (typeof window.showToast === 'function') {
        window.showToast(`Rule automation stopped for ${actuator.name}`, 'success')
      }
    } else {
      throw new Error(response.data.message || 'Failed to disable rule')
    }
  } catch (error) {
    let errorMessage = 'Failed to stop rule automation'
    if (error.response?.data?.message) {
      errorMessage = error.response.data.message
    } else if (error.message) {
      errorMessage = error.message
    }

    if (typeof window.showToast === 'function') {
      window.showToast(errorMessage, 'error')
    } else {
      window.showToast('Error: ' + errorMessage, 'error')
    }
  } finally {
    isStoppingRule.value = false
  }
}

// Timer functions
const formatDispensingTimer = () => {
  if (dispensingCountdown.value <= 0) return 'Starting next...'
  return formatTime(dispensingCountdown.value)
}

const startDispensingTimer = (seconds) => {
  stopDispensingTimer()
  dispensingCountdown.value = seconds
  dispensingTimerId.value = setInterval(() => {
    dispensingCountdown.value -= 1
    if (dispensingCountdown.value <= 0) {
      stopDispensingTimer()
    }
  }, 1000)
}

const stopDispensingTimer = () => {
  if (dispensingTimerId.value) {
    clearInterval(dispensingTimerId.value)
    dispensingTimerId.value = null
  }
}

const startMixingTimer = (seconds) => {
  stopMixingTimer()
  
  let validSeconds
  if (typeof seconds === 'string') {
    validSeconds = parseInt(seconds, 10)
  } else if (typeof seconds === 'number') {
    validSeconds = seconds
  } else {
    validSeconds = 300
  }

  if (isNaN(validSeconds) || validSeconds < 0) {
    validSeconds = 300
  } else {
    validSeconds = Math.min(3600, Math.floor(validSeconds))
  }

  mixingCountdown.value = validSeconds
  mixingTimerId.value = setInterval(() => {
    if (mixingCountdown.value <= 0) {
      stopMixingTimer()
      updateAutoDosingStatus()
    } else {
      mixingCountdown.value -= 1
    }
  }, 1000)
}

const stopMixingTimer = () => {
  if (mixingTimerId.value) {
    clearInterval(mixingTimerId.value)
    mixingTimerId.value = null
  }
}

// Auto-dosing functions
const updateAutoDosingStatus = async () => {
  if (!autoDosingActive.value) return

  try {
    const response = await axios.get(`${API_URL}/actuators/fertilizer/auto-dose/status`)

    if (response.data.success && response.data.data) {
      const statusData = response.data.data

      if (!statusData.active) {
        autoDosingActive.value = false
        autoDosingStatus.value = null
        if (nextCheckTimerId.value) {
          clearInterval(nextCheckTimerId.value)
          nextCheckTimerId.value = null
        }
        if (autoStatusRefreshInterval.value) {
          clearInterval(autoStatusRefreshInterval.value)
          autoStatusRefreshInterval.value = null
        }
        return
      }

      // Update EC values
      if (statusData.currentEC !== undefined) {
        currentEC.value = statusData.currentEC
      }
      if (statusData.targetEC !== undefined) {
        targetEC.value = statusData.targetEC
      }

      // Calculate progress based on EC gap
      if (currentEC.value !== null && statusData.targetEC) {
        let current = Number(currentEC.value)
        const target = Number(statusData.targetEC)
        
        // Convert current EC if needed
        if (current > 100) {
          current = current / 1000
        }
        
        const progressPercentage = Math.min(100, Math.max(0, (current / target) * 100))
        autoDosingProgress.value = progressPercentage
      }

      // Handle different phases of auto-dosing
      if (statusData.inMixingPhase) {
        autoDosingStatus.value = 'mixing'
        if (statusData.mixingEndTime) {
          const now = Date.now()
          const mixingEnd = new Date(statusData.mixingEndTime).getTime()
          const calculatedCountdown = Math.max(0, Math.round((mixingEnd - now) / 1000))
          if (calculatedCountdown > 0 && calculatedCountdown < 3600) {
            mixingCountdown.value = calculatedCountdown
          }
          if (!mixingTimerId.value && mixingCountdown.value > 0) {
            startMixingTimer(mixingCountdown.value)
          }
        } else if (statusData.mixingTimeRemaining) {
          const parsedTime = parseInt(statusData.mixingTimeRemaining)
          if (!isNaN(parsedTime) && parsedTime > 0) {
            mixingCountdown.value = parsedTime
            if (!mixingTimerId.value) {
              startMixingTimer(parsedTime)
            }
          }
        }
      } else {
        if (autoDosingStatus.value === 'mixing') {
          stopMixingTimer()
        }

        const now = Date.now()

        // Check if currently dispensing
        if (statusData.recentlyActive && statusData.recentlyActive.length > 0) {
          autoDosingStatus.value = 'dispensing'
          currentAutoStep.value = statusData.currentStep || 1
          totalAutoSteps.value = statusData.totalSteps || statusData.recentlyActive.length
        }
        // Check if in delay period between dispensing cycles
        else if (statusData.lastDispensing) {
          const lastDispenseTime = new Date(statusData.lastDispensing).getTime()
          const timeSinceDispense = (now - lastDispenseTime) / 1000
          
          if (timeSinceDispense < (statusData.dispensingDelay || 5)) {
            autoDosingStatus.value = 'delay'
            delayCountdown.value = Math.max(0, (statusData.dispensingDelay || 5) - timeSinceDispense)
          } else {
            autoDosingStatus.value = 'waiting'
          }
        }
        // Default to waiting state
        else {
          autoDosingStatus.value = 'waiting'
        }
      }

      // Update next check countdown for continuous monitoring
      if (statusData.nextCheckTime) {
        const now = Date.now()
        const nextCheckTime = new Date(statusData.nextCheckTime).getTime()
        nextCheckCountdown.value = Math.max(0, Math.round((nextCheckTime - now) / 1000))
      } else if (statusData.lastCheck && statusData.checkInterval) {
        const lastCheckTime = new Date(statusData.lastCheck).getTime()
        const nextCheckTime = lastCheckTime + (statusData.checkInterval * 1000)
        nextCheckCountdown.value = Math.max(0, Math.round((nextCheckTime - now) / 1000))
      }

      // Check if target EC is reached and stop if needed
      if (statusData.targetReached) {
        if (typeof window.showToast === 'function') {
          window.showToast('Target EC reached! Auto-dosing completed.', 'success')
        }
        stopAutoDosing()
        return
      }

      // Check if maximum cycles reached
      if (statusData.maxCyclesReached) {
        if (typeof window.showToast === 'function') {
          window.showToast('Maximum dosing cycles reached. Auto-dosing stopped.', 'warning')
        }
        stopAutoDosing()
        return
      }

      // If still active and not at target, ensure we continue monitoring
      if (autoDosingStatus.value === 'waiting' && !autoStatusRefreshInterval.value) {
        autoStatusRefreshInterval.value = setInterval(updateAutoDosingStatus, 5000)
      }
    }
  } catch (error) {
    console.error('Error updating auto-dosing status:', error)
    // Don't stop auto-dosing on error, just log it
  }
}

const initializeAutoDosingState = async () => {
  try {
    const response = await axios.get(`${API_URL}/actuators/fertilizer/auto-dose/status`)
    if (response.data.success && response.data.data) {
      const statusData = response.data.data
      if (statusData.active) {
        autoDosingActive.value = true
        targetEC.value = statusData.targetEC || targetEC.value
        if (statusData.currentEC !== undefined) {
          currentEC.value = statusData.currentEC
        }
        autoDosingStatus.value = 'waiting'
        
        // Start continuous monitoring
        if (autoStatusRefreshInterval.value) {
          clearInterval(autoStatusRefreshInterval.value)
        }
        autoStatusRefreshInterval.value = setInterval(updateAutoDosingStatus, 5000)
        
        // Immediate status update
        await updateAutoDosingStatus()
        
        if (typeof window.showToast === 'function') {
          window.showToast('Auto-dosing is active. Click Fertilizer & pH Stabilizer to view status.', 'info')
        }
      }
    }
  } catch (error) {
    console.error('Error initializing auto-dosing state:', error)
  }
}

const handleFertilizerProgressUpdate = (data) => {
  // Process fertilizer progress update from websocket

  // CRITICAL FIX: Validate and clean fertilizer ID arrays
  if (data.completedFertilizerIds && data.waitingFertilizerIds) {
    const completedSet = new Set(data.completedFertilizerIds);
    const cleanWaitingIds = data.waitingFertilizerIds.filter(id => !completedSet.has(id));
    if (cleanWaitingIds.length !== data.waitingFertilizerIds.length) {
      console.warn('Cleaned waiting fertilizer list in ActuatorControls');
      data.waitingFertilizerIds = cleanWaitingIds;
    }
    waitingFertilizerIds.value = cleanWaitingIds;
  }

  // CRITICAL FIX: Always update currentEC when provided in any message
  if (data.currentEC !== undefined && data.currentEC !== null) {
    const previousEC = currentEC.value
    currentEC.value = Number(data.currentEC)
    // Only log significant changes
    if (!previousEC || Math.abs(currentEC.value - previousEC) > 0.1) {
   
    }
    if (combinedFertilizerModalRef.value) {
      combinedFertilizerModalRef.value.updateCurrentEC(currentEC.value)
    }
  }

  // Update target EC if provided
  if (data.targetEC !== undefined && data.targetEC !== null) {
    const previousTarget = targetEC.value;
    targetEC.value = Number(data.targetEC);
    // Only log when target changes
    if (previousTarget !== targetEC.value) {
   
    }
  }

  // Update auto-dosing active state
  if (data.autoDosingMode !== undefined) {
    autoDosingActive.value = !!data.autoDosingMode
  }
  if (data.autoDosingActive !== undefined) {
    autoDosingActive.value = !!data.autoDosingActive
  }

  // Track fertilizer amounts
  if (data.fertilizers && Array.isArray(data.fertilizers)) {
    data.fertilizers.forEach(fert => {
      if (fert.id && fert.amount) {
        activeFertilizerAmounts.value[fert.id] = fert.amount
      }
    })
  }

  // Store initial amount for manual dispensing
  if (data.currentFertilizer && data.remainingTime) {
    if (!activeFertilizerAmounts.value[data.currentFertilizer] && currentDispensingStep.value > 0) {
      const fertPump = fertilizerPumps.value.find(p => p.id === data.currentFertilizer)
      if (fertPump && fertPump.amount) {
        activeFertilizerAmounts.value[data.currentFertilizer] = fertPump.amount
      }
    }
  }

  // Enhanced fertilizer ID tracking
  if (data.waitingFertilizerIds) {
    waitingFertilizerIds.value = data.waitingFertilizerIds
  }

  // Track completed fertilizers and remove from active amounts
  if (data.completedFertilizerIds) {
    data.completedFertilizerIds.forEach(id => {
      if (activeFertilizerAmounts.value[id]) {
        delete activeFertilizerAmounts.value[id]
      }
      const waitingIndex = waitingFertilizerIds.value.indexOf(id)
      if (waitingIndex > -1) {
        waitingFertilizerIds.value.splice(waitingIndex, 1)
      }
    })
  }

  // Ensure current fertilizer is not in waiting list when dispensing
  if (data.currentFertilizer && data.isDispensing) {
    const currentIndex = waitingFertilizerIds.value.indexOf(data.currentFertilizer)
    if (currentIndex > -1) {
      waitingFertilizerIds.value.splice(currentIndex, 1)
    }
  }

  // --- CRITICAL: Use backend status string for auto-dosing status ---
  if (data.status) {
    autoDosingStatus.value = data.status
  } else if (data.isDispensing) {
    autoDosingStatus.value = 'dispensing'
  } else if (data.mixingState) {
    autoDosingStatus.value = 'mixing'
  } else if (data.targetReached) {
    autoDosingStatus.value = 'complete'
  } else if (data.testPulseActive) {
    autoDosingStatus.value = 'test-pulse'
  } else if (data.autoDosingMode) {
    autoDosingStatus.value = 'waiting'
  } else {
    autoDosingStatus.value = null
  }

  // --- Sync all other relevant fields ---
  isDispensingFertilizers.value = !!data.isDispensing
  mixingCountdown.value = data.mixingTimeRemaining !== undefined ? Number(data.mixingTimeRemaining) : 0
  currentAutoStep.value = data.currentCycle !== undefined ? Number(data.currentCycle) : 0
  totalAutoSteps.value = data.maxCycles !== undefined ? Number(data.maxCycles) : 0
  autoDosingProgress.value = (data.maxCycles && data.currentCycle)
    ? Math.round((data.currentCycle / data.maxCycles) * 100)
    : 0
  dispensingCountdown.value = data.dispensingCountdown || 0
  delayCountdown.value = data.delayCountdown || 0
  nextCheckCountdown.value = data.nextCheckCountdown || 0
  currentWaterLevel.value = data.waterLevel !== undefined ? Number(data.waterLevel) : currentWaterLevel.value

  // Handle timers for mixing and dispensing
  if (data.isDispensing && data.remainingTime && data.remainingTime > 0) {
    startDispensingTimer(data.remainingTime)
  } else {
    stopDispensingTimer()
  }

  if (data.mixingState && data.mixingTimeRemaining && data.mixingTimeRemaining > 0) {
    startMixingTimer(Number(data.mixingTimeRemaining))
  } else {
    stopMixingTimer()
  }

  // Handle next check countdown timer
  if (data.nextCheckTime) {
    const now = Date.now()
    const timeUntilNext = Math.max(0, Math.floor((data.nextCheckTime - now) / 1000))
    nextCheckCountdown.value = timeUntilNext
    if (nextCheckTimerId.value) clearInterval(nextCheckTimerId.value)
    nextCheckTimerId.value = setInterval(() => {
      nextCheckCountdown.value = Math.max(0, nextCheckCountdown.value - 1)
      if (nextCheckCountdown.value <= 0) {
        clearInterval(nextCheckTimerId.value)
        nextCheckTimerId.value = null
      }
    }, 1000)
  }

  // Handle errors
  if (data.error) {
    if (typeof window.showToast === 'function') {
      window.showToast(data.message || 'Auto-dosing error occurred', 'error')
    }
    autoDosingActive.value = false
    autoDosingStatus.value = null
  }

}// Modal handlers
const toggleLegendModal = () => {
  showLegendModal.value = !showLegendModal.value
}

const openCombinedFertilizerModal = () => {
  populateFertilizerPumps()
  
  // Determine which tab should be active based on current state
  let initialMode = 'manual' // default
  
  if (autoDosingActive.value) {
    // Auto-dosing is active, show auto tab
    initialMode = 'auto'
  } else if (isDispensingFertilizers.value) {
    // Manual dispensing is active, show manual tab
    initialMode = 'manual'
  }
  // If neither is active, keep default 'manual'
  
  // Data will be available via WebSocket - removed background polling
  
  combinedFertilizerModalRef.value?.openModal(initialMode)
}

const closeCombinedFertilizerModal = () => {
  // Handle modal closing if needed
}

const openSurgeProtectionModal = (actuator, reason = 'Emergency bypass') => {
  surgeProtectionModalRef.value?.openSurgeProtectionModal(actuator, reason)
}

const handleSurgeProtectionBypass = ({ actuator, updatedData }) => {
  
  const actuatorIndex = actuators.value.findIndex(a => a.id === actuator.id)
  if (actuatorIndex !== -1) {
    // Force update with new data
    actuators.value[actuatorIndex] = {
      ...actuators.value[actuatorIndex],
      ...updatedData,
      // Ensure proper icon update
      icon: getActuatorIcon(updatedData.type || actuators.value[actuatorIndex].type, 
                           updatedData.direction || actuators.value[actuatorIndex].direction)
    }
    
    // Force reactivity update
    actuators.value = [...actuators.value]
  }
}

const handleSurgeProtectionModalClosed = () => {
  // Handle modal closing if needed
}

// Populate fertilizer pumps like in old implementation
const populateFertilizerPumps = () => {
  const existingPumps = fertilizerPumps.value || []
  
  fertilizerPumps.value = actuators.value
    .filter(a => a.type === 'fertilizer-pump')
    .map(pump => {
      // Find existing pump data to preserve user settings
      const existingPump = existingPumps.find(p => p.id === pump.id)
      
      return {
        id: pump.id,
        name: pump.name,
        nutrientType: pump.nutrientType || `Fertilizer ${pump.name.slice(-1)}`,
        selected: existingPump?.selected || false,
        selectedAuto: existingPump?.selectedAuto ?? true,
        amount: existingPump?.amount || 5, // Preserve user's amount setting
        flowRate: pump.flowRate || 60,
      }
    })
}

// Enhanced fertilizer control methods from old implementation
const startFertilizerDispensing = async (config) => {
  try {
    dispensingInitiator.value = true
    
    // Enhanced validation for auto mode
    if (config.mode === 'auto') {
      if (!config.targetEC) {
        throw new Error('Target EC is required for auto-dosing')
      }
      if (config.currentEC === null || config.currentEC === undefined) {
        throw new Error('Current EC reading is required for auto-dosing')
      }
      if (!config.settings) {
        throw new Error('Auto-dosing settings are required')
      }
      if (!config.fertilizers || config.fertilizers.length === 0) {
        throw new Error('At least one fertilizer must be selected for auto-dosing')
      }

      // Add continuous monitoring settings
      config.continuousMonitoring = true
      config.maxCycles = config.settings.maxCycles || 20
      config.ecTolerance = config.settings.ecTolerance || 0.2
    } else {
      // Manual mode: Store amounts for tracking
      config.fertilizers.forEach(fert => {
        if (fert.amount) {
          activeFertilizerAmounts.value[fert.id] = fert.amount
        }
      })
    }

    const endpoint = config.mode === 'auto' 
      ? `${API_URL}/actuators/fertilizer/auto-dose`
      : `${API_URL}/actuators/fertilizer/combined`

    const response = await axios.post(endpoint, config)

    if (response.data.success) {
      const message = config.mode === 'auto' 
        ? 'Auto-dosing started successfully - will continue until target EC is reached'
        : 'Fertilizer dispensing started successfully'
      
      if (typeof window.showToast === 'function') {
        window.showToast(message, 'success')
      }

      // Start auto-dosing monitoring if in auto mode
      if (config.mode === 'auto') {
        autoDosingActive.value = true
        autoDosingStatus.value = 'waiting'
        
        // Start continuous monitoring immediately
        if (autoStatusRefreshInterval.value) {
          clearInterval(autoStatusRefreshInterval.value)
        }
        autoStatusRefreshInterval.value = setInterval(updateAutoDosingStatus, 5000)
        
        // Immediate status check
        setTimeout(updateAutoDosingStatus, 1000)
      }
    } else {
      throw new Error(response.data.message || 'Failed to start dispensing')
    }
  } catch (error) {
    dispensingInitiator.value = false
    
    let errorMessage = 'Failed to start dispensing'
    if (error.response?.data?.message) {
      errorMessage = error.response.data.message
    } else if (error.message) {
      errorMessage = error.message
    }
    
    if (typeof window.showToast === 'function') {
      window.showToast(errorMessage, 'error')
    }
  }
}

// Enhanced stop auto-dosing to properly clean up monitoring
const stopAutoDosing = async () => {
  try {
    await axios.post(`${API_URL}/actuators/fertilizer/auto-dose/stop`)
    
    autoDosingActive.value = false
    autoDosingStatus.value = null
    autoDosingProgress.value = 0
    dispensingInitiator.value = false

    // Clean up all timers and monitoring
    if (nextCheckTimerId.value) {
      clearInterval(nextCheckTimerId.value)
      nextCheckTimerId.value = null
    }
    if (autoStatusRefreshInterval.value) {
      clearInterval(autoStatusRefreshInterval.value)
      autoStatusRefreshInterval.value = null
    }
    if (mixingTimerId.value) {
      clearInterval(mixingTimerId.value)
      mixingTimerId.value = null
    }

    if (typeof window.showToast === 'function') {
      window.showToast('Auto-dosing stopped successfully', 'success')
    }
  } catch (error) {
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to stop auto-dosing: ' + error.message, 'error')
    }
  }
}

// Utility functions
const getModeIcon = (mode) => {
  switch (mode) {
    case 'auto': return 'fas fa-clock'
    case 'rule': return 'fas fa-robot'
    default: return 'fas fa-hand'
  }
}

const getModeClass = (actuator) => {
  if (actuator.type === 'chiller' && getChillerSurgeStatus(actuator)?.active) {
    return 'surge-protection'
  }
  if (actuator.overrideMode) {
    return 'rule'
  }
  return actuator.mode
}

const getNextRunCountdown = (actuator) => {
  if (!actuator.nextScheduledRun) return 0
  const now = Date.now()

  let nextRun
  if (typeof actuator.nextScheduledRun === 'number') {
    nextRun = actuator.nextScheduledRun
  } else if (typeof actuator.nextScheduledRun === 'string') {
    nextRun = Date.parse(actuator.nextScheduledRun)
  } else {
    return 0
  }

  const countdown = Math.max(0, Math.floor((nextRun - now) / 1000))
  const maxReasonableCountdown = 24 * 60 * 60

  if (countdown > maxReasonableCountdown && actuator.schedule?.interval) {
    const intervalSeconds = (actuator.schedule.interval.hours * 3600) +
      (actuator.schedule.interval.minutes * 60) +
      actuator.schedule.interval.seconds

    if (countdown > intervalSeconds) {
      return intervalSeconds
    }
  }

  return countdown
}

const isScheduledToday = (actuator) => {
  if (!actuator.schedule || !actuator.schedule.enabled) return false
  if (!actuator.schedule.activeDays || actuator.schedule.activeDays.length === 0) return false
  const now = new Date()
  const currentDay = now.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase()
  return actuator.schedule.activeDays.includes(currentDay)
}

const getStatusClass = (actuator) => {
  if (actuator.type === 'fertilizer-pump' || actuator.type === 'ph-pump') {
    if (actuator.enabled === false || actuator.isActive === false) {
      return 'status-disabled'
    } else if (actuator.status === 'active') {
      return 'status-active'
    } else {
      return 'status-idle'
    }
  }
  return `status-${actuator.status}`
}

const isPumpActive = (actuator) => {
  return (actuator.type === 'fertilizer-pump' || actuator.type === 'ph-pump') &&
    actuator.status === 'active'
}

const isWaitingForDispensing = (actuator) => {
  if (!isDispensingFertilizers.value || actuator.type !== 'fertilizer-pump') {
    return false
  }
  // Don't show as waiting if it has an active amount (currently dispensing or completed)
  if (activeFertilizerAmounts.value[actuator.id]) {
    return false
  }
  return waitingFertilizerIds.value.includes(actuator.id)
}
const getActiveFertilizerAmount = (pumpId) => {
  const actuator = actuators.value.find(a => a.id === pumpId)
  if (actuator && actuator.status === 'idle') {
    return null
  }

  if (!isDispensingFertilizers.value) {
    return null
  }

  if (activeFertilizerAmounts.value[pumpId]) {
    return activeFertilizerAmounts.value[pumpId]
  }

  return null
}

const formatTime = (seconds) => {
  if (!seconds) return ''
  const wholeSeconds = Math.floor(seconds)
  const hrs = Math.floor(wholeSeconds / 3600)
  const mins = Math.floor((wholeSeconds % 3600) / 60)
  const secs = wholeSeconds % 60
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

// Format schedule time as HH:MM:SS AM/PM
const formatScheduleTime = (timestamp) => {
  if (!timestamp) return 'N/A'
  const date = new Date(timestamp)
  return date.toLocaleTimeString('en-US', { 
    hour12: true, 
    hour: '2-digit', 
    minute: '2-digit', 
    second: '2-digit' 
  })
}

// Calculate when the currently running actuator will finish
const getRunningUntilTime = (actuator) => {
  if (!actuator.startTime || !actuator.schedule?.duration) return null
  
  const startTime = new Date(actuator.startTime).getTime()
  const durationMs = (
    (actuator.schedule.duration.hours || 0) * 3600 + 
    (actuator.schedule.duration.minutes || 0) * 60 + 
    (actuator.schedule.duration.seconds || 0)
  ) * 1000
  
  return startTime + durationMs
}

// Calculate when the idle actuator will next run
const getIdleUntilTime = (actuator) => {
  if (!actuator.nextScheduledRun) return null
  
  if (typeof actuator.nextScheduledRun === 'number') {
    return actuator.nextScheduledRun
  } else if (typeof actuator.nextScheduledRun === 'string') {
    return Date.parse(actuator.nextScheduledRun)
  }
  
  return null
}

// Status text to match modal display
const getStatusText = () => {
  if (mixingCountdown.value > 0) return 'Mixing'
  if (autoDosingStatus.value === 'mixing') return 'Mixing'
  if (autoDosingStatus.value === 'dispensing') return 'Dispensing'
  if (autoDosingStatus.value === 'delay') return 'Delay'
  if (autoDosingStatus.value === 'checking') return 'Checking EC'
  if (!autoDosingActive.value) return 'Inactive'
  if (autoDosingStatus.value === 'waiting') return 'Monitoring'
  return autoDosingStatus.value ? autoDosingStatus.value.charAt(0).toUpperCase() + autoDosingStatus.value.slice(1) : 'Inactive'
}

// Lifecycle hooks
// Handle fertilizer progress updates (including pH stabilizer)
const handleFertilizerProgress = (event) => {
  const data = event.detail
  if (data.phStabilizerActive !== undefined) {
    isPhStabilizerActive.value = data.phStabilizerActive
    console.log('pH stabilizer status updated via WebSocket:', data.phStabilizerActive)
  }
}

onMounted(async () => {
  try {
    const { data } = await axios.get(`${API_URL}/actuators/status`)
    if (data.success) {
      actuators.value = data.data.map(actuator => ({
        ...actuator,
        icon: getActuatorIcon(actuator.type, actuator.direction),
        remainingTime: actuator.remainingTime || 0
      }))
      
      // CRITICAL FIX: Restore fertilizer dispensing state from database flags
      const hasActiveManualDispensing = actuators.value.some(a => a.manualDispensingActive || a.partOfCombinedDispensing)
      if (hasActiveManualDispensing) {
        console.log('Restoring fertilizer dispensing state from database')
        isDispensingFertilizers.value = true
        
        // Restore individual fertilizer states
        actuators.value.forEach(actuator => {
          if (actuator.type === 'fertilizer-pump') {
            if (actuator.manualDispensingActive || actuator.partOfCombinedDispensing) {
              if (actuator.status === 'active' && actuator.remainingTime > 0) {
                // This fertilizer is currently dispensing
                activeFertilizerAmounts.value[actuator.id] = actuator.actualAmount || 0
                startDispensingTimer(actuator.remainingTime)
              }
            }
          }
        })
        
        // Restore fertilizer & pH stabilizer modal state if needed
        populateFertilizerPumps()
      }
      
      // Also check fertilizer dispensing status via dedicated API
      try {
        const fertilizerStatusResponse = await axios.get(`${API_URL}/actuators/fertilizer-status`)
        if (fertilizerStatusResponse.data.success) {
          const { isActive, activeFertilizers, hasActiveFertilizers, 
                  phStabilizerActive, activePhPumps, hasActivePhPumps, anySystemActive } = fertilizerStatusResponse.data.data
          
          if (isActive || hasActiveFertilizers) {
            console.log('Fertilizer dispensing is active according to backend')
            isDispensingFertilizers.value = true
            
            // Update individual fertilizer amounts
            activeFertilizers.forEach(fertilizer => {
              if (fertilizer.actualAmount) {
                activeFertilizerAmounts.value[fertilizer.id] = fertilizer.actualAmount
              }
            })
          }
          
          // Handle pH stabilizer status
          if (phStabilizerActive || hasActivePhPumps) {
            console.log('pH stabilizer is active according to backend')
            isPhStabilizerActive.value = true
            
            // Update pH pump amounts
            if (activePhPumps) {
              activePhPumps.forEach(phPump => {
                if (phPump.actualAmount) {
                  activePhPumpAmounts.value[phPump.id] = phPump.actualAmount
                }
              })
            }
          } else {
            isPhStabilizerActive.value = false
          }
        }
      } catch (fertilizerError) {
        console.warn('Could not check fertilizer dispensing status:', fertilizerError)
      }
    }
  } catch (error) {
    window.showToast('Something went wrong!', 'error')
  }

  // Initial data will come via WebSocket - removed polling
  // await fetchLatestSensorReadings() - Now using WebSocket
  
  // Set up WebSocket sensor update listener
  addSensorUpdateListener(handleSensorUpdate)
  
  // Add fertilizer progress listener to detect pH stabilizer status
  window.addEventListener('fertilizer-progress', handleFertilizerProgress)
  
  connectWebSocket()
  populateFertilizerPumps()
  
  // CRITICAL FIX: Start local countdown timer for UI updates
  startLocalCountdown()
  
  // Initialize auto-dosing state
  await initializeAutoDosingState()

  // Enhanced auto-dosing monitor that checks more frequently
  const autoDosingMonitor = setInterval(async () => {
    if (!autoDosingActive.value) {
      await initializeAutoDosingState()
    } else {
      // If auto-dosing is active but monitoring stopped, restart it
      if (!autoStatusRefreshInterval.value) {
        autoStatusRefreshInterval.value = setInterval(updateAutoDosingStatus, 5000)
      }
    }
  }, 15000) // Check every 15 seconds

  // Store cleanup function
  onUnmounted(() => {
    clearInterval(ecUpdateInterval)
    clearInterval(autoDosingMonitor)
    stopDispensingTimer()
    stopMixingTimer()
    
    // Clean up sensor update listener
    removeSensorUpdateListener(handleSensorUpdate)
    
    // Clean up fertilizer progress listener
    window.removeEventListener('fertilizer-progress', handleFertilizerProgress)
    
    if (nextCheckTimerId.value) {
      clearInterval(nextCheckTimerId.value)
    }
    if (autoStatusRefreshInterval.value) {
      clearInterval(autoStatusRefreshInterval.value)
    }
  })
})

onUnmounted(() => {
  if (ws.value) {
    ws.value.close()
  }
  if (countdownInterval) {
    clearInterval(countdownInterval)
  }
  
  // CRITICAL FIX: Clean up local countdown timer
  stopLocalCountdown()
  
  // Clean up all timers
  stopDispensingTimer()
  stopMixingTimer()
  
  if (nextCheckTimerId.value) {
    clearInterval(nextCheckTimerId.value)
  }
  if (autoStatusRefreshInterval.value) {
    clearInterval(autoStatusRefreshInterval.value)
  }
  
  dispensingInitiator.value = false
})

// Watchers
watch(() => actuators.value, (newActuators) => {
  newActuators.forEach(actuator => {
    if (actuator.type === 'ph-pump' && actuator.status === 'idle') {
      if (activePhPumpAmounts.value[actuator.id]) {
        delete activePhPumpAmounts.value[actuator.id]
      }
    }
    if (actuator.type === 'fertilizer-pump' && actuator.status === 'idle') {
      if (activeFertilizerAmounts.value[actuator.id]) {
        delete activeFertilizerAmounts.value[actuator.id]
      }
    }
  })
}, { deep: true })

// CRITICAL FIX: Handle actuator updates from modals
const handleActuatorUpdate = async (updatedActuator) => {
  const index = actuators.value.findIndex(a => a.id === updatedActuator.id)
  if (index !== -1) {

    
    const wasActive = actuators.value[index].status === 'active'
    const wasPaused = actuators.value[index].status === 'paused'
    const nowActive = updatedActuator.status === 'active'
    const nowPaused = updatedActuator.status === 'paused'
    
    // SURGE PROTECTION CHECK: Only when starting a chiller
    if (updatedActuator.type === 'chiller' && nowActive && !wasActive && !wasPaused) {

      
      const canStart = await handleChillerActivation(updatedActuator, true)
      if (!canStart) {

        // Don't update the actuator status if surge protection blocks it
        return
      }
    }
    
    // Update the actuator
    actuators.value[index] = {
      ...updatedActuator,
      icon: getActuatorIcon(updatedActuator.type, updatedActuator.direction),
      remainingTime: Number(updatedActuator.remainingTime) || 0
    }
    
    // Restart countdown timer if status changed to active or resumed from pause
    if ((nowActive && !wasActive) || (nowActive && wasPaused)) {
      stopLocalCountdown()
      startLocalCountdown()
    }
    
    // Force reactivity update
    actuators.value = [...actuators.value]
  }
}
</script>

<style scoped>
/* ======= BASE STYLES ======= */
.actuators-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
  padding: 0.5rem;
}

.actuator-card {
  position: relative;
  background: var(--card-bg);
  border-radius: 12px;
  border: 1px solid var(--border-color);
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
  min-width: 0;
}

.actuator-content {
  padding: 1rem;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  min-height: 80px;
}

.actuator-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.25rem;
  flex-wrap: wrap;
}

.actuator-name {
  flex: 1;
  min-width: 0;
  word-wrap: break-word;
  overflow-wrap: break-word;
}

/* ======= STATUS INDICATORS ======= */
.mode-badge {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 0.9rem;
  flex-shrink: 0;
}

.mode-badge.auto {
  background: #52b788;
}

.mode-badge.manual {
  background: var(--bs-primary);
}

.mode-badge.rule {
  background: #6c757d;
  animation: pulse 2s infinite;
}

.mode-badge.surge-protection {
  background: #ffc107;
  color: #856404;
}

.status-bullet {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.status-active {
  background-color: #52b788;
}

.status-idle {
  background-color: #FFA500;
}

.status-paused {
  background-color: #4361ee;
}

.status-disabled {
  background-color: #6c757d;
}

.status-label {
  font-size: 0.75rem;
  background-color: #52b788;
  color: white;
  padding: 2px 6px;
  border-radius: 10px;
  margin-left: auto;
  animation: pulse 1.5s infinite;
  white-space: nowrap;
  flex-shrink: 0;
}

.status-label.waiting {
  background-color: #4361ee;
  animation: pulse 1.5s infinite;
}

@keyframes pulse {
  0% {
    opacity: 0.7;
  }
  50% {
    opacity: 1;
  }
  100% {
    opacity: 0.7;
  }
}

/* ======= ICON STYLES ======= */
.actuator-icon {
  font-size: 1.4rem;
  width: 28px;
  text-align: center;
  transition: all 0.3s ease;
}

[data-actuator-type="chiller"] .actuator-icon {
  color: #00b4d8;
}

[data-actuator-type="fan"] .actuator-icon {
  color: #4361ee;
}

[data-actuator-type="sensor-pump"] .actuator-icon {
  color: #7209b7;
}

[data-actuator-type="ph-pump"] .actuator-icon {
  color: #f72585;
}

.status-idle .actuator-icon {
  opacity: 0.5;
}

/* ======= TIMER DISPLAY ======= */
.timer-display {
  margin-top: 0.5rem;
  padding: 0.25rem 0.75rem;
  border-radius: 4px;
  font-family: monospace;
  font-size: 0.85rem;
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

.timer-label {
  font-weight: 500;
  color: var(--text-color);
  margin-right: 0.25rem;
}

.timer-value {
  font-family: monospace;
  font-weight: 500;
}

/* Schedule time display for reduced system processing */
.schedule-time-display {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
}

.schedule-time-display .timer-value {
  color: var(--primary-color, #4361ee);
  font-weight: 600;
}

/* ======= MODAL STYLES ======= */
.legend-modal {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.legend-modal-content {
  background-color: var(--card-bg);
  border-radius: 12px;
  width: 90%;
  max-width: 400px;
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.3);
  overflow: hidden;
}

.legend-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem;
  border-bottom: 1px solid var(--border-color);
}

.legend-modal-header h5 {
  margin: 0;
  font-weight: 600;
}

.legend-modal-close {
  background: transparent;
  border: none;
  font-size: 1.5rem;
  cursor: pointer;
  color: var(--text-muted);
  padding: 0;
  line-height: 1;
  transition: color 0.2s ease;
}

.legend-modal-close:hover {
  color: var(--text-color);
}

.legend-modal-body {
  padding: 1.5rem;
}

.status-legend {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.legend-item {
  display: flex;
  align-items: flex-start;
  gap: 1rem;
}

.legend-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  display: inline-block;
  margin-top: 4px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  flex-shrink: 0;
}

.legend-dot.status-active {
  background-color: #52b788;
}

.legend-dot.status-idle {
  background-color: #FFA500;
}

.legend-dot.status-paused {
  background-color: #4361ee;
}

.legend-dot.status-disabled {
  background-color: #6c757d;
}

.legend-dot.surge-protection-active {
  background-color: #ffc107;
  border-color: #e0a800;
}

.legend-description {
  color: var(--text-muted);
  font-size: 0.9rem;
  margin-top: 0.25rem;
}

/* ======= INTERACTIVE ELEMENTS ======= */
.clickable {
  cursor: pointer;
  transition: all 0.3s ease;
}

.clickable:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 12px rgba(0, 0, 0, 0.15);
}

.disabled {
  opacity: 0.6;
  cursor: not-allowed !important;
}

.disabled:hover {
  transform: none;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
}

/* ======= SPECIAL STATES ======= */
.rule-controlled {
  border-color: #6c757d;
  background: rgba(108, 117, 125, 0.05);
}

.surge-protection-active {
  border-color: #ffc107;
  background: rgba(255, 193, 7, 0.05);
}

.dispensing-disabled {
  opacity: 0.7;
  pointer-events: none;
}

.dispensing-disabled::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.05);
  border-radius: 12px;
  z-index: 1;
}

.waiting-fertilizer {
  background-color: rgba(67, 97, 238, 0.05);
}

/* ======= DOSE AMOUNT DISPLAY ======= */
.dose-amount {
  background-color: #e0f2f1;
  color: #00796b;
  border-radius: 12px;
  padding: 2px 8px;
  font-size: 0.75rem;
  font-weight: 600;
  margin-left: 8px;
  border: 1px solid #b2dfdb;
  white-space: nowrap;
}

:deep(.dark-mode) .dose-amount {
  background-color: rgba(0, 121, 107, 0.2);
  color: #4db6ac;
  border-color: #00796b;
}

/* ======= RULE CONTROL MESSAGE ======= */
.rule-control-message {
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: rgba(108, 117, 125, 0.1);
  border-radius: 6px;
  border: 1px solid rgba(108, 117, 125, 0.2);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.rule-info {
  display: flex;
  align-items: center;
  color: var(--text-color-secondary);
  font-size: 0.85rem;
  flex: 1;
  min-width: 0;
}

.rule-info i {
  color: #6c757d;
  font-size: 0.9rem;
}

.btn-force-stop {
  background: #dc3545;
  border: 1px solid #dc3545;
  color: white;
  padding: 0.25rem 0.5rem;
  font-size: 0.75rem;
  font-weight: 500;
  border-radius: 4px;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  white-space: nowrap;
  flex-shrink: 0;
}

.btn-force-stop:hover:not(:disabled) {
  background: #c82333;
  border-color: #bd2130;
  color: white;
  transform: translateY(-1px);
  box-shadow: 0 2px 4px rgba(220, 53, 69, 0.3);
}

.btn-force-stop:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}

/* ======= SURGE PROTECTION ======= */
.chiller-surge-warning {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 1050;
  max-width: 400px;
  animation: slideInRight 0.3s ease;
}

@keyframes slideInRight {
  from {
    transform: translateX(100%);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

.surge-stop-btn {
  position: absolute;
  top: 0.5rem;
  left: 0.5rem;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #dc3545;
  border: 2px solid white;
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.8rem;
  cursor: pointer;
  transition: all 0.3s ease;
  z-index: 10;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  animation: surgeBtnFadeIn 0.3s ease, surgeBtnPulse 2s infinite 1s;
}

.surge-stop-btn:hover {
  background: #c82333;
  transform: scale(1.1);
  box-shadow: 0 4px 8px rgba(220, 53, 69, 0.3);
}

.surge-stop-btn:active {
  transform: scale(0.95);
}

@keyframes surgeBtnFadeIn {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes surgeBtnPulse {
  0%, 100% {
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  }
  50% {
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2), 0 0 0 4px rgba(220, 53, 69, 0.3);
  }
}

.surge-protection-active .mode-badge {
  right: 0.5rem;
  left: auto;
}

/* ======= HEADER STYLES ======= */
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

.status-help .btn {
  padding: 0.25rem 0.5rem;
  color: white;
  border-color: rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.1);
  transition: all 0.2s ease;
}

.status-help .btn:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.5);
  color: white;
}

/* ======= RESPONSIVE STYLES ======= */
@media (max-width: 992px) {
  .actuators-grid {
    gap: 0.875rem;
  }
  
  .actuator-content {
    padding: 0.875rem;
  }
  
  .actuator-header {
    gap: 0.625rem;
  }
  
  .actuator-name {
    font-size: 0.9rem;
    line-height: 1.2;
  }
  
  .mode-badge {
    width: 30px;
    height: 30px;
    font-size: 0.85rem;
  }
  
  .actuator-icon {
    font-size: 1.3rem;
    width: 26px;
  }
}

@media (max-width: 768px) {
  .actuators-grid {
    gap: 0.75rem;
  }
  
  .actuator-content {
    padding: 0.75rem;
    min-height: 75px;
  }
  
  .actuator-header {
    gap: 0.5rem;
    margin-bottom: 0.375rem;
  }
  
  .actuator-name {
    font-size: 0.85rem;
    line-height: 1.1;
  }
  
  .mode-badge {
    width: 28px;
    height: 28px;
    font-size: 0.8rem;
    top: 0.375rem;
    right: 0.375rem;
  }
  
  .actuator-icon {
    font-size: 1.2rem;
    width: 24px;
  }
  
  .timer-display {
    font-size: 0.75rem;
    padding: 0.2rem 0.5rem;
    gap: 0.25rem;
    margin-top: 0.375rem;
  }
  
  .dose-amount {
    font-size: 0.7rem;
    padding: 1px 6px;
    margin-left: 6px;
  }
  
  .status-label {
    font-size: 0.7rem;
    padding: 1px 4px;
  }
  
  .rule-control-message {
    flex-direction: column;
    align-items: stretch;
    gap: 0.75rem;
  }
  
  .rule-info {
    justify-content: center;
    text-align: center;
  }
  
  .btn-force-stop {
    align-self: center;
    min-width: 120px;
    justify-content: center;
  }
  
  .chiller-surge-warning {
    top: 10px;
    right: 10px;
    left: 10px;
    max-width: none;
  }
}

@media (max-width: 576px) {
  .actuators-grid {
    gap: 0.625rem;
    padding: 0.375rem;
  }
  
  .actuator-content {
    padding: 0.625rem;
    min-height: 70px;
  }
  
  .actuator-header {
    gap: 0.375rem;
    margin-bottom: 0.25rem;
  }
  
  .actuator-name {
    font-size: 0.8rem;
    line-height: 1;
  }
  
  .mode-badge {
    width: 24px;
    height: 24px;
    font-size: 0.7rem;
    top: 0.25rem;
    right: 0.25rem;
  }
  
  .actuator-icon {
    font-size: 1rem;
    width: 20px;
  }
  
  .timer-display {
    font-size: 0.7rem;
    padding: 0.15rem 0.4rem;
    margin-top: 0.25rem;
  }
  
  .timer-label,
  .timer-value {
    font-size: 0.65rem;
  }
  
  .dose-amount {
    font-size: 0.65rem;
    padding: 1px 4px;
    margin-left: 4px;
  }
  
  .status-label {
    font-size: 0.65rem;
    padding: 1px 3px;
  }
  
  .rule-control-message {
    flex-direction: column;
    align-items: stretch;
    gap: 0.75rem;
  }
  
  .rule-info {
    justify-content: center;
    text-align: center;
  }
  
  .btn-force-stop {
    align-self: center;
    min-width: 120px;
    justify-content: center;
  }
  
  .chiller-surge-warning {
    top: 10px;
    right: 10px;
    left: 10px;
    max-width: none;
  }
}

@media (max-width: 480px) {
  .actuators-grid {
    gap: 0.5rem;
    padding: 0.25rem;
  }
  
  .actuator-content {
    padding: 0.5rem;
    min-height: 65px;
  }
  
  .actuator-header {
    gap: 0.25rem;
    margin-bottom: 0.2rem;
  }
  
  .actuator-name {
    font-size: 0.75rem;
    line-height: 0.95;
  }
  
  .mode-badge {
    width: 20px;
    height: 20px;
    font-size: 0.6rem;
    top: 0.2rem;
    right: 0.2rem;
  }
  
  .actuator-icon {
    font-size: 0.9rem;
    width: 18px;
  }
  
  .timer-display {
    font-size: 0.65rem;
    padding: 0.1rem 0.3rem;
    margin-top: 0.2rem;
  }
  
  .timer-label,
  .timer-value {
    font-size: 0.6rem;
  }
  
  .dose-amount {
    font-size: 0.6rem;
    padding: 1px 3px;
    margin-left: 3px;
  }
  
  .status-label {
    font-size: 0.6rem;
    padding: 1px 2px;
  }
  
  .surge-stop-btn {
    width: 22px;
    height: 22px;
    font-size: 0.65rem;
    top: 0.2rem;
    left: 0.2rem;
  }
  
  .surge-protection-active .mode-badge {
    right: 0.2rem;
  }
}

/* ======= DARK MODE SUPPORT ======= */
:deep(.dark-mode) .dispensing-disabled::after {
  background: rgba(255, 255, 255, 0.05);
}

:deep(.dark-mode) .rule-control-message {
  background: rgba(108, 117, 125, 0.15);
  border-color: rgba(108, 117, 125, 0.3);
}

:deep(.dark-mode) .rule-info {
  color: var(--text-color-secondary-dark);
}

:deep(.dark-mode) .rule-info i {
  color: #adb5bd;
}

:deep(.dark-mode) .surge-stop-btn {
  border-color: rgba(255, 255, 255, 0.8);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.4);
}

:deep(.dark-mode) .surge-stop-btn:hover {
  box-shadow: 0 4px 8px rgba(220, 53, 69, 0.4);
}

@keyframes surgeBtnPulseDark {
  0%, 100% {
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.4);
  }
  50% {
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.4), 0 0 0 4px rgba(220, 53, 69, 0.4);
  }
}

:deep(.dark-mode) .surge-stop-btn {
  animation: surgeBtnFadeIn 0.3s ease, surgeBtnPulseDark 2s infinite 1s;
}
</style>