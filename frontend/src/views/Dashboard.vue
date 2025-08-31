<template>
  <div class="container-fluid py-4">
    <h1 class="text-center mb-4">Dashboard</h1>
    <div class="row">
      <SensorReadings @openPhCalibration="openPhCalibrationModal" @openEcCalibration="openEcCalibrationModal"
        @openWaterLevelCalibration="openWaterLevelCalibrationModal" />
      <ActuatorControls />
    </div>

    <!-- Use the new DashboardCharts component -->
    <DashboardCharts ref="dashboardChartsRef" />

    <div class="row">
      <GrowthCalendar />
      <PlantStatus />
    </div>

    <!-- Actuator Control Modals -->
    <div class="modal fade" id="actuatorModal" data-bs-backdrop="static" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">
              <i :class="selectedActuator?.icon"></i>
              {{ selectedActuator?.name }} Control
            </h5>
            <button type="button" class="btn-close" @click="() => closeModal('actuator')" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <ActuatorControlModal v-if="selectedActuator" :actuator="selectedActuator" @save="saveActuatorSettings" />
          </div>
        </div>
      </div>
    </div>

    <div class="modal fade" id="phPumpModal" data-bs-backdrop="static" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">pH Pump Control</h5>
            <button type="button" class="btn-close" @click="() => closeModal('phPump')"></button>
          </div>
          <div class="modal-body">
            <PhPumpControlModal v-if="selectedActuator" :actuator="selectedActuator" @save="saveActuatorSettings"
              @close="() => closeModal('phPump')" />
          </div>
        </div>
      </div>
    </div>

    <div class="modal fade" id="fertilizerPumpModal" data-bs-backdrop="static" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">Fertilizer Pump Control</h5>
            <button type="button" class="btn-close" @click="() => closeModal('fertilizerPump')"></button>
          </div>
          <div class="modal-body">
            <FertilizerPumpControlModal v-if="selectedActuator" :key="`fertilizer-${selectedActuator?.id}`"
              :actuator="selectedActuator" @save="saveActuatorSettings" @close="() => closeModal('fertilizerPump')" />
          </div>
        </div>
      </div>
    </div>

    <div class="modal fade" id="sensorPumpModal" data-bs-backdrop="static" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">Sensor Pump Control</h5>
            <button type="button" class="btn-close" @click="closeSensorPumpModal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <SensorPumpControlModal v-if="selectedActuator" :actuator="selectedActuator" @save="saveActuatorSettings"
              @close="closeSensorPumpModal" />
          </div>
        </div>
      </div>
    </div>

    <!-- Calibration Modals -->
    <PhCalibrationModal @close="closePhCalibrationModal" @calibration-saved="onCalibrationSaved" />
    <EcCalibrationModal @close="closeEcCalibrationModal" @calibration-saved="onCalibrationSaved" />
    <WaterLevelCalibrationModal @close="closeWaterLevelCalibrationModal" @calibration-saved="onCalibrationSaved" />
  </div>
</template>

<script setup>
import { ref, onMounted, provide, onUnmounted } from 'vue'
import { Modal } from 'bootstrap'
import axios from 'axios'

// Component imports
import SensorReadings from '@/components/SensorReadings.vue'
import ActuatorControls from '@/components/ActuatorControls.vue'
import GrowthCalendar from '@/components/GrowthCalendar.vue'
import PlantStatus from '@/components/PlantStatus.vue'
import DashboardCharts from '@/components/DashboardCharts.vue'
import ActuatorControlModal from '@/components/modals/ActuatorControlModal.vue'
import PhPumpControlModal from '@/components/modals/PhPumpControlModal.vue'
import FertilizerPumpControlModal from '@/components/modals/FertilizerPumpControlModal.vue'
import SensorPumpControlModal from '@/components/modals/SensorPumpControlModal.vue'
import PhCalibrationModal from '@/components/modals/PhCalibrationModal.vue'
import EcCalibrationModal from '@/components/modals/EcCalibrationModal.vue'
import WaterLevelCalibrationModal from '@/components/modals/WaterLevelCalibrationModal.vue'

// Constants
const API_URL = process.env.VUE_APP_API_URL;
// REMOVED: UPDATE_INTERVAL - no longer polling for data
// const UPDATE_INTERVAL = 2000;

// State
const selectedActuator = ref(null);
const actuators = ref([]);
const lastTimestamp = ref(null);
const dashboardChartsRef = ref(null);
// REMOVED: intervalId - no longer needed since we removed polling
// let intervalId = null;

// Theme detection
const isDarkMode = ref(false)

const detectDarkMode = () => {
  return document.documentElement.classList.contains('dark-mode') || 
         document.body.classList.contains('dark-mode') ||
         document.documentElement.getAttribute('data-theme') === 'dark' ||
         document.documentElement.getAttribute('data-bs-theme') === 'dark';
};

