const { Actuator } = require('../models/Actuator');
const { broadcastActuatorUpdate, broadcastFertilizerProgress } = require('./websocket');

// State management
let fertilizerDispensingProcess = {
  active: false,
  stopRequested: false,
  sensorPumpActive: false
};

// Temporary storage for successful dispensing events
let pendingDispensingRecords = [];

// Helper function to create a simple dispensing process
function createSimpleDispensingProcess(fertilizers) {
  return {
    active: true,
    stopRequested: false,
    currentStep: 0,
    completedIds: new Set(),
    waitingIds: new Set(fertilizers.map(f => f.id)),
    currentId: null
  };
}

class ManualDosingService {
  constructor() {
    // Empty constructor
  }

  // Get reference to ActuatorController - avoid circular dependencies
  getActuatorController() {
    return require('../controllers/ActuatorController');
  }

  // CRITICAL FIX: Enhanced method to check if fertilizer dispensing is active
  isFertilizerDispensingActive() {
    // Check manual fertilizer dispensing
    const manualActive = fertilizerDispensingProcess.active;
    
    // Check auto-dosing - use proper error handling for compatibility
    let autoActive = false;
    try {
      const autoDosingManager = require('./AutoDosingManager');
      // Check if getState method exists before calling it
      if (typeof autoDosingManager.getState === 'function') {
        autoActive = autoDosingManager.getState().active;
      } else {
        // Fallback to direct state access if getState doesn't exist
        autoActive = autoDosingManager.state && autoDosingManager.state.active;
      }
    } catch (error) {
      console.warn('Error checking auto-dosing state:', error.message);
    }

    return manualActive || autoActive;
  }

  // Check if a specific fertilizer is currently dispensing
  isFertilizerCurrentlyDispensing(fertilizerId) {
    return fertilizerDispensingProcess.currentId === fertilizerId;
  }

  // Check if a fertilizer is waiting to dispense
  isFertilizerWaiting(fertilizerId) {
    return fertilizerDispensingProcess.waitingIds.has(fertilizerId);
  }

  validateFertilizerState() {
    if (!fertilizerDispensingProcess.active) return true;
    
    // Check for any completed fertilizers in waiting list
    const waitingArray = Array.from(fertilizerDispensingProcess.waitingIds);
    const completedArray = Array.from(fertilizerDispensingProcess.completedIds);
    
    const invalidWaiting = waitingArray.filter(id => completedArray.includes(id));
    
    if (invalidWaiting.length > 0) {
      console.error('CRITICAL STATE ERROR: Completed fertilizers found in waiting list:', invalidWaiting);
      
      // Force fix the state
      invalidWaiting.forEach(id => {
        fertilizerDispensingProcess.waitingIds.delete(id);
      });
      
      return false;
    }
    
    return true;
  }

  // Store successful dispensing event temporarily for batch processing
  storeDispensingRecord(fertilizerId, amount, duration, actualAmount = null) {
    const record = {
      fertilizerId,
      requestedAmount: amount,
      actualAmount: actualAmount || amount,
      duration,
      timestamp: new Date(),
      success: true
    };
    
    pendingDispensingRecords.push(record);
    
    return record;
  }

  // Get pending records for review
  getPendingRecords() {
    return [...pendingDispensingRecords];
  }

  // Save all pending records to database
  async savePendingRecordsToDatabase() {
    if (pendingDispensingRecords.length === 0) {
      console.log('No pending dispensing records to save');
      return { saved: 0, records: [] };
    }

    const recordsToSave = [...pendingDispensingRecords];
    console.log(`Saving ${recordsToSave.length} dispensing records to database`);

    try {
      // Here you can implement your database saving logic
      // For example, saving to a DispensingHistory model
      const savedRecords = [];
      
      for (const record of recordsToSave) {
        // You can create a database model for this if needed
        // For now, we'll just log it as activity
        const actuatorController = this.getActuatorController();
        
        try {
          // Save as activity log entry with dispensing details
          const activityData = {
            actuatorId: record.fertilizerId,
            action: 'dispense_completed',
            details: {
              requestedAmount: record.requestedAmount,
              actualAmount: record.actualAmount,
              duration: record.duration,
              efficiency: ((record.actualAmount / record.requestedAmount) * 100).toFixed(1) + '%'
            },
            timestamp: record.timestamp,
            triggeredBy: 'system',
            type: 'auto'
          };

          // Save detailed log entry
          await actuatorController.logActivity(record.fertilizerId, activityData);
          savedRecords.push(record);
        } catch (saveError) {
          // Skip failed records
        }
      }

      // Clear the pending records after successful save
      pendingDispensingRecords = [];
      
      return { saved: savedRecords.length, records: savedRecords };
      
    } catch (error) {
      throw error;
    }
  }

