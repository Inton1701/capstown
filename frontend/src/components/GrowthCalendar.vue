<template>
  <div class="col-md-6 mb-4">
    <div class="h-100 card">
<div class="card-header d-flex justify-content-between align-items-center">
  <h5 class="mb-0">
    <i class="fas fa-seedling me-2"></i> Growth Calendar
  </h5>
  <div class="calendar-controls">
    <button class="btn btn-sm btn-outline-secondary me-2" @click="previousMonth">
      <i class="fas fa-chevron-left"></i>
    </button>
    <span class="month-display">{{ currentMonthYear }}</span>
    <button class="btn btn-sm btn-outline-secondary ms-2" @click="nextMonth">
      <i class="fas fa-chevron-right"></i>
    </button>
  </div>
</div>
      <div class="card-body d-flex flex-column">
        <div class="calendar flex-grow-1">
          <div v-for="day in weekDays" :key="day" class="calendar-header">{{ day }}</div>
          <div
            v-for="(day, index) in calendarDays"
            :key="index"
            :class="getDayClasses(day)"
            @click="toggleGrowthDay(day)"
          >
            <span class="day-number">{{ day.dayNumber }}</span>
            <span v-if="day.growthDay" class="growth-indicator">
              Day {{ day.growthDay }}
            </span>
          </div>
        </div>
        <div class="calendar-footer mt-auto">

        </div>
      </div>
    </div>
  </div>

  <!-- Add this modal before closing the root div -->
  <div class="modal fade" id="growthAnalysisModal" tabindex="-1">
    <div class="modal-dialog modal-lg">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            Growth Analysis - {{ selectedDate ? formatDate(selectedDate) : '' }}
          </h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
        </div>
        <div class="modal-body">

           <!-- Growth Tracking Section -->
          <div class="analysis-section mb-4">
            <h6 class="section-title">
              <i class="fas fa-seedling me-2 text-success"></i>
              Growth Tracking
            </h6>
            <div class="growth-tracking-container">
              <div class="growth-actions">
                <button 
                  v-if="!plantStartDate" 
                  @click="setAsStartDay" 
                  class="btn btn-success btn-sm me-2"
                >
                  <i class="fas fa-play me-1"></i>
                  Set as Day 1
                </button>
                <button 
                  v-else-if="selectedDate === plantStartDate" 
                  @click="removeStartDay" 
                  class="btn btn-outline-danger btn-sm me-2"
                >
                  <i class="fas fa-times me-1"></i>
                  Remove Start Day
                </button>
                <button 
                  v-else 
                  @click="changeStartDay" 
                  class="btn btn-warning btn-sm me-2"
                >
                  <i class="fas fa-edit me-1"></i>
                  Change Start Day
                </button>
                <button 
                  v-if="plantStartDate" 
                  @click="resetGrowthCycle" 
                  class="btn btn-outline-secondary btn-sm"
                >
                  <i class="fas fa-refresh me-1"></i>
                  Reset Growth
                </button>
              </div>
              
              <div v-if="plantStartDate" class="growth-info-card mt-3">
                <div class="row g-3">
                  <div class="col-6">
                    <div class="info-item">
                      <label>Start Date:</label>
                      <span>{{ formatDate(plantStartDate) }}</span>
                    </div>
                  </div>
                  <div class="col-6">
                    <div class="info-item">
                      <label>Selected Date:</label>
                      <span>{{ formatDate(selectedDate) }}</span>
                    </div>
                  </div>
                  <div class="col-6">
                    <div class="info-item">
                      <label>Growth Day:</label>
                      <span class="growth-day-number">
                        Day {{ calculateGrowthDay(selectedDate) || 0 }}
                      </span>
                    </div>
                  </div>
                  <div class="col-6">
                    <div class="info-item">
                      <label>Total Days:</label>
                      <span>{{ calculateTotalGrowthDays() }} days</span>
                    </div>
                  </div>
                </div>
              </div>
              
              <div v-else class="no-start-day mt-3">
                <div class="text-center text-muted">
                  <i class="fas fa-calendar-plus fa-2x mb-2"></i>
                  <p>No growth start date set. Click "Set as Day 1" to begin tracking plant growth.</p>
                </div>
              </div>
            </div>
          </div>
          <!-- System Activity Section -->
  <div class="analysis-section mb-4">
            <h6 class="section-title">
              <i class="fas fa-cogs me-2"></i>
              System Activity
              <span v-if="isLoadingActivity" class="loading-indicator ms-2">
                <i class="fas fa-spinner fa-spin"></i>
                <small class="text-muted ms-1">Loading...</small>
              </span>
            </h6>
            
            <!-- Loading state for activity -->
            <div v-if="isLoadingActivity" class="activity-loading">
              <div class="loading-spinner">
                <i class="fas fa-spinner fa-spin"></i>
                <span>Loading system activity...</span>
              </div>
            </div>
            
            <!-- Activity content -->
            <div v-else class="activity-timeline scrollable-activity">
              <div 
                v-for="(activity, index) in systemActivity" 
                :key="`${activity.time}-${index}`"
                class="activity-item"
              >
                <span class="activity-time">{{ activity.time }}</span>
                <span class="activity-actuator">{{ activity.actuatorName }}</span>
                <span class="activity-duration">{{ activity.duration }}</span>
              </div>
              <div v-if="systemActivity.length === 0" class="no-activity">
                <span class="text-muted">
                  <i class="fas fa-info-circle me-2"></i>
                  No system activity recorded for {{ selectedDate ? formatDate(selectedDate) : 'this date' }}
                </span>
              </div>
            </div>
          </div>
          

          <!-- Environmental Data -->
  <div class="analysis-section mb-4">
            <h6 class="section-title">
              <i class="fas fa-thermometer-half me-2 text-primary"></i>
              Environmental Conditions - Average for {{ selectedDate ? formatDate(selectedDate) : 'Selected Date' }}
              <span v-if="isLoadingEnvironmental" class="loading-indicator ms-2">
                <i class="fas fa-spinner fa-spin"></i>
                <small class="text-muted ms-1">Loading...</small>
              </span>
            </h6>
            
            <!-- Loading state for environmental data -->
            <div v-if="isLoadingEnvironmental" class="environmental-loading">
              <div class="loading-grid">
                <div v-for="i in 5" :key="i" class="loading-card">
                  <div class="loading-icon"></div>
                  <div class="loading-content">
                    <div class="loading-line short"></div>
                    <div class="loading-line long"></div>
                  </div>
                </div>
              </div>
            </div>
            
            <!-- Environmental data content -->
            <div v-else class="row g-3">
              <div class="col-6">
                <div class="data-card">
                  <i class="fas fa-temperature-high"></i>
                  <div class="data-content">
                    <label>Air Temperature</label>
                    <span>{{ environmentalData.temperature > 0 ? environmentalData.temperature.toFixed(1) + '°C' : 'No data' }}</span>
                  </div>
                </div>
              </div>
              <div class="col-6">
                <div class="data-card">
                  <i class="fas fa-tint"></i>
                  <div class="data-content">
                    <label>Humidity</label>
                    <span>{{ environmentalData.humidity > 0 ? environmentalData.humidity.toFixed(1) + '%' : 'No data' }}</span>
                  </div>
                </div>
              </div>
              <div class="col-6">
                <div class="data-card">
                  <i class="fas fa-thermometer-quarter"></i>
                  <div class="data-content">
                    <label>Water Temperature</label>
                    <span>{{ environmentalData.waterTemp > 0 ? environmentalData.waterTemp.toFixed(1) + '°C' : 'No data' }}</span>
                  </div>
                </div>
              </div>
              <div class="col-6">
                <div class="data-card">
                  <i class="fas fa-flask"></i>
                  <div class="data-content">
                    <label>pH Level</label>
                    <span>{{ environmentalData.ph > 0 ? environmentalData.ph.toFixed(2) : 'No data' }}</span>
                  </div>
                </div>
              </div>
              <div class="col-6">
                <div class="data-card">
                  <i class="fas fa-bolt"></i>
                  <div class="data-content">
                    <label>EC Level</label>
                    <span>{{ environmentalData.ec > 0 ? environmentalData.ec.toFixed(2) + ' mS/cm' : 'No data' }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>


          


        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { Modal } from 'bootstrap'
import axios from 'axios'

// Add this line
const API_URL = process.env.VUE_APP_API_URL;

const currentDate = ref(new Date())
const plantStartDate = ref(null)
const growthDays = ref(new Set())
const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const currentMonthYear = computed(() => {
  return currentDate.value.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})


const calendarDays = computed(() => {
  const year = currentDate.value.getFullYear()
  const month = currentDate.value.getMonth()
  const firstDay = new Date(year, month, 1)
  const lastDay = new Date(year, month + 1, 0)
  const days = []

  // Add empty days for padding
  for (let i = 0; i < firstDay.getDay(); i++) {
    days.push({ dayNumber: '', isEmpty: true })
  }

  // Add actual days
for (let i = 1; i <= lastDay.getDate(); i++) {
  const date = new Date(year, month, i);
  const dateString = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
  days.push({
    dayNumber: i,
    date: dateString,
    growthDay: growthDays.value.has(dateString) ? 
      calculateGrowthDay(dateString) : null
  });
}
  return days
})

function calculateGrowthDay(dateString) {
  if (!plantStartDate.value) return null;
  const dayDiff = Math.floor(
    (parseLocalDateString(dateString) - parseLocalDateString(plantStartDate.value)) / (1000 * 60 * 60 * 24)
  ) + 1;
  return dayDiff > 0 ? dayDiff : null;
}


const selectedDate = ref(null)
let analysisModal = null

const environmentalData = ref({
  temperature: 0,
  humidity: 0,
  ph: 0,
  ec: 0,
  waterTemp: 0,
  dataPoints: 0
})
const systemActivity = ref([])

// Add loading states
const isLoadingActivity = ref(false)
const isLoadingEnvironmental = ref(false)



// Fix the toggleGrowthDay function to pass the correct date
function toggleGrowthDay(day) {
  if (day.isEmpty || !day.date) {
    return
  }

  // Set selected date
  selectedDate.value = day.date
  
  // Fetch system activities for the selected date
  fetchSystemActivities(day.date)
  
  // Show analysis modal
  if (analysisModal) {
    analysisModal.show()
  } else {
    const modalElement = document.getElementById('growthAnalysisModal')
    if (modalElement) {
      analysisModal = new Modal(modalElement)
      analysisModal.show()
    }
  }
}

// Fix the onMounted to use the correct modal ID
onMounted(() => {
  import('bootstrap').then(({ Modal }) => {
    const modalElement = document.getElementById('growthAnalysisModal')
    if (modalElement) {
      analysisModal = new Modal(modalElement)
    }
  })
})

const fetchSystemActivities = async (date) => {
  // Set loading states
  isLoadingActivity.value = true
  isLoadingEnvironmental.value = true
  
  try {
    // Parse the selected date correctly
    const [year, month, day] = date.split('-').map(Number);
    const startDate = new Date(year, month - 1, day, 0, 0, 0, 0);
    const endDate = new Date(year, month - 1, day, 23, 59, 59, 999);
    
    console.log('Fetching activities for date:', date);
    console.log('Date range:', startDate.toISOString(), 'to', endDate.toISOString());
    
    const [activitiesResponse, environmentalResponse] = await Promise.all([
      // Use the analytics endpoint instead of actuators endpoint to get properly formatted duration
      axios.get(`${API_URL}/analytics/system-events`, {
        params: {
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          limit: 1000 // Get all events for the day
        }
      }),
      axios.get(`${API_URL}/readings/environmental-average`, {
        params: {
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString()
        }
      })
    ]);
    
    if (activitiesResponse.data.success && activitiesResponse.data.data) {
      console.log('Analytics events received:', activitiesResponse.data.data.length);
      
      // Map the analytics events to our system activity format
      systemActivity.value = activitiesResponse.data.data.map(event => {
        console.log('Processing analytics event:', event); // Debug each event
        return {
          time: new Date(event.time).toLocaleTimeString('en-US', { 
            hour: '2-digit', 
            minute: '2-digit' 
          }),
          actuatorName: event.actuatorName || 'Unknown Actuator',
          duration: event.duration || '-' // Duration is already formatted by analytics controller
        };
      });
      
      console.log('Final processed activities:', systemActivity.value);
    } else {
      systemActivity.value = []
    }
    
    if (environmentalResponse.data.success && environmentalResponse.data.data) {
      const envData = environmentalResponse.data.data;
      environmentalData.value = {
        temperature: envData.airTemp || 0,
        humidity: envData.humidity || 0,
        ph: envData.ph || 0,
        ec: envData.ec || 0,
        waterTemp: envData.waterTemp || 0,
        dataPoints: envData.dataPoints || 0
      };
    } else {
      environmentalData.value = {
        temperature: 0,
        humidity: 0,
        ph: 0,
        ec: 0,
        waterTemp: 0,
        dataPoints: 0
      };
    }
    
  } catch (error) {
    systemActivity.value = []
    environmentalData.value = {
      temperature: 0,
      humidity: 0,
      ph: 0,
      ec: 0,
      waterTemp: 0,
      dataPoints: 0
    };
    
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to load data for selected date', 'error')
    }
  } finally {
    // Clear loading states
    isLoadingActivity.value = false
    isLoadingEnvironmental.value = false
  }
}

