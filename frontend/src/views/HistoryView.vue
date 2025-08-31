<template>
  <div class="container-fluid py-4">
    <!-- Enhanced page header -->
    <div class="page-header mb-4">
      <h2><i class="fas fa-chart-line me-2"></i>Historical Data Analytics</h2>
      <p class="text-muted">Comprehensive sensor data analysis and trends</p>
      <div class="header-stats mt-3">
        <span class="badge bg-primary fs-6">{{ historicalData.length }} Records</span>
      </div>
    </div>

    <div class="row g-4">
      <!-- Enhanced Date Range Selector -->
      <div class="col-12">
        <div class="card filter-card shadow-sm">
          <div class="card-body">
            <div class="filter-header mb-3">
              <h6 class="filter-title">
                <i class="fas fa-filter me-2"></i>Date Range Filter
              </h6>
            </div>
            <div class="d-flex flex-wrap gap-3 align-items-end justify-content-between">
              <div class="d-flex gap-3 align-items-end flex-wrap">
                <div class="date-input">
                  <label class="form-label fw-semibold">From Date</label>
                  <div class="input-group">
                    <span class="input-group-text"><i class="fas fa-calendar-alt"></i></span>
                    <input type="date" class="form-control" v-model="dateRange.from">
                  </div>
                </div>
                <div class="date-input">
                  <label class="form-label fw-semibold">To Date</label>
                  <div class="input-group">
                    <span class="input-group-text"><i class="fas fa-calendar-alt"></i></span>
                    <input type="date" class="form-control" v-model="dateRange.to">
                  </div>
                </div>
              </div>
              <div class="d-flex gap-2 flex-wrap">
                <button class="btn btn-outline-primary btn-sm quick-date-btn" @click="setQuickDate('week')">
                  <i class="fas fa-calendar-week me-1"></i>Last Week
                </button>
                <button class="btn btn-outline-primary btn-sm quick-date-btn" @click="setQuickDate('month')">
                  <i class="fas fa-calendar-month me-1"></i>Last Month
                </button>
                <button class="btn btn-success update-btn" @click="fetchHistoricalData" :disabled="isLoading">
                  <i class="fas fa-sync-alt me-2" :class="{ 'fa-spin': isLoading }"></i>
                  {{ isLoading ? 'Loading...' : 'Update Data' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Enhanced Charts Section -->
      <div class="col-12">
        <div class="card chart-card shadow-sm">
          <div class="card-header chart-header">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
              <div class="chart-title-section">
                <h5 class="chart-title mb-1">
                  <i class="fas fa-chart-area me-2"></i>Sensor Data Visualization
                </h5>
                <p class="chart-subtitle mb-0">Real-time trends and historical patterns</p>
              </div>
              <div class="chart-controls">
                <div class="btn-group chart-tabs" role="group">
                  <button 
                    v-for="chart in availableCharts" 
                    :key="chart.id"
                    class="btn chart-tab-btn"
                    :class="{ 'active': selectedChart === chart.id }"
                    @click="selectedChart = chart.id"
                  >
                    <i :class="chart.icon" class="me-2"></i>
                    <span>{{ chart.name }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div class="card-body chart-body">
            <div class="chart-container" :class="{ 'loading': isLoading }">
              <div v-if="isLoading" class="chart-overlay">
                <div class="spinner-border text-primary" role="status">
                  <span class="visually-hidden">Loading chart data...</span>
                </div>
                <p class="loading-text mt-2">Analyzing sensor data...</p>
              </div>
              <div class="chart-info-bar mb-3" v-if="!isLoading && historicalData.length > 0">
                <div class="chart-stats">
                  <span class="chart-stat">
                    <i class="fas fa-calendar me-1"></i>
                    {{ getDateRangeText() }}
                  </span>
                  <span class="chart-stat">
                    <i class="fas fa-clock me-1"></i>
                    {{ historicalData.length }} data points
                  </span>
                </div>
              </div>
              <canvas ref="chartCanvas"></canvas>
            </div>
          </div>
        </div>
      </div>

      <!-- Enhanced Data Table -->
      <div class="col-12">
        <div class="card table-card shadow-sm">
          <div class="card-header table-header">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
              <div class="table-title-section">
                <h5 class="table-title mb-1">
                  <i class="fas fa-table me-2"></i>Detailed Sensor Records
                </h5>
                <p class="table-subtitle mb-0">Complete historical data with alerts for out-of-range values</p>
              </div>
              <div class="table-controls d-flex gap-2">
                <span class="badge bg-primary record-count me-2">
                  {{ historicalData.length }} records
                </span>
                <button class="btn btn-success export-btn" @click="showExportModal" :disabled="historicalData.length === 0">
                  <i class="fas fa-file-export me-2"></i>Export Data
                </button>
              </div>
            </div>
          </div>
          <div class="card-body table-body p-0">
            <div class="table-responsive">
              <table class="table table-hover data-table mb-0">
                <thead class="table-head">
                  <tr>
                    <th class="timestamp-col">
                      <i class="fas fa-clock me-2"></i>Timestamp
                    </th>
                    <th class="ph-col">
                      <i class="fas fa-flask me-2"></i>pH Level
                    </th>
                    <th class="ec-col">
                      <i class="fas fa-bolt me-2"></i>EC (mS/cm)
                    </th>
                    <th class="temp-col">
                      <i class="fas fa-thermometer-half me-2"></i>Water Temp (°C)
                    </th>
                    <th class="temp-col">
                      <i class="fas fa-temperature-high me-2"></i>Air Temp (°C)
                    </th>
                    <th class="humidity-col">
                      <i class="fas fa-tint me-2"></i>Humidity (%)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="isLoading">
                    <td colspan="6" class="text-center py-5 loading-row">
                      <div class="spinner-border text-primary mb-2" role="status">
                        <span class="visually-hidden">Loading data...</span>
                      </div>
                      <div class="loading-text">Loading historical data...</div>
                    </td>
                  </tr>
                  <tr v-else-if="historicalData.length === 0" class="empty-row">
                    <td colspan="6" class="text-center py-5">
                      <div class="empty-state">
                        <i class="fas fa-database empty-icon mb-2"></i>
                        <div class="empty-text">No data available for selected date range</div>
                        <small class="text-muted">Try selecting a different date range or check your sensors</small>
                      </div>
                    </td>
                  </tr>
                  <tr v-else v-for="record in historicalData" 
                      :key="record.timestamp"
                      class="data-row">
                    <td class="timestamp-cell">{{ formatDate(record.timestamp) }}</td>
                    <td class="ph-cell">{{ record.ph.toFixed(2) }}</td>
                    <td class="ec-cell">{{ record.ec.toFixed(2) }}</td>
                    <td class="temp-cell">{{ record.waterTemp.toFixed(2) }}</td>
                    <td class="temp-cell">{{ record.airTemp.toFixed(2) }}</td>
                    <td class="humidity-cell">{{ record.humidity.toFixed(2) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Export Modal -->
    <div class="modal fade" id="exportModal" tabindex="-1" aria-labelledby="exportModalLabel" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="exportModalLabel">
              <i class="fas fa-file-export me-2"></i>Export Historical Data
            </h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <div class="mb-3">
              <label for="exportFormat" class="form-label">Export Format</label>
              <select class="form-select" id="exportFormat" v-model="exportSettings.format">
                <option value="csv">CSV (Comma Separated Values)</option>
                <option value="pdf">PDF (Portable Document Format)</option>
              </select>
            </div>
            <div class="row g-3">
              <div class="col-md-6">
                <label for="exportFromDate" class="form-label">From Date</label>
                <input type="date" class="form-control" id="exportFromDate" v-model="exportSettings.fromDate">
              </div>
              <div class="col-md-6">
                <label for="exportToDate" class="form-label">To Date</label>
                <input type="date" class="form-control" id="exportToDate" v-model="exportSettings.toDate">
              </div>
            </div>
            <div class="mt-3">
              <div class="form-check">
                <input class="form-check-input" type="checkbox" id="includeCharts" v-model="exportSettings.includeCharts" :disabled="exportSettings.format !== 'pdf'">
                <label class="form-check-label" for="includeCharts">
                  Include charts in PDF export
                </label>
              </div>
            </div>
            <div class="alert alert-info mt-3">
              <i class="fas fa-info-circle me-2"></i>
              Data will be exported with 2 decimal precision for sensor readings.
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel-btn" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-success export-execute-btn" @click="executeExport" :disabled="isExporting">
              <span v-if="isExporting" class="spinner-border spinner-border-sm me-2" role="status"></span>
              <i v-else :class="exportSettings.format === 'pdf' ? 'fas fa-file-pdf' : 'fas fa-file-csv'" class="me-2"></i>
              {{ isExporting ? 'Exporting...' : 'Export ' + exportSettings.format.toUpperCase() }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import Chart from 'chart.js/auto'
import axios from 'axios'
import { Modal } from 'bootstrap'
import jsPDF from 'jspdf'
import 'jspdf-autotable'

// State
const dateRange = ref({
  from: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
  to: new Date().toISOString().split('T')[0]
})

const isLoading = ref(false)
const isExporting = ref(false)

const exportSettings = ref({
  format: 'csv',
  fromDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
  toDate: new Date().toISOString().split('T')[0],
  includeCharts: true
})

const availableCharts = [
  { id: 'ph', name: 'pH Level', icon: 'fas fa-flask' },
  { id: 'ec', name: 'EC Level', icon: 'fas fa-bolt' },
  { id: 'water-temp', name: 'Water Temperature', icon: 'fas fa-thermometer-half' },
  { id: 'air-temp', name: 'Air Temperature', icon: 'fas fa-temperature-high' },
  { id: 'humidity', name: 'Humidity', icon: 'fas fa-tint' }
]

const selectedChart = ref('ph')
const chartCanvas = ref(null)
const historicalData = ref([])
let chart = null

// Methods
const fetchHistoricalData = async () => {
  isLoading.value = true
  try {
    const response = await axios.get('/api/readings/history', {
      params: {
        from: dateRange.value.from,
        to: dateRange.value.to
      }
    })
    
    if (response.data.success && response.data.data) {
      historicalData.value = response.data.data.map(record => ({
        timestamp: record.timestamp,
        ph: record.readings?.ph?.value || 0,
        ec: record.readings?.ec?.value || 0,
        waterTemp: record.readings?.waterTemp?.value || 0,
        airTemp: record.readings?.airTemp?.value || 0,
        humidity: record.readings?.humidity?.value || 0
      })).filter(record => 
        record.ph > 0 || record.ec > 0 || record.waterTemp > 0 || record.airTemp > 0 || record.humidity > 0
      )
    } else {
      historicalData.value = []
    }
    
    updateChart()
  } catch (error) {
    console.error('Error fetching historical data:', error)
    historicalData.value = []
  } finally {
    isLoading.value = false
  }
}

// Update updateChart function
const updateChart = () => {
  if (chart) chart.destroy()
  
  const ctx = chartCanvas.value.getContext('2d')
  const data = prepareChartData()
  
  // Use direct color values instead of CSS variables
  const isDark = document.documentElement.classList.contains('dark-mode')
  const textColor = isDark ? '#ffffff' : '#2d3047'
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)'
  const borderColor = isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(0, 0, 0, 0.2)'
  
  chart = new Chart(ctx, {
    type: 'line',
    data: data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      scales: {
        x: {
          grid: {
            color: gridColor,
            borderColor: borderColor
          },
          ticks: {
            color: textColor,
            font: {
              size: 12,
              weight: '500'
            }
          }
        },
        y: {
          beginAtZero: false,
          grid: {
            color: gridColor,
            borderColor: borderColor
          },
          ticks: {
            color: textColor,
            font: {
              size: 12,
              weight: '500'
            }
          }
        }
      },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: {
            color: textColor,
            font: {
              size: 13,
              weight: '600'
            },
            usePointStyle: true,
            pointStyle: 'circle'
          }
        },
        tooltip: {
          backgroundColor: isDark ? '#000000' : '#ffffff',
          titleColor: textColor,
          bodyColor: textColor,
          borderColor: borderColor,
          borderWidth: 1,
          padding: 12,
          titleFont: {
            size: 14,
            weight: '600'
          },
          bodyFont: {
            size: 13
          },
          displayColors: true
        }
      }
    }
  })
}

// Update prepareChartData function with new chart types
const prepareChartData = () => {
  const timestamps = historicalData.value.map(record => formatDate(record.timestamp))
  const isDark = document.documentElement.classList.contains('dark-mode')
  
  const chartColors = {
    ph: isDark ? '#52b788' : '#2d6a4f',
    ec: isDark ? '#0096c7' : '#0077b6',
    waterTemp: isDark ? '#48cae4' : '#0096c7',
    airTemp: isDark ? '#ff8500' : '#ef476f',
    humidity: isDark ? '#118ab2' : '#073b4c'
  }
  
  switch (selectedChart.value) {
    case 'ph':
      return {
        labels: timestamps,
        datasets: [
          {
            label: 'pH Level',
            data: historicalData.value.map(record => record.ph),
            borderColor: chartColors.ph,
            backgroundColor: chartColors.ph + '20',
            borderWidth: 3,
            tension: 0.1,
            pointRadius: 3,
            pointHoverRadius: 6,
            fill: true
          }
        ]
      }
    case 'ec':
      return {
        labels: timestamps,
        datasets: [
          {
            label: 'EC (mS/cm)',
            data: historicalData.value.map(record => record.ec),
            borderColor: chartColors.ec,
            backgroundColor: chartColors.ec + '20',
            borderWidth: 3,
            tension: 0.1,
            pointRadius: 3,
            pointHoverRadius: 6,
            fill: true
          }
        ]
      }
    case 'water-temp':
      return {
        labels: timestamps,
        datasets: [
          {
            label: 'Water Temperature (°C)',
            data: historicalData.value.map(record => record.waterTemp),
            borderColor: chartColors.waterTemp,
            backgroundColor: chartColors.waterTemp + '20',
            borderWidth: 3,
            tension: 0.1,
            pointRadius: 3,
            pointHoverRadius: 6,
            fill: true
          }
        ]
      }
    case 'air-temp':
      return {
        labels: timestamps,
        datasets: [
          {
            label: 'Air Temperature (°C)',
            data: historicalData.value.map(record => record.airTemp),
            borderColor: chartColors.airTemp,
            backgroundColor: chartColors.airTemp + '20',
            borderWidth: 3,
            tension: 0.1,
            pointRadius: 3,
            pointHoverRadius: 6,
            fill: true
          }
        ]
      }
    case 'humidity':
      return {
        labels: timestamps,
        datasets: [
          {
            label: 'Humidity (%)',
            data: historicalData.value.map(record => record.humidity),
            borderColor: chartColors.humidity,
            backgroundColor: chartColors.humidity + '20',
            borderWidth: 3,
            tension: 0.1,
            fill: true,
            pointRadius: 3,
            pointHoverRadius: 6
          }
        ]
      }
    default:
      return { labels: [], datasets: [] }
  }
}

// Add theme change watcher
watch(() => document.documentElement.getAttribute('data-bs-theme'), (newTheme) => {
  if (chart) {
    updateChart()
  }
})

const formatDate = (timestamp) => {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric'
  }).format(new Date(timestamp))
}

