<template>
  <div v-if="show" class="auth-modal-overlay" @click="handleOverlayClick">
    <div class="auth-modal" :class="{ 'dark-mode': isDarkMode }">
      <div class="auth-header">
        <div v-if="showLogo" class="auth-logo">
          <img src="@/assets/ecoponicslogo.png" alt="Ecoponics Logo">
        </div>
        <h3>{{ title }}</h3>
        <p v-if="subtitle" class="auth-subtitle">{{ subtitle }}</p>
      </div>

      <!-- Show tabs only in verify mode, hide in setup mode -->
      <div v-if="mode === 'verify'" class="auth-tabs">
        <button 
          class="tab-btn" 
          :class="{ active: activeTab === 'pattern' }"
          @click="activeTab = 'pattern'"
        >
          <i class="fas fa-draw-polygon me-2"></i>
          Pattern
        </button>
        <button 
          class="tab-btn" 
          :class="{ active: activeTab === 'pin' }"
          @click="activeTab = 'pin'"
        >
          <i class="fas fa-key me-2"></i>
          PIN
        </button>
      </div>

      <!-- Pattern Lock Tab -->
      <div v-show="activeTab === 'pattern'" class="pattern-container">
        <p class="pattern-instruction">{{ patternInstruction }}</p>
        <div class="pattern-grid" 
             ref="patternGrid" 
             @mousedown="startDrawing" 
             @mousemove="draw" 
             @mouseup="endDrawing"
             @touchstart="startDrawing"
             @touchmove="draw"
             @touchend="endDrawing">
          <div v-for="n in 9" 
               :key="n" 
               :data-dot="n" 
               class="pattern-dot">
            <div class="dot-center"></div>
          </div>
          <svg class="pattern-lines" :viewBox="svgViewBox">
            <path v-for="(path, index) in linePaths" 
                  :key="index" 
                  :d="path" 
                  stroke="var(--accent-color)" 
                  stroke-width="3" 
                  fill="none" />
          </svg>
        </div>
        <div class="pattern-actions">
          <button class="btn btn-secondary" @click="resetPattern">
            <i class="fas fa-redo me-2"></i>Clear
          </button>
          <div class="selected-pattern">
            Pattern: {{ selectedDots.join(' → ') || 'None' }}
          </div>
        </div>
        <div v-if="patternError" class="error-message">{{ patternError }}</div>
      </div>

      <!-- PIN Code Tab -->
      <div v-show="activeTab === 'pin'" class="pin-container">
        <div class="pin-display">
          <div v-for="n in 4" 
               :key="n" 
               class="pin-digit" 
               :class="{ filled: pin.length >= n }">
            {{ pin.length >= n ? '●' : '' }}
          </div>
        </div>
        
        <div class="pin-pad">
          <button v-for="n in 9" 
                  :key="n" 
                  class="pin-button" 
                  @click="handlePinInput(n.toString())">
            {{ n }}
          </button>
          <button class="pin-button" @click="handlePinInput('clear')">
            <i class="fas fa-backspace"></i>
          </button>
          <button class="pin-button" @click="handlePinInput('0')">0</button>
          <button class="pin-button" @click="resetAll">
            <i class="fas fa-redo"></i>
          </button>
        </div>
        
        <div v-if="pinError" class="error-message">{{ pinError }}</div>
      </div>

      <div v-if="showActions" class="auth-actions">
        <button class="btn btn-secondary" @click="cancel">
          <i class="fas fa-times me-2"></i>Cancel
        </button>
        <button class="btn btn-primary" 
                @click="confirm" 
                :disabled="!canConfirm">
          <i class="fas fa-check me-2"></i>Confirm
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'

