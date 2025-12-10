const autoDosingLogger = require('../utils/autoDosingLogger');
const { Actuator } = require('../models/Actuator');
const { Sensor } = require('../models/Sensor');
const { broadcastFertilizerProgress } = require('./websocket');

// Temporary storage for successful dispensing events in auto-dosing
let pendingAutoDosingRecords = [];

class AutoDosingManager {
  constructor() {
    // Simplified state with only essential properties
    this.state = {
      active: false,
      targetEC: null,
      currentEC: null,
      tolerance: 0.1,
      mixingTime: 300,
      fertilizers: [],
      doseAmount: 5,
      maxCycles: 20,
      currentCycle: 0
    };
    
    this.timer = null;
    this.lastValidEC = null;
  }
  
  // Add missing getState method to fix compatibility with other services
  getState() {
    return { 
      ...this.state,
      // Add additional properties needed by other systems
      active: this.state.active,
      dispensingInProgress: this.state.dispensing,
      inMixingPhase: this.state.mixing,
      lastValidEC: this.lastValidEC,
      clients: { size: 0 }, // Maintain compatibility with old implementation
      mixingTimeRemaining: this.state.mixing ? this.state.mixingTime : 0
    };
  }
  
  // Get reference to ActuatorController
  getActuatorController() {
    return require('../controllers/ActuatorController');
  }
  
  // Store successful auto-dosing dispensing event temporarily for batch processing
  storeAutoDosingRecord(fertilizerId, amount, duration, cycle, actualAmount = null) {
    const record = {
      fertilizerId,
      requestedAmount: amount,
      actualAmount: actualAmount || amount,
      duration,
      cycle,
      timestamp: new Date(),
      success: true,
      type: 'auto-dosing'
    };
    
    pendingAutoDosingRecords.push(record);
    
    return record;
  }

  // Get pending auto-dosing records for review
  getPendingAutoDosingRecords() {
    return [...pendingAutoDosingRecords];
  }

  // Save all pending auto-dosing records to database
  async savePendingAutoDosingRecordsToDatabase() {
    if (pendingAutoDosingRecords.length === 0) {
      return { saved: 0, records: [] };
    }

    const recordsToSave = [...pendingAutoDosingRecords];
    
    // Clear pending records immediately to prevent blocking stop operation
    pendingAutoDosingRecords = [];

    try {
      const savedRecords = [];
      const actuatorController = this.getActuatorController();
      
      // Process records in batches to prevent blocking
      const batchSize = 5;
      for (let i = 0; i < recordsToSave.length; i += batchSize) {
        const batch = recordsToSave.slice(i, i + batchSize);
        
        // Process batch in parallel but limit concurrency
        const batchPromises = batch.map(async (record) => {
          try {
            // Save as activity log entry with auto-dosing details
            const activityData = {
              actuatorId: record.fertilizerId,
              action: 'auto_dose_completed',
              details: {
                requestedAmount: record.requestedAmount,
                actualAmount: record.actualAmount,
                duration: record.duration,
                cycle: record.cycle,
                efficiency: ((record.actualAmount / record.requestedAmount) * 100).toFixed(1) + '%'
              },
              timestamp: record.timestamp,
              triggeredBy: 'system',
              type: 'auto'
            };

            // Save to activity log
            await actuatorController.logActivity(record.fertilizerId, activityData);
            return record;
          } catch (saveError) {
            // Skip failed records but don't block the process
            return null;
          }
        });
        
        const batchResults = await Promise.allSettled(batchPromises);
        batchResults.forEach(result => {
          if (result.status === 'fulfilled' && result.value) {
            savedRecords.push(result.value);
          }
        });
        
        // Small delay between batches to prevent overwhelming the system
        if (i + batchSize < recordsToSave.length) {
          await new Promise(resolve => setTimeout(resolve, 10));
        }
      }
      
      return { saved: savedRecords.length, records: savedRecords };
      
    } catch (error) {
      // Don't throw error during stop operation to prevent blocking
      console.error('Error saving auto-dosing records:', error);
      return { saved: 0, records: [], error: error.message };
    }
  }
  
  // Simple method to update state and broadcast
  updateState(updates) {
    this.state = { ...this.state, ...updates };
    this.broadcastState();
    return this.state;
  }
  
