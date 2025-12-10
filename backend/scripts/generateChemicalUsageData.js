const mongoose = require('mongoose');
const { Actuator } = require('../models/Actuator');
const connectDB = require('../config/db');
require('dotenv').config();

// Configuration
const START_DATE = new Date('2025-11-01T11:01:00.000Z'); // September 9, 2025 11:01 AM
const END_DATE = new Date('2025-11-03T23:59:59.999Z');   // September 14, 2025 11:59 PM

// Chemical usage configurations
const FERTILIZER_CONFIG = {
  // Fertilizer amounts per dispense (for 241 gallon tank)
  amounts: {
    'fertilizer-pump-a': 2410, // 2,410ml = 2.41L (10ml per gallon × 241 gallons)
    'fertilizer-pump-b': 2410, // 2,410ml = 2.41L (10ml per gallon × 241 gallons)  
    'fertilizer-pump-c': 4820  // 4,820ml = 4.82L (20ml per gallon × 241 gallons)
  },
  // Flow rate for all fertilizer pumps
  flowRate: 240, // 240ml per minute
  // Timing
  mixingTime: 5 * 60,   // 5 minutes mixing time in seconds
  intervalTime: 5 * 60, // 5 minutes interval between fertilizers in seconds
  // Usage frequency - once per week
  usageDays: ['2025-09-11'] // Only September 11 (middle of the week)
};

const PH_CONFIG = {
  amount: 5, // 5ml per dispense
  targetDaily: 190, // ~190ml per day
  interval: 10 * 60, // 10 minutes between dispenses in seconds
  flowRate: 240, // 240ml per minute (same as fertilizer pumps)
  // Usage days - 2 times in the week
  usageDays: ['2025-09-10', '2025-09-13'] // September 10 and 13
};

/**
 * Find times when irrigation pump has least activity to insert chemical usage
 */
async function findLowIrrigationTimes(targetDate) {
  const irrigationPump = await Actuator.findOne({ 
    $or: [
      { id: 'irrigation-pump' },
      { type: 'pump', name: /irrigation/i }
    ]
  });
  
  if (!irrigationPump) return [];
  
  // Get logs for the target date
  const dayStart = new Date(targetDate + 'T00:00:00.000Z');
  const dayEnd = new Date(targetDate + 'T23:59:59.999Z');
  
  const dayLogs = irrigationPump.activityLog.filter(log => {
    const logTime = new Date(log.startTime);
    return logTime >= dayStart && logTime <= dayEnd;
  });
  
  // Find gaps between irrigation cycles (should be around 15-minute intervals)
  const gaps = [];
  for (let i = 0; i < dayLogs.length - 1; i++) {
    const currentEnd = new Date(dayLogs[i].endTime);
    const nextStart = new Date(dayLogs[i + 1].startTime);
    const gapDuration = (nextStart - currentEnd) / 1000; // seconds
    
    if (gapDuration >= 300) { // At least 5 minutes gap
      gaps.push({
        start: currentEnd,
        end: nextStart,
        duration: gapDuration
      });
    }
  }
  
  // Sort gaps by duration (longest first) to find best times
  gaps.sort((a, b) => b.duration - a.duration);
  
  return gaps.slice(0, 10); // Return top 10 gaps
}

/**
 * Generate fertilizer usage logs for a specific day
 */
