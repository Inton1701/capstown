<template>
  <div v-if="show" class="modal fade show d-block" tabindex="-1">
    <div class="modal-dialog modal-lg">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            <i class="fas fa-key me-2"></i>
            Change Credentials - {{ user?.displayName }}
          </h5>
          <button type="button" class="btn-close" @click="$emit('close')"></button>
        </div>
        <div class="modal-body">
          <!-- Credential Type Selection -->
          <div class="credential-type-selection mb-4">
            <h6 class="mb-3">Select Credential Type</h6>
            <div class="btn-group w-100" role="group">
              <input type="radio" class="btn-check" id="type-pin" value="pin" v-model="credentialType">
              <label class="btn btn-outline-primary" for="type-pin">
                <i class="fas fa-hashtag me-2"></i>PIN Code
              </label>
              
              <input type="radio" class="btn-check" id="type-pattern" value="pattern" v-model="credentialType">
              <label class="btn btn-outline-primary" for="type-pattern">
                <i class="fas fa-draw-polygon me-2"></i>Pattern Lock
              </label>
              
              <input type="radio" class="btn-check" id="type-password" value="password" v-model="credentialType">
              <label class="btn btn-outline-primary" for="type-password">
                <i class="fas fa-lock me-2"></i>Password
              </label>
            </div>
          </div>

          <!-- Current Credentials Verification -->
          <div class="current-credentials mb-4">
            <h6 class="mb-3">Verify Current Credentials</h6>
            <div class="alert alert-info">
              <i class="fas fa-info-circle me-2"></i>
              Please verify your current credentials to proceed with the change.
            </div>
            
            <!-- PIN Verification -->
            <div v-if="credentialType === 'pin'" class="current-pin">
              <label class="form-label">Current PIN</label>
              <input 
                type="password" 
                v-model="currentCredentials.pin" 
                class="form-control" 
                maxlength="4" 
                pattern="\d{4}"
                placeholder="Enter current 4-digit PIN"
              >
            </div>
            
            <!-- Pattern Verification -->
            <div v-else-if="credentialType === 'pattern'" class="current-pattern">
              <label class="form-label">Current Pattern</label>
              <div class="pattern-grid">
                <div 
                  v-for="i in 9" 
                  :key="i" 
                  class="pattern-dot"
                  :class="{ active: currentPattern.includes(i) }"
                  @click="togglePatternDot(i, 'current')"
                >
                  {{ i }}
                </div>
              </div>
              <small class="text-muted">Draw your current pattern by clicking the dots</small>
            </div>
            
            <!-- Password Verification -->
            <div v-else-if="credentialType === 'password'" class="current-password">
              <label class="form-label">Current Password</label>
              <input 
                type="password" 
                v-model="currentCredentials.password" 
                class="form-control"
                placeholder="Enter current password"
              >
            </div>
          </div>

          <!-- New Credentials -->
          <div class="new-credentials">
            <h6 class="mb-3">Set New Credentials</h6>
            
            <!-- New PIN -->
            <div v-if="credentialType === 'pin'" class="new-pin">
              <div class="row g-3">
                <div class="col-md-6">
                  <label class="form-label">New PIN</label>
                  <input 
                    type="password" 
                    v-model="newCredentials.pin" 
                    class="form-control" 
                    maxlength="4" 
                    pattern="\d{4}"
                    placeholder="Enter new 4-digit PIN"
                  >
                </div>
                <div class="col-md-6">
                  <label class="form-label">Confirm PIN</label>
                  <input 
                    type="password" 
                    v-model="newCredentials.confirmPin" 
                    class="form-control" 
                    maxlength="4" 
                    pattern="\d{4}"
                    placeholder="Confirm new PIN"
                  >
                </div>
              </div>
              <div v-if="newCredentials.pin && newCredentials.confirmPin && newCredentials.pin !== newCredentials.confirmPin" 
                   class="text-danger mt-2">
                PINs do not match
              </div>
            </div>
            
            <!-- New Pattern -->
            <div v-else-if="credentialType === 'pattern'" class="new-pattern">
              <label class="form-label">New Pattern</label>
              <div class="pattern-grid">
                <div 
                  v-for="i in 9" 
                  :key="i" 
                  class="pattern-dot"
                  :class="{ active: newPattern.includes(i) }"
                  @click="togglePatternDot(i, 'new')"
                >
                  {{ i }}
                </div>
              </div>
              <small class="text-muted">Draw your new pattern by clicking the dots (minimum 4 dots)</small>
              <div v-if="newPattern.length > 0 && newPattern.length < 4" class="text-warning mt-2">
                Pattern must contain at least 4 dots
              </div>
            </div>
            
            <!-- New Password -->
            <div v-else-if="credentialType === 'password'" class="new-password">
              <div class="row g-3">
                <div class="col-md-6">
                  <label class="form-label">New Password</label>
                  <input 
                    type="password" 
                    v-model="newCredentials.password" 
                    class="form-control"
                    placeholder="Enter new password"
                  >
                </div>
                <div class="col-md-6">
                  <label class="form-label">Confirm Password</label>
                  <input 
                    type="password" 
                    v-model="newCredentials.confirmPassword" 
                    class="form-control"
                    placeholder="Confirm new password"
                  >
                </div>
              </div>
              <div v-if="newCredentials.password && newCredentials.confirmPassword && newCredentials.password !== newCredentials.confirmPassword" 
                   class="text-danger mt-2">
                Passwords do not match
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" @click="$emit('close')">Cancel</button>
          <button type="button" class="btn btn-primary" @click="handleSave" :disabled="!canSave">
            <i class="fas fa-save me-2"></i>
            Update Credentials
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, defineEmits, defineProps } from 'vue'