const updateChartColors = () => {
  // This function will be called by chart components when theme changes
  isDarkMode.value = detectDarkMode();
};

// Data fetching - REMOVED: Now using WebSocket for live updates
// Previously polled /readings/latest but now using real-time WebSocket connection
// async function fetchLiveData() { ... }

// Get actuator icon based on type
const getActuatorIcon = (type, direction) => {
  const iconMap = {
    'chiller': 'fas fa-snowflake', 'fan': 'fas fa-fan', 'pump': 'fas fa-tint',
    'sensor-pump': 'fas fa-microscope', 'fertilizer-pump': 'fas fa-flask',
    'ph-pump': direction === 'up' ? 'fas fa-arrow-up' : 'fas fa-arrow-down'
  };
  return iconMap[type] || 'fas fa-cog';
};

// Get actuator status from API
const fetchActuatorStatus = async () => {
  try {
    const { data } = await axios.get(`${API_URL}/actuators/status`);
    if (data.success) {
      actuators.value = data.data.map(actuator => ({
        ...actuator,
        icon: getActuatorIcon(actuator.type, actuator.direction),
        schedule: actuator.schedule || {
          enabled: false, activeDays: [],
          interval: { hours: 0, minutes: 0, seconds: 0 },
          duration: { hours: 0, minutes: 0, seconds: 0 }
        }
      }));
    }
  } catch (error) {
    // Silent error handling
  }
};

const closeModal = (type) => {
  const modalElement = document.getElementById(`${type}Modal`);
  if (modalElement) {
    const bootstrapModal = Modal.getInstance(modalElement);
    if (bootstrapModal) {
      try {
        bootstrapModal.hide();
      } catch (error) {
        // Silent error handling
      }
    }
    modalElement.classList.remove('show', 'fade');
    modalElement.style.display = 'none';
    modalElement.setAttribute('aria-hidden', 'true');
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
    document.body.classList.remove('modal-open');
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
  }
};

// Save actuator settings
const saveActuatorSettings = async (settings) => {
  try {
    if (!settings.type) settings.type = selectedActuator.value?.type;
    if (settings.type === 'fertilizer-pump' && !settings.nutrientType && settings.nutrientType !== '') {
      settings.nutrientType = selectedActuator.value?.nutrientType || '';
    }

    const response = await axios.put(`${API_URL}/actuators/${settings.id}/settings`, settings);

    if (response.data.success) {
      if (selectedActuator.value && selectedActuator.value.id === settings.id) {
        selectedActuator.value = {
          ...selectedActuator.value,
          ...response.data.data,
          icon: getActuatorIcon(response.data.data.type, response.data.data.direction)
        };
      }

      const index = actuators.value.findIndex(a => a.id === settings.id);
      if (index !== -1) {
        actuators.value[index] = {
          ...actuators.value[index],
          ...response.data.data,
          icon: getActuatorIcon(response.data.data.type, response.data.data.direction)
        };
      }

      await fetchActuatorStatus();

      if (settings.type !== 'sensor-pump' && !settings.testMode) {
        const modalType = settings.type === 'pump' ? 'actuator' :
          settings.type.includes('-pump') ? settings.type.replace('-pump', 'Pump') : 'actuator';
        closeModal(modalType.toLowerCase());
      }
    } else {
      alert('Failed to save settings. Server returned an error.');
    }
  } catch (error) {
    alert('Failed to save settings. Please try again.');
  }
};

// Modal opening functions
const openModal = (modalType, actuator) => {
  try {
    document.querySelectorAll('.modal.show').forEach(modal => {
      const instance = Modal.getInstance(modal);
      if (instance) {
        instance.hide();
      }
    });

    document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('padding-right');

    selectedActuator.value = actuator;

    setTimeout(() => {
      const modalElement = document.getElementById(`${modalType}Modal`);
      if (modalElement) {
        const modal = new Modal(modalElement, {
          backdrop: 'static',
          keyboard: false
        });
        modal.show();
      }
    }, 100);
  } catch (error) {
    selectedActuator.value = actuator;
  }
};

const openActuatorModal = (actuator) => openModal('actuator', actuator);
const openPhPumpModal = (actuator) => openModal('phPump', actuator);
const openFertilizerPumpModal = (actuator) => openModal('fertilizerPump', actuator);
const openSensorPumpModal = (actuator) => {
  try {
    closeSensorPumpModal();
  } catch (error) {
    // Error handled silently
  }
  setTimeout(() => openModal('sensorPump', actuator), 100);
};

