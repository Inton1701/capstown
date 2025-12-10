<template>
  <div class="modal fade" id="combinedFertilizerModal" data-bs-backdrop="static" tabindex="-1">
    <div class="modal-dialog modal-lg">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            <i class="fas fa-flask me-2"></i>
            Fertilizer & pH Stabilizer
          </h5>
          <button type="button" class="btn-close" @click="closeCombinedFertilizerModal"></button>
        </div>
        <div class="modal-body">
          <!-- Loading overlay for modal initialization -->
          <div v-if="isLoading" class="modal-loading-overlay">
            <div class="loading-spinner">
              <i class="fas fa-spinner fa-spin"></i>
              <span>Loading fertilizer settings...</span>
            </div>
          </div>

          <!-- Modal content (hidden during initial loading) -->
          <div v-else>
            <!-- Mode selector tabs -->
            <ul class="nav nav-tabs mb-3">
              <li class="nav-item">
                <button class="nav-link" 
                  :class="{ active: fertilizerMode === 'manual', disabled: isManualDisabled }"
                  :disabled="isManualDisabled"
                  @click="!isManualDisabled && (fertilizerMode = 'manual')">
                  <i class="fas fa-sliders-h me-2"></i>Manual Mode
                  <span v-if="isManualDisabled" class="badge bg-warning ms-2 text-dark">Disabled</span>
                </button>
              </li>
              <li class="nav-item">
                <button class="nav-link" 
                  :class="{ active: fertilizerMode === 'auto', disabled: isAutoDisabled }" 
                  :disabled="isAutoDisabled"
                  @click="!isAutoDisabled && (fertilizerMode = 'auto')">
                  <i class="fas fa-magic me-2"></i>Auto Mode
                  <span v-if="isAutoDisabled" class="badge bg-warning ms-2 text-dark">Disabled</span>
                </button>
              </li>
              <li class="nav-item">
                <button class="nav-link" 
                  :class="{ active: fertilizerMode === 'ph-stabilizer', disabled: isPhStabilizerDisabled }"
                  :disabled="isPhStabilizerDisabled"
                  @click="!isPhStabilizerDisabled && (fertilizerMode = 'ph-stabilizer')">
                  <i class="fas fa-vial me-2"></i>pH Stabilizer
                  <span v-if="isPhStabilizerDisabled" class="badge bg-warning ms-2 text-dark">Disabled</span>
                </button>
              </li>
            </ul>

            <!-- Dispensing Progress Display - Only show in manual mode -->
            <div v-if="isDispensingFertilizers && fertilizerMode === 'manual'" class="dispensing-progress mb-3">
              <div class="progress" style="height: 10px;">
                <div class="progress-bar bg-success progress-bar-striped progress-bar-animated"
                  :style="{ width: `${(currentDispensingStep / totalDispensingSteps) * 100}%` }"></div>
              </div>
              <div class="d-flex justify-content-between mt-2">
                <div>
                  <i class="fas fa-vials me-1"></i>
                  <span>Dispensing fertilizer {{ currentDispensingStep }} of {{ totalDispensingSteps }}</span>
                </div>
                <div v-if="dispensingTimerId || delayCountdown > 0" class="countdown-timer">
                  <i class="fas fa-clock me-1"></i>
                  <span>{{ delayCountdown > 0 ? `Delay: ${formatTime(delayCountdown)}` : `Next in: ${formatDispensingTimer()}` }}</span>
                </div>
              </div>
              <div class="emergency-controls mt-2">
                <div class="alert alert-info">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <i class="fas fa-info-circle me-2"></i>
                      <span>Dispensing in progress...</span>
                    </div>
                    <div class="emergency-buttons">
                      <button class="btn btn-sm btn-danger" @click="emergencyStopDispensing">
                        <i class="fas fa-stop-circle"></i>
                        Emergency Stop
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Auto-Dosing Status Display -->
            <div v-if="fertilizerMode === 'auto' && autoDosingActive" class="auto-dosing-status mb-3">
              <div class="d-flex justify-content-between align-items-center mb-2 auto-dosing-status-header">
                <h6 class="status-title mb-0">
                  <i class="fas fa-robot me-2"></i>Auto-Dosing Status
                </h6>
                <span v-if="autoDosingStatusLocal" class="status-indicator ms-2">
                  <span class="status-badge" :class="autoDosingStatusClass">
                    {{ autoDosingStatusText }}
                  </span>
                </span>
              </div>
              
              <div class="progress" style="height: 10px; margin-top: 1rem;">
                <div class="progress-bar bg-info progress-bar-striped progress-bar-animated"
                  :style="{ width: `${autoDosingProgress}%` }"></div>
              </div>

              <div class="d-flex justify-content-between mt-2">
                <div>
                  <i class="fas fa-tachometer-alt me-1"></i>
                  <span>Current EC: {{ formattedEC }}</span>
                  <span class="mx-2">→</span>
                  <span>Target: {{ targetECValue }} mS/cm</span>
                  <span v-if="ecGap !== null" class="ms-2" :class="{
                    'text-danger': ecGap > 0.2,
                    'text-success': Math.abs(ecGap) <= 0.2,
                    'text-warning': ecGap < -0.2
                  }">
                    ({{ ecGap > 0 ? '+' : '' }}{{ ecGap.toFixed(2) }})
                  </span>
                </div>
              </div>

              <!-- Unified Timer Container -->
              <div class="auto-status-details mt-3">
                <!-- Waiting/Monitoring Status - Only show when not mixing -->
                <div v-if="autoDosingStatusLocal === 'waiting' && mixingCountdownLocal <= 0" class="alert alert-info py-2 mb-2">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <i class="fas fa-hourglass-half me-2"></i>
                      <span>{{
                        ecGap && ecGap > 0.2 ?
                          'Next EC check in: ' :
                          'Monitoring EC levels: '
                      }}</span>
                      <span class="fw-bold">{{ formatTime(nextCheckCountdown) }}</span>
                    </div>
                    <div v-if="ecGap !== null" class="gap-display">
                      <span :class="{
                        'text-danger': ecGap > 0.2,
                        'text-success': Math.abs(ecGap) <= 0.2
                      }">
                        {{ ecGap > 0.2 ? 'Still below target' : 'Target reached' }}
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Dispensing Status -->
                <div v-else-if="autoDosingStatusLocal === 'dispensing'" class="alert alert-success py-2 mb-2">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <i class="fas fa-fill-drip me-2"></i>
                      <span>Dispensing fertilizer {{ currentAutoStep }} of {{ totalAutoSteps }}</span>
                    </div>
                  </div>
                </div>

                <!-- Delay Status -->
                <div v-else-if="autoDosingStatusLocal === 'delay'" class="alert alert-warning py-2 mb-2">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <i class="fas fa-clock me-2"></i>
                      <span>Delay between doses: </span>
                      <span class="fw-bold">{{ formatTime(delayCountdown) }}</span>
                    </div>
                  </div>
                </div>

                <!-- Mixing Status with Timer -->
                <div v-if="autoDosingStatusLocal === 'mixing' || mixingCountdownLocal > 0" class="alert alert-mixing py-2 mb-2">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <i class="fas fa-blender me-2"></i>
                      <span>Mixing nutrients: </span>
                      <span class="fw-bold text-white">{{ formatTime(mixingCountdownLocal) }}</span>
                    </div>
                    <div v-if="ecGap !== null" class="gap-display">
                      <span class="text-white">
                        <i class="fas fa-arrows-alt-v me-1"></i>
                        Gap: {{ ecGap > 0 ? '+' : '' }}{{ ecGap.toFixed(2) }} mS/cm
                      </span>
                    </div>
                  </div>
                  <div class="process-info mt-2">
                    <div class="alert alert-info py-1 mb-0">
                      <small>
                        <i class="fas fa-info-circle me-2"></i>
                        After mixing completes, the system will automatically check EC levels and continue if needed
                      </small>
                    </div>
                  </div>
                </div>
              </div>

              <div class="emergency-controls mt-2">
                <button class="btn btn-sm btn-danger" @click="stopAutoDosing">
                  <i class="fas fa-stop-circle me-1"></i>
                  Stop Auto-Dosing
                </button>
              </div>
            </div>

            <!-- Manual Mode Content -->
            <div v-if="fertilizerMode === 'manual'">
              <!-- Dispensing delay controls -->
              <div class="form-group mb-3">
                <label class="form-label">Dispensing Delay</label>
                <div class="row g-2">
                  <div class="col">
                    <div class="input-group input-group-sm">
                      <input type="number" class="form-control" v-model.number="dispensingDelayHours" min="0" max="23">
                      <span class="input-group-text">hr</span>
                    </div>
                  </div>
                  <div class="col">
                    <div class="input-group input-group-sm">
                      <input type="number" class="form-control" v-model.number="dispensingDelayMinutes" min="0" max="59">
                      <span class="input-group-text">min</span>
                    </div>
                  </div>
                  <div class="col">
                    <div class="input-group input-group-sm">
                      <input type="number" class="form-control" v-model.number="dispensingDelaySeconds" min="0" max="59">
                      <span class="input-group-text">sec</span>
                    </div>
                  </div>
                </div>
                <small class="form-text text-muted">
                  Delay between each fertilizer to avoid power surges
                </small>
              </div>

              <h6 class="fertilizer-section-title">
                <i class="fas fa-flask me-2"></i>
                Fertilizer Selection
              </h6>

              <!-- Fertilizer selection grid -->
              <div class="fertilizer-grid">
                <div v-for="pump in fertilizerPumps" :key="pump.id" class="fertilizer-item"
                  :class="{ 'selected': pump.selected }">
                  <div class="fertilizer-header" @click="pump.selected = !pump.selected">
                    <div class="fertilizer-icon">
                      <i class="fas fa-vial"></i>
                    </div>
                    <div class="fertilizer-type">
                      {{ pump.nutrientType || `Fertilizer ${pump.name.slice(-1)}` }}
                    </div>
                    <div class="fertilizer-toggle">
                      <div class="toggle-switch">
                        <input type="checkbox" :id="`pump-${pump.id}`" v-model="pump.selected">
                        <span class="toggle-slider"></span>
                      </div>
                    </div>
                  </div>
                  <div v-if="pump.selected" class="fertilizer-details">
                    <div class="dose-control mb-3">
                      <label>Total Amount to Dispense (mL)</label>
                      <div class="dose-input-group">
                        <button class="dose-btn minus" @click="decrementDose(pump)">-</button>
                        <input type="number" class="dose-input" v-model.number="pump.amount" min="1" max="100" step="1">
                        <button class="dose-btn plus" @click="incrementDose(pump)">+</button>
                      </div>
                    </div>
                    <div class="sequence-number">
                      <span class="sequence-badge">{{ getDispenseSequence(pump) }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="selectedFertilizerCount > 1" class="dispensing-order mt-3">
                <i class="fas fa-info-circle me-1"></i>
                Fertilizers will be dispensed in the order shown above ({{ formatDelayDisplay() }} delay between each)
              </div>
            </div>

            <!-- Auto Mode Content -->
            <div v-else-if="fertilizerMode === 'auto'">
              <!-- Water Level and EC Display -->
              <div class="row mb-3">
                <div class="col-6">
                  <div class="water-level-display">
                    <i class="fas fa-tint me-3"></i>
                    <div>
                      <div class="water-volume">
                        {{ currentWaterLevel !== null && currentWaterLevel !== undefined ? currentWaterLevel.toFixed(1) + '%' : 'N/A' }}
                      </div>
                      <small class="text-muted">Water Level</small>
                    </div>
                  </div>
                </div>
                <div class="col-6">
                  <div class="ec-level-display">
                    <i class="fas fa-tachometer-alt me-3"></i>
                    <div>
                      <div class="ec-value">{{ formattedEC }}</div>
                      <small class="text-muted">Current EC Level</small>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Target EC & Tolerance Settings -->
              <div class="row g-3 mb-3">
                <div class="col-6">
                  <label class="form-label">Target EC (mS/cm)</label>
                  <div class="target-ec-control">
                    <button class="ec-btn minus" @click="decrementTargetEC" :disabled="targetECValue <= 0.1">-</button>
                    <input type="number" class="ec-input" v-model.number="targetECValue" min="0.1" max="5.0" step="0.1">
                    <button class="ec-btn plus" @click="incrementTargetEC" :disabled="targetECValue >= 5.0">+</button>
                  </div>
                  <small class="form-text text-muted">
                    System will add nutrients until this EC is reached
                  </small>
                </div>
                
                <div class="col-6">
                  <label class="form-label">EC Tolerance (±)</label>
                  <div class="target-ec-control">
                    <button class="ec-btn minus" @click="decrementTolerance" :disabled="tolerance <= 0.05">-</button>
                    <input type="number" class="ec-input" v-model.number="tolerance" min="0.05" max="0.5" step="0.05">
                    <button class="ec-btn plus" @click="incrementTolerance" :disabled="tolerance >= 0.5">+</button>
                  </div>
                  <small class="form-text text-muted">
                    Auto-dosing stops when within this range of target
                  </small>
                </div>
              </div>

              <!-- Dose Settings -->
              <div class="card mb-3">
                <div class="card-header">
                  <h6 class="mb-0 text-white"><i class="fas fa-cogs me-2 "></i>Auto-Dosing Settings</h6>
                </div>
                <div class="card-body">
                  <div class="row g-3">
                    <!-- Incremental Dose Amount -->
                    <div class="col-6">
                      <label class="form-label">Dose Amount (mL)</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementDoseAmount" :disabled="incrementalDoseAmount <= 1">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="incrementalDoseAmount" min="1" max="50">
                        <button class="input-group-text" @click="incrementDoseAmount" :disabled="incrementalDoseAmount >= 50">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Amount to dispense in each dosing cycle
                      </small>
                    </div>
                    
                    <!-- Max Cycles -->
                    <div class="col-6">
                      <label class="form-label">Maximum Cycles</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementMaxCycles" :disabled="maxCycles <= 5">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="maxCycles" min="5" max="50">
                        <button class="input-group-text" @click="incrementMaxCycles" :disabled="maxCycles >= 50">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Maximum number of dosing cycles to prevent overdosing
                      </small>
                    </div>
                    
                    <!-- Mixing Time -->
                    <div class="col-6">
                      <label class="form-label">Mixing Time (seconds)</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementMixingTime" :disabled="mixingTime <= 30">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="mixingTime" min="30" max="600" step="30">
                        <button class="input-group-text" @click="incrementMixingTime" :disabled="mixingTime >= 600">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Time to mix after each dose (30-600 seconds)
                      </small>
                    </div>
                    
                    <!-- Fertilizer Delay -->
                    <div class="col-6">
                      <label class="form-label">Fertilizer Delay (seconds)</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementFertilizerDelay" :disabled="fertilizerDelay <= 1">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="fertilizerDelay" min="1" max="30">
                        <button class="input-group-text" @click="incrementFertilizerDelay" :disabled="fertilizerDelay >= 30">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Delay between each fertilizer (1-30 seconds)
                      </small>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Process Explanation -->
              <div class="alert alert-info mb-3">
                <div class="d-flex">
                  <i class="fas fa-info-circle mt-1 me-2 fa-lg"></i>
                  <div>
                    <strong>How Auto-Dosing Works:</strong>
                    <ol class="mb-0 mt-1">
                      <li>System will dispense <strong>{{ incrementalDoseAmount }}mL</strong> of each selected fertilizer</li>
                      <li>Wait <strong>{{ fertilizerDelay }}s</strong> between each fertilizer</li>
                      <li>Wait <strong>{{ mixingTime }}s</strong> for nutrients to mix thoroughly</li>
                      <li>Check if EC reached target (within ±{{ tolerance }})</li>
                      <li>If target not reached, repeat (max {{ maxCycles }} cycles)</li>
                    </ol>
                  </div>
                </div>
              </div>

              <!-- Fertilizer Selection -->
              <h6 class="fertilizer-section-title mt-4">
                <i class="fas fa-flask me-2"></i>
                Select Fertilizers to Use
              </h6>
              
              <!-- Auto-dosing requirements validation -->
              <div class="auto-dosing-requirements mb-3">
                <div v-if="currentEC === null || currentEC === undefined || Number(currentEC) <= 0" 
                      class="alert alert-warning">
                  <div class="d-flex align-items-center">
                    <i class="fas fa-exclamation-triangle me-2"></i>
                    <div>
                      <strong>EC Sensor Required</strong>
                      <div class="mt-1">
                        <small>Auto-dosing requires a working EC sensor. Current EC: {{ formattedEC }}</small>
                      </div>
                    </div>
                  </div>
                </div>

                <div v-if="ecValidationWarning" class="alert alert-danger">
                  <div class="d-flex align-items-center">
                    <i class="fas fa-exclamation-circle me-2"></i>
                    <div>
                      <strong>Invalid EC Target</strong>
                      <div class="mt-1">
                        <small>{{ ecValidationWarning }}</small>
                      </div>
                    </div>
                  </div>
                </div>
                
                <div v-if="!fertilizerPumps.some(pump => pump.selectedAuto)" class="alert alert-warning">
                  <div class="d-flex align-items-center">
                    <i class="fas fa-exclamation-triangle me-2"></i>
                    <div>
                      <strong>Fertilizer Selection Required</strong>
                      <div class="mt-1">
                        <small>Please select at least one fertilizer for auto-dosing.</small>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              
              <!-- Fertilizer Grid -->
              <div class="fertilizer-grid auto-grid">
                <div v-for="pump in fertilizerPumps" :key="pump.id" class="fertilizer-item"
                  :class="{ 'selected': pump.selectedAuto }">
                  <div class="fertilizer-header" @click="pump.selectedAuto = !pump.selectedAuto">
                    <div class="fertilizer-icon">
                      <i class="fas fa-vial"></i>
                    </div>
                    <div class="fertilizer-type">
                      {{ pump.nutrientType || `Fertilizer ${pump.name.slice(-1)}` }}
                    </div>
                    <div class="fertilizer-toggle">
                      <div class="toggle-switch">
                        <input type="checkbox" :id="`auto-${pump.id}`" v-model="pump.selectedAuto">
                        <span class="toggle-slider"></span>
                      </div>
                    </div>
                  </div>
                  <div v-if="pump.selectedAuto" class="fertilizer-details">
                    <div class="auto-dose-info">
                      <i class="fas fa-info-circle me-2"></i>
                      <span>Will dispense {{ incrementalDoseAmount }}mL per cycle</span>
                      <div class="estimated-time">
                        <i class="fas fa-clock me-2"></i>
                        <span>Estimated Time: {{ calculateDispenseTime(pump, incrementalDoseAmount) }}</span>
                      </div>
                      <div class="flow-rate-info mt-2">
                        <i class="fas fa-tachometer-alt me-2"></i>
                        <span>Flow Rate: {{ Number(pump.flowRate).toFixed(1) }} mL/min</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- pH Stabilizer Mode Content -->
            <div v-else-if="fertilizerMode === 'ph-stabilizer'">
              <!-- pH Stabilizer Status Display -->
              <div v-if="phStabilizerActive" class="auto-dosing-status mb-3">
                <div class="d-flex justify-content-between align-items-center mb-2 auto-dosing-status-header">
                  <h6 class="status-title mb-0">
                    <i class="fas fa-vial me-2"></i>pH Stabilizer Status
                  </h6>
                  <span v-if="phStabilizerStatus" class="status-indicator ms-2">
                    <span class="status-badge" :class="getPhStabilizerStatusClass()">
                      {{ getPhStabilizerStatusText() }}
                    </span>
                  </span>
                </div>
                
                <div class="progress" style="height: 10px; margin-top: 1rem;">
                  <div class="progress-bar bg-success progress-bar-striped progress-bar-animated"
                    :style="{ width: `${(phCurrentCycle / phTotalCycles) * 100}%` }"></div>
                </div>

                <div class="d-flex justify-content-between mt-2">
                  <div>
                    <i class="fas fa-tachometer-alt me-1"></i>
                    <span>Current pH: {{ formattedPH }}</span>
                    <span class="mx-2">→</span>
                    <span>Target: {{ targetPHValue }} pH</span>
                    <span v-if="phGap !== null" class="ms-2" :class="{
                      'text-danger': Math.abs(phGap) > 0.5,
                      'text-success': Math.abs(phGap) <= phTolerance,
                      'text-warning': Math.abs(phGap) > phTolerance && Math.abs(phGap) <= 0.5
                    }">
                      ({{ phGap > 0 ? '+' : '' }}{{ phGap.toFixed(1) }})
                    </span>
                  </div>
                  <div>
                    <span>Cycle {{ phCurrentCycle }} of {{ phTotalCycles }}</span>
                  </div>
                </div>

                <!-- pH Stabilizer Timer Container -->
                <div class="auto-status-details mt-3">
                  <!-- Dispensing Status -->
                  <div v-if="phDispensing" class="alert alert-warning py-2 mb-2">
                    <div class="d-flex justify-content-between align-items-center">
                      <div>
                        <i class="fas fa-flask me-2"></i>
                        <span>Dispensing pH solution...</span>
                      </div>
                    </div>
                  </div>

                  <!-- Mixing Status -->
                  <div v-if="phMixing && phMixingCountdown > 0" class="alert alert-info py-2 mb-2">
                    <div class="d-flex justify-content-between align-items-center">
                      <div>
                        <i class="fas fa-sync-alt me-2 fa-spin"></i>
                        <span>Mixing solution...</span>
                      </div>
                      <div class="countdown-timer">
                        <i class="fas fa-clock me-1"></i>
                        <span>{{ formatTime(phMixingCountdown) }}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Emergency Stop Button -->
                <div class="emergency-controls mt-2">
                  <div class="emergency-buttons">
                    <button class="btn btn-sm btn-danger" @click="stopPHStabilizer">
                      <i class="fas fa-stop-circle"></i>
                      Stop pH Stabilizer
                    </button>
                  </div>
                </div>
              </div>

              <!-- Current pH Display -->
              <div class="row mb-3">
                <div class="col-6">
                  <div class="water-level-display">
                    <i class="fas fa-tint me-3"></i>
                    <div>
                      <div class="water-volume">
                        {{ currentWaterLevel !== null && currentWaterLevel !== undefined ? currentWaterLevel.toFixed(1) + '%' : 'N/A' }}
                      </div>
                      <small class="text-muted">Water Level</small>
                    </div>
                  </div>
                </div>
                <div class="col-6">
                  <div class="ec-level-display">
                    <i class="fas fa-vial me-3"></i>
                    <div>
                      <div class="ec-value">{{ formattedPH }}</div>
                      <small class="text-muted">Current pH Level</small>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Target pH & Tolerance Settings -->
              <div class="row g-3 mb-3">
                <div class="col-6">
                  <label class="form-label">Target pH</label>
                  <div class="target-ec-control">
                    <button class="ec-btn minus" @click="decrementTargetPH" :disabled="targetPHValue <= 5.0">-</button>
                    <input type="number" class="ec-input" v-model.number="targetPHValue" min="5.0" max="8.5" step="0.1">
                    <button class="ec-btn plus" @click="incrementTargetPH" :disabled="targetPHValue >= 8.5">+</button>
                  </div>
                  <small class="form-text text-muted">
                    System will adjust pH until this level is reached
                  </small>
                </div>
                
                <div class="col-6">
                  <label class="form-label">pH Tolerance (±)</label>
                  <div class="target-ec-control">
                    <button class="ec-btn minus" @click="decrementPHTolerance" :disabled="phTolerance <= 0.1">-</button>
                    <input type="number" class="ec-input" v-model.number="phTolerance" min="0.1" max="0.5" step="0.1">
                    <button class="ec-btn plus" @click="incrementPHTolerance" :disabled="phTolerance >= 0.5">+</button>
                  </div>
                  <small class="form-text text-muted">
                    pH stabilization stops when within this range of target
                  </small>
                </div>
              </div>

              <!-- pH Stabilizer Settings -->
              <div class="card mb-3">
                <div class="card-header">
                  <h6 class="mb-0 text-white"><i class="fas fa-vial me-2 "></i>pH Stabilizer Settings</h6>
                </div>
                <div class="card-body">
                  <div class="row g-3">
                    <!-- Dose Amount -->
                    <div class="col-6">
                      <label class="form-label">Dose Amount (mL)</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementPHDoseAmount" :disabled="phDoseAmount <= 1">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="phDoseAmount" min="1" max="50">
                        <button class="input-group-text" @click="incrementPHDoseAmount" :disabled="phDoseAmount >= 50">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Amount to dispense in each dosing cycle
                      </small>
                    </div>
                    
                    <!-- Max Cycles -->
                    <div class="col-6">
                      <label class="form-label">Maximum Cycles</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementPHMaxCycles" :disabled="phMaxCycles <= 5">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="phMaxCycles" min="5" max="50">
                        <button class="input-group-text" @click="incrementPHMaxCycles" :disabled="phMaxCycles >= 50">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Maximum number of dosing cycles to prevent overdosing
                      </small>
                    </div>
                    
                    <!-- Mixing Time -->
                    <div class="col-12">
                      <label class="form-label">Mixing Time (seconds)</label>
                      <div class="input-group">
                        <button class="input-group-text" @click="decrementPHMixingTime" :disabled="phMixingTime <= 30">
                          <i class="fas fa-minus"></i>
                        </button>
                        <input type="number" class="form-control" v-model.number="phMixingTime" min="30" max="600" step="30">
                        <button class="input-group-text" @click="incrementPHMixingTime" :disabled="phMixingTime >= 600">
                          <i class="fas fa-plus"></i>
                        </button>
                      </div>
                      <small class="form-text text-muted">
                        Time to mix after each dose (30-600 seconds)
                      </small>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Process Explanation -->
              <div class="alert alert-info mb-3">
                <div class="d-flex">
                  <i class="fas fa-info-circle mt-1 me-2 fa-lg"></i>
                  <div>
                    <strong>How pH Stabilizer Works:</strong>
                    <ol class="mb-0 mt-1">
                      <li>System will dispense <strong>{{ phDoseAmount }}mL</strong> of selected pH adjuster</li>
                      <li>Wait <strong>{{ phMixingTime }}s</strong> for solution to mix thoroughly</li>
                      <li>Check if pH reached target (within ±{{ phTolerance }})</li>
                      <li>If target not reached, repeat (max {{ phMaxCycles }} cycles)</li>
                    </ol>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" @click="closeCombinedFertilizerModal"
            :disabled="isDispensingFertilizers || isSubmitting">
            <i class="fas fa-times me-2"></i>Cancel
          </button>
          <button type="button" class="btn btn-success" 
            :disabled="!isFormValid || isDispensingFertilizers || isSubmitting || isLoading"
            @click="startFertilizerDispensing">
            <i v-if="isSubmitting" class="fas fa-spinner fa-spin me-2"></i>
            <i v-else-if="isDispensingFertilizers" class="fas fa-spinner fa-spin me-2"></i>
            <i v-else class="fas fa-flask me-2"></i>
            <span v-if="isSubmitting">
              {{ fertilizerMode === 'manual' ? 'Starting Dispensing...' : 
                 fertilizerMode === 'auto' ? 'Starting Auto-Dosing...' : 'Starting pH Stabilizer...' }}
            </span>
            <span v-else-if="isDispensingFertilizers">
              Processing...
            </span>
            <span v-else>
              {{ fertilizerMode === 'manual' ? 'Start Dispensing' : 
                 fertilizerMode === 'auto' ? 'Start Auto-Dosing' : 'Start pH Stabilizer' }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { Modal } from 'bootstrap'
import axios from 'axios'
import { addSensorUpdateListener, removeSensorUpdateListener, addFertilizerProgressListener, removeFertilizerProgressListener } from '../../services/websocket.js'

const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000'

// Props
const props = defineProps({
  fertilizerPumps: { type: Array, default: () => [] },
  isDispensingFertilizers: { type: Boolean, default: false },
  autoDosingActive: { type: Boolean, default: false },
  currentDispensingStep: { type: Number, default: 0 },
  totalDispensingSteps: { type: Number, default: 0 },
  dispensingTimerId: { type: [Number, null], default: null },
  autoDosingStatus: { type: String, default: null },
  autoDosingProgress: { type: Number, default: 0 },
  targetEC: { type: Number, default: 1.5 },
  currentEC: { type: [Number, null], default: null },
  currentWaterLevel: { type: Number, default: 0 }, // Water level percentage - no fallback value
  nextCheckCountdown: { type: Number, default: 0 },
  delayCountdown: { type: Number, default: 0 },
  mixingCountdown: { type: Number, default: 0 },
  currentAutoStep: { type: Number, default: 0 },
  totalAutoSteps: { type: Number, default: 0 }
})
const autoDosingStatusLocal = ref(props.autoDosingStatus)
const mixingCountdownLocal = ref(props.mixingCountdown)
const autoDosingActiveLocal = ref(props.autoDosingActive)

// Emits
const emit = defineEmits([
  'close-modal',
  'start-dispensing',
  'emergency-stop',
  'stop-auto-dosing'
])

// State variables
const localCurrentEC = ref(props.currentEC)
const fertilizerMode = ref('manual')
const modalRef = ref(null)
const isLoading = ref(true)
const isSubmitting = ref(false)
const dispensingCountdown = ref(0)
const isDispensingFertilizers = ref(props.isDispensingFertilizers)

// Timing controls
const dispensingDelayHours = ref(0)
const dispensingDelayMinutes = ref(0)
const dispensingDelaySeconds = ref(1)

// Auto-dosing settings
const targetECValue = ref(props.targetEC)
const incrementalDoseAmount = ref(5)
const maxCycles = ref(20)
const mixingTime = ref(300)
const tolerance = ref(0.1)
const fertilizerDelay = ref(5)

// pH stabilizer settings
const targetPHValue = ref(6.5)
const phDoseAmount = ref(5)
const phMaxCycles = ref(20)
const phMixingTime = ref(300)
const phTolerance = ref(0.2)
const localCurrentPH = ref(null)
const phPumps = ref([])

// pH stabilizer status
const phStabilizerActive = ref(false)
const phStabilizerStatus = ref(null)
const phStabilizerProgress = ref(0)
const phCurrentCycle = ref(0)
const phTotalCycles = ref(0)
const phDispensing = ref(false)
const phMixing = ref(false)
const phMixingCountdown = ref(0)
const phTimeRemaining = ref(0)

// Auto-dosing status variables
const isAutoDosingActive = ref(props.autoDosingActive)
const autoDosingStatus = ref(props.autoDosingStatus)
const autoDosingProgress = ref(props.autoDosingProgress)
const currentCycle = ref(0)
const totalCycles = ref(0)
const timeRemaining = ref(0)

// System status computed properties
const anySystemActive = computed(() => {
  return autoDosingActiveLocal.value || isDispensingFertilizers.value || phStabilizerActive.value
})

const isManualDisabled = computed(() => {
  return autoDosingActiveLocal.value || phStabilizerActive.value
})

const isAutoDisabled = computed(() => {
  return (isDispensingFertilizers.value && !autoDosingActiveLocal.value) || phStabilizerActive.value
})

const isPhStabilizerDisabled = computed(() => {
  return autoDosingActiveLocal.value || isDispensingFertilizers.value
})

// Computed properties
const isFormValid = computed(() => {
  if (isLoading.value || isSubmitting.value) return false
  
  if (fertilizerMode.value === 'manual') {
    return props.fertilizerPumps.some(pump => pump.selected && pump.amount > 0)
  } else if (fertilizerMode.value === 'auto') {
    const hasFertilizerSelected = props.fertilizerPumps.some(pump => pump.selectedAuto)
    const hasValidTargetEC = targetECValue.value > 0
    const ecToUse = localCurrentEC.value !== null ? localCurrentEC.value : props.currentEC
    const hasValidCurrentEC = ecToUse !== null && ecToUse !== undefined && Number(ecToUse) > 0
    const currentECValue = hasValidCurrentEC ? (Number(ecToUse) > 100 ? Number(ecToUse) / 1000 : Number(ecToUse)) : 0
    const targetECIsHigher = targetECValue.value > currentECValue
    
    return hasFertilizerSelected && hasValidTargetEC && hasValidCurrentEC && targetECIsHigher
  } else if (fertilizerMode.value === 'ph-stabilizer') {
    // For pH stabilizer, we don't need manual pump selection - the system will choose the appropriate pump
    const hasValidTargetPH = targetPHValue.value >= 5.0 && targetPHValue.value <= 8.5
    const hasValidCurrentPH = localCurrentPH.value !== null && localCurrentPH.value !== undefined && Number(localCurrentPH.value) > 0
    const currentPHValue = hasValidCurrentPH ? Number(localCurrentPH.value) : 0
    const targetPHInRange = Math.abs(targetPHValue.value - currentPHValue) > phTolerance.value
    
    return hasValidTargetPH && hasValidCurrentPH && targetPHInRange
  }
  return false
})

const selectedFertilizerCount = computed(() =>
  props.fertilizerPumps.filter(pump => pump.selected).length
)

const formattedEC = computed(() => {
  const ecToUse = localCurrentEC.value !== null ? localCurrentEC.value : props.currentEC
  if (ecToUse === null || ecToUse === undefined) return 'N/A'
  let ecValue = Number(ecToUse)
  if (ecValue > 100) ecValue = ecValue / 1000
  return ecValue.toFixed(2) + ' mS/cm'
})


watch(() => props.autoDosingStatus, (val) => {
  autoDosingStatusLocal.value = val
})
watch(() => props.mixingCountdown, (val) => {
  mixingCountdownLocal.value = val
})
watch(() => props.autoDosingActive, (val) => {
  autoDosingActiveLocal.value = val
})


const ecValidationWarning = computed(() => {
  const ecToUse = localCurrentEC.value !== null ? localCurrentEC.value : props.currentEC
  if (ecToUse === null || targetECValue.value === null) return null
  
  let current = Number(ecToUse)
  const target = Number(targetECValue.value)
  if (current > 100) current = current / 1000
  
  if (target <= current) {
    return `Target EC (${target.toFixed(2)}) must be higher than current EC (${current.toFixed(2)})`
  }
  return null
})

const ecGap = computed(() => {
  const ecToUse = localCurrentEC.value !== null ? localCurrentEC.value : props.currentEC
  if (ecToUse === null || targetECValue.value === null) return null
  let current = Number(ecToUse)
  const target = Number(targetECValue.value)
  if (current > 100) current = current / 1000
  return target - current
})

const autoDosingStatusClass = computed(() => {
  switch (autoDosingStatusLocal.value) {
    case 'waiting': return 'status-waiting'
    case 'checking': return 'status-checking'
    case 'dispensing': return 'status-dispensing'
    case 'delay': return 'status-delay'
    case 'mixing': return 'status-mixing'
    default: return ''
  }
})

const autoDosingStatusText = computed(() => {
  if (mixingCountdownLocal.value > 0) return 'Mixing'
  if (autoDosingStatusLocal.value === 'mixing') return 'Mixing'
  if (autoDosingStatusLocal.value === 'dispensing') return 'Dispensing'
  if (autoDosingStatusLocal.value === 'delay') return 'Delay'
  if (autoDosingStatusLocal.value === 'checking') return 'Checking EC'
  if (!autoDosingActiveLocal.value) return 'Inactive'
  if (autoDosingStatusLocal.value === 'waiting') return 'Monitoring'
  return 'Inactive'
})

// pH computed properties
const formattedPH = computed(() => {
  if (localCurrentPH.value === null || localCurrentPH.value === undefined) return 'N/A'
  let phValue = Number(localCurrentPH.value)
  return phValue.toFixed(2) + ' pH'
})

const currentPH = computed(() => {
  return localCurrentPH.value !== null ? localCurrentPH.value : null
})

const phValidationWarning = computed(() => {
  if (localCurrentPH.value === null || targetPHValue.value === null) return null
  
  const current = Number(localCurrentPH.value)
  const target = Number(targetPHValue.value)
  
  if (Math.abs(target - current) <= phTolerance.value) {
    return `pH is already within tolerance range (${current.toFixed(2)} ± ${phTolerance.value})`
  }
  return null
})

const phGap = computed(() => {
  if (localCurrentPH.value === null || targetPHValue.value === null) return null
  const current = Number(localCurrentPH.value)
  const target = Number(targetPHValue.value)
  return target - current
})

// pH stabilizer status computed properties
const getPhStabilizerStatusClass = () => {
  if (!phStabilizerStatus.value) return 'status-waiting'
  
  switch (phStabilizerStatus.value) {
    case 'dispensing': return 'status-dispensing'
    case 'mixing': return 'status-mixing'
    case 'waiting': return 'status-waiting'
    case 'checking': return 'status-checking'
    default: return 'status-waiting'
  }
}

const getPhStabilizerStatusText = () => {
  if (!phStabilizerStatus.value) return 'Active'
  
  switch (phStabilizerStatus.value) {
    case 'dispensing': return 'Dispensing'
    case 'mixing': return 'Mixing'
    case 'waiting': return 'Waiting'
    case 'checking': return 'Checking pH'
    default: return 'Active'
  }
}

// WebSocket sensor update handler for real-time EC and pH updates
const handleSensorUpdate = (data) => {
  if (data.ec && data.ec.value !== undefined) {
    localCurrentEC.value = data.ec.value
  }
  if (data.ph && data.ph.value !== undefined) {
    localCurrentPH.value = data.ph.value
  }
}

// Handle fertilizer progress updates (includes pH stabilizer)
const handleFertilizerProgress = (data) => {
  // Update auto-dosing status
  if (data.autoDosingActive !== undefined) {
    isAutoDosingActive.value = data.autoDosingActive
  }
  if (data.autoDosingStatus) {
    autoDosingStatus.value = data.autoDosingStatus
  }
  if (data.currentCycle !== undefined) {
    currentCycle.value = data.currentCycle
  }
  if (data.maxCycles !== undefined) {
    totalCycles.value = data.maxCycles
  }
  if (data.progress !== undefined) {
    autoDosingProgress.value = data.progress
  }
  if (data.timeRemaining !== undefined) {
    timeRemaining.value = data.timeRemaining
  }
  
  // Update pH stabilizer status
  if (data.phStabilizerActive !== undefined) {
    phStabilizerActive.value = data.phStabilizerActive
  }
  if (data.phStabilizerStatus) {
    phStabilizerStatus.value = data.phStabilizerStatus
  }
  if (data.phCurrentCycle !== undefined) {
    phCurrentCycle.value = data.phCurrentCycle
  }
  if (data.phMaxCycles !== undefined) {
    phTotalCycles.value = data.phMaxCycles
  }
  if (data.phProgress !== undefined) {
    phStabilizerProgress.value = data.phProgress
  }
  if (data.phTimeRemaining !== undefined) {
    phTimeRemaining.value = data.phTimeRemaining
  }
}

// Methods for settings adjustment
const incrementDoseAmount = () => {
  if (incrementalDoseAmount.value < 50) incrementalDoseAmount.value++
}

const decrementDoseAmount = () => {
  if (incrementalDoseAmount.value > 1) incrementalDoseAmount.value--
}

const incrementMaxCycles = () => {
  if (maxCycles.value < 50) maxCycles.value++
}

const decrementMaxCycles = () => {
  if (maxCycles.value > 5) maxCycles.value--
}

const incrementMixingTime = () => {
  if (mixingTime.value < 600) mixingTime.value += 30
}

const decrementMixingTime = () => {
  if (mixingTime.value > 30) mixingTime.value -= 30
}

const incrementFertilizerDelay = () => {
  if (fertilizerDelay.value < 30) fertilizerDelay.value++
}

const decrementFertilizerDelay = () => {
  if (fertilizerDelay.value > 1) fertilizerDelay.value--
}

const incrementTargetEC = () => {
  if (targetECValue.value < 5.0) {
    targetECValue.value = Math.round((targetECValue.value + 0.1) * 10) / 10
  }
}

const decrementTargetEC = () => {
  if (targetECValue.value > 0.1) {
    targetECValue.value = Math.round((targetECValue.value - 0.1) * 10) / 10
  }
}

const incrementTolerance = () => {
  if (tolerance.value < 0.5) {
    tolerance.value = Math.round((tolerance.value + 0.05) * 100) / 100
  }
}

const decrementTolerance = () => {
  if (tolerance.value > 0.05) {
    tolerance.value = Math.round((tolerance.value - 0.05) * 100) / 100
  }
}

const incrementDose = (pump) => {
  if (pump.amount < 100) pump.amount++
}

const decrementDose = (pump) => {
  if (pump.amount > 1) pump.amount--
}

// pH stabilizer control methods
const incrementTargetPH = () => {
  if (targetPHValue.value < 8.5) {
    targetPHValue.value = Math.round((targetPHValue.value + 0.1) * 10) / 10
  }
}

const decrementTargetPH = () => {
  if (targetPHValue.value > 5.0) {
    targetPHValue.value = Math.round((targetPHValue.value - 0.1) * 10) / 10
  }
}

const incrementPHTolerance = () => {
  if (phTolerance.value < 0.5) {
    phTolerance.value = Math.round((phTolerance.value + 0.1) * 10) / 10
  }
}

const decrementPHTolerance = () => {
  if (phTolerance.value > 0.1) {
    phTolerance.value = Math.round((phTolerance.value - 0.1) * 10) / 10
  }
}

const incrementPHDoseAmount = () => {
  if (phDoseAmount.value < 50) phDoseAmount.value++
}

const decrementPHDoseAmount = () => {
  if (phDoseAmount.value > 1) phDoseAmount.value--
}

const incrementPHMaxCycles = () => {
  if (phMaxCycles.value < 50) phMaxCycles.value++
}

const decrementPHMaxCycles = () => {
  if (phMaxCycles.value > 5) phMaxCycles.value--
}

const incrementPHMixingTime = () => {
  if (phMixingTime.value < 600) phMixingTime.value += 30
}

const decrementPHMixingTime = () => {
  if (phMixingTime.value > 30) phMixingTime.value -= 30
}

// Modal management
const openModal = async (initialMode = 'manual') => {
  const modalElement = document.getElementById('combinedFertilizerModal')
  if (modalElement) {
    modalRef.value = new Modal(modalElement)
    modalRef.value.show()
    
    // Set the initial tab based on the current system state
    fertilizerMode.value = initialMode
    
    isLoading.value = true
    
    try {
      // Simulate loading time for initialization
      await new Promise(resolve => setTimeout(resolve, 800))
      
      // Initialize fertilizer pump states if needed
      if (props.fertilizerPumps && props.fertilizerPumps.length > 0) {
        props.fertilizerPumps.forEach(pump => {
          if (!pump.priority) pump.priority = 'medium'
          if (pump.selected === undefined) pump.selected = false
          if (pump.selectedAuto === undefined) pump.selectedAuto = true
          if (!pump.amount) pump.amount = 5
        })
      }
      
      // Initialize pH pumps (simulate pH Down and pH Up pumps)
      phPumps.value = [
        {
          id: 'ph-down',
          name: 'pH Down Pump',
          type: 'ph-pump',
          flowRate: 60,
          selectedPH: false
        },
        {
          id: 'ph-up',
          name: 'pH Up Pump',
          type: 'ph-pump',
          flowRate: 60,
          selectedPH: false
        }
      ]
      
      // Update local EC and pH if available
      if (props.currentEC !== null && props.currentEC !== undefined) {
        localCurrentEC.value = props.currentEC
      }
      
      // Setup WebSocket listeners for real-time updates
      addSensorUpdateListener(handleSensorUpdate)
      addFertilizerProgressListener(handleFertilizerProgress)
    } finally {
      isLoading.value = false
    }
  }
}

const closeCombinedFertilizerModal = () => {
  // Remove WebSocket listeners
  removeSensorUpdateListener(handleSensorUpdate)
  removeFertilizerProgressListener(handleFertilizerProgress)
  
  if (modalRef.value) modalRef.value.hide()
  emit('close-modal')
}

// Primary action methods
const startFertilizerDispensing = async () => {
  if (isSubmitting.value) return
  
  isSubmitting.value = true
  
  try {
    // Handle pH Stabilizer mode
    if (fertilizerMode.value === 'ph-stabilizer') {
      const phConfig = {
        targetPH: targetPHValue.value,
        tolerance: phTolerance.value,
        doseAmount: phDoseAmount.value,
        mixingTime: phMixingTime.value,
        maxCycles: phMaxCycles.value
      }
      
      const response = await axios.post(`${API_URL}/actuators/ph-stabilizer/start`, phConfig)
      
      if (response.data.success) {
        if (typeof window.showToast === 'function') {
          window.showToast('pH stabilization started successfully', 'success')
        }
        closeCombinedFertilizerModal()
      }
      return
    }
    
    // Handle fertilizer modes (manual/auto)
    const config = {
      mode: fertilizerMode.value,
      fertilizers: props.fertilizerPumps.filter(p => 
        fertilizerMode.value === 'manual' ? p.selected : p.selectedAuto
      ).map(p => ({
        id: p.id,
        name: p.name,
        amount: fertilizerMode.value === 'manual' ? p.amount : null,
        priority: p.priority || 'medium',
        flowRate: p.flowRate || 60
      })),
      delay: {
        hours: dispensingDelayHours.value,
        minutes: dispensingDelayMinutes.value,
        seconds: dispensingDelaySeconds.value
      }
    }

    if (fertilizerMode.value === 'auto') {
      config.targetEC = targetECValue.value
      config.currentEC = localCurrentEC.value !== null ? localCurrentEC.value : props.currentEC
      config.waterLevel = props.currentWaterLevel // Use water level percentage instead of volume
      config.fertilizerDelay = fertilizerDelay.value
      
      config.settings = {
        mixingTime: mixingTime.value,
        incrementalDoseAmount: incrementalDoseAmount.value,
        maxCycles: maxCycles.value,
        ecTolerance: tolerance.value,
        fertilizerDelay: fertilizerDelay.value
      }
      
      config.mixingTime = mixingTime.value
      config.incrementalDoseAmount = incrementalDoseAmount.value
      config.maxCycles = maxCycles.value
      config.tolerance = tolerance.value
    } else {
      const totalDelaySeconds = (dispensingDelayHours.value * 3600) + 
                              (dispensingDelayMinutes.value * 60) + 
                              dispensingDelaySeconds.value
      config.dispensingDelay = totalDelaySeconds
    }

    emit('start-dispensing', config)
  } catch (error) {
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to start dispensing: ' + error.message, 'error')
    }
  } finally {
    isSubmitting.value = false
  }
}

