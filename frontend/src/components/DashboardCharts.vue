<template>
  <div class="row g-4 mb-4">
    <!-- Water Condition Data Card -->
    <div class="col-md-6">
      <div class="chart-card">
        <div class="chart-card-header">
          <h5 class="chart-title">
            <i class="fas fa-flask me-2"></i>
            Water Condition Data
          </h5>
          <div class="chart-actions">
            <button class="btn btn-sm btn-outline-secondary" @click="manualRefresh" title="Refresh">
              <i class="fas fa-sync-alt"></i>
            </button>
          </div>
        </div>
        <div class="chart-tabs">
          <ul class="nav nav-tabs" id="waterConditionTabs" role="tablist">
            <li class="nav-item" role="presentation">
              <button class="nav-link active" data-bs-toggle="tab" data-bs-target="#combined-water" type="button" role="tab" @click="handleTabSwitch('combined-water')">All</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#water-temp" type="button" role="tab" @click="handleTabSwitch('water-temp')">Water Temp</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#ph" type="button" role="tab" @click="handleTabSwitch('ph')">pH</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#ec" type="button" role="tab" @click="handleTabSwitch('ec')">EC</button>
            </li>
          </ul>
          <div class="tab-content">
            <div class="tab-pane fade show active" id="combined-water" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="phEcChart"></canvas>
              </div>
            </div>
            <div class="tab-pane fade" id="water-temp" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="waterTempChart"></canvas>
              </div>
            </div>
            <div class="tab-pane fade" id="ph" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="phChart"></canvas>
              </div>
            </div>
            <div class="tab-pane fade" id="ec" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="ecChart"></canvas>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <!-- Environmental Data Card -->
    <div class="col-md-6">
      <div class="chart-card">
        <div class="chart-card-header">
          <h5 class="chart-title">
            <i class="fas fa-thermometer-half me-2"></i>
            Environmental Data
          </h5>
          <div class="chart-actions">
            <button class="btn btn-sm btn-outline-secondary" @click="manualRefresh" title="Refresh">
              <i class="fas fa-sync-alt"></i>
            </button>
          </div>
        </div>
        <div class="chart-tabs">
          <ul class="nav nav-tabs" id="environmentalTabs" role="tablist">
            <li class="nav-item" role="presentation">
              <button class="nav-link active" data-bs-toggle="tab" data-bs-target="#combined-env" type="button" role="tab" @click="handleTabSwitch('combined-env')">All</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#air-temp" type="button" role="tab" @click="handleTabSwitch('air-temp')">Air Temp</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#humidity" type="button" role="tab" @click="handleTabSwitch('humidity')">Humidity</button>
            </li>
          </ul>
          <div class="tab-content">
            <div class="tab-pane fade show active" id="combined-env" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="envChart"></canvas>
              </div>
            </div>
            <div class="tab-pane fade" id="air-temp" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="airTempChart"></canvas>
              </div>
            </div>
            <div class="tab-pane fade" id="humidity" role="tabpanel">
              <div class="chart-body">
                <div v-if="!hasData" class="no-data-message">
                  <i class="fas fa-chart-line mb-3"></i>
                  <p>No data available yet</p>
                </div>
                <canvas v-else ref="humidityChart"></canvas>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick, inject, computed } from 'vue'
import axios from 'axios'
import { Chart, registerables } from 'chart.js/auto'

Chart.register(...registerables)

// Constants
const API_URL = process.env.VUE_APP_API_URL;
const MAX_DATA_POINTS = 20;

// Inject theme functions from parent
const updateChartColors = inject('updateChartColors', () => {});
const isDarkMode = inject('isDarkMode', ref(false));

// State
const chartData = ref({
  timestamps: [],
  labels: [],
  ph: [], ec: [], waterTemp: [], airTemp: [], humidity: []
});

const lastTimestamp = ref(null);

// Check if we have any actual data
const hasData = computed(() => {
  return chartData.value.labels.length > 0;
});

// Chart refs
const phEcChart = ref(null)
const waterTempChart = ref(null)
const phChart = ref(null)
const ecChart = ref(null)
const envChart = ref(null)
const airTempChart = ref(null)
const humidityChart = ref(null)
const chartRefs = { phEcChart, waterTempChart, phChart, ecChart, envChart, airTempChart, humidityChart }
let chartInstances = {}

