const asyncHandler = require('express-async-handler');
const smsService = require('../services/smsService');
const SmsMessage = require('../models/SmsMessage');
const SmsSettings = require('../models/SmsSettings');
const User = require('../models/User');

class SmsController {
  // Get SMS settings
  getSettings = asyncHandler(async (req, res) => {
    try {
      const settings = await smsService.getSettings();
      
      res.json({
        success: true,
        data: settings
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error fetching SMS settings',
        error: error.message
      });
    }
  });

  // Update SMS settings
  updateSettings = asyncHandler(async (req, res) => {
    try {
      const updates = req.body;
      
      const settings = await SmsSettings.findOneAndUpdate(
        {},
        updates,
        { new: true, upsert: true }
      );

      res.json({
        success: true,
        message: 'SMS settings updated successfully',
        data: settings
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error updating SMS settings',
        error: error.message
      });
    }
  });

  // Send manual SMS
  sendManualSMS = asyncHandler(async (req, res) => {
    try {
      const { phoneNumber, message, messageType = 'manual' } = req.body;

      if (!phoneNumber || !message) {
        return res.status(400).json({
          success: false,
          message: 'Phone number and message are required'
        });
      }

      const result = await smsService.sendSMS(phoneNumber, message, messageType);

      res.json({
        success: true,
        message: 'SMS queued for sending',
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error sending SMS',
        error: error.message
      });
    }
  });

  // Handle incoming SMS from ESP32
  receiveIncomingSMS = asyncHandler(async (req, res) => {
    try {
      const { phoneNumber, message, messageId, timestamp } = req.body;

      if (!phoneNumber || !message) {
        return res.status(400).json({
          success: false,
          message: 'Phone number and message are required'
        });
      }

      console.log(`[SMS Controller] Incoming SMS from ${phoneNumber}: ${message}`);

      // Handle the incoming message
      await smsService.handleIncomingSMS(phoneNumber, message, messageId);

      res.json({
        success: true,
        message: 'Incoming SMS processed successfully'
      });
    } catch (error) {
      console.error('[SMS Controller] Error processing incoming SMS:', error);
      res.status(500).json({
        success: false,
        message: 'Error processing incoming SMS',
        error: error.message
      });
    }
  });

  // Update SIM status from ESP32
  updateSimStatus = asyncHandler(async (req, res) => {
    try {
      const { signalStrength, networkStatus, timestamp } = req.body;

      if (signalStrength === undefined || !networkStatus) {
        return res.status(400).json({
          success: false,
          message: 'Signal strength and network status are required'
        });
      }

      await smsService.updateSimStatus(signalStrength, networkStatus);

      res.json({
        success: true,
        message: 'SIM status updated successfully'
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error updating SIM status',
        error: error.message
      });
    }
  });

