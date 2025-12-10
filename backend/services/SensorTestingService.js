const { Sensor, SensorConfig } = require('../models/Sensor');
const { broadcastSensorUpdate, broadcastSensorTestUpdate } = require('./websocket');
const NotificationController = require('../controllers/NotificationController');

// State management for sensor testing
let sensorTestingState = {
  active: false,
  config: null,
  interval: null,
  startTime: null,
  readingCount: 0,
  intervalDuration: 5000, // milliseconds
  ranges: {
    ph: { min: 6.0, max: 8.0 },
    ec: { min: 1.0, max: 3.0 },
    waterTemp: { min: 18.0, max: 26.0 },
    airTemp: { min: 20.0, max: 30.0 },
    humidity: { min: 40.0, max: 80.0 },
    waterLevel: { min: 20.0, max: 100.0 }
  }
};

class SensorTestingService {
  constructor() {
    // Cleanup on process exit
    process.on('exit', () => this.stopTesting());
    process.on('SIGINT', () => this.stopTesting());
    process.on('SIGTERM', () => this.stopTesting());
  }

  // Get current testing state
  getState() {
    return {
      ...sensorTestingState,
      interval: null // Don't expose interval object
    };
  }

  // Check if testing is active
  isActive() {
    return sensorTestingState.active;
  }

  // Generate random value within range
  generateRandomValue(min, max, decimals = 1) {
    const value = Math.random() * (max - min) + min;
    return parseFloat(value.toFixed(decimals));
  }

  // Generate sensor values based on configured ranges
  generateSensorValues() {
    const values = {};
    
    for (const [sensorType, range] of Object.entries(sensorTestingState.ranges)) {
      if (range.min !== null && range.max !== null && range.max > range.min) {
        values[sensorType] = this.generateRandomValue(range.min, range.max, 1);
      }
    }
    
    return values;
  }

  // Get sensor status for a value
  async getSensorStatus(sensorType, value) {
    try {
      return await SensorConfig.getSensorStatus(sensorType, value);
    } catch (error) {
      console.warn(`Error getting sensor status for ${sensorType}:`, error.message);
      return 'unknown';
    }
  }

  // Create and store sensor reading
  async createSensorReading(values) {
    try {
      // Check if we should throttle database saves based on save interval setting
      let shouldSaveToDatabase = true;
      let saveInterval = 5; // Default to 5 seconds

      try {
        const Settings = require('../models/Settings');
        const settings = await Settings.getOrCreateDefault();
        saveInterval = settings.dataManagement?.readingSaveInterval || 5;

        // Get the last reading timestamp
        const lastReading = await Sensor.findOne().sort({ timestamp: -1 });

        if (lastReading) {
          const timeSinceLastSave = (new Date() - new Date(lastReading.timestamp)) / 1000;

          // If not enough time has passed, skip database save but continue with realtime broadcast
          if (timeSinceLastSave < saveInterval) {
            shouldSaveToDatabase = false;
          }
        }
      } catch (settingsError) {
        // If we can't get settings, continue with normal behavior
        console.warn('Could not fetch save interval settings, proceeding with save:', settingsError.message);
      }

      console.log(`[SensorTesting] Save interval: ${saveInterval}s, Should save to DB: ${shouldSaveToDatabase}`);

      // Get the latest reading to preserve values not being tested
      const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
      const readingsObject = {};

      // Build readings object with status information
      for (const [sensorType, value] of Object.entries(values)) {
        if (value !== undefined && value !== null) {
          readingsObject[sensorType] = {
            value: parseFloat(value),
            status: await this.getSensorStatus(sensorType, value),
            timestamp: new Date()
          };
        } else if (latestReading?.readings?.[sensorType]) {
          // Preserve existing value if not testing this sensor
          readingsObject[sensorType] = latestReading.readings[sensorType];
        } else {
          // Default value if no existing reading
          readingsObject[sensorType] = {
            value: 0,
            status: await this.getSensorStatus(sensorType, 0),
            timestamp: new Date()
          };
        }
      }

      // Handle water level percentage calculation if testing water level
      if (values.waterLevel !== undefined) {
        const WaterCalibration = require('../models/WaterCalibration');
        const waterCalibration = await WaterCalibration.findOne({ isActive: true });
        if (waterCalibration && values.waterLevel > 0) {
          const percentage = waterCalibration.calculateWaterPercentage(values.waterLevel);
          readingsObject.waterLevel.percentage = percentage;
          // Update status based on percentage instead of raw distance
          readingsObject.waterLevel.status = await this.getSensorStatus('waterLevel', percentage);
        }
      }

      let reading = null;

      // Only save to database if save interval has passed
      if (shouldSaveToDatabase) {
        // Create the sensor reading
        reading = await Sensor.create({
          deviceId: 'SENSOR_TEST',
          readings: readingsObject,
          timestamp: new Date()
        });
      }

      // Increment reading count
      sensorTestingState.readingCount++;

      // Always broadcast realtime update via WebSocket (regardless of save interval)
      broadcastSensorUpdate(readingsObject);

      // Broadcast test-specific update
      broadcastSensorTestUpdate({
        type: 'reading_generated',
        readingCount: sensorTestingState.readingCount,
        values: values,
        timestamp: new Date(),
        testState: this.getState(),
        throttled: !shouldSaveToDatabase,
        saveInterval: saveInterval
      });

      // Check sensor status and create notifications if needed (only if we saved to database)
      if (shouldSaveToDatabase && reading) {
        try {
          await NotificationController.checkSensorStatus(reading.readings);
        } catch (notificationError) {
          console.warn('Notification check failed during sensor testing:', notificationError.message);
        }
      }

      return reading || { readings: readingsObject, timestamp: new Date(), throttled: !shouldSaveToDatabase };

    } catch (error) {
      console.error('Error creating sensor reading during testing:', error);
      throw error;
    }
  }