// Chart configurations
const chartConfigs = [
  {
    ref: 'phEcChart',
    datasets: [
      { label: 'pH Level', field: 'ph', color: '#9ACD32', yAxis: 'y' },
      { label: 'EC (mS/cm)', field: 'ec', color: '#FFD700', yAxis: 'y' },
      { label: 'Water Temp (°C)', field: 'waterTemp', color: '#FF6B6B', yAxis: 'y' }
    ]
  },
  { ref: 'waterTempChart', datasets: [{ label: 'Water Temp (°C)', field: 'waterTemp', color: '#FF6B6B', yAxis: 'y' }] },
  { ref: 'phChart', datasets: [{ label: 'pH Level', field: 'ph', color: '#9ACD32', yAxis: 'y' }] },
  { ref: 'ecChart', datasets: [{ label: 'EC (mS/cm)', field: 'ec', color: '#FFD700', yAxis: 'y' }] },
  {
    ref: 'envChart',
    datasets: [
      { label: 'Air Temp (°C)', field: 'airTemp', color: '#ef476f', yAxis: 'y' },
      { label: 'Humidity (%)', field: 'humidity', color: '#06d6a0', yAxis: 'y' }
    ]
  },
  { ref: 'airTempChart', datasets: [{ label: 'Air Temp (°C)', field: 'airTemp', color: '#ef476f', yAxis: 'y' }] },
  { ref: 'humidityChart', datasets: [{ label: 'Humidity (%)', field: 'humidity', color: '#06d6a0', yAxis: 'y' }] }
]

// Theme detection
const detectDarkMode = () => {
  return document.documentElement.classList.contains('dark-mode') || 
         document.body.classList.contains('dark-mode') ||
         document.documentElement.getAttribute('data-theme') === 'dark' ||
         document.documentElement.getAttribute('data-bs-theme') === 'dark';
};

const getChartOptions = () => {
  const isDark = detectDarkMode();
  
  const colors = isDark ? {
    legend: '#ffffff',
    axis: '#ffffff', 
    grid: 'rgba(255, 255, 255, 0.1)',
    tooltipBg: 'rgba(22, 36, 71, 0.95)',
    tooltipText: '#ffffff',
    tooltipBorder: 'rgba(255, 255, 255, 0.2)'
  } : {
    legend: '#333333',
    axis: '#666666',
    grid: 'rgba(0, 0, 0, 0.1)',
    tooltipBg: 'rgba(255, 255, 255, 0.95)',
    tooltipText: '#333333',
    tooltipBorder: 'rgba(0, 0, 0, 0.1)'
  };

  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: {
      legend: {
        display: true,
        position: 'top',
        labels: { 
          usePointStyle: true,
          color: colors.legend,
          font: { size: 12 }
        }
      },
      tooltip: { 
        mode: 'index', 
        intersect: false,
        backgroundColor: colors.tooltipBg,
        titleColor: colors.tooltipText,
        bodyColor: colors.tooltipText,
        borderColor: colors.tooltipBorder,
        borderWidth: 1
      }
    },
    elements: {
      point: { radius: 3 },
      line: { tension: 0.4 }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          maxTicksLimit: 8,
          color: colors.axis,
          font: { size: 11 },
          callback: function (v) {
            const label = this.getLabelForValue(v)
            return label ? label.split(':').slice(0, 2).join(':') : ''
          }
        },
        title: { color: colors.axis }
      },
      y: {
        beginAtZero: false,
        grid: { color: colors.grid },
        ticks: {
          color: colors.axis,
          font: { size: 11 },
          callback: v => Number(v).toFixed(1)
        },
        title: { color: colors.axis }
      }
    }
  }
}

