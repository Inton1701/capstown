<template>
  <div class="modal fade" id="surgeProtectionModal" data-bs-backdrop="static" tabindex="-1">
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header bg-warning text-dark">
          <h5 class="modal-title" style="color:white;">
            <i class="fas fa-exclamation-triangle me-2" style="color:white;"></i>
            Bypass Chiller Surge Protection
          </h5>
          <button type="button" class="btn-close" @click="closeSurgeProtectionModal"></button>
        </div>
        <div class="modal-body">
          <div v-if="selectedSurgeActuator" class="surge-protection-details">
            <div class="alert alert-warning d-flex align-items-center mb-3">
              <i class="fas fa-snowflake me-3 fs-4"></i>
              <div>
                <h6 class="alert-heading mb-1">{{ selectedSurgeActuator.name }}</h6>
                <small class="text-muted">{{ surgeBypassReason }}</small>
              </div>
            </div>

            <div class="surge-status-info">
              <div class="info-item">
                <i class="fas fa-clock text-warning me-2"></i>
                <span class="info-label">Time Remaining:</span>
                <span class="info-value">{{ formatSurgeTimeRemaining() }}</span>
              </div>

              <div class="info-item">
                <i class="fas fa-shield-alt text-info me-2"></i>
                <span class="info-label">Protection Delay:</span>
                <span class="info-value">{{ getSurgeProtectionDelay() }} minutes</span>
              </div>

              <div class="info-item">
                <i class="fas fa-history text-secondary me-2"></i>
                <span class="info-label">Last Stopped:</span>
                <span class="info-value">{{ formatLastStoppedTime() }}</span>
              </div>
            </div>

            <div class="surge-explanation mt-3">
              <h6><i class="fas fa-info-circle text-primary me-2"></i>Why is this protection active?</h6>
              <p class="small text-muted mb-2">
                Surge protection prevents the chiller from starting immediately after being stopped.
                This protects the compressor from damage that can occur when restarting too quickly.
              </p>
              <div class="alert alert-danger small mb-0">
                <i class="fas fa-exclamation-triangle me-2"></i>
                <strong>Warning:</strong> Bypassing this protection should only be done in emergency situations
                as it may damage the equipment and void warranty.
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" @click="closeSurgeProtectionModal">
            <i class="fas fa-times me-2"></i>Cancel
          </button>
          <button type="button" class="btn btn-danger" @click="confirmSurgeProtectionBypass"
            :disabled="isBypassingProtection">
            <i class="fas me-2" :class="isBypassingProtection ? 'fa-spinner fa-spin' : 'fa-exclamation-triangle'"></i>
            {{ isBypassingProtection ? 'Bypassing...' : 'Emergency Bypass' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onUnmounted } from 'vue'
import { Modal } from 'bootstrap'
import axios from 'axios'

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000'

// Props and emits
const emit = defineEmits(['bypass-confirmed', 'modal-closed'])

// Modal state
const selectedSurgeActuator = ref(null)
const surgeBypassReason = ref('')
const isBypassingProtection = ref(false)
const surgeProtectionModal = ref(null)

// Methods
const openSurgeProtectionModal = (actuator, reason = 'Emergency bypass') => {
  selectedSurgeActuator.value = actuator
  surgeBypassReason.value = reason

  const modalElement = document.getElementById('surgeProtectionModal')
  if (modalElement) {
    surgeProtectionModal.value = new Modal(modalElement)
    surgeProtectionModal.value.show()
  }
}

const closeSurgeProtectionModal = () => {
  if (surgeProtectionModal.value) {
    surgeProtectionModal.value.hide()
  }
  selectedSurgeActuator.value = null
  surgeBypassReason.value = ''
  isBypassingProtection.value = false
  emit('modal-closed')
}

const confirmSurgeProtectionBypass = async () => {
  if (!selectedSurgeActuator.value) return

  isBypassingProtection.value = true

  try {
    const response = await axios.post(`${API_URL}/actuators/${selectedSurgeActuator.value.id}/chiller/surge-protection/bypass`, {
      reason: surgeBypassReason.value
    })

    if (response.data.success) {
      if (typeof window.showToast === 'function') {
        window.showToast('Surge protection bypassed - use with caution!', 'warning')
      }

      emit('bypass-confirmed', {
        actuator: selectedSurgeActuator.value,
        updatedData: response.data.data.actuator
      })

      closeSurgeProtectionModal()
    }
  } catch (error) {
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to bypass surge protection: ' + error.message, 'error')
    }
  } finally {
    isBypassingProtection.value = false
  }
}