function previousMonth() {
  currentDate.value = new Date(
    currentDate.value.getFullYear(),
    currentDate.value.getMonth() - 1
  )
}


function nextMonth() {
  currentDate.value = new Date(
    currentDate.value.getFullYear(),
    currentDate.value.getMonth() + 1
  )
}

function getDayClasses(day) {
  return {
    'calendar-day': true,
    'empty': day.isEmpty,
    'active': !day.isEmpty && growthDays.value.has(day.date),
    'start-day': !day.isEmpty && day.date === plantStartDate.value
  }
}
// Fix the formatDate function to display the correct date
function formatDate(dateString) {
  if (!dateString) return '';
  let date;
  if (typeof dateString === 'string' && dateString.length === 10 && dateString.includes('-')) {
    date = parseLocalDateString(dateString);
  } else {
    date = new Date(dateString);
  }
  return date.toLocaleDateString('en-US', { 
    weekday: 'short', 
    year: 'numeric', 
    month: 'short', 
    day: 'numeric' 
  });
}

function parseLocalDateString(dateString) {
  if (!dateString) return null;
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}
onMounted(() => {
  import('bootstrap').then(({ Modal }) => {
    analysisModal = new Modal(document.getElementById('growthAnalysisModal'))
  })
})



const analysisModalRef = ref(null)