// Helper functions
function formatTime(ts) {
  const d = new Date(ts)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function addReading(readings, timestamp) {
  chartData.value.labels.push(formatTime(timestamp))
  chartData.value.ph.push(readings.ph?.value ?? null)
  chartData.value.ec.push(readings.ec?.value ?? null)
  chartData.value.waterTemp.push(readings.waterTemp?.value ?? null)
  chartData.value.airTemp.push(readings.airTemp?.value ?? null)
  chartData.value.humidity.push(readings.humidity?.value ?? null)
  
  Object.keys(chartData.value).forEach(key => {
    if (chartData.value[key].length > MAX_DATA_POINTS) chartData.value[key].shift()
  })
}

function clearData() {
  Object.keys(chartData.value).forEach(key => {
    chartData.value[key] = []
  })
}

// Update all charts with current data
function updateAllCharts() {
  if (!hasData.value) return;
  
  chartConfigs.forEach(cfg => {
    const chart = chartInstances[cfg.ref]
    if (!chart) return
    chart.data.labels = [...chartData.value.labels]
    cfg.datasets.forEach((ds, i) => {
      chart.data.datasets[i].data = [...chartData.value[ds.field]]
    })
    chart.update('none')
  })
}

const handleTabSwitch = async (tabId) => {
  await nextTick();
  
  setTimeout(() => {
    const tabPane = document.getElementById(tabId);
    if (tabPane && tabPane.classList.contains('active')) {
      const canvas = tabPane.querySelector('canvas');
      if (canvas && hasData.value) {
        const canvasRef = Object.keys(chartRefs).find(key => 
          chartRefs[key].value === canvas
        );
        
        if (canvasRef && !chartInstances[canvasRef]) {
          initSingleChart(canvasRef);
        } else if (canvasRef && chartInstances[canvasRef]) {
          updateSingleChart(canvasRef);
        }
      }
    }
  }, 100);
};

const initSingleChart = (refName) => {
  const canvas = chartRefs[refName]?.value;
  if (!canvas || !document.contains(canvas) || !hasData.value) return;
  
  const config = chartConfigs.find(cfg => cfg.ref === refName);
  if (!config) return;
  
  if (chartInstances[refName]) {
    try {
      chartInstances[refName].destroy();
    } catch (error) {
      console.warn(`Error destroying chart ${refName}:`, error);
    }
  }
  
  try {
    chartInstances[refName] = new Chart(canvas, {
      type: 'line',
      data: {
        labels: [...chartData.value.labels],
        datasets: config.datasets.map(ds => ({
          label: ds.label,
          data: [...chartData.value[ds.field]],
          borderColor: ds.color,
          backgroundColor: ds.color,
          yAxisID: ds.yAxis,
          fill: false,
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 2,
          tension: 0.4
        }))
      },
      options: getChartOptions()
    });
  } catch (error) {
    console.error(`Failed to create chart ${refName}:`, error);
  }
};

const updateSingleChart = (refName) => {
  const chart = chartInstances[refName];
  if (!chart || !hasData.value) return;
  
  const config = chartConfigs.find(cfg => cfg.ref === refName);
  if (!config) return;
  
  chart.data.labels = [...chartData.value.labels];
  config.datasets.forEach((ds, i) => {
    if (chart.data.datasets[i]) {
      chart.data.datasets[i].data = [...chartData.value[ds.field]];
    }
  });
  chart.update('none');
};

async function initCharts() {
  await nextTick();
  
  if (!hasData.value) return;
  
  for (const cfg of chartConfigs) {
    const canvas = chartRefs[cfg.ref]?.value;
    
    if (!canvas) {
      console.warn(`Canvas ref ${cfg.ref} not found`);
      continue;
    }
    
    try {
      chartInstances[cfg.ref] = new Chart(canvas, {
        type: 'line',
        data: {
          labels: [],
          datasets: cfg.datasets.map(ds => ({
            label: ds.label,
            data: [],
            borderColor: ds.color,
            backgroundColor: ds.color,
            yAxisID: ds.yAxis,
            fill: false,
            pointRadius: 3,
            pointHoverRadius: 5,
            borderWidth: 2,
            tension: 0.4
          }))
        },
        options: getChartOptions()
      });
    } catch (error) {
      console.error(`Failed to create chart ${cfg.ref}:`, error);
    }
  }
}

// Fetch initial chart data
async function fetchInitialData() {
  try {
    const now = new Date()
    const from = new Date(now.getTime() - 2 * 60 * 60 * 1000)
    const params = {
      from: from.toISOString(),
      to: now.toISOString(),
      limit: MAX_DATA_POINTS
    }
    const { data } = await axios.get(`${API_URL}/readings/history`, { params })
    
    clearData()
    
    if (data?.success && Array.isArray(data.data) && data.data.length > 0) {
      const readings = data.data.slice(-MAX_DATA_POINTS)
      readings.forEach(r => addReading(r.readings, r.timestamp))
      lastTimestamp.value = readings.length ? readings[readings.length - 1].timestamp : null
      
      // Initialize charts only if we have data
      await nextTick();
      await initCharts();
      updateAllCharts();
    }
  } catch (e) {
    console.warn('Failed to fetch initial data', e)
  }
}

// Manual refresh handler
function manualRefresh() {
  fetchInitialData()
}

// Public methods for parent component
const updateChartsWithData = (readings, timestamp) => {
  if (lastTimestamp.value !== timestamp) {
    lastTimestamp.value = timestamp;
    addReading(readings, timestamp);
    
    // Initialize charts if this is the first data
    if (chartData.value.labels.length === 1) {
      nextTick().then(() => {
        initCharts();
        updateAllCharts();
      });
    } else {
      updateAllCharts();
    }
  }
};

const refreshCharts = () => {
  fetchInitialData();
};

// Expose methods to parent
defineExpose({
  updateChartsWithData,
  refreshCharts
});

// Lifecycle
onMounted(async () => {
  await nextTick();
  
  setTimeout(async () => {
    try {
      await fetchInitialData();
      
      const handleResize = () => {
        setTimeout(() => {
          if (hasData.value) {
            updateAllCharts();
          }
        }, 200);
      };
      
      window.addEventListener('resize', handleResize);
    } catch (error) {
      console.error('Error during chart initialization:', error);
    }
  }, 100);
});

onUnmounted(() => {
  try {
    Object.values(chartInstances).forEach(c => c?.destroy())
    window.removeEventListener('resize', () => setTimeout(updateAllCharts, 200))
  } catch (error) {
    // Silent cleanup
  }
});
</script>

<style scoped>
/* Chart-specific styles */
.chart-card {
  background: var(--card-bg);
  border-radius: 12px;
  border: 1px solid var(--border-color);
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;
  height: 100%;
  overflow: hidden;
}

.chart-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 12px rgba(0, 0, 0, 0.15);
}