async function generateFertilizerLogs(targetDate) {
  console.log(`\nGenerating fertilizer usage for ${targetDate}...`);
  
  // Calculate total time needed for all fertilizers
  let totalTimeNeeded = 0;
  const pumpOrder = ['fertilizer-pump-a', 'fertilizer-pump-b', 'fertilizer-pump-c'];
  
  pumpOrder.forEach((pumpId, index) => {
    const amount = FERTILIZER_CONFIG.amounts[pumpId];
    const duration = Math.ceil((amount / FERTILIZER_CONFIG.flowRate) * 60); // Convert to seconds
    totalTimeNeeded += duration;
    
    // Add mixing time and interval time (except for the last fertilizer)
    if (index < pumpOrder.length - 1) {
      totalTimeNeeded += FERTILIZER_CONFIG.mixingTime + FERTILIZER_CONFIG.intervalTime;
    } else {
      totalTimeNeeded += FERTILIZER_CONFIG.mixingTime; // Only mixing time for last fertilizer
    }
  });
  
  console.log(`Total time needed for fertilizer sequence: ${Math.ceil(totalTimeNeeded/60)} minutes`);
  
  // Find a large enough gap or use early morning time
  const availableGaps = await findLowIrrigationTimes(targetDate);
  
  let selectedTime;
  const largeEnoughGap = availableGaps.find(gap => gap.duration >= totalTimeNeeded);
  
  if (largeEnoughGap) {
    selectedTime = new Date(largeEnoughGap.start.getTime() + 60000); // Start 1 minute after irrigation ends
    console.log(`Using irrigation gap: ${largeEnoughGap.start.toISOString()} - ${largeEnoughGap.end.toISOString()}`);
  } else {
    // Use early morning time when irrigation is less likely to interfere
    selectedTime = new Date(targetDate + 'T02:00:00.000Z'); // 2:00 AM
    console.log(`Using early morning slot: ${selectedTime.toISOString()}`);
  }
  
  const logs = [];
  let currentTime = new Date(selectedTime);
  
  // Generate logs for each fertilizer in sequence
  for (let i = 0; i < pumpOrder.length; i++) {
    const pumpId = pumpOrder[i];
    const amount = FERTILIZER_CONFIG.amounts[pumpId];
    const duration = Math.ceil((amount / FERTILIZER_CONFIG.flowRate) * 60); // Convert to seconds
    
    const startTime = new Date(currentTime);
    const endTime = new Date(startTime.getTime() + (duration * 1000));
    
    console.log(`${pumpId}: ${amount}ml (${(amount/1000).toFixed(2)}L) - ${Math.ceil(duration/60)} minutes`);
    
    const logEntry = {
      pumpId,
      startTime,
      endTime,
      duration,
      amountDispensed: amount,
      flowRate: FERTILIZER_CONFIG.flowRate,
      description: `Manual fertilizer dispensing - ${amount}ml (${(amount/1000).toFixed(2)}L) of ${pumpId.replace('-', ' ').toUpperCase()}`,
      type: 'fertilizer',
      triggeredBy: 'user',
      mode: 'manual',
      dispensingType: 'manual',
      completedSuccessfully: true
    };
    
    logs.push(logEntry);
    
    // Move to next fertilizer time (current + duration + mixing time + interval)
    if (i < pumpOrder.length - 1) { // Not the last fertilizer
      currentTime = new Date(endTime.getTime() + (FERTILIZER_CONFIG.mixingTime + FERTILIZER_CONFIG.intervalTime) * 1000);
    }
  }
  
  console.log(`Generated ${logs.length} fertilizer log entries`);
  return logs;
}

/**
 * Generate pH adjustment logs for a specific day
 */
async function generatePHLogs(targetDate) {
  console.log(`\nGenerating pH adjustment usage for ${targetDate}...`);
  
  const logs = [];
  const dispensesNeeded = Math.ceil(PH_CONFIG.targetDaily / PH_CONFIG.amount); // ~38 dispenses for 190ml
  const duration = Math.ceil((PH_CONFIG.amount / PH_CONFIG.flowRate) * 60); // Duration per dispense in seconds
  
  console.log(`Need ${dispensesNeeded} dispenses of ${PH_CONFIG.amount}ml each (${duration}s per dispense)`);
  
  // Find irrigation pump activity for the day to avoid conflicts
  const irrigationPump = await Actuator.findOne({ 
    $or: [
      { id: 'irrigation-pump' },
      { type: 'pump', name: /irrigation/i }
    ]
  });
  
  const dayStart = new Date(targetDate + 'T00:00:00.000Z');
  const dayEnd = new Date(targetDate + 'T23:59:59.999Z');
  
  let irrigationTimes = [];
  if (irrigationPump) {
    irrigationTimes = irrigationPump.activityLog
      .filter(log => {
        const logTime = new Date(log.startTime);
        return logTime >= dayStart && logTime <= dayEnd;
      })
      .map(log => ({
        start: new Date(log.startTime),
        end: new Date(log.endTime)
      }));
  }
  
  let currentTime = new Date(targetDate + 'T09:00:00.000Z'); // Start at 9 AM
  let totalDispensed = 0;
  let dispensesGenerated = 0;
  
  // Generate dispenses throughout the day
  while (currentTime < new Date(targetDate + 'T21:00:00.000Z') && dispensesGenerated < dispensesNeeded) {
    // Check if current time conflicts with irrigation
    const hasConflict = irrigationTimes.some(irrigation => {
      return currentTime >= irrigation.start && currentTime <= irrigation.end;
    });
    
    if (hasConflict) {
      // Skip to after the conflicting irrigation period
      const conflictingIrrigation = irrigationTimes.find(irrigation => {
        return currentTime >= irrigation.start && currentTime <= irrigation.end;
      });
      if (conflictingIrrigation) {
        currentTime = new Date(conflictingIrrigation.end.getTime() + 120000); // 2 minutes after irrigation ends
        continue;
      }
    }
    
    const startTime = new Date(currentTime);
    const endTime = new Date(startTime.getTime() + (duration * 1000));
    
    const logEntry = {
      pumpId: 'ph-down-pump',
      startTime,
      endTime,
      duration,
      amountDispensed: PH_CONFIG.amount,
      flowRate: PH_CONFIG.flowRate,
      description: `Manual pH adjustment - ${PH_CONFIG.amount}ml pH Down`,
      type: 'ph',
      triggeredBy: 'user',
      mode: 'manual',
      dispensingType: 'manual',
      completedSuccessfully: true
    };
    
    logs.push(logEntry);
    totalDispensed += PH_CONFIG.amount;
    dispensesGenerated++;
    
    // Move to next dispense time
    currentTime = new Date(endTime.getTime() + (PH_CONFIG.interval * 1000));
  }
  
  console.log(`Generated ${logs.length} pH adjustment entries, total: ${totalDispensed}ml`);
  return logs;
}