const emergencyStopDispensing = async () => {
  try {
    await axios.post(`${API_URL}/actuators/fertilizer/combined/stop`)
    emit('emergency-stop')
    if (typeof window.showToast === 'function') {
      window.showToast('Emergency stop activated', 'warning')
    }
  } catch (error) {
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to stop dispensing: ' + error.message, 'error')
    }
  }
}

const stopAutoDosing = async () => {
  try {
    await axios.post(`${API_URL}/actuators/fertilizer/auto-dose/stop`)
    emit('stop-auto-dosing')
    if (typeof window.showToast === 'function') {
      window.showToast('Auto-dosing stopped successfully', 'success')
    }
  } catch (error) {
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to stop auto-dosing: ' + error.message, 'error')
    }
  }
}

const stopPHStabilizer = async () => {
  try {
    await axios.post(`${API_URL}/actuators/ph-stabilizer/stop`)
    if (typeof window.showToast === 'function') {
      window.showToast('pH stabilizer stopped successfully', 'success')
    }
  } catch (error) {
    if (typeof window.showToast === 'function') {
      window.showToast('Failed to stop pH stabilizer: ' + error.message, 'error')
    }
  }
}

// Helper methods
const getDispenseSequence = (pump) => {
  if (!pump.selected) return ''
  const selectedPumps = props.fertilizerPumps.filter(p => p.selected)
  const index = selectedPumps.findIndex(p => p.id === pump.id)
  return index > -1 ? `#${index + 1}` : ''
}