.chart-card-header {
  padding: 1rem;
  border-bottom: 1px solid var(--border-color);
  background: var(--card-header);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.chart-title {
  margin: 0;
  font-weight: 600;
  font-size: 1.1rem;
  color: white;
}

.chart-title i {
  color: white;
}

.chart-actions {
  display: flex;
  gap: 0.5rem;
}

.chart-actions .btn {
  padding: 0.25rem 0.5rem;
  color: white;
  border-color: rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.1);
}

.chart-actions .btn:hover {
  background: rgba(255, 255, 255, 0.2);
}

.chart-body {
  padding: 1rem;
  height: 400px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.no-data-message {
  text-align: center;
  color: var(--text-color-secondary);
  font-size: 1.1rem;
}

.no-data-message i {
  font-size: 3rem;
  color: var(--text-color-secondary);
  opacity: 0.5;
}

.no-data-message p {
  margin: 0;
  font-weight: 500;
}

.chart-tabs {
  display: flex;
  flex-direction: column;
  height: calc(100% - 56px);
}

.nav-tabs {
  padding: 0 1rem;
  background-color: var(--bg-muted, #f8f9fa);
  border-bottom: 1px solid var(--border-color);
}

.nav-tabs .nav-link {
  color: var(--text-color-secondary);
  border-radius: 0;
  padding: 0.5rem 1rem;
  margin-right: 0.25rem;
  font-size: 0.9rem;
  transition: all 0.2s ease;
}

.nav-tabs .nav-link.active {
  color: var(--accent-color);
  border-color: var(--border-color) var(--border-color) transparent;
  background-color: var(--card-bg);
  font-weight: 500;
}

.tab-content {
  flex: 1;
  overflow: hidden;
}

.tab-pane {
  height: 100%;
}

/* Dark mode styles */
.dark-mode .chart-card {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .chart-card-header {
  background: var(--card-header-dark, linear-gradient(135deg, #0077b6 0%, #0096c7 100%));
}

.dark-mode .nav-tabs {
  background-color: rgba(22, 36, 71, 0.8);
  border-color: rgba(255, 255, 255, 0.1);
}

.dark-mode .nav-tabs .nav-link {
  color: rgba(255, 255, 255, 0.7);
  border-color: transparent;
}

.dark-mode .nav-tabs .nav-link:hover {
  color: rgba(255, 255, 255, 0.9);
  border-color: rgba(255, 255, 255, 0.2);
}

.dark-mode .nav-tabs .nav-link.active {
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.1) rgba(255, 255, 255, 0.1) transparent;
  background-color: var(--card-bg, #162447);
  font-weight: 600;
}

.dark-mode .tab-content {
  background-color: var(--card-bg);
}

.dark-mode .chart-body {
  background-color: var(--card-bg);
}

.dark-mode canvas {
  background-color: transparent !important;
}
</style>