const showExportModal = () => {
  exportSettings.value.fromDate = dateRange.value.from
  exportSettings.value.toDate = dateRange.value.to
  const modal = new Modal(document.getElementById('exportModal'))
  modal.show()
}

const executeExport = async () => {
  isExporting.value = true
  try {
    // Fetch data for the export date range if different from current
    let exportData = historicalData.value
    if (exportSettings.value.fromDate !== dateRange.value.from || exportSettings.value.toDate !== dateRange.value.to) {
      const response = await axios.get('/api/readings/history', {
        params: {
          from: exportSettings.value.fromDate,
          to: exportSettings.value.toDate
        }
      })
      
      if (response.data.success && response.data.data) {
        exportData = response.data.data.map(record => ({
          timestamp: record.timestamp,
          ph: record.readings?.ph?.value || 0,
          ec: record.readings?.ec?.value || 0,
          waterTemp: record.readings?.waterTemp?.value || 0,
          airTemp: record.readings?.airTemp?.value || 0,
          humidity: record.readings?.humidity?.value || 0
        })).filter(record => 
          record.ph > 0 || record.ec > 0 || record.waterTemp > 0 || record.airTemp > 0 || record.humidity > 0
        )
      } else {
        exportData = []
      }
    }

    if (exportData.length === 0) {
      alert('No data available for the selected date range')
      return
    }

    if (exportSettings.value.format === 'csv') {
      exportToCSV(exportData)
    } else {
      exportToPDF(exportData)
    }

    // Close modal
    const modal = Modal.getInstance(document.getElementById('exportModal'))
    modal.hide()
  } catch (error) {
    console.error('Error exporting data:', error)
    let errorMessage = 'Error exporting data. Please try again.'
    
    if (error.message.includes('PDF generation failed')) {
      errorMessage = `PDF Export Error: ${error.message.replace('PDF generation failed: ', '')}`
    } else if (error.response) {
      errorMessage = `Server Error: ${error.response.data?.message || 'Unable to fetch data'}`
    } else if (error.message) {
      errorMessage = `Export Error: ${error.message}`
    }
    
    alert(errorMessage)
  } finally {
    isExporting.value = false
  }
}

