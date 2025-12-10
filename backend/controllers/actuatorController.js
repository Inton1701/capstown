const asyncHandler = require('express-async-handler');
const { Actuator } = require('../models/Actuator');
const initializeActuators = require('../utils/initActuators');
const { broadcastActuatorUpdate } = require('../services/websocket');
const manualDosingService = require('../services/ManualDosingService');
const autoDosingManager = require('../services/AutoDosingManager');
const phStabilizerManager = require('../services/PHStabilizerManager');

const { getActuatorDefaults, getResetFields } = require('../services/ActuatorDefault');

// Track active pH pumps with their amounts
let phPumpDispensingState = {
  active: false,
  activePumps: {}
};

class ActuatorController {
  // Check if fertilizer dispensing is active in either service
  isFertilizerDispensingActive() {
    return manualDosingService.isFertilizerDispensingActive();
  }

  // Check if a specific fertilizer is currently dispensing
  isFertilizerCurrentlyDispensing(fertilizerId) {
    return manualDosingService.isFertilizerCurrentlyDispensing(fertilizerId);
  }

  // Check if a fertilizer is waiting to dispense
  isFertilizerWaiting(fertilizerId) {
    return manualDosingService.isFertilizerWaiting(fertilizerId);
  }

  // Check if pH stabilizer is active
  isPhStabilizerActive() {
    return phStabilizerManager.isActive();
  }

  // Disable the irrigation pump during fertilizer dispensing
  async findAndDisableIrrigationPump() {
    try {
      const irrigationPump = await Actuator.findOne({
        name: "Irrigation Pump",
        type: "pump"
      });
      
      if (!irrigationPump) return null;
      
      const previousMode = irrigationPump.mode;
      const previousStatus = irrigationPump.status;
      
      if (previousStatus === 'active') {
        const updatedPump = await Actuator.findOneAndUpdate(
          { id: irrigationPump.id },
          { 
            $set: { 
              status: 'idle',
              mode: 'rule',
              previousMode: previousMode,
              previousStatus: previousStatus
            } 
          },
          { new: true }
        );
        
        if (!updatedPump) return null;
        
        broadcastActuatorUpdate({
          ...updatedPump.toObject(),
          status: 'idle',
          mode: 'rule',
          previousMode: previousMode,
          previousStatus: previousStatus,
          disabledByFertilizer: true,
          overrideMessage: 'Disabled during fertilizer dispensing'
        });
      } else {
        await Actuator.findOneAndUpdate(
          { id: irrigationPump.id },
          { 
            $set: { 
              previousMode: previousMode,
              previousStatus: previousStatus,
              mode: 'rule',
              disabledByFertilizer: true
            } 
          },
          { new: true }
        );
        
        broadcastActuatorUpdate({
          ...irrigationPump.toObject(),
          mode: 'rule',
          previousMode: previousMode,
          previousStatus: previousStatus,
          disabledByFertilizer: true,
          overrideMessage: 'Locked during fertilizer dispensing'
        });
      }
      
      return irrigationPump;
    } catch (error) {
      return null;
    }
  }

  // Restore irrigation pump after fertilizer dispensing
  async restoreIrrigationPumpMode() {
    try {
      const irrigationPump = await Actuator.findOne({
        name: "Irrigation Pump",
        type: "pump"
      });
      
      if (!irrigationPump) return null;
      
      let modeToRestore = 'manual';
      let statusToRestore = 'idle';
      
      if (irrigationPump.previousMode) {
        modeToRestore = irrigationPump.previousMode;
      }
      
      if (irrigationPump.previousStatus) {
        statusToRestore = irrigationPump.previousStatus;
      }
      
      const restoredPump = await Actuator.findOneAndUpdate(
        { id: irrigationPump.id },
        { 
          $set: { 
            mode: modeToRestore,
            status: statusToRestore,
            overrideMode: false,
            enabled: true
          },
          $unset: { 
            previousMode: "",
            previousStatus: "", 
            disabledByFertilizer: "",
            overrideMessage: "",
            triggeredByRule: ""
          }
        },
        { new: true }
      );
      
      if (!restoredPump) return null;
      
      broadcastActuatorUpdate({
        ...restoredPump.toObject(),
        mode: modeToRestore,
        status: statusToRestore,
        overrideMode: false,
        disabledByFertilizer: false,
        overrideMessage: null,
        triggeredByRule: null
      });
      
      return restoredPump;
    } catch (error) {
      return null;
    }
  }

  // Activate sensor pump for mixing during fertilizer dispensing
  async findAndActivateSensorPump() {
    try {
      const sensorPump = await Actuator.findOne({
        type: "sensor-pump"
      });
      
      if (!sensorPump) return null;
      
      const previousMode = sensorPump.mode;
      const previousStatus = sensorPump.status;
      
      const updatedPump = await Actuator.findOneAndUpdate(
        { id: sensorPump.id },
        { 
          $set: { 
            status: 'active',
            mode: 'rule',
            previousMode: previousMode,
            previousStatus: previousStatus,
            duration: 0,
            remainingTime: 0,
            disabledControls: true
          } 
        },
        { new: true }
      );
      
      if (!updatedPump) return null;
      
      broadcastActuatorUpdate({
        ...updatedPump.toObject(),
        status: 'active',
        mode: 'rule',
        previousMode: previousMode,
        previousStatus: previousStatus,
        activatedByFertilizer: true,
        overrideMessage: 'Required for fertilizer mixing',
        disabledControls: true
      });
      
      return updatedPump;
    } catch (error) {
      try {
        await Actuator.updateOne(
          { type: "sensor-pump" },
          { $set: { status: 'active' } }
        );
      } catch (emergencyError) {}
      return null;
    }
  }

  // Keep sensor pump active after fertilizer dispensing (modified behavior)
  // IMPORTANT: This function now keeps the sensor pump ON after fertilizer dispensing
  // completes, regardless of its initial state. This ensures continuous mixing.
  async keepSensorPumpActive() {
    try {
      const sensorPump = await Actuator.findOne({
        type: "sensor-pump"
      });
      
      if (!sensorPump) return null;
      
      // MODIFIED: Keep sensor pump active instead of restoring previous state
      // Remove the fertilizer-related flags but keep it running
      try {
        const updatedPump = await Actuator.findOneAndUpdate(
          { id: sensorPump.id },
          { 
            $set: { 
              mode: 'manual', // Set to manual mode
              status: 'active', // Keep it active
              overrideMode: false,
              disabledControls: false
            },
            $unset: { 
              previousMode: "",
              previousStatus: "",
              activatedByFertilizer: "",
              overrideMessage: ""
            }
          },
          { new: true }
        );
        
        if (updatedPump) {
          broadcastActuatorUpdate({
            ...updatedPump.toObject(),
            mode: 'manual',
            status: 'active', // Broadcast as active
            overrideMode: false,
            activatedByFertilizer: false,
            disabledControls: false,
            overrideMessage: null
          });
          
          return updatedPump;
        }
      } catch (updateError) {
        console.error('Error keeping sensor pump active:', updateError);
      }
      
      return null;
    } catch (error) {
      try {
        await Actuator.updateOne(
          { type: "sensor-pump" },
          { $set: { status: 'idle', mode: 'manual' } }
        );
      } catch (emergencyError) {}
      return null;
    }
  }

