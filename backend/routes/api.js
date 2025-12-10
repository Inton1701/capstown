const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { Actuator } = require('../models/Actuator');
const initializeActuators = require('../utils/initActuators');
const SensorController = require('../controllers/SensorController');
const PlantController = require('../controllers/PlantController');
const ActuatorController = require('../controllers/ActuatorController');
const RuleController = require('../controllers/RuleController');
const asyncHandler = require('express-async-handler');
const { broadcastTempHumUpdate } = require('../services/websocket');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });
const CameraController = require('../controllers/CameraController');
const NotificationController = require('../controllers/NotificationController');
const AnalyticsController = require('../controllers/AnalyticsController');
const SettingsController = require('../controllers/SettingsController'); // Fixed case
const UserController = require('../controllers/UserController');
const SmsController = require('../controllers/SmsController');
const { authenticateToken, requirePermission, requireAdmin, requireAdminOrCoAdmin } = require('../middleware/auth');

// ========================================
// AUTHENTICATION & USER MANAGEMENT ROUTES
// ========================================

router.post('/auth/login', UserController.authenticateUser);
router.post('/auth/user-info', UserController.getUserInfo);
router.get('/users', authenticateToken, requireAdminOrCoAdmin, UserController.getAllUsers);
router.post('/users', authenticateToken, requireAdmin, UserController.createUser);
router.get('/users/me', authenticateToken, UserController.getCurrentUser);
router.put('/users/:userId', authenticateToken, UserController.updateUser);
router.delete('/users/:userId', authenticateToken, requireAdmin, UserController.deleteUser);
router.post('/users/:userId/change-credentials', authenticateToken, UserController.changeCredentials);
router.post('/users/:userId/unlock', authenticateToken, requireAdmin, UserController.unlockUserAccount);
router.get('/users/:userId/activity', authenticateToken, UserController.getUserActivity);
router.get('/users/analytics/activity', authenticateToken, requireAdmin, UserController.getActivityAnalytics);

// ========================================
// SENSOR READINGS & DATA ROUTES
// ========================================

router.get('/readings/latest', SensorController.getLatestReadings);
router.get('/readings/environmental-average', SensorController.getEnvironmentalAverage);
router.post('/readings', SensorController.storeSensorData);
router.get('/readings/history', SensorController.getHistoricalData);
router.get('/readings/download', SensorController.downloadReadings);
router.get('/readings/sensor-limits', SensorController.getSensorLimits);
router.put('/readings/sensor-limits', SensorController.updateSensorLimits);
router.post('/readings/air', SensorController.storeAirTempHumidity);

// Test endpoint for air temperature and humidity
router.post('/readings/air-test', (req, res) => {
    const testData = {
        airTemp: parseFloat(req.body.airTemp || 25),
        humidity: parseFloat(req.body.humidity || 60)
    };
    
    // Broadcast the data
    const { broadcastTempHumUpdate } = require('../services/websocket');
    broadcastTempHumUpdate(testData);
    
    res.json({ 
        success: true, 
        message: 'Test air temperature and humidity data broadcast successfully',
        data: testData
    });
});

// ========================================
// pH SENSOR CALIBRATION ROUTES
// ========================================

// Basic pH calibration
router.post('/sensors/calibrate/ph', SensorController.calibratePHSensor);
router.get('/sensors/calibration/ph', SensorController.getPHCalibration);
router.post('/sensors/calibration/ph/reset', SensorController.resetPHCalibration);

// pH calibration session management
router.post('/sensors/calibrate/ph/start', SensorController.startPHCalibrationSession);
router.post('/sensors/calibrate/ph/request', SensorController.storePHCalibrationRequest);
router.post('/sensors/calibrate/ph/check', SensorController.checkForPendingCalibration);
router.post('/sensors/calibrate/ph/status', SensorController.updatePHCalibrationStatus);
router.get('/sensors/calibration/ph/status/point/:point', SensorController.getCalibrationStatusForPoint);
router.post('/sensors/calibration/ph/complete', SensorController.completePHCalibration);
router.post('/sensors/calibration/ph/cancel', SensorController.cancelPHCalibration);

