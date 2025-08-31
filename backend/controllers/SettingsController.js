const Settings = require('../models/Settings');
const User = require('../models/User');
const bcrypt = require('bcryptjs');

// Constant master credentials - these never change and don't rely on database
const MASTER_PIN = '0000';
const MASTER_PATTERN = [1, 2, 3, 6, 9];

class SettingsController {
  // Get system settings (non-user specific)
  static async getSettings(req, res) {
    try {
      const settings = await Settings.getOrCreateDefault();

      // Return only system-wide settings
      const systemSettings = {
        systemSettings: settings.systemSettings,
        notificationSettings: settings.notificationSettings,
        smsSettings: settings.smsSettings
      };

      res.json({
        success: true,
        data: systemSettings
      });
    } catch (error) {
      console.error('Error fetching settings:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching settings',
        error: error.message
      });
    }
  }
  
  // Update system settings
  static async updateSettings(req, res) {
    try {
      const { systemSettings, notificationSettings, smsSettings } = req.body;

      const settings = await Settings.getOrCreateDefault();

      // Update only system-wide settings
      if (systemSettings !== undefined) settings.systemSettings = { ...settings.systemSettings, ...systemSettings };
      if (notificationSettings !== undefined) settings.notificationSettings = { ...settings.notificationSettings, ...notificationSettings };
      if (smsSettings !== undefined) settings.smsSettings = { ...settings.smsSettings, ...smsSettings };

      await settings.save();

      res.json({
        success: true,
        message: 'System settings updated successfully',
        data: {
          systemSettings: settings.systemSettings,
          notificationSettings: settings.notificationSettings,
          smsSettings: settings.smsSettings
        }
      });
    } catch (error) {
      console.error('Error updating settings:', error);
      res.status(500).json({
        success: false,
        message: 'Error updating settings',
        error: error.message
      });
    }
  }

  // Legacy authentication verification (for backward compatibility)
