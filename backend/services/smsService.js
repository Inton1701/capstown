const SmsMessage = require('../models/SmsMessage');
const SmsSettings = require('../models/SmsSettings');
const User = require('../models/User');
const { Sensor } = require('../models/Sensor');
const { Actuator } = require('../models/Actuator');
const Rule = require('../models/Rule');
const Plant = require('../models/Plant');
const axios = require('axios');

class SmsService {
  constructor() {
    this.messageQueue = [];
    this.isProcessing = false;
    this.lastMessageCheck = new Date();
    this.connectedDevices = new Map();
    this.startMessageMonitor();
  }

  // Initialize SMS settings with default values
  async initializeSettings() {
    try {
      let settings = await SmsSettings.findOne();
      if (!settings) {
        settings = await SmsSettings.create({
          isActive: true,
          alertsEnabled: true,
          ruleNotificationsEnabled: true,
          userRepliesEnabled: true
        });
      }
      return settings;
    } catch (error) {
      console.error('[SMS Service] Error initializing settings:', error);
      throw error;
    }
  }

  // Send SMS message with timestamp and queue for ESP32 delivery
  async sendSMS(phoneNumber, message, messageType = 'manual', relatedData = {}) {
    try {
      const settings = await this.getSettings();
      if (!settings.isActive) {
        throw new Error('SMS service is disabled');
      }

      const cleanPhone = this.cleanPhoneNumber(phoneNumber);
      if (!this.isValidPhoneNumber(cleanPhone)) {
        throw new Error(`Invalid phone number: ${phoneNumber}`);
      }

      const messageWithTimestamp = this.addTimestampToMessage(message);
      const cleanMessage = this.cleanMessageText(messageWithTimestamp);
      
      if (!cleanMessage) {
        throw new Error('Message is empty after cleaning');
      }

      const smsMessage = new SmsMessage({
        messageId: SmsMessage.generateMessageId(),
        phoneNumber: cleanPhone,
        message: cleanMessage,
        direction: 'outgoing',
        messageType,
        status: 'queued',
        relatedData,
        attempts: 0,
        maxAttempts: 3,
        nextRetry: new Date(Date.now() + 5 * 60 * 1000)
      });

      await smsMessage.save();
      
      return {
        messageId: smsMessage.messageId,
        phoneNumber: cleanPhone,
        message: cleanMessage,
        status: 'queued'
      };
    } catch (error) {
      console.error('[SMS Service] Error sending SMS:', error);
      throw error;
    }
  }

  // Add timestamp to message in mm/dd/yy hh:mm AM/PM format
addTimestampToMessage(message) {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const year = String(now.getFullYear()).slice(-2);
  
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  
  hours = hours % 12;
  hours = hours ? hours : 12;
  const formattedHours = String(hours).padStart(2, '0');
  
  const timestamp = `${month}/${day}/${year} ${formattedHours}:${minutes} ${ampm}`;
  
  // Format with proper spacing and line break
  return `${timestamp}\n${message}`;
}


  // Start monitoring for stuck messages every 5 minutes
  startMessageMonitor() {
    setInterval(async () => {
      try {
        await this.checkAndReprocessPendingMessages();
      } catch (error) {
        console.error('[SMS Service] Error in message monitor:', error);
      }
    }, 5 * 60 * 1000);
  }

