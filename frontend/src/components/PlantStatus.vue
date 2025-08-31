<template>
 <div class="col-md-6 mb-4">
    <div class="h-100 card">
      <div class="card-header">
        <div class="d-flex justify-content-between align-items-center">
          <h5 class="mb-0"><i class="fas fa-seedling icon-animate me-1"></i> Plant Status</h5>
          <span class="last-checked" v-if="plant.lastChecked">
            <i class="fas fa-clock me-1 text-light"></i>
            Last checked:  {{ formatLastChecked }}
          </span>
        </div>
      </div>
      <div class="card-body">
        <div class="row g-3">
          <!-- Left side: Plant Image and History -->
          <div class="col-md-6">
            <div class="plant-image-container">
              <div class="image-wrapper">
                <img 
                  :src="imageUrl" 
                  alt="Plant Image" 
                  class="plant-image"
                  @error="handleImageError"
                />
              </div>
              <div class="action-buttons">
                <button class="analyze-btn" @click="openWebcam">
                  <i class="fas fa-camera"></i>
                  Analyze Plant
                </button>
              </div>
            </div>
            
            <!-- Image history preview -->
            <div class="previous-image-container mt-3" v-if="plant.imageHistory && plant.imageHistory.length > 0">
              <h6 class="text-muted mb-2">
                <i class="fas fa-history me-1"></i>
                Recent Growth Images
                <button class="btn btn-sm btn-outline-primary ms-2" @click="openImageHistory">
                  <i class="fas fa-expand-alt"></i> View All
                </button>
              </h6>
              <div class="d-flex">
                <div 
                  class="previous-image me-2" 
                  v-for="(item, index) in plant.imageHistory.slice(0, 3)" 
                  :key="index"
                >
                  <img :src="item.imageData" :alt="`Plant at ${item.growthStage.name}`" class="previous-plant-image">
                  <div class="previous-stage-badge" :class="`bg-${item.growthStage.color}`">
                    {{ item.growthStage.name }}
                  </div>
                  <div class="previous-date-badge">{{ formatHistoryDate(item.timestamp) }}</div>
                </div>
              </div>
            </div>
          </div>
          
          <!-- Right side: Plant Metrics and Recommendations -->
          <div class="col-md-6">
            <!-- Plant Metrics -->
            <div class="plant-metrics">
              <!-- Growth Stage with Action Button -->
              <div class="metric-card growth-stage">
                <div class="metric-header">
                  <i class="fas fa-chart-line"></i>
                  Growth Stage
                </div>
                <div class="d-flex justify-content-between align-items-center p-0">
                  <div class="stage-indicator" :class="`bg-${plant.growthStage.color}`">
                    {{ plant.growthStage.name }}
                  </div>
                  <button class="btn btn-sm btn-outline-primary" @click="openGrowthStagesModal">
                    <i class="fas fa-info-circle me-1"></i>
                    View Stages
                  </button>
                </div>
              </div>

              <!-- Plant Age -->
            <div class="metric-card">
  <div class="metric-header">
    <i class="fas fa-calendar-alt"></i>
    Plant Age
  </div>
  <div class="metric-value">{{ plantAge }} days</div>