/**
 * Insert logs into the database for a specific pump
 */
async function insertLogsForPump(logs, pumpId) {
  if (logs.length === 0) return;
  
  // Find the pump by ID or type
  let pump = await Actuator.findOne({ id: pumpId });
  
  if (!pump) {
    // Try to find by type and name pattern
    const pumpType = pumpId.includes('fertilizer') ? 'fertilizer-pump' : 'ph-pump';
    const namePattern = pumpId.replace(/-pump|-fertilizer-pump/, '').replace(/-/g, ' ');
    
    pump = await Actuator.findOne({ 
      type: pumpType,
      name: { $regex: new RegExp(namePattern, 'i') }
    });
  }
  
  if (!pump) {
    console.log(`⚠️ Pump not found: ${pumpId} - skipping logs`);
    return;
  }
  
  console.log(`Inserting ${logs.length} logs for ${pump.name} (${pump.id})`);
  
  // Filter logs for this specific pump
  const pumpLogs = logs.filter(log => log.pumpId === pumpId).map(log => {
    const { pumpId, ...logEntry } = log; // Remove pumpId field
    return logEntry;
  });
  
  if (pumpLogs.length > 0) {
    await Actuator.findOneAndUpdate(
      { _id: pump._id },
      { 
        $push: { 
          activityLog: { 
            $each: pumpLogs 
          } 
        }
      }
    );
    
    console.log(`✅ Added ${pumpLogs.length} logs to ${pump.name}`);
  }
}

/**
 * Main function to generate all chemical usage data
 */
async function generateChemicalUsageData() {
  try {
    // Connect to database
    console.log('Connecting to database...');
    await connectDB();
    console.log('Database connected successfully!');
    
    console.log('Starting chemical usage dummy data generation...');
    console.log(`Period: ${START_DATE.toISOString()} to ${END_DATE.toISOString()}`);
    
    const allLogs = [];
    
    // Generate fertilizer usage (weekly - only one day)
    for (const usageDate of FERTILIZER_CONFIG.usageDays) {
      const fertilizerLogs = await generateFertilizerLogs(usageDate);
      allLogs.push(...fertilizerLogs);
    }
    
    // Generate pH adjustment usage (2 days per week)
    for (const usageDate of PH_CONFIG.usageDays) {
      const phLogs = await generatePHLogs(usageDate);
      allLogs.push(...phLogs);
    }
    
    // Group logs by pump and insert them
    const logsByPump = {};
    allLogs.forEach(log => {
      if (!logsByPump[log.pumpId]) {
        logsByPump[log.pumpId] = [];
      }
      logsByPump[log.pumpId].push(log);
    });
    
    // Insert logs for each pump
    for (const [pumpId, logs] of Object.entries(logsByPump)) {
      await insertLogsForPump(logs, pumpId);
    }
    
    console.log('\n✅ Chemical usage dummy data generation completed successfully!');
    
    // Summary
    console.log('\n📊 Summary:');
    console.log(`Total chemical usage entries generated: ${allLogs.length}`);
    
    Object.entries(logsByPump).forEach(([pumpId, logs]) => {
      const totalAmount = logs.reduce((sum, log) => sum + log.amountDispensed, 0);
      console.log(`${pumpId}: ${logs.length} entries, ${totalAmount}ml total`);
    });
    
  } catch (error) {
    console.error('❌ Error generating chemical usage data:', error);
  } finally {
    // Close database connection
    await mongoose.connection.close();
    console.log('\n🔌 Database connection closed.');
  }
}

// Run the script
if (require.main === module) {
  generateChemicalUsageData()
    .then(() => {
      console.log('Chemical usage script execution completed.');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Chemical usage script failed:', error);
      process.exit(1);
    });
}

module.exports = { generateChemicalUsageData };