const setAsStartDay = async () => {
  if (!selectedDate.value) return;
  
  try {
    const response = await axios.post(`${API_URL}/plant/growth/start`, {
      startDate: selectedDate.value
    });
    
    if (response.data.success) {
      plantStartDate.value = selectedDate.value;
      growthDays.value.clear();
      generateGrowthDays();
      
      if (typeof window.showToast === 'function') {
        window.showToast(response.data.message, 'success');
      }
    }
  } catch (error) {
    console.error('Error starting growth tracking:', error);
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to start growth tracking', 'error');
    }
  }
};

const removeStartDay = async () => {
  try {
    const response = await axios.post(`${API_URL}/plant/growth/stop`);
    
    if (response.data.success) {
      plantStartDate.value = null;
      growthDays.value.clear();
      
      if (typeof window.showToast === 'function') {
        window.showToast('Growth tracking stopped', 'info');
      }
    }
  } catch (error) {
    console.error('Error stopping growth tracking:', error);
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to stop growth tracking', 'error');
    }
  }
};


const changeStartDay = async () => {
  if (!selectedDate.value) return;
  
  try {
    // First stop current tracking
    await axios.post(`${API_URL}/plant/growth/stop`);
    
    // Then start with new date
    const response = await axios.post(`${API_URL}/plant/growth/start`, {
      startDate: selectedDate.value
    });
    
    if (response.data.success) {
      const oldStartDate = plantStartDate.value;
      plantStartDate.value = selectedDate.value;
      growthDays.value.clear();
      generateGrowthDays();
      
      if (typeof window.showToast === 'function') {
        window.showToast(`Growth start date changed from ${formatDate(oldStartDate)} to ${formatDate(selectedDate.value)}`, 'success');
      }
    }
  } catch (error) {
    console.error('Error changing growth start date:', error);
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to change growth start date', 'error');
    }
  }
};