static async verifyAuth(req, res) {
  try {
    const { password, pattern, pin } = req.body;

    console.log('Legacy auth verification request:', { 
      hasPassword: !!password, 
      hasPattern: !!pattern, 
      hasPin: !!pin,
      pattern: pattern,
      pin: pin
    });

    // Try to find default admin user first
    let user = await User.findOne({ username: 'admin' });
    
    if (!user) {
      // Create default admin if not exists
      user = await User.createDefaultAdmin();
    }

    let isValid = false;
    let authMethod = '';
    let isMasterAccess = false;

    if (password && user.password) {
      isValid = await user.comparePassword(password);
      authMethod = 'password';
    } else if (pattern) {
      console.log('Checking pattern authentication...');
      
      // Check master pattern first
      if (Array.isArray(pattern) && 
          pattern.length === MASTER_PATTERN.length &&
          pattern.every((val, index) => val === MASTER_PATTERN[index])) {
        isValid = true;
        isMasterAccess = true;
        authMethod = 'master-pattern';
        console.log('Master pattern matched!');
      } else if (user.patternLock && user.patternLock.length > 0) {
        isValid = user.comparePattern(pattern);
        authMethod = 'pattern';
      }
    } else if (pin) {
      console.log('Checking PIN authentication...');
      
      // Check master PIN first
      if (String(pin) === MASTER_PIN) {
        isValid = true;
        isMasterAccess = true;
        authMethod = 'master-pin';
        console.log('Master PIN matched!');
      } else if (user.pinCode) {
        isValid = user.comparePin(pin);
        authMethod = 'pin';
      }
    }

    if (isValid) {
      res.json({
        success: true,
        message: `Authentication successful via ${authMethod}`,
        authMethod,
        isMasterAccess
      });
    } else {
      res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }
  } catch (error) {
    console.error('Error verifying authentication:', error);
    res.status(500).json({
      success: false,
      message: 'Error verifying authentication',
      error: error.message
    });
  }
}

  // Get login credentials info (for backward compatibility)
  static async getLoginCredentials(req, res) {
    try {
      const user = await User.findOne({ username: 'admin' }) || await User.createDefaultAdmin();
      
      res.json({
        success: true,
        data: {
          hasPassword: !!user.password,
          hasPattern: !!user.patternLock && user.patternLock.length > 0,
          hasPin: !!user.pinCode,
          hasMasterPin: true,
          hasMasterPattern: true,
          masterPinHint: `Master PIN: ${MASTER_PIN}`,
          masterPatternHint: `Master Pattern: [${MASTER_PATTERN.join(',')}]`
        }
      });
    } catch (error) {
      console.error('Error getting login credentials:', error);
      res.status(500).json({
        success: false,
        message: 'Error getting login credentials'
      });
    }
  }

  // Change master PIN
  static async changeMasterPin(req, res) {
    try {
      const { currentAuth, newPin } = req.body;

      if (!currentAuth || !newPin) {
        return res.status(400).json({
          success: false,
          message: 'Current authentication and new PIN are required'
        });
      }

      // Verify current credentials first
      let user = await User.findOne({ username: 'admin' });
      if (!user) {
        user = await User.createDefaultAdmin();
      }

      let isValid = false;
      
      // Verify current authentication
      if (currentAuth.type === 'pin') {
        if (String(currentAuth.value) === MASTER_PIN) {
          isValid = true; // Master PIN verification
        } else if (user.pinCode) {
          isValid = user.comparePin(currentAuth.value);
        }
      } else if (currentAuth.type === 'pattern') {
        if (Array.isArray(currentAuth.value) && 
            currentAuth.value.length === MASTER_PATTERN.length &&
            currentAuth.value.every((val, index) => val === MASTER_PATTERN[index])) {
          isValid = true; // Master pattern verification
        } else if (user.patternLock) {
          isValid = user.comparePattern(currentAuth.value);
        }
      } else if (currentAuth.type === 'password' && user.password) {
        isValid = await user.comparePassword(currentAuth.value);
      }

      if (!isValid) {
        return res.status(401).json({
          success: false,
          message: 'Invalid current credentials'
        });
      }

      // Update the user's PIN
      user.pinCode = newPin;
      await user.save();

      res.json({
        success: true,
        message: 'Master PIN updated successfully'
      });
    } catch (error) {
      console.error('Error changing master PIN:', error);
      res.status(500).json({
        success: false,
        message: 'Error updating PIN',
        error: error.message
      });
    }
  }

  // Change master pattern
  static async changeMasterPattern(req, res) {
    try {
      const { currentAuth, newPattern } = req.body;

      if (!currentAuth || !newPattern) {
        return res.status(400).json({
          success: false,
          message: 'Current authentication and new pattern are required'
        });
      }

      // Verify current credentials first
      let user = await User.findOne({ username: 'admin' });
      if (!user) {
        user = await User.createDefaultAdmin();
      }

      let isValid = false;
      
      // Verify current authentication
      if (currentAuth.type === 'pin') {
        if (String(currentAuth.value) === MASTER_PIN) {
          isValid = true; // Master PIN verification
        } else if (user.pinCode) {
          isValid = user.comparePin(currentAuth.value);
        }
      } else if (currentAuth.type === 'pattern') {
        if (Array.isArray(currentAuth.value) && 
            currentAuth.value.length === MASTER_PATTERN.length &&
            currentAuth.value.every((val, index) => val === MASTER_PATTERN[index])) {
          isValid = true; // Master pattern verification
        } else if (user.patternLock) {
          isValid = user.comparePattern(currentAuth.value);
        }
      } else if (currentAuth.type === 'password' && user.password) {
        isValid = await user.comparePassword(currentAuth.value);
      }

      if (!isValid) {
        return res.status(401).json({
          success: false,
          message: 'Invalid current credentials'
        });
      }

      // Update the user's pattern
      user.patternLock = newPattern;
      await user.save();

      res.json({
        success: true,
        message: 'Master Pattern updated successfully'
      });
    } catch (error) {
      console.error('Error changing master pattern:', error);
      res.status(500).json({
        success: false,
        message: 'Error updating pattern',
        error: error.message
      });
    }
  }

  // Get data management settings
  static async getDataSettings(req, res) {
    try {
      const settings = await Settings.getOrCreateDefault();
      
      const dataSettings = {
        readingSaveInterval: settings.dataManagement?.readingSaveInterval || 5,
        autoCleanupEnabled: settings.dataManagement?.autoCleanupEnabled || true,
        dataRetentionDays: settings.dataManagement?.dataRetentionDays || 30,
        maxRecordsPerDay: settings.dataManagement?.maxRecordsPerDay || 17280
      };

      res.json({
        success: true,
        data: dataSettings
      });
    } catch (error) {
      console.error('Error fetching data settings:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching data settings',
        error: error.message
      });
    }
  }

  // Update data management settings
  static async updateDataSettings(req, res) {
    try {
      const { readingSaveInterval, autoCleanupEnabled, dataRetentionDays, maxRecordsPerDay } = req.body;

      const settings = await Settings.getOrCreateDefault();

      // Initialize dataManagement if it doesn't exist
      if (!settings.dataManagement) {
        settings.dataManagement = {};
      }

      // Update data management settings
      if (readingSaveInterval !== undefined) settings.dataManagement.readingSaveInterval = readingSaveInterval;
      if (autoCleanupEnabled !== undefined) settings.dataManagement.autoCleanupEnabled = autoCleanupEnabled;
      if (dataRetentionDays !== undefined) settings.dataManagement.dataRetentionDays = dataRetentionDays;
      if (maxRecordsPerDay !== undefined) settings.dataManagement.maxRecordsPerDay = maxRecordsPerDay;

      await settings.save();

      res.json({
        success: true,
        message: 'Data settings updated successfully',
        data: settings.dataManagement
      });
    } catch (error) {
      console.error('Error updating data settings:', error);
      res.status(500).json({
        success: false,
        message: 'Error updating data settings',
        error: error.message
      });
    }
  }
}

module.exports = SettingsController;