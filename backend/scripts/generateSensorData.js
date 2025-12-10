const mongoose = require('mongoose');
const { Sensor, SensorConfig } = require('../models/Sensor');
const connectDB = require('../config/db');
require('dotenv').config();

// Configuration
const START_DATE = new Date('2025-09-09T08:13:00.000Z'); // September 9, 2025 8:13 AM
const END_DATE = new Date('2025-09-14T23:59:59.999Z');   // September 14, 2025 11:59 PM
const INTERVAL_MINUTES = 5; // 5-minute intervals

// Realistic sensor ranges and patterns
const SENSOR_PATTERNS = {
  ph: {
    optimal: { min: 5.8, max: 6.2 }, // Optimal range for hydroponic lettuce
    baseValue: 6.0,
    dailyDrift: 0.3, // pH can drift throughout the day
    randomVariation: 0.1,
    trends: {
      // pH tends to rise during day (plant uptake), lower at night
      hourlyAdjustment: (hour) => {
        return Math.sin((hour - 6) * Math.PI / 12) * 0.15; // Peak around 6 PM
      }
    }
  },
  ec: {
    optimal: { min: 1.4, max: 1.8 }, // Good range for lettuce
    baseValue: 1.6,
    dailyDrift: 0.2,
    randomVariation: 0.05,
    trends: {
      // EC decreases as plants consume nutrients
      hourlyAdjustment: (hour) => {
        return -Math.sin((hour - 8) * Math.PI / 14) * 0.1; // Gradual decrease during day
      }
    }
  },
  waterTemp: {
    optimal: { min: 20, max: 26 }, // Good range for root health
    baseValue: 23,
    dailyDrift: 2,
    randomVariation: 0.5,
    trends: {
      // Water temp follows air temp but with lag and dampening
      hourlyAdjustment: (hour) => {
        return Math.sin((hour - 14) * Math.PI / 12) * 1.5; // Peak around 2 PM with lag
      }
    }
  },
  airTemp: {
    optimal: { min: 20, max: 30 }, // Greenhouse temperature range
    baseValue: 25,
    dailyDrift: 5,
    randomVariation: 1,
    trends: {
      // Typical greenhouse temperature cycle
      hourlyAdjustment: (hour) => {
        if (hour >= 6 && hour <= 18) {
          // Day time - higher temps
          return Math.sin((hour - 6) * Math.PI / 12) * 3;
        } else {
          // Night time - cooler
          return -2 + Math.sin((hour + 6) * Math.PI / 12) * 1;
        }
      }
    }
  },
  humidity: {
    optimal: { min: 50, max: 70 }, // Good range for lettuce
    baseValue: 60,
    dailyDrift: 10,
    randomVariation: 3,
    trends: {
      // Humidity typically higher at night, lower during day
      hourlyAdjustment: (hour) => {
        return -Math.sin((hour - 12) * Math.PI / 12) * 8; // Lower midday, higher at night
      }
    }
  },
  waterLevel: {
    optimal: { min: 30, max: 100 }, // Tank level percentage
    baseValue: 85,
    dailyDrift: 15,
    randomVariation: 2,
    trends: {
      // Water level decreases gradually due to evaporation and plant uptake
      dailyDecrease: 0.5, // 0.5% per day
      hourlyAdjustment: (hour) => {
        // Slight decrease during day due to higher evaporation
        return hour >= 8 && hour <= 18 ? -0.1 : 0;
      }
    }
  }
};

// Daily events that affect sensor readings
const DAILY_EVENTS = {
  '2025-09-09': {
    description: 'Initial setup day',
    adjustments: {
      ph: 0.1, // Slightly higher pH as system stabilizes
      ec: 0.05 // Slightly lower EC
    }
  },
  '2025-09-10': {
    description: 'Normal operation',
    adjustments: {}
  },
  '2025-09-11': {
    description: 'Fertilizer addition day',
    adjustments: {
      ec: 0.3, // Higher EC after fertilizer
      ph: -0.2 // Lower pH after fertilizer
    }
  },
  '2025-09-12': {
    description: 'pH adjustment day',
    adjustments: {
      ph: 0.25 // pH corrected
    }
  },
  '2025-09-13': {
    description: 'Normal operation',
    adjustments: {}
  },
  '2025-09-14': {
    description: 'System maintenance',
    adjustments: {
      waterLevel: 15 // Tank refill
    }
  }
};

/**
 * Generate realistic sensor value based on time and patterns
 */