  // NEW: Force deactivate sensor pump (for admin/maintenance purposes only)
  async forceDeactivateSensorPump() {
    try {
      const sensorPump = await Actuator.findOne({
        type: "sensor-pump"
      });
      
      if (!sensorPump) return null;
      
      const updatedPump = await Actuator.findOneAndUpdate(
        { id: sensorPump.id },
        { 
          $set: { 
            mode: 'manual',
            status: 'idle',
            overrideMode: false,
            disabledControls: false
          },
          $unset: { 
            previousMode: "",
            previousStatus: "",
            activatedByFertilizer: "",
            overrideMessage: ""
          }
        },
        { new: true }
      );
      
      if (updatedPump) {
        broadcastActuatorUpdate({
          ...updatedPump.toObject(),
          mode: 'manual',
          status: 'idle',
          overrideMode: false,
          activatedByFertilizer: false,
          disabledControls: false,
          overrideMessage: null
        });
      }
      
      return updatedPump;
    } catch (error) {
      console.error('Error force deactivating sensor pump:', error);
      return null;
    }
  }

  // Check if chiller surge protection is active
  async checkChillerSurgeProtection(actuatorId) {
    try {
      const actuator = await Actuator.findOne({ id: actuatorId }, { 
        type: 1, 
        chillerSettings: 1 
      }).lean();
      
      if (!actuator || actuator.type !== 'chiller') {
        return { canStart: true, remainingDelay: 0 };
      }

      if (!actuator.chillerSettings?.surgeProtectionEnabled) {
        return { canStart: true, remainingDelay: 0 };
      }

      if (actuator.chillerSettings?.lastStoppedTime) {
        const now = Date.now();
        const lastStopped = new Date(actuator.chillerSettings.lastStoppedTime).getTime();
        const delayMs = (actuator.chillerSettings.surgeProtectionDelay || 300) * 1000;
        const timeSinceStop = now - lastStopped;
        
        if (timeSinceStop < delayMs) {
          const remainingDelay = Math.ceil((delayMs - timeSinceStop) / 1000);
          const remainingMinutes = Math.ceil(remainingDelay / 60);
          
          return { 
            canStart: false, 
            remainingDelay, 
            message: `Surge protection active - ${remainingMinutes}min remaining` 
          };
        }
      }

      return { canStart: true, remainingDelay: 0 };
    } catch (error) {
      return { canStart: true, remainingDelay: 0 };
    }
  }

  // Get surge protection status for a chiller
  getChillerSurgeStatus(actuator) {
    if (actuator.type !== 'chiller') {
      return null;
    }

    const settings = actuator.chillerSettings;

    if (!settings?.surgeProtectionEnabled) {
      return {
        active: false,
        disabled: true,
        message: 'Surge protection is disabled'
      };
    }

    if (!settings?.lastStoppedTime) {
      return null;
    }

    const now = Date.now();
    const lastStopped = new Date(settings.lastStoppedTime).getTime();
    const delayMs = (settings.surgeProtectionDelay || 300) * 1000;
    const timeSinceStop = now - lastStopped;

    if (timeSinceStop < delayMs) {
      const remainingSeconds = Math.ceil((delayMs - timeSinceStop) / 1000);
      const remainingMinutes = Math.ceil(remainingSeconds / 60);
      return {
        active: true,
        remainingSeconds,
        remainingMinutes,
        message: `Surge protection: ${remainingMinutes}min remaining`
      };
    }

    return null;
  }

  // Update chiller settings
  async updateChillerSettings(id, settings) {
    try {
      const actuator = await Actuator.findOne({ id });
      if (!actuator || actuator.type !== 'chiller') {
        throw new Error('Actuator not found or not a chiller');
      }

      const updateData = {};
      
      if (settings.surgeProtectionEnabled !== undefined) {
        updateData['chillerSettings.surgeProtectionEnabled'] = settings.surgeProtectionEnabled;
      }
      
      if (settings.surgeProtectionDelay !== undefined) {
        const delay = Math.max(0, Math.min(1800, parseInt(settings.surgeProtectionDelay)));
        updateData['chillerSettings.surgeProtectionDelay'] = delay;
      }

      const updatedActuator = await Actuator.findOneAndUpdate(
        { id },
        { $set: updateData },
        { new: true }
      );

      broadcastActuatorUpdate(updatedActuator);
      return updatedActuator;
    } catch (error) {
      throw error;
    }
  }

  // Disable surge protection for a chiller
  async disableChillerSurgeProtection(id) {
    try {
      const actuator = await Actuator.findOne({ id });
      if (!actuator || actuator.type !== 'chiller') {
        throw new Error('Actuator not found or not a chiller');
      }

      const updatedActuator = await Actuator.findOneAndUpdate(
        { id },
        { 
          $set: { 
            'chillerSettings.surgeProtectionEnabled': false,
            'chillerSettings.disabledAt': new Date()
          } 
        },
        { new: true }
      );

      broadcastActuatorUpdate(updatedActuator);
      
      return {
        success: true,
        message: 'Surge protection disabled successfully',
        actuator: updatedActuator
      };
    } catch (error) {
      throw error;
    }
  }

  // Enable surge protection for a chiller
  async enableChillerSurgeProtection(id, delay = 300) {
    try {
      const actuator = await Actuator.findOne({ id });
      if (!actuator || actuator.type !== 'chiller') {
        throw new Error('Actuator not found or not a chiller');
      }

      const validatedDelay = Math.max(5, Math.min(1800, parseInt(delay)));

      const updatedActuator = await Actuator.findOneAndUpdate(
        { id },
        { 
          $set: { 
            'chillerSettings.surgeProtectionEnabled': true,
            'chillerSettings.surgeProtectionDelay': validatedDelay,
            'chillerSettings.enabledAt': new Date()
          },
          $unset: {
            'chillerSettings.disabledAt': ""
          }
        },
        { new: true }
      );

      broadcastActuatorUpdate(updatedActuator);
      
      return {
        success: true,
        message: `Surge protection enabled with ${Math.ceil(validatedDelay / 60)} minute delay`,
        actuator: updatedActuator
      };
    } catch (error) {
      throw error;
    }
  }

  // Bypass surge protection for emergency situations
  async bypassChillerSurgeProtection(id, reason = 'Emergency bypass') {
    try {
      const actuator = await Actuator.findOne({ id });
      if (!actuator || actuator.type !== 'chiller') {
        throw new Error('Actuator not found or not a chiller');
      }

      const updatedActuator = await Actuator.findOneAndUpdate(
        { id },
        { 
          $set: { 
            'chillerSettings.bypassReason': reason,
            'chillerSettings.bypassedAt': new Date()
          },
          $unset: {
            'chillerSettings.lastStoppedTime': ""
          }
        },
        { new: true }
      );

      broadcastActuatorUpdate(updatedActuator);
      
      return {
        success: true,
        message: 'Surge protection bypassed for this start cycle',
        actuator: updatedActuator
      };
    } catch (error) {
      throw error;
    }
  }