const formatDelayDisplay = () => {
  let parts = []
  if (dispensingDelayHours.value > 0) parts.push(`${dispensingDelayHours.value}h`)
  if (dispensingDelayMinutes.value > 0) parts.push(`${dispensingDelayMinutes.value}m`)
  if (dispensingDelaySeconds.value > 0 || parts.length === 0) parts.push(`${dispensingDelaySeconds.value}s`)
  return parts.join(' ')
}

const formatDispensingTimer = () => {
  if (dispensingCountdown.value > 0) {
    const mins = Math.floor(dispensingCountdown.value / 60)
    const secs = dispensingCountdown.value % 60
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }
  return 'Starting...'
}

const formatVolume = (volume) => {
  if (volume === null || volume === undefined) return 'N/A'
  if (volume < 1) return `${(volume * 1000).toFixed(0)} mL`
  return `${volume.toFixed(1)} L`
}

const formatTime = (seconds) => {
  if (!seconds) return '00:00:00'
  const wholeSeconds = Math.floor(seconds)
  const hrs = Math.floor(wholeSeconds / 3600)
  const mins = Math.floor((wholeSeconds % 3600) / 60)
  const secs = wholeSeconds % 60
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

const calculateDispenseTime = (pump, amount) => {
  if (!pump.flowRate || pump.flowRate <= 0) return "unknown"
  const flowRatePerSecond = pump.flowRate / 60
  const timeSeconds = Math.max(3, amount / flowRatePerSecond)
  
  if (timeSeconds < 60) {
    return `~${Math.ceil(timeSeconds)}s`
  } else {
    const minutes = Math.floor(timeSeconds / 60)
    const seconds = Math.ceil(timeSeconds % 60)
    return `~${minutes}m ${seconds}s`
  }
}

// Watchers
watch(() => props.targetEC, (newVal) => {
  targetECValue.value = newVal
})

watch(() => props.fertilizerPumps, (newPumps) => {
  newPumps.forEach(pump => {
    if (!pump.priority) pump.priority = 'medium'
    if (pump.selected === undefined) pump.selected = false
    if (pump.selectedAuto === undefined) pump.selectedAuto = true
    if (!pump.amount) pump.amount = 5
  })
}, { immediate: true })

watch(() => props.currentEC, (newVal) => {
  if (newVal !== null && newVal !== undefined) {
    localCurrentEC.value = newVal
  }
}, { immediate: true })

// Update EC from parent component
const updateCurrentEC = (newEC) => {
  if (newEC !== null && newEC !== undefined) {
    localCurrentEC.value = newEC
  }
}

// Setup WebSocket listener on component mount
onMounted(() => {
  addSensorUpdateListener(handleSensorUpdate)
  addFertilizerProgressListener(handleFertilizerProgress)
})

// Cleanup
onUnmounted(() => {
  // Remove WebSocket listeners
  removeSensorUpdateListener(handleSensorUpdate)
  removeFertilizerProgressListener(handleFertilizerProgress)
  
  if (modalRef.value) {
    try {
      modalRef.value.dispose()
    } catch (error) {
      console.error('Error disposing modal:', error)
    }
  }
})

// Expose methods for parent component
defineExpose({
  openModal,
  closeCombinedFertilizerModal,
  updateCurrentEC,
  isLoading,
  isSubmitting
})
</script>
<style scoped>
/* ======= MODAL COLOR THEME ======= */
:root {
  /* Light Mode - Forest/Mint Theme */
  --modal-card-header: linear-gradient(135deg, #52b788 0%, #40916c 100%);
  --modal-accent-color: #40916c;
  --modal-success-color: #52b788;
  --modal-btn-control-light: linear-gradient(135deg, #52b788 0%, #40916c 100%);
}

.modal-content {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
}

.modal-header {
  background: linear-gradient(135deg, #52b788 0%, #40916c 100%);
  color: white;
  border-bottom: 1px solid var(--border-color);
}

/* Dark mode overrides */
:deep(.dark-mode) {
  --modal-card-header-dark: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --modal-input-bg-dark: linear-gradient(135deg, #0077b6 0%, #0096c7 100%);
  --modal-text-color-dark: #caf0f8;
  --modal-text-muted-dark: #90e0ef;
}

:deep(.dark-mode) .modal-content {
  background: #162447;
  border-color: #2a2a4a;
}

:deep(.dark-mode) .modal-header {
  background: var(--modal-card-header-dark);
  border-bottom-color: #2a2a4a;
}

:deep(.dark-mode) .modal-body,
:deep(.dark-mode) .modal-footer {
  background: #162447;
  color: #e9ecef;
}

/* Loading overlay styles */
.modal-loading-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--card-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  z-index: 10;
  min-height: 400px;
}

.loading-spinner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  color: var(--text-color-secondary);
}

.loading-spinner i {
  font-size: 2.5rem;
  color: #52b788;
}

.loading-spinner span {
  font-weight: 500;
  font-size: 1rem;
  text-align: center;
}

/* Enhanced button states */
.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn .fa-spinner {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

/* Dark mode support for loading */
:deep(.dark-mode) .modal-loading-overlay {
  background: #162447;
}

:deep(.dark-mode) .loading-spinner i {
  color: #0077b6;
}

/* ======= FERTILIZER ITEMS ======= */
.fertilizer-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1rem;
  margin-bottom: 1rem;
}

@media (max-width: 768px) {
  .fertilizer-grid {
    gap: 0.5rem;
  }
}

.fertilizer-item {
  background: var(--card-bg);
  border: 2px solid var(--border-color);
  border-radius: 12px;
  padding: 1rem;
  transition: all 0.3s ease;
  cursor: pointer;
}

.fertilizer-item.selected {
  border-color: #52b788;
  background: rgba(82, 183, 136, 0.05);
}

.fertilizer-item.auto-mode {
  border: 2px dashed #40916c;
}

.fertilizer-item.auto-mode.selected {
  border-color: #40916c;
  border-style: solid;
  background: rgba(64, 145, 108, 0.05);
}

.fertilizer-header {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 0.5rem;
}

.fertilizer-icon {
  width: 40px;
  height: 40px;
  background: rgba(82, 183, 136, 0.1);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #52b788;
  font-size: 1.2rem;
  flex-shrink: 0;
}

.fertilizer-item.selected .fertilizer-icon {
  background: rgba(82, 183, 136, 0.2);
  color: #2d6e3e;
}

.fertilizer-item.auto-mode .fertilizer-icon {
  background: rgba(64, 145, 108, 0.1);
  color: #40916c;
}

.fertilizer-item.auto-mode.selected .fertilizer-icon {
  background: rgba(64, 145, 108, 0.2);
  color: #2d4a2a;
}

.fertilizer-type {
  flex: 1;
  font-weight: 600;
  color: var(--text-color);
}

.fertilizer-details {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-color);
}

.fertilizer-section-title {
  margin-bottom: 1rem;
  font-weight: 600;
  color: var(--text-color);
}

/* ======= DOSING CONTROLS ======= */
.dose-control label {
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 500;
  color: var(--text-color);
}

.dose-input-group {
  display: flex;
  align-items: center;
  width: 140px;
  height: 40px;
}

.dose-input {
  width: 60px;
  height: 40px;
  text-align: center;
  border: 1px solid var(--border-color);
  border-radius: 0;
  font-weight: 600;
  font-size: 1.1rem;
}

.dose-input:focus {
  outline: none;
  border-color: #52b788;
}

.dose-btn {
  width: 40px;
  height: 40px;
  background: var(--bg-muted, #f0f0f0);
  border: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  font-size: 1.4rem;
  cursor: pointer;
  user-select: none;
  transition: all 0.2s ease;
}

.dose-btn.minus {
  border-radius: 6px 0 0 6px;
  border-right: none;
}

.dose-btn.plus {
  border-radius: 0 6px 6px 0;
  border-left: none;
}

.dose-btn:hover {
  background: #52b788;
  color: white;
}

/* ======= TARGET EC CONTROLS ======= */
.target-ec-control {
  display: flex;
  align-items: center;
  height: 40px;
  max-width: 200px;
}

.ec-input {
  width: 80px;
  height: 40px;
  text-align: center;
  border: 1px solid var(--border-color);
  border-radius: 0;
  font-weight: 600;
  font-size: 1.1rem;
}

.ec-input:focus {
  outline: none;
  border-color: #40916c;
}

.ec-btn {
  width: 40px;
  height: 40px;
  background: var(--bg-muted, #f0f0f0);
  border: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  font-size: 1.4rem;
  cursor: pointer;
  user-select: none;
  transition: all 0.2s ease;
}

.ec-btn.minus {
  border-radius: 6px 0 0 6px;
  border-right: none;
}

.ec-btn.plus {
  border-radius: 0 6px 6px 0;
  border-left: none;
}

.ec-btn:hover:not(:disabled) {
  background: #40916c;
  color: white;
}

.ec-btn:disabled {
  background: var(--bg-muted);
  color: var(--text-muted);
  cursor: not-allowed;
  opacity: 0.5;
}

/* ======= TOGGLES & BADGES ======= */
.toggle-switch {
  position: relative;
  display: inline-block;
  width: 50px;
  height: 24px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--toggle-bg, #ccc);
  transition: .4s;
  border-radius: 24px;
}

.toggle-slider:before {
  position: absolute;
  content: "";
  height: 18px;
  width: 18px;
  left: 3px;
  bottom: 3px;
  background-color: white;
  transition: .4s;
  border-radius: 50%;
}

input:checked + .toggle-slider {
  background-color: #52b788;
}

input:checked + .toggle-slider:before {
  transform: translateX(26px);
}

.sequence-number {
  display: flex;
  justify-content: center;
  margin-top: 0.5rem;
}

.sequence-badge {
  background: #52b788;
  color: white;
  padding: 0.25rem 0.5rem;
  border-radius: 12px;
  font-size: 0.8rem;
  font-weight: 600;
}

/* ======= DISPLAYS & INDICATORS ======= */
.water-level-display,
.ec-level-display {
  display: flex;
  align-items: center;
  padding: 1rem;
  background: var(--glass-effect, rgba(240, 240, 240, 0.8));
  border-radius: 12px;
  border: 1px solid var(--border-color);
}

.water-level-display i,
.ec-level-display i {
  font-size: 2rem;
  color: #40916c;
}

.water-volume,
.ec-value {
  font-size: 1.5rem;
  font-weight: 600;
  color: var(--text-color);
  margin-bottom: 0.25rem;
}

.dispensing-order {
  background: rgba(64, 145, 108, 0.1);
  border: 1px solid rgba(64, 145, 108, 0.3);
  border-radius: 8px;
  padding: 0.75rem;
  color: #40916c;
  font-size: 0.9rem;
}

/* ======= AUTO-DOSING STYLES ======= */
.auto-dosing-settings {
  background: var(--glass-effect, rgba(240, 240, 240, 0.8));
  border-radius: 12px;
  padding: 1rem;
  margin-bottom: 1rem;
}

.settings-title {
  margin-bottom: 1rem;
  font-weight: 600;
  color: var(--text-color);
}

.settings-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
}

.setting-item label {
  font-size: 0.85rem;
  font-weight: 500;
  margin-bottom: 0.25rem;
  display: block;
}

.setting-item small {
  font-size: 0.75rem;
  margin-top: 0.25rem;
  display: block;
  color: var(--text-muted);
}

.auto-dose-details {
  padding: 0.5rem 0;
}

.detail-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
}

.detail-row:last-child {
  margin-bottom: 0;
}

.detail-label {
  font-size: 0.85rem;
  color: var(--text-color-secondary);
}

.detail-value {
  font-weight: 500;
  font-size: 0.85rem;
}

.auto-dose-info {
  background: rgba(64, 145, 108, 0.1);
  border: 1px solid rgba(64, 145, 108, 0.3);
  border-radius: 8px;
  padding: 0.75rem;
  color: #40916c;
  font-size: 0.9rem;
}

.auto-dose-preview {
  background: var(--glass-effect, rgba(240, 240, 240, 0.8));
  border-radius: 12px;
  padding: 1rem;
}

.preview-card h6 {
  margin-bottom: 0.75rem;
  font-weight: 600;
}

.preview-content {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.preview-item {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.preview-label {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
  font-weight: 500;
}

.preview-value {
  font-weight: 600;
  font-size: 0.9rem;
}

/* Auto-dosing status styles */
.auto-dosing-status {
  background: var(--glass-effect, rgba(240, 240, 240, 0.8));
  border-radius: 12px;
  padding: 1rem;
}

.status-title {
  margin-bottom: 0.75rem;
  font-weight: 600;
}

.status-badge {
  padding: 0.1rem 0.25rem;
  border-radius: 5px;
  font-size: 0.9rem;
  font-weight: 600;
  text-transform: uppercase;
  margin-bottom: 1.8rem;
}

.status-waiting {
  background-color: #f4a11f;
  color: #8b5e1d;
}

.status-checking {
  background-color: #40916c;
  color: white;
}

.status-dispensing {
  background-color: #52b788;
  color: white;
}

.status-delay {
  background-color: #6c757d;
  color: white;
}

.status-mixing {
  background-color: #40916c;
  color: white;
}

/* ======= CUSTOM ALERT STYLES ======= */
.alert-mixing {
  background-color: #40916c;
  border: 1px solid #40916c;
  color: white;
}

/* ======= EMERGENCY CONTROLS ======= */
.emergency-controls {
  margin-top: 1rem;
}

.emergency-buttons {
  display: flex;
  gap: 0.5rem;
}

.emergency-buttons .btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

/* ======= DARK MODE SUPPORT ======= */
:deep(.dark-mode) .fertilizer-item {
  background: var(--card-bg-dark);
  border-color: var(--border-color-dark);
}

:deep(.dark-mode) .fertilizer-item.selected {
  background: rgba(82, 183, 136, 0.1);
}

:deep(.dark-mode) .fertilizer-item.auto-mode.selected {
  background: rgba(64, 145, 108, 0.1);
}

:deep(.dark-mode) .water-level-display,
:deep(.dark-mode) .ec-level-display,
:deep(.dark-mode) .auto-dosing-settings,
:deep(.dark-mode) .auto-dose-preview,
:deep(.dark-mode) .auto-dosing-status {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.1);
}

:deep(.dark-mode) .dose-btn,
:deep(.dark-mode) .ec-btn {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.2);
  color: var(--text-color-dark);
}

:deep(.dark-mode) .dose-btn:hover,
:deep(.dark-mode) .ec-btn:hover:not(:disabled) {
  background: #52b788;
  color: white;
}

:deep(.dark-mode) .dose-input,
:deep(.dark-mode) .ec-input {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.2);
  color: var(--text-color-dark);
}

/* ======= RESPONSIVE STYLES ======= */
@media (max-width: 768px) {
  .fertilizer-modal {
    max-width: 95vw;
    margin: 10px;
  }
  
  .status-container {
    flex-direction: column;
  }
  
  .status-indicator {
    max-width: none;
    text-align: center;
  }
  
  /* Adjust form controls for small screens with 2-column layout */
  .form-label {
    font-size: 0.85rem;
    margin-bottom: 0.25rem;
  }
  
  .form-text {
    font-size: 0.7rem;
  }
  
  .target-ec-control {
    max-width: 100%;
  }
  
  .ec-input {
    width: 60px;
    font-size: 0.9rem;
  }
  
  .ec-btn {
    width: 30px;
    height: 30px;
    font-size: 1rem;
  }
  
  /* Make input groups more compact on small screens */
  .input-group .form-control {
    font-size: 0.9rem;
    padding: 0.5rem;
  }
  
  .input-group-text {
    padding: 0.5rem 0.75rem;
    font-size: 0.9rem;
  }
  
  /* Optimize fertilizer items for small screens */
  .fertilizer-item {
    padding: 0.75rem;
  }
  
  .fertilizer-icon {
    width: 35px;
    height: 35px;
    font-size: 1rem;
  }
  
  .fertilizer-type {
    font-size: 0.9rem;
  }
  
  .toggle-switch {
    width: 40px;
    height: 20px;
  }
  
  .toggle-slider:before {
    height: 14px;
    width: 14px;
    left: 3px;
    bottom: 3px;
  }
  
  input:checked + .toggle-slider:before {
    transform: translateX(20px);
  }
  
  .auto-dose-info {
    padding: 0.5rem;
    font-size: 0.8rem;
  }
  
  .sequence-badge {
    padding: 0.2rem 0.4rem;
    font-size: 0.7rem;
  }
}
.auto-dosing-status-header {
  position: relative;
  z-index: 2;
}
.status-indicator {
  min-width: 120px;
  flex-shrink: 0;
  text-align: right;
}
.status-badge {
  display: inline-block;
  min-width: 90px;
  text-align: center;
}
</style>