// Helper methods
const formatSurgeTimeRemaining = () => {
  if (!selectedSurgeActuator.value) return 'N/A'
  const surgeStatus = getChillerSurgeStatus(selectedSurgeActuator.value)
  if (!surgeStatus?.active) return 'N/A'

  const minutes = Math.floor(surgeStatus.remainingSeconds / 60)
  const seconds = surgeStatus.remainingSeconds % 60
  return `${minutes}m ${seconds}s`
}

const getSurgeProtectionDelay = () => {
  if (!selectedSurgeActuator.value?.chillerSettings) return 'N/A'
  return Math.floor((selectedSurgeActuator.value.chillerSettings.surgeProtectionDelay || 300) / 60)
}

const formatLastStoppedTime = () => {
  if (!selectedSurgeActuator.value?.chillerSettings?.lastStoppedTime) return 'N/A'
  const lastStopped = new Date(selectedSurgeActuator.value.chillerSettings.lastStoppedTime)
  return lastStopped.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

const getChillerSurgeStatus = (actuator) => {
  if (actuator.type !== 'chiller') return null

  const settings = actuator.chillerSettings
  if (!settings?.surgeProtectionEnabled) {
    return { active: false, disabled: true, message: 'Surge protection is disabled' }
  }

  if (!settings?.lastStoppedTime) return null

  const now = Date.now()
  const lastStopped = new Date(settings.lastStoppedTime).getTime()
  const delayMs = (settings.surgeProtectionDelay || 300) * 1000
  const timeSinceStop = now - lastStopped

  if (timeSinceStop < delayMs) {
    const remainingSeconds = Math.ceil((delayMs - timeSinceStop) / 1000)
    const remainingMinutes = Math.ceil(remainingSeconds / 60)
    return {
      active: true,
      remainingSeconds,
      remainingMinutes,
      message: `Surge protection: ${remainingMinutes}min remaining`
    }
  }

  return null
}

// Expose methods for parent component
defineExpose({
  openSurgeProtectionModal,
  closeSurgeProtectionModal
})

onUnmounted(() => {
  if (surgeProtectionModal.value) {
    try {
      surgeProtectionModal.value.dispose()
    } catch (error) {
      console.error('Error disposing surge protection modal:', error)
    }
  }
})
</script>

<style scoped>
.surge-protection-details {
  font-size: 0.95rem;
}

.surge-status-info {
  background: rgba(255, 193, 7, 0.1);
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
}

.info-item {
  display: flex;
  align-items: center;
  margin-bottom: 0.75rem;
  gap: 0.5rem;
}

.info-item:last-child {
  margin-bottom: 0;
}

.info-label {
  font-weight: 500;
  color: var(--text-color);
  min-width: 120px;
}

.info-value {
  font-weight: 600;
  color: var(--text-color);
  font-family: monospace;
}

.surge-explanation {
  border-top: 1px solid var(--border-color);
  padding-top: 1rem;
}

.surge-explanation h6 {
  margin-bottom: 0.75rem;
  font-weight: 600;
}

.modal-header.bg-warning {
  border-bottom: 1px solid rgba(255, 193, 7, 0.3);
}

.modal-header.bg-warning .modal-title {
  color: #856404;
  font-weight: 600;
}

.modal-header.bg-warning .btn-close {
  filter: none;
  opacity: 0.8;
}

.modal-header.bg-warning .btn-close:hover {
  opacity: 1;
}

/* Dark mode support */
:deep(.dark-mode) .surge-status-info {
  background: rgba(255, 193, 7, 0.15);
}

:deep(.dark-mode) .modal-header.bg-warning {
  background-color: rgba(255, 193, 7, 0.2) !important;
  border-color: rgba(255, 193, 7, 0.4);
}

:deep(.dark-mode) .modal-header.bg-warning .modal-title {
  color: #ffeaa7;
}

:deep(.dark-mode) .info-label,
:deep(.dark-mode) .info-value {
  color: var(--text-color-dark);
}

/* Responsive adjustments */
@media (max-width: 768px) {
  .surge-status-info {
    padding: 0.75rem;
  }

  .info-item {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
  }

  .info-label {
    min-width: auto;
    font-size: 0.85rem;
  }

  .info-value {
    font-size: 0.9rem;
  }
}

@media (max-width: 576px) {
  .modal-dialog {
    margin: 1rem;
  }

  .surge-protection-details {
    font-size: 0.9rem;
  }

  .modal-footer {
    flex-direction: column;
    gap: 0.5rem;
  }

  .modal-footer .btn {
    width: 100%;
    justify-content: center;
  }
}
</style>
