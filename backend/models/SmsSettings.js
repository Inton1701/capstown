const mongoose = require('mongoose');

const smsSettingsSchema = new mongoose.Schema({
  isActive: {
    type: Boolean,
    default: true
  },
  alertsEnabled: {
    type: Boolean,
    default: true
  },
  ruleNotificationsEnabled: {
    type: Boolean,
    default: true
  },
  userRepliesEnabled: {
    type: Boolean,
    default: true
  },
  maxMessagesPerHour: {
    type: Number,
    default: 10
  },
  retryAttempts: {
    type: Number,
    default: 3
  },
  retryInterval: {
    type: Number,
    default: 300 // 5 minutes in seconds
  },
  simStatus: {
    signalStrength: {
      type: Number,
      default: 0
    },
    networkStatus: {
      type: String,
      enum: ['not_registered', 'registered_home', 'searching', 'registration_denied', 'unknown', 'registered_roaming'],
      default: 'unknown'
    },
    lastUpdate: {
      type: Date,
      default: Date.now
    },
    lastReceived: {
      type: Date,
      default: null
    }
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('SmsSettings', smsSettingsSchema);
