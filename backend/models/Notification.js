const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    enum: ['sensor_warning', 'sensor_critical', 'rule_activated', 'rule_deactivated', 'system_alert']
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  message: {
    type: String,
    required: true,
    trim: true
  },
  severity: {
    type: String,
    required: true,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium'
  },
  sensorType: {
    type: String,
    enum: ['ph', 'ec', 'waterTemp', 'airTemp', 'humidity', 'waterLevel'],
    required: function() {
      return this.type.startsWith('sensor_');
    }
  },
  sensorValue: {
    type: Number,
    required: function() {
      return this.type.startsWith('sensor_');
    }
  },
  ruleId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Rule',
    required: function() {
      return this.type.startsWith('rule_');
    }
  },
  ruleName: {
    type: String,
    required: function() {
      return this.type.startsWith('rule_');
    }
  },
  isRead: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true
  },
  acknowledgedBy: {
    type: String,
    default: null
  },
  acknowledgedAt: {
    type: Date,
    default: null
  },
  resolvedAt: {
    type: Date,
    default: null
  },
metadata: {
  actuatorId: String,
  actuatorName: String,
  previousValue: Number,
  thresholdMin: Number,
  thresholdMax: Number,
  // NEW: SMS status tracking
  smsStatus: {
    attempted: { type: Boolean, default: false },
    summary: {
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 }
    },
    invalidUsers: [{
      username: String,
      displayName: String,
      phoneNumber: String,
      reason: String
    }],
    timestamp: Date
  },
  smsStatusMessage: String,
  additionalInfo: mongoose.Schema.Types.Mixed
},
}, {
  timestamps: true
});

// Indexes for better query performance
notificationSchema.index({ type: 1, createdAt: -1 });
notificationSchema.index({ isRead: 1, isActive: 1 });
notificationSchema.index({ sensorType: 1, createdAt: -1 });
notificationSchema.index({ ruleId: 1, createdAt: -1 });

// Static method to create sensor notification
notificationSchema.statics.createSensorNotification = async function(sensorType, severity, value, limits) {
  try {
    const type = severity === 'critical' ? 'sensor_critical' : 'sensor_warning';
    
    const sensorNames = {
      ph: 'pH Level',
      ec: 'EC Level',
      waterTemp: 'Water Temperature',
      airTemp: 'Air Temperature',
      humidity: 'Humidity',
      waterLevel: 'Water Level'
    };
    
    const units = {
      ph: 'pH',
      ec: 'mS/cm',
      waterTemp: '°C',
      airTemp: '°C',
      humidity: '%',
      waterLevel: '%'
    };
    
    const sensorName = sensorNames[sensorType] || sensorType;
    const unit = units[sensorType] || '';
    
    // Check if similar notification already exists and is active (within last 5 minutes)
    const existingNotification = await this.findOne({
      type,
      sensorType,
      isActive: true,
      isRead: false,
      createdAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) }
    });
    
    if (existingNotification) {
      // Update existing notification with new value and timestamp
      existingNotification.sensorValue = value;
      existingNotification.message = `${sensorName} is ${severity === 'critical' ? 'critically' : ''} out of range: ${value}${unit}`;
      existingNotification.createdAt = new Date();
      
      // Update metadata with new limits if provided
      if (limits) {
        existingNotification.metadata = {
          ...existingNotification.metadata,
          thresholdMin: limits.minValue,
          thresholdMax: limits.maxValue,
          additionalInfo: {
            status: severity,
            unit,
            timestamp: new Date()
          }
        };
      }
      
      await existingNotification.save();
      return existingNotification;
    }
    
    // Create new notification
    const notification = await this.create({
      type,
      title: `${sensorName} ${severity === 'critical' ? 'Critical' : 'Warning'}`,
      message: `${sensorName} is ${severity === 'critical' ? 'critically' : ''} out of range: ${value}${unit}`,
      severity,
      sensorType,
      sensorValue: value,
      metadata: {
        thresholdMin: limits?.minValue,
        thresholdMax: limits?.maxValue,
        additionalInfo: {
          status: severity,
          unit,
          timestamp: new Date()
        }
      }
    });
    
    return notification;
  } catch (error) {
    console.error('[Notification] Error creating sensor notification:', error);
    throw error;
  }
},
// Static method to create rule notification
notificationSchema.statics.createRuleNotification = async function(rule, type = 'rule_activated', additionalInfo = {}) {
  const isActivation = type === 'rule_activated';
  
  // Check for existing active notification for this rule
  if (isActivation) {
    const existingNotification = await this.findOne({
      type: 'rule_activated',
      ruleId: rule._id,
      isActive: true,
      isRead: false
    });
    
    if (existingNotification) {
      // Update timestamp
      existingNotification.createdAt = new Date();
      await existingNotification.save();
      return existingNotification;
    }
  } else {
    // Deactivate any active notifications for this rule
    await this.updateMany(
      { ruleId: rule._id, type: 'rule_activated', isActive: true },
      { isActive: false, resolvedAt: new Date() }
    );
  }
  
  const notification = await this.create({
    type,
    title: `Rule ${isActivation ? 'Activated' : 'Deactivated'}`,
    message: `Rule "${rule.name}" has been ${isActivation ? 'activated' : 'deactivated'}${additionalInfo.reason ? `: ${additionalInfo.reason}` : ''}`,
    severity: isActivation ? 'medium' : 'low',
    ruleId: rule._id,
    ruleName: rule.name,
    metadata: {
      actuatorId: rule.actuatorId,
      trigger: rule.trigger,
      condition: rule.condition,
      value: rule.value,
      action: rule.action,
      additionalInfo
    }
  });
  
  return notification;
};