  // Broadcast current state to clients
  broadcastState() {
    try {
      // CRITICAL FIX: Log the state we're broadcasting
      autoDosingLogger.info(`Broadcasting state: active=${this.state.active}, dispensing=${this.state.dispensing}, mixing=${this.state.mixing}, currentEC=${this.state.currentEC}, targetEC=${this.state.targetEC}, cycle=${this.state.currentCycle}/${this.state.maxCycles}`);
      
      // Add more information in the broadcast to ensure UI updates correctly
      broadcastFertilizerProgress({
        isDispensing: this.state.dispensing,
        autoDosingMode: true,
        autoDosingActive: this.state.active,
        inMixingPhase: this.state.mixing,
        mixingTimeRemaining: this.state.mixing ? this.state.mixingTime : 0,
        currentEC: this.state.currentEC,
        targetEC: this.state.targetEC,
        currentCycle: this.state.currentCycle,
        maxCycles: this.state.maxCycles,
        waterVolume: this.state.waterVolume || 100,
        tolerance: this.state.tolerance,
        doseAmount: this.state.doseAmount,
        fertilizers: this.state.fertilizers,
        // Add status indicators
        status: this.state.dispensing ? 'dispensing' : (this.state.mixing ? 'mixing' : 'waiting'),
        // Add timestamp to force UI refresh
        timestamp: Date.now()
      });
    } catch (error) {
      autoDosingLogger.error(`Error broadcasting: ${error.message}`);
    }
  }
  
  // Start auto-dosing with simplified flow
  async startAutoDosing(config) {
    try {
 if (!config.targetEC || !config.fertilizers) {
      throw new Error('Missing required fields');
    }
    
    const targetEC = parseFloat(config.targetEC);
    
    // FIXED: Use EC value from frontend if available, otherwise try to get from sensor
    let currentEC;
    if (config.currentEC !== undefined && config.currentEC !== null) {
      currentEC = parseFloat(config.currentEC);
      // Normalize EC from μS/cm to mS/cm if needed
      if (currentEC > 100) {
        currentEC = currentEC / 1000;
      }
      this.lastValidEC = currentEC; // Store as last valid EC
      autoDosingLogger.info(`Using EC value from frontend: ${currentEC}`);
    } else {
      currentEC = await this.getEC();
      autoDosingLogger.info(`Using EC value from sensor: ${currentEC}`);
    }
    
    autoDosingLogger.info(`Starting auto-dosing - Current EC: ${currentEC}, Target EC: ${targetEC}`);
    
    if (targetEC <= currentEC) {
      throw new Error(`Target EC (${targetEC}) must be greater than current EC (${currentEC})`);
    }
    
    // If already active, stop first
    if (this.state.active) {
      await this.stopAutoDosing();
    }
      
      // Setup auto-dosing
      const actuatorController = this.getActuatorController();
      await actuatorController.findAndDisableIrrigationPump();
      await actuatorController.findAndActivateSensorPump();
      
      // CRITICAL FIX: Ensure fertilizers have the selectedAuto property
      const enhancedFertilizers = config.fertilizers.map(f => ({
        ...f,
        selectedAuto: f.selectedAuto === undefined ? true : f.selectedAuto
      }));
      
      autoDosingLogger.info(`Configured fertilizers: ${JSON.stringify(enhancedFertilizers.map(f => ({
        id: f.id, 
        name: f.name, 
        selectedAuto: f.selectedAuto
      })))}`);
      
      // Update state
this.updateState({
  active: true,
  targetEC: targetEC,
  currentEC: currentEC,
  fertilizers: enhancedFertilizers,
  doseAmount: config.incrementalDoseAmount || 5,
  // FIXED: Use mixing time from frontend settings
  mixingTime: config.mixingTime || (config.settings && config.settings.mixingTime) || 300,
  maxCycles: config.maxCycles || (config.settings && config.settings.maxCycles) || 20,
  tolerance: config.tolerance || (config.settings && config.settings.ecTolerance) || 0.1,
  currentCycle: 0,
  // CRITICAL FIX: Reset all states
  dispensing: false,
  mixing: false
});
      
      // Start the cycle - delay by 2 seconds to ensure UI updates
      await new Promise(resolve => setTimeout(resolve, 2000));
      await this.runDosingCycle();
      
      return {
        status: 'started',
        message: 'Auto-dosing started',
        currentEC: currentEC,
        targetEC: targetEC
      };
    } catch (error) {
      autoDosingLogger.error(`Start error: ${error.message}`);
      await this.stopAutoDosing();
      throw error;
    }
  }
  
