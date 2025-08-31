const Notification = require('../models/Notification');
const Settings = require('../models/Settings');
const { broadcastNotification } = require('../services/websocket');
const asyncHandler = require('express-async-handler');
const smsService = require('../services/smsService');
const PDFDocument = require('pdfkit');

const notificationCache = new Map();
const NOTIFICATION_COOLDOWN = 10 * 60 * 1000;
const SMS_COOLDOWN = 15 * 60 * 1000;
const DUPLICATE_CHECK_WINDOW = 10 * 60 * 1000;

let sensorLimitsCache = null;
let sensorLimitsCacheTime = 0;

// Map sensor status to notification severity
function mapSensorStatusToSeverity(sensorStatus) {
  const statusMap = {
    'warning': 'medium',
    'critical': 'critical'
  };
  return statusMap[sensorStatus] || 'medium';
}

// Get sensor-specific threshold for significant changes
function getSensorThreshold(sensorType) {
  const thresholds = {
    ph: 0.3,
    ec: 0.2,
    waterTemp: 2.0,
    airTemp: 2.0,
    humidity: 10.0,
    waterLevel: 10.0,
    temperature: 2.0,
    waterTemperature: 2.0
  };
  return thresholds[sensorType] || 2.0;
}

// Get notification icon based on type and severity
function getNotificationIcon(type, severity) {
  const iconMap = {
    sensor_warning: severity === 'critical' ? 'fas fa-exclamation-circle text-danger' : 'fas fa-exclamation-triangle text-warning',
    sensor_critical: 'fas fa-exclamation-circle text-danger',
    rule_activated: 'fas fa-robot text-info',
    rule_deactivated: 'fas fa-robot text-secondary',
    system_alert: 'fas fa-bell text-primary'
  };
  return iconMap[type] || 'fas fa-info-circle text-info';
}

// Update notification cache with timestamp and value
function updateNotificationCache(sensorType, severity, value) {
  const cacheKey = `notification_${sensorType}_${severity}`;
  notificationCache.set(cacheKey, {
    timestamp: Date.now(),
    value: parseFloat(value)
  });

  if (notificationCache.size > 200) {
    cleanupCache();
  }
}

// Update SMS cache separately from notification cache
function updateSMSCache(sensorType, severity, value) {
  const smsKey = `sms_${sensorType}_${severity}`;
  notificationCache.set(smsKey, {
    timestamp: Date.now(),
    value: parseFloat(value)
  });
}