</div>
            </div>


            <!-- Recommendations Section - Now positioned below plant metrics -->
            <div class="recommendations-section mt-3">
              <div class="d-flex justify-content-between align-items-center mb-3">
                <h6 class="text-muted mb-0">
                  <i class="fas fa-lightbulb me-1"></i>
                  Smart Recommendations
                </h6>
                <button 
                  class="btn btn-sm btn-outline-secondary" 
                  @click="refreshRecommendations"
                  :disabled="isRefreshingRecommendations"
                >
                  <i class="fas" :class="isRefreshingRecommendations ? 'fa-spinner fa-spin' : 'fa-sync-alt'"></i>
                  {{ isRefreshingRecommendations ? 'Loading...' : 'Refresh' }}
                </button>
              </div>
              
              <!-- Show recommendations if available -->
              <div v-if="plant.recommendations && plant.recommendations.length > 0">
                <div class="recommendations-compact-grid">
                  <div 
                    class="recommendation-card-compact" 
                    v-for="(rec, index) in plant.recommendations.slice(0, 4)" 
                    :key="index"
                    :class="`priority-${rec.priority}`"
                  >
                    <div class="recommendation-header-compact">
                      <span class="recommendation-type-compact" :class="`type-${rec.type}`">
                        <i class="fas" :class="getRecommendationIcon(rec.type)"></i>
                        {{ rec.type }}
                      </span>
                      <span class="recommendation-priority-compact" :class="`priority-${rec.priority}`">
                        {{ rec.priority }}
                      </span>
                    </div>
                    <h6 class="recommendation-title-compact">{{ rec.title }}</h6>
                    <p class="recommendation-description-compact">{{ rec.description }}</p>
                    <div class="recommendation-action-compact">
                      <strong>Action:</strong> {{ rec.action }}
                      <span v-if="rec.targetValue" class="target-value-compact">
                        Target: {{ rec.targetValue }}
                      </span>
                    </div>
                  </div>
                </div>
                
                <div v-if="plant.recommendations.length > 4" class="text-center mt-2">
                  <button class="btn btn-outline-primary btn-sm" @click="showAllRecommendations = !showAllRecommendations">
                    <i class="fas" :class="showAllRecommendations ? 'fa-chevron-up' : 'fa-chevron-down'"></i>
                    {{ showAllRecommendations ? 'Show Less' : `Show ${plant.recommendations.length - 4} More` }}
                  </button>
                </div>
                
                <!-- Expanded recommendations grid -->
                <div v-if="showAllRecommendations" class="recommendations-expanded mt-3">
                  <div class="recommendations-grid">
                    <div 
                      class="recommendation-card" 
                      v-for="(rec, index) in plant.recommendations.slice(4)" 
                      :key="index + 4"
                      :class="`priority-${rec.priority}`"
                    >
                      <div class="recommendation-header">
                        <span class="recommendation-type" :class="`type-${rec.type}`">
                          <i class="fas" :class="getRecommendationIcon(rec.type)"></i>
                          {{ rec.type }}
                        </span>
                        <span class="recommendation-priority" :class="`priority-${rec.priority}`">
                          {{ rec.priority }}
                        </span>
                      </div>
                      <h6 class="recommendation-title">{{ rec.title }}</h6>
                      <p class="recommendation-description">{{ rec.description }}</p>
                      <div class="recommendation-action">
                        <strong>Action:</strong> {{ rec.action }}
                        <span v-if="rec.targetValue" class="target-value">
                          Target: {{ rec.targetValue }}
                        </span>
                      </div>
                      <div class="recommendation-reason">
                        <i class="fas fa-info-circle"></i>
                        {{ rec.reason }}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              
              <!-- Show message when no recommendations available -->
              <div v-else-if="recommendationStatus === 'loaded'" class="no-recommendations-message-compact">
                <div class="text-center py-3">
                  <i class="fas fa-info-circle text-muted fa-lg mb-2"></i>
                  <h6 class="text-muted mb-1">No Recommendations</h6>
                  <p class="text-muted mb-2" style="font-size: 0.85rem;">
                    Need sensor data to generate recommendations
                  </p>
                  <div class="d-flex justify-content-center gap-1">
                    <button class="btn btn-outline-primary btn-sm" @click="refreshRecommendations">
                      <i class="fas fa-sync-alt me-1"></i>
                      Check Again
                    </button>
                    <button class="btn btn-outline-secondary btn-sm" @click="showDebugInfo = !showDebugInfo">
                      <i class="fas fa-bug me-1"></i>
                      Debug
                    </button>
                  </div>
                </div>
              </div>
              
              <!-- Show loading state -->
              <div v-else-if="recommendationStatus === 'loading'" class="loading-recommendations-compact">
                <div class="text-center py-3">
                  <div class="spinner-border spinner-border-sm text-primary mb-2" role="status">
                    <span class="visually-hidden">Loading...</span>
                  </div>
                  <p class="text-muted mb-0" style="font-size: 0.85rem;">Loading recommendations...</p>
                </div>
              </div>
              
              <!-- Show error state -->
              <div v-else-if="recommendationStatus === 'error'" class="error-recommendations-compact">
                <div class="text-center py-3">
                  <i class="fas fa-exclamation-triangle text-warning fa-lg mb-2"></i>
                  <h6 class="text-warning mb-1">Unable to Load</h6>
                  <p class="text-muted mb-2" style="font-size: 0.85rem;">
                    {{ recommendationError || 'Error fetching recommendations' }}
                  </p>
                  <div class="d-flex justify-content-center gap-1">
                    <button class="btn btn-outline-primary btn-sm" @click="refreshRecommendations">
                      <i class="fas fa-redo me-1"></i>
                      Try Again
                    </button>
                    <button class="btn btn-outline-secondary btn-sm" @click="showDebugInfo = !showDebugInfo">
                      <i class="fas fa-bug me-1"></i>
                      Details
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Debug section to check recommendations data -->
        <div class="row mt-4" v-if="showDebugInfo">
          <div class="col-12">
            <div class="alert alert-info">
              <h6>Debug Info:</h6>
              <p><strong>Recommendations count:</strong> {{ plant.recommendations ? plant.recommendations.length : 0 }}</p>
              <p><strong>Plant data:</strong> {{ JSON.stringify(plant, null, 2) }}</p>
            </div>
          </div>
        </div>
        
        <!-- Replace the predictions detail section with a simplified accuracy display -->
        <div class="row mt-4" v-if="plant.predictions && plant.predictions.accuracy">
          <div class="col-12">
            <div class="accuracy-section">
              <div class="d-flex justify-content-between align-items-center mb-3">
                <h6 class="text-muted mb-0">
                  <i class="fas fa-chart-bar me-1"></i>
                  Growth Stage Detection Accuracy
                </h6>
                <span class="accuracy-badge badge bg-primary">
                  {{ plant.predictions.accuracy }}%
                </span>
              </div>
              
              <!-- Enhanced accuracy meter -->
              <div class="accuracy-meter-enhanced">
                <div class="accuracy-level-enhanced" :style="{ width: `${plant.predictions.accuracy}%` }">
                  <span class="accuracy-value-enhanced">{{ plant.predictions.accuracy }}%</span>
                </div>
                <div class="accuracy-markers-enhanced">
                  <div class="marker-enhanced" style="left: 25%">25%</div>
                  <div class="marker-enhanced" style="left: 50%">50%</div>
                  <div class="marker-enhanced" style="left: 75%">75%</div>
                  <div class="marker-enhanced" style="left: 100%">100%</div>
                </div>
              </div>
              
              <!-- Optional confidence note -->
              <div class="accuracy-note" v-if="plant.predictions.accuracy >= 80">
                <i class="fas fa-star text-warning me-1"></i>
                High confidence in growth stage identification
              </div>
              <div class="accuracy-note" v-else-if="plant.predictions.accuracy >= 50">
                <i class="fas fa-info-circle text-info me-1"></i>
                Moderate confidence in growth stage identification
              </div>
              <div class="accuracy-note" v-else>
                <i class="fas fa-exclamation-triangle text-warning me-1"></i>
                Low confidence - consider taking another image
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Growth Stages Information Modal -->
<div class="modal fade" id="growthStagesModal" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-lg">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title">
          <i class="fas fa-seedling me-2"></i>
          Lettuce Growth Stages
        </h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" @click="closeGrowthStagesModal"></button>
      </div>
      <div class="modal-body">
        <div class="growth-stages-timeline-simple">
          <div 
            v-for="(stage, index) in growthStages" 
            :key="index"
            class="stage-item-simple"
            :class="{ 
              'current-stage': plant.growthStage && plant.growthStage.name === stage.name,
              'past-stage': plant.predictions && plant.predictions.stageIndex > index,
              'future-stage': plant.predictions && plant.predictions.stageIndex < index
            }"
          >
            <div class="stage-indicator-simple">
              <!-- Use the helper function to get the appropriate color -->
              <div class="stage-number-simple" :class="`bg-${getStageColor(stage.name)}`">
                {{ index + 1 }}
              </div>
              <div class="stage-connector-simple" v-if="index < growthStages.length - 1"></div>
            </div>
            
            <div class="stage-content-simple">
              <div class="stage-header-simple">
                <!-- Use the helper function for text color, with fallback for readability -->
                <h6 class="stage-name-simple" :class="`text-${getStageColor(stage.name) === 'warning' ? 'primary' : getStageColor(stage.name)}`">
                  {{ stage.name }}
                  <span v-if="plant.growthStage && plant.growthStage.name === stage.name" class="current-indicator-simple">
                    <i class="fas fa-arrow-left text-primary ms-2"></i> Current Stage
                  </span>
                </h6>
                <span class="stage-duration-simple">{{ stage.duration }}</span>
              </div>
              
              <p class="stage-description-simple">{{ stage.description }}</p>
            </div>
          </div>
        </div>
        
        <!-- Current Plant Progress - Use actual plant growth stage color -->
        <div class="current-progress-simple mt-4" v-if="plant.predictions">
          <div class="alert alert-info">
            <div class="row">
              <div class="col-md-8">
                <p class="mb-1">
                  <strong>Current Stage:</strong> 
                  <span :class="`text-${plant.growthStage.color}`" class="fw-bold">
                    {{ plant.growthStage.name }}
                  </span>
                </p>
                <p class="mb-1"><strong>Plant Age:</strong> {{ plant.metrics.age }} days</p>
                <p class="mb-0"><strong>Detection Confidence:</strong> {{ plant.predictions.confidence }}%</p>
              </div>
              <div class="col-md-4">
                <div class="progress mb-2" style="height: 20px;">
                  <!-- Use the actual plant's growth stage color -->
                  <div 
                    class="progress-bar" 
                    :class="`bg-${plant.growthStage.color}`"
                    :style="{ width: `${((plant.predictions.stageIndex + 1) / growthStages.length) * 100}%` }"
                  >
                    {{ Math.round(((plant.predictions.stageIndex + 1) / growthStages.length) * 100) }}%
                  </div>
                </div>
                <small class="text-muted">Stage {{ plant.predictions.stageIndex + 1 }} of {{ growthStages.length }}</small>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <div class="d-flex justify-content-between w-100">
          <div class="text-muted small">
            <i class="fas fa-info-circle me-1"></i>
            Growth stages may vary based on variety and growing conditions
          </div>
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal" @click="closeGrowthStagesModal">
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
</div>
  <!-- Webcam Modal -->
  <div class="modal fade" id="webcamModal" tabindex="-1">
    <div class="modal-dialog">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">Analyze Plant Growth</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" @click="closeWebcam"></button>
        </div>
        <div class="modal-body">
          <!-- Add tabs for camera options -->
          <ul class="nav nav-tabs mb-3" id="cameraTab" role="tablist">
            <li class="nav-item" role="presentation">
              <button class="nav-link" :class="{ active: cameraSource === 'device' }" 
                      id="device-camera-tab" @click="setCameraSource('device')">
                <i class="fas fa-mobile-alt me-2"></i>Device Camera
              </button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" :class="{ active: cameraSource === 'ip' }" 
                      id="ip-camera-tab" @click="setCameraSource('ip')">
                <i class="fas fa-video me-2"></i>ESP32-CAM
              </button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" :class="{ active: cameraSource === 'settings' }" 
                      id="camera-settings-tab" @click="setCameraSource('settings')">
                <i class="fas fa-cog me-2"></i>Settings
              </button>
            </li>
          </ul>

          <div class="tab-content">
            <!-- Device Camera Tab -->
            <div class="tab-pane fade" :class="{ 'show active': cameraSource === 'device' }">
              <div class="webcam-container">
                <video ref="webcamVideo" class="webcam-video" autoplay playsinline></video>
                <canvas ref="webcamCanvas" style="display: none;"></canvas>
                <div class="capture-overlay" v-if="isProcessing">
                  <div class="spinner-border text-light" role="status">
                    <span class="visually-hidden">Processing...</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- ESP32-CAM Tab -->
            <div class="tab-pane fade" :class="{ 'show active': cameraSource === 'ip' }">
              <div class="ip-camera-container">
                <div v-if="cameraSettings.ipAddress" class="esp32-stream-container">
                  <!-- The img tag receives stream from ESP32-CAM -->
                  <img ref="esp32Stream" :src="esp32StreamUrl" alt="ESP32-CAM Stream" 
                       @error="handleStreamError" class="esp32-stream" />
                  <div class="capture-overlay" v-if="isProcessing">
                    <div class="spinner-border text-light" role="status">
                      <span class="visually-hidden">Processing...</span>
                    </div>
                  </div>
                  
                  <!-- ESP32-CAM controls -->
                  <div class="esp32-controls">
                    <div class="stream-status" :class="streamStatus.type">
                      <i class="fas" :class="streamStatus.icon"></i>
                      {{ streamStatus.message }}
                    </div>
                    <div>
                      <button class="btn btn-sm btn-outline-light" @click="triggerStream">
                        <i class="fas fa-sync-alt"></i>
                      </button>
                      <button class="btn btn-sm btn-outline-warning" @click="confirmRestart">
                        <i class="fas fa-power-off"></i>
                      </button>
                    </div>
                  </div>
                </div>
                <div v-else class="text-center py-4">
                  <i class="fas fa-exclamation-circle text-warning fa-2x mb-3"></i>
                  <p>Please configure ESP32-CAM IP address in the Settings tab</p>
                  <button class="btn btn-outline-primary" @click="setCameraSource('settings')">
                    <i class="fas fa-cog me-1"></i> Go to Settings
                  </button>
                </div>
              </div>
            </div>

            <!-- Camera Settings Tab -->
            <div class="tab-pane fade" :class="{ 'show active': cameraSource === 'settings' }">
              <div class="camera-settings-container">
                <form @submit.prevent="saveCameraSettings">
                  <div class="mb-3">
                    <label class="form-label">ESP32-CAM IP Address</label>
                    <input type="text" class="form-control" v-model="cameraSettings.ipAddress" 
                           placeholder="192.168.1.100" />
                  </div>
                  
                  <div class="mb-3">
                    <label class="form-label">Stream Path</label>
                    <input type="text" class="form-control" v-model="cameraSettings.streamPath" 
                           placeholder="/stream" />
                  </div>
                  
                  <div class="mb-3">
                    <label class="form-label">Default Camera Source</label>
                    <select class="form-select" v-model="cameraSettings.defaultSource">
                      <option value="device">Device Camera</option>
                      <option value="ip">ESP32-CAM</option>
                    </select>
                  </div>
                  
                  <div class="d-flex justify-content-between">
                    <button type="button" class="btn btn-outline-secondary" @click="testConnection">
                      <i class="fas fa-plug"></i> Test Connection
                    </button>
                    <button type="submit" class="btn btn-primary">
                      <i class="fas fa-save"></i> Save Settings
                    </button>
                  </div>
                  
                  <div v-if="connectionStatus" class="alert mt-3" 
                       :class="connectionStatus.success ? 'alert-success' : 'alert-danger'">
                    <i class="fas" :class="connectionStatus.success ? 'fa-check-circle' : 'fa-exclamation-circle'"></i>
                    {{ connectionStatus.message }}
                  </div>
                </form>
              </div>
            </div>
          </div>
          
          <!-- Add upload option in modal - leave this section unchanged -->
          <div class="upload-container mt-3">
            <div class="d-flex align-items-center">
              <div class="divider-text">OR</div>
            </div>
            <button class="btn btn-outline-secondary w-100" @click="triggerFileUpload">
              <i class="fas fa-upload me-2"></i>
              Upload from device
            </button>
            <input 
              type="file" 
              ref="fileInput" 
              @change="handleFileUpload"
              accept="image/*" 
              style="display: none"
            >
            <div class="upload-hint text-muted mt-2">
              <small><i class="fas fa-info-circle me-1"></i> Upload a clear image of your plant for best analysis results</small>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" @click="closeWebcam">Cancel</button>
          <button type="button" class="btn btn-primary" @click="captureImage" :disabled="isProcessing">
            <i class="fas" :class="isProcessing ? 'fa-spinner fa-spin' : 'fa-camera'"></i>
            {{ isProcessing ? 'Analyzing...' : 'Capture & Analyze' }}
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- Restart Confirmation Modal -->
  <div class="modal fade" id="restartModal" tabindex="-1">
    <div class="modal-dialog modal-sm">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">Restart ESP32-CAM</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
        </div>
        <div class="modal-body">
          <p>Are you sure you want to restart the ESP32-CAM?</p>
          <p class="text-warning"><small><i class="fas fa-info-circle"></i> This will interrupt the video stream for 10-15 seconds.</small></p>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
          <button type="button" class="btn btn-warning" @click="restartCamera">
            <i class="fas" :class="isRestarting ? 'fa-spinner fa-spin' : 'fa-power-off'"></i>
            {{ isRestarting ? 'Restarting...' : 'Restart' }}
          </button>
        </div>
      </div>
    </div>
  </div>

 <!-- Image History Modal - Remove the v-if condition -->