  // Stop auto-dosing
  async stopAutoDosing() {
    try {
      if (!this.state.active) return { status: 'not_active' };
      
      // Clear timer immediately
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      
      // Update state immediately to indicate stopping
      this.updateState({
        active: false,
        dispensing: false,
        mixing: false
      });
      
      // Clean up pumps asynchronously but don't block the response
      const actuatorController = this.getActuatorController();
      
      // Start cleanup operations in parallel
      const cleanupPromises = [];
      
      // Stop active fertilizer pumps
      cleanupPromises.push(
        Actuator.find({ type: 'fertilizer-pump', status: 'active' })
          .then(activePumps => {
            return Promise.allSettled(
              activePumps.map(pump => 
                actuatorController.updateStatus(pump.id, {
                  status: 'idle',
                  mode: 'manual'
                }).catch(() => {})
              )
            );
          })
          .catch(() => {})
      );
      
      // Restore infrastructure
      cleanupPromises.push(
        actuatorController.restoreIrrigationPumpMode().catch(() => {})
      );
      cleanupPromises.push(
        actuatorController.keepSensorPumpActive().catch(() => {})
      );
      
      // Save pending records asynchronously without blocking
      cleanupPromises.push(
        this.savePendingAutoDosingRecordsToDatabase().catch(saveError => {
          console.error('Error saving pending records during stop:', saveError);
        })
      );
      
      // Don't wait for cleanup operations to complete - return immediately
      // Let cleanup operations complete in background
      Promise.allSettled(cleanupPromises).then(() => {
        console.log('Auto-dosing cleanup completed');
      });
      
      // Reset cycle counter
      this.updateState({ currentCycle: 0 });
      
      return { status: 'stopped', message: 'Auto-dosing stopped immediately' };
      
    } catch (error) {
      console.error(`Stop error: ${error.message}`);
      
      // Ensure state is updated even if error occurs
      this.updateState({ active: false, dispensing: false, mixing: false });
      
      // Try to save pending records without blocking
      this.savePendingAutoDosingRecordsToDatabase().catch(() => {});
      
      return { status: 'stopped', message: 'Auto-dosing stopped with errors' };
    }
  }
  