const resetGrowthCycle = async () => {
  if (confirm('Are you sure you want to reset the entire growth cycle? This action cannot be undone.')) {
    try {
      const response = await axios.post(`${API_URL}/plant/growth/reset`);
      
      if (response.data.success) {
        plantStartDate.value = null;
        growthDays.value.clear();
        
        if (typeof window.showToast === 'function') {
          window.showToast('Growth cycle reset successfully', 'info');
        }
      }
    } catch (error) {
      console.error('Error resetting growth cycle:', error);
      if (typeof window.showToast === 'function') {
        window.showToast('Failed to reset growth cycle', 'error');
      }
    }
  }
};

const generateGrowthDays = () => {
  if (!plantStartDate.value) return;
  
  const startDate = parseLocalDateString(plantStartDate.value);
  const today = new Date();
  const currentDate = new Date(startDate);
  
  while (currentDate <= today) {
    const dateString = [
      currentDate.getFullYear(),
      String(currentDate.getMonth() + 1).padStart(2, '0'),
      String(currentDate.getDate()).padStart(2, '0')
    ].join('-');
    
    growthDays.value.add(dateString);
    currentDate.setDate(currentDate.getDate() + 1);
  }
};

const calculateTotalGrowthDays = () => {
  if (!plantStartDate.value) return 0;
  
  const startDate = parseLocalDateString(plantStartDate.value);
  const today = new Date();
  const diffTime = today - startDate;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  
  return Math.max(0, diffDays);
};