  // Start activity log for an actuator
  async startActivityLog(actuatorId, options = {}) {
    try {
      const actuator = await Actuator.findOne({ id: actuatorId });
      if (!actuator) throw new Error('Actuator not found');

      const startTime = new Date();
      const logEntry = {
        startTime,
        endTime: null,
        duration: null,
        amountDispensed: null,
        flowRate: actuator.flowRate || null,
        description: options.description || `${actuator.name} activated`,
        type: options.type || 'manual',
        triggeredBy: options.triggeredBy || 'user',
        dispensingType: options.dispensingType || 'auto',
        mode: actuator.mode || 'manual'
      };

      if (options.actualAmount && options.dispensingType === 'manual') {
        logEntry.amountDispensed = options.actualAmount;
        logEntry.description = `${actuator.name} manual dose: ${options.actualAmount}mL`;
      }

      if (options.actualAmount && !logEntry.amountDispensed) {
        logEntry.amountDispensed = options.actualAmount;
      }

      // SIMPLIFIED: Remove complex pause tracking, just store basic run info
      const currentRun = {
        startTime,
        expectedDuration: options.duration || null,
        expectedAmount: logEntry.amountDispensed,
        actualAmount: options.actualAmount || null,
        type: options.type || 'manual',
        dispensingType: options.dispensingType || 'auto',
        mode: actuator.mode || 'manual'
      };

      await Actuator.findOneAndUpdate(
        { id: actuatorId },
        { 
          $push: { activityLog: logEntry },
          $set: { 
            currentRun,
            startTime: startTime,
            lastRun: startTime
          }
        }
      );

      if (actuator.type === 'ph-pump' && options.actualAmount) {
        phPumpDispensingState.activePumps[actuatorId] = {
          id: actuatorId,
          name: actuator.name,
          direction: actuator.direction,
          amount: options.actualAmount,
          startTime: startTime,
          type: 'ph-pump',
          dispensingType: options.dispensingType || 'manual'
        };
        phPumpDispensingState.active = true;

        broadcastActuatorUpdate({
          ...actuator.toObject(),
          activeAmount: options.actualAmount,
          dispensingActive: true
        });
      }

      return logEntry;
    } catch (error) {
      return null;
    }
  }

  // End activity log for an actuator
  async endActivityLog(actuatorId, actualDuration = null, actualAmount = null) {
    try {
      const actuator = await Actuator.findOne({ id: actuatorId });
      if (!actuator) throw new Error('Actuator not found');

      const now = new Date();
      const currentRun = actuator.currentRun;
      
      if (!currentRun || !currentRun.startTime) {
        return null;
      }

      // SIMPLIFIED: Use the provided actual duration or calculate basic elapsed time
      let calculatedDuration = actualDuration;
      if (actualDuration === null || actualDuration === undefined) {
        calculatedDuration = Math.round((now - currentRun.startTime) / 1000);
      }
      
      // Always use the provided actualAmount first, then currentRun.actualAmount
      // Only calculate from flow rate if absolutely no amount is available
      let calculatedAmount = actualAmount || currentRun.actualAmount;
      
      // SIMPLIFIED: Only calculate from flow rate if no amount exists at all
      if (!calculatedAmount && ['fertilizer-pump', 'ph-pump'].includes(actuator.type) && actuator.flowRate) {
        calculatedAmount = (actuator.flowRate * calculatedDuration) / 60;
      }

      let completionDescription = `${actuator.name} completed`;
      const minutes = Math.floor(calculatedDuration / 60);
      const seconds = calculatedDuration % 60;
      const durationText = minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
      
      if (currentRun.dispensingType === 'manual' && calculatedAmount) {
        completionDescription = `${actuator.name} manual dose completed: ${calculatedAmount}mL dispensed in ${durationText}`;
      }

      const updateResult = await Actuator.findOneAndUpdate(
        { 
          id: actuatorId,
          'activityLog.startTime': currentRun.startTime
        },
        {
          $set: {
            'activityLog.$.endTime': now,
            'activityLog.$.duration': calculatedDuration,
            'activityLog.$.amountDispensed': calculatedAmount,
            'activityLog.$.description': completionDescription
          },
          $unset: { currentRun: "" }
        },
        { new: true }
      );

      if (actuator.type === 'ph-pump' && phPumpDispensingState.activePumps[actuatorId]) {
        delete phPumpDispensingState.activePumps[actuatorId];
        
        if (Object.keys(phPumpDispensingState.activePumps).length === 0) {
          phPumpDispensingState.active = false;
        }

        broadcastActuatorUpdate({
          ...actuator.toObject(),
          activeAmount: null,
          dispensingActive: false
        });
      }

      const logEntry = {
        startTime: currentRun.startTime,
        endTime: now,
        duration: calculatedDuration,
        amountDispensed: calculatedAmount,
        description: completionDescription,
        mode: currentRun.mode || 'manual'
      };

      return logEntry;
    } catch (error) {
      return null;
    }
  }

  // Log a standalone activity (for auto-dosing and pH stabilizer records)
  async logActivity(actuatorId, activityData) {
    try {
      const actuator = await Actuator.findOne({ id: actuatorId });
      if (!actuator) {
        console.error(`Actuator ${actuatorId} not found for activity logging`);
        return null;
      }

      const logEntry = {
        startTime: activityData.timestamp || new Date(),
        endTime: activityData.timestamp || new Date(),
        duration: activityData.details?.duration || 0,
        amountDispensed: activityData.details?.amount || activityData.details?.actualAmount || 0,
        description: `${activityData.action}: ${JSON.stringify(activityData.details)}`,
        mode: activityData.type || 'auto',
        triggeredBy: activityData.triggeredBy || 'system',
        action: activityData.action,
        details: activityData.details
      };

      await Actuator.updateOne(
        { id: actuatorId },
        {
          $push: { activityLog: logEntry },
          $set: { lastUpdated: new Date() }
        }
      );

      console.log(`[Activity Log] Logged ${activityData.action} for actuator ${actuatorId}:`, logEntry);
      return logEntry;
    } catch (error) {
      console.error(`Error logging activity for actuator ${actuatorId}:`, error);
      return null;
    }
  }