  // Simplified EC reading
async getEC() {
  try {
    // Always fetch the latest Sensor document
    const latestSensor = await require('../models/Sensor').Sensor.findOne().sort({ timestamp: -1 });
    let ecValue = null;

    if (
      latestSensor &&
      latestSensor.readings &&
      latestSensor.readings.ec &&
      latestSensor.readings.ec.value !== undefined &&
      latestSensor.readings.ec.value !== null
    ) {
      ecValue = parseFloat(latestSensor.readings.ec.value);
    }

    if (ecValue === null || isNaN(ecValue)) {
      autoDosingLogger.warn('No EC sensor reading available. Using last valid EC: ' + this.lastValidEC);
      return this.lastValidEC !== null ? this.lastValidEC : undefined;
    }

    // Convert to mS/cm if needed
    if (ecValue > 100) ecValue = ecValue / 1000;

    if (ecValue > 0.01) {
      this.lastValidEC = ecValue;
      return ecValue;
    } else {
      autoDosingLogger.warn(`EC reading too low or zero (${ecValue}), using last valid EC: ${this.lastValidEC}`);
      return this.lastValidEC !== null ? this.lastValidEC : undefined;
    }
  } catch (error) {
    autoDosingLogger.error(`EC reading error: ${error.message}`);
    return this.lastValidEC !== null ? this.lastValidEC : undefined;
  }
}
  // Improved runDosingCycle with better debugging and fertilizer handling
  async runDosingCycle() {
  if (!this.state.active) return;
  
  try {
    // FIXED: Simplify EC reading and ensure we get a valid value
    let currentEC = await this.getEC();
    
    // If EC is undefined but we have a last valid reading, use that
    if (currentEC === undefined && this.lastValidEC !== null) {
      currentEC = this.lastValidEC;
      autoDosingLogger.info(`Using last valid EC reading: ${currentEC}`);
    }
    
    // Update state with current EC
    if (currentEC !== undefined) {
      this.updateState({ currentEC });
    }
    
    autoDosingLogger.info(`Auto-dosing cycle check - Current EC: ${currentEC}, Target EC: ${this.state.targetEC}, Cycle: ${this.state.currentCycle}/${this.state.maxCycles}`);

      // Check if target reached
      if (this.state.targetEC - currentEC <= this.state.tolerance) {
        // Save pending records before stopping
        try {
          const saveResult = await this.savePendingAutoDosingRecordsToDatabase();
        } catch (saveError) {
          // Continue with stop even if save fails
        }
        await this.stopAutoDosing();
        return;
      }
      
      // Check if max cycles reached
      if (this.state.currentCycle >= this.state.maxCycles) {
        // Save pending records before stopping
        try {
          const saveResult = await this.savePendingAutoDosingRecordsToDatabase();
        } catch (saveError) {
          // Continue with stop even if save fails
        }
        await this.stopAutoDosing();
        return;
      }
      
      // CRITICAL FIX: Check if we have fertilizers before continuing
      if (!this.state.fertilizers || !Array.isArray(this.state.fertilizers) || this.state.fertilizers.length === 0) {
        autoDosingLogger.error('No fertilizers defined for auto-dosing');
        this.updateState({ dispensing: false, mixing: false });
        return;
      }
      
      // CRITICAL FIX: Verify at least one fertilizer is selected or auto-select all
      const hasSelectedFertilizers = this.state.fertilizers.some(f => f.selectedAuto === true);
      if (!hasSelectedFertilizers) {
        autoDosingLogger.warn('No fertilizers selected for auto-dosing. Auto-selecting all fertilizers.');
        // Auto-select all fertilizers
        this.updateState({
          fertilizers: this.state.fertilizers.map(f => ({...f, selectedAuto: true}))
        });
        autoDosingLogger.info(`Auto-selected ${this.state.fertilizers.length} fertilizers for dosing`);
      }
      
      // Increment cycle count
      this.updateState({ 
        currentCycle: this.state.currentCycle + 1,
        dispensing: true,
        mixing: false
      });
      
      autoDosingLogger.info(`Starting fertilizer dispensing cycle ${this.state.currentCycle}`);
      
      // Dispense fertilizers
      const dispensingResult = await this.dispenseFertilizers();
      
      if (dispensingResult === false) {
        autoDosingLogger.error('Fertilizer dispensing failed or no fertilizers selected');
        this.updateState({ dispensing: false, mixing: false });
        
        // Try again in 30 seconds
        this.timer = setTimeout(() => this.runDosingCycle(), 30000);
        return;
      }
      
      // Start mixing phase
      autoDosingLogger.info(`Starting mixing phase for ${this.state.mixingTime} seconds`);
      this.updateState({ 
        dispensing: false,
        mixing: true
      });
      
      // Wait for mixing, then check EC again
      this.timer = setTimeout(() => {
        autoDosingLogger.info('Mixing phase complete, checking EC again');
        this.updateState({ mixing: false });
        this.runDosingCycle();
      }, this.state.mixingTime * 1000);
      
    } catch (error) {
      autoDosingLogger.error(`Dosing cycle error: ${error.message}`);
      this.updateState({ dispensing: false, mixing: false });
      
      // Save any pending records even on error
      try {
        const saveResult = await this.savePendingAutoDosingRecordsToDatabase();
      } catch (saveError) {
        // Continue with error handling even if save fails
      }
      
      // Try again in 60 seconds if still active
      if (this.state.active) {
        autoDosingLogger.info('Scheduling retry after error');
        this.timer = setTimeout(() => this.runDosingCycle(), 60000);
      }
    }
  }
  