// Add static method for checking recent notifications
notificationSchema.statics.hasRecentNotification = async function(sensorType, severity, timeWindow = 2 * 60 * 1000) {
  const cutoff = new Date(Date.now() - timeWindow);
  
  const recentNotification = await this.findOne({
    type: 'sensor_warning',
    sensorType: sensorType,
    severity: severity,
    isActive: true,
    createdAt: { $gte: cutoff }
  });
  
  return !!recentNotification;
};

// Add helper functions before the schema statics
function formatSensorName(sensorType) {
  const sensorNames = {
    temperature: 'Air Temperature',
    humidity: 'Humidity',
    waterLevel: 'Water Level',
    ph: 'pH Level',
    ec: 'EC Level',
    dissolvedOxygen: 'Dissolved Oxygen',
    waterTemperature: 'Water Temperature',
    turbidity: 'Turbidity',
    tds: 'TDS'
  };
  
  return sensorNames[sensorType] || sensorType.charAt(0).toUpperCase() + sensorType.slice(1);
}

function formatValue(value, sensorType) {
  if (value === null || value === undefined) return 'N/A';
  
  const formatters = {
    temperature: (val) => `${Number(val).toFixed(1)}°C`,
    humidity: (val) => `${Number(val).toFixed(1)}%`,
    waterLevel: (val) => `${Number(val).toFixed(1)}%`,
    ph: (val) => `${Number(val).toFixed(2)} pH`,
    ec: (val) => {
      const ecValue = Number(val);
      return ecValue > 100 ? `${(ecValue / 1000).toFixed(2)} mS/cm` : `${ecValue.toFixed(2)} mS/cm`;
    },
    dissolvedOxygen: (val) => `${Number(val).toFixed(1)} mg/L`,
    waterTemperature: (val) => `${Number(val).toFixed(1)}°C`,
    turbidity: (val) => `${Number(val).toFixed(1)} NTU`,
    tds: (val) => `${Number(val).toFixed(0)} ppm`
  };
  
  return formatters[sensorType] ? formatters[sensorType](value) : `${value}`;
}

// Update createSensorNotification to include additional checks
notificationSchema.statics.createSensorNotification = async function(sensorType, severity, value, limits) {
  try {
    // Check for recent similar notifications
    const hasRecent = await this.hasRecentNotification(sensorType, severity);
    if (hasRecent) {

      return null;
    }

    // Create notification title and message
    let title, message;
    const sensorName = formatSensorName(sensorType);
    
    if (severity === 'critical') {
      title = `Critical ${sensorName} Alert`;
      message = `${sensorName} is critically ${value > limits.max ? 'high' : 'low'} at ${formatValue(value, sensorType)}`;
    } else {
      title = `${sensorName} Warning`;
      message = `${sensorName} is ${value > limits.max ? 'high' : 'low'} at ${formatValue(value, sensorType)}`;
    }

    // Create the notification
    const notification = new this({
      type: 'sensor_warning',
      title,
      message,
      severity,
      sensorType,
      sensorValue: value,
      metadata: {
        limits: {
          min: limits.min,
          max: limits.max,
          critical_min: limits.critical_min,
          critical_max: limits.critical_max
        },
        timestamp: new Date()
      },
      isRead: false,
      isActive: true
    });

    const savedNotification = await notification.save();

    
    return savedNotification;
  } catch (error) {
    console.error('[Notification] Error creating sensor notification:', error);
    throw error;
  }
};

// Instance method to mark as read
notificationSchema.methods.markAsRead = function() {
  this.isRead = true;
  this.acknowledgedAt = new Date();
  return this.save();
};

// Instance method to acknowledge notification
notificationSchema.methods.acknowledge = function(userId = 'system') {
  this.isRead = true;
  this.acknowledgedBy = userId;
  this.acknowledgedAt = new Date();
  return this.save();
};

// Instance method to resolve notification
notificationSchema.methods.resolve = function() {
  this.isActive = false;
  this.resolvedAt = new Date();
  return this.save();
};

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = Notification;