<div class="modal fade" id="imageHistoryModal" tabindex="-1">
  <div class="modal-dialog modal-xl">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title">
          <i class="fas fa-history me-2"></i>
          Plant Growth History ({{ plant.imageHistory ? plant.imageHistory.length : 0 }}/10)
        </h5>
        <div class="d-flex align-items-center gap-2">
          <button 
            class="btn btn-sm btn-outline-danger" 
            @click="confirmClearHistory"
            :disabled="!plant.imageHistory || plant.imageHistory.length === 0"
            v-if="plant.imageHistory && plant.imageHistory.length > 0"
          >
            <i class="fas fa-trash-alt me-1"></i>
            Clear All
          </button>
          <button type="button" class="btn-close" data-bs-dismiss="modal" @click="closeImageHistory"></button>
        </div>
      </div>
      <div class="modal-body">
        <div class="image-history-grid-enhanced" v-if="plant.imageHistory && plant.imageHistory.length > 0">
          <div 
            class="history-item-enhanced" 
            v-for="(item, index) in plant.imageHistory" 
            :key="index"
          >
            <div class="history-image-container-enhanced">
              <img 
                :src="item.imageData" 
                :alt="`Plant at ${item.growthStage.name}`" 
                class="history-image-enhanced"
                @click="viewFullImage(item)"
              >
              <div class="history-stage-badge-enhanced" :class="`bg-${item.growthStage.color}`">
                {{ item.growthStage.name }}
              </div>
              <div class="image-actions">
                <button 
                  class="btn btn-sm btn-danger delete-btn"
                  @click="confirmDeleteImage(index)"
                  title="Delete this image"
                >
                  <i class="fas fa-trash-alt"></i>
                </button>
                <button 
                  class="btn btn-sm btn-primary view-btn"
                  @click="viewFullImage(item)"
                  title="View full size"
                >
                  <i class="fas fa-expand"></i>
                </button>
              </div>
            </div>
            <div class="history-details-enhanced">
              <div class="history-date-enhanced">
                <i class="fas fa-calendar-alt me-1"></i>
                {{ formatHistoryDateDetailed(item.timestamp) }}
              </div>
              <div class="history-metrics">
                <div class="history-accuracy" v-if="item.predictions && item.predictions.accuracy">
                  <i class="fas fa-chart-bar me-1"></i>
                  Accuracy: {{ item.predictions.accuracy }}%
                </div>
                <div class="history-confidence" v-if="item.predictions && item.predictions.confidence">
                  <i class="fas fa-percentage me-1"></i>
                  Confidence: {{ item.predictions.confidence }}%
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="text-center p-5" v-else>
          <i class="fas fa-images text-muted fa-3x mb-3"></i>
          <h6 class="text-muted">No Image History Available</h6>
          <p class="text-muted">
            Start analyzing plant images to build your growth history timeline.
          </p>
        </div>
      </div>
      <div class="modal-footer">
        <div class="d-flex justify-content-between w-100">
          <div class="text-muted small">
            <i class="fas fa-info-circle me-1"></i>
            Showing {{ plant.imageHistory ? plant.imageHistory.length : 0 }} of 10 maximum images
          </div>
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal" @click="closeImageHistory">
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- Confirmation Modal for Deletion -->
<div class="modal fade" id="confirmDeleteModal" tabindex="-1">
  <div class="modal-dialog modal-sm">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title">Confirm Delete</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
      </div>
      <div class="modal-body">
        <p>{{ deleteConfirmMessage }}</p>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
        <button 
          type="button" 
          class="btn btn-danger" 
          @click="executeDelete"
          :disabled="isDeleting"
        >
          <i class="fas" :class="isDeleting ? 'fa-spinner fa-spin' : 'fa-trash-alt'"></i>
          {{ isDeleting ? 'Deleting...' : 'Delete' }}
        </button>
      </div>
    </div>
  </div>
</div>

<!-- Full Image View Modal -->
<div class="modal fade" id="fullImageModal" tabindex="-1">
  <div class="modal-dialog modal-lg">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title">
          {{ selectedImageForView?.growthStage?.name }} - {{ formatHistoryDateDetailed(selectedImageForView?.timestamp) }}
        </h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
      </div>
      <div class="modal-body text-center">
        <img 
          v-if="selectedImageForView" 
          :src="selectedImageForView.imageData" 
          :alt="`Plant at ${selectedImageForView.growthStage.name}`"
          class="img-fluid full-image-view"
        >
        <div class="mt-3" v-if="selectedImageForView">
          <div class="row">
            <div class="col-md-6">
              <strong>Growth Stage:</strong> 
              <span :class="`text-${selectedImageForView.growthStage.color}`">
                {{ selectedImageForView.growthStage.name }}
              </span>
            </div>
            <div class="col-md-6" v-if="selectedImageForView.predictions">
              <strong>Confidence:</strong> {{ selectedImageForView.predictions.confidence }}%
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, computed, watch } from 'vue'
import { Modal } from 'bootstrap'


let imageHistoryModal = null;
const webcamVideo = ref(null)
const webcamCanvas = ref(null)
const webcamStream = ref(null)
const esp32Stream = ref(null)
const isProcessing = ref(false)
const isRestarting = ref(false)
const showAllRecommendations = ref(false)
const isRefreshingRecommendations = ref(false);
const recommendationStatus = ref('loading');
const recommendationError = ref(null) ;
let webcamModal = null
let restartModal = null
const showDebugInfo = ref(false);
// Add new refs for ESP32-CAM configuration
const cameraSource = ref('device')
const cameraSettings = ref({
  ipAddress: '',
  streamPath: '/stream',
  defaultSource: 'device'
})
const connectionStatus = ref(null)
const streamStatus = ref({
  type: 'info',
  icon: 'fa-info-circle',
  message: 'Stream not started'
})

let growthStagesModal = null
const showGrowthStages = ref(false)

const deleteConfirmMessage = ref('');
const deleteImageIndex = ref(-1);
const deleteAction = ref('single'); // 'single' or 'all'
const isDeleting = ref(false);
const selectedImageForView = ref(null);
let confirmDeleteModal = null;
let fullImageModal = null;

const refreshInterval = ref(null)
const isAutoRefreshing = ref(false)