// pH ESP32 calibration parameters
router.get('/sensors/calibration/ph/esp32', asyncHandler(async (req, res) => {
    try {
        const calibration = await require('../models/PhCalibration').findOne({ isActive: true });
        
        if (!calibration || !calibration.isCalibrated) {
            return res.json({
                success: false,
                message: 'No valid calibration data found'
            });
        }
        
        // Extract ESP32 calibration parameters
        const {
            volt_low, 
            volt_neutral, 
            volt_high,
            ph_low,
            ph_neutral,
            ph_high
        } = calibration.calibrationCurve;
        
        // Check if we have all necessary parameters
        if (!volt_low || !volt_neutral || !volt_high || !ph_low || !ph_neutral || !ph_high) {
            return res.json({
                success: false,
                message: 'Incomplete calibration parameters for ESP32'
            });
        }
        
        // Return the parameters formatted for ESP32
        res.json({
            success: true,
            data: {
                ph_low,
                volt_low,
                ph_neutral,
                volt_neutral,
                ph_high,
                volt_high
            }
        });
    } catch (error) {
        console.error('Error fetching ESP32 calibration:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching ESP32 calibration parameters',
            error: error.message
        });
    }
}));

// Simplified pH calibration endpoint
router.post('/sensors/calibration/ph/simple', SensorController.storePHCalibrationPoint);

// ========================================
// EC SENSOR CALIBRATION ROUTES
// ========================================

// Basic EC calibration
router.post('/sensors/calibrate/ec', SensorController.calibrateECSensor);
router.get('/sensors/calibration/ec', SensorController.getECCalibration);
router.post('/sensors/calibration/ec/reset', SensorController.resetECCalibration);

// EC calibration session management
router.post('/sensors/calibration/ec/request', SensorController.storeECCalibrationRequest);
router.post('/sensors/calibration/ec/check', SensorController.checkForECPendingCalibration);
router.post('/sensors/calibration/ec/status', SensorController.updateECCalibrationStatus);
router.post('/sensors/calibration/ec/complete', SensorController.completeECCalibration);
router.get('/sensors/calibration/ec/status/:sessionId', SensorController.getECCalibrationStatus);
router.get('/sensors/calibration/ec/status/point/:point', SensorController.getECCalibrationStatusForPoint);
router.post('/sensors/calibration/ec/cancel', SensorController.cancelECCalibration);
// EC ESP32 calibration parameters
router.get('/sensors/calibration/ec/esp32', asyncHandler(async (req, res) => {
  try {
    const calibration = await require('../models/EcCalibration').findOne({ isActive: true });
    
    if (!calibration || !calibration.isCalibrated) {
      return res.json({
        success: false,
        message: 'No valid EC calibration data found'
      });
    }
    
    // Extract calibration points
    const { low, mid, high } = calibration.calibrationPoints;
    
    // Check if we have all necessary parameters
    if (!low.calibrated || !mid.calibrated || !high.calibrated) {
      return res.json({
        success: false,
        message: 'Incomplete EC calibration parameters'
      });
    }
    
    // Return the parameters formatted for ESP32
    res.json({
      success: true,
      data: {
        cal_low: {
          raw_adc: low.raw_adc,
          voltage: low.voltage,
          ec: low.ec_value
        },
        cal_mid: {
          raw_adc: mid.raw_adc,
          voltage: mid.voltage,
          ec: mid.ec_value
        },
        cal_high: {
          raw_adc: high.raw_adc,
          voltage: high.voltage,
          ec: high.ec_value
        }
      }
    });
  } catch (error) {
    console.error('Error fetching ESP32 EC calibration:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching ESP32 EC calibration parameters',
      error: error.message
    });
  }
}));

// Simplified EC calibration endpoint
router.post('/sensors/calibration/ec/simple', SensorController.storeECCalibrationPoint);

// ========================================
// WATER LEVEL CALIBRATION ROUTES
// ========================================