const loadGrowthTrackingStatus = async () => {
  try {
    const response = await axios.get(`${API_URL}/plant/growth/status`);
    if (response.data.success && response.data.data.isActive) {
      plantStartDate.value = response.data.data.startDate?.split('T')[0] || null;
      if (plantStartDate.value) {
        generateGrowthDays();
      }
    }
  } catch (error) {
    console.error('Error loading growth tracking status:', error);
  }
};

onMounted(async () => {
  const modalElement = document.getElementById('growthAnalysisModal')
  if (modalElement) {
    analysisModalRef.value = new Modal(modalElement, {
      backdrop: 'static',
      keyboard: false
    })
  }
    await loadGrowthTrackingStatus();
})



// Clean up
onUnmounted(() => {
  analysisModalRef.value?.dispose()
})
</script>

<style scoped>
.calendar {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px; /* Reduced gap for mobile */
  padding: 10px;
  flex: 1;
  min-height: 0;
}

.calendar-header {
  text-align: center;
  font-weight: bold;
  color: var(--text-color-secondary);
  padding: 4px 2px; /* Reduced padding for mobile */
  font-size: 0.9rem;
}

.calendar-day {
  min-height: 45px; /* Slightly smaller for mobile */
  height: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background-color: var(--card-bg);
  cursor: pointer;
  transition: all 0.3s ease;
  font-size: 0.85rem;
}