  // Check and requeue stuck messages after 30 minutes
  async checkAndReprocessPendingMessages() {
    try {
      const now = new Date();
      const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1000);

      const stuckProcessingMessages = await SmsMessage.find({
        status: 'processing',
        direction: 'outgoing',
        lastAttempt: { $lt: thirtyMinutesAgo },
        attempts: { $lt: 3 }
      });

      const failedRetryableMessages = await SmsMessage.find({
        status: 'failed',
        direction: 'outgoing',
        nextRetry: { $lte: now },
        attempts: { $lt: 3 }
      });

      const stuckQueuedMessages = await SmsMessage.find({
        status: 'queued',
        direction: 'outgoing',
        createdAt: { $lt: thirtyMinutesAgo },
        attempts: { $lt: 3 }
      });

      const allStuckMessages = [
        ...stuckProcessingMessages,
        ...failedRetryableMessages,
        ...stuckQueuedMessages
      ];

      if (allStuckMessages.length === 0) return;

      console.log(`[SMS Service] Reprocessing ${allStuckMessages.length} stuck messages`);

      for (const message of allStuckMessages) {
        await this.reprocessMessage(message);
      }
    } catch (error) {
      console.error('[SMS Service] Error checking pending messages:', error);
    }
  }

  // Reprocess a stuck message with exponential backoff
  async reprocessMessage(message) {
    try {
      const now = new Date();
      const attemptNumber = (message.attempts || 0) + 1;
      const retryDelays = [10, 30, 60];
      const nextRetryMinutes = retryDelays[attemptNumber - 1] || 60;
      const nextRetry = new Date(now.getTime() + nextRetryMinutes * 60 * 1000);

      if (attemptNumber >= 3) {
        await SmsMessage.findByIdAndUpdate(message._id, {
          status: 'permanently_failed',
          lastAttempt: now,
          attempts: attemptNumber,
          errorMessage: `Max retry attempts (${attemptNumber}) exceeded`
        });
        return;
      }

      await SmsMessage.findByIdAndUpdate(message._id, {
        status: 'queued',
        lastAttempt: now,
        attempts: attemptNumber,
        nextRetry: nextRetry,
        errorMessage: `Retry attempt ${attemptNumber} - Previous status: ${message.status}`
      });
    } catch (error) {
      console.error(`[SMS Service] Error reprocessing message ${message.messageId}:`, error);
    }
  }

  // Get statistics about stuck messages
  async getStuckMessageStats() {
    try {
      const now = new Date();
      const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1000);
      
      const stats = await SmsMessage.aggregate([
        {
          $match: {
            direction: 'outgoing',
            createdAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) }
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            oldestMessage: { $min: '$createdAt' }
          }
        }
      ]);

      const stuckProcessing = await SmsMessage.countDocuments({
        status: 'processing',
        direction: 'outgoing',
        lastAttempt: { $lt: thirtyMinutesAgo }
      });

      const stuckQueued = await SmsMessage.countDocuments({
        status: 'queued',
        direction: 'outgoing',
        createdAt: { $lt: thirtyMinutesAgo }
      });

      const pendingRetries = await SmsMessage.countDocuments({
        status: 'failed',
        direction: 'outgoing',
        nextRetry: { $lte: now },
        attempts: { $lt: 3 }
      });

      return {
        statusBreakdown: stats,
        stuckMessages: {
          processing: stuckProcessing,
          queued: stuckQueued,
          pendingRetries: pendingRetries,
          total: stuckProcessing + stuckQueued + pendingRetries
        },
        lastChecked: now
      };
    } catch (error) {
      console.error('[SMS Service] Error getting stuck message stats:', error);
      return null;
    }
  }

  // Force reprocess specific message by ID
  async forceReprocessMessage(messageId) {
    try {
      const message = await SmsMessage.findOne({ messageId });
      if (!message) {
        throw new Error(`Message not found: ${messageId}`);
      }
      await this.reprocessMessage(message);
      return true;
    } catch (error) {
      console.error(`[SMS Service] Error force reprocessing message ${messageId}:`, error);
      throw error;
    }
  }

  // Manually trigger stuck message check
  async triggerStuckMessageCheck() {
    await this.checkAndReprocessPendingMessages();
    return await this.getStuckMessageStats();
  }

  // Handle incoming SMS from users
  async handleIncomingSMS(phoneNumber, message, messageId) {
    try {
      const cleanNumber = this.cleanPhoneNumber(phoneNumber);
      const user = await User.findOne({ phoneNumber: cleanNumber });
      
      await SmsMessage.create({
        messageId: messageId || SmsMessage.generateMessageId(),
        phoneNumber: cleanNumber,
        message: message.trim(),
        direction: 'incoming',
        messageType: 'user_query',
        status: 'received',
        userId: user ? user._id : null
      });

      await SmsSettings.findOneAndUpdate(
        {},
        { 'simStatus.lastReceived': new Date() },
        { upsert: true }
      );

      const settings = await this.getSettings();
      if (!settings.userRepliesEnabled) return;

      if (!user) {
        await this.sendSMS(cleanNumber, 
          'Unauthorized access. Only registered users can interact with this system.',
          'system_response'
        );
        return;
      }

      if (!user.permissions?.canReplyToSMS) {
        await this.sendSMS(cleanNumber, 
          'You do not have permission to send SMS commands. Contact your administrator.',
          'system_response'
        );
        return;
      }

      await this.processUserQuery(cleanNumber, message.trim(), user);
    } catch (error) {
      console.error('[SMS Service] Error handling incoming SMS:', error);
      try {
        await this.sendSMS(phoneNumber, 
          'System error processing your message. Please try again later.',
          'system_response'
        );
      } catch (replyError) {
        console.error('[SMS Service] Failed to send error response:', replyError);
      }
    }
  }

  // Process user queries and menu selections
  async processUserQuery(phoneNumber, message, user) {
    try {
      const query = message.toLowerCase().trim();
      
      if (/^[1-4]$/.test(query)) {
        await this.handleMenuOption(phoneNumber, parseInt(query), user);
      } else {
        await this.sendMenuOptions(phoneNumber);
      }
    } catch (error) {
      console.error('[SMS Service] Error processing user query:', error);
      await this.sendSMS(phoneNumber, 
        'Sorry, there was an error processing your request. Please try again.',
        'system_response'
      );
    }
  }

  // Send menu options to user