const growthStages = ref([
  {
    name: 'Seedling',
    duration: '0-7 days',
    description: 'Seeds have germinated and first leaves (cotyledons) are visible. The plant is establishing its root system and requires gentle care.'
  },
  {
    name: 'Early Growth',
    duration: '7-14 days',
    description: 'True leaves begin to develop and the plant starts active growth. Root system expands and growth rate accelerates.'
  },
  {
    name: 'Vegetative',
    duration: '14-35 days',
    description: 'Rapid leaf growth phase. The plant focuses on developing a strong leaf structure and root system for future head formation.'
  },
  {
    name: 'Early Heading',
    duration: '35-45 days',
    description: 'Plant begins to form the characteristic lettuce head. Leaves start growing closer together in preparation for heading.'
  },
  {
    name: 'Heading',
    duration: '45-55 days',
    description: 'Active head formation stage. Leaves grow tightly together forming the characteristic dense lettuce head structure.'
  },
  {
    name: 'Maturation',
    duration: '55-65 days',
    description: 'Head reaches full size and density. Plant is nearly ready for harvest with optimal texture and flavor developing.'
  },
  {
    name: 'Harvest Ready',
    duration: '65+ days',
    description: 'Plant has reached full maturity and is ready for harvest. Head is firm, full-sized, and at peak quality.'
  }
])
const openGrowthStagesModal = () => {
  if (!growthStagesModal) {
    const modalElement = document.getElementById('growthStagesModal');
    if (modalElement) {
      growthStagesModal = new Modal(modalElement);
    } else {
      console.error('Growth stages modal element not found');
      return;
    }
  }
  
  showGrowthStages.value = true;
  growthStagesModal.show();
}
const getStageColor = (stageName) => {
  // If this is the current plant stage, use the actual plant color
  if (plant.value.growthStage && plant.value.growthStage.name === stageName) {
    return plant.value.growthStage.color;
  }
  
  // For all other stages, use success color
  return 'success';
}


const formatHistoryDateDetailed = (dateString) => {
  if (!dateString) return '';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hour12: true
  }).format(new Date(dateString));
}

// Confirm delete single image
const confirmDeleteImage = (index) => {
  deleteImageIndex.value = index;
  deleteAction.value = 'single';
  deleteConfirmMessage.value = `Are you sure you want to delete this growth image? This action cannot be undone.`;
  
  if (!confirmDeleteModal) {
    const modalElement = document.getElementById('confirmDeleteModal');
    if (modalElement) {
      confirmDeleteModal = new Modal(modalElement);
    }
  }
  
  if (confirmDeleteModal) {
    confirmDeleteModal.show();
  }
}

// Confirm clear all history
const confirmClearHistory = () => {
  deleteAction.value = 'all';
  deleteConfirmMessage.value = `Are you sure you want to delete all ${plant.value.imageHistory.length} growth images? This action cannot be undone.`;
  
  if (!confirmDeleteModal) {
    const modalElement = document.getElementById('confirmDeleteModal');
    if (modalElement) {
      confirmDeleteModal = new Modal(modalElement);
    }
  }
  
  if (confirmDeleteModal) {
    confirmDeleteModal.show();
  }
}

// Execute deletion
const executeDelete = async () => {
  isDeleting.value = true;
  
  try {
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    let response;
    
    if (deleteAction.value === 'single') {
      response = await fetch(`${baseUrl}/plant/image-history/${deleteImageIndex.value}`, {
        method: 'DELETE'
      });
    } else {
      response = await fetch(`${baseUrl}/plant/image-history`, {
        method: 'DELETE'
      });
    }
    
    const result = await response.json();
    
    if (result.success) {
      if (deleteAction.value === 'single') {
        // Remove the image from local array
        plant.value.imageHistory.splice(deleteImageIndex.value, 1);
      } else {
        // Clear all images
        plant.value.imageHistory = [];
      }
      
      // Hide confirmation modal
      if (confirmDeleteModal) {
        confirmDeleteModal.hide();
      }
      
      // Show success message
      const message = deleteAction.value === 'single' 
        ? 'Image deleted successfully' 
        : 'All images cleared successfully';
      
      // You can add a toast notification here if you have one
      console.log(message);
    } else {
      throw new Error(result.message || 'Delete operation failed');
    }
  } catch (error) {
    console.error('Error deleting image(s):', error);
    alert(`Failed to delete: ${error.message}`);
  } finally {
    isDeleting.value = false;
  }
}

// View full image
const viewFullImage = (imageItem) => {
  selectedImageForView.value = imageItem;
  
  if (!fullImageModal) {
    const modalElement = document.getElementById('fullImageModal');
    if (modalElement) {
      fullImageModal = new Modal(modalElement);
    }
  }
  
  if (fullImageModal) {
    fullImageModal.show();
  }
}

// Function to close growth stages modal
const closeGrowthStagesModal = () => {
  showGrowthStages.value = false;
  if (growthStagesModal) {
    growthStagesModal.hide();
  }
}

const plant = ref({
  image: require('@/assets/downloads.jpg'),
  lastChecked: new Date(),
  growthStage: {
    name: 'Vegetative',
    color: 'primary'
  },
  metrics: {
    age: 0
  },
  recommendations: [] // Make sure this is initialized
})


// Helper function to get recommendation icons
const getRecommendationIcon = (type) => {
  switch (type) {
    case 'environmental': return 'fa-thermometer-half'
    case 'actuator': return 'fa-cogs'
    case 'general': return 'fa-info-circle'
    default: return 'fa-lightbulb'
  }
}

// Handle image errors
const handleImageError = (event) => {
  console.warn('Plant image failed to load, using fallback');
  event.target.src = require('@/assets/downloads.jpg');
}

// Add a function to fetch the latest plant data
const fetchPlantData = async () => {
  try {
    recommendationStatus.value = 'loading';
    recommendationError.value = null;
    
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    const response = await fetch(`${baseUrl}/plant/status`);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    const result = await response.json();
    
    if (result.success && result.data) {
      plant.value = result.data;

      // Update recommendation status based on data
      if (plant.value.recommendations && plant.value.recommendations.length > 0) {
        recommendationStatus.value = 'loaded';
      } else {
        recommendationStatus.value = 'loaded'; // Still loaded, just empty
      }
    } else {
      throw new Error(result.message || 'Invalid response format');
    }
  } catch (error) {
    console.error('Failed to load plant data:', error);
    recommendationStatus.value = 'error';
    recommendationError.value = error.message || 'Unknown error occurred';
  }
}
const refreshRecommendations = async () => {
  isRefreshingRecommendations.value = true;
  
  try {
    await fetchPlantData();
  } catch (error) {
    console.error('Failed to refresh recommendations:', error);
  } finally {
    isRefreshingRecommendations.value = false;
  }
}
// Add a computed property for the image URL
const imageUrl = computed(() => {
  // First check if we have base64 image data in MongoDB
  if (plant.value.imageData) {
    return plant.value.imageData;
  }
  
  // Fall back to file path if no base64 data
  if (plant.value.image && typeof plant.value.image === 'string' && plant.value.image.startsWith('/plant-images/')) {
    // Extract the base URL without the '/api' suffix
    const baseUrl = process.env.VUE_APP_API_URL 
      ? process.env.VUE_APP_API_URL.replace('/api', '') 
      : 'http://192.168.254.185:5000';
    
    console.log('Loading plant image from:', `${baseUrl}${plant.value.image}`);
    return `${baseUrl}${plant.value.image}`;
  }
  
  // For assets or other images, use as is
  return plant.value.image;
})

// Add this computed property
const formatLastChecked = computed(() => {
  if (!plant.value.lastChecked) return ''
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: 'numeric',
    hour12: true,
    month: 'short',
    day: 'numeric'
  }).format(new Date(plant.value.lastChecked))
})

const esp32StreamUrl = computed(() => {
  if (!cameraSettings.value.ipAddress) return '';
  // Use /stream endpoint for true MJPEG streaming
  const baseUrl = `http://${cameraSettings.value.ipAddress}`;
  return `${baseUrl}/stream`;
})

// Method to switch between camera sources

const openImageHistory = () => {
  if (!imageHistoryModal) {
    const modalElement = document.getElementById('imageHistoryModal');
    if (modalElement) {
      imageHistoryModal = new Modal(modalElement);
    } else {
      console.error('Image history modal element not found');
      return;
    }
  }
  
  showImageHistory.value = true;
  imageHistoryModal.show();
}

// Add function to close image history modal
const closeImageHistory = () => {
  showImageHistory.value = false;
  if (imageHistoryModal) {
    imageHistoryModal.hide();
  }
}

// Initialize device camera (modified from original openWebcam)
const initDeviceCamera = async () => {
  try {
    if (!webcamVideo.value) {
      console.warn('Webcam video element not found');
      return;
    }
    
    webcamStream.value = await navigator.mediaDevices.getUserMedia({ 
      video: { facingMode: 'environment' } 
    });
    
    if (webcamStream.value && webcamVideo.value) {
      webcamVideo.value.srcObject = webcamStream.value;
    }
  } catch (error) {
    console.error('Error accessing webcam:', error);
    alert('Unable to access camera. Please check permissions or try using ESP32-CAM instead.');
  }
}