  async handleCombinedFertilizer(data) {
    try {
      const { fertilizers, dispensingDelay } = data;
      const actuatorController = this.getActuatorController();
      
      if (!Array.isArray(fertilizers) || fertilizers.length === 0)
        throw new Error('No fertilizers specified');

      // CRITICAL FIX: Check if dispensing is already active and prevent re-entry
      if (fertilizerDispensingProcess.active) {
        console.warn('Fertilizer dispensing already active, ignoring new request');
        return { status: 'already_active', message: 'Fertilizer dispensing is already in progress' };
      }

      await actuatorController.findAndDisableIrrigationPump();
      await actuatorController.findAndActivateSensorPump();

      // Set global state with proper initialization
      fertilizerDispensingProcess = createSimpleDispensingProcess(fertilizers);

      // CRITICAL FIX: Validate the state was created properly
      if (!fertilizerDispensingProcess.waitingIds || !fertilizerDispensingProcess.completedIds) {
        throw new Error('Failed to initialize fertilizer dispensing process');
      }

      broadcastFertilizerProgress({
        isDispensing: true,
        manualMode: true,
        currentStep: 0,
        totalSteps: fertilizers.length,
        waitingFertilizerIds: Array.from(fertilizerDispensingProcess.waitingIds),
      });

      const results = [];

      for (let i = 0; i < fertilizers.length; i++) {
        // CRITICAL FIX: Check if process was stopped or state is invalid
        if (fertilizerDispensingProcess.stopRequested || !fertilizerDispensingProcess.active) {
          console.log('Fertilizer dispensing stopped by user request');
          break;
        }

        const fert = fertilizers[i];
        
        // CRITICAL FIX: Validate fertilizer object
        if (!fert || !fert.id) {
          console.warn('Invalid fertilizer object, skipping:', fert);
          continue;
        }

        // CRITICAL FIX: Check if already completed (prevent re-dispensing)
        if (fertilizerDispensingProcess.completedIds.has(fert.id)) {
          console.log(`Fertilizer ${fert.id} already completed, skipping`);
          continue;
        }

        fertilizerDispensingProcess.currentStep = i + 1;
        fertilizerDispensingProcess.currentId = fert.id;
        
        // CRITICAL FIX: Only remove from waiting if it exists
        if (fertilizerDispensingProcess.waitingIds.has(fert.id)) {
          fertilizerDispensingProcess.waitingIds.delete(fert.id);
        }

        try {
          const actuator = await Actuator.findOne({ id: fert.id });
          if (!actuator) {
            console.warn(`Actuator not found for fertilizer ${fert.id}`);
            results.push({ id: fert.id, error: 'Actuator not found', completed: false });
            continue;
          }

          const flowRate = actuator?.flowRate || 30;
          const amount = fert.amount || 5;
          const duration = Math.ceil((amount / flowRate) * 60);

          // Note: startActivityLog will be called by updateStatus when setting status to 'active'
          await actuatorController.updateStatus(fert.id, {
            status: 'active',
            mode: 'manual',
            duration,
            remainingTime: duration,
            startTime: new Date(),
            actualAmount: amount,
            dispensingType: 'manual', // Combined fertilizer is manual mode with user-specified amounts
            manualDispensingActive: true,
            partOfCombinedDispensing: true,
            triggeredBy: 'user', // User-triggered for manual mode
            description: `Combined fertilizer dispensing ${amount}mL`
          });

          broadcastFertilizerProgress({
            isDispensing: true,
            manualMode: true,
            currentStep: i + 1,
            totalSteps: fertilizers.length,
            currentFertilizer: fert.id,
            remainingTime: duration,
            waitingFertilizerIds: Array.from(fertilizerDispensingProcess.waitingIds),
            dispensingFertilizerIds: [fert.id]
          });

          const endTime = Date.now() + duration * 1000;
          while (Date.now() < endTime && !fertilizerDispensingProcess.stopRequested && fertilizerDispensingProcess.active) {
            await new Promise(r => setTimeout(r, 1000));
          }

          // Note: endActivityLog will be called by updateStatus when setting status to 'idle'
          // Store successful dispensing record temporarily (for performance)
          this.storeDispensingRecord(fert.id, amount, duration, amount);

          await actuatorController.updateStatus(fert.id, {
            status: 'idle',
            mode: 'manual',
            actualDuration: duration,
            actualAmount: amount,
            dispensingType: 'manual', // Combined fertilizer is manual mode with user-specified amounts
            manualDispensingActive: false,
            partOfCombinedDispensing: false,
            triggeredBy: 'user'
          });

          // CRITICAL FIX: Mark as completed to prevent re-dispensing
          fertilizerDispensingProcess.completedIds.add(fert.id);

          results.push({
            id: fert.id,
            amount,
            duration,
            completed: true,
            timestamp: new Date().toISOString()
          });

          // CRITICAL FIX: Check if process was stopped before delay
          if (fertilizerDispensingProcess.stopRequested || !fertilizerDispensingProcess.active) {
            console.log('Process stopped during fertilizer dispensing');
            break;
          }

          // Delay between fertilizers
          if (i < fertilizers.length - 1 && dispensingDelay > 0) {
            const delayEnd = Date.now() + dispensingDelay * 1000;
            let delayRemaining = dispensingDelay;
            
            // Broadcast initial delay countdown
            broadcastFertilizerProgress({
              isDispensing: true,
              manualMode: true,
              currentStep: i + 1,
              totalSteps: fertilizers.length,
              isDelaying: true,
              delayCountdown: delayRemaining,
              remainingTime: delayRemaining,
              waitingFertilizerIds: Array.from(fertilizerDispensingProcess.waitingIds),
              dispensingFertilizerIds: []
            });
            
            while (Date.now() < delayEnd && !fertilizerDispensingProcess.stopRequested && fertilizerDispensingProcess.active) {
              await new Promise(r => setTimeout(r, 1000));
              delayRemaining = Math.max(0, Math.ceil((delayEnd - Date.now()) / 1000));
              
              // Broadcast updated countdown every second
              if (delayRemaining > 0) {
                broadcastFertilizerProgress({
                  isDispensing: true,
                  manualMode: true,
                  currentStep: i + 1,
                  totalSteps: fertilizers.length,
                  isDelaying: true,
                  delayCountdown: delayRemaining,
                  remainingTime: delayRemaining,
                  waitingFertilizerIds: Array.from(fertilizerDispensingProcess.waitingIds),
                  dispensingFertilizerIds: []
                });
              }
            }
          }
        } catch (err) {
          console.error(`Error dispensing fertilizer ${fert.id}:`, err);
          
          // Clean up on error - end activity log properly
          await actuatorController.endActivityLog(fert.id).catch(() => {});
          await actuatorController.updateStatus(fert.id, {
            status: 'idle',
            mode: 'manual',
            manualDispensingActive: false,
            partOfCombinedDispensing: false,
            triggeredBy: 'user'
          }).catch(() => {});

          // CRITICAL FIX: Still mark as completed even on error to prevent retry
          fertilizerDispensingProcess.completedIds.add(fert.id);

          results.push({ 
            id: fert.id, 
            error: err.message, 
            completed: false, 
            timestamp: new Date().toISOString() 
          });
        }
      }

      // CRITICAL FIX: Always cleanup and reset state
      await actuatorController.restoreIrrigationPumpMode().catch(() => {});
      await actuatorController.keepSensorPumpActive().catch(() => {});

      broadcastFertilizerProgress({
        isDispensing: false,
        manualMode: true,
        completed: !fertilizerDispensingProcess.stopRequested,
        stopped: fertilizerDispensingProcess.stopRequested,
        waitingFertilizerIds: [],
        completedFertilizerIds: Array.from(fertilizerDispensingProcess.completedIds)
      });

      // Save all pending dispensing records to database
      try {
        const saveResult = await this.savePendingRecordsToDatabase();
      } catch (saveError) {
        // Continue with cleanup even if save fails
      }

      // CRITICAL FIX: Reset state properly to prevent re-entry
      fertilizerDispensingProcess = { 
        active: false, 
        stopRequested: false, 
        sensorPumpActive: false,
        completedIds: new Set(),
        waitingIds: new Set(),
        currentId: null,
        currentStep: 0
      };

      return { fertilizers: results };
    } catch (error) {
      console.error('Combined fertilizer error:', error);
      const actuatorController = this.getActuatorController();
      
      // CRITICAL FIX: Always cleanup on error
      await actuatorController.restoreIrrigationPumpMode().catch(() => {});
      await actuatorController.keepSensorPumpActive().catch(() => {});
      
      broadcastFertilizerProgress({
        isDispensing: false,
        manualMode: true,
        error: error.message,
        waitingFertilizerIds: [],
        completedFertilizerIds: [],
      });
      
      // Save any pending dispensing records even on error
      try {
        const saveResult = await this.savePendingRecordsToDatabase();
      } catch (saveError) {
        // Continue with cleanup even if save fails
      }
      
      // CRITICAL FIX: Reset state on error
      fertilizerDispensingProcess = { 
        active: false, 
        stopRequested: false, 
        sensorPumpActive: false,
        completedIds: new Set(),
        waitingIds: new Set(),
        currentId: null,
        currentStep: 0
      };
      
      throw error;
    }
  }

