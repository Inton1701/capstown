const mongoose = require('mongoose');
const { Actuator } = require('../models/Actuator');
const connectDB = require('../config/db');
require('dotenv').config();

// Configuration
const START_DATE = new Date('2025-09-09T08:33:00.000Z'); // September 9, 2025 8:33 AM
const END_DATE = new Date('2025-09-14T23:59:59.999Z');   // September 14, 2025 11:59 PM

// Different start times for each actuator
const ACTUATOR_START_TIMES = {
  'irrigation-pump': new Date('2025-09-09T08:33:00.000Z'), // 8:33 AM
  'chiller': new Date('2025-09-09T08:48:00.000Z')          // 8:48 AM (15 minutes later)
};

// Days with reduced operation (to make it more realistic)
const REDUCED_OPERATION_DAYS = {
  'irrigation-pump': {
    '2025-09-11': { // September 11 - irrigation pump maintenance day
      maxCycles: 18, // Only 9 hours instead of 12 (18 cycles × 30min = 9 hours)
      reason: 'Maintenance day - reduced operation'
    }
  },
  'chiller': {
    '2025-09-12': { // September 12 - chiller maintenance day  
      maxCycles: 10, // Only 5 hours instead of 12 (10 cycles × 30min = 5 hours)
      reason: 'Maintenance day - reduced operation'
    }
  }
};

// Actuator configurations - CORRECTED FOR REAL THIS TIME
const ACTUATOR_CONFIGS = {
  'irrigation-pump': {
    duration: 15 * 60, // 15 minutes actual run time
    interval: 15 * 60, // 15 minutes wait time between runs
    type: 'pump',
    name: 'Irrigation Pump',
    flowRate: 1000 // 1000 mL/min (1L/min)
  },
  'chiller': {
    duration: 30 * 60, // 30 minutes actual run time  
    interval: 30 * 60, // 30 minutes wait time between runs
    type: 'chiller',
    name: 'Chiller',
    flowRate: null // Chillers don't have flow rate
  }
};

/**
 * Generate activity log entries for a specific actuator
 * @param {string} actuatorId - The actuator ID
 * @param {Object} config - Configuration for duration and interval
 * @returns {Array} Array of activity log entries
 */
function generateActivityLogs(actuatorId, config) {
  const logs = [];
  let currentTime = new Date(ACTUATOR_START_TIMES[actuatorId] || START_DATE);
  
  console.log(`Generating logs for ${actuatorId} starting from ${currentTime}`);
  console.log(`Duration: ${config.duration}s (${config.duration/60}min), Interval: ${config.interval}s (${config.interval/60}min)`);
  console.log(`Total cycle time: ${(config.duration + config.interval)/60}min`);
  console.log(`Expected cycles per day: ${(24 * 60) / ((config.duration + config.interval) / 60)} cycles`);
  console.log(`Expected runtime per day: ${((24 * 60) / ((config.duration + config.interval) / 60)) * (config.duration / 60) / 60} hours`);
  
  let totalRuntime = 0;
  let dayStats = {};
  
  while (currentTime < END_DATE) {
    const currentDateStr = currentTime.toISOString().split('T')[0]; // YYYY-MM-DD format
    
    // Initialize day stats if not exists
    if (!dayStats[currentDateStr]) {
      dayStats[currentDateStr] = { cycles: 0, runtime: 0 };
    }
    
    // Check if this day has reduced operation
    const reducedOp = REDUCED_OPERATION_DAYS[actuatorId]?.[currentDateStr];
    const maxCyclesForDay = reducedOp?.maxCycles || Infinity;
    
    // Skip if we've reached the max cycles for this day
    if (dayStats[currentDateStr].cycles >= maxCyclesForDay) {
      // Move to next day at same time
      const nextDay = new Date(currentTime);
      nextDay.setDate(nextDay.getDate() + 1);
      nextDay.setHours(currentTime.getHours(), currentTime.getMinutes(), 0, 0);
      currentTime = nextDay;
      continue;
    }
    
    // Calculate end time (ONLY the actual run duration)
    const startTime = new Date(currentTime);
    const endTime = new Date(startTime.getTime() + (config.duration * 1000));
    
    // Stop if end time exceeds our target date
    if (endTime > END_DATE) {
      break;
    }
    
    // Create activity log entry - ONLY for the actual run time
    const logEntry = {
      startTime: startTime,
      endTime: endTime,
      duration: config.duration, // Only the actual run duration in seconds
      amountDispensed: config.flowRate ? (config.flowRate * (config.duration / 60)) : null, // mL dispensed during run
      flowRate: config.flowRate,
      description: reducedOp ? 
        `${config.name} scheduled operation - ${config.duration/60} minute run (${reducedOp.reason})` :
        `${config.name} scheduled operation - ${config.duration/60} minute run`,
      type: 'auto', // Auto mode
      triggeredBy: 'schedule', // Triggered by schedule
      mode: 'auto', // Auto mode
      dispensingType: 'auto',
      completedSuccessfully: true
    };
    
    logs.push(logEntry);
    totalRuntime += config.duration;
    
    // Update day stats
    dayStats[currentDateStr].cycles++;
    dayStats[currentDateStr].runtime += config.duration / 3600; // Convert to hours
    
    // Move to next cycle (start time + duration + interval = total cycle time)
    currentTime = new Date(startTime.getTime() + ((config.duration + config.interval) * 1000));
  }
  
  // Log daily statistics
  console.log('\nDaily operation summary:');
  Object.entries(dayStats).forEach(([date, stats]) => {
    const reducedOp = REDUCED_OPERATION_DAYS[actuatorId]?.[date];
    const status = reducedOp ? ` (${reducedOp.reason})` : '';
    console.log(`  ${date}: ${stats.cycles} cycles, ${stats.runtime.toFixed(1)}h runtime${status}`);
  });
  
  const totalRuntimeHours = totalRuntime / 3600;
  const dailyAverage = totalRuntimeHours / Object.keys(dayStats).length;
  console.log(`\nGenerated ${logs.length} log entries. Total runtime: ${totalRuntimeHours.toFixed(1)}h, Daily average: ${dailyAverage.toFixed(1)}h`);
  
  return logs;
}