router.post('/sensors/calibrate/water-level', SensorController.calibrateWaterLevelSensor);
router.get('/sensors/calibration/water-level', SensorController.getWaterLevelCalibration);

// ========================================
// SENSOR TESTING & ADMIN ROUTES
// ========================================

router.post('/admin/test-sensors', authenticateToken, requireAdmin, SensorController.testSensors);

// Continuous sensor testing routes
router.post('/admin/sensor-testing/start', authenticateToken, requireAdmin, SensorController.startSensorTesting);
router.post('/admin/sensor-testing/stop', authenticateToken, requireAdmin, SensorController.stopSensorTesting);
router.get('/admin/sensor-testing/status', authenticateToken, requireAdmin, SensorController.getSensorTestingStatus);
router.patch('/admin/sensor-testing/config', authenticateToken, requireAdmin, SensorController.updateSensorTestingConfig);

// ========================================
// PLANT MANAGEMENT ROUTES
// ========================================

router.get('/plant/status', PlantController.getPlantStatus);
router.post('/plant/analyze', PlantController.updatePlantAnalysis);
router.post('/plant/analyze-image', upload.single('image'), PlantController.analyzePlantImage);
router.get('/plant/image/:filename', PlantController.getPlantImage);
router.get('/plant/image-history', PlantController.getPlantImageHistory);
router.delete('/plant/image-history/:imageIndex', PlantController.deleteHistoryImage);
router.delete('/plant/image-history', PlantController.clearImageHistory);

// Plant growth tracking
router.post('/plant/growth/start', PlantController.startGrowthTracking);
router.post('/plant/growth/stop', PlantController.stopGrowthTracking);
router.get('/plant/growth/status', PlantController.getGrowthTrackingStatus);
router.post('/plant/growth/reset', PlantController.resetGrowthTracking);

// ========================================
// ACTUATOR CONTROL ROUTES
// ========================================

// Basic actuator management
router.get('/actuators/status', ActuatorController.getActuatorsStatusApi);
router.get('/actuators/activity-logs', ActuatorController.getActivityLogsApi);
router.patch('/actuators/:id/status', ActuatorController.updateActuatorStatus);
router.put('/actuators/:id/settings', ActuatorController.updateActuatorSettings);
router.post('/actuators/status-update', ActuatorController.bulkStatusUpdate);
router.post('/actuators/:id/test-status', ActuatorController.testActuatorStatus);
router.get('/actuators/:id/remaining-time', ActuatorController.getActuatorRemainingTime);
router.post('/actuators/reset', ActuatorController.resetActuators);

// Fertilizer and auto-dosing
router.post('/actuators/fertilizer/combined', ActuatorController.handleCombinedFertilizerApi);
router.post('/actuators/fertilizer/combined/stop', ActuatorController.stopFertilizerDispensingApi);
router.get('/actuators/fertilizer-status', ActuatorController.getFertilizerDispensingStatus);
router.get('/actuators/fertilizer/dispensing-records/pending', ActuatorController.getPendingDispensingRecords);
router.post('/actuators/fertilizer/dispensing-records/save', ActuatorController.savePendingDispensingRecords);
router.post('/actuators/fertilizer/auto-dose', ActuatorController.startAutoDosingApi);
router.post('/actuators/fertilizer/auto-dose/stop', ActuatorController.stopAutoDosingApi);
router.get('/actuators/fertilizer/auto-dose/status', ActuatorController.getAutoDosingStatusApi);
router.get('/actuators/fertilizer/auto-dose/dispensing-records/pending', ActuatorController.getPendingAutoDosingRecords);
router.post('/actuators/fertilizer/auto-dose/dispensing-records/save', ActuatorController.savePendingAutoDosingRecords);

// pH Stabilizer
router.post('/actuators/ph-stabilizer/start', ActuatorController.startPHStabilizerApi);
router.post('/actuators/ph-stabilizer/stop', ActuatorController.stopPHStabilizerApi);
router.get('/actuators/ph-stabilizer/status', ActuatorController.getPHStabilizerStatusApi);
router.get('/actuators/ph-stabilizer/dispensing-records/pending', ActuatorController.getPendingPHRecords);
router.post('/actuators/ph-stabilizer/dispensing-records/save', ActuatorController.savePendingPHRecords);

