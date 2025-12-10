const mongoose = require('mongoose');
const path = require('path');
const { Actuator } = require('../models/Actuator');

// Load .env from backend root directory
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

/**
 * Clean up the incorrectly generated dummy activity logs
 */
async function cleanupDummyActivityLogs() {
  try {
    // Connect to database directly
    console.log('Connecting to database...');
    const MONGO_URI = process.env.MONGO_URI;
    
    if (!MONGO_URI) {
      throw new Error('MONGO_URI not found in environment variables');
    }
    
    console.log(`Using MongoDB URI: ${MONGO_URI}`);
    
    await mongoose.connect(MONGO_URI);
    console.log('Database connected successfully!');
    
    console.log('Starting cleanup of dummy activity logs...');
    
    // Define the date range of the incorrect data
    const START_DATE = new Date('2025-09-09T08:33:00.000Z');
    const END_DATE = new Date('2025-09-14T23:59:59.999Z');
    
    console.log(`Target date range: ${START_DATE.toISOString()} to ${END_DATE.toISOString()}`);
    
    // Find actuators that have logs in this date range
    const actuators = await Actuator.find({
      'activityLog.startTime': {
        $gte: START_DATE,
        $lte: END_DATE
      }
    });
    
    console.log(`Found ${actuators.length} actuators with logs in the target date range`);
    
    let totalLogsRemoved = 0;
    
    for (const actuator of actuators) {
      const originalLogCount = actuator.activityLog.length;
      
      // Filter out logs in the target date range
      const filteredLogs = actuator.activityLog.filter(log => {
        const logTime = new Date(log.startTime);
        return logTime < START_DATE || logTime > END_DATE;
      });
      
      const logsRemoved = originalLogCount - filteredLogs.length;
      totalLogsRemoved += logsRemoved;
      
      if (logsRemoved > 0) {
        // Update the actuator with filtered logs
        await Actuator.findByIdAndUpdate(
          actuator._id,
          { $set: { activityLog: filteredLogs } }
        );
        
        console.log(`${actuator.name}: Removed ${logsRemoved} logs (${filteredLogs.length} remaining)`);
      }
    }
    
    console.log(`\n✅ Cleanup completed! Removed ${totalLogsRemoved} total log entries`);
    
  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    throw error;
  } finally {
    // Close database connection
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
      console.log('\n🔌 Database connection closed.');
    }
  }
}

// Run the cleanup script
if (require.main === module) {
  cleanupDummyActivityLogs()
    .then(() => {
      console.log('Cleanup script execution completed.');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Cleanup script failed:', error);
      process.exit(1);
    });
}

module.exports = { cleanupDummyActivityLogs };