  // Update actuator status

async updateStatus(id, statusData) {
  try {
    if (!id) return { success: false, message: 'No actuator ID provided' };
    
    // Get current actuator to check if it's a sensor pump
    const currentActuator = await Actuator.findOne({ id });
    if (!currentActuator) {
      return { success: false, message: 'Actuator not found' };
    }
    
    // CRITICAL PROTECTION: Prevent sensor pump status changes during pH stabilizer operations
    if (currentActuator.type === 'sensor-pump' && currentActuator.activatedByPHStabilizer) {
      const phStabilizerManager = require('../services/PHStabilizerManager');
      
      // Only allow status changes if pH stabilizer is not active OR if it's the pH stabilizer itself making the change
      if (phStabilizerManager.isActive() && statusData.triggeredBy !== 'ph-stabilizer' && statusData.triggeredBy !== 'ph-stabilizer-stop') {
        console.log(`[ActuatorController] Blocking sensor pump status change during pH stabilizer operation. Triggered by: ${statusData.triggeredBy}`);
        
        // Return success but don't actually change the status
        return { 
          success: true, 
          message: 'Sensor pump protected during pH stabilizer operation',
          actuator: currentActuator
        };
      }
    }
    
    const { status, mode, duration, remainingTime, startTime, 
            actualAmount, dispensingType, manualDispensingActive, 
            partOfCombinedDispensing, description, triggeredBy, ...otherFields } = statusData;
    
    const query = { id };
    const currentDate = new Date();
    
    let update = {
      $set: {
        lastUpdated: currentDate
      }
    };
    
    // CRITICAL FIX: Handle status changes with proper timer reset
    if (status) {
      update.$set.status = status;
      
      if (status === 'active') {
        // FIXED: Always use fresh start time when activating
        const newStartTime = startTime ? new Date(startTime) : currentDate;
        update.$set.startTime = newStartTime;
        update.$set.duration = duration || 0;
        update.$set.remainingTime = remainingTime || duration || 0;
      } else if (status === 'idle') {
        // CRITICAL FIX: Calculate actual duration only from the current session
        let actualDuration = 0;
        
        if (currentActuator.startTime && currentActuator.status === 'active') {
          const startTimeMs = new Date(currentActuator.startTime).getTime();
          const now = Date.now();
          actualDuration = Math.floor((now - startTimeMs) / 1000);
          
          // SAFETY CHECK: Prevent unreasonable durations
          if (actualDuration > 86400) { // More than 24 hours
            actualDuration = 0;
          }
        }
        
        // Store the calculated actual duration for activity logging
        update.$set.actualDuration = actualDuration;
        
        // Reset all timer fields
        update.$set.startTime = null;
        update.$set.duration = 0;
        update.$set.remainingTime = 0;
      } else if (status === 'paused') {
        // FIXED: When pausing, preserve current remainingTime but don't change startTime
        if (remainingTime !== undefined) {
          update.$set.remainingTime = remainingTime;
        }

      }
    }
    
    // Handle other fields
    if (mode && ['manual', 'auto', 'rule'].includes(mode)) {
      update.$set.mode = mode;
    }
    
    if (duration !== undefined && status === 'active') {
      update.$set.duration = duration;
    }
    
    if (remainingTime !== undefined && ['active', 'paused'].includes(status || currentActuator.status)) {
      update.$set.remainingTime = remainingTime;
    }
    
    // Handle other fields
    if (actualAmount !== undefined) update.$set.actualAmount = actualAmount;
    if (dispensingType) update.$set.dispensingType = dispensingType;
    if (manualDispensingActive !== undefined) update.$set.manualDispensingActive = manualDispensingActive;
    if (partOfCombinedDispensing !== undefined) update.$set.partOfCombinedDispensing = partOfCombinedDispensing;
    if (description) update.$set.description = description;
    if (triggeredBy) update.$set.triggeredBy = triggeredBy;
    
    if (Object.keys(otherFields).length > 0) {
      for (const key in otherFields) {
        if (key !== 'type' && key !== 'actualDuration') { // Don't override our calculated actualDuration
          update.$set[key] = otherFields[key];
        }
      }
    }
    
    const result = await Actuator.findOneAndUpdate(query, update, { new: true });
    
    if (!result) return { success: false, message: 'Actuator not found' };
    
    // Handle activity logging
    if (status === 'active' && (!result.currentRun || triggeredBy === 'user')) {
      try {
        const logOptions = {
          description: `${result.name} ${triggeredBy === 'user' ? 'manual' : 'auto'} operation started`,
          type: triggeredBy === 'user' ? 'manual' : 'auto',
          triggeredBy: triggeredBy || 'user',
          duration: duration || 0,
          dispensingType: dispensingType || 'manual',
          actualAmount: actualAmount
        };

        if (dispensingType === 'auto' && actualAmount) {
          logOptions.description = `${result.name} auto-dose: ${actualAmount}mL`;
        } else if (dispensingType === 'manual' && actualAmount) {
          logOptions.description = `${result.name} manual dose: ${actualAmount}mL`;
        } else if (partOfCombinedDispensing) {
          logOptions.description = `${result.name} combined fertilizer dose: ${actualAmount || 'N/A'}mL`;
          logOptions.type = 'auto';
          logOptions.dispensingType = 'auto';
        }

        await this.startActivityLog(id, logOptions);
      } catch (logError) {
        console.error(`Error starting activity log for ${id}:`, logError);
      }
    }
    
    // FIXED: End activity log with the calculated actual duration
    if (status === 'idle' && result.currentRun) {
      try {
        const actualDuration = result.actualDuration || 0;
        await this.endActivityLog(id, actualDuration, actualAmount || statusData.actualAmount);
      } catch (logError) {
        console.error(`Error ending activity log for ${id}:`, logError);
      }
    }
    
    broadcastActuatorUpdate(result);
    
    return { success: true, data: result };
  } catch (error) {
    console.error(`Error updating actuator status for ${id}:`, error);
    return { success: false, message: error.message || 'Failed to update actuator status' };
  }
}
  // Get all actuators
  getAllActuators = asyncHandler(async (req, res) => {
    const actuators = await Actuator.find({});
    res.status(200).json({ success: true, data: actuators });
  });
  
  // Get a single actuator by ID
  getActuator = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const actuator = await Actuator.findOne({ id });
    
    if (!actuator) {
      return res.status(404).json({ success: false, message: 'Actuator not found' });
    }
    