const props = defineProps({
  show: {
    type: Boolean,
    default: false
  },
  mode: {
    type: String,
    default: 'verify' // 'verify' or 'setup'
  },
  title: {
    type: String,
    default: 'Authentication Required'
  },
  subtitle: {
    type: String,
    default: ''
  },
  showLogo: {
    type: Boolean,
    default: true
  },
  showActions: {
    type: Boolean,
    default: true
  },
  isDarkMode: {
    type: Boolean,
    default: false
  },
  correctPattern: {
    type: Array,
    default: () => []
  },
  correctPin: {
    type: String,
    default: ''
  },
  skipLocalValidation: {
    type: Boolean,
    default: false
  },
  allowOverlayClose: {
    type: Boolean,
    default: false
  },
  // Add prop to specify which authentication method to show in setup mode
  authType: {
    type: String,
    default: 'pattern' // 'pin' or 'pattern'
  }
})

const emit = defineEmits(['success', 'cancel', 'close'])

// State Management
const activeTab = ref('pattern')
const selectedDots = ref([])
const isDrawing = ref(false)
const patternError = ref('')
const dotPositions = ref([])
const linePaths = ref([])

// PIN Code State
const pin = ref('')
const pinError = ref('')

// Grid dimensions for responsive SVG
const gridDimensions = ref({ width: 300, height: 300 })

const svgViewBox = computed(() => {
  return `0 0 ${gridDimensions.value.width} ${gridDimensions.value.height}`
})

const patternInstruction = computed(() => {
  if (props.mode === 'setup') {
    return 'Draw your new pattern'
  }
  return 'Draw your pattern to unlock'
})

const canConfirm = computed(() => {
  if (activeTab.value === 'pattern') {
    return selectedDots.value.length >= 4
  } else {
    return pin.value.length === 4
  }
})

// Set the active tab based on authType prop when in setup mode
watch(() => props.show, (newValue) => {
  if (newValue) {
    resetAll()
    if (props.mode === 'setup') {
      activeTab.value = props.authType
    } else {
      activeTab.value = 'pattern'
    }
    // Update dot positions when modal becomes visible
    setTimeout(updateDotPositions, 100)
  }
})

// Also watch for authType changes
watch(() => props.authType, (newType) => {
  if (props.mode === 'setup') {
    activeTab.value = newType
  }
})

// Watch for tab changes to update dot positions
watch(activeTab, (newTab) => {
  if (newTab === 'pattern') {
    setTimeout(updateDotPositions, 100)
  }
})

// Pattern Lock Methods
const startDrawing = (e) => {
  e.preventDefault()
  isDrawing.value = true
  selectedDots.value = []
  linePaths.value = []
  patternError.value = ''
  
  const grid = e.currentTarget
  captureDotPositions(grid)
  
  const clientX = e.clientX || e.touches?.[0]?.clientX
  const clientY = e.clientY || e.touches?.[0]?.clientY
  
  if (clientX && clientY) {
    const closestDot = findClosestDot(clientX, clientY)
    if (closestDot && !selectedDots.value.includes(closestDot)) {
      selectedDots.value.push(closestDot)
      const dotElement = grid.querySelector(`[data-dot="${closestDot}"]`)
      if (dotElement) {
        dotElement.classList.add('active')
      }
    }
  }
}

const captureDotPositions = (grid) => {
  const rect = grid.getBoundingClientRect()
  dotPositions.value = []
  
  // Update grid dimensions for responsive SVG
  gridDimensions.value = {
    width: rect.width,
    height: rect.height
  }
  
  for (let i = 1; i <= 9; i++) {
    const dot = grid.querySelector(`[data-dot="${i}"]`)
    if (dot) {
      const dotRect = dot.getBoundingClientRect()
      dotPositions.value[i] = {
        x: dotRect.left + dotRect.width / 2 - rect.left,
        y: dotRect.top + dotRect.height / 2 - rect.top
      }
    }
  }
}