const closeSensorPumpModal = () => {
  const modalElement = document.getElementById('sensorPumpModal');
  if (modalElement) {
    try {
      const modal = Modal.getInstance(modalElement);
      if (modal) {
        const handleHidden = () => {
          try {
            modalElement.removeEventListener('hidden.bs.modal', handleHidden);
            const currentModal = Modal.getInstance(modalElement);
            if (currentModal && typeof currentModal.dispose === 'function') {
              currentModal.dispose();
            }
            selectedActuator.value = null;
            document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
            document.body.classList.remove('modal-open');
            document.body.style.removeProperty('padding-right');
          } catch (error) {
            selectedActuator.value = null;
            document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
            document.body.classList.remove('modal-open');
            document.body.style.removeProperty('padding-right');
          }
        };
        modalElement.addEventListener('hidden.bs.modal', handleHidden, { once: true });
        modal.hide();
      } else {
        selectedActuator.value = null;
        document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('padding-right');
      }
    } catch (error) {
      selectedActuator.value = null;
      document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
      document.body.classList.remove('modal-open');
      document.body.style.removeProperty('padding-right');
    }
  } else {
    selectedActuator.value = null;
  }
};

// Calibration modal functions
const openPhCalibrationModal = () => {
  const modalElement = document.getElementById('phCalibrationModal');
  if (modalElement) {
    const modal = new Modal(modalElement, { backdrop: 'static', keyboard: false });
    modal.show();
  }
};

const closePhCalibrationModal = () => {
  const modalElement = document.getElementById('phCalibrationModal');
  if (modalElement) {
    const modal = Modal.getInstance(modalElement);
    if (modal) {
      modal.hide();
    }
  }
};

const openEcCalibrationModal = () => {
  const modalElement = document.getElementById('ecCalibrationModal');
  if (modalElement) {
    const modal = new Modal(modalElement, { backdrop: 'static', keyboard: false });
    modal.show();
  }
};

const closeEcCalibrationModal = () => {
  const modalElement = document.getElementById('ecCalibrationModal');
  if (modalElement) {
    const modal = Modal.getInstance(modalElement);
    if (modal) {
      modal.hide();
    }
  }
};

const openWaterLevelCalibrationModal = () => {
  const modalElement = document.getElementById('waterLevelCalibrationModal');
  if (modalElement) {
    const modal = new Modal(modalElement, { backdrop: 'static', keyboard: false });
    modal.show();
  }
};

const closeWaterLevelCalibrationModal = () => {
  const modalElement = document.getElementById('waterLevelCalibrationModal');
  if (modalElement) {
    const modal = Modal.getInstance(modalElement);
    if (modal) {
      modal.hide();
    }
  }
};

const onCalibrationSaved = () => {
  // Handle calibration saved event if needed
};

// Theme monitoring
const setupThemeMonitoring = () => {
  const observer = new MutationObserver(() => {
    setTimeout(updateChartColors, 100);
  });

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'data-bs-theme']
  });

  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['class']
  });

  return observer;
};

// Provide functions to child components
provide('openPhCalibration', openPhCalibrationModal);
provide('openEcCalibration', openEcCalibrationModal);
provide('openWaterLevelCalibration', openWaterLevelCalibrationModal);
provide('openFertilizerPumpModal', openFertilizerPumpModal);
provide('openActuatorModal', openActuatorModal);
provide('openPhPumpModal', openPhPumpModal);
provide('openSensorPumpModal', openSensorPumpModal);
provide('updateChartColors', updateChartColors);
provide('isDarkMode', isDarkMode);

// Lifecycle hooks
let themeObserver = null;

onMounted(async () => {
  isDarkMode.value = detectDarkMode();
  themeObserver = setupThemeMonitoring();
  
  setTimeout(() => {
    // Removed polling - now using WebSocket for real-time data
    fetchActuatorStatus();
  }, 100); 
});

onUnmounted(() => {
  try {
    // No longer need to clear polling interval since we removed polling
    
    if (themeObserver) {
      themeObserver.disconnect();
    }
  } catch (error) {
    // Silent cleanup
  }

  // Cleanup modals
  ['actuatorModal', 'phPumpModal', 'fertilizerPumpModal', 'sensorPumpModal',
    'phCalibrationModal', 'ecCalibrationModal', 'waterLevelCalibrationModal'].forEach(modalId => {
      try {
        const modalElement = document.getElementById(modalId);
        if (modalElement) {
          const modal = Modal.getInstance(modalElement);
          if (modal && typeof modal.dispose === 'function') {
            modal.hide();
            setTimeout(() => {
              const currentModal = Modal.getInstance(modalElement);
              if (currentModal && typeof currentModal.dispose === 'function') {
                currentModal.dispose();
              }
            }, 100);
          }
        }
      } catch (error) {
        // Silent cleanup
      }
    });

  setTimeout(() => {
    try {
      document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
      document.body.classList.remove('modal-open');
      document.body.style.removeProperty('padding-right');
    } catch (error) {
      // Silent cleanup
    }
  }, 200);

  selectedActuator.value = null;
});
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
  }
}

/* === MODAL STYLES === */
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

/* === DARK MODE === */
.dark-mode .modal-content,
.dark-mode .modal-body {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .modal-header {
  background: var(--card-header-dark, linear-gradient(135deg, #0077b6 0%, #0096c7 100%));
}
</style>