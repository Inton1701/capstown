const { Actuator } = require('../models/Actuator');
const ActuatorController = require('../controllers/ActuatorController');
const { broadcastActuatorUpdate } = require('./websocket');

class Scheduler {
  constructor() {
    this.scheduledJobs = new Map();
    this.countdownInterval = null;
    this.scheduleInterval = null;
    
    // Cache for frequently accessed data
    this.actuatorCache = new Map();
    this.lastCacheUpdate = 0;
    this.cacheExpiry = 5000; // 5 seconds cache
    
    // Performance tracking
    this.lastBroadcast = new Map();
    this.broadcastThrottle = 500; // Minimum 500ms between broadcasts per actuator
  }

  calculateNextRun(lastRun, interval) {
    const now = Date.now();
    // Convert interval to milliseconds
    const intervalMs =
      (interval.hours * 3600 + interval.minutes * 60 + interval.seconds) * 1000;

    if (!intervalMs || intervalMs <= 0) return null;

    let nextRun;
    if (lastRun) {
      const lastRunMs = typeof lastRun === 'number' ? lastRun : Date.parse(lastRun);
      // Start from the last run time
      nextRun = lastRunMs + intervalMs;
      
      // If the calculated next run is in the past, calculate the next future occurrence
      while (nextRun <= now) {
        nextRun += intervalMs;
      }
    } else {
      // If no previous run, start from now
      nextRun = now + intervalMs;
    }

    return nextRun;
  }

  // FIXED: Optimize database queries with better caching and batching
  async getScheduledActuators() {
    const now = Date.now()
    
    // Use cache if still valid and extend cache time
    if (this.actuatorCache.size > 0 && (now - this.lastCacheUpdate) < this.cacheExpiry) {
      return Array.from(this.actuatorCache.values())
    }

    try {
      // FIXED: Use aggregation for better performance
      const actuators = await Actuator.aggregate([
        {
          $match: {
            mode: 'auto',
            'schedule.enabled': true
          }
        },
        {
          $project: {
            id: 1,
            _id: 1,
            name: 1,
            type: 1,
            status: 1,
            mode: 1,
            startTime: 1,
            duration: 1,
            lastRun: 1,
            nextScheduledRun: 1,
            intervalUpdated: 1,
            remainingTime: 1,
            schedule: 1,
            chillerSettings: 1,
            triggeredByRule: 1,
            previousMode: 1
          }
        }
      ])

      // Update cache with longer expiry for stable data
      this.actuatorCache.clear()
      actuators.forEach(actuator => {
        this.actuatorCache.set(actuator.id, actuator)
      })
      this.lastCacheUpdate = now
      this.cacheExpiry = 10000 // Increase cache time to 10 seconds

      return actuators
    } catch (error) {
      console.error('Error fetching scheduled actuators:', error)
      return []
    }
  }

  // Optimized method to get active/scheduled actuators for countdown
  async getActiveActuators() {
    try {
      // Use lean() and select only needed fields
      const actuators = await Actuator.find({
        $or: [
          { status: 'active' },
          { status: 'paused' },
          { mode: 'auto', 'schedule.enabled': true, status: 'idle' }
        ]
      }, {
        id: 1,
        _id: 1,
        name: 1,
        type: 1,
        status: 1,
        mode: 1,
        startTime: 1,
        duration: 1,
        remainingTime: 1,
        nextScheduledRun: 1,
        schedule: 1,
        triggeredByRule: 1,
        previousMode: 1
      }).lean();

      return actuators;
    } catch (error) {
      console.error('Error fetching active actuators:', error);
      return [];
    }
  }

