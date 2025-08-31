const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const settingsSchema = new mongoose.Schema({
  userId: {
    type: String,
    default: 'default',
    unique: true
  },
  displayName: {
    type: String,
    default: 'Ecoponics User'
  },
  email: {
    type: String,
    validate: {
      validator: function(v) {
        return !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
      },
      message: 'Invalid email format'
    }
  },
  location: {
    type: String,
    default: 'Greenhouse 1'
  },
  password: {
    type: String,
    default: null
  },
  patternLock: {
    type: [Number],
    default: []
  },
  pinCode: {
    type: String,
    default: null
  },
  // Master credentials that never change
  masterPin: {
    type: String,
    default: '0000' // Master PIN for emergency access
  },
  masterPattern: {
    type: [Number],
    default: [1, 2, 3, 6, 9] // Master pattern for emergency access
  },
  systemSettings: {
    type: {
      temperatureUnit: {
        type: String,
        enum: ['celsius', 'fahrenheit'],
        default: 'celsius'
      },
      refreshInterval: {
        type: Number,
        default: 10
      },
      autoSave: {
        type: Boolean,
        default: true
      }
    },
    default: {
      temperatureUnit: 'celsius',
      refreshInterval: 10,
      autoSave: true
    }
  },
  notificationSettings: {
    type: {
      enabled: {
        type: Boolean,
        default: true
      },
      types: {
        sensor: { type: Boolean, default: true },
        system: { type: Boolean, default: true },
        automation: { type: Boolean, default: false },
        maintenance: { type: Boolean, default: true }
      },
      thresholds: {
        temperature: { type: Number, default: 30 },
        phMin: { type: Number, default: 6.0 },
        phMax: { type: Number, default: 7.5 },
        waterLevel: { type: Number, default: 20 }
      }
    },
    default: {
      enabled: true,
      types: {
        sensor: true,
        system: true,
        automation: false,
        maintenance: true
      },
      thresholds: {
        temperature: 30,
        phMin: 6.0,
        phMax: 7.5,
        waterLevel: 20
      }
    }
  },
  smsSettings: {
    type: {
      enabled: { type: Boolean, default: false },
      phoneNumbers: { type: [String], default: [] },
      alertTypes: {
        critical: { type: Boolean, default: true },
        warnings: { type: Boolean, default: false },
        maintenance: { type: Boolean, default: true },
        dailyReport: { type: Boolean, default: false }
      },
      provider: { type: String, default: 'sim900' },
      quietHours: {
        enabled: { type: Boolean, default: true },
        startTime: { type: String, default: '22:00' },
        endTime: { type: String, default: '07:00' }
      },
      rateLimiting: {
        enabled: { type: Boolean, default: true },
        maxPerHour: { type: Number, default: 10 }
      }
    },
    default: {
      enabled: false,
      phoneNumbers: [],
      alertTypes: {
        critical: true,
        warnings: false,
        maintenance: true,
        dailyReport: false
      },
      provider: 'sim900',
      quietHours: {
        enabled: true,
        startTime: '22:00',
        endTime: '07:00'
      },
      rateLimiting: {
        enabled: true,
        maxPerHour: 10
      }
    }
  },
  dataManagement: {
    type: {
      readingSaveInterval: { type: Number, default: 5 },
      autoCleanupEnabled: { type: Boolean, default: true },
      dataRetentionDays: { type: Number, default: 30 },
      maxRecordsPerDay: { type: Number, default: 17280 }
    },
    default: {
      readingSaveInterval: 5,
      autoCleanupEnabled: true,
      dataRetentionDays: 30,
      maxRecordsPerDay: 17280
    }
  },
  notificationSettings: {
    enabled: { type: Boolean, default: true },
    types: {
      sensor: {
        enabled: { type: Boolean, default: true },
        priority: { type: String, default: 'medium' },
        threshold: {
          temperature: { 
            min: { type: Number, default: 15 }, 
            max: { type: Number, default: 30 } 
          },
          ph: { 
            min: { type: Number, default: 5.5 }, 
            max: { type: Number, default: 7.5 } 
          },
          ec: { 
            min: { type: Number, default: 800 }, 
            max: { type: Number, default: 1800 } 
          }
        }
      },
      system: {
        enabled: { type: Boolean, default: true },
        priority: { type: String, default: 'high' }
      },
      automation: {
        enabled: { type: Boolean, default: true },
        priority: { type: String, default: 'medium' }
      },
      maintenance: {
        enabled: { type: Boolean, default: true },
        priority: { type: String, default: 'low' }
      }
    },
    channels: {
      inApp: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      email: { type: Boolean, default: false }
    },
    spamPrevention: {
      enabled: { type: Boolean, default: true },
      minInterval: { type: Number, default: 5 },
      maxPerHour: { type: Number, default: 12 },
      criticalOverride: { type: Boolean, default: true }
    },
    quietHours: {
      enabled: { type: Boolean, default: false },
      startTime: { type: String, default: '22:00' },
      endTime: { type: String, default: '07:00' }
    }
  }
}, {
  timestamps: true
});

// Hash password before saving
settingsSchema.pre('save', async function(next) {
  if (this.isModified('password') && this.password) {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  }
  next();
});

// Instance methods
settingsSchema.methods.comparePassword = async function(candidatePassword) {
  if (!this.password) return false;
  return await bcrypt.compare(candidatePassword, this.password);
};

settingsSchema.methods.comparePattern = function(candidatePattern) {
  // Check master pattern first
  if (this.masterPattern && this.masterPattern.length > 0) {
    if (this.comparePatternArray(candidatePattern, this.masterPattern)) {
      return true;
    }
  }
  
  // Check regular pattern
  if (!this.patternLock || this.patternLock.length === 0) return false;
  return this.comparePatternArray(candidatePattern, this.patternLock);
};

settingsSchema.methods.comparePatternArray = function(candidatePattern, storedPattern) {
  // Handle both array and string inputs
  let currentPattern;
  if (Array.isArray(candidatePattern)) {
    currentPattern = candidatePattern;
  } else if (typeof candidatePattern === 'string') {
    currentPattern = candidatePattern.split(',').map(Number);
  } else {
    return false;
  }
  
  // Compare arrays
  if (storedPattern.length !== currentPattern.length) return false;
  
  for (let i = 0; i < storedPattern.length; i++) {
    if (storedPattern[i] !== currentPattern[i]) return false;
  }
  
  return true;
};

settingsSchema.methods.comparePin = function(candidatePin) {
  const pinStr = String(candidatePin);
  
  // Check master PIN first
  if (this.masterPin && this.masterPin === pinStr) {
    return true;
  }
  
  // Check regular PIN
  if (!this.pinCode) return false;
  return this.pinCode === pinStr;
};

// Static method to get or create default settings
settingsSchema.statics.getOrCreateDefault = async function() {
  let settings = await this.findOne({ userId: 'default' });
  if (!settings) {
    settings = await this.create({ userId: 'default' });
  }
  return settings;
};

const Settings = mongoose.model('Settings', settingsSchema);

module.exports = Settings;