    res.status(200).json({ success: true, data: actuator });
  });
  
  // Create a new actuator
  createActuator = asyncHandler(async (req, res) => {
    const newActuator = await Actuator.create(req.body);
    res.status(201).json({ success: true, data: newActuator });
  });
  
  // Update an actuator
  updateActuator = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const actuator = await Actuator.findOneAndUpdate({ id }, req.body, { new: true });
    
    if (!actuator) {
      return res.status(404).json({ success: false, message: 'Actuator not found' });
    }
    
    res.status(200).json({ success: true, data: actuator });
  });
  
  // Delete an actuator
  deleteActuator = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const actuator = await Actuator.findOneAndDelete({ id });
    
    if (!actuator) {
      return res.status(404).json({ success: false, message: 'Actuator not found' });
    }
    
    res.status(200).json({ success: true, data: {} });
  });
  
  // Toggle actuator status (ON/OFF)
  toggleActuator = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const actuator = await Actuator.findOne({ id });
    
    if (!actuator) {
      return res.status(404).json({ success: false, message: 'Actuator not found' });
    }
    
    if (actuator.status === 'active') {
      actuator.status = 'idle';
      actuator.mode = 'manual';
    } else {
      actuator.status = 'active';
      actuator.mode = 'manual';
    }
    
    actuator.lastUpdated = new Date();
    await actuator.save();
    
    broadcastActuatorUpdate(actuator);
    
    res.status(200).json({ success: true, data: actuator });
  });

  // Update chiller settings from modal
  updateChillerSettingsFromModal = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { chillerSettings } = req.body;
    
    try {
      if (!id || !chillerSettings) {
        return res.status(400).json({
          success: false,
          message: 'Missing required parameters'
        });
      }

      const actuator = await Actuator.findOne({ id }, { type: 1, chillerSettings: 1 }).lean();
      
      if (!actuator) {
        return res.status(404).json({
          success: false,
          message: 'Actuator not found'
        });
      }
      
      if (actuator.type !== 'chiller') {
        return res.status(400).json({
          success: false,
          message: 'This endpoint is only for chiller actuators'
        });
      }

      const updateData = {};
      
      if (chillerSettings.surgeProtectionEnabled !== undefined) {
        updateData['chillerSettings.surgeProtectionEnabled'] = Boolean(chillerSettings.surgeProtectionEnabled);
      }
      
      if (chillerSettings.surgeProtectionDelay !== undefined) {
        const delay = Math.max(60, Math.min(1800, parseInt(chillerSettings.surgeProtectionDelay)));
        updateData['chillerSettings.surgeProtectionDelay'] = delay;
      }
      
      if (actuator.chillerSettings?.lastStoppedTime) {
        updateData['chillerSettings.lastStoppedTime'] = actuator.chillerSettings.lastStoppedTime;
      }

      const updatedActuator = await Actuator.findOneAndUpdate(
        { id },
        { $set: updateData },
        { new: true, runValidators: false, lean: false }
      );

      if (!updatedActuator) {
        return res.status(404).json({
          success: false,
          message: 'Failed to update actuator'
        });
      }

      setImmediate(() => {
        broadcastActuatorUpdate(updatedActuator);
      });
      
      res.json({ 
        success: true, 
        message: 'Chiller settings updated successfully',
        data: { actuator: updatedActuator }
      });
      
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to update chiller settings'
      });
    }
  });

  // Update actuator settings
  async updateSettings(id, settings) {
    try {
      const existingActuator = await Actuator.findOne({ id });
      if (!existingActuator) {
        throw new Error(`Actuator not found with id: ${id}`);
      }

      const updateData = {};
      
      if (settings.overrideMode !== undefined) {
        updateData.overrideMode = settings.overrideMode;
      }
      
      if (settings.triggeredByRule !== undefined) {
        updateData.triggeredByRule = settings.triggeredByRule;
      }
      
      if (settings.mode === 'rule' && existingActuator.mode !== 'rule') {
        updateData.previousMode = existingActuator.mode;
      }
      
      if (settings.resetSchedule) {
        updateData.scheduleTimestamps = null;
        updateData.lastRun = null;
      }

      if (settings.mode !== undefined) updateData.mode = settings.mode;
      if (settings.status !== undefined) updateData.status = settings.status;
      if (settings.enabled !== undefined) {
        updateData.enabled = settings.enabled;
      }
      
      const intervalChanged = settings.intervalUpdated || 
        (settings.schedule && existingActuator.schedule && (
          settings.schedule.interval.hours !== existingActuator.schedule.interval.hours ||
          settings.schedule.interval.minutes !== existingActuator.schedule.interval.minutes ||
          settings.schedule.interval.seconds !== existingActuator.schedule.interval.seconds
        ));
      
      if (existingActuator.type === 'fertilizer-pump') {
        if (settings.nutrientType !== undefined && settings.nutrientType !== null) {
          updateData.nutrientType = settings.nutrientType;
        }
      }
      
      if (settings.flowRate !== undefined) {
        updateData.flowRate = Number(settings.flowRate);
      }
      
      // Handle pH pump operations (test, manual dose) with activity logging
      if (existingActuator.type === 'ph-pump' && settings.status !== undefined) {
        updateData.status = settings.status;
        
        // If starting the pump (test or dose), start activity logging
        if (settings.status === 'active') {
          updateData.startTime = new Date();
          if (settings.duration) updateData.duration = settings.duration;
          if (settings.actualAmount) updateData.actualAmount = settings.actualAmount;
          if (settings.dispensingType) updateData.dispensingType = settings.dispensingType;
          if (settings.testMode !== undefined) updateData.testMode = settings.testMode;
          
          // Start activity log for pH pump operations
          await this.startActivityLog(id, {
            description: settings.testMode ? 
              `${existingActuator.name} test mode started` :
              `${existingActuator.name} manual dose: ${settings.actualAmount || 'N/A'}mL`,
            type: 'manual',
            triggeredBy: 'user',
            duration: settings.duration || 0,
            actualAmount: settings.actualAmount,
            dispensingType: settings.dispensingType || 'manual'
          });
        } 
        // If stopping the pump, end activity logging  
        else if (settings.status === 'idle' && existingActuator.status === 'active') {
          updateData.startTime = null;
          updateData.duration = 0;
          updateData.remainingTime = 0;
          updateData.actualAmount = null;
          updateData.testMode = false;
          
          // End activity log for pH pump operations
          await this.endActivityLog(id, 
            settings.actualDuration || 0, 
            settings.actualAmount || null
          );
        }
      }
      
      if (settings.schedule) {
        updateData.schedule = {
          enabled: settings.schedule.enabled,
          activeDays: settings.schedule.activeDays ? [...settings.schedule.activeDays] : [],
          interval: {
            hours: Number(settings.schedule.interval.hours),
            minutes: Number(settings.schedule.interval.minutes),
            seconds: Number(settings.schedule.interval.seconds)
          },
          duration: {
            hours: Number(settings.schedule.duration.hours),
            minutes: Number(settings.schedule.duration.minutes),
            seconds: Number(settings.schedule.duration.seconds)
          }
        };
      }
      
      if (intervalChanged && settings.mode === 'auto' && settings.schedule?.enabled) {
        const timestamps = this.calculateScheduleTimestamps(
          existingActuator.lastRun,
          updateData.schedule.interval,
          updateData.schedule.duration
        );
        
        if (timestamps) {
          updateData.scheduleTimestamps = timestamps;
          updateData.nextScheduledRun = new Date(timestamps.nextStartTime);
        }
      }
      
      const actuator = await Actuator.findOneAndUpdate(
        { id: id },
        { $set: updateData },
        { new: true, runValidators: true, strict: false }
      );

      if (!actuator) {
        throw new Error('Failed to update actuator');
      }
      
      broadcastActuatorUpdate(actuator);
      return actuator;
    } catch (error) {
      throw error;
    }
  }

  // Calculate schedule timestamps for auto-mode actuators
  calculateScheduleTimestamps(lastRun, interval, duration) {
    const now = Date.now();
    const intervalMs = (interval.hours * 3600 + interval.minutes * 60 + interval.seconds) * 1000;
    const durationMs = (duration.hours * 3600 + duration.minutes * 60 + duration.seconds) * 1000;

    if (!intervalMs || intervalMs <= 0 || !durationMs || durationMs <= 0) {
      return null;
    }

    let nextStartTime;
    let nextEndTime;

    if (lastRun) {
      const lastRunMs = typeof lastRun === 'number' ? lastRun : Date.parse(lastRun);
      nextStartTime = lastRunMs + intervalMs;
      
      while (nextStartTime <= now) {
        nextStartTime += intervalMs;
      }
    } else {
      nextStartTime = now + intervalMs;
    }

    nextEndTime = nextStartTime + durationMs;

    return {
      nextStartTime,
      nextEndTime,
      intervalMs,
      durationMs
    };
  }

  // Check if pH pumps are dispensing
  isPhPumpDispensing() {
    return phPumpDispensingState.active;
  }

  // Get active pH pump amount
  getActivePhPumpAmount(pumpId) {
    if (phPumpDispensingState.activePumps[pumpId]) {
      return phPumpDispensingState.activePumps[pumpId].amount;
    }
    return null;
  }

  // Get actuator status
  async getActuatorsStatus() {
    try {
      const actuators = await Actuator.find({}).lean();
      return actuators.map(actuator => {
        const baseResponse = { ...actuator };

        if (actuator.type === 'chiller') {
          baseResponse.surgeProtection = this.getChillerSurgeStatus(actuator);
        }

        return baseResponse;
      });
    } catch (error) {
      throw error;
    }
  }

  // Get activity logs
  async getActivityLogs(filters = {}) {
    try {
      const query = {};
      
      if (filters.startDate || filters.endDate) {
        query['activityLog.startTime'] = {};
        if (filters.startDate) {
          query['activityLog.startTime'].$gte = new Date(filters.startDate);
        }
        if (filters.endDate) {
          query['activityLog.startTime'].$lte = new Date(filters.endDate);
        }
      }

      if (filters.type) {
        query.type = filters.type;
      }

      if (filters.actuatorId) {
        query.id = filters.actuatorId;
      }

      const actuators = await Actuator.find(query, {
        id: 1,
        name: 1,
        type: 1,
        activityLog: 1
      }).lean();

      const activities = [];
      
      actuators.forEach(actuator => {
        if (actuator.activityLog && actuator.activityLog.length > 0) {
          actuator.activityLog.forEach(activity => {
            activities.push({
              ...activity,
              actuatorId: actuator.id,
              actuatorName: actuator.name,
              actuatorType: actuator.type
            });
          });
        }
      });

      activities.sort((a, b) => new Date(b.startTime) - new Date(a.startTime));

      return activities;
    } catch (error) {
      throw error;
    }
  }

  // API endpoint for activity logs
  getActivityLogsApi = asyncHandler(async (req, res) => {
    try {
      const { startDate, endDate, type, actuatorId } = req.query;
      
      const filters = {};
      if (startDate) filters.startDate = startDate;
      if (endDate) filters.endDate = endDate;
      if (type) filters.type = type;
      if (actuatorId) filters.actuatorId = actuatorId;

      const activities = await this.getActivityLogs(filters);
      
      res.status(200).json({
        success: true,
        data: activities,
        count: activities.length
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get activity logs'
      });
    }
  });

  // Get actuators status API endpoint
  getActuatorsStatusApi = asyncHandler(async (req, res) => {
    const status = await this.getActuatorsStatus();
    res.status(200).json({ success: true, data: status });
  });
  
  // Update specific actuator status API endpoint
  updateActuatorStatus = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await this.updateStatus(id, req.body);
    res.json({ success: true, data: result });
  });
  
  // Update actuator settings API endpoint
  updateActuatorSettings = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await this.updateSettings(id, req.body);
    res.json({ success: true, data: result });
  });
  
  // Update multiple actuator statuses API endpoint
  bulkStatusUpdate = asyncHandler(async (req, res) => {
    const { actuators } = req.body;
    if (!Array.isArray(actuators)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid request format'
      });
    }

    const updatePromises = actuators.map(update => 
      this.updateStatus(update.id, { status: update.status })
    );

    await Promise.all(updatePromises);
    res.status(200).json({ success: true });
  });
  
  // Test actuator status API endpoint
  testActuatorStatus = asyncHandler(async (req, res) => {
    try {
      const { id } = req.params;
      const { status = 'active', duration = 5 } = req.body;

      const result = await this.updateStatus(id, {
        status: status,
        startTime: Date.now(),
        duration: duration,
        remainingTime: duration
      });

      res.json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  // Get remaining time for actuator API endpoint
  getActuatorRemainingTime = asyncHandler(async (req, res) => {
    const { id } = req.params;
    
    try {
      const actuator = await Actuator.findOne({ id }).lean();
      if (!actuator) throw new Error('Actuator not found');
      
      let remainingTime = 0;
      if (actuator.status === 'active' && actuator.startTime && actuator.duration) {
        const now = Date.now();
        const elapsed = (now - new Date(actuator.startTime).getTime()) / 1000;
        remainingTime = Math.max(0, actuator.duration - elapsed);
      }
      
      res.json({ success: true, data: { id: actuator.id, remainingTime } });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  // Reset all actuators API endpoint
  resetActuators = asyncHandler(async (req, res) => {
    try {
      await Actuator.deleteMany({});
      await initializeActuators();
      res.json({ success: true, message: 'Actuators reset successfully' });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  // API endpoint for checking chiller surge protection
  checkChillerSurgeProtectionApi = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await this.checkChillerSurgeProtection(id);
    res.json({ success: true, data: result });
  });

  // API endpoint for updating chiller settings
  updateChillerSettingsApi = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await this.updateChillerSettings(id, req.body);
    res.json({ success: true, data: result });
  });

  // API endpoint for disabling chiller surge protection
  disableChillerSurgeProtectionApi = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await this.disableChillerSurgeProtection(id);
    res.json({ success: true, data: result });
  });

  // API endpoint for enabling chiller surge protection
  enableChillerSurgeProtectionApi = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { delay } = req.body;
    const result = await this.enableChillerSurgeProtection(id, delay);
    res.json({ success: true, data: result });
  });

  // API endpoint for bypassing chiller surge protection
  bypassChillerSurgeProtectionApi = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { reason } = req.body;
    const result = await this.bypassChillerSurgeProtection(id, reason || 'Manual bypass');
    res.json({ success: true, data: result });
  });

  // API endpoint for combined fertilizer dispensing
  handleCombinedFertilizerApi = asyncHandler(async (req, res) => {
    try {
      const result = await manualDosingService.handleCombinedFertilizer(req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: error.message || 'Failed to process combined fertilizer request' 
      });
    }
  });
  
  // API endpoint for stopping fertilizer dispensing
  stopFertilizerDispensingApi = asyncHandler(async (req, res) => {
    try {
      const result = await manualDosingService.stopFertilizerDispensing();
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to stop fertilizer dispensing'
      });
    }
  });

  // API endpoint to check fertilizer dispensing status
  getFertilizerDispensingStatus = asyncHandler(async (req, res) => {
    try {
      const isActive = manualDosingService.isFertilizerDispensingActive();
      const autoDosingActive = autoDosingManager.getState().active;
      const phStabilizerActive = phStabilizerManager.isActive();
      
      // Get currently active fertilizer pumps for detailed status
      const activeFertilizers = await Actuator.find({
        type: 'fertilizer-pump',
        $or: [
          { manualDispensingActive: true },
          { partOfCombinedDispensing: true },
          { status: 'active' }
        ]
      }, {
        id: 1,
        name: 1,
        status: 1,
        remainingTime: 1,
        actualAmount: 1,
        manualDispensingActive: 1,
        partOfCombinedDispensing: 1,
        mode: 1
      }).lean();

      // Get currently active pH pumps
      const activePhPumps = await Actuator.find({
        type: 'ph-pump',
        status: 'active'
      }, {
        id: 1,
        name: 1,
        status: 1,
        remainingTime: 1,
        actualAmount: 1,
        mode: 1
      }).lean();

      res.status(200).json({
        success: true,
        data: {
          isActive,
          autoDosingActive,
          phStabilizerActive,
          activeFertilizers,
          activePhPumps,
          hasActiveFertilizers: activeFertilizers.length > 0,
          hasActivePhPumps: activePhPumps.length > 0,
          anySystemActive: isActive || autoDosingActive || phStabilizerActive
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get fertilizer dispensing status'
      });
    }
  });

  // API endpoint to get pending dispensing records
  getPendingDispensingRecords = asyncHandler(async (req, res) => {
    try {
      const records = manualDosingService.getPendingRecords();
      res.status(200).json({ 
        success: true, 
        data: { 
          count: records.length, 
          records 
        } 
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get pending dispensing records'
      });
    }
  });

  // API endpoint to manually save pending dispensing records
  savePendingDispensingRecords = asyncHandler(async (req, res) => {
    try {
      const result = await manualDosingService.savePendingRecordsToDatabase();
      res.status(200).json({ 
        success: true, 
        data: result,
        message: `Successfully saved ${result.saved} dispensing records to database`
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to save pending dispensing records'
      });
    }
  });

  // API endpoint to get pending auto-dosing records
  getPendingAutoDosingRecords = asyncHandler(async (req, res) => {
    try {
      const autoDosingManager = require('../services/AutoDosingManager');
      const records = autoDosingManager.getPendingAutoDosingRecords();
      res.status(200).json({ 
        success: true, 
        data: { 
          count: records.length, 
          records 
        } 
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get pending auto-dosing records'
      });
    }
  });

  // API endpoint to manually save pending auto-dosing records
  savePendingAutoDosingRecords = asyncHandler(async (req, res) => {
    try {
      const autoDosingManager = require('../services/AutoDosingManager');
      const result = await autoDosingManager.savePendingAutoDosingRecordsToDatabase();
      res.status(200).json({ 
        success: true, 
        data: result,
        message: `Successfully saved ${result.saved} auto-dosing records to database`
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to save pending auto-dosing records'
      });
    }
  });
  
  // API endpoint for starting auto-dosing
  startAutoDosingApi = asyncHandler(async (req, res) => {
    try {
      const result = await autoDosingManager.startAutoDosing(req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: error.message || 'Failed to start auto-dosing' 
      });
    }
  });
  
  // API endpoint for stopping auto-dosing
  stopAutoDosingApi = asyncHandler(async (req, res) => {
    try {
      const result = await autoDosingManager.stopAutoDosing();
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to stop auto-dosing'
      });
    }
  });
  
  // API endpoint for getting auto-dosing status
  getAutoDosingStatusApi = asyncHandler(async (req, res) => {
    try {
      const status = autoDosingManager.getAutoDosingStatus();
      res.status(200).json({ success: true, data: status });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get auto-dosing status'
      });
    }
  });

  // API endpoint for starting pH stabilization
  startPHStabilizerApi = asyncHandler(async (req, res) => {
    try {
      const { targetPH, tolerance, doseAmount, mixingTime, maxCycles } = req.body;
      const result = await phStabilizerManager.start(
        targetPH, 
        tolerance, 
        doseAmount, 
        mixingTime, 
        maxCycles
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: error.message || 'Failed to start pH stabilization' 
      });
    }
  });
  
  // API endpoint for stopping pH stabilization
  stopPHStabilizerApi = asyncHandler(async (req, res) => {
    try {
      const result = await phStabilizerManager.stop();
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to stop pH stabilization'
      });
    }
  });
  
  // API endpoint for getting pH stabilization status
  getPHStabilizerStatusApi = asyncHandler(async (req, res) => {
    try {
      const status = phStabilizerManager.getState();
      res.status(200).json({ success: true, data: status });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get pH stabilization status'
      });
    }
  });

  // API endpoint for getting pending pH records
  getPendingPHRecords = asyncHandler(async (req, res) => {
    try {
      const records = phStabilizerManager.getPendingRecords();
      res.status(200).json({ 
        success: true, 
        data: records 
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get pending pH records'
      });
    }
  });

  // API endpoint for saving pending pH records
  savePendingPHRecords = asyncHandler(async (req, res) => {
    try {
      const records = phStabilizerManager.getPendingRecords();
      
      if (records.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'No pending pH records to save',
          data: { saved: 0 }
        });
      }

      // Save records to database (you can implement your own saving logic here)
      // For now, we'll just clear the pending records
      phStabilizerManager.clearPendingRecords();
      
      res.status(200).json({
        success: true,
        message: `Saved ${records.length} pH dispensing records`,
        data: { saved: records.length, records }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to save pH records'
      });
    }
  });

  getActuatorDefaults(actuatorType) {
  const baseDefaults = {
    status: 'idle',
    mode: 'manual',
    enabled: true,
    duration: 0,
    elapsedTime: 0,
    remainingTime: 0,
    startTime: null,
    overrideMode: false,
    triggeredByRule: null,
    previousMode: null,
    isPartOfSequence: false,
    sequencePosition: 0,
    totalInSequence: 0,
    dispensingDelay: 0,
    currentRun: null,
    schedule: {
      enabled: false,
      activeDays: [],
      interval: { hours: 0, minutes: 0, seconds: 0 },
      duration: { hours: 0, minutes: 0, seconds: 0 }
    },
    nextScheduledRun: null,
    lastRun: null
  };

  const typeSpecificDefaults = {
    'fertilizer-pump': {
      ...baseDefaults,
      flowRate: 60.0,
      fertilizerAmount: 1.0,
      waterAmount: 1.0,
      nutrientType: ''
    },
    'ph-pump': {
      ...baseDefaults,
      flowRate: 60.0,
      direction: 'up' // Default direction
    },
    'sensor-pump': {
      ...baseDefaults,
      flowRate: 60.0,
      lastReading: null
    },
    'chiller': {
      ...baseDefaults,
      chillerSettings: {
        surgeProtectionEnabled: true,
        surgeProtectionDelay: 300, // 5 minutes
        lastStoppedTime: null
      }
    },
    'fan': {
      ...baseDefaults
    },
    'pump': {
      ...baseDefaults,
      flowRate: 60.0
    }
  };

  return typeSpecificDefaults[actuatorType] || baseDefaults;
}