  async stopFertilizerDispensing() {
    try {
      console.log('Stopping fertilizer dispensing process...');
      const actuatorController = this.getActuatorController();
      
      // CRITICAL FIX: Set stop flag and deactivate
      fertilizerDispensingProcess.stopRequested = true;
      fertilizerDispensingProcess.active = false;
      
      // Find any active fertilizer pumps and stop them
      const activePumps = await Actuator.find({ 
        type: 'fertilizer-pump',
        status: 'active'
      });
      
      console.log(`Found ${activePumps.length} active fertilizer pumps to stop`);
      
      // Create promises array for stopping all pumps in parallel
      const stopPromises = activePumps.map(pump => 
        actuatorController.updateStatus(pump.id, {
          status: 'idle',
          mode: 'manual',
          manualDispensingActive: false,
          partOfCombinedDispensing: false,
          triggeredBy: 'user'
        }).catch(err => {
          console.warn(`Failed to stop pump ${pump.id}:`, err.message);
          return null;
        })
      );
      
      // Wait for all stop operations to complete
      await Promise.all(stopPromises);
      
      // CRITICAL FIX: Always restore irrigation pump to its previous mode
      try {
        const irrigationResult = await actuatorController.restoreIrrigationPumpMode();
        if (irrigationResult) {
          console.log('Irrigation pump mode restored successfully');
        }
      } catch (pumpError) {
        console.error('Error restoring irrigation pump:', pumpError);
      }
      
      // CRITICAL FIX: Keep sensor pump active when dispensing is stopped
      try {
        const sensorResult = await actuatorController.keepSensorPumpActive();
        if (sensorResult) {
          console.log('Sensor pump kept active successfully');
        }
      } catch (pumpError) {
        console.error('Error keeping sensor pump active:', pumpError);
      }

      // Get current EC values from auto-dosing manager
      const autoDosingManager = require('./AutoDosingManager');
      const autoDosingState = autoDosingManager.getState();

      // Broadcast stop completion
      broadcastFertilizerProgress({
        isDispensing: false,
        stopped: true,
        waitingFertilizerIds: [],
        currentEC: autoDosingState.currentEC,
        targetEC: autoDosingState.targetEC
      });

      // Save any pending dispensing records before resetting state
      try {
        const saveResult = await this.savePendingRecordsToDatabase();
      } catch (saveError) {
        // Continue with cleanup even if save fails
      }

      // CRITICAL FIX: Reset the global state completely
      fertilizerDispensingProcess = {
        active: false,
        stopRequested: false,
        sensorPumpActive: false,
        completedIds: new Set(),
        waitingIds: new Set(),
        currentId: null,
        currentStep: 0
      };
      
      console.log('Fertilizer dispensing process stopped successfully');
      
      return {
        status: 'stopped',
        timestamp: new Date().toISOString(),
        message: 'Fertilizer dispensing process stopped successfully'
      };
    } catch (error) {
      console.error('Error stopping fertilizer dispensing:', error);
      const actuatorController = this.getActuatorController();

      // Emergency pump restoration
      try {
        await actuatorController.restoreIrrigationPumpMode();
        await actuatorController.keepSensorPumpActive();
      } catch (pumpError) {
        console.error('Failed to manage pumps after stop error:', pumpError);
      }
      
      // Save any pending dispensing records even during stop error
      try {
        const saveResult = await this.savePendingRecordsToDatabase();
      } catch (saveError) {
        // Continue with cleanup even if save fails
      }
      
      // CRITICAL FIX: Reset UI state even if there was an error
      fertilizerDispensingProcess = {
        active: false,
        stopRequested: false,
        sensorPumpActive: false,
        completedIds: new Set(),
        waitingIds: new Set(),
        currentId: null,
        currentStep: 0
      };
      
      throw error;
    }
  }
}

// Create a singleton instance
const manualDosingService = new ManualDosingService();

module.exports = manualDosingService;
