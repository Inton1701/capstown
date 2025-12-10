const autoDosingLogger = require('../utils/autoDosingLogger');
const { Actuator } = require('../models/Actuator');
const { Sensor } = require('../models/Sensor');
const { broadcastFertilizerProgress } = require('./websocket');

// Temporary storage for successful pH dispensing events
let pendingPHRecords = [];

class PHStabilizerManager {
  constructor() {
    this.state = {
      active: false,
      targetPH: null,
      currentPH: null,
      tolerance: 0.2,
      mixingTime: 60,
      doseAmount: 5,
      maxCycles: 10,
      currentCycle: 0,
      dispensing: false,
      mixing: false,
      currentPump: null // Will store which pump is being used (pH Up or pH Down)
    };
    
    this.timer = null;
    this.sensorPumpCheckInterval = null;
    this.lastValidPH = null;
  }
  
  getState() {
    return { 
      ...this.state,
      active: this.state.active,
      dispensingInProgress: this.state.dispensing,
      inMixingPhase: this.state.mixing,
      lastValidPH: this.lastValidPH,
      mixingTimeRemaining: this.state.mixing ? this.state.mixingTime : 0
    };
  }
  
  getActuatorController() {
    return require('../controllers/ActuatorController');
  }
  
  // Store successful pH dispensing event temporarily for batch processing
  storePHRecord(pumpId, amount, duration, cycle, actualAmount = null) {
    const record = {
      pumpId,
      amount: actualAmount || amount,
      duration,
      cycle,
      timestamp: new Date(),
      targetPH: this.state.targetPH,
      currentPH: this.state.currentPH
    };
    
    pendingPHRecords.push(record);
    console.log(`[pH Stabilizer] Stored dispensing record:`, record);
  }
  
  // Get pending pH records
  getPendingRecords() {
    return [...pendingPHRecords];
  }
  
  // Clear pending pH records
  clearPendingRecords() {
    pendingPHRecords = [];
  }