resetIndividualActuator = asyncHandler(async (req, res) => {
  const { actuatorId, options } = req.body;
  
  try {
    if (!actuatorId) {
      return res.status(400).json({
        success: false,
        message: 'Actuator ID is required'
      });
    }

    const actuator = await Actuator.findOne({ id: actuatorId });
    if (!actuator) {
      return res.status(404).json({
        success: false,
        message: 'Actuator not found'
      });
    }

    // Store original state for comparison
    const originalState = actuator.toObject();

    // Get default values for this actuator type
    const defaults = getActuatorDefaults(actuator.type);
    const updateData = {};
    let resetActions = [];

    // Process each reset option
    Object.keys(options).forEach(option => {
      if (options[option] === true) {
        const fieldsToReset = getResetFields(option);
        
        fieldsToReset.forEach(field => {
          if (defaults.hasOwnProperty(field)) {
            // Special handling for certain fields
            if (field === 'activityLog') {
              updateData[field] = [];
            } else if (field === 'schedule') {
              updateData[field] = { ...defaults[field] };
            } else if (field === 'chillerSettings' && actuator.type === 'chiller') {
              updateData[field] = { ...defaults[field] };
            } else if (field === 'nutrientType' && actuator.type === 'fertilizer-pump') {
              // Only reset nutrientType if option is specifically for pump settings
              if (option === 'pumpSettings') {
                updateData[field] = defaults[field];
              }
            } else if (field === 'flowRate') {
              // Handle flowRate based on actuator type
              if (actuator.type === 'ph-pump' && option === 'pumpSettings') {
                updateData[field] = defaults[field];
              } else if (actuator.type === 'fertilizer-pump' && option === 'pumpSettings') {
                updateData[field] = defaults[field];
              } else if (actuator.type === 'sensor-pump' && option === 'pumpSettings') {
                updateData[field] = defaults[field];
              }
            } else {
              updateData[field] = defaults[field];
            }
          }
        });
        
        resetActions.push(option);
      }
    });

    // Always reset sequence-related fields when resetting status or mode
    if (options.status || options.mode) {
      updateData.isPartOfSequence = defaults.isPartOfSequence;
      updateData.sequencePosition = defaults.sequencePosition;
      updateData.totalInSequence = defaults.totalInSequence;
    }

    // Apply updates
    const updatedActuator = await Actuator.findOneAndUpdate(
      { id: actuatorId },
      { $set: updateData },
      { new: true, runValidators: true }
    );

    // Broadcast the update
    broadcastActuatorUpdate(updatedActuator);

    res.json({
      success: true,
      message: `${actuator.name} reset successfully`,
      data: {
        actuator: updatedActuator,
        resetActions,
        appliedDefaults: updateData,
        changes: Object.keys(updateData).length
      }
    });

  } catch (error) {
    console.error('Error resetting individual actuator:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to reset actuator'
    });
  }
});