function generateSensorValue(sensorType, timestamp, dayKey) {
  const pattern = SENSOR_PATTERNS[sensorType];
  const hour = timestamp.getHours();
  const minute = timestamp.getMinutes();
  const dayEvents = DAILY_EVENTS[dayKey] || { adjustments: {} };
  
  // Start with base value
  let value = pattern.baseValue;
  
  // Add hourly trend
  if (pattern.trends.hourlyAdjustment) {
    value += pattern.trends.hourlyAdjustment(hour + minute / 60);
  }
  
  // Add daily event adjustments
  if (dayEvents.adjustments[sensorType]) {
    value += dayEvents.adjustments[sensorType];
  }
  
  // Add daily water level decrease
  if (sensorType === 'waterLevel' && pattern.trends.dailyDecrease) {
    const daysPassed = (timestamp - START_DATE) / (1000 * 60 * 60 * 24);
    value -= daysPassed * pattern.trends.dailyDecrease;
  }
  
  // Add random variation
  const randomVariation = (Math.random() - 0.5) * 2 * pattern.randomVariation;
  value += randomVariation;
  
  // Add some temporal correlation (smooth changes)
  const timeNoise = Math.sin(timestamp.getTime() / (1000 * 60 * 30)) * pattern.randomVariation * 0.3;
  value += timeNoise;
  
  // Ensure value stays within reasonable bounds
  const { min, max } = pattern.optimal;
  const buffer = (max - min) * 0.3; // Allow 30% outside optimal range
  value = Math.max(min - buffer, Math.min(max + buffer, value));
  
  // Round to appropriate precision
  if (sensorType === 'ph') {
    return Math.round(value * 100) / 100; // 2 decimal places
  } else if (sensorType === 'ec') {
    return Math.round(value * 100) / 100; // 2 decimal places
  } else if (sensorType === 'waterTemp' || sensorType === 'airTemp') {
    return Math.round(value * 10) / 10; // 1 decimal place
  } else {
    return Math.round(value); // Integers for humidity and water level
  }
}

/**
 * Get sensor status based on value and optimal ranges
 */
async function getSensorStatus(sensorType, value) {
  try {
    return await SensorConfig.getSensorStatus(sensorType, value);
  } catch (error) {
    // Fallback to manual status calculation
    const pattern = SENSOR_PATTERNS[sensorType];
    const { min, max } = pattern.optimal;
    
    if (value >= min && value <= max) {
      return 'optimal';
    } else if (value >= min - 0.5 && value <= max + 0.5) {
      return 'warning';
    } else {
      return 'critical';
    }
  }
}

/**
 * Generate realistic raw ADC and voltage values for sensors that have them
 */
function generateRawValues(sensorType, value) {
  const rawValues = {};
  
  if (sensorType === 'ph') {
    // pH sensor typically outputs 0-5V for pH 0-14
    rawValues.voltage = (value / 14) * 5 + (Math.random() - 0.5) * 0.1;
    rawValues.raw_adc = Math.round((rawValues.voltage / 5) * 4095); // 12-bit ADC
  } else if (sensorType === 'ec') {
    // EC sensor - simulate voltage output
    rawValues.voltage = (value / 5) * 3.3 + (Math.random() - 0.5) * 0.05;
    rawValues.raw_adc = Math.round((rawValues.voltage / 3.3) * 4095);
  }
  
  // Ensure values are within valid ranges
  if (rawValues.voltage) {
    rawValues.voltage = Math.max(0, Math.min(5, rawValues.voltage));
    rawValues.voltage = Math.round(rawValues.voltage * 1000) / 1000; // 3 decimal places
  }
  
  if (rawValues.raw_adc) {
    rawValues.raw_adc = Math.max(0, Math.min(4095, rawValues.raw_adc));
  }
  
  return rawValues;
}

/**
 * Calculate water level percentage and volume
 */
function calculateWaterLevelData(level) {
  // Assume tank capacity of 241 gallons (912 liters)
  const tankCapacityLiters = 912;
  const percentage = Math.max(0, Math.min(100, level));
  const volume = (percentage / 100) * tankCapacityLiters;
  
  return {
    percentage: Math.round(percentage),
    volume: Math.round(volume * 10) / 10, // 1 decimal place
    totalVolume: tankCapacityLiters
  };
}

/**
 * Generate all sensor readings for a specific timestamp
 */