/**
 * Find or create actuators and add activity logs
 */
async function generateDummyActivityLogs() {
  try {
    // Connect to database first
    console.log('Connecting to database...');
    await connectDB();
    console.log('Database connected successfully!');
    
    console.log('Starting dummy activity log generation...');
    
    for (const [actuatorId, config] of Object.entries(ACTUATOR_CONFIGS)) {
      console.log(`\nProcessing ${actuatorId}...`);
      
      // Find the actuator by type and name pattern
      let actuator = await Actuator.findOne({ 
        type: config.type,
        name: { $regex: new RegExp(config.name, 'i') }
      });
      
      // If not found, try to find by ID
      if (!actuator) {
        actuator = await Actuator.findOne({ id: actuatorId });
      }
      
      // If still not found, create a new actuator
      if (!actuator) {
        console.log(`Creating new actuator: ${actuatorId}`);
        actuator = new Actuator({
          id: actuatorId,
          pin: actuatorId === 'irrigation-pump' ? 12 : 13, // Sample pins
          name: config.name,
          type: config.type,
          mode: 'auto',
          enabled: true,
          flowRate: config.flowRate,
          schedule: {
            enabled: true,
            activeDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
            interval: {
              hours: Math.floor((config.duration + config.interval) / 3600),
              minutes: Math.floor(((config.duration + config.interval) % 3600) / 60),
              seconds: (config.duration + config.interval) % 60
            },
            duration: {
              hours: Math.floor(config.duration / 3600),
              minutes: Math.floor((config.duration % 3600) / 60),
              seconds: config.duration % 60
            }
          },
          activityLog: []
        });
        
        await actuator.save();
        console.log(`Created actuator: ${actuator.id}`);
      } else {
        console.log(`Found existing actuator: ${actuator.id} (${actuator.name})`);
      }
      
      // Generate activity logs
      const newLogs = generateActivityLogs(actuatorId, config);
      
      // Add the new logs to the existing activity log
      await Actuator.findOneAndUpdate(
        { _id: actuator._id },
        { 
          $push: { 
            activityLog: { 
              $each: newLogs 
            } 
          }
        }
      );
      
      console.log(`Added ${newLogs.length} activity log entries to ${actuator.name}`);
      
      // Display sample log entries
      if (newLogs.length > 0) {
        console.log('\nSample log entries:');
        console.log('First entry:', {
          startTime: newLogs[0].startTime.toISOString(),
          endTime: newLogs[0].endTime.toISOString(),
          duration: `${newLogs[0].duration}s (${newLogs[0].duration/60}min)`,
          amountDispensed: newLogs[0].amountDispensed ? `${newLogs[0].amountDispensed}mL` : 'N/A'
        });
        console.log('Last entry:', {
          startTime: newLogs[newLogs.length-1].startTime.toISOString(),
          endTime: newLogs[newLogs.length-1].endTime.toISOString(),
          duration: `${newLogs[newLogs.length-1].duration}s (${newLogs[newLogs.length-1].duration/60}min)`,
          amountDispensed: newLogs[newLogs.length-1].amountDispensed ? `${newLogs[newLogs.length-1].amountDispensed}mL` : 'N/A'
        });
      }
    }
    
    console.log('\n✅ Dummy activity log generation completed successfully!');
    
    // Summary
    console.log('\n📊 Summary:');
    for (const [actuatorId, config] of Object.entries(ACTUATOR_CONFIGS)) {
      const actuator = await Actuator.findOne({ 
        $or: [
          { id: actuatorId },
          { type: config.type, name: { $regex: new RegExp(config.name, 'i') } }
        ]
      });
      
      if (actuator) {
        const totalLogs = actuator.activityLog.length;
        const recentLogs = actuator.activityLog.filter(log => 
          log.startTime >= START_DATE && log.startTime <= END_DATE
        ).length;
        
        console.log(`${actuator.name}: ${recentLogs} new logs (${totalLogs} total)`);
      }
    }
    
  } catch (error) {
    console.error('❌ Error generating dummy activity logs:', error);
  } finally {
    // Close database connection
    await mongoose.connection.close();
    console.log('\n🔌 Database connection closed.');
  }
}

// Run the script
if (require.main === module) {
  generateDummyActivityLogs()
    .then(() => {
      console.log('Script execution completed.');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Script failed:', error);
      process.exit(1);
    });
}

module.exports = { generateDummyActivityLogs };