.calendar-day:hover:not(.empty) {
  background-color: var(--glass-effect);
  transform: scale(1.05);
}

.calendar-day.empty {
  background-color: transparent;
  border: none;
  cursor: default;
}

.calendar-day.active {
  background-color: var(--success-color);
  color: white;
}

.calendar-day.start-day {
  border: 2px solid var(--accent-color);
}

.day-number {
  font-size: 1rem;
  font-weight: 500;
}

.growth-indicator {
  font-size: 0.65rem;
  margin-top: 1px;
  text-align: center;
  line-height: 1;
}


.calendar-footer {
  border-top: 1px solid var(--border-color);
  padding-top: 1rem;
}

.growth-info {
  display: flex;
  justify-content: space-between;
  color: var(--text-color);
}

.growth-stage {
  font-weight: 500;
}



.month-display {
  min-width: 140px;
  text-align: center;
  color: white;
  font-weight: 500;
  padding: 0.25rem 0.5rem;
}

.card-body {
  height: 100%;
  display: flex;
  flex-direction: column;
}

@media (max-width: 768px) {
  .calendar-day {
    min-height: 50px;
    font-size: 0.9rem;
  }

  .growth-indicator {
    font-size: 0.7rem;
  }
}

.analysis-section {
  margin-bottom: 1.5rem;
}

.section-title {
  margin-bottom: 1rem;
  color: var(--text-color);
  font-weight: 600;
}

.data-card {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem;
  background: var(--glass-effect);
  border-radius: 6px;
  min-height: 60px;
}

.data-card i {
  font-size: 1.25rem;
  color: var(--accent-color);
  min-width: 20px;
  text-align: center;
}

.data-content {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.data-content label {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.25rem;
}

.data-content span {
  font-weight: 500;
  font-size: 0.9rem;
  color: var(--text-color);
}

.activity-timeline {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.scrollable-activity {
  max-height: 300px;
  overflow-y: auto;
  padding-right: 0.5rem;
}

.scrollable-activity::-webkit-scrollbar {
  width: 6px;
}

.scrollable-activity::-webkit-scrollbar-track {
  background: var(--glass-effect);
  border-radius: 3px;
}

.scrollable-activity::-webkit-scrollbar-thumb {
  background: var(--accent-color);
  border-radius: 3px;
}

.scrollable-activity::-webkit-scrollbar-thumb:hover {
  background: var(--text-color-secondary);
}

/* Firefox scrollbar styles */
.scrollable-activity {
  scrollbar-width: thin;
  scrollbar-color: var(--accent-color) var(--glass-effect);
}

.activity-item {
  display: flex;
  gap: 1rem;
  padding: 0.5rem;
  background: var(--glass-effect);
  border-radius: 4px;
  flex-shrink: 0;
}

.activity-time {
  font-family: monospace;
  color: var(--accent-color);
  min-width: 60px;
}

.activity-description {
  flex: 1;
}

.growth-metrics {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1rem;
}

.metric-item {
  display: flex;
  flex-direction: column;
  padding: 0.75rem;
  background: var(--glass-effect);
  border-radius: 4px;
}

.dates-timeline {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.date-item {
  display: flex;
  justify-content: space-between;
  padding: 0.5rem;
  background: var(--glass-effect);
  border-radius: 4px;
}

.health-excellent { color: var(--success-color); }
.health-good { color: var(--bs-primary); }
.health-fair { color: var(--warning-color); }
.health-poor { color: var(--danger-color); }

/* Add after existing styles */
.harvest-estimation {
  border-top: 1px solid var(--border-color);
  padding-top: 0.75rem;
  margin-top: 0.75rem;
}

.harvest-info {
  display: flex;
  align-items: center;
  margin-bottom: 0.5rem;
  color: var(--text-color);
}

.harvest-progress {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.progress {
  background-color: var(--glass-effect);
  border-radius: 4px;
  overflow: hidden;
}

.progress-bar {
  transition: width 0.6s ease;
}

.text-muted {
  font-size: 0.8rem;
  text-align: right;
}

.card-header {
  padding: 1rem 1.5rem;

  border-bottom: none;
  color: white;
}

.card-header h5 {
  font-size: 1.25rem;
  font-weight: 600;
  margin: 0;
  display: flex;
  align-items: center;
  color: white;
}

.card-header .fas:not(.fa-spinner) {
  animation: none;
  color: white;
}

.calendar-controls {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.calendar-controls .btn {
  padding: 0.25rem 0.5rem;
  color: white;
  border-color: rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.1);
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
}

.calendar-controls .btn:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.5);
  color: white;
}

.calendar-controls .btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.month-display {
  min-width: 140px;
  text-align: center;
  color: white;
  font-weight: 500;
  padding: 0.25rem 0.5rem;
}

/* Add styles for different activity types */
.activity-item {
  border-left: 3px solid var(--success-color);
}



.no-activity {
  text-align: center;
  padding: 1rem;
  font-style: italic;
}

/* Loading styles */
.loading-indicator {
  display: inline-flex;
  align-items: center;
  color: var(--text-color-secondary);
}

.loading-indicator i {
  animation: spin 1s linear infinite;
  font-size: 0.9rem;
}

.loading-indicator small {
  font-size: 0.8rem;
}

/* Activity loading */
.activity-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
  background: var(--glass-effect);
  border-radius: 8px;
}

.loading-spinner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  color: var(--text-color-secondary);
}