  // Get message history
  getMessageHistory = asyncHandler(async (req, res) => {
    try {
      const { 
        limit = 50, 
        offset = 0, 
        phoneNumber, 
        direction, 
        messageType,
        startDate,
        endDate 
      } = req.query;

      const filters = {};
      
      if (phoneNumber) filters.phoneNumber = phoneNumber;
      if (direction) filters.direction = direction;
      if (messageType) filters.messageType = messageType;
      
      if (startDate || endDate) {
        filters.createdAt = {};
        if (startDate) filters.createdAt.$gte = new Date(startDate);
        if (endDate) filters.createdAt.$lte = new Date(endDate);
      }

      const result = await smsService.getMessageHistory(
        parseInt(limit), 
        parseInt(offset), 
        filters
      );

      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error fetching message history',
        error: error.message
      });
    }
  });

  // Get message statistics
  getMessageStats = asyncHandler(async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      
      const dateFilter = {};
      if (startDate || endDate) {
        dateFilter.createdAt = {};
        if (startDate) dateFilter.createdAt.$gte = new Date(startDate);
        if (endDate) dateFilter.createdAt.$lte = new Date(endDate);
      }

      const [totalMessages, sentMessages, receivedMessages, failedMessages, alertMessages] = await Promise.all([
        SmsMessage.countDocuments(dateFilter),
        SmsMessage.countDocuments({ ...dateFilter, direction: 'outgoing', status: 'sent' }),
        SmsMessage.countDocuments({ ...dateFilter, direction: 'incoming' }),
        SmsMessage.countDocuments({ ...dateFilter, status: 'failed' }),
        SmsMessage.countDocuments({ ...dateFilter, messageType: 'alert' })
      ]);

      const stats = {
        totalMessages,
        sentMessages,
        receivedMessages,
        failedMessages,
        alertMessages,
        successRate: totalMessages > 0 ? ((sentMessages / totalMessages) * 100).toFixed(2) : 0
      };

      res.json({
        success: true,
        data: stats
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error fetching message statistics',
        error: error.message
      });
    }
  });

  // Test SMS functionality
  testSMS = asyncHandler(async (req, res) => {
    try {
      const { phoneNumber, testType = 'basic' } = req.body;

      if (!phoneNumber) {
        return res.status(400).json({
          success: false,
          message: 'Phone number is required for testing'
        });
      }

      let message = '';
      let messageType = 'manual';

      switch (testType) {
        case 'basic':
          message = 'Test message from Hydroponic System. SMS functionality is working correctly.';
          break;
        case 'alert':
          message = 'TEST ALERT: This is a test alert from your hydroponic system.';
          messageType = 'alert';
          break;
        case 'menu':
          await smsService.sendMenuOptions(phoneNumber);
          return res.json({
            success: true,
            message: 'Menu options sent successfully'
          });
        default:
          message = 'Test message from Hydroponic System.';
      }

      const result = await smsService.sendSMS(phoneNumber, message, messageType);

      res.json({
        success: true,
        message: 'Test SMS sent successfully',
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error sending test SMS',
        error: error.message
      });
    }
  });

  // Get users with phone numbers for SMS
  getEligibleUsers = asyncHandler(async (req, res) => {
    try {
      const users = await User.find({
        phoneNumber: { $exists: true, $ne: null }
      }).select('username displayName phoneNumber role permissions');

      res.json({
        success: true,
        data: users
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error fetching eligible users',
        error: error.message
      });
    }
  });

  // Resend failed messages
  resendFailedMessages = asyncHandler(async (req, res) => {
    try {
      const { messageIds } = req.body;

      if (!messageIds || !Array.isArray(messageIds)) {
        return res.status(400).json({
          success: false,
          message: 'Message IDs array is required'
        });
      }

      const failedMessages = await SmsMessage.find({
        _id: { $in: messageIds },
        status: 'failed'
      });

      let resentCount = 0;

      for (const message of failedMessages) {
        try {
          await smsService.sendSMS(
            message.phoneNumber,
            message.message,
            message.messageType,
            message.relatedData
          );
          resentCount++;
        } catch (error) {
          console.error(`[SMS Controller] Failed to resend message ${message._id}:`, error);
        }
      }

      res.json({
        success: true,
        message: `${resentCount} messages queued for resending`,
        data: { resentCount, totalRequested: messageIds.length }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error resending failed messages',
        error: error.message
      });
    }
  });

  // Get pending messages for ESP32
  getPendingMessages = asyncHandler(async (req, res) => {
    try {
      const { deviceId } = req.query;
      
      if (!deviceId) {
        return res.status(400).json({
          success: false,
          message: 'Device ID is required'
        });
      }

      // Register/update device
      smsService.registerDevice(deviceId, {
        type: 'ESP32_SMS',
        capabilities: ['sms_send', 'sms_receive'],
        lastSeen: new Date()
      });

      const result = await smsService.getPendingMessages(deviceId);
      
      // Ensure consistent response structure
      res.json({
        success: true,
        data: {
          hasPendingMessages: result.hasPendingMessages || false,
          messages: result.messages || []
        }
      });
    } catch (error) {
      console.error('[SMS Controller] Error fetching pending messages:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching pending messages',
        error: error.message
      });
    }
  });

  // Acknowledge message receipt
  acknowledgeMessage = asyncHandler(async (req, res) => {
    try {
      const { messageId, status = 'received' } = req.body;

      if (!messageId) {
        return res.status(400).json({
          success: false,
          message: 'Message ID is required'
        });
      }

      const result = await smsService.acknowledgeMessage(messageId, status);
      
      if (result) {
        res.json({
          success: true,
          message: 'Message acknowledged successfully'
        });
      } else {
        res.status(404).json({
          success: false,
          message: 'Message not found'
        });
      }
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error acknowledging message',
        error: error.message
      });
    }
  });

  // Update delivery status from ESP32
  updateDeliveryStatus = asyncHandler(async (req, res) => {
    try {
      const { messageId, status, success, deviceId } = req.body;

      if (!messageId || status === undefined || success === undefined) {
        return res.status(400).json({
          success: false,
          message: 'Message ID, status, and success flag are required'
        });
      }

      // Update device status if provided
      if (deviceId) {
        smsService.updateDeviceStatus(deviceId, { 
          lastActivity: 'sms_delivery',
          lastMessage: status 
        });
      }

      const result = await smsService.updateDeliveryStatus(messageId, status, success);
      
      if (result) {
        res.json({
          success: true,
          message: 'Delivery status updated successfully'
        });
      } else {
        res.status(404).json({
          success: false,
          message: 'Message not found'
        });
      }
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error updating delivery status',
        error: error.message
      });
    }
  });

  // Get connected ESP32 devices
  getConnectedDevices = asyncHandler(async (req, res) => {
    try {
      const devices = smsService.getConnectedDevices();
      
      res.json({
        success: true,
        data: {
          devices,
          count: devices.length,
          onlineCount: devices.filter(d => d.isOnline).length
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error fetching connected devices',
        error: error.message
      });
    }
  });

  // Delete individual SMS message
  deleteSmsMessage = asyncHandler(async (req, res) => {
    try {
      const { messageId } = req.params;

      const message = await SmsMessage.findById(messageId);
      if (!message) {
        return res.status(404).json({
          success: false,
          message: 'SMS message not found'
        });
      }

      await SmsMessage.findByIdAndDelete(messageId);

      res.json({
        success: true,
        message: 'SMS message deleted successfully'
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error deleting SMS message',
        error: error.message
      });
    }
  });

  // Clear all SMS history
  clearAllSmsHistory = asyncHandler(async (req, res) => {
    try {
      const result = await SmsMessage.deleteMany({});

      res.json({
        success: true,
        message: `${result.deletedCount} SMS messages cleared successfully`,
        data: { deletedCount: result.deletedCount }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error clearing SMS history',
        error: error.message
      });
    }
  });

  // Check user SMS permissions by phone number
  checkUserSMSPermissions = asyncHandler(async (req, res) => {
    try {
      const { phoneNumber } = req.params;
      
      if (!phoneNumber) {
        return res.status(400).json({
          success: false,
          message: 'Phone number is required'
        });
      }

      const user = await User.findOne({ phoneNumber }).select('displayName username role permissions');
      
      if (!user) {
        return res.json({
          success: true,
          data: {
            hasPermissions: false,
            reason: 'User not found'
          }
        });
      }

      const hasPermissions = {
        canReceiveAlerts: user.permissions?.canReceiveAlerts || false,
        canReceiveRuleNotifications: user.permissions?.canReceiveRuleNotifications || false,
        canReplyToSMS: user.permissions?.canReplyToSMS || false
      };

      res.json({
        success: true,
        data: {
          user: {
            displayName: user.displayName,
            username: user.username,
            role: user.role
          },
          permissions: hasPermissions,
          hasPermissions: Object.values(hasPermissions).some(perm => perm === true)
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error checking user SMS permissions',
        error: error.message
      });
    }
  });
}

module.exports = new SmsController();
