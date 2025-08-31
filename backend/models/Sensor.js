const mongoose = require('mongoose');

// Define sensor limits schema as subdocument
const sensorLimitSchema = new mongoose.Schema({
  sensorType: {
    type: String,
    required: true,
    enum: ['ph', 'ec', 'waterTemp', 'airTemp', 'humidity', 'waterLevel']
  },
  displayName: {
    type: String,
    required: true
  },
  minValue: {
    type: Number,
    required: true
  },
  maxValue: {
    type: Number,
    required: true
  },
  warningThreshold: {
    type: Number,
    default: 0.1, // 10% buffer for warning zone
    min: 0,
    max: 1
  },
  unit: {
    type: String,
    required: true
  },
  notificationsEnabled: {
    type: Boolean,
    default: true
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, { _id: false });

const sensorSchema = new mongoose.Schema({
    deviceId: {
        type: String,
        required: [true, 'Device ID is required'],
        default: 'SENSOR001'
    },
    readings: {
        ph: {
            raw_adc: {
                type: Number,
                required: false
            },
            voltage: {
                type: Number,
                required: false
            },
            value: {
                type: Number,
                required: false,
                min: 0,
                max: 50,
                default: 0
            },
            status: {
                type: String,
                enum: ['optimal', 'warning', 'critical'],
                default: 'critical'
            }
        },
        ec: {
            raw_adc: {
                type: Number,
                required: false
            },
            voltage: {
                type: Number,
                required: false
            },
            value: {
                type: Number,
                required: false,
                min: 0,
                default: 0
            },
            status: {
                type: String,
                enum: ['optimal', 'warning', 'critical'],
                default: 'critical'
            }
        },
        waterTemp: {
            value: {
                type: Number,
                required: false,
                default: 0
            },
            status: {
                type: String,
                enum: ['optimal', 'warning', 'critical'],
                default: 'critical'
            }
        },
        airTemp: {
            value: {
                type: Number,
                required: false,
                default: 0
            },
            status: {
                type: String,
                enum: ['optimal', 'warning', 'critical'],
                default: 'critical'
            },
            timestamp: {
                type: Date,
                default: Date.now
            }
        },
        humidity: {
            value: {
                type: Number,
                required: false,
                min: 0,
                max: 100,
                default: 0
            },
            status: {
                type: String,
                enum: ['optimal', 'warning', 'critical'],
                default: 'critical'
            },
            timestamp: {
                type: Date,
                default: Date.now
            }
        },
        waterLevel: {
            value: {
                type: Number,
                required: false,
                default: 0
            },
            status: {
                type: String,
                enum: ['optimal', 'warning', 'critical'],
                default: 'optimal'
            },
            percentage: {
                type: Number,
                default: 0
            },
            volume: {
                type: Number,
                default: 0
            },
            totalVolume: {
                type: Number,
                default: 0
            }
        }
    },
    timestamp: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

// Sensor configuration schema for storing limits
const sensorConfigSchema = new mongoose.Schema({
  configType: {
    type: String,
    required: true,
    enum: ['sensor-limits'],
    default: 'sensor-limits'
  },
  limits: [sensorLimitSchema],
  lastUpdated: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Static method to get sensor limits
sensorConfigSchema.statics.getSensorLimits = async function() {
  let config = await this.findOne({ configType: 'sensor-limits' });
  
  if (!config) {
    // Create default limits if none exist
    const defaultLimits = [
      {
        sensorType: 'ph',
        displayName: 'pH Levels',
        minValue: 5.5,
        maxValue: 6.5,
        unit: 'pH',
        warningThreshold: 0.1
      },
      {
        sensorType: 'ec',
        displayName: 'Electronic Conductivity',
        minValue: 1.2,
        maxValue: 2.0,
        unit: 'mS/cm',
        warningThreshold: 0.1
      },
      {
        sensorType: 'waterLevel',
        displayName: 'Water Level',
        minValue: 30,
        maxValue: 100,
        unit: '%',
        warningThreshold: 0.1
      },
      {
        sensorType: 'airTemp',
        displayName: 'Air Temperature',
        minValue: 20,
        maxValue: 30,
        unit: '°C',
        warningThreshold: 0.1
      },
      {
        sensorType: 'humidity',
        displayName: 'Humidity',
        minValue: 50,
        maxValue: 70,
        unit: '%',
        warningThreshold: 0.1
      },
      {
        sensorType: 'waterTemp',
        displayName: 'Water Temperature',
        minValue: 20,
        maxValue: 26,
        unit: '°C',
        warningThreshold: 0.1
      }
    ];

    config = await this.create({
      configType: 'sensor-limits',
      limits: defaultLimits
    });
  }
  
  return config.limits;
};

// Static method to update sensor limits
sensorConfigSchema.statics.updateSensorLimits = async function(sensorType, updateData) {
  let config = await this.findOne({ configType: 'sensor-limits' });
  
  if (!config) {
    await this.getSensorLimits(); // Create defaults
    config = await this.findOne({ configType: 'sensor-limits' });
  }

  // Find and update the specific sensor limit
  const limitIndex = config.limits.findIndex(limit => limit.sensorType === sensorType);
  
  if (limitIndex !== -1) {
    // Update existing limit
    Object.assign(config.limits[limitIndex], updateData);
  } else {
    // Add new limit
    config.limits.push({
      sensorType,
      ...updateData
    });
  }

  config.lastUpdated = new Date();
  await config.save();
  
  return config.limits[limitIndex !== -1 ? limitIndex : config.limits.length - 1];
};

sensorConfigSchema.statics.getSensorStatus = async function(sensorType, value) {
  const limits = await this.getSensorLimits();
  const sensorLimit = limits.find(limit => limit.sensorType === sensorType);
  
  if (!sensorLimit) {
    return 'critical'; // Default status if no limits found
  }

  // Handle abnormal values: null, undefined, zero, or negative values as critical
  if (value === null || value === undefined) {
    return 'critical';
  }

  const numValue = parseFloat(value);
  
  // Check if value is a valid number
  if (isNaN(numValue) || !isFinite(numValue)) {
    return 'critical';
  }

  // Handle zero or negative values as critical (except for pH which can be 0)
  if (numValue <= 0 && sensorType !== 'ph') {
    return 'critical';
  }

  // For pH, zero is also critical (no solution should have 0 pH)
  if (sensorType === 'ph' && numValue <= 0) {
    return 'critical';
  }

  // Special handling for pH values outside normal range (uncalibrated sensor)
  if (sensorType === 'ph' && (numValue > 14 || numValue < 0)) {
    return 'critical'; // Uncalibrated or faulty sensor
  }

  // Calculate warning thresholds
  const range = sensorLimit.maxValue - sensorLimit.minValue;
  const warningBuffer = range * sensorLimit.warningThreshold;
  
  const warningMin = sensorLimit.minValue + warningBuffer;
  const warningMax = sensorLimit.maxValue - warningBuffer;

  // Determine status based on sensor limits
  if (numValue < sensorLimit.minValue || numValue > sensorLimit.maxValue) {
    return 'warning'; // Outside optimal range
  } else if (numValue < warningMin || numValue > warningMax) {
    return 'warning'; // Near the limits
  } else {
    return 'optimal'; // Within optimal range
  }
};
const Sensor = mongoose.model('Sensor', sensorSchema);
const SensorConfig = mongoose.model('SensorConfig', sensorConfigSchema);

module.exports = { Sensor, SensorConfig };