async sendMenuOptions(phoneNumber) {
  const menuMessage = `Menu:\n1. Sensor Status\n2. Actuator Status\n3. Active Rules\n4. Plant Status\n\nReply 1-4 for info.`;
  return await this.sendSMS(phoneNumber, menuMessage, 'system_response');
}

  // Handle user menu option selection
  async handleMenuOption(phoneNumber, option, user) {
    try {
      let responseMessage = '';

      switch (option) {
        case 1:
          responseMessage = await this.getCurrentSensorStatus();
          break;
        case 2:
          responseMessage = await this.getCurrentActuatorStatus();
          break;
        case 3:
          responseMessage = await this.getActiveRules();
          break;
        case 4:
          responseMessage = await this.getPlantStatus();
          break;
        default:
          responseMessage = 'Invalid option. Please choose 1-4.';
      }

      await this.sendSMS(phoneNumber, responseMessage, 'system_response');
      
      setTimeout(async () => {
        await this.sendMenuOptions(phoneNumber);
      }, 2000);
    } catch (error) {
      console.error('[SMS Service] Error handling menu option:', error);
      await this.sendSMS(phoneNumber, 
        'Error retrieving information. Please try again.',
        'system_response'
      );
    }
  }

  // Get current sensor status with readings and status
async getCurrentSensorStatus() {
  try {
    const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
    
    if (!latestReading || !latestReading.readings) {
      return 'No sensor data available.';
    }

    const readings = latestReading.readings;
    let status = 'Sensors:\n';

    if (readings.ph) {
      const phStatus = readings.ph.status === 'critical' ? 'CRITICAL' : 
                      readings.ph.status === 'warning' ? 'WARNING' : 'OPTIMAL';
      status += `pH: ${parseFloat(readings.ph.value).toFixed(2)} (${phStatus})\n`;
    }
    
    if (readings.ec) {
      const ecStatus = readings.ec.status === 'critical' ? 'CRITICAL' : 
                      readings.ec.status === 'warning' ? 'WARNING' : 'OPTIMAL';
      status += `EC: ${parseFloat(readings.ec.value).toFixed(2)} mS/cm (${ecStatus})\n`;
    }
    
    if (readings.waterTemp) {
      const tempStatus = readings.waterTemp.status === 'critical' ? 'CRITICAL' : 
                        readings.waterTemp.status === 'warning' ? 'WARNING' : 'OPTIMAL';
      status += `Water: ${parseFloat(readings.waterTemp.value).toFixed(2)}C (${tempStatus})\n`;
    }
    
    if (readings.airTemp) {
      const airStatus = readings.airTemp.status === 'critical' ? 'CRITICAL' : 
                       readings.airTemp.status === 'warning' ? 'WARNING' : 'OPTIMAL';
      status += `Air: ${parseFloat(readings.airTemp.value).toFixed(2)}C (${airStatus})\n`;
    }
    
    if (readings.humidity) {
      const humStatus = readings.humidity.status === 'critical' ? 'CRITICAL' : 
                       readings.humidity.status === 'warning' ? 'WARNING' : 'OPTIMAL';
      status += `Humid: ${parseFloat(readings.humidity.value).toFixed(2)}% (${humStatus})\n`;
    }
    
    if (readings.waterLevel) {
      const percentage = readings.waterLevel.percentage || readings.waterLevel.value;
      const levelStatus = readings.waterLevel.status === 'critical' ? 'CRITICAL' : 
                         readings.waterLevel.status === 'warning' ? 'WARNING' : 'OPTIMAL';
      status += `Level: ${parseFloat(percentage).toFixed(2)}% (${levelStatus})`;
    }

    return status.trim();
  } catch (error) {
    console.error('[SMS Service] Error getting sensor status:', error);
    return 'Error retrieving sensor data.';
  }
}
  // Get current actuator status and enabled state