const draw = (e) => {
  if (!isDrawing.value) return
  e.preventDefault()
  
  const clientX = e.clientX || e.touches?.[0]?.clientX
  const clientY = e.clientY || e.touches?.[0]?.clientY
  
  if (!clientX || !clientY) return
  
  const closestDot = findClosestDot(clientX, clientY)
  if (closestDot && !selectedDots.value.includes(closestDot)) {
    selectedDots.value.push(closestDot)
    
    const grid = e.currentTarget
    const dotElement = grid.querySelector(`[data-dot="${closestDot}"]`)
    if (dotElement) {
      dotElement.classList.add('active')
    }
    
    updateLinePaths()
  }
}

const findClosestDot = (clientX, clientY) => {
  const grid = document.querySelector('.pattern-grid')
  if (!grid) return null
  
  const rect = grid.getBoundingClientRect()
  const x = clientX - rect.left
  const y = clientY - rect.top
  
  let closestDot = null
  let closestDistance = 50
  
  for (let i = 1; i <= 9; i++) {
    const pos = dotPositions.value[i]
    if (pos) {
      const distance = Math.sqrt(Math.pow(x - pos.x, 2) + Math.pow(y - pos.y, 2))
      if (distance < closestDistance) {
        closestDistance = distance
        closestDot = i
      }
    }
  }
  
  return closestDot
}

const updateLinePaths = () => {
  if (selectedDots.value.length < 2) {
    linePaths.value = []
    return
  }
  
  const paths = []
  for (let i = 0; i < selectedDots.value.length - 1; i++) {
    const dot1 = selectedDots.value[i]
    const dot2 = selectedDots.value[i + 1]
    
    const pos1 = dotPositions.value[dot1]
    const pos2 = dotPositions.value[dot2]
    
    if (pos1 && pos2) {
      paths.push(`M ${pos1.x} ${pos1.y} L ${pos2.x} ${pos2.y}`)
    }
  }
  linePaths.value = paths
}

const endDrawing = () => {
  isDrawing.value = false
  updateLinePaths()
}

const resetPattern = () => {
  selectedDots.value = []
  linePaths.value = []
  patternError.value = ''
  isDrawing.value = false
  
  const grid = document.querySelector('.pattern-grid')
  if (grid) {
    grid.querySelectorAll('.pattern-dot').forEach(dot => {
      dot.classList.remove('active')
    })
  }
}

// PIN Methods
const handlePinInput = (value) => {
  pinError.value = ''
  
  if (value === 'clear') {
    pin.value = pin.value.slice(0, -1)
  } else if (value === 'reset') {
    pin.value = ''
  } else if (pin.value.length < 4) {
    pin.value += value
  }
}

// Action Methods
const cancel = () => {
  resetAll()
  emit('cancel')
}

const confirm = () => {
  if (activeTab.value === 'pattern') {
    if (selectedDots.value.length < 4) {
      patternError.value = 'Pattern must connect at least 4 dots'
      return
    }
    
    if (!props.skipLocalValidation && props.correctPattern.length > 0) {
      const isValid = selectedDots.value.length === props.correctPattern.length &&
                     selectedDots.value.every((dot, index) => dot === props.correctPattern[index])
      
      if (!isValid) {
        patternError.value = 'Incorrect pattern. Please try again.'
        resetPattern()
        return
      }
    }
    
    emit('success', {
      type: 'pattern',
      value: selectedDots.value
    })
  } else {
    if (pin.value.length !== 4) {
      pinError.value = 'PIN must be 4 digits'
      return
    }
    
    if (!props.skipLocalValidation && props.correctPin) {
      if (pin.value !== props.correctPin) {
        pinError.value = 'Incorrect PIN. Please try again.'
        pin.value = ''
        return
      }
    }
    
    emit('success', {
      type: 'pin',
      value: pin.value
    })
  }
}

const handleOverlayClick = (e) => {
  if (props.allowOverlayClose && e.target === e.currentTarget) {
    emit('close')
  }
}

const resetAll = () => {
  resetPattern()
  pin.value = ''
  pinError.value = ''
  patternError.value = ''
}

// Update dot positions when grid size changes
const updateDotPositions = () => {
  const grid = document.querySelector('.pattern-grid')
  if (grid) {
    captureDotPositions(grid)
    updateLinePaths()
  }
}