// Modify openWebcam to use the selected camera source
const openWebcam = async () => {
  try {
    // Initialize webcam modal if not already done
    if (!webcamModal) {
      const modalElement = document.getElementById('webcamModal');
      if (modalElement) {
        webcamModal = new Modal(modalElement);
      } else {
        console.error('Webcam modal element not found');
        return;
      }
    }
    
    // Get camera settings from backend before opening modal
    await loadCameraSettings();
    
    // Set initial camera source based on settings
    cameraSource.value = cameraSettings.value.defaultSource || 'device';
    
    webcamModal.show();
    
    // Initialize appropriate camera after modal is visible
    setTimeout(() => {
      if (cameraSource.value === 'device') {
        initDeviceCamera();
      }
      // For IP camera, we use img tag which loads automatically
    }, 500);
  } catch (error) {
    console.error('Error opening webcam modal:', error);
  }
}

// Function to save camera settings
const saveCameraSettings = async () => {
  try {
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    const response = await fetch(`${baseUrl}/camera/settings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cameraSettings.value)
    });
    
    const result = await response.json();
    
    if (result.success) {
      connectionStatus.value = {
        success: true,
        message: 'Settings saved successfully'
      };
      
      // Auto-switch to the saved default source
      setCameraSource(cameraSettings.value.defaultSource);
      
      setTimeout(() => {
        connectionStatus.value = null;
      }, 3000);
    } else {
      throw new Error(result.message || 'Failed to save settings');
    }
  } catch (error) {
    console.error('Error saving camera settings:', error);
    connectionStatus.value = {
      success: false,
      message: `Error: ${error.message}`
    };
  }
}

// Load camera settings from backend
const loadCameraSettings = async () => {
  try {
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    const response = await fetch(`${baseUrl}/camera/settings`);
    
    if (!response.ok) {
      console.warn('Could not load camera settings, using defaults');
      return;
    }
    
    const result = await response.json();
    
    if (result.success && result.data) {
      cameraSettings.value = result.data;
      console.log('Loaded camera settings:', cameraSettings.value);
    }
  } catch (error) {
    console.error('Error loading camera settings:', error);
  }
}

// Test ESP32-CAM connection
const testConnection = async () => {
  if (!cameraSettings.value.ipAddress) {
    connectionStatus.value = {
      success: false,
      message: 'Please enter an IP address'
    };
    return;
  }
  
  try {
    connectionStatus.value = {
      success: null,
      message: 'Testing connection...'
    };
    
    // Create a test URL - try to access the camera page not the stream
    const testUrl = `http://${cameraSettings.value.ipAddress}/camera`;
    
    // Use fetch with a timeout to test connection
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch(testUrl, {
      method: 'GET',
      mode: 'no-cors', // Important for cross-origin requests
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    // Since we're using no-cors, we won't get much useful info from the response
    // But if we get here without an error, the connection likely worked
    connectionStatus.value = {
      success: true,
      message: 'Connection successful to ESP32-CAM'
    };
  } catch (error) {
    console.error('Error testing ESP32-CAM connection:', error);
    connectionStatus.value = {
      success: false,
      message: `Connection failed: ${error.name === 'AbortError' ? 'Timeout' : error.message}`
    };
  }
}

// Function to trigger ESP32-CAM stream
const triggerStream = async () => {
  if (!cameraSettings.value.ipAddress) {
    streamStatus.value = {
      type: 'danger',
      icon: 'fa-exclamation-circle',
      message: 'IP address not configured'
    };
    return;
  }
  
  streamStatus.value = {
    type: 'info',
    icon: 'fa-spinner fa-spin',
    message: 'Starting live stream...'
  };
  
  // Set the stream URL directly (no need for backend API call)
  if (esp32Stream.value) {
    esp32Stream.value.src = esp32StreamUrl.value;
  }
}

// Handle stream errors
const handleStreamError = () => {
  streamStatus.value = {
    type: 'danger',
    icon: 'fa-exclamation-circle',
    message: 'Stream connection failed'
  };
  
  // Try to reconnect after 3 seconds
  setTimeout(() => {
    if (cameraSource.value === 'ip' && esp32Stream.value) {
      console.log('Attempting to reconnect stream...');
      esp32Stream.value.src = esp32StreamUrl.value;
    }
  }, 3000);
}
// Show restart confirmation modal
const confirmRestart = () => {
  if (!restartModal) {
    const modalElement = document.getElementById('restartModal');
    if (modalElement) {
      restartModal = new Modal(modalElement);
    }
  }
  
  if (restartModal) {
    restartModal.show();
  }
}

const handleStreamLoad = () => {
  if (cameraSource.value === 'ip') {
    streamStatus.value = {
      type: 'success',
      icon: 'fa-video',
      message: 'Live stream active'
    };
  }
}

// Restart ESP32-CAM
const restartCamera = async () => {
  isRestarting.value = true;
  
  try {
    streamStatus.value = {
      type: 'warning',
      icon: 'fa-spinner fa-spin',
      message: 'Restarting camera...'
    };
    
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    const response = await fetch(`${baseUrl}/camera/restart`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ipAddress: cameraSettings.value.ipAddress })
    });
    
    const result = await response.json();
    
    if (restartModal) {
      restartModal.hide();
    }
    
    streamStatus.value = {
      type: 'warning',
      icon: 'fa-info-circle',
      message: 'Camera restarting (10-15s)'
    };
    
    // Set a timer to attempt to reconnect after 15 seconds
    setTimeout(() => {
      triggerStream();
    }, 15000);
  } catch (error) {
    console.error('Error restarting ESP32-CAM:', error);
    streamStatus.value = {
      type: 'danger',
      icon: 'fa-exclamation-circle',
      message: `Restart error: ${error.message}`
    };
  } finally {
    isRestarting.value = false;
  }
}
const testESP32Connection = async () => {
  if (!cameraSettings.value.ipAddress) {
    streamStatus.value = {
      type: 'danger',
      icon: 'fa-exclamation-circle',
      message: 'IP address not configured'
    };
    return false;
  }
  
  try {
    // Test by trying to access the main page
    const testUrl = `http://${cameraSettings.value.ipAddress}/`;
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch(testUrl, {
      method: 'GET',
      mode: 'no-cors',
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    streamStatus.value = {
      type: 'success',
      icon: 'fa-check-circle',
      message: 'Camera connected'
    };
    return true;
    
  } catch (error) {
    console.error('ESP32-CAM connection test failed:', error);
    streamStatus.value = {
      type: 'danger',
      icon: 'fa-exclamation-circle',
      message: `Connection failed: ${error.message}`
    };
    return false;
  }
}

// Modify captureImage to support both camera sources
const captureImage = async () => {
  isProcessing.value = true
  
  try {
    let imageBlob;
    let source = cameraSource.value;
    
    if (source === 'device') {
      // Capture from device camera (existing code)
      const video = webcamVideo.value
      const canvas = webcamCanvas.value
      
      if (!video || !canvas) {
        throw new Error('Video or canvas element not available');
      }
      
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d').drawImage(video, 0, 0)
      
      // Convert to blob
      imageBlob = await new Promise(resolve => {
        canvas.toBlob(resolve, 'image/jpeg')
      })
    } else if (source === 'ip') {
      // For ESP32-CAM, capture a frame from the /capture endpoint
      console.log('Capturing frame from ESP32-CAM');
      streamStatus.value = {
        type: 'info',
        icon: 'fa-spinner fa-spin',
        message: 'Capturing frame...'
      };
      
      if (!cameraSettings.value.ipAddress) {
        throw new Error('ESP32-CAM IP address not configured');
      }
      
      // Capture directly from ESP32-CAM
      const captureUrl = `http://${cameraSettings.value.ipAddress}/capture`;
      
      const response = await fetch(captureUrl);
      
      if (!response.ok) {
        throw new Error(`Failed to capture frame: ${response.status} ${response.statusText}`);
      }
      
      // Convert response to blob
      imageBlob = await response.blob();
      
      streamStatus.value = {
        type: 'success',
        icon: 'fa-check-circle',
        message: 'Frame captured'
      };
    } else {
      throw new Error('No camera source selected');
    }

    // Create form data for API
    const formData = new FormData()
    formData.append('image', imageBlob, 'plant.jpg')
    formData.append('source', source);

    // Use the API URL from environment variables
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    const apiUrl = `${baseUrl}/plant/analyze-image`;
    
    console.log(`Sending plant image from ${source} to:`, apiUrl);
    streamStatus.value = {
      type: 'info',
      icon: 'fa-spinner fa-spin',
      message: 'Analyzing image...'
    };
    
    const analysisResponse = await fetch(apiUrl, {
      method: 'POST',
      body: formData
    })

    if (!analysisResponse.ok) {
      console.error('API error:', await analysisResponse.text());
      throw new Error(`Analysis failed: ${analysisResponse.status} ${analysisResponse.statusText}`);
    }

    const result = await analysisResponse.json()
    
    if (result.success && result.data) {
      // Update plant data with analysis results
      plant.value = result.data
      streamStatus.value = {
        type: 'success',
        icon: 'fa-check-circle',
        message: 'Analysis complete'
      };
    } else {
      throw new Error(result.message || 'Analysis failed')
    }

    closeWebcam()
  } catch (error) {
    console.error('Error analyzing image:', error)
    streamStatus.value = {
      type: 'danger',
      icon: 'fa-exclamation-circle',
      message: 'Analysis failed'
    };
    alert('Failed to analyze image: ' + error.message)
  } finally {
    isProcessing.value = false
  }
}

const closeWebcam = () => {
  // Stop device camera stream if active
  if (webcamStream.value) {
    webcamStream.value.getTracks().forEach(track => track.stop());
    webcamStream.value = null;
  }
  
  // Clear video source safely with null check
  if (webcamVideo.value) {
    webcamVideo.value.srcObject = null;
  }
  
  // Hide modal if it exists
  if (webcamModal) {
    webcamModal.hide();
  }
}

const fileInput = ref(null)

// Trigger the hidden file input
const triggerFileUpload = () => {
  fileInput.value.click()
}

// Handle file selection
const handleFileUpload = async (event) => {
  const file = event.target.files[0]
  if (!file) return
  
  isProcessing.value = true
  
  try {
    // Create form data
    const formData = new FormData()
    formData.append('image', file, file.name)
    
    // Use the API URL from environment variables
    const baseUrl = process.env.VUE_APP_API_URL || '/api';
    const apiUrl = `${baseUrl}/plant/analyze-image`;
    
    console.log('Sending uploaded plant image to:', apiUrl);
    
    const response = await fetch(apiUrl, {
      method: 'POST',
      body: formData
    })

    if (!response.ok) {
      console.error('API error:', await response.text());
      throw new Error(`Analysis failed: ${response.status} ${response.statusText}`);
    }

    const result = await response.json()
    
    if (result.success && result.data) {
      // Update plant data with analysis results
      plant.value = result.data
    } else {
      throw new Error(result.message || 'Analysis failed')
    }
    
    // Reset file input for future uploads
    event.target.value = ''
    
    // Close the modal after successful upload
    closeWebcam();
  } catch (error) {
    console.error('Error analyzing uploaded image:', error)
    alert('Failed to analyze uploaded image. Please try again.')
  } finally {
    isProcessing.value = false
  }
}

const showImageHistory = ref(false);

// Function to start auto-refresh
const startAutoRefresh = () => {
  if (refreshInterval.value) return; // Already running
  
  isAutoRefreshing.value = true;
  refreshInterval.value = setInterval(() => {
    if (esp32Stream.value && cameraSource.value === 'ip') {
      // Force reload the image with new timestamp
      const timestamp = Date.now();
      const baseUrl = `http://${cameraSettings.value.ipAddress}`;
      esp32Stream.value.src = `${baseUrl}/capture?t=${timestamp}`;
    }
  }, 1000); // Refresh every 1 second
}


const refreshStreamUrl = () => {
  if (esp32Stream.value && cameraSettings.value.ipAddress) {
    streamStatus.value = {
      type: 'info',
      icon: 'fa-spinner fa-spin',
      message: 'Refreshing stream...'
    };
    
    // Force reload the stream
    const currentSrc = esp32Stream.value.src;
    esp32Stream.value.src = '';
    setTimeout(() => {
      esp32Stream.value.src = esp32StreamUrl.value;
    }, 100);
  }
}
// Function to stop auto-refresh
const stopAutoRefresh = () => {
  if (refreshInterval.value) {
    clearInterval(refreshInterval.value);
    refreshInterval.value = null;
  }
  isAutoRefreshing.value = false;
}

// Modified setCameraSource function
const setCameraSource = async (source) => {
  if (cameraSource.value === source) return;
  
  // Stop auto-refresh when switching away from IP camera
  if (cameraSource.value === 'ip') {
    stopAutoRefresh();
  }
  
  // Close any active camera before switching
  if (cameraSource.value === 'device' && webcamStream.value) {
    webcamStream.value.getTracks().forEach(track => track.stop());
    webcamStream.value = null;
    if (webcamVideo.value) webcamVideo.value.srcObject = null;
  }
  
  cameraSource.value = source;
  
  // Initialize device camera if we're switching to it
  if (source === 'device') {
    initDeviceCamera();
  }
  // Start auto-refresh for ESP32-CAM
  else if (source === 'ip' && cameraSettings.value.ipAddress) {
    streamStatus.value = {
      type: 'info',
      icon: 'fa-spinner fa-spin',
      message: 'Starting stream...'
    };
    
    // Test the connection first
    await testESP32Connection();
    
    // Start auto-refresh if connection is good
    if (streamStatus.value.type === 'success') {
      startAutoRefresh();
    }
  }
}

// Format history date
const formatHistoryDate = (dateString) => {
  if (!dateString) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hour12: true
  }).format(new Date(dateString));
}