  // Save pending pH records to database
  async savePendingRecordsToDatabase() {
    if (pendingPHRecords.length === 0) return;
    
    const recordsToSave = [...pendingPHRecords];
    pendingPHRecords = []; // Clear array immediately to prevent blocking
    
    try {
      const actuatorController = this.getActuatorController();
      
      // Process records in batches to prevent blocking
      const batchSize = 5;
      for (let i = 0; i < recordsToSave.length; i += batchSize) {
        const batch = recordsToSave.slice(i, i + batchSize);
        
        // Process batch in parallel but limit concurrency
        const batchPromises = batch.map(async (record) => {
          try {
            // Save as activity log entry with pH stabilizer details
            const activityData = {
              actuatorId: record.pumpId,
              action: 'ph_dose_completed',
              details: {
                amount: record.amount,
                duration: record.duration,
                cycle: record.cycle,
                targetPH: record.targetPH,
                currentPH: record.currentPH,
                phDifference: Math.abs(record.currentPH - record.targetPH).toFixed(2)
              },
              timestamp: record.timestamp,
              triggeredBy: 'ph-stabilizer',
              type: 'auto'
            };

            // Save to activity log
            await actuatorController.logActivity(record.pumpId, activityData);
            
            console.log(`[pH Stabilizer] Saved record for pump ${record.pumpId}: ${record.amount}mL`);
            
          } catch (error) {
            console.error(`[pH Stabilizer] Failed to save record for pump ${record.pumpId}:`, error);
            // Re-add failed record back to pending list for retry
            pendingPHRecords.push(record);
          }
        });
        
        // Wait for batch to complete before processing next batch
        await Promise.allSettled(batchPromises);
        
        // Small delay between batches to prevent overwhelming the database
        if (i + batchSize < recordsToSave.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      
      console.log(`[pH Stabilizer] Successfully processed ${recordsToSave.length} pending records`);
      
    } catch (error) {
      console.error('[pH Stabilizer] Error saving pending records:', error);
      // Re-add all records back to pending list for retry
      pendingPHRecords.push(...recordsToSave);
    }
  }
  
  // Ensure sensor pump stays active during pH stabilizer operations
  async ensureSensorPumpActive() {
    try {
      const actuatorController = this.getActuatorController();
      const { Actuator } = require('../models/Actuator');
      
      const sensorPump = await Actuator.findOne({ type: "sensor-pump" });
      if (!sensorPump) {
        console.warn('[pH Stabilizer] No sensor pump found');
        return null;
      }
      
      // Only update if it's not already active or if it's been turned off
      if (sensorPump.status !== 'active') {
        console.log('[pH Stabilizer] Reactivating sensor pump during pH stabilization');
        
        const updatedPump = await Actuator.findOneAndUpdate(
          { id: sensorPump.id },
          { 
            $set: { 
              status: 'active',
              mode: 'rule',
              previousMode: sensorPump.mode,
              previousStatus: sensorPump.status,
              disabledControls: true,
              activatedByPHStabilizer: true,
              overrideMessage: 'Required for pH stabilizer mixing'
            }
          },
          { new: true }
        );
        
        if (updatedPump) {
          const { broadcastActuatorUpdate } = require('./websocket');
          broadcastActuatorUpdate({
            ...updatedPump.toObject(),
            status: 'active',
            mode: 'rule',
            disabledControls: true,
            activatedByPHStabilizer: true,
            overrideMessage: 'Required for pH stabilizer mixing'
          });
          
          return updatedPump;
        }
      }
      
      return sensorPump;
    } catch (error) {
      console.error('[pH Stabilizer] Error ensuring sensor pump active:', error);
      return null;
    }
  }

  // Determine which pH pump to use based on current vs target pH
  async determinePhPump() {
    try {
      // Find pH Up and pH Down pumps
      const phUpPump = await Actuator.findOne({ 
        type: 'ph-pump', 
        name: { $regex: /pH.*Up|up/i } 
      });
      
      const phDownPump = await Actuator.findOne({ 
        type: 'ph-pump', 
        name: { $regex: /pH.*Down|down/i } 
      });
      
      if (!phUpPump && !phDownPump) {
        throw new Error('No pH pumps found');
      }
      
      const currentPH = this.state.currentPH;
      const targetPH = this.state.targetPH;
      
      if (currentPH < targetPH) {
        // Need to increase pH - use pH Up pump
        if (!phUpPump) {
          throw new Error('pH Up pump not found');
        }
        return phUpPump;
      } else {
        // Need to decrease pH - use pH Down pump
        if (!phDownPump) {
          throw new Error('pH Down pump not found');
        }
        return phDownPump;
      }
    } catch (error) {
      console.error('[pH Stabilizer] Error determining pH pump:', error);
      throw error;
    }
  }
  
  // Start pH stabilization process
  async start(targetPH, tolerance = 0.2, doseAmount = 5, mixingTime = 300, maxCycles = 10) {
    try {
      if (this.state.active) {
        throw new Error('pH stabilization already active');
      }
      
      // Get current pH from sensor
      const sensor = await Sensor.findOne().sort({ timestamp: -1 });
      if (!sensor || !sensor.readings || !sensor.readings.ph || 
          !sensor.readings.ph.value || sensor.readings.ph.value <= 0) {
        throw new Error('Valid pH sensor reading required');
      }
      
      this.state = {
        active: true,
        targetPH: parseFloat(targetPH),
        currentPH: parseFloat(sensor.readings.ph.value),
        tolerance: parseFloat(tolerance),
        mixingTime: parseInt(mixingTime),
        doseAmount: parseInt(doseAmount),
        maxCycles: parseInt(maxCycles),
        currentCycle: 0,
        dispensing: false,
        mixing: false,
        currentPump: null
      };
      
      this.lastValidPH = this.state.currentPH;
      
      console.log('[pH Stabilizer] Starting pH stabilization:', {
        targetPH: this.state.targetPH,
        currentPH: this.state.currentPH,
        tolerance: this.state.tolerance,
        mixingTime: this.state.mixingTime
      });
      
      // Setup infrastructure like fertilizer system does
      const actuatorController = this.getActuatorController();
      await actuatorController.findAndDisableIrrigationPump();
      await actuatorController.findAndActivateSensorPump();
      
      // Start the stabilization cycle
      await this.executeCycle();
      
      return { success: true, message: 'pH stabilization started' };
      
    } catch (error) {
      console.error('[pH Stabilizer] Failed to start:', error);
      this.state.active = false;
      throw error;
    }
  }
  
  // Execute a single stabilization cycle
  async executeCycle() {
    try {
      if (!this.state.active) return;
      
      // Ensure sensor pump is active at the start of each cycle
      await this.ensureSensorPumpActive();
      
      // Check if target is reached
      const phDifference = Math.abs(this.state.currentPH - this.state.targetPH);
      if (phDifference <= this.state.tolerance) {
        console.log('[pH Stabilizer] Target pH reached!');
        await this.complete('Target pH reached within tolerance');
        return;
      }
      
      // Check max cycles
      if (this.state.currentCycle >= this.state.maxCycles) {
        console.log('[pH Stabilizer] Maximum cycles reached');
        await this.complete('Maximum cycles reached');
        return;
      }
      
      this.state.currentCycle++;
      
      // Determine which pump to use
      const pump = await this.determinePhPump();
      this.state.currentPump = pump;
      
      console.log(`[pH Stabilizer] Cycle ${this.state.currentCycle}: Using ${pump.name}`);
      
      // Broadcast progress
      this.broadcastProgress();
      
      // Start dispensing
      await this.dispense(pump);
      
    } catch (error) {
      console.error('[pH Stabilizer] Cycle execution error:', error);
      await this.stop();
    }
  }
  
  // Dispense pH solution
  async dispense(pump) {
    try {
      this.state.dispensing = true;
      this.broadcastProgress();
      
      const actuatorController = this.getActuatorController();
      
      // Calculate duration based on flow rate and dose amount
      const duration = Math.round((this.state.doseAmount / pump.flowRate) * 60 * 1000);
      
      console.log(`[pH Stabilizer] Dispensing ${this.state.doseAmount}mL from ${pump.name} for ${duration}ms`);
      
      // Start the pump
      await actuatorController.updateStatus(pump.id, {
        status: 'active',
        duration: Math.round(duration / 1000), // Convert ms to seconds
        remainingTime: Math.round(duration / 1000),
        startTime: new Date(),
        actualAmount: this.state.doseAmount,
        dispensingType: 'auto',
        triggeredBy: 'ph-stabilizer',
        description: `pH stabilizer cycle ${this.state.currentCycle}`
      });
      
      // Wait for dispensing to complete
      setTimeout(async () => {
        try {
          // Stop the pump
          await actuatorController.updateStatus(pump.id, {
            status: 'idle',
            triggeredBy: 'ph-stabilizer'
          });
          
          this.state.dispensing = false;
          
          // Record the dispensing
          this.storePHRecord(
            pump.id,
            this.state.doseAmount,
            Math.round(duration / 1000), // Convert ms to seconds for record
            this.state.currentCycle
          );
          
          // Start mixing phase
          await this.startMixing();
          
        } catch (error) {
          console.error('[pH Stabilizer] Error after dispensing:', error);
          await this.stop();
        }
      }, duration);
      
    } catch (error) {
      console.error('[pH Stabilizer] Dispensing error:', error);
      this.state.dispensing = false;
      throw error;
    }
  }
  
  // Start mixing phase
  async startMixing() {
    try {
      this.state.mixing = true;
      this.broadcastProgress();
      
      // Ensure sensor pump stays active during mixing
      await this.ensureSensorPumpActive();
      
      console.log(`[pH Stabilizer] Mixing for ${this.state.mixingTime} seconds`);
      
      // Set up periodic check to ensure sensor pump stays active during mixing
      this.sensorPumpCheckInterval = setInterval(async () => {
        if (this.state.mixing && this.state.active) {
          await this.ensureSensorPumpActive();
        } else {
          clearInterval(this.sensorPumpCheckInterval);
          this.sensorPumpCheckInterval = null;
        }
      }, 5000); // Check every 5 seconds
      
      // Wait for mixing time
      this.timer = setTimeout(async () => {
        try {
          // Clear the periodic check
          if (this.sensorPumpCheckInterval) {
            clearInterval(this.sensorPumpCheckInterval);
            this.sensorPumpCheckInterval = null;
          }
          
          this.state.mixing = false;
          
          // Ensure sensor pump is still active before updating pH
          await this.ensureSensorPumpActive();
          
          // Update pH reading
          await this.updatePH();
          
          // Continue to next cycle
          await this.executeCycle();
          
        } catch (error) {
          if (this.sensorPumpCheckInterval) {
            clearInterval(this.sensorPumpCheckInterval);
            this.sensorPumpCheckInterval = null;
          }
          console.error('[pH Stabilizer] Error after mixing:', error);
          await this.stop();
        }
      }, this.state.mixingTime * 1000);
      
    } catch (error) {
      console.error('[pH Stabilizer] Mixing error:', error);
      this.state.mixing = false;
      throw error;
    }
  }
  
  // Update pH reading from sensor
  async updatePH() {
    try {
      const sensor = await Sensor.findOne().sort({ timestamp: -1 });
      if (sensor && sensor.readings && sensor.readings.ph && 
          sensor.readings.ph.value && sensor.readings.ph.value > 0) {
        this.state.currentPH = parseFloat(sensor.readings.ph.value);
        this.lastValidPH = this.state.currentPH;
        console.log(`[pH Stabilizer] Updated pH reading: ${this.state.currentPH}`);
      }
    } catch (error) {
      console.error('[pH Stabilizer] Error updating pH:', error);
    }
  }
  
  // Broadcast progress to WebSocket clients
  broadcastProgress() {
    const progress = {
      type: 'fertilizer_progress', // Use same type as fertilizer system
      // Auto-dosing fields (set to false/inactive)
      autoDosingActive: false,
      autoDosingStatus: null,
      currentCycle: 0,
      maxCycles: 0,
      progress: 0,
      timeRemaining: 0,
      
      // pH stabilizer fields
      phStabilizerActive: this.state.active,
      phStabilizerStatus: this.state.dispensing ? 'dispensing' : (this.state.mixing ? 'mixing' : 'waiting'),
      phCurrentCycle: this.state.currentCycle,
      phMaxCycles: this.state.maxCycles,
      phProgress: this.state.maxCycles > 0 ? (this.state.currentCycle / this.state.maxCycles) * 100 : 0,
      phTimeRemaining: this.state.mixing ? this.state.mixingTime : 0,
      phDispensing: this.state.dispensing,
      phMixing: this.state.mixing,
      phMixingCountdown: this.state.mixing ? this.state.mixingTime : 0,
      
      // Additional data
      targetPH: this.state.targetPH,
      currentPH: this.state.currentPH,
      tolerance: this.state.tolerance,
      currentPump: this.state.currentPump?.name || null,
      timestamp: Date.now()
    };
    
    broadcastFertilizerProgress(progress);
  }
  
  // Complete pH stabilization
  async complete(reason) {
    try {
      console.log(`[pH Stabilizer] Completed: ${reason}`);
      
      this.state.active = false;
      this.state.dispensing = false;
      this.state.mixing = false;
      
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      
      // Restore infrastructure
      const actuatorController = this.getActuatorController();
      await actuatorController.restoreIrrigationPumpMode().catch(() => {});
      await actuatorController.keepSensorPumpActive().catch(() => {});
      
      // Save any pending pH records to database
      await this.savePendingRecordsToDatabase().catch(error => {
        console.error('[pH Stabilizer] Error saving pending records during completion:', error);
      });
      
      // Final progress broadcast
      this.broadcastProgress();
      
    } catch (error) {
      console.error('[pH Stabilizer] Error during completion:', error);
    }
  }
  
  // Stop pH stabilization
  async stop() {
    try {
      console.log('[pH Stabilizer] Stopping pH stabilization');
      
      this.state.active = false;
      this.state.dispensing = false;
      this.state.mixing = false;
      
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      
      if (this.sensorPumpCheckInterval) {
        clearInterval(this.sensorPumpCheckInterval);
        this.sensorPumpCheckInterval = null;
      }
      
      // Stop any active pH pumps
      const actuatorController = this.getActuatorController();
      const phPumps = await Actuator.find({ type: 'ph-pump' });
      
      for (const pump of phPumps) {
        if (pump.status === 'active') {
          await actuatorController.updateStatus(pump.id, {
            status: 'idle',
            triggeredBy: 'ph-stabilizer-stop'
          });
        }
      }
      
      // Clean up sensor pump - restore to manual mode but keep it active
      const sensorPump = await Actuator.findOne({ type: "sensor-pump" });
      if (sensorPump && sensorPump.activatedByPHStabilizer) {
        await Actuator.findOneAndUpdate(
          { id: sensorPump.id },
          { 
            $set: { 
              mode: 'manual',
              status: 'active', // Keep active for continued mixing
              disabledControls: false // Allow manual control again
            },
            $unset: { 
              previousMode: "",
              previousStatus: "",
              activatedByPHStabilizer: "",
              overrideMessage: ""
            }
          },
          { new: true }
        );
        
        const { broadcastActuatorUpdate } = require('./websocket');
        broadcastActuatorUpdate({
          ...sensorPump.toObject(),
          mode: 'manual',
          status: 'active',
          disabledControls: false,
          activatedByPHStabilizer: false,
          overrideMessage: null
        });
        
        console.log('[pH Stabilizer] Restored sensor pump to manual control (kept active)');
      }
      
      // Restore infrastructure like fertilizer system does
      await actuatorController.restoreIrrigationPumpMode().catch(() => {});
      
      // Save any pending pH records to database
      await this.savePendingRecordsToDatabase().catch(error => {
        console.error('[pH Stabilizer] Error saving pending records during stop:', error);
      });
      
      // Final progress broadcast
      this.broadcastProgress();
      
      return { success: true, message: 'pH stabilization stopped' };
      
    } catch (error) {
      console.error('[pH Stabilizer] Error stopping:', error);
      throw error;
    }
  }
  
  // Emergency stop
  async emergencyStop() {
    return await this.stop();
  }
  
  // Check if pH stabilization is active
  isActive() {
    return this.state.active;
  }
}

// Export singleton instance
module.exports = new PHStabilizerManager();
