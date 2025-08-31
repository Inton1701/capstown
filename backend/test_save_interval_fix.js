// Test file to verify the save interval throttling is working
// This is just for documentation and testing purposes

const axios = require('axios');

// Test function to demonstrate the issue and solution
async function testSaveIntervalThrottling() {
    const API_URL = 'http://localhost:5000/api';
    
    console.log('Testing save interval throttling...');
    
    // Get current save interval
    try {
        const configResponse = await axios.get(`${API_URL}/config/save-interval`);
        console.log('Current save interval:', configResponse.data);
    } catch (error) {
        console.log('Error getting save interval:', error.message);
    }
    
    // Send multiple readings rapidly to test throttling
    const testReading = {
        readings: {
            waterTemp: 25.5,
            ec: 1200,
            ph: 6.8,
            waterLevel: 15.2
        }
    };
    
    for (let i = 0; i < 5; i++) {
        try {
            const response = await axios.post(`${API_URL}/readings`, testReading);
            console.log(`Reading ${i + 1}:`, response.data.throttled ? 'THROTTLED' : 'SAVED');
        } catch (error) {
            console.log(`Reading ${i + 1} error:`, error.message);
        }
        
        // Wait 1 second between readings
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
}

// Export for potential use
module.exports = { testSaveIntervalThrottling };

/* 
ISSUE SUMMARY:
=============
The history was not following the save interval from settings because:

1. ESP32 was hardcoded to send data every 2 seconds
2. Backend was saving every incoming reading regardless of readingSaveInterval setting
3. Frontend settings had no actual effect on data collection

SOLUTION IMPLEMENTED:
===================
1. Added throttling logic to SensorController.storeSensorData()
   - Checks the readingSaveInterval setting from database
   - Compares time since last saved reading
   - Throttles (skips saving) if interval hasn't passed

2. Added /api/config/save-interval endpoint for ESP32
   - Allows ESP32 to fetch current save interval
   - No authentication required for device access
   - Returns interval in both seconds and milliseconds

OPTIONAL ESP32 ENHANCEMENT:
==========================
The ESP32 could be modified to:
- Fetch save interval on startup: GET /api/config/save-interval
- Update its sendInterval variable dynamically
- Check for setting changes periodically

Current ESP32 location: esp32_integrated_system.ino line 102
Current hardcoded value: const unsigned long sendInterval = 2000;

ESP32 modification would be in the main loop around line 2120-2125.
*/