const props = defineProps({
  show: Boolean,
  user: Object,
  credentialType: {
    type: String,
    default: 'pin'
  }
})

const emit = defineEmits(['save', 'close'])

const credentialType = ref(props.credentialType || 'pin')
const currentCredentials = ref({
  pin: '',
  password: ''
})
const newCredentials = ref({
  pin: '',
  confirmPin: '',
  password: '',
  confirmPassword: ''
})
const currentPattern = ref([])
const newPattern = ref([])

// Watch for credential type prop changes
watch(() => props.credentialType, (newType) => {
  if (newType) {
    credentialType.value = newType
  }
})

// Reset form when modal opens/closes
watch(() => props.show, (show) => {
  if (show) {
    resetForm()
  }
})

const canSave = computed(() => {
  if (credentialType.value === 'pin') {
    return currentCredentials.value.pin && 
           newCredentials.value.pin && 
           newCredentials.value.confirmPin &&
           newCredentials.value.pin === newCredentials.value.confirmPin &&
           newCredentials.value.pin.length === 4
  } else if (credentialType.value === 'pattern') {
    return currentPattern.value.length > 0 && 
           newPattern.value.length >= 4
  } else if (credentialType.value === 'password') {
    return currentCredentials.value.password && 
           newCredentials.value.password && 
           newCredentials.value.confirmPassword &&
           newCredentials.value.password === newCredentials.value.confirmPassword
  }
  return false
})

const togglePatternDot = (dotNumber, type) => {
  const pattern = type === 'current' ? currentPattern : newPattern
  const index = pattern.value.indexOf(dotNumber)
  
  if (index > -1) {
    pattern.value.splice(index, 1)
  } else {
    pattern.value.push(dotNumber)
  }
}

const resetForm = () => {
  currentCredentials.value = {
    pin: '',
    password: ''
  }
  newCredentials.value = {
    pin: '',
    confirmPin: '',
    password: '',
    confirmPassword: ''
  }
  currentPattern.value = []
  newPattern.value = []
}

const handleSave = () => {
  const data = {
    credentialType: credentialType.value
  }
  
  if (credentialType.value === 'pin') {
    data.currentPin = currentCredentials.value.pin
    data.newPin = newCredentials.value.pin
  } else if (credentialType.value === 'pattern') {
    data.currentPattern = currentPattern.value
    data.newPattern = newPattern.value
  } else if (credentialType.value === 'password') {
    data.currentPassword = currentCredentials.value.password
    data.newPassword = newCredentials.value.password
  }
  
  emit('save', data)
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

.btn-check:checked + .btn {
  background-color: var(--accent-color);
  border-color: var(--accent-color);
  color: white;
}

.pattern-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
  max-width: 200px;
  margin: 1rem 0;
}

.pattern-dot {
  width: 50px;
  height: 50px;
  border: 2px solid var(--border-color);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  background: var(--card-bg);
  color: var(--text-color);
  transition: all 0.3s ease;
  font-weight: 600;
}

.pattern-dot:hover {
  border-color: var(--accent-color);
  background: var(--glass-effect);
}

.pattern-dot.active {
  background: var(--accent-color);
  border-color: var(--accent-color);
  color: white;
}

.alert {
  background: rgba(0, 123, 255, 0.1);
  border: 1px solid rgba(0, 123, 255, 0.2);
  color: var(--text-color);
}

/* Dark mode adjustments */
.dark-mode .modal-content {
  background: var(--card-bg);
}

.dark-mode .form-control {
  background: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
}

.dark-mode .pattern-dot {
  background: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
}

.dark-mode .alert {
  background: rgba(0, 123, 255, 0.1);
  border-color: rgba(0, 123, 255, 0.2);
  color: var(--text-color);
}
</style>