  // Enhanced dispenseFertilizers with better debugging and error handling
  async dispenseFertilizers() {
    try {
      const actuatorController = this.getActuatorController();
      const doseAmount = this.state.doseAmount;
      
      // CRITICAL FIX: Log the entire fertilizers array for debugging
      autoDosingLogger.info(`Fertilizers configuration: ${JSON.stringify(this.state.fertilizers.map(f => ({
        id: f.id,
        name: f.name,
        selectedAuto: f.selectedAuto
      })))}`);
      
      // Filter selected fertilizers
      const selectedFertilizers = this.state.fertilizers
        .filter(f => f.selectedAuto === true) // Explicitly check for true
        .map(f => ({
          id: f.id,
          name: f.name || `Fertilizer ${f.id}`,
          amount: doseAmount
        }));
      
      // CRITICAL FIX: Better logging for selected fertilizers
      autoDosingLogger.info(`Selected fertilizers: ${selectedFertilizers.length}. Details: ${JSON.stringify(selectedFertilizers)}`);
      
      if (selectedFertilizers.length === 0) {
        autoDosingLogger.warn('No fertilizers selected for auto-dosing');
        
        // Auto-select all fertilizers as fallback
        if (this.state.fertilizers.length > 0) {
          const autoSelected = this.state.fertilizers.map(f => ({
            id: f.id,
            name: f.name || `Fertilizer ${f.id}`,
            amount: doseAmount
          }));
          
          autoDosingLogger.info(`Auto-selected all fertilizers: ${JSON.stringify(autoSelected.map(f => f.name))}`);
          
          // Update state with all fertilizers selected
          this.updateState({
            fertilizers: this.state.fertilizers.map(f => ({...f, selectedAuto: true}))
          });
          
          // Use auto-selected fertilizers
          return this.dispenseFertilizers();
        }
        
        return false;
      }
      
      // Dispense each fertilizer sequentially
for (const fert of selectedFertilizers) {
  if (!this.state.active) {
    autoDosingLogger.warn('Auto-dosing deactivated during dispensing');
    break;
  }

  // CRITICAL FIX: Debug logging
  autoDosingLogger.info(`Dispensing fertilizer ${fert.name} (${fert.id}), amount: ${fert.amount}mL`);

  // Find fertilizer actuator
  const fertilizer = await Actuator.findOne({ id: fert.id });

  if (!fertilizer) {
    autoDosingLogger.error(`Fertilizer ${fert.id} not found in database`);
    continue;
  }

  // Calculate run time based on flow rate (no extra time added)
  const flowRate = fertilizer.flowRate || 60; // mL/min
  const flowRatePerSecond = flowRate / 60;
  const runTimeMs = (fert.amount / flowRatePerSecond) * 1000; // Only real duration
  const duration = Math.round(runTimeMs/1000);

  // Note: startActivityLog will be called by updateStatus when setting status to 'active'
  // Activate pump
  await actuatorController.updateStatus(fert.id, {
    status: 'active',
    mode: 'manual',
    dispensingAmount: fert.amount,
    actualAmount: fert.amount, // Add actualAmount to prevent flow rate override
    triggeredBy: 'system'
  });

  autoDosingLogger.info(`Dispensing for ${Math.round(runTimeMs/1000)} seconds (${fert.amount}mL at ${flowRate}mL/min)`);

  // Wait for dispensing to complete
  await new Promise(resolve => setTimeout(resolve, runTimeMs));

  // Note: endActivityLog will be called by updateStatus when setting status to 'idle'
  // Store successful dispensing record temporarily (for performance)
  this.storeAutoDosingRecord(fert.id, fert.amount, duration, this.state.currentCycle, fert.amount);

  // Stop pump
  await actuatorController.updateStatus(fert.id, {
    status: 'idle',
    mode: 'manual',
    actualAmount: fert.amount, // Add actualAmount to prevent flow rate override in endActivityLog
    triggeredBy: 'system'
  });

  // Wait between fertilizers
  if (this.state.active && selectedFertilizers.indexOf(fert) < selectedFertilizers.length - 1) {
    autoDosingLogger.info(`Waiting 5 seconds between fertilizers`);
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
      
      autoDosingLogger.info('All fertilizers dispensed successfully');
      return true;
    } catch (error) {
      autoDosingLogger.error(`Dispensing error: ${error.message}`);
      
      // Stop any active pumps
      try {
        const actuatorController = this.getActuatorController();
        const activePumps = await Actuator.find({ 
          type: 'fertilizer-pump',
          status: 'active'
        });
        
        autoDosingLogger.info(`Emergency stop for ${activePumps.length} active pumps after error`);
        
        for (const pump of activePumps) {
          // End activity log for emergency stop
          await actuatorController.endActivityLog(pump.id).catch(() => {});
          await actuatorController.updateStatus(pump.id, {
            status: 'idle',
            mode: 'manual',
            triggeredBy: 'system'
          }).catch(err => autoDosingLogger.error(`Failed to stop pump ${pump.id}: ${err.message}`));
        }
      } catch (stopError) {
        autoDosingLogger.error(`Error during emergency stop: ${stopError.message}`);
      }
      
      throw error;
    }
  }
  
  // Get status for API
  getAutoDosingStatus() {
    return {
      active: this.state.active,
      targetEC: this.state.targetEC,
      currentEC: this.state.currentEC,
      currentCycle: this.state.currentCycle,
      maxCycles: this.state.maxCycles,
      dispensing: this.state.dispensing,
      mixing: this.state.mixing,
      targetReached: this.state.currentEC !== null && 
                    this.state.targetEC !== null && 
                    (this.state.targetEC - this.state.currentEC) <= this.state.tolerance
    };
  }
}

// Create singleton instance
const autoDosingManager = new AutoDosingManager();
module.exports = autoDosingManager;