// Clean up cache for sensors that are now normal
function cleanupSensorCache(sensorType) {
  const keysToRemove = [];
  for (const [key, data] of notificationCache.entries()) {
    if (key.includes(sensorType) && (key.startsWith('notification_') || key.startsWith('sms_'))) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach(key => notificationCache.delete(key));
}

// Clean up old cache entries
function cleanupCache() {
  const now = Date.now();
  const cutoff = now - (SMS_COOLDOWN * 2);
  let cleaned = 0;

  for (const [key, data] of notificationCache.entries()) {
    if (data.timestamp < cutoff) {
      notificationCache.delete(key);
      cleaned++;
    }
  }
}

// Check if notification should be created based on throttling rules
async function shouldCreateNotification(sensorType, severity, value) {
  try {
    const now = Date.now();
    const cacheKey = `notification_${sensorType}_${severity}`;

    const cached = notificationCache.get(cacheKey);
    if (cached && (now - cached.timestamp) < NOTIFICATION_COOLDOWN) {
      if (severity === 'critical') {
        const valueDiff = Math.abs(value - cached.value);
        const threshold = getSensorThreshold(sensorType);
        
        if (valueDiff < threshold) {
          return false;
        }
      } else {
        return false;
      }
    }

    const recentNotification = await Notification.findOne({
      sensorType: sensorType,
      severity: severity,
      isActive: true,
      createdAt: {
        $gte: new Date(now - DUPLICATE_CHECK_WINDOW)
      }
    }, {
      sensorValue: 1,
      createdAt: 1
    }).sort({ createdAt: -1 }).lean();

    if (recentNotification) {
      const valueDiff = Math.abs(value - recentNotification.sensorValue);
      const threshold = getSensorThreshold(sensorType);
      
      if (valueDiff < threshold) {
        return false;
      }
    }

    return true;
  } catch (error) {
    console.error(`[NotificationController] Error checking recent notifications for ${sensorType}:`, error);
    return true;
  }
}

// Check if SMS should be sent based on separate cooldown
async function shouldSendSMS(sensorType, severity, value) {
  try {
    const now = Date.now();
    const smsKey = `sms_${sensorType}_${severity}`;

    const cached = notificationCache.get(smsKey);
    if (cached && (now - cached.timestamp) < SMS_COOLDOWN) {
      if (severity === 'critical') {
        const valueDiff = Math.abs(value - cached.value);
        const threshold = getSensorThreshold(sensorType) * 2;
        
        if (valueDiff < threshold) {
          return false;
        }
      } else {
        return false;
      }
    }

    return true;
  } catch (error) {
    console.error(`[NotificationController] Error checking SMS cooldown for ${sensorType}:`, error);
    return true;
  }
}

// Update notification with SMS delivery status
async function updateNotificationWithSMSStatus(notification, smsStatus) {
  try {
    let smsStatusMessage = '';
    
    if (!smsStatus.attempted) {
      smsStatusMessage = 'SMS: Not sent (cooldown period)';
    } else if (smsStatus.sent === 0 && smsStatus.failed === 0 && smsStatus.skipped > 0) {
      smsStatusMessage = `SMS: Not sent - ${smsStatus.skipped} invalid phone numbers`;
    } else if (smsStatus.sent > 0) {
      let statusParts = [`✅ Sent to ${smsStatus.sent} user${smsStatus.sent > 1 ? 's' : ''}`];
      
      if (smsStatus.failed > 0) {
        statusParts.push(`❌ Failed: ${smsStatus.failed}`);
      }
      
      if (smsStatus.skipped > 0) {
        statusParts.push(`⚠️ Skipped: ${smsStatus.skipped} invalid numbers`);
      }
      
      smsStatusMessage = `SMS: ${statusParts.join(', ')}`;
    } else {
      smsStatusMessage = `SMS: ❌ Failed to send${smsStatus.details.length > 0 ? ` (${smsStatus.details[0].error || 'Unknown error'})` : ''}`;
    }

    const smsDetails = {
      attempted: smsStatus.attempted,
      summary: {
        sent: smsStatus.sent,
        failed: smsStatus.failed,
        skipped: smsStatus.skipped
      },
      invalidUsers: smsStatus.details.map(detail => ({
        username: detail.username,
        displayName: detail.displayName,
        phoneNumber: detail.originalPhone,
        reason: 'Invalid phone number format'
      })),
      timestamp: new Date()
    };

    const updatedNotification = await Notification.findByIdAndUpdate(
      notification._id,
      {
        $set: {
          'metadata.smsStatus': smsDetails,
          'metadata.smsStatusMessage': smsStatusMessage
        }
      },
      { new: true }
    );

    const originalMessage = updatedNotification.message;
    const messageWithSMS = `${originalMessage}\n\n${smsStatusMessage}`;
    
    updatedNotification.message = messageWithSMS;
    await updatedNotification.save();
    
    return updatedNotification;
  } catch (error) {
    console.error('[NotificationController] Error updating notification with SMS status:', error);
    return notification;
  }
}

const NotificationController = {
  // Get notifications with pagination and filtering
  getNotifications: asyncHandler(async (req, res) => {
    try {
      const {
        limit = 50,
        page = 1,
        type,
        severity,
        isRead,
        isActive = true,
        sensorType
      } = req.query;

      const query = {};
      if (type) query.type = type;
      if (severity) query.severity = severity;
      if (isRead !== undefined) query.isRead = isRead === 'true';
      if (isActive !== undefined) query.isActive = isActive === 'true';
      if (sensorType) query.sensorType = sensorType;

      const notifications = await Notification.find(query)
        .sort({ createdAt: -1 })
        .limit(parseInt(limit))
        .skip((parseInt(page) - 1) * parseInt(limit))
        .lean();

      const formattedNotifications = notifications.map(notif => ({
        id: notif._id,
        type: notif.type,
        title: notif.title,
        message: notif.message,
        severity: notif.severity,
        sensorType: notif.sensorType,
        sensorValue: notif.sensorValue,
        ruleId: notif.ruleId,
        ruleName: notif.ruleName,
        isRead: notif.isRead,
        isActive: notif.isActive,
        time: new Date(notif.createdAt).toLocaleString(),
        createdAt: notif.createdAt,
        metadata: notif.metadata,
        icon: getNotificationIcon(notif.type, notif.severity)
      }));

      const total = await Notification.countDocuments(query);

      res.json({
        success: true,
        data: {
          notifications: formattedNotifications,
          pagination: {
            page: parseInt(page),
            limit: parseInt(limit),
            total,
            pages: Math.ceil(total / parseInt(limit))
          }
        }
      });
    } catch (error) {
      console.error('Error fetching notifications:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching notifications',
        error: error.message
      });
    }
  }),

  // Get notification summary counts
  getNotificationSummary: asyncHandler(async (req, res) => {
    try {
      const [unreadCount, activeCount, criticalCount] = await Promise.all([
        Notification.countDocuments({ isRead: false, isActive: true }),
        Notification.countDocuments({ isActive: true }),
        Notification.countDocuments({
          severity: 'critical',
          isActive: true,
          isRead: false
        })
      ]);

      res.json({
        success: true,
        data: {
          unreadCount,
          activeCount,
          criticalCount
        }
      });
    } catch (error) {
      console.error('Error fetching notification summary:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching notification summary',
        error: error.message
      });
    }
  }),

  // Mark notification as read
  markAsRead: asyncHandler(async (req, res) => {
    try {
      const { id } = req.params;

      const notification = await Notification.findByIdAndUpdate(
        id,
        {
          isRead: true,
          acknowledgedAt: new Date()
        },
        { new: true }
      );

      if (!notification) {
        return res.status(404).json({
          success: false,
          message: 'Notification not found'
        });
      }

      res.json({
        success: true,
        message: 'Notification marked as read',
        data: notification
      });
    } catch (error) {
      console.error('Error marking notification as read:', error);
      res.status(500).json({
        success: false,
        message: 'Error marking notification as read',
        error: error.message
      });
    }
  }),

  // Mark all notifications as read
  markAllAsRead: asyncHandler(async (req, res) => {
    try {
      const result = await Notification.updateMany(
        { isRead: false, isActive: true },
        {
          isRead: true,
          acknowledgedAt: new Date()
        }
      );

      res.json({
        success: true,
        message: `${result.modifiedCount} notifications marked as read`,
        data: {
          modifiedCount: result.modifiedCount
        }
      });
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
      res.status(500).json({
        success: false,
        message: 'Error marking all notifications as read',
        error: error.message
      });
    }
  }),

  // Acknowledge notification with user info
  acknowledgeNotification: asyncHandler(async (req, res) => {
    try {
      const { id } = req.params;
      const { userId = 'system' } = req.body;

      const notification = await Notification.findByIdAndUpdate(
        id,
        {
          isRead: true,
          acknowledgedBy: userId,
          acknowledgedAt: new Date()
        },
        { new: true }
      );

      if (!notification) {
        return res.status(404).json({
          success: false,
          message: 'Notification not found'
        });
      }

      res.json({
        success: true,
        message: 'Notification acknowledged',
        data: notification
      });
    } catch (error) {
      console.error('Error acknowledging notification:', error);
      res.status(500).json({
        success: false,
        message: 'Error acknowledging notification',
        error: error.message
      });
    }
  }),

  // Resolve notification to inactive status
  resolveNotification: asyncHandler(async (req, res) => {
    try {
      const { id } = req.params;

      const notification = await Notification.findByIdAndUpdate(
        id,
        {
          isActive: false,
          resolvedAt: new Date()
        },
        { new: true }
      );

      if (!notification) {
        return res.status(404).json({
          success: false,
          message: 'Notification not found'
        });
      }

      res.json({
        success: true,
        message: 'Notification resolved',
        data: notification
      });
    } catch (error) {
      console.error('Error resolving notification:', error);
      res.status(500).json({
        success: false,
        message: 'Error resolving notification',
        error: error.message
      });
    }
  }),

  // Delete notification permanently
  deleteNotification: asyncHandler(async (req, res) => {
    try {
      const { id } = req.params;

      const notification = await Notification.findByIdAndDelete(id);

      if (!notification) {
        return res.status(404).json({
          success: false,
          message: 'Notification not found'
        });
      }

      res.json({
        success: true,
        message: 'Notification deleted',
        data: { id }
      });
    } catch (error) {
      console.error('Error deleting notification:', error);
      res.status(500).json({
        success: false,
        message: 'Error deleting notification',
        error: error.message
      });
    }
  }),

  // Clear old inactive notifications
  clearOldNotifications: asyncHandler(async (req, res) => {
    try {
      const { days = 30 } = req.query;
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - parseInt(days));

      const result = await Notification.deleteMany({
        createdAt: { $lt: cutoffDate },
        isActive: false
      });

      res.json({
        success: true,
        message: `Cleared ${result.deletedCount} old notifications`,
        data: {
          deletedCount: result.deletedCount,
          cutoffDate
        }
      });
    } catch (error) {
      console.error('Error clearing old notifications:', error);
      res.status(500).json({
        success: false,
        message: 'Error clearing old notifications',
        error: error.message
      });
    }
  }),

  // Check sensor status and create notifications with throttling