async getCurrentActuatorStatus() {
  try {
    const actuators = await Actuator.find({}).select('name status mode enabled type').lean();
    
    if (!actuators || actuators.length === 0) {
      return 'No actuators found.';
    }

    let status = 'Actuators:\n';
    
    actuators.forEach(actuator => {
      const statusText = actuator.status === 'active' ? 'ON' : 
                        actuator.status === 'idle' ? 'OFF' : 
                        actuator.status === 'paused' ? 'OFF' : 'ERROR';
      const enabledText = actuator.enabled ? '' : ' (DISABLED)';
      
      // Clean and shorten actuator names
      let displayName = actuator.name
        .replace(/\s*Pump\s*/gi, '')
        .replace(/\s*Fertilizer\s*/gi, 'Fert')
        .replace(/\s*fertilizer\s*/gi, 'Fert')
        .trim();
      
      status += `${displayName}: ${statusText}${enabledText}\n`;
    });

    return status.trim();
  } catch (error) {
    console.error('[SMS Service] Error getting actuator status:', error);
    return 'Error retrieving actuator data.';
  }
}
  // Get active and disabled rules with current status
async getActiveRules() {
  try {
    const rules = await Rule.find({}).select('name enabled currentlyActive').lean();
    
    if (!rules || rules.length === 0) {
      return 'No rules configured.';
    }

    let status = 'Rules:\n';
    
    const enabledRules = rules.filter(rule => rule.enabled);
    const disabledRules = rules.filter(rule => !rule.enabled);

    if (enabledRules.length > 0) {
      status += 'ENABLED:\n';
      enabledRules.forEach(rule => {
        const activeStatus = rule.currentlyActive ? 'ON' : 'OFF';
        
        // Clean and shorten rule names
        let displayName = rule.name
          .replace(/\s*Fertilizer\s*/gi, 'Fert')
          .replace(/\s*fertilizer\s*/gi, 'Fert')
          .trim();
          
        status += `- ${displayName} (${activeStatus})\n`;
      });
    }

    if (disabledRules.length > 0) {
      status += 'DISABLED:\n';
      disabledRules.forEach(rule => {
        // Clean and shorten rule names
        let displayName = rule.name
          .replace(/\s*Fertilizer\s*/gi, 'Fert')
          .replace(/\s*fertilizer\s*/gi, 'Fert')
          .trim();
          
        status += `- ${displayName} (OFF)\n`;
      });
    }

    return status.trim();
  } catch (error) {
    console.error('[SMS Service] Error getting rules status:', error);
    return 'Error retrieving rules data.';
  }
}
  // Get plant growth stage and tracking status