// Resize handler for responsive pattern
const handleResize = () => {
  if (activeTab.value === 'pattern' && selectedDots.value.length > 0) {
    setTimeout(updateDotPositions, 100) // Small delay to ensure layout is complete
  }
}

// Set the initial tab when component mounts
onMounted(() => {
  if (props.mode === 'setup') {
    activeTab.value = props.authType
  }
  
  // Add resize listener for responsive pattern
  window.addEventListener('resize', handleResize)
})

onUnmounted(() => {
  // Clean up resize listener
  window.removeEventListener('resize', handleResize)
})
</script>

<style scoped>
/* AuthenticationModal styles */
.auth-modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
  backdrop-filter: blur(5px);
}

.auth-modal {
  background: var(--card-bg, #ffffff);
  border-radius: 20px;
  padding: 2rem;
  width: 90%;
  max-width: 400px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
  border: 1px solid var(--border-color, #e0e0e0);
  color: var(--text-color, #333);
}

.auth-modal.dark-mode {
  background: var(--card-bg, #2a2a4a);
  border-color: var(--border-color, #4a4a6a);
  color: var(--text-color, #ffffff);
}

.auth-header {
  text-align: center;
  margin-bottom: 2rem;
}

.auth-logo {
  margin-bottom: 1rem;
}

.auth-logo img {
  width: 60px;
  height: 60px;
}

.auth-header h3 {
  margin: 0 0 0.5rem 0;
  font-size: 1.5rem;
  font-weight: 600;
}

.auth-subtitle {
  color: var(--text-color-secondary, #666);
  margin: 0;
  font-size: 0.9rem;
}

.auth-tabs {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 2rem;
  background: var(--glass-effect, rgba(0, 0, 0, 0.05));
  padding: 0.25rem;
  border-radius: 12px;
}

.tab-btn {
  flex: 1;
  padding: 0.75rem 1rem;
  border: none;
  background: transparent;
  color: var(--text-color, #333);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.3s ease;
  font-weight: 500;
}

.auth-modal.dark-mode .tab-btn {
  color: var(--text-color, #ffffff);
}

.tab-btn.active {
  background: var(--accent-color, #4CAF50);
  color: white;
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(76, 175, 80, 0.3);
}

.pattern-container {
  text-align: center;
}

.pattern-instruction {
  margin-bottom: 1.5rem;
  color: var(--text-color-secondary, #666);
  font-size: 0.9rem;
}

.pattern-grid {
  position: relative;
  width: 100%;
  max-width: 300px;
  aspect-ratio: 1;
  margin: 0 auto 1rem;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1rem;
  padding: 1rem;
  background: var(--glass-effect, rgba(0, 0, 0, 0.02));
  border-radius: 12px;
  border: 2px solid var(--border-color, #e0e0e0);
  user-select: none;
  touch-action: none;
}

.pattern-dot {
  width: 100%;
  aspect-ratio: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.pattern-dot .dot-center {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--border-color, #ccc);
  transition: all 0.3s ease;
  border: 3px solid transparent;
}

.auth-modal.dark-mode .pattern-dot .dot-center {
  background: var(--border-color, #666);
}

.pattern-dot.active .dot-center {
  background: var(--accent-color, #4CAF50);
  transform: scale(1.5);
  border-color: white;
  box-shadow: 0 0 15px rgba(76, 175, 80, 0.5);
}

.pattern-lines {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.pattern-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 1rem;
}

.selected-pattern {
  font-size: 0.8rem;
  color: var(--text-color-secondary, #666);
}

.pin-container {
  text-align: center;
}

.pin-display {
  display: flex;
  justify-content: center;
  gap: 1rem;
  margin-bottom: 2rem;
}

.pin-digit {
  width: 50px;
  height: 50px;
  border: 2px solid var(--border-color, #ccc);
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  font-weight: bold;
  background: var(--glass-effect, rgba(0, 0, 0, 0.02));
  transition: all 0.3s ease;
}

.auth-modal.dark-mode .pin-digit {
  border-color: var(--border-color, #666);
  background: rgba(255, 255, 255, 0.05);
}

.pin-digit.filled {
  border-color: var(--accent-color, #4CAF50);
  background: var(--accent-color, #4CAF50);
  color: white;
  transform: scale(1.05);
}

.pin-pad {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1rem;
  max-width: 200px;
  margin: 0 auto;
}

.pin-button {
  width: 50px;
  height: 50px;
  border: 2px solid var(--border-color, #ccc);
  border-radius: 12px;
  background: var(--card-bg, white);
  color: var(--text-color, #333);
  font-size: 1.2rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.auth-modal.dark-mode .pin-button {
  background: var(--card-bg, #3a3a5a);
  border-color: var(--border-color, #666);
  color: var(--text-color, #ffffff);
}

.pin-button:hover {
  background: var(--accent-color, #4CAF50);
  color: white;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(76, 175, 80, 0.3);
}

.error-message {
  background: #ffebee;
  color: #c62828;
  padding: 0.75rem;
  border-radius: 8px;
  margin-top: 1rem;
  font-size: 0.85rem;
  border-left: 4px solid #c62828;
  animation: shake 0.5s ease-in-out;
}

.auth-actions {
  display: flex;
  gap: 1rem;
  margin-top: 2rem;
}

.btn {
  flex: 1;
  padding: 0.75rem 1.5rem;
  border: none;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}

.btn-primary {
  background: var(--accent-color, #4CAF50);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: #45a049;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(76, 175, 80, 0.3);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-secondary {
  background: var(--border-color, #ccc);
  color: var(--text-color, #333);
}

.btn-secondary:hover {
  background: #bbb;
  transform: translateY(-2px);
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-5px); }
  75% { transform: translateX(5px); }
}

/* Responsive Design */
@media (max-width: 768px) {
  .auth-modal {
    width: 95%;
    padding: 1.5rem;
    max-width: 350px;
  }
  
  .pattern-grid {
    max-width: 280px;
    gap: 0.8rem;
    padding: 0.8rem;
  }
  
  .pattern-dot .dot-center {
    width: 18px;
    height: 18px;
  }
  
  .auth-header h3 {
    font-size: 1.3rem;
  }
  
  .pattern-actions {
    flex-direction: column;
    gap: 1rem;
  }
  
  .selected-pattern {
    order: -1;
    margin-bottom: 0.5rem;
  }
}

@media (max-width: 480px) {
  .auth-modal {
    width: 95%;
    padding: 1.5rem;
    max-width: 320px;
  }
  
  .pattern-grid {
    max-width: 250px;
    gap: 0.6rem;
    padding: 0.6rem;
  }
  
  .pattern-dot .dot-center {
    width: 16px;
    height: 16px;
  }
  
  .auth-header h3 {
    font-size: 1.2rem;
  }
  
  .auth-tabs {
    gap: 0.25rem;
  }
  
  .tab-btn {
    padding: 0.6rem 0.8rem;
    font-size: 0.9rem;
  }
  
  .pattern-actions {
    flex-direction: column;
    gap: 0.8rem;
    align-items: center;
  }
  
  .selected-pattern {
    order: -1;
    margin-bottom: 0.5rem;
    text-align: center;
  }
}

@media (max-width: 360px) {
  .auth-modal {
    padding: 1rem;
    max-width: 300px;
  }
  
  .pattern-grid {
    max-width: 220px;
    gap: 0.5rem;
    padding: 0.5rem;
  }
  
  .pattern-dot .dot-center {
    width: 14px;
    height: 14px;
  }
  
  .auth-header h3 {
    font-size: 1.1rem;
  }
  
  .selected-pattern {
    font-size: 0.7rem;
  }
  
  .pattern-actions {
    gap: 0.6rem;
  }
}
</style>