router.post('/actuators/reset/individual', authenticateToken, requireAdmin, ActuatorController.resetIndividualActuator);
router.post('/actuators/reset/bulk', authenticateToken, requireAdmin, ActuatorController.resetAllActuators);
router.get('/actuators/defaults/:type', authenticateToken, requireAdmin, asyncHandler(async (req, res) => {
  const { type } = req.params;
  
  try {
    const defaults = ActuatorController.getActuatorDefaults(type);
    res.json({
      success: true,
      data: {
        type,
        defaults
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to get actuator defaults'
    });
  }
}));

// Chiller control
router.get('/actuators/:id/chiller/surge-check', asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  try {
    const result = await ActuatorController.checkChillerSurgeProtection(id);
    res.json({ success: true, data: result });
  } catch (error) {
    // Don't fail on surge check errors
    res.json({ 
      success: true, 
      data: { canStart: true, remainingDelay: 0 } 
    });
  }
}));
router.put('/actuators/:id/chiller/settings', ActuatorController.updateChillerSettingsFromModal);
router.post('/actuators/:id/chiller/surge-protection/disable', ActuatorController.disableChillerSurgeProtectionApi);
router.post('/actuators/:id/chiller/surge-protection/enable', ActuatorController.enableChillerSurgeProtectionApi);
router.post('/actuators/:id/chiller/surge-protection/bypass', ActuatorController.bypassChillerSurgeProtectionApi);

// ========================================
// RULE ENGINE ROUTES
// ========================================

// Basic rule management
router.get('/rules', RuleController.getAllRulesApi);
router.post('/rules', RuleController.createRuleApi);
router.get('/rules/:id', RuleController.getRuleByIdApi);
router.put('/rules/:id', RuleController.updateRuleApi);
router.delete('/rules/:id', RuleController.deleteRuleApi);
router.patch('/rules/:id/toggle', RuleController.toggleRuleStatusApi);
router.patch('/rules/:id', RuleController.updateRuleFieldsApi);
router.post('/rules/check', RuleController.checkAndApplyRulesApi);