checkSensorStatus: async (sensorReadings) => {
  try {
    const SensorConfig = require('../models/Sensor').SensorConfig;

    if (!sensorLimitsCache || (Date.now() - sensorLimitsCacheTime) > 300000) {
      sensorLimitsCache = await SensorConfig.getSensorLimits();
      sensorLimitsCacheTime = Date.now();
    }

    const sensorLimits = sensorLimitsCache;
    const sensorEntries = Object.entries(sensorReadings);
    const batchSize = 5;

    for (let i = 0; i < sensorEntries.length; i += batchSize) {
      const batch = sensorEntries.slice(i, i + batchSize);

      const promises = batch.map(async ([sensorType, sensorData]) => {
        try {
          if (!sensorData || sensorData.value === undefined) return;

          const limits = sensorLimits.find(limit => limit.sensorType === sensorType);
          if (!limits || !limits.notificationsEnabled) return;

          const { value, status } = sensorData;

          if (status === 'warning' || status === 'critical') {
            const notificationSeverity = mapSensorStatusToSeverity(status);
            const shouldNotify = await shouldCreateNotification(sensorType, notificationSeverity, value);
            const shouldSendSMSAlert = await shouldSendSMS(sensorType, notificationSeverity, value);

            if (shouldNotify) {
              // Create notification and check if it actually returned a notification
              const notification = await Notification.createSensorNotification(
                sensorType,
                notificationSeverity,
                value,
                limits
              );

              // Only proceed if notification was actually created
              if (notification) {
                updateNotificationCache(sensorType, notificationSeverity, value);

                let smsStatus = {
                  attempted: false,
                  sent: 0,
                  failed: 0,
                  skipped: 0,
                  details: []
                };

                if (shouldSendSMSAlert) {
                  try {
                    const cleanValue = parseFloat(value).toFixed(1);
                    
                    const smsResult = await smsService.sendSensorAlert(
                      sensorType,
                      cleanValue,
                      status,
                      status === 'critical' ? 'high' : 'medium'
                    );
                    
                    updateSMSCache(sensorType, notificationSeverity, value);
                    
                    if (smsResult) {
                      smsStatus = {
                        attempted: true,
                        sent: smsResult.sent || 0,
                        failed: (smsResult.total || 0) - (smsResult.sent || 0),
                        skipped: smsResult.skipped || 0,
                        details: smsResult.invalidUsers || []
                      };
                    }
                  } catch (smsError) {
                    console.error(`[NotificationController] SMS error for ${sensorType}:`, smsError.message);
                    
                    smsStatus = {
                      attempted: true,
                      sent: 0,
                      failed: 1,
                      skipped: 0,
                      details: [{ error: smsError.message }]
                    };
                  }
                } else {
                  smsStatus.attempted = false;
                }

                // Update notification with SMS status
                const updatedNotification = await updateNotificationWithSMSStatus(notification, smsStatus);

                // Only broadcast if we have a valid notification
                if (updatedNotification) {
                  setImmediate(() => {
                    broadcastNotification({
                      ...updatedNotification.toObject(),
                      id: updatedNotification._id,
                      time: new Date(updatedNotification.createdAt).toLocaleString(),
                      icon: getNotificationIcon(updatedNotification.type, updatedNotification.severity)
                    });
                  });
                }
              }
            }
          } else {
            cleanupSensorCache(sensorType);
          }
        } catch (sensorError) {
          console.error(`[NotificationController] Error processing sensor ${sensorType}:`, sensorError);
        }
      });

      await Promise.all(promises);

      if (i + batchSize < sensorEntries.length) {
        await new Promise(resolve => setImmediate(resolve));
      }
    }
  } catch (error) {
    console.error('[NotificationController] Error in checkSensorStatus:', error);
    throw error;
  }
},
  // Create rule notification with SMS tracking
  createRuleNotification: async (rule, type = 'rule_activated', additionalInfo = {}) => {
    try {
      const ruleKey = `rule_${rule._id}_${type}`;
      const now = Date.now();
      const cached = notificationCache.get(ruleKey);
      
      if (cached && (now - cached.timestamp) < NOTIFICATION_COOLDOWN) {
        return null;
      }

      const notification = await Notification.createRuleNotification(rule, type, additionalInfo);

      notificationCache.set(ruleKey, {
        timestamp: now,
        type: type
      });

      let smsStatus = {
        attempted: false,
        sent: 0,
        failed: 0,
        skipped: 0,
        details: []
      };

      const smsKey = `sms_rule_${rule._id}_${type}`;
      const smsCached = notificationCache.get(smsKey);
      
      if (!smsCached || (now - smsCached.timestamp) >= SMS_COOLDOWN) {
        try {
          const smsResult = await smsService.sendRuleNotification(rule, type, additionalInfo);
          notificationCache.set(smsKey, { timestamp: now });
          
          if (smsResult) {
            smsStatus = {
              attempted: true,
              sent: smsResult.sent || 0,
              failed: (smsResult.total || 0) - (smsResult.sent || 0),
              skipped: smsResult.skipped || 0,
              details: smsResult.invalidUsers || []
            };
          }
        } catch (smsError) {
          console.error(`[NotificationController] SMS error for rule ${type}:`, smsError.message);
          
          smsStatus = {
            attempted: true,
            sent: 0,
            failed: 1,
            skipped: 0,
            details: [{ error: smsError.message }]
          };
        }
      } else {
        smsStatus.attempted = false;
      }

      const updatedNotification = await updateNotificationWithSMSStatus(notification, smsStatus);

      broadcastNotification({
        ...updatedNotification.toObject(),
        id: updatedNotification._id,
        time: new Date(updatedNotification.createdAt).toLocaleString(),
        icon: getNotificationIcon(updatedNotification.type, updatedNotification.severity)
      });

      return updatedNotification;
    } catch (error) {
      console.error('[NotificationController] Error creating rule notification:', error);
      throw error;
    }
  },

  // Notify rule activation
  notifyRuleActivation: async (rule, context) => {
    try {
      return await NotificationController.createRuleNotification(rule, 'rule_activated', context);
    } catch (error) {
      console.error('[NotificationController] Error in notifyRuleActivation:', error);
      throw error;
    }
  },

  // Notify rule deactivation
  notifyRuleDeactivation: async (rule, reason) => {
    try {
      return await NotificationController.createRuleNotification(rule, 'rule_deactivated', { reason });
    } catch (error) {
      console.error('[NotificationController] Error in notifyRuleDeactivation:', error);
      throw error;
    }
  },
  
  // Notification Settings Management
  getNotificationSettings: asyncHandler(async (req, res) => {
    try {
      // Default notification settings
      const defaultNotificationSettings = {
        enabled: true,
        types: {
          sensor: {
            enabled: true,
            priority: 'medium',
            threshold: {
              temperature: { min: 15, max: 30 },
              ph: { min: 5.5, max: 7.5 },
              ec: { min: 800, max: 1800 }
            }
          },
          system: {
            enabled: true,
            priority: 'high'
          },
          automation: {
            enabled: true,
            priority: 'medium'
          },
          maintenance: {
            enabled: true,
            priority: 'low'
          }
        },
        channels: {
          inApp: true,
          sms: false,
          email: false
        },
        spamPrevention: {
          enabled: true,
          minInterval: 5, // minutes
          maxPerHour: 12,
          criticalOverride: true
        },
        quietHours: {
          enabled: false,
          startTime: '22:00',
          endTime: '07:00'
        }
      };

      let settings = await Settings.findOne();
      
      if (!settings || !settings.notificationSettings) {
        // Create default settings if none exist
        if (!settings) {
          settings = new Settings({
            notificationSettings: defaultNotificationSettings
          });
          await settings.save();
        } else {
          settings.notificationSettings = defaultNotificationSettings;
          await settings.save();
        }
      }

      res.json({
        success: true,
        notificationSettings: settings.notificationSettings
      });
    } catch (error) {
      console.error('Error getting notification settings:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to get notification settings',
        error: error.message
      });
    }
  }),

  updateNotificationSettings: asyncHandler(async (req, res) => {
    try {
      const { notificationSettings } = req.body;

      if (!notificationSettings) {
        return res.status(400).json({
          success: false,
          message: 'Notification settings are required'
        });
      }

      let settings = await Settings.findOne();
      
      if (!settings) {
        settings = new Settings({
          notificationSettings: notificationSettings
        });
      } else {
        settings.notificationSettings = {
          ...settings.notificationSettings,
          ...notificationSettings
        };
      }

      await settings.save();

      res.json({
        success: true,
        message: 'Notification settings updated successfully',
        notificationSettings: settings.notificationSettings
      });
    } catch (error) {
      console.error('Error updating notification settings:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to update notification settings',
        error: error.message
      });
    }
  }),

  resetNotificationSettings: asyncHandler(async (req, res) => {
    try {
      const defaultNotificationSettings = {
        enabled: true,
        types: {
          sensor: {
            enabled: true,
            priority: 'medium',
            threshold: {
              temperature: { min: 15, max: 30 },
              ph: { min: 5.5, max: 7.5 },
              ec: { min: 800, max: 1800 }
            }
          },
          system: {
            enabled: true,
            priority: 'high'
          },
          automation: {
            enabled: true,
            priority: 'medium'
          },
          maintenance: {
            enabled: true,
            priority: 'low'
          }
        },
        channels: {
          inApp: true,
          sms: false,
          email: false
        },
        spamPrevention: {
          enabled: true,
          minInterval: 5,
          maxPerHour: 12,
          criticalOverride: true
        },
        quietHours: {
          enabled: false,
          startTime: '22:00',
          endTime: '07:00'
        }
      };

      let settings = await Settings.findOne();
      
      if (!settings) {
        settings = new Settings({
          notificationSettings: defaultNotificationSettings
        });
      } else {
        settings.notificationSettings = defaultNotificationSettings;
      }

      await settings.save();

      res.json({
        success: true,
        message: 'Notification settings reset to default',
        notificationSettings: settings.notificationSettings
      });
    } catch (error) {
      console.error('Error resetting notification settings:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to reset notification settings',
        error: error.message
      });
    }
  }),

  sendTestNotification: asyncHandler(async (req, res) => {
    try {
      const { type = 'test', message } = req.body;

      // Create a test notification record
      const notification = new Notification({
        type: type,
        title: 'Test Notification',
        message: message || 'This is a test notification from your hydroponic system.',
        priority: 'low',
        isRead: false,
        timestamp: new Date()
      });

      await notification.save();

      // Broadcast to connected clients
      broadcastNotification(notification);

      res.json({
        success: true,
        message: 'Test notification sent successfully',
        notification: notification
      });
    } catch (error) {
      console.error('Error sending test notification:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to send test notification',
        error: error.message
      });
    }
  }),

  exportNotificationHistory: asyncHandler(async (req, res) => {
    try {
      const { dateRange, format = 'pdf' } = req.body;
      
      let query = {};
      
      // Apply date range filter if provided
      if (dateRange && dateRange.startDate && dateRange.endDate) {
        query.timestamp = {
          $gte: new Date(dateRange.startDate),
          $lte: new Date(dateRange.endDate)
        };
      } else {
        // Default to last 30 days
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        query.timestamp = { $gte: thirtyDaysAgo };
      }

      const notifications = await Notification.find(query)
        .sort({ timestamp: -1 })
        .limit(1000); // Limit to prevent memory issues

      if (format === 'pdf') {
        // Create PDF document
        const doc = new PDFDocument({ margin: 50 });
        
        // Set response headers for PDF download
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="notification_history.pdf"');
        
        // Pipe the PDF to the response
        doc.pipe(res);

        // Add title
        doc.fontSize(20).text('Notification History Report', { align: 'center' });
        doc.moveDown();

        // Add date range
        const startDate = dateRange?.startDate ? new Date(dateRange.startDate).toLocaleDateString() : '30 days ago';
        const endDate = dateRange?.endDate ? new Date(dateRange.endDate).toLocaleDateString() : 'Today';
        doc.fontSize(12).text(`Report Period: ${startDate} to ${endDate}`, { align: 'center' });
        doc.moveDown(2);

        // Add summary
        doc.fontSize(14).text(`Total Notifications: ${notifications.length}`);
        doc.moveDown();

        // Group notifications by type for summary
        const typeCounts = {};
        notifications.forEach(notif => {
          typeCounts[notif.type] = (typeCounts[notif.type] || 0) + 1;
        });

        doc.text('Breakdown by Type:');
        Object.entries(typeCounts).forEach(([type, count]) => {
          doc.text(`  ${type.charAt(0).toUpperCase() + type.slice(1)}: ${count}`, { indent: 20 });
        });
        doc.moveDown(2);

        // Add detailed notifications
        doc.text('Detailed History:', { underline: true });
        doc.moveDown();

        notifications.forEach((notif, index) => {
          if (doc.y > 700) { // Start new page if needed
            doc.addPage();
          }

          doc.fontSize(10);
          doc.text(`${index + 1}. ${notif.timestamp.toLocaleString()}`);
          doc.text(`   Type: ${notif.type.toUpperCase()}`, { indent: 20 });
          doc.text(`   Title: ${notif.title}`, { indent: 20 });
          doc.text(`   Message: ${notif.message}`, { indent: 20 });
          doc.text(`   Priority: ${notif.priority}`, { indent: 20 });
          doc.text(`   Status: ${notif.isRead ? 'Read' : 'Unread'}`, { indent: 20 });
          doc.moveDown(0.5);
        });

        // Finalize PDF
        doc.end();
      } else {
        // Return JSON format
        res.json({
          success: true,
          notifications: notifications,
          summary: {
            total: notifications.length,
            dateRange: {
              start: dateRange?.startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
              end: dateRange?.endDate || new Date().toISOString()
            }
          }
        });
      }
    } catch (error) {
      console.error('Error exporting notification history:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to export notification history',
        error: error.message
      });
    }
  }),
};

// Clean cache periodically
setInterval(() => {
  cleanupCache();
}, 15 * 60 * 1000);

module.exports = NotificationController;