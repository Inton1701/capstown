<template>
  <div class="container-fluid py-4">
    <div class="page-header mb-4">
      <h2><i class="fas fa-chart-bar me-2"></i>System Analytics</h2>
      <p class="text-muted">Monitor and analyze system performance metrics</p>
    </div>

    <!-- System Status Cards Row -->
    <div class="row g-4 mb-4">
      <div class="col-md-4">
        <div class="analytics-card">
          <div class="analytics-icon" :class="getCPUStatusClass()">
            <i class="fas fa-microchip"></i>
          </div>
          <div class="analytics-content">
            <h3>{{ systemStats.cpuUsage }}%</h3>
            <p>CPU Usage</p>
          </div>
          <div class="trend" :class="getCPUStatusTextClass()">
            <i class="fas fa-thermometer-half me-1"></i>
            {{ systemStats.cpuTemp }}°C
            <span class="ms-2 badge" :class="getCPUStatusBadgeClass()">
              {{ getCPUStatusText() }}
            </span>
          </div>
        </div>
      </div>

      <div class="col-md-4">
        <div class="analytics-card">
          <div class="analytics-icon" :class="getMemoryStatusClass()">
            <i class="fas fa-memory"></i>
          </div>
          <div class="analytics-content">
            <h3>{{ systemStats.memoryUsage }}%</h3>
            <p>Memory Usage</p>
          </div>
          <div class="trend" :class="getMemoryStatusTextClass()">
            <i class="fas fa-database me-1"></i>
            <div class="d-flex flex-column">
              <span>{{ systemStats.memoryUsed }}GB Used</span>
              <small class="text-muted">of {{ systemStats.memoryTotal }}GB total</small>
            </div>
            <span class="ms-2 badge" :class="getMemoryStatusBadgeClass()">
              {{ getMemoryStatusText() }}
            </span>
          </div>
        </div>
      </div>

      <div class="col-md-4">
        <div class="analytics-card">
          <div class="analytics-icon" :class="getStorageStatusClass()">
            <i class="fas fa-hdd"></i>
          </div>
          <div class="analytics-content">
            <h3>{{ systemStats.storageUsage }}%</h3>
            <p>Storage Usage</p>
          </div>
          <div class="trend" :class="getStorageStatusTextClass()">
            <i class="fas fa-folder me-1"></i>
            <div class="d-flex flex-column">
              <span>{{ systemStats.storageUsed }}GB Used</span>
              <small class="text-muted">of {{ systemStats.storageTotal }}GB total</small>
            </div>
            <span class="ms-2 badge" :class="getStorageStatusBadgeClass()">
              {{ getStorageStatusText() }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Main Analytics Charts -->
    <div class="row g-4">
      <!-- Actuator Usage Chart -->
      <div class="col-md-8">
        <div class="card h-100">
          <div class="card-header d-flex justify-content-between align-items-center">
            <h5 class="mb-0">Actuator Usage Time</h5>
            <div class="d-flex gap-2 align-items-center">
              <div class="btn-group">
                <button 
                  v-for="period in timePeriods" 
                  :key="period"
                  class="btn btn-outline-secondary btn-sm"
                  :class="{ active: selectedPeriod === period }"
                  @click="updatePeriod(period)"
                >
                  {{ period }}
                </button>
              </div>
              <div class="status-help">
                <button class="btn btn-sm btn-outline-secondary" @click="refreshActuatorData" :disabled="loadingActuatorData" data-bs-toggle="tooltip" title="Refresh Data">
                  <i class="fas fa-sync-alt" :class="{ 'fa-spin': loadingActuatorData }"></i>
                </button>
              </div>
            </div>
          </div>
          <div class="card-body">
            <div v-if="loadingActuatorData" class="d-flex justify-content-center align-items-center h-100">
              <div class="spinner-border" role="status">
                <span class="visually-hidden">Loading...</span>
              </div>
            </div>
            <div v-else-if="!actuatorUsageData" class="no-data-message">
              <i class="fas fa-chart-bar"></i>
              <h6>No Actuator Data Available</h6>
              <p>No actuator usage data found for {{ selectedPeriod.toLowerCase() }}.</p>
            </div>
            <canvas v-else ref="actuatorChart"></canvas>
          </div>
        </div>
      </div>

      <!-- Chemical Usage Chart -->
      <div class="col-md-4">
        <div class="card h-100">
          <div class="card-header d-flex justify-content-between align-items-center">
            <h5 class="mb-0">Chemical Usage</h5>
            <div class="d-flex gap-2 align-items-center">
              <div class="btn-group btn-group-sm">
                <button 
                  v-for="period in chemicalPeriods" 
                  :key="period"
                  class="btn btn-outline-secondary btn-sm"
                  :class="{ active: selectedChemicalPeriod === period }"
                  @click="updateChemicalPeriod(period)"
                >
                  {{ period }}
                </button>
              </div>
              <div class="status-help">
                <button class="btn btn-sm btn-outline-secondary" @click="refreshChemicalData" :disabled="loadingChemicalData" data-bs-toggle="tooltip" title="Refresh Data">
                  <i class="fas fa-sync-alt" :class="{ 'fa-spin': loadingChemicalData }"></i>
                </button>
              </div>
            </div>
          </div>
          <div class="card-body chemical-chart-container">
            <div v-if="loadingChemicalData" class="d-flex justify-content-center align-items-center h-100">
              <div class="spinner-border" role="status">
                <span class="visually-hidden">Loading...</span>
              </div>
            </div>
            <div v-else-if="!chemicalUsageData" class="no-data-message">
              <i class="fas fa-flask"></i>
              <h6>No Chemical Data Available</h6>
              <p>No chemical usage data found for {{ selectedChemicalPeriod.toLowerCase() }}.</p>
            </div>
         <div v-else class="chemical-usage-display">
  <!-- Donut Chart without Center Text -->
  <div class="chart-container">
    <canvas ref="chemicalChart"></canvas>
    <!-- Remove the center text overlay entirely -->
  </div>
</div>
          </div>
        </div>
      </div>

      <!-- System Events -->
  <div class="col-12">
    <div class="card">
      <div class="card-header d-flex justify-content-between align-items-center">
        <h5 class="mb-0">System Events</h5>
        <div class="d-flex gap-3 align-items-center flex-wrap">
          <!-- Export Button -->
          <button class="btn btn-success btn-sm" @click="showExportModal = true">
            <i class="fas fa-download me-1"></i>
            Export
          </button>
          
          <!-- Events per page selector -->
          <div class="d-flex align-items-center gap-2">
            <label class="form-label mb-0 text-nowrap">Show:</label>
            <select 
              v-model="eventsPerPage" 
              @change="currentPage = 1; loadSystemEvents()"
              class="form-select form-select-sm"
              style="min-width: 70px;"
            >
              <option value="10">10</option>
              <option value="20">20</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </div>
          
          <!-- Period selector -->
          <div class="btn-group btn-group-sm">
            <button 
              class="btn btn-outline-secondary"
              :class="{ active: selectedEventPeriod === 'today' }"
              @click="updateEventPeriod('today')"
            >
              Today
            </button>
            <button 
              class="btn btn-outline-secondary"
              :class="{ active: selectedEventPeriod === 'week' }"
              @click="updateEventPeriod('week')"
            >
              This Week
            </button>
            <button 
              class="btn btn-outline-secondary"
              :class="{ active: selectedEventPeriod === 'month' }"
              @click="updateEventPeriod('month')"
            >
              This Month
            </button>
            <button 
              class="btn btn-outline-secondary"
              :class="{ active: selectedEventPeriod === 'year' }"
              @click="updateEventPeriod('year')"
            >
              This Year
            </button>
          </div>
          
          <!-- Refresh Button -->
          <div class="status-help ms-auto">
            <button class="btn btn-sm btn-outline-secondary" @click="refreshSystemEvents" :disabled="loadingEvents" data-bs-toggle="tooltip" title="Refresh Events">
              <i class="fas fa-sync-alt" :class="{ 'fa-spin': loadingEvents }"></i>
            </button>
          </div>
        </div>
      </div>
      
      <div class="card-body p-0">
        <div v-if="loadingEvents" class="d-flex justify-content-center align-items-center py-4">
          <div class="spinner-border" role="status">
            <span class="visually-hidden">Loading events...</span>
          </div>
        </div>
        <div v-else class="table-responsive">
          <table class="table table-hover mb-0">
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Duration</th>
                <th>Mode</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="event in systemEvents" :key="event.time">
                <td>{{ formatEventDateTime(event.time) }}</td>
                <td>{{ event.type }}</td>
                <td>{{ event.duration }}</td>
                <td>
                  <span class="badge" :class="getModeClass(event.mode)">
                    {{ event.mode }}
                  </span>
                </td>
              </tr>
              <tr v-if="systemEvents.length === 0">
                <td colspan="4" class="text-center text-muted py-4">
                  <i class="fas fa-info-circle me-2"></i>
                  No events found for {{ selectedEventPeriod }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        
        <!-- Pagination -->
        <div v-if="totalPages > 1" class="card-footer">
          <div class="d-flex justify-content-between align-items-center">
            <div class="text-muted">
              Showing {{ ((currentPage - 1) * eventsPerPage) + 1 }} to 
              {{ Math.min(currentPage * eventsPerPage, totalEvents) }} of 
              {{ totalEvents }} events
            </div>
            
            <nav aria-label="Events pagination">
              <ul class="pagination pagination-sm mb-0">
                <li class="page-item" :class="{ disabled: currentPage === 1 }">
                  <button class="page-link" @click="prevPage" :disabled="currentPage === 1">
                    <i class="fas fa-chevron-left"></i>
                  </button>
                </li>
                
                <li 
                  v-for="page in getVisiblePages()"
                  :key="page"
                  class="page-item"
                  :class="{ active: currentPage === page }"
                >
                  <button class="page-link" @click="goToPage(page)">
                    {{ page }}
                  </button>
                </li>
                
                <li class="page-item" :class="{ disabled: currentPage === totalPages }">
                  <button class="page-link" @click="nextPage" :disabled="currentPage === totalPages">
                    <i class="fas fa-chevron-right"></i>
                  </button>
                </li>
              </ul>
            </nav>
          </div>
        </div>
      </div>
    </div>
  </div>

    <!-- Export Modal -->
    <div v-if="showExportModal" class="modal show d-block" tabindex="-1" style="background-color: rgba(0,0,0,0.5);">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">Export Analytics Data</h5>
            <button type="button" class="btn-close" @click="showExportModal = false"></button>
          </div>
          <div class="modal-body">
            <form @submit.prevent="executeExport">
              <div class="row g-3">
                <div class="col-12">
                  <label class="form-label">Time Period</label>
                  <select v-model="exportForm.period" class="form-select" @change="onPeriodChange">
                    <option value="today">Today</option>
                    <option value="weekly">Last 7 Days</option>
                    <option value="monthly">Last 30 Days</option>
                    <option value="yearly">Last Year</option>
                    <option value="custom">Custom Date Range</option>
                  </select>
                </div>
                <div class="col-md-6" v-show="exportForm.period === 'custom'">
                  <label class="form-label">From Date</label>
                  <input 
                    v-model="exportForm.startDate" 
                    type="date" 
                    class="form-control"
                    :max="exportForm.endDate"
                  >
                </div>
                <div class="col-md-6" v-show="exportForm.period === 'custom'">
                  <label class="form-label">To Date</label>
                  <input 
                    v-model="exportForm.endDate" 
                    type="date" 
                    class="form-control"
                    :min="exportForm.startDate"
                    :max="new Date().toISOString().split('T')[0]"
                  >
                </div>
                <div class="col-12">
                  <label class="form-label">Export Format</label>
                  <div class="btn-group d-flex">
                    <input 
                      type="radio" 
                      class="btn-check" 
                      v-model="exportForm.format" 
                      value="pdf" 
                      id="format-pdf"
                    >
                    <label class="btn btn-outline-primary" for="format-pdf">
                      <i class="fas fa-file-pdf me-1"></i> PDF
                    </label>
                    
                    <input 
                      type="radio" 
                      class="btn-check" 
                      v-model="exportForm.format" 
                      value="csv" 
                      id="format-csv"
                    >
                    <label class="btn btn-outline-primary" for="format-csv">
                      <i class="fas fa-file-csv me-1"></i> CSV
                    </label>
                  </div>
                </div>
                <div class="col-12" v-if="exportForm.format === 'pdf'">
                  <label class="form-label">Include</label>
                  <div class="form-check">
                    <input 
                      class="form-check-input" 
                      type="checkbox" 
                      v-model="exportForm.includeCharts" 
                      id="include-charts"
                    >
                    <label class="form-check-label" for="include-charts">
                      Charts and Graphs
                    </label>
                  </div>
                  <div class="form-check">
                    <input 
                      class="form-check-input" 
                      type="checkbox" 
                      v-model="exportForm.includeEvents" 
                      id="include-events"
                    >
                    <label class="form-check-label" for="include-events">
                      System Events Table
                    </label>
                  </div>
                </div>
              </div>
            </form>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" @click="showExportModal = false">
              Cancel
            </button>
            <button 
              type="button" 
              class="btn btn-success"
              @click="executeExport"
              :disabled="exportLoading"
            >
              <span v-if="exportLoading" class="spinner-border spinner-border-sm me-2"></span>
              <i v-else class="fas fa-download me-2"></i>
              Export
            </button>
          </div>
        </div>
      </div>
    </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import Chart from 'chart.js/auto'
import axios from 'axios'
import jsPDF from 'jspdf'
import 'jspdf-autotable'
import ChartDataLabels from 'chartjs-plugin-datalabels'

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000/api'

const actuatorChart = ref(null)
const chemicalChart = ref(null)
const selectedPeriod = ref('Today')
const selectedChemicalPeriod = ref('Today')
const selectedEventPeriod = ref('today')
const timePeriods = ['Today', 'Weekly', 'Monthly', 'Yearly']
const chemicalPeriods = ['Today', 'Weekly', 'Monthly', 'Yearly']

const currentPage = ref(1)
const eventsPerPage = ref(20)
const totalEvents = ref(0)
const totalPages = computed(() => Math.ceil(totalEvents.value / eventsPerPage.value))

// Loading states
const loadingActuatorData = ref(false)
const loadingChemicalData = ref(false)
const loadingEvents = ref(false)
const exportLoading = ref(false)

// Export modal
const showExportModal = ref(false)
const exportForm = ref({
  period: 'today',
  startDate: new Date().toISOString().split('T')[0],
  endDate: new Date().toISOString().split('T')[0],
  format: 'pdf',
  includeCharts: true,
  includeEvents: true
})

let actuatorChartInstance = null
let chemicalChartInstance = null

Chart.register(ChartDataLabels)

// System stats data
const systemStats = ref({
  cpuUsage: 0,
  cpuTemp: 0,
  memoryUsage: 0,
  memoryUsed: 0,
  memoryTotal: 0,
  storageUsage: 0,
  storageUsed: 0,
  storageTotal: 0
})

const getVisiblePages = () => {
  const pages = []
  const maxVisible = 5
  let start = Math.max(1, currentPage.value - Math.floor(maxVisible / 2))
  let end = Math.min(totalPages.value, start + maxVisible - 1)
  
  // Adjust start if we're near the end
  if (end - start + 1 < maxVisible) {
    start = Math.max(1, end - maxVisible + 1)
  }
  
  for (let i = start; i <= end; i++) {
    pages.push(i)
  }
  
  return pages
}

// Real data from backend only
const actuatorUsageData = ref(null)
const chemicalUsageData = ref(null)
const systemEvents = ref([])

// Simplified event display - no complex filtering needed
const loadSystemEvents = async () => {
  try {
    loadingEvents.value = true
    
    let startDate, endDate
    const now = new Date()
    
    // Calculate date range
    switch (selectedEventPeriod.value) {
      case 'today':
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate())
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
        break
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
        endDate = now
        break
      case 'month':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        endDate = now
        break
      case 'year':
        startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000)
        endDate = now
        break
      default:
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate())
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    }

    const response = await axios.get(`${API_URL}/analytics/system-events`, {
      params: {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        page: currentPage.value,
        limit: eventsPerPage.value
      }
    })

    if (response.data.success) {
      systemEvents.value = response.data.data
      totalEvents.value = response.data.pagination?.totalItems || 0
    } else {
      systemEvents.value = []
      totalEvents.value = 0
    }
  } catch (error) {
    console.error('Error loading system events:', error)
    systemEvents.value = []
    totalEvents.value = 0
  } finally {
    loadingEvents.value = false
  }
}

