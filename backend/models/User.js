const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    minlength: 3,
    maxlength: 30
  },
  email: {
    type: String,
    required: true,
    unique: true,
    validate: {
      validator: function(v) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
      },
      message: 'Invalid email format'
    }
  },
  displayName: {
    type: String,
    required: true,
    trim: true
  },
  password: {
    type: String,
    required: false // Allow null for pattern/pin only users
  },
  patternLock: {
    type: [Number],
    default: []
  },
  pinCode: {
    type: String,
    default: null
  },
  phoneNumber: {
    type: String,
    trim: true,
    default: null,
    validate: {
      validator: function(v) {
        return !v || /^\+?[\d\s\-\(\)]{10,15}$/.test(v);
      },
      message: 'Invalid phone number format'
    }
  },
  smsPreferences: {
    receiveAlerts: {
      type: Boolean,
      default: true
    },
    receiveRuleNotifications: {
      type: Boolean,
      default: true
    },
    alertTypes: {
      critical: { type: Boolean, default: true },
      warning: { type: Boolean, default: true },
      info: { type: Boolean, default: false }
    },
    quietHours: {
      enabled: { type: Boolean, default: false },
      startTime: { type: String, default: '22:00' },
      endTime: { type: String, default: '08:00' }
    }
  },
  role: {
    type: String,
    enum: ['admin', 'co-admin', 'user', 'viewer'],
    default: 'user'
  },
  permissions: {
    canViewDashboard: { type: Boolean, default: true },
    canControlActuators: { type: Boolean, default: false },
    canModifySettings: { type: Boolean, default: false },
    canManageUsers: { type: Boolean, default: false },
    canAccessAnalytics: { type: Boolean, default: false },
    canExportData: { type: Boolean, default: false },
    canViewUserActivities: { type: Boolean, default: false },
    canModifyUserCredentials: { type: Boolean, default: false },
    canModifyUserPermissions: { type: Boolean, default: false },
    canReceiveAlerts: {
      type: Boolean,
      default: false
    },
    canReceiveRuleNotifications: {
      type: Boolean,
      default: false
    },
    canReplyToSMS: {
      type: Boolean,
      default: false
    }
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastLogin: {
    type: Date,
    default: null
  },
  loginAttempts: {
    type: Number,
    default: 0
  },
  lockUntil: {
    type: Date,
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  preferences: {
    theme: {
      type: String,
      enum: ['light', 'dark', 'auto'],
      default: 'light'
    },
    temperatureUnit: {
      type: String,
      enum: ['celsius', 'fahrenheit'],
      default: 'celsius'
    },
    refreshInterval: {
      type: Number,
      default: 10
    },
    notifications: {
      enabled: { type: Boolean, default: true },
      types: {
        sensor: { type: Boolean, default: true },
        system: { type: Boolean, default: true },
        automation: { type: Boolean, default: false },
        maintenance: { type: Boolean, default: true }
      }
    }
  }
}, {
  timestamps: true
});

// Indexes
userSchema.index({ username: 1 });
userSchema.index({ email: 1 });
userSchema.index({ role: 1 });
userSchema.index({ isActive: 1 });

// Virtual for account lock status
userSchema.virtual('isLocked').get(function() {
  return !!(this.lockUntil && this.lockUntil > Date.now());
});

// Hash password before saving
userSchema.pre('save', async function(next) {
  if (this.isModified('password') && this.password) {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  }
  next();
});

// Set default permissions based on role
userSchema.pre('save', function(next) {
  if (this.isModified('role') || this.isNew) {
    switch (this.role) {
      case 'admin':
        this.permissions = {
          canViewDashboard: true,
          canControlActuators: true,
          canModifySettings: true,
          canManageUsers: true,
          canAccessAnalytics: true,
          canExportData: true,
          canViewUserActivities: true,
          canModifyUserCredentials: true,
          canModifyUserPermissions: true,
          canReceiveAlerts: true,
          canReceiveRuleNotifications: true,
          canReplyToSMS: true
        };
        break;
      case 'co-admin':
        this.permissions = {
          canViewDashboard: true,
          canControlActuators: true,
          canModifySettings: false,
          canManageUsers: true,
          canAccessAnalytics: true,
          canExportData: true,
          canViewUserActivities: true,
          canModifyUserCredentials: true,
          canModifyUserPermissions: true,
          canReceiveAlerts: true,
          canReceiveRuleNotifications: true,
          canReplyToSMS: true
        };
        break;
      case 'user':
        this.permissions = {
          canViewDashboard: true,
          canControlActuators: true,
          canModifySettings: false,
          canManageUsers: false,
          canAccessAnalytics: true,
          canExportData: false,
          canViewUserActivities: false,
          canModifyUserCredentials: false,
          canModifyUserPermissions: false,
          canReceiveAlerts: false,
          canReceiveRuleNotifications: false,
          canReplyToSMS: false
        };
        break;
      case 'viewer':
        this.permissions = {
          canViewDashboard: true,
          canControlActuators: false,
          canModifySettings: false,
          canManageUsers: false,
          canAccessAnalytics: true,
          canExportData: false,
          canViewUserActivities: false,
          canModifyUserCredentials: false,
          canModifyUserPermissions: false,
          canReceiveAlerts: false,
          canReceiveRuleNotifications: false,
          canReplyToSMS: false
        };
        break;
    }
  }
  next();
});