// Rule security monitoring
router.get('/rules/security/status', (req, res) => {
  try {
    const ruleService = require('../services/ruleService');
    const status = ruleService.getUnauthorizedCheckStatus();
    res.json({
      success: true,
      data: status
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.post('/rules/security/check', async (req, res) => {
  try {
    const ruleService = require('../services/ruleService');
    await ruleService.forceUnauthorizedCheck();
    res.json({
      success: true,
      message: 'Unauthorized activation check completed'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/rules/security/database-analysis', (req, res) => {
  try {
    const ruleService = require('../services/ruleService');
    const analysis = ruleService.getDatabaseAnalysisStatus();
    res.json({
      success: true,
      data: analysis
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.post('/rules/security/database-analysis', async (req, res) => {
  try {
    const ruleService = require('../services/ruleService');
    const analysis = await ruleService.forceDatabaseAnalysis();
    res.json({
      success: true,
      message: 'Database analysis completed',
      data: analysis
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/rules/security/debug-actuators', async (req, res) => {
  try {
    const ActuatorController = require('../controllers/ActuatorController');
    const Rule = require('../models/Rule');
    
    // Get all actuators
    const actuators = await ActuatorController.getActuatorsStatus();
    
    // Get all rules
    const allRules = await Rule.find({});
    
    // Filter and analyze rule-controlled actuators
    const ruleControlledActuators = actuators.filter(a => a.mode === 'rule');
    const actuatorsWithRuleRef = actuators.filter(a => a.mode === 'rule' && a.triggeredByRule);
    
    const debugInfo = {
      totalActuators: actuators.length,
      ruleControlledActuators: ruleControlledActuators.length,
      actuatorsWithRuleReference: actuatorsWithRuleRef.length,
      totalRules: allRules.length,
      enabledRules: allRules.filter(r => r.enabled).length,
      activeRules: allRules.filter(r => r.enabled && r.currentlyActive).length,
      actuatorDetails: ruleControlledActuators.map(actuator => ({
        id: actuator.id,
        name: actuator.name,
        type: actuator.type,
        mode: actuator.mode,
        status: actuator.status,
        triggeredByRule: actuator.triggeredByRule,
        overrideMode: actuator.overrideMode,
        enabled: actuator.enabled,
        lastUpdated: actuator.lastUpdated
      })),
      ruleDetails: allRules.map(rule => ({
        id: rule._id.toString(),
        name: rule.name,
        enabled: rule.enabled,
        currentlyActive: rule.currentlyActive,
        actuatorId: rule.actuatorId,
        trigger: rule.trigger,
        action: rule.action
      }))
    };
    
    res.json({
      success: true,
      data: debugInfo
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// ========================================
// NOTIFICATION ROUTES
// ========================================

router.get('/notifications', NotificationController.getNotifications);
router.get('/notifications/summary', NotificationController.getNotificationSummary);
router.patch('/notifications/:id/read', NotificationController.markAsRead);
router.patch('/notifications/read-all', NotificationController.markAllAsRead);
router.patch('/notifications/:id/acknowledge', NotificationController.acknowledgeNotification);
router.patch('/notifications/:id/resolve', NotificationController.resolveNotification);
router.delete('/notifications/:id', NotificationController.deleteNotification);
router.delete('/notifications/clear-old', NotificationController.clearOldNotifications);

// Notification Settings Routes
router.get('/notifications/settings', authenticateToken, NotificationController.getNotificationSettings);
router.put('/notifications/settings', authenticateToken, NotificationController.updateNotificationSettings);
router.post('/notifications/settings/reset', authenticateToken, NotificationController.resetNotificationSettings);
router.post('/notifications/test', authenticateToken, NotificationController.sendTestNotification);
router.post('/notifications/export', authenticateToken, NotificationController.exportNotificationHistory);

// ========================================
// CAMERA CONTROL ROUTES
// ========================================

router.get('/camera/settings', CameraController.getSettings);
router.post('/camera/settings', CameraController.saveSettings);
router.post('/camera/trigger-stream', CameraController.triggerStream);
router.post('/camera/restart', CameraController.restartCamera);
router.get('/camera/capture-frame', CameraController.captureFrame);
router.get('/camera/status', CameraController.checkStatus);

// ========================================
// ANALYTICS & MONITORING ROUTES
// ========================================

router.get('/system/stats', AnalyticsController.getSystemStats);
router.get('/system/info', AnalyticsController.getSystemInfo);
router.get('/analytics/system-events', AnalyticsController.getSystemEvents);
router.get('/analytics/actuators', AnalyticsController.getActuatorAnalytics);
router.get('/analytics/chemicals', AnalyticsController.getChemicalAnalytics);
router.post('/analytics/export', AnalyticsController.exportAnalyticsData);

router.get('/debug/analytics-data', async (req, res) => {
  try {
    const { Actuator } = require('../models/Actuator');
    
    // Get all actuators with activity logs
    const actuators = await Actuator.find({}, {
      id: 1,
      name: 1,
      type: 1,
      activityLog: 1
    }).lean();
    
    const summary = actuators.map(actuator => ({
      id: actuator.id,
      name: actuator.name,
      type: actuator.type,
      activityLogCount: actuator.activityLog ? actuator.activityLog.length : 0,
      latestActivity: actuator.activityLog && actuator.activityLog.length > 0 
        ? actuator.activityLog[actuator.activityLog.length - 1] 
        : null
    }));
    
    res.json({
      success: true,
      data: {
        totalActuators: actuators.length,
        actuators: summary
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ========================================
// SYSTEM SETTINGS ROUTES
// ========================================

router.get('/settings', SettingsController.getSettings);
router.put('/settings', SettingsController.updateSettings);
router.post('/settings/verify-auth', SettingsController.verifyAuth);
router.get('/settings/login-credentials', SettingsController.getLoginCredentials);
router.post('/settings/change-pin', SettingsController.changeMasterPin);
router.post('/settings/change-pattern', SettingsController.changeMasterPattern);

// Data Management Settings
router.get('/settings/data', authenticateToken, SettingsController.getDataSettings);
router.put('/settings/data', authenticateToken, requireAdmin, SettingsController.updateDataSettings);

// ESP32 Configuration endpoint (no authentication needed for ESP32 device)
router.get('/config/save-interval', asyncHandler(async (req, res) => {
    try {
        const Settings = require('../models/Settings');
        const settings = await Settings.getOrCreateDefault();
        const saveInterval = settings.dataManagement?.readingSaveInterval || 5;
        
        res.json({
            success: true,
            saveInterval: saveInterval,
            intervalMs: saveInterval * 1000 // Also provide in milliseconds for ESP32
        });
    } catch (error) {
        // Return default if there's an error
        res.json({
            success: true,
            saveInterval: 5,
            intervalMs: 5000
        });
    }
}));

// Data Management Actions
router.delete('/readings/cleanup', authenticateToken, requireAdmin, SensorController.cleanupOldReadings);
router.delete('/readings/all', authenticateToken, requireAdmin, SensorController.clearAllReadings);

// ========================================
// TESTING & DEBUG ROUTES
// ========================================

router.post('/test/sensor-update', (req, res) => {
    try {
        const { temperature, humidity } = req.body;
        
        // Create data in the ESP32 format
        const testData = {
            temperature: temperature ? parseFloat(temperature).toFixed(2) : '25.50',
            humidity: humidity ? parseFloat(humidity).toFixed(2) : '60.00'
        };
        
        console.log('Sending test temperature and humidity data:', testData);
        
        // Broadcast the data
        broadcastTempHumUpdate(testData);
        
        return res.status(200).json({
            success: true,
            message: 'Test temperature and humidity data sent',
            data: testData
        });
    } catch (error) {
        console.error('Error sending test sensor data:', error);
        return res.status(500).json({
            success: false,
            message: 'Error sending test sensor data',
            error: error.message
        });
    }
});


router.patch('/actuators/:id/fertilizer/manual', async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    console.log(`🧪 Fertilizer pump manual control - ID: ${id}`, updateData);

    // Find the actuator
    const actuator = await Actuator.findOne({ id });
    if (!actuator) {
      return res.status(404).json({
        success: false,
        message: 'Fertilizer pump not found'
      });
    }

    // Ensure it's a fertilizer pump
    if (actuator.type !== 'fertilizer-pump') {
      return res.status(400).json({
        success: false,
        message: 'This endpoint is only for fertilizer pumps'
      });
    }

    // CRITICAL FIX: For manual control, bypass all scheduler restrictions
    const allowedFields = [
      'status', 'mode', 'enabled', 'flowRate', 'nutrientType', 
      'testMode', 'duration', 'actualAmount', 'dispensingType',
      'triggeredBy', 'startTime', 'remainingTime'
    ];

    const updateFields = {};
    allowedFields.forEach(field => {
      if (updateData[field] !== undefined) {
        updateFields[field] = updateData[field];
      }
    });

    // Add timestamp for tracking
    updateFields.lastUpdated = new Date();

    // Update the actuator
    const updatedActuator = await Actuator.findOneAndUpdate(
      { id },
      { $set: updateFields },
      { new: true, lean: true }
    );

    // Start activity log for manual operations
    if (updateData.status === 'active' && (updateData.testMode || updateData.dispensingType === 'manual')) {
      try {
        await ActuatorController.startActivityLog(id, {
          description: updateData.testMode ? 
            `${actuator.name} manual test started` : 
            `${actuator.name} manual dose: ${updateData.actualAmount || 0}mL`,
          type: 'manual',
          triggeredBy: 'user',
          duration: updateData.duration || 0,
          dispensingType: updateData.dispensingType || 'manual',
          actualAmount: updateData.actualAmount || null
        });
      } catch (logError) {
        console.error('Error starting activity log:', logError);
      }
    }

    // End activity log when stopping
    if (updateData.status === 'idle' && actuator.status === 'active') {
      try {
        await ActuatorController.endActivityLog(id, 
          updateData.actualDuration || 0, 
          updateData.actualAmount || null, 
          true
        );
      } catch (logError) {
        console.error('Error ending activity log:', logError);
      }
    }

    // Broadcast update
    const { broadcastActuatorUpdate } = require('../services/websocket');
    broadcastActuatorUpdate(updatedActuator);

    res.json({
      success: true,
      data: updatedActuator,
      message: 'Fertilizer pump updated successfully'
    });

  } catch (error) {
    console.error('Error updating fertilizer pump:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update fertilizer pump',
      error: error.message
    });
  }
});

// Special endpoint for pH pump manual control (similar to fertilizer pump)
router.patch('/actuators/:id/ph/manual', async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    console.log(`🧪 pH pump manual control - ID: ${id}`, updateData);

    // Find the actuator
    const actuator = await Actuator.findOne({ id });
    if (!actuator) {
      return res.status(404).json({
        success: false,
        message: 'pH pump not found'
      });
    }

    // Ensure it's a pH pump
    if (actuator.type !== 'ph-pump') {
      return res.status(400).json({
        success: false,
        message: 'This endpoint is only for pH pumps'
      });
    }

    // For manual control, bypass all scheduler restrictions
    const allowedFields = [
      'status', 'mode', 'enabled', 'flowRate', 'direction', 
      'testMode', 'duration', 'actualAmount', 'dispensingType',
      'triggeredBy', 'startTime', 'remainingTime'
    ];

    const updateFields = {};
    allowedFields.forEach(field => {
      if (updateData[field] !== undefined) {
        updateFields[field] = updateData[field];
      }
    });

    // Add timestamp for tracking
    updateFields.lastUpdated = new Date();

    // Update the actuator
    const updatedActuator = await Actuator.findOneAndUpdate(
      { id },
      { $set: updateFields },
      { new: true, lean: true }
    );

    // Start activity log for manual operations
    if (updateData.status === 'active' && (updateData.testMode || updateData.dispensingType === 'manual')) {
      try {
        await ActuatorController.startActivityLog(id, {
          description: updateData.testMode ? 
            `${actuator.name} manual test started` : 
            `${actuator.name} manual dose: ${updateData.actualAmount || 0}mL`,
          type: 'manual',
          triggeredBy: 'user',
          duration: updateData.duration || 0,
          dispensingType: updateData.dispensingType || 'manual',
          actualAmount: updateData.actualAmount || null
        });
      } catch (logError) {
        console.error('Error starting pH pump activity log:', logError);
      }
    }

    // End activity log when stopping
    if (updateData.status === 'idle' && actuator.status === 'active') {
      try {
        await ActuatorController.endActivityLog(id, 
          updateData.actualDuration || 0, 
          updateData.actualAmount || null, 
          true
        );
      } catch (logError) {
        console.error('Error ending pH pump activity log:', logError);
      }
    }

    // Broadcast update
    const { broadcastActuatorUpdate } = require('../services/websocket');
    broadcastActuatorUpdate(updatedActuator);

    res.json({
      success: true,
      data: updatedActuator,
      message: 'pH pump updated successfully'
    });

  } catch (error) {
    console.error('Error updating pH pump:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update pH pump',
      error: error.message
    });
  }
});

// CRITICAL FIX: Enhanced actuator status update endpoint with activity logging
router.patch('/actuators/:id/status-minimal', async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    console.log(`📝 Status-minimal update - ID: ${id}`, updateData);

    // Use the ActuatorController instance (exported as singleton) to call the updateStatus method
    const result = await ActuatorController.updateStatus(id, updateData);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: result.message || 'Failed to update actuator status'
      });
    }

    res.json({
      success: true,
      data: result.data
    });
  } catch (error) {
    console.error('Error updating actuator status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update actuator status'
    });
  }
});

// ========================================
// SMS SYSTEM ROUTES
// ========================================

// SMS settings management
router.get('/sms/settings', authenticateToken, requireAdminOrCoAdmin, SmsController.getSettings);
router.put('/sms/settings', authenticateToken, requireAdmin, SmsController.updateSettings);

// SMS messaging
router.post('/sms/send', authenticateToken, requireAdminOrCoAdmin, SmsController.sendManualSMS);
router.post('/sms/incoming', SmsController.receiveIncomingSMS);  // ESP32 endpoint
router.post('/sms/sim-status', SmsController.updateSimStatus); // ESP32 endpoint

// ESP32 communication endpoints
router.get('/sms/pending-messages', SmsController.getPendingMessages); // ESP32 polls this
router.post('/sms/acknowledge', SmsController.acknowledgeMessage); // ESP32 acknowledges receipt
router.post('/sms/delivery-status', SmsController.updateDeliveryStatus); // ESP32 reports delivery
router.get('/sms/devices', authenticateToken, requireAdminOrCoAdmin, SmsController.getConnectedDevices);

// SMS history and analytics
router.get('/sms/history', authenticateToken, requireAdminOrCoAdmin, SmsController.getMessageHistory);
router.get('/sms/stats', authenticateToken, requireAdmin, SmsController.getMessageStats);
router.delete('/sms/history/:messageId', authenticateToken, requireAdmin, SmsController.deleteSmsMessage);
router.delete('/sms/history', authenticateToken, requireAdmin, SmsController.clearAllSmsHistory);

// SMS testing and management
router.post('/sms/test', authenticateToken, requireAdmin, SmsController.testSMS);
router.get('/sms/users', authenticateToken, requireAdminOrCoAdmin, SmsController.getEligibleUsers);
router.post('/sms/resend', authenticateToken, requireAdmin, SmsController.resendFailedMessages);
router.get('/sms/user-permissions/:phoneNumber', SmsController.checkUserSMSPermissions); // New route


router.get('/debug/sensor-status-check', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { Sensor, SensorConfig } = require('../models/Sensor');
    
    // Get latest readings
    const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
    
    if (!latestReading) {
      return res.json({
        success: false,
        message: 'No sensor readings found'
      });
    }
    
    // Get sensor limits
    const sensorLimits = await SensorConfig.getSensorLimits();
    
    // Check each sensor status
    const statusChecks = {};
    
    for (const [sensorType, sensorData] of Object.entries(latestReading.readings)) {
      const limits = sensorLimits.find(limit => limit.sensorType === sensorType);
      const currentStatus = await SensorConfig.getSensorStatus(sensorType, sensorData.value);
      
      statusChecks[sensorType] = {
        value: sensorData.value,
        currentStatus: sensorData.status,
        calculatedStatus: currentStatus,
        statusMatch: sensorData.status === currentStatus,
        limits: limits ? {
          minValue: limits.minValue,
          maxValue: limits.maxValue,
          notificationsEnabled: limits.notificationsEnabled
        } : null,
        needsAlert: (sensorData.status === 'warning' || sensorData.status === 'critical') && limits?.notificationsEnabled
      };
    }
    
    res.json({
      success: true,
      data: {
        timestamp: latestReading.timestamp,
        statusChecks,
        sensorLimits: sensorLimits.map(limit => ({
          sensorType: limit.sensorType,
          displayName: limit.displayName,
          minValue: limit.minValue,
          maxValue: limit.maxValue,
          notificationsEnabled: limit.notificationsEnabled
        }))
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Test endpoint for calibration debugging
router.post('/test-calibration', async (req, res) => {
  try {
    console.log('[TEST] Calibration test endpoint called with:', req.body);
    
    res.json({
      success: true,
      message: 'Test calibration endpoint working',
      receivedData: req.body,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[TEST] Error in test calibration:', error);
    res.status(500).json({
      success: false,
      message: 'Test endpoint error',
      error: error.message
    });
  }
});

module.exports = router;