// Handle period change for export
const onPeriodChange = () => {
  if (exportForm.value.period !== 'custom') {
    // Reset date inputs when switching away from custom
    const now = new Date()
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    exportForm.value.startDate = yesterday.toISOString().split('T')[0]
    exportForm.value.endDate = now.toISOString().split('T')[0]
  }
}


// Export functionality
const executeExport = async () => {
  try {
    exportLoading.value = true
    
    const exportData = {
      period: exportForm.value.period,
      startDate: exportForm.value.startDate,
      endDate: exportForm.value.endDate,
      format: exportForm.value.format,
      includeCharts: exportForm.value.includeCharts,
      includeEvents: exportForm.value.includeEvents
    }

    if (exportForm.value.format === 'csv') {
      await exportToCSV(exportData)
    } else {
      await exportToPDF(exportData)
    }
    
    showExportModal.value = false
  } catch (error) {
    console.error('Export error:', error)
    alert('Error exporting data. Please try again.')
  } finally {
    exportLoading.value = false
  }
}

const exportToCSV = async (exportData) => {
  try {
    const response = await axios.post(`${API_URL}/analytics/export`, {
      ...exportData,
      format: 'csv'
    })
    
    // Create and download CSV file
    const blob = new Blob([response.data], { type: 'text/csv' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `analytics-export-${Date.now()}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
  } catch (error) {
    console.error('CSV Export error:', error)
    throw new Error('Failed to export CSV: ' + (error.response?.data?.message || error.message))
  }
}

const exportToPDF = async (exportData) => {
  try {
    // Get data from backend
    const response = await axios.post(`${API_URL}/analytics/export`, {
      ...exportData,
      format: 'json'
    })
    
    if (!response.data.success) {
      throw new Error(response.data.message || 'Export failed')
    }
    
    const data = response.data.data
    
    const pdf = new jsPDF()
    
    // Title and Header
    pdf.setFontSize(20)
    pdf.text('Analytics Report', 20, 30)
    
    pdf.setFontSize(12)
    pdf.text(`Period: ${new Date(data.period.start).toLocaleDateString()} - ${new Date(data.period.end).toLocaleDateString()}`, 20, 45)
    pdf.text(`Duration: ${data.period.duration}`, 20, 55)
    pdf.text(`Generated: ${new Date(data.generatedAt).toLocaleString()}`, 20, 65)
    
    let yPosition = 80
    
    // Summary Section
    pdf.setFontSize(16)
    pdf.text('Summary', 20, yPosition)
    yPosition += 15
    
    if (data.summary) {
      pdf.setFontSize(12)
      
      // Total Events
      pdf.text(`Total Events Recorded: ${data.summary.totalEvents}`, 25, yPosition)
      yPosition += 20
      
      // Actuators Duration
      pdf.text('Actuators Duration:', 25, yPosition)
      yPosition += 10
      pdf.setFontSize(10)
      if (data.summary.actuatorTypesText) {
        const actuatorLines = data.summary.actuatorTypesText.split('\n')
        actuatorLines.forEach(line => {
          if (line.trim()) {
            pdf.text(line, 30, yPosition)
            yPosition += 8
          }
        })
      }
      yPosition += 10
      
      // Chemical Usage
      pdf.setFontSize(12)
      pdf.text('Chemical Usage:', 25, yPosition)
      yPosition += 10
      pdf.setFontSize(10)
      if (data.summary.chemicalUsageText) {
        const chemicalLines = data.summary.chemicalUsageText.split('\n')
        chemicalLines.forEach(line => {
          if (line.trim()) {
            pdf.text(line, 30, yPosition)
            yPosition += 8
          }
        })
      }
      yPosition += 10
    }
    
    // Charts Section
    if (exportData.includeCharts && (data.actuatorUsage || data.chemicalUsage)) {
      yPosition += 15
      if (yPosition > 250) {
        pdf.addPage()
        yPosition = 20
      }
      
      pdf.setFontSize(16)
      pdf.text('Analytics Charts', 20, yPosition)
      yPosition += 15
      
      // Actuator Usage Chart
      if (data.actuatorUsage && data.actuatorUsage.labels && data.actuatorUsage.labels.length > 0) {
        const actuatorChart = await generateChartImage(data.actuatorUsage, 'bar', 'Actuator Usage')
        if (actuatorChart) {
          if (yPosition > 200) {
            pdf.addPage()
            yPosition = 20
          }
          pdf.addImage(actuatorChart, 'PNG', 20, yPosition, 160, 80)
          yPosition += 90
        }
      }
      
      // Chemical Usage Chart
      if (data.chemicalUsage && data.chemicalUsage.labels && data.chemicalUsage.labels.length > 0) {
        const chemicalChart = await generateChartImage(data.chemicalUsage, 'doughnut', 'Chemical Usage')
        if (chemicalChart) {
          if (yPosition > 200) {
            pdf.addPage()
            yPosition = 20
          }
          pdf.addImage(chemicalChart, 'PNG', 20, yPosition, 160, 80)
          yPosition += 90
        }
      }
    }
    
    // Events Table
    if (exportData.includeEvents && data.events && data.events.length > 0) {
      yPosition += 10
      if (yPosition > 250) {
        pdf.addPage()
        yPosition = 20
      }
      
      pdf.setFontSize(16)
      pdf.text('System Events', 20, yPosition)
      yPosition += 10
      
      const eventTableData = data.events.map(event => [
        new Date(event.time).toLocaleString(),
        event.type,
        event.duration,
        event.mode
      ])
      
      pdf.autoTable({
        head: [['Time', 'Type', 'Duration', 'Mode']],
        body: eventTableData,
        startY: yPosition,
        styles: { fontSize: 8 },
        headStyles: { fillColor: [25, 135, 84] }
      })
    }
    
    // Save PDF
    pdf.save(`analytics-report-${Date.now()}.pdf`)
    
  } catch (error) {
    console.error('PDF Export error:', error)
    throw new Error('Failed to export PDF: ' + (error.response?.data?.message || error.message))
  }
}

// Helper function to generate chart images for PDF export
const generateChartImage = async (chartData, type, title) => {
  try {
    // Create a temporary canvas element
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 200
    const ctx = canvas.getContext('2d')
    
    // Chart configuration
    const config = {
      type: type,
      data: chartData,
      options: {
        responsive: false,
        animation: false,
        plugins: {
          title: {
            display: true,
            text: title,
            font: { size: 16 }
          },
          legend: {
            display: true,
            position: type === 'doughnut' ? 'right' : 'top'
          }
        }
      }
    }
    
    // For bar charts, add scales
    if (type === 'bar') {
      config.options.scales = {
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: 'Hours'
          }
        }
      }
    }
    
    // Create chart instance
    const chart = new Chart(ctx, config)
    
    // Wait for chart to render
    await new Promise(resolve => {
      chart.options.animation = false
      chart.update('none')
      setTimeout(resolve, 100)
    })
    
    // Convert to image
    const imageData = canvas.toDataURL('image/png')
    
    // Clean up
    chart.destroy()
    canvas.remove()
    
    return imageData
  } catch (error) {
    console.error('Error generating chart image:', error)
    return null
  }
}

// Format functions for display
const formatEventDateTime = (timestamp) => {
  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  
  let dateStr = ''
  if (date.toDateString() === today.toDateString()) {
    dateStr = 'Today'
  } else if (date.toDateString() === yesterday.toDateString()) {
    dateStr = 'Yesterday'
  } else {
    dateStr = date.toLocaleDateString()
  }
  
  const timeStr = date.toLocaleTimeString('en-US', {
    hour12: true,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
  
  return `${dateStr} ${timeStr}`
}

const getModeClass = (mode) => {
  switch (mode) {
    case 'schedule': return 'bg-primary'
    case 'auto': return 'bg-success'
    case 'manual': return 'bg-secondary'
    default: return 'bg-secondary'
  }
}
// Chemical usage helper functions
const getTotalChemicalUsage = () => {
  if (!chemicalUsageData.value || !chemicalUsageData.value.datasets || !chemicalUsageData.value.datasets[0]) {
    return 0
  }
  
  const data = chemicalUsageData.value.datasets[0].data || []
  const total = data.reduce((sum, value) => sum + (value || 0), 0)
  return Math.round(total * 10) / 10
}

const loadActuatorUsageData = async () => {
  try {
    loadingActuatorData.value = true
    
    console.log('Loading actuator usage data for period:', selectedPeriod.value)
    
    const response = await axios.get(`${API_URL}/analytics/actuators`, {
      params: {
        period: selectedPeriod.value.toLowerCase()
      }
    })

    console.log('Actuator analytics response:', response.data)

    if (response.data.success && response.data.data) {
      // Check if the data has any meaningful values
      const data = response.data.data
      const hasData = data.datasets && data.datasets.length > 0 && 
        data.datasets.some(dataset => 
          dataset.data && dataset.data.some(value => value > 0)
        )
      
      actuatorUsageData.value = hasData ? data : null
      console.log('Actuator data processed:', actuatorUsageData.value)
      
      // Wait for loading state to update and DOM to settle
      await nextTick()
      setTimeout(() => {
        if (actuatorUsageData.value) {
          initActuatorChart()
        }
      }, 200) // Increased delay to ensure DOM is ready
    } else {
      actuatorUsageData.value = null
      console.log('No actuator data received')
    }
  } catch (error) {
    console.error('Error loading actuator usage data:', error)
    actuatorUsageData.value = null
  } finally {
    loadingActuatorData.value = false
  }
}

// Update the loadChemicalUsageData method
const loadChemicalUsageData = async () => {
  try {
    loadingChemicalData.value = true
    
    console.log('Loading chemical usage data for period:', selectedChemicalPeriod.value)
    
    const response = await axios.get(`${API_URL}/analytics/chemicals`, {
      params: {
        period: selectedChemicalPeriod.value.toLowerCase()
      }
    })

    console.log('Chemical analytics response:', response.data)

    if (response.data.success && response.data.data) {
      // Check if the data has any meaningful values
      const data = response.data.data
      const hasData = data.datasets && data.datasets.length > 0 && 
        data.datasets[0].data && data.datasets[0].data.some(value => value > 0)
      
      chemicalUsageData.value = hasData ? data : null
      console.log('Chemical data processed:', chemicalUsageData.value)
      
      // Wait for loading state to update and DOM to settle
      await nextTick()
      setTimeout(() => {
        if (chemicalUsageData.value) {
          initChemicalChart()
        }
      }, 200) // Increased delay to ensure DOM is ready
    } else {
      chemicalUsageData.value = null
      console.log('No chemical data received')
    }
  } catch (error) {
    console.error('Error loading chemical usage data:', error)
    chemicalUsageData.value = null
  } finally {
    loadingChemicalData.value = false
  }
}

// Get system stats from backend
const loadSystemStats = async () => {
  try {
    const response = await axios.get(`${API_URL}/system/stats`)
    
    if (response.data.success && response.data.data) {
      const data = response.data.data
      
      systemStats.value = {
        cpuUsage: Math.round(data.cpu?.usage || 0),
        cpuTemp: Math.round(data.temperature?.cpu || 0),
        memoryUsage: Math.round(data.memory?.usage || 0),
        memoryUsed: parseFloat(data.memory?.used || 0).toFixed(1),
        memoryTotal: Math.round(data.memory?.total || 0),
        storageUsage: Math.round(data.storage?.usage || 0),
        storageUsed: Math.round(data.storage?.used || 0),
        storageTotal: Math.round(data.storage?.total || 0),
        platform: data.platform,
        hostname: data.hostname,
        uptime: data.uptime
      }
    }
  } catch (error) {
    console.error('Error loading system stats:', error)
  }
}




// Chart initialization
const initCharts = async () => {
  await nextTick()
  
  if (actuatorUsageData.value) {
    initActuatorChart()
  }

  if (chemicalUsageData.value) {
    initChemicalChart()
  }
}

const initActuatorChart = () => {
  if (actuatorChartInstance) {
    actuatorChartInstance.destroy()
    actuatorChartInstance = null
  }

  // Wait for DOM element to be available and visible
  if (!actuatorChart.value) {
    console.warn('Actuator chart canvas not available')
    return
  }

  // Check if canvas is in DOM
  if (!document.contains(actuatorChart.value)) {
    console.warn('Actuator chart canvas not in document')
    return
  }

  // Force a reflow to ensure dimensions are calculated
  const rect = actuatorChart.value.getBoundingClientRect()
  console.log('Actuator chart canvas dimensions:', rect)
  
  if (rect.width === 0 || rect.height === 0) {
    console.warn('Actuator chart canvas has zero dimensions, forcing parent visibility check')
    
    // Check if parent container is visible and force dimensions
    const cardBody = actuatorChart.value.closest('.card-body')
    if (cardBody) {
      const parentRect = cardBody.getBoundingClientRect()
      console.log('Parent card-body dimensions:', parentRect)
      
      if (parentRect.width > 0 && parentRect.height > 0) {
        // Set explicit dimensions on canvas
        actuatorChart.value.style.width = `${parentRect.width - 32}px` // Account for padding
        actuatorChart.value.style.height = `${parentRect.height - 32}px`
        
        // Wait a bit for the style to apply
        setTimeout(() => initActuatorChart(), 100)
        return
      }
    }
    
    // Retry after a delay
    setTimeout(() => initActuatorChart(), 500)
    return
  }

  if (actuatorUsageData.value) {
    const isDark = document.documentElement.classList.contains('dark-mode')
    const textColor = isDark ? '#ffffff' : '#2d3047'
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)'

    try {
      const actuatorCtx = actuatorChart.value.getContext('2d')
      actuatorChartInstance = new Chart(actuatorCtx, {
        type: 'bar',
        data: actuatorUsageData.value,
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'top',
              labels: {
                color: textColor,
                usePointStyle: true,
                padding: 20
              },
              display: selectedPeriod.value !== 'Today'
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const value = context.raw
                  let timeString
                  
                  if (value >= 1) {
                    // Display as hours if 1 hour or more
                    timeString = `${value} hours`
                  } else {
                    // Convert to minutes if less than 1 hour
                    const minutes = Math.round(value * 60)
                    timeString = `${minutes} minutes`
                  }
                  
                  if (selectedPeriod.value === 'Today') {
                    return `${context.label}: ${timeString}`
                  } else {
                    return `${context.dataset.label}: ${timeString}`
                  }
                }
              }
            },
            datalabels: {
              display: true,
              color: 'white',
              font: {
                weight: 'bold',
                size: 14
              },
              formatter: function(value, context) {
                if (value > 0) {
                  if (value >= 1) {
                    // Display as hours if 1 hour or more
                    return `${value}h`
                  } else {
                    // Convert to minutes if less than 1 hour
                    const minutes = Math.round(value * 60)
                    return `${minutes}m`
                  }
                }
                return ''
              },
              anchor: 'center',
              align: 'center'
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              grid: {
                color: gridColor
              },
              ticks: {
                color: textColor,
                callback: function(value) {
                  if (value >= 1) {
                    return value + 'h'
                  } else if (value > 0) {
                    const minutes = Math.round(value * 60)
                    return minutes + 'm'
                  }
                  return '0'
                }
              },
              title: {
                display: true,
                text: 'Working Time',
                color: textColor
              }
            },
            x: {
              grid: {
                display: false
              },
              ticks: {
                color: textColor
              }
            }
          }
        }
      })
      console.log('Actuator chart initialized successfully')
    } catch (error) {
      console.error('Error initializing actuator chart:', error)
    }
  }
}

const initChemicalChart = () => {
  if (chemicalChartInstance) {
    chemicalChartInstance.destroy()
    chemicalChartInstance = null
  }

  // Wait for DOM element to be available and visible
  if (!chemicalChart.value) {
    console.warn('Chemical chart canvas not available')
    return
  }

  // Check if canvas is in DOM
  if (!document.contains(chemicalChart.value)) {
    console.warn('Chemical chart canvas not in document')
    return
  }

  // Force a reflow to ensure dimensions are calculated
  const rect = chemicalChart.value.getBoundingClientRect()
  console.log('Chemical chart canvas dimensions:', rect)
  
  if (rect.width === 0 || rect.height === 0) {
    console.warn('Chemical chart canvas has zero dimensions, forcing parent visibility check')
    
    // Check if parent container is visible and force dimensions
    const cardBody = chemicalChart.value.closest('.card-body')
    if (cardBody) {
      const parentRect = cardBody.getBoundingClientRect()
      console.log('Parent card-body dimensions:', parentRect)
      
      if (parentRect.width > 0 && parentRect.height > 0) {
        // Set explicit dimensions on canvas
        chemicalChart.value.style.width = `${Math.min(parentRect.width - 32, 300)}px`
        chemicalChart.value.style.height = `${Math.min(parentRect.height - 32, 300)}px`
        
        // Wait a bit for the style to apply
        setTimeout(() => initChemicalChart(), 100)
        return
      }
    }
    
    // Retry after a delay
    setTimeout(() => initChemicalChart(), 500)
    return
  }

  if (chemicalUsageData.value) {
    const isDark = document.documentElement.classList.contains('dark-mode')
    const textColor = isDark ? '#ffffff' : '#2d3047'

    try {
      const chemicalCtx = chemicalChart.value.getContext('2d')
      chemicalChartInstance = new Chart(chemicalCtx, {
        type: 'doughnut',
        data: chemicalUsageData.value,
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: {
                color: textColor,
                usePointStyle: true,
                padding: 15,
                font: {
                  size: 12
                },
                generateLabels: function(chart) {
                  const data = chart.data
                  if (data.labels.length && data.datasets.length) {
                    return data.labels.map((label, i) => {
                      const value = data.datasets[0].data[i]
                      const total = data.datasets[0].data.reduce((sum, val) => sum + val, 0)
                      const percentage = total > 0 ? Math.round((value / total) * 100) : 0
                      return {
                        text: `${label}: ${value}mL (${percentage}%)`,
                        fillStyle: data.datasets[0].backgroundColor[i],
                        strokeStyle: data.datasets[0].backgroundColor[i],
                        lineWidth: 0,
                        pointStyle: 'circle',
                        hidden: false,
                        index: i
                      }
                    })
                  }
                  return []
                }
              }
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || ''
                  const value = context.raw
                  const total = context.dataset.data.reduce((a, b) => a + b, 0)
                  const percentage = total ? Math.round((value / total) * 100) : 0
                  return `${label}: ${value}mL (${percentage}%)`
                }
              }
            },
            datalabels: {
              display: true,
              color: 'white',
              font: {
                weight: 'bold',
                size: 14
              },
              formatter: function(value, context) {
                const total = context.dataset.data.reduce((a, b) => a + b, 0)
                const percentage = total ? Math.round((value / total) * 100) : 0
                if (percentage >= 5) {
                  return `${value}mL\n${percentage}%`
                }
                return ''
              },
              textAlign: 'center',
              anchor: 'center',
              clamp: true
            }
          },
          cutout: '30%',
          elements: {
            arc: {
              borderWidth: 2,
              borderColor: '#fff'
            }
          }
        }
      })
      console.log('Chemical chart initialized successfully')
    } catch (error) {
      console.error('Error initializing chemical chart:', error)
    }
  }
}

// Update methods
const updatePeriod = async (period) => {
  selectedPeriod.value = period
  await loadActuatorUsageData()
}

const updateChemicalPeriod = async (period) => {
  selectedChemicalPeriod.value = period
  await loadChemicalUsageData()
}

// Refresh methods
const refreshActuatorData = async () => {
  console.log('Refreshing actuator data...')
  await loadActuatorUsageData()
}

const refreshChemicalData = async () => {
  console.log('Refreshing chemical data...')
  await loadChemicalUsageData()
}

const refreshSystemEvents = async () => {
  console.log('Refreshing system events...')
  currentPage.value = 1 // Reset to first page
  await loadSystemEvents()
}



// Helper functions
const formatEventTime = (timestamp) => {
  return new Date(timestamp).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  })
}
const formatDuration = (seconds) => {
  if (!seconds) return '-'
  
  if (seconds < 60) {
    return `${seconds}s`
  } else if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60
    return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`
  } else {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  }
}



// Helper functions for status indicators
const getCPUStatusClass = () => {
  const usage = systemStats.value.cpuUsage
  if (usage >= 80) return 'bg-danger-subtle text-danger'
  if (usage >= 60) return 'bg-warning-subtle text-warning'
  return 'bg-success-subtle text-success'
}

const getCPUStatusTextClass = () => {
  const usage = systemStats.value.cpuUsage
  if (usage >= 80) return 'text-danger'
  if (usage >= 60) return 'text-warning'
  return 'text-success'
}

const getCPUStatusBadgeClass = () => {
  const usage = systemStats.value.cpuUsage
  if (usage >= 80) return 'bg-danger'
  if (usage >= 60) return 'bg-warning'
  return 'bg-success'
}

const getCPUStatusText = () => {
  const usage = systemStats.value.cpuUsage
  if (usage >= 80) return 'Critical'
  if (usage >= 60) return 'Warning'
  return 'Optimal'
}

const getMemoryStatusClass = () => {
  const usage = systemStats.value.memoryUsage
  if (usage >= 85) return 'bg-danger-subtle text-danger'
  if (usage >= 70) return 'bg-warning-subtle text-warning'
  return 'bg-success-subtle text-success'
}

const getMemoryStatusTextClass = () => {
  const usage = systemStats.value.memoryUsage
  if (usage >= 85) return 'text-danger'
  if (usage >= 70) return 'text-warning'
  return 'text-success'
}

const getMemoryStatusBadgeClass = () => {
  const usage = systemStats.value.memoryUsage
  if (usage >= 85) return 'bg-danger'
  if (usage >= 70) return 'bg-warning'
  return 'bg-success'
}

const getMemoryStatusText = () => {
  const usage = systemStats.value.memoryUsage
  if (usage >= 85) return 'Critical'
  if (usage >= 70) return 'Warning'
  return 'Optimal'
}

const getStorageStatusClass = () => {
  const usage = systemStats.value.storageUsage
  if (usage >= 90) return 'bg-danger-subtle text-danger'
  if (usage >= 75) return 'bg-warning-subtle text-warning'
  return 'bg-success-subtle text-success'
}

const getStorageStatusTextClass = () => {
  const usage = systemStats.value.storageUsage
  if (usage >= 90) return 'text-danger'
  if (usage >= 75) return 'text-warning'
  return 'text-success'
}

const getStorageStatusBadgeClass = () => {
  const usage = systemStats.value.storageUsage
  if (usage >= 90) return 'bg-danger'
  if (usage >= 75) return 'bg-warning'
  return 'bg-success'
}

const getStorageStatusText = () => {
  const usage = systemStats.value.storageUsage
  if (usage >= 90) return 'Critical'
  if (usage >= 75) return 'Warning'
  return 'Optimal'
}

// Event period update method
const updateEventPeriod = (period) => {
  selectedEventPeriod.value = period
  currentPage.value = 1 // Reset to first page when changing period
  loadSystemEvents()
}

// Pagination methods
const prevPage = () => {
  if (currentPage.value > 1) {
    currentPage.value--
    loadSystemEvents()
  }
}

const nextPage = () => {
  if (currentPage.value < totalPages.value) {
    currentPage.value++
    loadSystemEvents()
  }
}

const goToPage = (page) => {
  if (page >= 1 && page <= totalPages.value) {
    currentPage.value = page
    loadSystemEvents()
  }
}

// Watch for period changes to reload data
watch(selectedEventPeriod, () => {
  loadSystemEvents()
})

// Initialize everything
onMounted(async () => {
  await Promise.all([
    loadActuatorUsageData(),
    loadChemicalUsageData(),
    loadSystemEvents(),
    loadSystemStats()
  ])
  
  // Longer delay to ensure DOM is fully rendered and stable
  setTimeout(async () => {
    await initCharts()
    
    // Additional retry mechanism for charts that might not have initialized
    setTimeout(() => {
      if (actuatorUsageData.value && !actuatorChartInstance) {
        console.log('Retrying actuator chart initialization...')
        initActuatorChart()
      }
      if (chemicalUsageData.value && !chemicalChartInstance) {
        console.log('Retrying chemical chart initialization...')
        initChemicalChart()
      }
    }, 1000)
  }, 500) // Increased delay
  
  setInterval(() => {
    loadSystemStats()
  }, 30000)
  
  setInterval(() => {
    loadSystemEvents()
  }, 60000)
})
</script>

<style scoped>
.analytics-card {
  background: var(--card-bg);
  border-radius: 12px;
  padding: 1.5rem;
  display: flex;
  align-items: center;
  gap: 1rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.analytics-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
}

.analytics-content {
  flex: 1;
}

.analytics-content h3 {
  font-size: 1.5rem;
  margin: 0;
  font-weight: 600;
}

.analytics-content p {
  margin: 0;
  color: var(--text-color-secondary);
  font-size: 0.9rem;
}

.trend {
  font-size: 0.9rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.trend.up {
  color: var(--danger-color);
}

.trend.down {
  color: var(--success-color);
}

/* Chemical usage specific styles */
.chemical-chart-container {
  display: flex;
  flex-direction: column;
  height: 400px;
}

.chemical-usage-display {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.chart-container {
  flex: 1;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}
.chart-container canvas {
  max-height: 280px !important; /* Leave room for legend */
}

od-label {
  font-size: 0.7rem;
  color: var(--text-color-secondary);
  font-weight: 400;
  margin-top: 0.1rem;
  opacity: 0.8;
}

.bg-purple {
  background-color: #8338ec !important;
}

.text-purple {
  color: #8338ec !important;
}

.table-primary-subtle {
  background-color: rgba(13, 110, 253, 0.05);
}

.table-warning-subtle {
  background-color: rgba(255, 193, 7, 0.05);
}

.table-success-subtle {
  background-color: rgba(25, 135, 84, 0.05);
}

.table-info-subtle {
  background-color: rgba(13, 202, 240, 0.05);
}

.table-secondary-subtle {
  background-color: rgba(108, 117, 125, 0.05);
}

.card-body {
  height: 400px;
  position: relative;
}

.card-body canvas {
  max-height: 100% !important;
}

.table-responsive {
  max-height: 400px;
  overflow-y: auto;
}

.table-responsive::-webkit-scrollbar {
  width: 6px;
}

.table-responsive::-webkit-scrollbar-track {
  background: var(--glass-effect);
  border-radius: 3px;
}

.table-responsive::-webkit-scrollbar-thumb {
  background: var(--accent-color);
  border-radius: 3px;
}

.table-responsive::-webkit-scrollbar-thumb:hover {
  background: var(--text-color-secondary);
}

.spinner-border {
  color: var(--accent-color);
}

.bg-success-subtle {
  background-color: rgba(25, 135, 84, 0.1) !important;
}

.bg-warning-subtle {
  background-color: rgba(255, 193, 7, 0.1) !important;
}

.bg-danger-subtle {
  background-color: rgba(220, 53, 69, 0.1) !important;
}

.text-success {
  color: #198754 !important;
}

.text-warning {
  color: #ffc107 !important;
}

.text-danger {
  color: #dc3545 !important;
}

.bg-success {
  background-color: #198754 !important;
  color: white !important;
}

.bg-warning {
  background-color: #ffc107 !important;
  color: #000 !important;
}

.bg-danger {
  background-color: #dc3545 !important;
  color: white !important;
}

.badge {
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.25rem 0.5rem;
  border-radius: 0.375rem;
}

.trend {
  font-size: 0.85rem;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-wrap: wrap;
}

.btn-group .btn-outline-secondary {
  color: var(--text-color);
  border-color: var(--border-color);
  background-color: transparent;
  transition: all 0.3s ease;
}

.btn-group .btn-outline-secondary:hover {
  background-color: #198754;
  border-color: #198754;
  color: white;
  transform: translateY(-1px);
}

.btn-group .btn-outline-secondary.active {
  background-color: #198754 !important;
  border-color: #198754 !important;
  color: white !important;
  box-shadow: 0 2px 8px rgba(25, 135, 84, 0.3);
}

.no-data-message {
  text-align: center;
  padding: 2rem;
  color: var(--text-color-secondary);
}

.no-data-message i {
  font-size: 3rem;
  margin-bottom: 1rem;
  opacity: 0.5;
}

/* Dark mode adjustments */
:deep(.dark-mode) .bg-success-subtle {
  background-color: rgba(25, 135, 84, 0.15) !important;
}

:deep(.dark-mode) .bg-warning-subtle {
  background-color: rgba(255, 193, 7, 0.15) !important;
}

:deep(.dark-mode) .bg-danger-subtle {
  background-color: rgba(220, 53, 69, 0.15) !important;
}

:deep(.dark-mode) .analytics-card {
  background: var(--card-bg);
}

:deep(.dark-mode) .analytics-icon {
  background: var(--glass-effect);
}

:deep(.dark-mode) .table {
  color: var(--text-color);
}

:deep(.dark-mode) .btn-outline-secondary {
  color: var(--text-color);
  border-color: var(--border-color);
}

:deep(.dark-mode) .btn-outline-secondary:hover,
:deep(.dark-mode) .btn-outline-secondary.active {
  background: var(--card-header);
  border-color: var(--card-header);
  color: white;
}

.pagination {
  margin: 0;
}

.page-link {
  color: var(--text-color);
  background-color: var(--card-bg);
  border: 1px solid var(--border-color);
  padding: 0.375rem 0.75rem;
  margin: 0 2px;
  border-radius: 0.375rem;
  transition: all 0.3s ease;
}

.page-link:hover {
  color: white;
  background-color: #198754;
  border-color: #198754;
  transform: translateY(-1px);
}

.page-item.active .page-link {
  color: white;
  background-color: #198754;
  border-color: #198754;
  box-shadow: 0 2px 4px rgba(25, 135, 84, 0.3);
}

.page-item.disabled .page-link {
  color: var(--text-color-secondary);
  background-color: var(--card-bg);
  border-color: var(--border-color);
  opacity: 0.6;
  cursor: not-allowed;
}

.form-select-sm {
  font-size: 0.875rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.375rem;
  border: 1px solid var(--border-color);
  background-color: var(--card-bg);
  color: var(--text-color);
}

.card-footer {
  background-color: var(--card-bg);
  border-top: 1px solid var(--border-color);
  padding: 1rem;
}

/* Dark mode pagination */
:deep(.dark-mode) .page-link {
  color: var(--text-color);
  background-color: var(--card-bg);
  border-color: var(--border-color);
}

:deep(.dark-mode) .page-link:hover,
:deep(.dark-mode) .page-item.active .page-link {
  background-color: #198754;
  border-color: #198754;
}

:deep(.dark-mode) .form-select-sm {
  background-color: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
}

/* Status help button styling - matching ActuatorControls design */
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
  transform: translateY(-1px);
}

.status-help .btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
}

:deep(.dark-mode) .status-help .btn {
  color: var(--text-color);
  border-color: var(--border-color);
  background: var(--glass-effect);
}

:deep(.dark-mode) .status-help .btn:hover {
  background: var(--card-header);
  border-color: var(--card-header);
  color: white;
}
</style>