async getPlantStatus() {
  try {
    const plant = await Plant.findOne().sort({ lastChecked: -1 });
    
    if (!plant) {
      return 'No plant data available.';
    }

    let status = 'Plant:\n';
    
    if (plant.growthStage) {
      status += `Stage: ${plant.growthStage.name}\n`;
    }
    
    if (plant.metrics && plant.metrics.age !== undefined) {
      status += `Age: ${plant.metrics.age} days\n`;
    }

    if (plant.growthTracking && plant.growthTracking.isActive) {
      status += `Tracking: ACTIVE\n`;
      if (plant.growthTracking.currentDay) {
        status += `Day: ${plant.growthTracking.currentDay}`;
      }
    } else {
      status += 'Tracking: INACTIVE';
    }

    return status.trim();
  } catch (error) {
    console.error('[SMS Service] Error getting plant status:', error);
    return 'Error retrieving plant data.';
  }
}


  // Get queued messages for ESP32 device to send
  async getPendingMessages(deviceId) {
    try {
      const pendingMessages = await SmsMessage.find({
        status: 'queued',
        direction: 'outgoing'
      }).sort({ createdAt: 1 }).limit(5);

      if (pendingMessages.length === 0) {
        return {
          hasPendingMessages: false,
          messages: []
        };
      }

      const messageIds = pendingMessages.map(msg => msg._id);
      await SmsMessage.updateMany(
        { _id: { $in: messageIds } },
        { 
          status: 'processing', 
          lastAttempt: new Date(),
          deviceId: deviceId
        }
      );

      const formattedMessages = pendingMessages.map(msg => ({
        messageId: msg.messageId,
        phoneNumber: msg.phoneNumber,
        message: msg.message,
        messageType: msg.messageType || 'manual'
      }));

      return {
        hasPendingMessages: true,
        messages: formattedMessages
      };
    } catch (error) {
      console.error('[SMS Service] Error getting pending messages:', error);
      return {
        hasPendingMessages: false,
        messages: []
      };
    }
  }

  // Acknowledge message received by ESP32
  async acknowledgeMessage(messageId, status = 'received') {
    try {
      const message = await SmsMessage.findOne({ messageId });
      if (!message) return false;

      message.status = 'processing';
      message.lastAttempt = new Date();
      await message.save();
      return true;
    } catch (error) {
      console.error('[SMS Service] Error acknowledging message:', error);
      return false;
    }
  }

  // Update message delivery status from ESP32
  async updateDeliveryStatus(messageId, status, success) {
    try {
      const message = await SmsMessage.findOne({ messageId });
      if (!message) return false;

      message.status = success ? 'sent' : 'failed';
      message.lastAttempt = new Date();
      
      if (success) {
        message.deliveredAt = new Date();
      } else {
        message.attempts = (message.attempts || 0) + 1;
        message.errorMessage = `ESP32 delivery failed: ${status}`;
      }

      await message.save();
      return true;
    } catch (error) {
      console.error('[SMS Service] Error updating delivery status:', error);
      return false;
    }
  }

  // Convert pending messages to queued status
  async fixPendingMessages() {
    try {
      const result = await SmsMessage.updateMany(
        { 
          status: 'pending',
          direction: 'outgoing',
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
        },
        { 
          status: 'queued',
          lastAttempt: new Date()
        }
      );
      return result.modifiedCount;
    } catch (error) {
      console.error('[SMS Service] Error fixing pending messages:', error);
      return 0;
    }
  }

  // Send sensor alert SMS to all authorized users
  async sendSensorAlert(sensorType, value, status, alertLevel) {
    try {
      const settings = await this.getSettings();
      if (!settings.isActive || !settings.alertsEnabled) return;

      const users = await User.find({
        phoneNumber: { $exists: true, $ne: null },
        'permissions.canReceiveAlerts': true
      });

      if (users.length === 0) return;

      const validUsers = [];
      const invalidUsers = [];

      users.forEach((user) => {
        const originalPhone = user.phoneNumber || '';
        const cleanPhone = this.cleanPhoneNumber(originalPhone);
        const isValid = this.isValidPhoneNumber(cleanPhone);
        
        if (isValid) {
          validUsers.push(user);
        } else {
          invalidUsers.push({
            username: user.username,
            displayName: user.displayName,
            originalPhone: originalPhone,
            cleanedPhone: cleanPhone
          });
        }
      });

      if (validUsers.length === 0) return;

      const sensorNames = {
        ph: 'pH', ec: 'EC', waterTemp: 'Water Temp', waterLevel: 'Water Level',
        airTemp: 'Air Temp', humidity: 'Humidity', temperature: 'Air Temp',
        waterTemperature: 'Water Temp'
      };

      const units = {
        ph: '', ec: 'mS', waterTemp: 'C', waterLevel: '%',
        airTemp: 'C', humidity: '%', temperature: 'C', waterTemperature: 'C'
      };

      const sensorName = sensorNames[sensorType] || sensorType;
      const unit = units[sensorType] || '';
      const statusText = status === 'critical' ? 'CRITICAL' : 'WARNING';
      const cleanValue = parseFloat(value).toFixed(1);
      const message = `ALERT: ${sensorName} ${statusText} ${cleanValue}${unit}`;

      const promises = validUsers.map(async (user) => {
        try {
          return await this.sendSMS(user.phoneNumber, message, 'alert', {
            sensorType,
            alertLevel,
            value: cleanValue
          });
        } catch (userError) {
          return null;
        }
      });

      const results = await Promise.all(promises);
      const successful = results.filter(result => result !== null).length;
      
      return {
        sent: successful,
        total: validUsers.length,
        skipped: invalidUsers.length,
        invalidUsers: invalidUsers
      };
    } catch (error) {
      console.error('[SMS Service] Error sending sensor alert:', error);
      throw error;
    }
  }

  // Send rule notification SMS to all authorized users