// Instance methods
userSchema.methods.comparePassword = async function(candidatePassword) {
  if (!this.password) return false;
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.comparePattern = function(candidatePattern) {
  if (!this.patternLock || this.patternLock.length === 0) return false;
  
  let currentPattern;
  if (Array.isArray(candidatePattern)) {
    currentPattern = candidatePattern;
  } else if (typeof candidatePattern === 'string') {
    currentPattern = candidatePattern.split(',').map(Number);
  } else {
    return false;
  }
  
  if (this.patternLock.length !== currentPattern.length) return false;
  
  for (let i = 0; i < this.patternLock.length; i++) {
    if (this.patternLock[i] !== currentPattern[i]) return false;
  }
  
  return true;
};

userSchema.methods.comparePin = function(candidatePin) {
  if (!this.pinCode) return false;
  return this.pinCode === String(candidatePin);
};

userSchema.methods.incrementLoginAttempts = function() {
  // Max 5 attempts before locking for 15 minutes
  const maxAttempts = 5;
  const lockTime = 15 * 60 * 1000; // 15 minutes
  
  if (this.lockUntil && this.lockUntil < Date.now()) {
    return this.updateOne({
      $unset: { lockUntil: 1 },
      $set: { loginAttempts: 1 }
    });
  }
  
  const updates = { $inc: { loginAttempts: 1 } };
  
  if (this.loginAttempts + 1 >= maxAttempts && !this.isLocked) {
    updates.$set = { lockUntil: Date.now() + lockTime };
  }
  
  return this.updateOne(updates);
};

userSchema.methods.resetLoginAttempts = function() {
  return this.updateOne({
    $unset: { loginAttempts: 1, lockUntil: 1 },
    $set: { lastLogin: new Date() }
  });
};

userSchema.methods.hasPermission = function(permission) {
  if (this.role === 'admin') return true;
  return this.permissions[permission] || false;
};

// Static method to create default admin user
userSchema.statics.createDefaultAdmin = async function() {
  try {
    const existingAdmin = await this.findOne({ username: 'admin' });
    
    if (existingAdmin) {
      console.log('Default admin user already exists');
      
      // Reset login attempts if account is locked
      if (existingAdmin.isLocked) {
        console.log('Admin account was locked, resetting login attempts...');
        existingAdmin.loginAttempts = 0;
        existingAdmin.lockUntil = undefined;
        await existingAdmin.save();
        console.log('Admin account unlocked');
      }
      
      // Update permissions if they're missing the new SMS fields
      const hasSMSPermissions = existingAdmin.permissions.hasOwnProperty('canReceiveAlerts');
      if (!hasSMSPermissions) {
        console.log('Updating admin permissions with SMS fields...');
        existingAdmin.permissions = {
          canViewDashboard: true,
          canControlActuators: true,
          canModifySettings: true,
          canManageUsers: true,
          canAccessAnalytics: true,
          canExportData: true,
          canViewUserActivities: true,
          canModifyUserCredentials: true,
          canModifyUserPermissions: true,
          canReceiveAlerts: true,
          canReceiveRuleNotifications: true,
          canReplyToSMS: true
        };
        await existingAdmin.save();
        console.log('Admin permissions updated with SMS capabilities');
      }
      
      return existingAdmin;
    }

    console.log('Creating default admin user...');
    const defaultAdmin = new this({
      username: 'admin',
      displayName: 'Administrator',
      email: 'admin@ecoponics.com',
      role: 'admin',
      pinCode: '1234',
      patternLock: [1, 2, 3, 6, 9],
      isActive: true,
      loginAttempts: 0,
      lockUntil: undefined,
      permissions: {
        canViewDashboard: true,
        canControlActuators: true,
        canModifySettings: true,
        canManageUsers: true,
        canAccessAnalytics: true,
        canExportData: true,
        canViewUserActivities: true,
        canModifyUserCredentials: true,
        canModifyUserPermissions: true,
        canReceiveAlerts: true,
        canReceiveRuleNotifications: true,
        canReplyToSMS: true
      }
    });

    await defaultAdmin.save();
    console.log('Default admin user created successfully with SMS capabilities');
    return defaultAdmin;
  } catch (error) {
    console.error('Error creating default admin user:', error);
    throw error;
  }
};

// Add method to manually unlock accounts
userSchema.statics.unlockAccount = async function(username) {
  try {
    const user = await this.findOne({ username });
    if (!user) {
      throw new Error('User not found');
    }
    
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();
    
    console.log(`Account ${username} has been unlocked`);
    return user;
  } catch (error) {
    console.error(`Error unlocking account ${username}:`, error);
    throw error;
  }
};

const User = mongoose.model('User', userSchema);

module.exports = User;