  // Start continuous sensor testing
  async startTesting(config = {}) {
    try {
      if (sensorTestingState.active) {
        throw new Error('Sensor testing is already active');
      }

      // Validate and set configuration
      const {
        updateInterval = 5, // seconds
        ranges = {}
      } = config;

      // Validate interval
      if (updateInterval < 1 || updateInterval > 300) {
        throw new Error('Update interval must be between 1 and 300 seconds');
      }

      // Validate and update ranges
      const validatedRanges = { ...sensorTestingState.ranges };
      for (const [sensorType, range] of Object.entries(ranges)) {
        if (range && typeof range === 'object') {
          const min = parseFloat(range.min);
          const max = parseFloat(range.max);
          
          if (!isNaN(min) && !isNaN(max) && max > min) {
            validatedRanges[sensorType] = { min, max };
          }
        }
      }

      // Update state
      sensorTestingState.active = true;
      sensorTestingState.config = config;
      sensorTestingState.ranges = validatedRanges;
      sensorTestingState.intervalDuration = updateInterval * 1000;
      sensorTestingState.startTime = new Date();
      sensorTestingState.readingCount = 0;

      // Broadcast testing started
      broadcastSensorTestUpdate({
        type: 'testing_started',
        config: {
          updateInterval,
          ranges: validatedRanges
        },
        startTime: sensorTestingState.startTime,
        testState: this.getState()
      });

      // Generate first reading immediately
      const values = this.generateSensorValues();
      await this.createSensorReading(values);

      console.log(`[SensorTesting] Started with ${updateInterval}s generation interval`);

      // Set up interval for continuous testing
      sensorTestingState.interval = setInterval(async () => {
        if (!sensorTestingState.active) {
          this.stopTesting();
          return;
        }

        try {
          const values = this.generateSensorValues();
          await this.createSensorReading(values);
        } catch (error) {
          console.error('Error during sensor testing interval:', error);
          // Continue testing despite errors
        }
      }, sensorTestingState.intervalDuration);

      console.log(`Sensor testing started with ${updateInterval}s interval`);
      
      return {
        success: true,
        message: 'Sensor testing started successfully',
        config: {
          updateInterval,
          ranges: validatedRanges
        },
        state: this.getState()
      };

    } catch (error) {
      // Cleanup on error
      sensorTestingState.active = false;
      if (sensorTestingState.interval) {
        clearInterval(sensorTestingState.interval);
        sensorTestingState.interval = null;
      }

      console.error('Error starting sensor testing:', error);
      throw error;
    }
  }

  // Stop sensor testing
  async stopTesting() {
    try {
      if (!sensorTestingState.active) {
        return {
          success: true,
          message: 'Sensor testing was not active'
        };
      }

      // Clear interval
      if (sensorTestingState.interval) {
        clearInterval(sensorTestingState.interval);
        sensorTestingState.interval = null;
      }

      // Calculate testing duration
      const duration = sensorTestingState.startTime ? 
        new Date() - sensorTestingState.startTime : 0;

      const finalState = {
        readingCount: sensorTestingState.readingCount,
        duration: Math.round(duration / 1000), // seconds
        endTime: new Date()
      };

      // Reset state
      sensorTestingState.active = false;
      sensorTestingState.config = null;
      sensorTestingState.startTime = null;
      sensorTestingState.readingCount = 0;

      // Broadcast testing stopped
      broadcastSensorTestUpdate({
        type: 'testing_stopped',
        finalState,
        testState: this.getState()
      });

      console.log(`Sensor testing stopped. Generated ${finalState.readingCount} readings in ${finalState.duration} seconds`);

      return {
        success: true,
        message: 'Sensor testing stopped successfully',
        finalState
      };

    } catch (error) {
      console.error('Error stopping sensor testing:', error);
      throw error;
    }
  }

  // Update testing configuration (ranges only while running)
  async updateConfig(newRanges) {
    try {
      if (!sensorTestingState.active) {
        throw new Error('Cannot update configuration - sensor testing is not active');
      }

      // Validate and update ranges
      const validatedRanges = { ...sensorTestingState.ranges };
      for (const [sensorType, range] of Object.entries(newRanges)) {
        if (range && typeof range === 'object') {
          const min = parseFloat(range.min);
          const max = parseFloat(range.max);
          
          if (!isNaN(min) && !isNaN(max) && max > min) {
            validatedRanges[sensorType] = { min, max };
          }
        }
      }

      sensorTestingState.ranges = validatedRanges;

      // Broadcast configuration update
      broadcastSensorTestUpdate({
        type: 'config_updated',
        ranges: validatedRanges,
        testState: this.getState()
      });

      return {
        success: true,
        message: 'Testing configuration updated successfully',
        ranges: validatedRanges
      };

    } catch (error) {
      console.error('Error updating sensor testing config:', error);
      throw error;
    }
  }
}

// Export singleton instance
module.exports = new SensorTestingService();