const plantAge = computed(() => {
  // First try to get age from growth tracking if active
  if (plant.value.growthTracking?.isActive && plant.value.growthTracking.startDate) {
    const startDate = new Date(plant.value.growthTracking.startDate);
    const currentDate = new Date();

    // Set both dates to start of day to avoid time zone issues
    startDate.setHours(0, 0, 0, 0);
    currentDate.setHours(0, 0, 0, 0);

    const timeDiff = currentDate.getTime() - startDate.getTime();
    const daysDiff = Math.floor(timeDiff / (1000 * 3600 * 24)) + 1; // <-- +1 for inclusive

    return Math.max(1, daysDiff); // minimum 1
  }
  // Fallback ...
  if (plant.value.plantedDate || plant.value.createdDate) {
    const startDate = new Date(plant.value.plantedDate || plant.value.createdDate);
    const currentDate = new Date();

    startDate.setHours(0, 0, 0, 0);
    currentDate.setHours(0, 0, 0, 0);

    const timeDiff = currentDate.getTime() - startDate.getTime();
    const daysDiff = Math.floor(timeDiff / (1000 * 3600 * 24)) + 1;

    return Math.max(1, daysDiff);
  }
  // Final fallback
  return plant.value.metrics?.age || 1;
});

// Initialize modal when component is mounted
onMounted(() => {
  // Fetch initial plant data
  fetchPlantData();
  
  // Load camera settings
  loadCameraSettings();
  
  // Get modal element with null check
  const modalElement = document.getElementById('webcamModal');
  if (modalElement) {
    // Initialize webcam modal with proper event listeners
    webcamModal = new Modal(modalElement);
    
    // Handle modal hidden event to ensure camera is properly shut down
    // Use a safer approach with removeEventListener before adding
    const safeCloseWebcam = () => {
      if (webcamStream.value) {
        webcamStream.value.getTracks().forEach(track => track.stop());
        webcamStream.value = null;
      }
      
      if (webcamVideo.value) {
        webcamVideo.value.srcObject = null;
      }
    };
    
    // Remove any existing event listener to avoid duplicates
    modalElement.removeEventListener('hidden.bs.modal', safeCloseWebcam);
    // Add event listener
    modalElement.addEventListener('hidden.bs.modal', safeCloseWebcam);
  }
  
  
  // Watch for changes to showImageHistory
  watch(showImageHistory, (newVal) => {
    if (newVal) {
      const historyModal = document.getElementById('imageHistoryModal');
      if (historyModal) {
        new Modal(historyModal).show();
      }
    }
  });
    const confirmDeleteModalElement = document.getElementById('confirmDeleteModal');
  if (confirmDeleteModalElement) {
    confirmDeleteModal = new Modal(confirmDeleteModalElement);
  }
  
  // Initialize full image modal
  const fullImageModalElement = document.getElementById('fullImageModal');
  if (fullImageModalElement) {
    fullImageModal = new Modal(fullImageModalElement);
  }

  // Initialize restart modal
  const restartModalElement = document.getElementById('restartModal');
  if (restartModalElement) {
    restartModal = new Modal(restartModalElement);

     // Initialize image history modal
  const imageHistoryModalElement = document.getElementById('imageHistoryModal');
  if (imageHistoryModalElement) {
    imageHistoryModal = new Modal(imageHistoryModalElement);
    
    
    // Add event listener for when modal is hidden
    imageHistoryModalElement.addEventListener('hidden.bs.modal', () => {
      showImageHistory.value = false;
    });
  }
  }
    const growthStagesModalElement = document.getElementById('growthStagesModal');
  if (growthStagesModalElement) {
    growthStagesModal = new Modal(growthStagesModalElement);
    
    // Add event listener for when modal is hidden
    growthStagesModalElement.addEventListener('hidden.bs.modal', () => {
      showGrowthStages.value = false;
    });
  }
})

onUnmounted(() => {
  // Ensure webcam is closed when component is unmounted
  if (webcamStream.value) {
    webcamStream.value.getTracks().forEach(track => track.stop());
    webcamStream.value = null;
  }
  
  // Clean up modal event listener with null checks
  const modalElement = document.getElementById('webcamModal');
  if (modalElement) {
    modalElement.removeEventListener('hidden.bs.modal', closeWebcam);
  }
    const imageHistoryModalElement = document.getElementById('imageHistoryModal');
  if (imageHistoryModalElement) {
    imageHistoryModalElement.removeEventListener('hidden.bs.modal', closeImageHistory);
  }

    const growthStagesModalElement = document.getElementById('growthStagesModal');
  if (growthStagesModalElement) {
    growthStagesModalElement.removeEventListener('hidden.bs.modal', closeGrowthStagesModal);
  }
})
</script>