const exportToCSV = (data) => {
  const headers = ['Timestamp,pH,EC (mS/cm),Water Temp (°C),Air Temp (°C),Humidity (%)\n']
  const rows = data.map(record => {
    const timestamp = `"${new Date(record.timestamp).toLocaleString()}"`
    return `${timestamp},${record.ph.toFixed(2)},${record.ec.toFixed(2)},${record.waterTemp.toFixed(2)},${record.airTemp.toFixed(2)},${record.humidity.toFixed(2)}`
  })
  
  const csvContent = headers.concat(rows).join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  
  const a = document.createElement('a')
  a.href = url
  a.download = `hydroponics-data-${exportSettings.value.fromDate}-to-${exportSettings.value.toDate}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

const exportToPDF = (data) => {
  try {
    if (!data || data.length === 0) {
      alert('No data available to export')
      return
    }

    // Create new jsPDF instance - using destructured import
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4'
    })
    
    // Add title
    pdf.setFontSize(18)
    pdf.text('Hydroponics Historical Data Report', 20, 20)
    
    // Add date range
    pdf.setFontSize(12)
    const fromDate = new Date(exportSettings.value.fromDate).toLocaleDateString()
    const toDate = new Date(exportSettings.value.toDate).toLocaleDateString()
    pdf.text(`Date Range: ${fromDate} - ${toDate}`, 20, 35)
    pdf.text(`Generated on: ${new Date().toLocaleString()}`, 20, 45)
    pdf.text(`Total Records: ${data.length}`, 20, 55)

    // Prepare table data
    const tableData = data.map(record => {
      try {
        return [
          new Date(record.timestamp).toLocaleString(),
          (record.ph || 0).toFixed(2),
          (record.ec || 0).toFixed(2),
          (record.waterTemp || 0).toFixed(2),
          (record.airTemp || 0).toFixed(2),
          (record.humidity || 0).toFixed(2)
        ]
      } catch (err) {
        console.error('Error processing record:', record, err)
        return [
          'Invalid Date',
          '0.00',
          '0.00',
          '0.00',
          '0.00',
          '0.00'
        ]
      }
    })

    // Add table using autoTable - should be available after import
    pdf.autoTable({
      startY: 65,
      head: [['Timestamp', 'pH', 'EC (mS/cm)', 'Water Temp (°C)', 'Air Temp (°C)', 'Humidity (%)']],
      body: tableData,
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 2
      },
      headStyles: {
        fillColor: [41, 128, 185],
        textColor: [255, 255, 255],
        fontStyle: 'bold'
      },
      alternateRowStyles: {
        fillColor: [245, 245, 245]
      },
      columnStyles: {
        0: { cellWidth: 50 },
        1: { cellWidth: 25 },
        2: { cellWidth: 30 },
        3: { cellWidth: 35 },
        4: { cellWidth: 35 },
        5: { cellWidth: 30 }
      }
    })

    // Save the PDF
    const filename = `hydroponics-data-${exportSettings.value.fromDate}-to-${exportSettings.value.toDate}.pdf`
    pdf.save(filename)
    
    console.log('PDF exported successfully:', filename)
  } catch (error) {
    console.error('Error generating PDF:', error)
    throw new Error(`PDF generation failed: ${error.message}`)
  }
}

const setQuickDate = (period) => {
  const today = new Date()
  const from = new Date()
  
  switch(period) {
    case 'week':
      from.setDate(today.getDate() - 7)
      break
    case 'month':
      from.setMonth(today.getMonth() - 1)
      break
  }
  
  dateRange.value.from = from.toISOString().split('T')[0]
  dateRange.value.to = today.toISOString().split('T')[0]
  fetchHistoricalData()
}

const getDateRangeText = () => {
  const from = new Date(dateRange.value.from).toLocaleDateString()
  const to = new Date(dateRange.value.to).toLocaleDateString()
  return `${from} - ${to}`
}

// Watchers & Lifecycle
watch(selectedChart, updateChart)

// Update the watcher to use classList
watch(
  () => document.documentElement.classList.contains('dark-mode'),
  () => {
    if (chart) {
      updateChart()
    }
  }
)

onMounted(() => {
  fetchHistoricalData()
})
</script>

<style scoped>
/* Enhanced base styles */
.page-header {
  margin-bottom: 2rem;
}

.page-header h2 {
  font-size: 1.75rem;
  font-weight: 600;
  margin-bottom: 0.5rem;
  color: var(--text-color);
}

.page-header .text-muted {
  margin-bottom: 1rem;
  color: var(--text-color-secondary) !important;
}

.header-stats .badge {
  padding: 0.5rem 1rem;
  background: var(--accent-color);
  color: white;
}

/* Enhanced card styles */
.filter-card,
.chart-card,
.table-card {
  border-radius: 16px;
  border: 1px solid var(--border-color);
  background: var(--card-bg);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  overflow: hidden;
}

.filter-header {
  border-bottom: 1px solid var(--border-color);
  padding-bottom: 1rem;
}

.filter-title {
  color: var(--text-color);
  font-weight: 600;
  margin: 0;
}

/* Button Styles */
.quick-date-btn {
  background: transparent;
  border: 2px solid var(--accent-color);
  color: var(--accent-color);
  padding: 0.5rem 1rem;
  border-radius: 8px;
  font-weight: 500;
  transition: all 0.3s ease;
}

.quick-date-btn:hover {
  background: var(--accent-color);
  color: white;
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(64, 145, 108, 0.3);
}

.update-btn,
.export-btn,
.export-execute-btn {
  padding: 0.5rem 1rem;
  border-radius: 8px;
  font-weight: 500;
  transition: all 0.3s ease;
}

.update-btn:hover:not(:disabled),
.export-btn:hover:not(:disabled),
.export-execute-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(82, 183, 136, 0.3);
}

.update-btn:disabled,
.export-btn:disabled {
  opacity: 0.6;
}

.export-execute-btn {
  padding: 0.75rem 1.5rem;
  font-weight: 600;
}

.modal-cancel-btn {
  background: transparent;
  border: 2px solid var(--text-color-secondary);
  color: var(--text-color-secondary);
  transition: all 0.3s ease;
}

.modal-cancel-btn:hover {
  background: var(--text-color-secondary);
  color: white;
}

.date-input {
  min-width: 220px;
}

.input-group-text {
  background: var(--glass-effect);
  border-color: var(--border-color);
  color: var(--text-color-secondary);
}

.form-control {
  border-color: var(--border-color);
  background: var(--card-bg);
  color: var(--text-color);
  transition: all 0.3s ease;
}

.form-control:focus {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 0.2rem rgba(82, 183, 136, 0.25);
  background: var(--card-bg);
  color: var(--text-color);
}

.form-select {
  border-color: var(--border-color);
  background: var(--card-bg);
  color: var(--text-color);
}

/* Enhanced chart styles */
.chart-header,
.table-header {
  background: var(--card-header);
  color: white;
  padding: 1.5rem;
  border-bottom: none;
}

.chart-title,
.table-title {
  font-size: 1.25rem;
  font-weight: 600;
  margin: 0;
}

.chart-subtitle,
.table-subtitle {
  font-size: 0.9rem;
  opacity: 0.9;
  margin: 0;
}

.chart-tabs {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 0.25rem;
}

.chart-tab-btn {
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.8);
  padding: 0.75rem 1.25rem;
  border-radius: 8px;
  font-weight: 500;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
}

.chart-tab-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: white;
  transform: translateY(-1px);
}

.chart-tab-btn.active {
  background: rgba(255, 255, 255, 0.2);
  color: white;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.chart-body {
  padding: 2rem;
  padding-bottom: 3rem;
}

.chart-container {
  height: 550px;
  position: relative;
  border-radius: 12px;
  overflow: visible;
  padding-bottom: 40px;
  margin-bottom: 20px;
}

.chart-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(255, 255, 255, 0.95);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(5px);
  z-index: 10;
}

.loading-text {
  color: var(--text-color-secondary);
  font-weight: 500;
  margin: 0;
}

.chart-info-bar {
  background: var(--glass-effect);
  padding: 1rem;
  border-radius: 8px;
  border: 1px solid var(--border-color);
}

.chart-stats {
  display: flex;
  gap: 2rem;
  align-items: center;
}

.chart-stat {
  color: var(--text-color-secondary);
  font-size: 0.9rem;
  font-weight: 500;
}

/* Enhanced table styles */
.table-body {
  background: var(--card-bg);
}

.table-responsive {
  max-height: 500px;
  border-radius: 0 0 16px 16px;
}

.data-table {
  margin: 0;
}

.table-head th {
  background: var(--card-header);
  color: white;
  font-weight: 600;
  font-size: 0.9rem;
  padding: 1.25rem 1rem;
  border: none;
  position: sticky;
  top: 0;
  z-index: 5;
}

.data-row {
  transition: all 0.3s ease;
}

.data-row:hover {
  background: var(--glass-effect);
  transform: translateX(2px);
}

.data-row td {
  padding: 1rem;
  border-color: var(--border-color);
  vertical-align: middle;
}

.empty-state {
  text-align: center;
  color: var(--text-color-secondary);
}

.empty-icon {
  font-size: 3rem;
  opacity: 0.5;
}

.empty-text {
  font-size: 1.1rem;
  font-weight: 500;
  margin-bottom: 0.5rem;
}

.record-count {
  font-size: 0.85rem;
  padding: 0.5rem 0.75rem;
}

/* Dark mode enhancements */
:deep(.dark-mode) .page-header h2 {
  color: var(--text-color);
}

:deep(.dark-mode) .text-muted {
  color: var(--text-color-secondary) !important;
}

:deep(.dark-mode) .form-control,
:deep(.dark-mode) .form-select {
  background: var(--card-header-dark);
  border: 1px solid #0096c7;
  color: var(--text-color-dark) !important;
}

:deep(.dark-mode) .form-control:focus,
:deep(.dark-mode) .form-select:focus {
  background: var(--input-bg-dark);
  border-color: #90e0ef;
  box-shadow: 0 0 0 0.2rem rgba(144, 224, 239, 0.25);
  color: var(--text-color-dark) !important;
}

:deep(.dark-mode) .form-label {
  color: var(--text-color-dark) !important;
}

:deep(.dark-mode) .input-group-text {
  background: var(--card-header-dark);
  border-color: #0096c7;
  color: var(--text-color-dark);
}

:deep(.dark-mode) .quick-date-btn {
  border-color: #0096c7;
  color: #0096c7;
}

:deep(.dark-mode) .quick-date-btn:hover {
  background: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  color: white;
  border-color: #0096c7;
}

:deep(.dark-mode) .modal-cancel-btn {
  border-color: var(--text-color-dark);
  color: var(--text-color-dark);
}

:deep(.dark-mode) .modal-cancel-btn:hover {
  background: var(--text-color-dark);
  color: var(--card-bg);
}

:deep(.dark-mode) .chart-overlay {
  background: rgba(0, 0, 0, 0.9);
}

:deep(.dark-mode) .chart-info-bar {
  background: rgba(255, 255, 255, 0.05);
  border-color: var(--border-color);
}

/* Responsive design */
@media (max-width: 768px) {
  .page-header {
    padding: 1.5rem;
    text-align: center;
  }
  
  .header-stats {
    justify-content: center;
    margin-top: 1rem;
  }
  
  .chart-tabs {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 0.25rem;
  }
  
  .chart-container {
    height: 350px;
  }
  
  .date-input {
    min-width: 100%;
  }
}

/* Scrollbar styling */
.table-responsive::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.table-responsive::-webkit-scrollbar-track {
  background: var(--card-bg);
}

.table-responsive::-webkit-scrollbar-thumb {
  background: var(--border-color);
  border-radius: 3px;
}

.table-responsive::-webkit-scrollbar-thumb:hover {
  background: var(--text-color-secondary);
}

/* Animation enhancements */
.chart-tab-btn,
.data-row,
.btn {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.chart-tab-btn:hover,
.btn:hover {
  transform: translateY(-1px);
}

.data-row:hover {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}
</style>