async function generateSensorReading(timestamp) {
  const dayKey = timestamp.toISOString().split('T')[0]; // YYYY-MM-DD format
  
  // Generate individual sensor values
  const ph = generateSensorValue('ph', timestamp, dayKey);
  const ec = generateSensorValue('ec', timestamp, dayKey);
  const waterTemp = generateSensorValue('waterTemp', timestamp, dayKey);
  const airTemp = generateSensorValue('airTemp', timestamp, dayKey);
  const humidity = generateSensorValue('humidity', timestamp, dayKey);
  const waterLevel = generateSensorValue('waterLevel', timestamp, dayKey);
  
  // Generate raw sensor data
  const phRaw = generateRawValues('ph', ph);
  const ecRaw = generateRawValues('ec', ec);
  const waterLevelData = calculateWaterLevelData(waterLevel);
  
  // Create the sensor reading object
  const reading = {
    deviceId: 'SENSOR001',
    readings: {
      ph: {
        value: ph,
        raw_adc: phRaw.raw_adc,
        voltage: phRaw.voltage,
        status: await getSensorStatus('ph', ph)
      },
      ec: {
        value: ec,
        raw_adc: ecRaw.raw_adc,
        voltage: ecRaw.voltage,
        status: await getSensorStatus('ec', ec)
      },
      waterTemp: {
        value: waterTemp,
        status: await getSensorStatus('waterTemp', waterTemp)
      },
      airTemp: {
        value: airTemp,
        status: await getSensorStatus('airTemp', airTemp),
        timestamp: timestamp
      },
      humidity: {
        value: humidity,
        status: await getSensorStatus('humidity', humidity),
        timestamp: timestamp
      },
      waterLevel: {
        value: waterLevel,
        status: await getSensorStatus('waterLevel', waterLevel),
        percentage: waterLevelData.percentage,
        volume: waterLevelData.volume,
        totalVolume: waterLevelData.totalVolume
      }
    },
    timestamp: timestamp
  };
  
  return reading;
}

/**
 * Generate all sensor dummy data
 */
async function generateSensorDummyData() {
  try {
    // Connect to database
    console.log('Connecting to database...');
    await connectDB();
    console.log('Database connected successfully!');
    
    console.log('Starting sensor dummy data generation...');
    console.log(`Period: ${START_DATE.toISOString()} to ${END_DATE.toISOString()}`);
    console.log(`Interval: ${INTERVAL_MINUTES} minutes`);
    
    const readings = [];
    let currentTime = new Date(START_DATE);
    let count = 0;
    
    // Generate readings at specified intervals
    while (currentTime <= END_DATE) {
      const reading = await generateSensorReading(currentTime);
      readings.push(reading);
      count++;
      
      // Log progress every 100 readings
      if (count % 100 === 0) {
        console.log(`Generated ${count} readings... (${currentTime.toISOString()})`);
      }
      
      // Move to next interval
      currentTime = new Date(currentTime.getTime() + (INTERVAL_MINUTES * 60 * 1000));
    }
    
    console.log(`\nGenerated ${readings.length} sensor readings`);
    
    // Insert readings in batches
    const batchSize = 100;
    let inserted = 0;
    
    for (let i = 0; i < readings.length; i += batchSize) {
      const batch = readings.slice(i, i + batchSize);
      await Sensor.insertMany(batch);
      inserted += batch.length;
      
      if (inserted % 500 === 0 || inserted === readings.length) {
        console.log(`Inserted ${inserted}/${readings.length} readings...`);
      }
    }
    
    console.log('\n✅ Sensor dummy data generation completed successfully!');
    
    // Generate summary statistics
    console.log('\n📊 Generated Data Summary:');
    console.log(`Total readings: ${readings.length}`);
    console.log(`Time span: ${Math.round((END_DATE - START_DATE) / (1000 * 60 * 60 * 24))} days`);
    console.log(`Readings per day: ${Math.round(readings.length / ((END_DATE - START_DATE) / (1000 * 60 * 60 * 24)))}`);
    
    // Sample some readings for verification
    const sampleReadings = [readings[0], readings[Math.floor(readings.length / 2)], readings[readings.length - 1]];
    
    console.log('\n📋 Sample Readings:');
    sampleReadings.forEach((reading, index) => {
      const label = index === 0 ? 'First' : index === 1 ? 'Middle' : 'Last';
      console.log(`${label} (${reading.timestamp.toISOString()}):`);
      console.log(`  pH: ${reading.readings.ph.value} (${reading.readings.ph.status})`);
      console.log(`  EC: ${reading.readings.ec.value} mS/cm (${reading.readings.ec.status})`);
      console.log(`  Water Temp: ${reading.readings.waterTemp.value}°C (${reading.readings.waterTemp.status})`);
      console.log(`  Air Temp: ${reading.readings.airTemp.value}°C (${reading.readings.airTemp.status})`);
      console.log(`  Humidity: ${reading.readings.humidity.value}% (${reading.readings.humidity.status})`);
      console.log(`  Water Level: ${reading.readings.waterLevel.percentage}% (${reading.readings.waterLevel.status})`);
      console.log('');
    });
    
  } catch (error) {
    console.error('❌ Error generating sensor dummy data:', error);
  } finally {
    // Close database connection
    await mongoose.connection.close();
    console.log('🔌 Database connection closed.');
  }
}

// Run the script
if (require.main === module) {
  generateSensorDummyData()
    .then(() => {
      console.log('Sensor data generation script execution completed.');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Sensor data generation script failed:', error);
      process.exit(1);
    });
}

module.exports = { generateSensorDummyData };