const mongoose = require('mongoose');

const userActivitySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  username: {
    type: String,
    required: true
  },
  action: {
    type: String,
    required: true,
    enum: [
      'login',
      'logout',
      'login_failed',
      'account_locked',
      'account_unlocked',
      'password_changed',
      'credentials_changed', // Add this
      'profile_updated',
      'settings_changed',
      'user_created',
      'user_updated',
      'user_deleted',
      'permissions_changed',
      'role_changed',
      'dashboard_accessed',
      'sensor_data_viewed',
      'actuator_controlled',
      'rule_created',
      'rule_updated',
      'rule_deleted',
      'system_backup',
      'data_exported'
    ]
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  ipAddress: {
    type: String,
    default: null
  },
  userAgent: {
    type: String,
    default: null
  },
  success: {
    type: Boolean,
    default: true
  },
  errorMessage: {
    type: String,
    default: null
  },
  duration: {
    type: Number, // Duration in milliseconds for actions that have a duration
    default: null
  },
  sessionId: {
    type: String,
    default: null
  }
}, {
  timestamps: true
});

// Indexes for efficient querying
userActivitySchema.index({ userId: 1, createdAt: -1 });
userActivitySchema.index({ action: 1, createdAt: -1 });
userActivitySchema.index({ username: 1, createdAt: -1 });
userActivitySchema.index({ success: 1, createdAt: -1 });
userActivitySchema.index({ createdAt: -1 });

// Static methods for analytics
userActivitySchema.statics.getActivityStats = async function(startDate, endDate) {
  return this.aggregate([
    {
      $match: {
        createdAt: {
          $gte: startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          $lte: endDate || new Date()
        }
      }
    },
    {
      $group: {
        _id: '$action',
        count: { $sum: 1 },
        successCount: {
          $sum: { $cond: [{ $eq: ['$success', true] }, 1, 0] }
        },
        failureCount: {
          $sum: { $cond: [{ $eq: ['$success', false] }, 1, 0] }
        }
      }
    },
    {
      $sort: { count: -1 }
    }
  ]);
};

userActivitySchema.statics.getUserStats = async function(startDate, endDate) {
  return this.aggregate([
    {
      $match: {
        createdAt: {
          $gte: startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          $lte: endDate || new Date()
        }
      }
    },
    {
      $group: {
        _id: '$userId',
        username: { $first: '$username' },
        totalActions: { $sum: 1 },
        successfulActions: {
          $sum: { $cond: [{ $eq: ['$success', true] }, 1, 0] }
        },
        failedActions: {
          $sum: { $cond: [{ $eq: ['$success', false] }, 1, 0] }
        },
        lastActivity: { $max: '$createdAt' },
        actions: { $addToSet: '$action' }
      }
    },
    {
      $sort: { totalActions: -1 }
    }
  ]);
};

userActivitySchema.statics.logActivity = async function(userId, username, action, details = {}, req = null) {
  const activityData = {
    userId,
    username,
    action,
    details,
    success: true
  };
  
  if (req) {
    activityData.ipAddress = req.ip || req.connection.remoteAddress;
    activityData.userAgent = req.get('User-Agent');
    activityData.sessionId = req.sessionID;
  }
  
  return this.create(activityData);
};

userActivitySchema.statics.logFailedActivity = async function(userId, username, action, errorMessage, details = {}, req = null) {
  const activityData = {
    userId,
    username,
    action,
    details,
    success: false,
    errorMessage
  };
  
  if (req) {
    activityData.ipAddress = req.ip || req.connection.remoteAddress;
    activityData.userAgent = req.get('User-Agent');
    activityData.sessionId = req.sessionID;
  }
  
  return this.create(activityData);
};

const UserActivity = mongoose.model('UserActivity', userActivitySchema);

module.exports = UserActivity;