.loading-spinner i {
  font-size: 1.5rem;
  color: var(--accent-color);
  animation: spin 1s linear infinite;
}

.loading-spinner span {
  font-size: 0.9rem;
  font-weight: 500;
}

/* Environmental loading */
.environmental-loading {
  margin-bottom: 1rem;
}

.loading-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
}

.loading-card {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem;
  background: var(--glass-effect);
  border-radius: 6px;
  min-height: 60px;
}

.loading-icon {
  width: 20px;
  height: 20px;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.4), transparent);
  background-size: 200% 100%;
  border-radius: 4px;
  animation: shimmer 1.5s infinite;
}

.loading-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.loading-line {
  height: 0.75rem;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.4), transparent);
  background-size: 200% 100%;
  border-radius: 4px;
  animation: shimmer 1.5s infinite;
}

.loading-line.short {
  width: 60%;
  height: 0.6rem;
}

.loading-line.long {
  width: 80%;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

@keyframes shimmer {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}

/* Dark mode support for loading */
:deep(.dark-mode) .loading-icon,
:deep(.dark-mode) .loading-line {
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.1), transparent);
  background-size: 200% 100%;
}

:deep(.dark-mode) .activity-loading,
:deep(.dark-mode) .loading-card {
  background: rgba(255, 255, 255, 0.05);
}

:deep(.dark-mode) .loading-spinner {
  color: var(--text-color-secondary);
}

:deep(.dark-mode) .loading-indicator {
  color: var(--text-color-secondary);
}

/* Responsive loading adjustments */
@media (max-width: 768px) {
  .loading-grid {
    grid-template-columns: 1fr;
    gap: 0.75rem;
  }
  
  .loading-card {
    min-height: 50px;
    padding: 0.5rem;
  }
  
  .loading-spinner {
    gap: 0.5rem;
  }
  
  .loading-spinner i {
    font-size: 1.25rem;
  }
  
  .loading-spinner span {
    font-size: 0.8rem;
  }
}

@media (max-width: 576px) {
  .loading-indicator {
    display: block;
    margin-top: 0.25rem;
  }
  
  .loading-indicator small {
    display: block;
    margin-top: 0.25rem;
  }
}
</style>