  // Throttled broadcast to prevent spam
  shouldBroadcast(actuatorId) {
    const now = Date.now();
    const lastBroadcast = this.lastBroadcast.get(actuatorId) || 0;
    
    if (now - lastBroadcast >= this.broadcastThrottle) {
      this.lastBroadcast.set(actuatorId, now);
      return true;
    }
    return false;
  }

// Update the checkAndRunSchedules method around line 380-450
async checkAndRunSchedules() {
  try {
    const actuators = await this.getScheduledActuators();
    const now = Date.now();
    const batchUpdates = [];

    for (const actuator of actuators) {
      try {
        // Skip fertilizer pumps during combined dispensing
        if (actuator.type === 'fertilizer-pump') {
          if (actuator.testMode === true || 
              (actuator.currentRun && actuator.currentRun.dispensingType === 'manual')) {
            // Allow manual operations
          } else if (actuator.manualDispensingActive === true || 
                     actuator.partOfCombinedDispensing === true) {
            continue;
          }
        }

        const duration = Math.max(1,
          (actuator.schedule.duration.hours * 3600) +
          (actuator.schedule.duration.minutes * 60) +
          actuator.schedule.duration.seconds
        );

        if (!duration || duration <= 0) {
          console.warn(`Skipping actuator ${actuator.id} - invalid duration:`, actuator.schedule.duration);
          continue;
        }

        // CRITICAL FIX: Handle active actuators with proper duration calculation
        if (actuator.status === 'active' && actuator.startTime) {
          const startTimeMs = new Date(actuator.startTime).getTime();
          const elapsedSeconds = Math.floor((now - startTimeMs) / 1000);
          const remainingTime = Math.max(0, duration - elapsedSeconds);

          // SAFETY CHECK: Prevent unreasonable elapsed times
          if (elapsedSeconds > 86400) { // More than 24 hours
            console.warn(`⚠️ Actuator ${actuator.name} has unreasonable elapsed time: ${elapsedSeconds}s, forcing completion`);
            
            // Force completion with reasonable duration
            const safeActualDuration = Math.min(elapsedSeconds, duration);
            
            try {
              await ActuatorController.endActivityLog(actuator.id, safeActualDuration, null);
            } catch (logError) {
              console.error(`Error ending activity log for ${actuator.id}:`, logError);
            }
            
            await ActuatorController.updateStatus(actuator.id, {
              status: 'idle',
              mode: actuator.mode,
              startTime: null,
              duration: 0,
              remainingTime: 0,
              lastRun: now,
              nextScheduledRun: this.calculateNextRun(now, actuator.schedule.interval),
              actualDuration: safeActualDuration
            });
            
            this.actuatorCache.delete(actuator.id);
            continue;
          }

          // Complete run if time elapsed normally
          if (remainingTime <= 0) {
            const completionTime = now;
            const newNextRun = this.calculateNextRun(completionTime, actuator.schedule.interval);
            
            try {
              await ActuatorController.endActivityLog(actuator.id, elapsedSeconds, null);
            } catch (logError) {
              console.error(`Error ending activity log for ${actuator.id}:`, logError);
            }
            
            await ActuatorController.updateStatus(actuator.id, {
              status: 'idle',
              mode: actuator.mode,
              startTime: null,
              duration: 0,
              remainingTime: 0,
              lastRun: completionTime,
              nextScheduledRun: newNextRun,
              actualDuration: elapsedSeconds
            });
            
            this.actuatorCache.delete(actuator.id);
          }
        }
        // Handle idle actuators - check for activation
        else if (actuator.status === 'idle') {
          const currentDay = new Date().toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
          if (!actuator.schedule.activeDays.includes(currentDay)) {
            continue;
          }
        
          let nextRun;
          if (actuator.nextScheduledRun) {
            nextRun = typeof actuator.nextScheduledRun === 'number'
              ? actuator.nextScheduledRun
              : Date.parse(actuator.nextScheduledRun);
          } else {
            nextRun = this.calculateNextRun(actuator.lastRun, actuator.schedule.interval);
            if (nextRun) {
              batchUpdates.push({
                updateOne: {
                  filter: { id: actuator.id },
                  update: { $set: { nextScheduledRun: nextRun } }
                }
              });
            }
          }
        
          // Start run if time has arrived
          if (nextRun && now >= (nextRun - 1000)) {
            // Check surge protection for chillers
            if (actuator.type === 'chiller') {
              const surgeCheck = await ActuatorController.checkChillerSurgeProtection(actuator.id);
              if (!surgeCheck.canStart) {
                const newNextRun = now + (surgeCheck.remainingDelay * 1000);
                
                batchUpdates.push({
                  updateOne: {
                    filter: { id: actuator.id },
                    update: { $set: { nextScheduledRun: newNextRun } }
                  }
                });
                
                if (this.shouldBroadcast(actuator.id)) {
                  broadcastActuatorUpdate({
                    ...actuator,
                    nextScheduledRun: newNextRun,
                    surgeProtectionActive: true,
                    overrideMessage: surgeCheck.message || 'Surge protection active'
                  });
                }
                
                continue;
              }
            }

            // Check for fertilizer dispensing conflicts
            if (actuator.type === 'pump' && 
                actuator.name === 'Irrigation Pump' && 
                ActuatorController.isFertilizerDispensingActive()) {
              
              const newNextRun = this.calculateNextRun(now, { hours: 0, minutes: 1, seconds: 0 });
              
              batchUpdates.push({
                updateOne: {
                  filter: { id: actuator.id },
                  update: { $set: { nextScheduledRun: newNextRun } }
                }
              });
              
              continue;
            }
            
            // FIXED: Normal activation with proper timer setup
            const startTime = now;
            const newNextRun = this.calculateNextRun(startTime + (duration * 1000), actuator.schedule.interval);
            
            try {
              await ActuatorController.startActivityLog(actuator.id, {
                description: `${actuator.name} scheduled run started`,
                type: 'auto',
                triggeredBy: 'schedule',
                duration: duration,
                dispensingType: 'auto'
              });
            } catch (logError) {
              console.error(`Error starting activity log for ${actuator.id}:`, logError);
            }

            // CRITICAL FIX: Use proper timestamps and reset all timer fields
            await ActuatorController.updateStatus(actuator.id, {
              status: 'active',
              startTime: new Date(startTime),
              lastRun: new Date(startTime),
              duration: duration,
              remainingTime: duration,
              nextScheduledRun: newNextRun,
              // Reset any stale timer data
              elapsedTime: 0,
              actualDuration: 0
            });

            this.actuatorCache.delete(actuator.id);

            if (this.shouldBroadcast(actuator.id)) {
              broadcastActuatorUpdate({
                ...actuator,
                status: 'active',
                startTime: new Date(startTime),
                lastRun: new Date(startTime),
                duration: duration,
                remainingTime: duration,
                nextScheduledRun: newNextRun
              });
            }
          }
        }
      } catch (actuatorError) {
        console.error(`Error processing actuator ${actuator.id}:`, actuatorError);
        continue;
      }
    }

    // Execute batch updates if any
    if (batchUpdates.length > 0) {
      try {
        await Actuator.bulkWrite(batchUpdates);
      } catch (batchError) {
        console.error('Batch update error:', batchError);
      }
    }

  } catch (error) {
    console.error('Error in checkAndRunSchedules:', error);
  }
}
async updateCountdowns() {
  try {
    const actuators = await this.getActiveActuators();
    const now = Date.now();
    const updates = [];
    const dbUpdates = [];
    
    // FIXED: Process in smaller batches to prevent blocking
    const batchSize = 10
    for (let i = 0; i < actuators.length; i += batchSize) {
      const batch = actuators.slice(i, i + batchSize)
      
      for (const actuator of batch) {
        try {
          let shouldBroadcast = false;
          let shouldUpdateDb = false;
          let updateData = { ...actuator };
          let dbUpdateData = {};

          if (actuator.type === 'fertilizer-pump' && 
   (actuator.manualDispensingActive === true || actuator.partOfCombinedDispensing === true)) {
  continue;
}

          // CRITICAL FIX: Skip fertilizer pumps only during COMBINED fertilizer dispensing
      if (actuator.type === 'fertilizer-pump') {
  // Import the controller to check if fertilizer dispensing is active
  const ActuatorController = require('../controllers/ActuatorController');
  
  // CRITICAL FIX: Only skip if combined/auto fertilizer dispensing is active
  // Allow manual dispensing operations to continue
  if (ActuatorController.isFertilizerDispensingActive() && !actuator.testMode) {
    // Check if this specific pump is part of combined dispensing
    if (actuator.partOfCombinedDispensing === true || 
        actuator.manualDispensingActive === true) {
      continue;
    }
    
    // Skip if this pump is in the waiting list for combined dispensing
    const waitingPumps = ActuatorController.getWaitingFertilizerIds?.() || [];
    if (waitingPumps.includes(actuator.id)) {
      continue;
    }
  }
  
  // CRITICAL FIX: Don't skip manual test mode or manual dosing
  if (actuator.testMode === true) {
    // Allow test mode to continue - don't skip
  }
  
  // CRITICAL FIX: Allow manual dosing to continue - don't skip manual operations
  if (actuator.status === 'active' && actuator.currentRun && 
      actuator.currentRun.dispensingType === 'manual') {
    // Allow manual operations to continue - don't skip
  }
  
  // Only skip auto mode pumps that are active without schedule
  if (actuator.status === 'active' && actuator.mode === 'auto' && 
      !actuator.schedule?.enabled && !actuator.testMode) {
    continue;
  }
}
          // CRITICAL FIX: Skip pH pumps that are manually dosing
          if (actuator.type === 'ph-pump') {
            // Skip if in test mode
            if (actuator.testMode === true) {
              continue;
            }
            
            // FIXED: Skip if manually dosing (has actualAmount set)
            if (actuator.status === 'active' && actuator.currentRun && 
                (actuator.currentRun.dispensingType === 'manual' || actuator.currentRun.actualAmount)) {
              continue;
            }
            
            // FIXED: Skip if this is a manual mode pump that's active
            if (actuator.status === 'active' && actuator.mode === 'manual' && 
                !actuator.schedule?.enabled) {
              continue;
            }
          }

          // Handle active actuators
          if (actuator.status === 'active' && actuator.startTime && actuator.duration) {
            const startTimeMs = new Date(actuator.startTime).getTime();
            const elapsedSeconds = Math.floor((now - startTimeMs) / 1000);
            const remainingTime = Math.max(0, actuator.duration - elapsedSeconds);
            
            // FIXED: Only update if change is significant and force broadcast for pause/resume scenarios
            const timeDifference = Math.abs(remainingTime - (actuator.remainingTime || 0));
            
            if (timeDifference >= 1 || remainingTime % 5 === 0) {
              updateData.remainingTime = remainingTime;
              shouldBroadcast = true; // Force broadcast to sync timers properly
              
              // Update database less frequently (every 10 seconds)
              if (remainingTime % 10 === 0 || remainingTime <= 10) {
                dbUpdateData.remainingTime = remainingTime;
                shouldUpdateDb = true;
              }
            }

            // CRITICAL FIX: Handle countdown completion with better pump handling
            if (remainingTime <= 0) {
              // FIXED: For fertilizer and pH pumps, only auto-complete if they're NOT in manual dosing mode
              if ((actuator.type === 'fertilizer-pump' || actuator.type === 'ph-pump')) {
                // Skip auto-completion for manual dosing pumps
                if (actuator.currentRun && 
                    (actuator.currentRun.dispensingType === 'manual' || 
                     actuator.currentRun.actualAmount ||
                     actuator.mode === 'manual')) {
                  continue;
                }
              }
              
              // Skip rule-controlled actuators
              if (actuator.mode === 'rule' && actuator.triggeredByRule) {
                dbUpdates.push({
                  updateOne: {
                    filter: { id: actuator.id },
                    update: { 
                      $set: { 
                        remainingTime: 0,
                        duration: 0
                      }
                    }
                  }
                })
                
                updateData.remainingTime = 0
                updateData.duration = 0
                shouldBroadcast = true;
                continue;
              }
              
              // Handle completion asynchronously to prevent blocking
              setImmediate(async () => {
                try {
                  const triggeredByRule = actuator.triggeredByRule;
                  const preserveMode = (actuator.mode === 'auto' && actuator.schedule?.enabled)
                    ? 'auto' 
                    : (actuator.previousMode || actuator.mode);
                           
                  const updateStatusData = {
                    id: actuator.id,
                    status: 'idle',
                    mode: preserveMode,
                    overrideMode: false,
                    triggeredByRule: null,
                    duration: 0,
                    remainingTime: 0,
                    startTime: null,
                    lastRun: now
                  };
                  
                  if (preserveMode === 'auto' && actuator.schedule?.enabled) {
                    const newNextRun = this.calculateNextRun(now, actuator.schedule.interval);
                    updateStatusData.nextScheduledRun = newNextRun;
                  }
                  
                  await ActuatorController.updateSettings(actuator.id, updateStatusData);
                  
                  if (triggeredByRule) {
                    const Rule = require('../models/Rule');
                    await Rule.findByIdAndUpdate(triggeredByRule, {
                      $set: {
                        currentlyActive: false,
                        activeSince: null
                      }
                    });
                  }
                } catch (completionError) {
                  console.error(`Error completing actuator ${actuator.id}:`, completionError);
                }
              });
              continue;
            }
          } 
          // Handle paused actuators
          else if (actuator.status === 'paused') {
            shouldBroadcast = this.shouldBroadcast(actuator.id);
          }
          // Handle idle actuators with scheduled runs
          else if (actuator.status === 'idle' && actuator.nextScheduledRun) {
            const nextRunTime = typeof actuator.nextScheduledRun === 'number' 
              ? actuator.nextScheduledRun 
              : Date.parse(actuator.nextScheduledRun);
            
            if (nextRunTime) {
              const timeToNext = Math.max(0, Math.ceil((nextRunTime - now) / 1000));
              
              // FIXED: Only update if change is significant
              if (Math.abs(timeToNext - (actuator.timeToNextRun || 0)) >= 5) {
                updateData.timeToNextRun = timeToNext;
                shouldBroadcast = this.shouldBroadcast(actuator.id);
                
                // Update database less frequently
                if (timeToNext % 30 === 0) {
                  dbUpdateData.timeToNextRun = timeToNext;
                  shouldUpdateDb = true;
                }
              }
            }
          }

          if (shouldBroadcast && updates.length < 5) { // Limit broadcasts per cycle
            updates.push(updateData);
          }

          if (shouldUpdateDb && Object.keys(dbUpdateData).length > 0) {
            dbUpdates.push({
              updateOne: {
                filter: { id: actuator.id },
                update: { $set: dbUpdateData }
              }
            });
          }
        } catch (actuatorError) {
          console.error(`Error processing countdown for actuator ${actuator.id}:`, actuatorError);
        }
      }
      
      // Small delay between batches to prevent blocking
      if (i + batchSize < actuators.length) {
        await new Promise(resolve => setImmediate(resolve));
      }
    }

    // Execute database updates in batch with smaller batches
    if (dbUpdates.length > 0) {
      try {
        // Process in smaller chunks to prevent timeout
        const chunkSize = 20
        for (let i = 0; i < dbUpdates.length; i += chunkSize) {
          const chunk = dbUpdates.slice(i, i + chunkSize)
          await Actuator.bulkWrite(chunk, { ordered: false })
        }
      } catch (batchError) {
        console.error('Countdown batch update error:', batchError)
      }
    }

    // Broadcast updates
    updates.forEach(update => {
      broadcastActuatorUpdate(update)
    })
  } catch (error) {
    console.error('Countdown update error:', error);
  }
}
  start() {
    console.log('Starting optimized scheduler...')
    
    this.stop()
    
    this.checkAndRunSchedules()
    this.updateCountdowns()

    // FIXED: Reduce frequency to prevent system overload
    // Schedule check every 5 seconds instead of 2
    this.scheduleInterval = setInterval(() => {
      this.checkAndRunSchedules()
    }, 5000);
    
    // Countdown updates every 2 seconds instead of 1 for less load
    this.countdownInterval = setInterval(() => {
      this.updateCountdowns()
    }, 2000);

    console.log('Scheduler started with reduced frequency for better performance');
  }

  stop() {
    console.log('Stopping scheduler...');
    
    if (this.scheduleInterval) {
      clearInterval(this.scheduleInterval);
      this.scheduleInterval = null;
    }
    
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    
    // Clear caches
    this.actuatorCache.clear();
    this.lastBroadcast.clear();
    
    console.log('Scheduler stopped and caches cleared');
  }

  // Add method to manually clear cache (useful for debugging)
  clearCache() {
    this.actuatorCache.clear();
    this.lastBroadcast.clear();
    this.lastCacheUpdate = 0;
    console.log('Scheduler cache cleared manually');
  }

  // Add method to get cache stats (useful for monitoring)
  getCacheStats() {
    return {
      actuatorCacheSize: this.actuatorCache.size,
      lastCacheUpdate: this.lastCacheUpdate,
      cacheAge: Date.now() - this.lastCacheUpdate,
      broadcastThrottleEntries: this.lastBroadcast.size
    };
  }
}

module.exports = new Scheduler();