async sendRuleNotification(rule, action, details = {}) {
  try {
    const settings = await this.getSettings();
    if (!settings.isActive || !settings.ruleNotificationsEnabled) return;

    const users = await User.find({
      phoneNumber: { $exists: true, $ne: null },
      'permissions.canReceiveAlerts': true
    });

    if (users.length === 0) return;

    const validUsers = [];
    const invalidUsers = [];

    users.forEach((user) => {
      const originalPhone = user.phoneNumber || '';
      const cleanPhone = this.cleanPhoneNumber(originalPhone);
      const isValid = this.isValidPhoneNumber(cleanPhone);
      
      if (isValid) {
        validUsers.push(user);
      } else {
        invalidUsers.push({
          username: user.username,
          displayName: user.displayName,
          originalPhone: originalPhone,
          cleanedPhone: cleanPhone
        });
      }
    });

    if (validUsers.length === 0) return;

    // Get actuator name for the message
    let actuatorName = 'Unknown';
    if (details.actuatorName) {
      actuatorName = details.actuatorName;
    } else if (rule.actuatorId) {
      try {
        const { Actuator } = require('../models/Actuator');
        const actuator = await Actuator.findOne({ id: rule.actuatorId });
        if (actuator) {
          actuatorName = actuator.name;
        }
      } catch (error) {
        console.error('[SMS Service] Error fetching actuator name:', error);
      }
    }

    // Clean actuator name
    const cleanActuatorName = actuatorName
      .replace(/\s*Pump\s*/gi, '')
      .replace(/\s*Fertilizer\s*/gi, 'Fert')
      .replace(/\s*fertilizer\s*/gi, 'Fert')
      .trim();

    // Determine action status (ON/OFF)
    const actionStatus = action === 'activated' || action === 'rule_activated' ? 'ON' : 'OFF';
    
    // Determine rule status text
    const ruleStatus = action === 'activated' || action === 'rule_activated' ? 'Activated' : 'Deactivated';
    
    // Build condition text from rule
    let conditionText = '';
    if (rule.trigger && rule.condition && rule.value !== undefined) {
      // Map trigger names to shorter versions
      const triggerMap = {
        'pH Level': 'pH',
        'EC Level': 'EC', 
        'Water Temperature': 'Water Temp',
        'Air Temperature': 'Air Temp',
        'Water Level': 'Water Level'
      };
      
      const triggerName = triggerMap[rule.trigger] || rule.trigger;
      
      // Map condition symbols to words
      const conditionMap = {
        '>': 'ABOVE',
        '<': 'BELOW', 
        '=': 'EQUALS'
      };
      
      const conditionWord = conditionMap[rule.condition] || rule.condition;
      
      // Add unit if needed
      let unit = '';
      if (rule.trigger === 'Water Temperature' || rule.trigger === 'Air Temperature') {
        unit = 'C';
      } else if (rule.trigger === 'EC Level') {
        unit = 'mS';
      } else if (rule.trigger === 'Water Level') {
        unit = '%';
      }
      
      conditionText = `${triggerName} ${conditionWord} ${rule.value}${unit}`;
    }
      
    // Format: Rule (Activated/Deactivated): Chiller (ON/OFF) Water Temperature ABOVE 30C
    const message = `Rule ${ruleStatus}: ${cleanActuatorName} (${actionStatus}) ${conditionText}`;

    const promises = validUsers.map(async (user) => {
      try {
        return await this.sendSMS(user.phoneNumber, message, 'rule_notification', {
          ruleId: rule._id,
          action,
          actuatorName: cleanActuatorName,
          condition: conditionText
        });
      } catch (userError) {
        return null;
      }
    });

    const results = await Promise.all(promises);
    const successful = results.filter(result => result !== null).length;
    
    return {
      sent: successful,
      total: validUsers.length,
      skipped: invalidUsers.length,
      invalidUsers: invalidUsers
    };
  } catch (error) {
    console.error('[SMS Service] Error sending rule notification:', error);
    throw error;
  }
}

  // Update SIM card status from ESP32
  async updateSimStatus(signalStrength, networkStatus) {
    try {
      await SmsSettings.findOneAndUpdate(
        {},
        {
          'simStatus.signalStrength': signalStrength,
          'simStatus.networkStatus': networkStatus,
          'simStatus.lastUpdate': new Date()
        },
        { upsert: true }
      );
    } catch (error) {
      console.error('[SMS Service] Error updating SIM status:', error);
    }
  }

  // Register ESP32 device connection
  registerDevice(deviceId, deviceInfo) {
    this.connectedDevices.set(deviceId, {
      ...deviceInfo,
      lastSeen: new Date(),
      connected: true
    });
  }

  // Update ESP32 device status
  updateDeviceStatus(deviceId, status) {
    if (this.connectedDevices.has(deviceId)) {
      const device = this.connectedDevices.get(deviceId);
      device.lastSeen = new Date();
      device.status = status;
      this.connectedDevices.set(deviceId, device);
    }
  }

  // Get all connected ESP32 devices
  getConnectedDevices() {
    const devices = [];
    for (const [deviceId, deviceInfo] of this.connectedDevices.entries()) {
      devices.push({
        deviceId,
        ...deviceInfo,
        isOnline: (new Date() - deviceInfo.lastSeen) < 120000
      });
    }
    return devices;
  }

  // Get SMS service settings
  async getSettings() {
    try {
      let settings = await SmsSettings.findOne();
      if (!settings) {
        settings = await this.initializeSettings();
      }
      return settings;
    } catch (error) {
      console.error('[SMS Service] Error getting settings:', error);
      throw error;
    }
  }

  // Clean and format phone number to international format
  cleanPhoneNumber(phoneNumber) {
    if (!phoneNumber || typeof phoneNumber !== 'string') return '';

    let cleaned = phoneNumber.replace(/[^\d+]/g, '');
    if (!cleaned) return '';
    
    if (cleaned.startsWith('+63')) {
      return cleaned;
    } else if (cleaned.startsWith('63') && cleaned.length >= 12) {
      return '+' + cleaned;
    } else if (cleaned.startsWith('09') && cleaned.length === 11) {
      return '+63' + cleaned.substring(1);
    } else if (cleaned.startsWith('9') && cleaned.length === 10) {
      return '+63' + cleaned;
    } else if (cleaned.match(/^\d{10,11}$/)) {
      return '+63' + cleaned;
    }
    
    return cleaned;
  }

  // Validate phone number format
  isValidPhoneNumber(phoneNumber) {
    if (!phoneNumber || typeof phoneNumber !== 'string') return false;

    const phoneRegex = /^\+\d{1,3}\d{6,14}$/;
    const philippineRegex = /^\+63[9]\d{9}$/;
    
    return phoneRegex.test(phoneNumber) || philippineRegex.test(phoneNumber);
  }

  // Get message history with filters and pagination
  async getMessageHistory(limit = 50, offset = 0, filters = {}) {
    try {
      const query = {};
      
      if (filters.phoneNumber) query.phoneNumber = filters.phoneNumber;
      if (filters.direction) query.direction = filters.direction;
      if (filters.messageType) query.messageType = filters.messageType;

      const messages = await SmsMessage.find(query)
        .populate('userId', 'displayName username')
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(offset);

      const total = await SmsMessage.countDocuments(query);

      return {
        messages,
        total,
        hasMore: (offset + limit) < total
      };
    } catch (error) {
      console.error('[SMS Service] Error getting message history:', error);
      throw error;
    }
  }

  // Clean message text for SMS compatibility
cleanMessageText(message) {
  if (!message) return '';
  
  return message
    .replace(/[^\w\s.,!?():\n/-]/g, '') // Keep newlines, colons, forward slashes, and hyphens
    .replace(/[ \t]+/g, ' ') // Replace multiple spaces/tabs with single space (but preserve newlines)
    .replace(/[ \t]*\n[ \t]*/g, '\n') // Clean spaces around newlines
    .replace(/\n{3,}/g, '\n\n') // Limit consecutive newlines to max 2
    .trim()
    .substring(0, 160);
}

}

module.exports = new SmsService();