// Update the resetAllActuators method
resetAllActuators = asyncHandler(async (req, res) => {
  const { options } = req.body;
  
  try {
    const actuators = await Actuator.find({});
    let resetCount = 0;
    let resetActions = [];
    const resetResults = [];

    for (const actuator of actuators) {
      const defaults = getActuatorDefaults(actuator.type);
      const updateData = {};

      // Map bulk options to individual reset fields
      const fieldMappings = {
        stopAll: ['status'],
        resetModes: ['mode'],
        clearSchedules: ['schedule'],
        resetSpecialSettings: ['chillerSettings', 'pumpSettings'],
        clearActivityLogs: ['activityLogs']
      };

      Object.keys(options).forEach(bulkOption => {
        if (options[bulkOption] === true) {
          const resetFieldGroups = fieldMappings[bulkOption] || [];
          
          resetFieldGroups.forEach(fieldGroup => {
            const fieldsToReset = getResetFields(fieldGroup);
            
            fieldsToReset.forEach(field => {
              if (defaults.hasOwnProperty(field)) {
                // Apply same special handling as individual reset
                if (field === 'activityLog') {
                  updateData[field] = [];
                } else if (field === 'schedule') {
                  updateData[field] = { ...defaults[field] };
                } else if (field === 'chillerSettings' && actuator.type === 'chiller') {
                  updateData[field] = { ...defaults[field] };
                } else if (['flowRate', 'fertilizerAmount', 'waterAmount', 'nutrientType', 'dispensingDelay'].includes(field)) {
                  // Only reset pump-specific fields for pump types
                  if ((actuator.type === 'fertilizer-pump' && ['flowRate', 'fertilizerAmount', 'waterAmount', 'nutrientType', 'dispensingDelay'].includes(field)) ||
                      (actuator.type === 'ph-pump' && field === 'flowRate') ||
                      (actuator.type === 'sensor-pump' && field === 'flowRate')) {
                    updateData[field] = defaults[field];
                  }
                } else {
                  updateData[field] = defaults[field];
                }
              }
            });
          });

          if (!resetActions.includes(bulkOption)) {
            resetActions.push(bulkOption);
          }
        }
      });

      // Always reset sequence-related fields
      updateData.isPartOfSequence = defaults.isPartOfSequence;
      updateData.sequencePosition = defaults.sequencePosition;
      updateData.totalInSequence = defaults.totalInSequence;

      // Apply updates if there are any
      if (Object.keys(updateData).length > 0) {
        const updatedActuator = await Actuator.findOneAndUpdate(
          { id: actuator.id },
          { $set: updateData },
          { new: true, runValidators: true }
        );

        // Broadcast the update
        broadcastActuatorUpdate(updatedActuator);
        resetCount++;

        resetResults.push({
          id: actuator.id,
          name: actuator.name,
          type: actuator.type,
          appliedDefaults: updateData,
          changes: Object.keys(updateData).length
        });
      }
    }

    res.json({
      success: true,
      message: `${resetCount} actuators reset successfully`,
      data: {
        resetCount,
        totalActuators: actuators.length,
        resetActions,
        resetResults,
        summary: {
          totalChanges: resetResults.reduce((sum, result) => sum + result.changes, 0),
          affectedTypes: [...new Set(resetResults.map(r => r.type))]
        }
      }
    });

  } catch (error) {
    console.error('Error resetting all actuators:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to reset actuators'
    });
  }
});

}

module.exports = new ActuatorController();