<style scoped>
/* Core Component Styles */
.plant-image-container {
  position: relative;
  margin-bottom: 1rem;
  border-radius: 8px;
  overflow: hidden;
  background: var(--card-bg);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.image-wrapper {
  width: 100%;
  aspect-ratio: 4/3;
  overflow: hidden;
}

.plant-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.3s ease;
}

.plant-image:hover {
  transform: scale(1.05);
}

/* Action Buttons */
.action-buttons {
  position: absolute;
  bottom: 1rem;
  right: 1rem;
  display: flex;
  gap: 0.5rem;
  z-index: 1;
}

.analyze-btn {
  background: var(--accent-color);
  color: white;
  border: none;
  border-radius: 20px;
  padding: 0.5rem 1rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  transition: all 0.3s ease;
}

.analyze-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
}

/* Plant Metrics */
.plant-metrics {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-bottom: 0;
}

.metric-card {
  padding: 0.75rem;
  border-radius: 6px;
  background: var(--card-bg);
  border: 1px solid var(--border-color);
}

.metric-card.growth-stage .d-flex {
  gap: 1rem;
}

.metric-card.growth-stage .stage-indicator {
  flex: 1;
}

.metric-card.growth-stage .btn {
  white-space: nowrap;
}

.metric-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--text-color-secondary);
  font-size: 0.9rem;
  margin-bottom: 0.5rem;
}

.metric-value {
  font-size: 1.2rem;
  font-weight: 600;
  color: var(--text-color);
}

.stage-indicator {
  display: inline-block;
  padding: 0.5rem 0.5rem;
  color: white;
  border-radius: 20px;
  font-size: 0.9rem;
  font-weight: 600;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  text-align: center;
}

/* Recommendations Section */
.recommendations-section {
  background: var(--card-bg);
  border-radius: 8px;
  padding: 1rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  border: 1px solid var(--border-color);
}

.recommendations-compact-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.75rem;
}

.recommendation-card-compact {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  padding: 0.75rem;
  transition: all 0.3s ease;
  font-size: 0.85rem;
}

.recommendation-card-compact:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

/* Priority Border Colors */
.recommendation-card-compact.priority-critical,
.recommendation-card.priority-critical {
  border-left: 3px solid #dc3545;
}

.recommendation-card-compact.priority-high,
.recommendation-card.priority-high {
  border-left: 3px solid #fd7e14;
}

.recommendation-card-compact.priority-medium,
.recommendation-card.priority-medium {
  border-left: 3px solid #ffc107;
}

.recommendation-card-compact.priority-low,
.recommendation-card.priority-low {
  border-left: 3px solid #20c997;
}

.recommendation-header-compact {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.4rem;
}

.recommendation-type-compact {
  font-size: 0.7rem;
  padding: 0.15rem 0.4rem;
  border-radius: 8px;
  text-transform: uppercase;
  font-weight: 600;
}

.recommendation-type-compact.type-environmental {
  background: #e3f2fd;
  color: #1976d2;
}

.recommendation-type-compact.type-actuator {
  background: #f3e5f5;
  color: #7b1fa2;
}

.recommendation-type-compact.type-general {
  background: #e8f5e8;
  color: #388e3c;
}

.recommendation-priority-compact {
  font-size: 0.7rem;
  padding: 0.15rem 0.4rem;
  border-radius: 8px;
  text-transform: uppercase;
  font-weight: 600;
}

.recommendation-priority-compact.priority-critical {
  background: #ffebee;
  color: #c62828;
}

.recommendation-priority-compact.priority-high {
  background: #fff3e0;
  color: #ef6c00;
}

.recommendation-priority-compact.priority-medium {
  background: #fffde7;
  color: #f57f17;
}

.recommendation-priority-compact.priority-low {
  background: #e0f2f1;
  color: #00695c;
}

.recommendation-title-compact {
  font-size: 0.9rem;
  font-weight: 600;
  margin-bottom: 0.3rem;
  color: var(--text-color);
}

.recommendation-description-compact {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.5rem;
  line-height: 1.3;
}

.recommendation-action-compact {
  font-size: 0.8rem;
  margin-bottom: 0.3rem;
}

.target-value-compact {
  display: block;
  font-size: 0.75rem;
  color: var(--accent-color);
  font-weight: 600;
  margin-top: 0.2rem;
}

/* Expanded Recommendations */
.recommendations-expanded {
  border-top: 1px solid var(--border-color);
  padding-top: 1rem;
}

.recommendations-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 1rem;
}

.recommendation-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  transition: all 0.3s ease;
}

.recommendation-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
}

.recommendation-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
}

.recommendation-type {
  font-size: 0.75rem;
  padding: 0.25rem 0.5rem;
  border-radius: 12px;
  text-transform: uppercase;
  font-weight: 600;
}

.recommendation-type.type-environmental {
  background: #e3f2fd;
  color: #1976d2;
}

.recommendation-type.type-actuator {
  background: #f3e5f5;
  color: #7b1fa2;
}

.recommendation-type.type-general {
  background: #e8f5e8;
  color: #388e3c;
}

.recommendation-priority {
  font-size: 0.75rem;
  padding: 0.25rem 0.5rem;
  border-radius: 12px;
  text-transform: uppercase;
  font-weight: 600;
}

.recommendation-priority.priority-critical {
  background: #ffebee;
  color: #c62828;
}

.recommendation-priority.priority-high {
  background: #fff3e0;
  color: #ef6c00;
}

.recommendation-priority.priority-medium {
  background: #fffde7;
  color: #f57f17;
}

.recommendation-priority.priority-low {
  background: #e0f2f1;
  color: #00695c;
}

.recommendation-title {
  font-size: 1rem;
  font-weight: 600;
  margin-bottom: 0.5rem;
  color: var(--text-color);
}

.recommendation-description {
  font-size: 0.9rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.75rem;
}

.recommendation-action {
  font-size: 0.9rem;
  margin-bottom: 0.5rem;
}

.target-value {
  display: block;
  font-size: 0.85rem;
  color: var(--accent-color);
  font-weight: 600;
  margin-top: 0.25rem;
}

.recommendation-reason {
  font-size: 0.85rem;
  color: var(--text-color-secondary);
  font-style: italic;
}

/* Status Messages */
.no-recommendations-message-compact,
.loading-recommendations-compact,
.error-recommendations-compact {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  padding: 1rem;
}

/* Camera and Modal Styles */
.webcam-container,
.ip-camera-container {
  position: relative;
  width: 100%;
  aspect-ratio: 4/3;
  background: #000;
  border-radius: 8px;
  overflow: hidden;
}

.webcam-video,
.esp32-stream {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.esp32-stream-container {
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
}

.capture-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
}

.esp32-controls {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  background: rgba(0, 0, 0, 0.7);
  padding: 0.5rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.stream-status {
  color: white;
  font-size: 0.85rem;
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
  margin-right: 0.5rem;
}

.stream-status.success {
  background: rgba(40, 167, 69, 0.7);
}

.stream-status.warning {
  background: rgba(255, 193, 7, 0.7);
}

.stream-status.danger {
  background: rgba(220, 53, 69, 0.7);
}

.stream-status.info {
  background: rgba(23, 162, 184, 0.7);
}

.stream-status i {
  margin-right: 0.25rem;
}

.esp32-controls button {
  margin-left: 0.25rem;
}

/* Camera Settings */
.camera-settings-container {
  padding: 1rem;
  background: var(--card-bg);
  border-radius: 8px;
}

.nav-tabs .nav-link {
  cursor: pointer;
  color: var(--text-color-secondary);
}

.nav-tabs .nav-link.active {
  color: var(--accent-color);
  font-weight: 500;
}

.tab-pane {
  padding-top: 1rem;
}

/* Upload Container */
.upload-container {
  padding-top: 1rem;
  border-top: 1px solid var(--border-color);
}

.divider-text {
  width: 100%;
  text-align: center;
  position: relative;
  margin: 1rem 0;
  color: var(--text-color-secondary);
  font-size: 0.9rem;
}

.divider-text:before,
.divider-text:after {
  content: "";
  position: absolute;
  top: 50%;
  width: 45%;
  height: 1px;
  background: var(--border-color);
}

.divider-text:before {
  left: 0;
}

.divider-text:after {
  right: 0;
}

.upload-hint {
  text-align: center;
  font-size: 0.8rem;
}

/* Previous Images */
.previous-image-container {
  background: var(--card-bg);
  border-radius: 8px;
  padding: 0.8rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
}

.previous-image {
  position: relative;
  width: 100px;
  height: 75px;
  border-radius: 4px;
  overflow: hidden;
}

.previous-plant-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.previous-stage-badge {
  position: absolute;
  top: 4px;
  left: 4px;
  background: var(--accent-color);
  color: white;
  font-size: 0.65rem;
  padding: 0.1rem 0.4rem;
  border-radius: 10px;
}

.previous-date-badge {
  position: absolute;
  bottom: 4px;
  right: 4px;
  background: rgba(0, 0, 0, 0.6);
  color: white;
  font-size: 0.65rem;
  padding: 0.1rem 0.4rem;
  border-radius: 10px;
}

/* Image History Modal */
.image-history-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 1rem;
}

.history-item {
  background: var(--card-bg);
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.history-image-container {
  position: relative;
  width: 100%;
  height: 150px;
}

.history-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.history-stage-badge {
  position: absolute;
  top: 8px;
  left: 8px;
  color: white;
  font-size: 0.75rem;
  padding: 0.2rem 0.6rem;
  border-radius: 12px;
}

.history-details {
  padding: 0.8rem;
}

.history-date,
.history-accuracy {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}

.history-accuracy {
  color: var(--accent-color);
  font-weight: 600;
}

/* Accuracy Display */
.accuracy-section {
  background: var(--card-bg);
  border-radius: 8px;
  padding: 1.5rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  margin-top: 1rem;
}

.accuracy-meter-enhanced {
  height: 24px;
  background: #eee;
  border-radius: 12px;
  position: relative;
  margin-top: 1rem;
  margin-bottom: 2rem;
  overflow: hidden;
}

.accuracy-level-enhanced {
  height: 100%;
  background: linear-gradient(90deg, #f7b731 0%, #4caf50 100%);
  border-radius: 12px;
  transition: width 1s ease-out;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-right: 10px;
}

.accuracy-value-enhanced {
  color: white;
  font-weight: 700;
  font-size: 0.9rem;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
}

.accuracy-markers-enhanced {
  position: relative;
  height: 20px;
}

.marker-enhanced {
  position: absolute;
  top: 4px;
  transform: translateX(-50%);
  font-size: 0.75rem;
  color: var(--text-color-secondary);
}

.accuracy-note {
  text-align: center;
  margin-top: 1rem;
  padding: 0.5rem;
  border-radius: 8px;
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  font-size: 0.9rem;
  color: var(--text-color);
}

.accuracy-badge {
  background: linear-gradient(135deg, #4caf50, #2196f3);
  font-weight: 500;
  transition: all 0.3s ease;
  transform-origin: center;
  animation: pulse-accuracy 2s infinite;
}

.accuracy-badge:hover {
  transform: scale(1.05);
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
}

/* Growth Stages Modal */
.growth-stages-timeline-simple {
  position: relative;
  padding: 1rem 0;
}

.stage-item-simple {
  display: flex;
  margin-bottom: 1.5rem;
  transition: all 0.3s ease;
}

.stage-item-simple.current-stage {
  background: rgba(var(--bs-primary-rgb), 0.1);
  border-radius: 12px;
  padding: 1rem;
  border: 2px solid var(--bs-primary);
}

.stage-item-simple.past-stage {
  opacity: 0.7;
}

.stage-item-simple.future-stage {
  opacity: 0.5;
}

.stage-indicator-simple {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-right: 1.5rem;
  min-width: 50px;
}

.stage-number-simple {
  width: 35px;
  height: 35px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-weight: bold;
  font-size: 1rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

.stage-connector-simple {
  width: 2px;
  height: 40px;
  background: var(--border-color);
  margin-top: 8px;
}

.stage-content-simple {
  flex: 1;
  padding-left: 1rem;
}

.stage-header-simple {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
  flex-wrap: wrap;
}

.stage-name-simple {
  font-size: 1.1rem;
  font-weight: 600;
  margin: 0;
  display: flex;
  align-items: center;
}

.current-indicator-simple {
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--bs-primary);
  animation: pulse 2s infinite;
}

.stage-duration-simple {
  background: var(--bg-muted);
  padding: 0.2rem 0.6rem;
  border-radius: 12px;
  font-size: 0.8rem;
  color: var(--text-muted);
  white-space: nowrap;
}

.stage-description-simple {
  font-size: 0.9rem;
  color: var(--text-color-secondary);
  margin: 0;
  line-height: 1.5;
}

.current-progress-simple .alert {
  margin: 0;
  background: rgba(var(--bs-info-rgb), 0.1);
  border: 1px solid rgba(var(--bs-info-rgb), 0.2);
  color: var(--text-color);
}

/* Utility Classes */
.last-checked {
  font-size: 0.85rem;
  color: white;
  background: var(--glass-effect);
  padding: 0.25rem 0.75rem;
  border-radius: 16px;
}

.last-checked i {
  color: var(--accent-color);
}

.icon-animate {
  animation: pulse 2s infinite;
}

/* Animations */
@keyframes pulse {
  0% { transform: scale(1); }
  50% { transform: scale(1.1); }
  100% { transform: scale(1); }
}

@keyframes pulse-accuracy {
  0% { box-shadow: 0 0 0 0 rgba(76, 175, 80, 0.4); }
  70% { box-shadow: 0 0 0 5px rgba(76, 175, 80, 0); }
  100% { box-shadow: 0 0 0 0 rgba(76, 175, 80, 0); }
}

/* Dark Mode Overrides */
.dark-mode .stage-item-simple.current-stage {
  background: rgba(var(--bs-primary-rgb), 0.2);
  border-color: var(--bs-primary);
}

.dark-mode .stage-duration-simple {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.7);
}

.dark-mode .current-progress-simple .alert {
  background: rgba(22, 36, 71, 0.6);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.9);
}

/* Responsive Design */
@media (max-width: 768px) {
  .stage-item-simple {
    flex-direction: column;
  }
  
  .stage-indicator-simple {
    flex-direction: row;
    margin-right: 0;
    margin-bottom: 0.75rem;
    justify-content: flex-start;
    min-width: auto;
  }
  
  .stage-connector-simple {
    width: 40px;
    height: 2px;
    margin-top: 0;
    margin-left: 8px;
  }
  
  .stage-content-simple {
    padding-left: 0;
  }
  
  .stage-header-simple {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
  }
}

.image-history-grid-enhanced {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 1.5rem;
  padding: 1rem 0;
}

.history-item-enhanced {
  background: var(--card-bg);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;
  position: relative;
}

.history-item-enhanced:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 16px rgba(0, 0, 0, 0.15);
}

.history-image-container-enhanced {
  position: relative;
  width: 100%;
  height: 180px;
  overflow: hidden;
}

.history-image-enhanced {
  width: 100%;
  height: 100%;
  object-fit: cover;
  cursor: pointer;
  transition: transform 0.3s ease;
}

.history-image-enhanced:hover {
  transform: scale(1.05);
}

.history-stage-badge-enhanced {
  position: absolute;
  top: 12px;
  left: 12px;
  color: white;
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.3rem 0.8rem;
  border-radius: 16px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

.image-actions {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  gap: 0.5rem;
  opacity: 0;
  transition: opacity 0.3s ease;
}

.history-item-enhanced:hover .image-actions {
  opacity: 1;
}

.image-actions .btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  backdrop-filter: blur(10px);
  border: none;
}

.delete-btn {
  background: rgba(220, 53, 69, 0.9);
  color: white;
}

.delete-btn:hover {
  background: rgba(220, 53, 69, 1);
  transform: scale(1.1);
}

.view-btn {
  background: rgba(13, 110, 253, 0.9);
  color: white;
}

.view-btn:hover {
  background: rgba(13, 110, 253, 1);
  transform: scale(1.1);
}

.history-details-enhanced {
  padding: 1rem;
}

.history-date-enhanced {
  font-size: 0.9rem;
  color: var(--text-color);
  font-weight: 600;
  margin-bottom: 0.5rem;
}

.history-metrics {
  display: flex;
  justify-content: space-between;
  font-size: 0.8rem;
}

.history-accuracy,
.history-confidence {
  color: var(--text-color-secondary);
}

.history-accuracy {
  color: var(--success-color);
  font-weight: 600;
}

.history-confidence {
  color: var(--info-color);
  font-weight: 600;
}

/* More images indicator */
.more-images-indicator {
  width: 100px;
  height: 75px;
  border-radius: 4px;
  background: var(--glass-effect);
  border: 2px dashed var(--border-color);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.3s ease;
}

.more-images-indicator:hover {
  background: var(--accent-color);
  color: white;
  border-color: var(--accent-color);
}

.more-count {
  font-size: 0.8rem;
  font-weight: 600;
  text-align: center;
}

/* Full image view */
.full-image-view {
  max-height: 70vh;
  border-radius: 8px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
}

/* Enhanced previous images container */
.previous-image-container {
  background: var(--card-bg);
  border-radius: 8px;
  padding: 1rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  border: 1px solid var(--border-color);
}

.previous-image {
  position: relative;
  width: 100px;
  height: 75px;
  border-radius: 6px;
  overflow: hidden;
  transition: transform 0.3s ease;
}

.previous-image:hover {
  transform: scale(1.05);
}

/* Modal enhancements */
.modal-xl .modal-content {
  border-radius: 12px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
}

.modal-header {
  border-bottom: 1px solid var(--border-color);
  padding: 1.5rem;
}

.modal-body {
  padding: 1.5rem;
}

.modal-footer {
  border-top: 1px solid var(--border-color);
  padding: 1.5rem;
}

/* Responsive adjustments */
@media (max-width: 768px) {
  .image-history-grid-enhanced {
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 1rem;
  }
  
  .history-image-container-enhanced {
    height: 150px;
  }
  
  .image-actions {
    opacity: 1; /* Always show on mobile */
  }
  
  .previous-image {
    width: 80px;
    height: 60px;
  }
}

@media (max-width: 576px) {
  .image-history-grid-enhanced {
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  }
  
  .modal-dialog.modal-xl {
    margin: 0.5rem;
  }
}
</style>