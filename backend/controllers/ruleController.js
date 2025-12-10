const mongoose = require('mongoose');
const Rule = require('../models/Rule');
const ActuatorController = require('./ActuatorController');
const Reading = require('../models/Reading');
const { Sensor, SensorConfig } = require('../models/Sensor');
const NotificationController = require('./NotificationController');
const asyncHandler = require('express-async-handler');

class RuleController {
  // Get all rules
  async getAllRules() {
    try {
      return await Rule.find({}).sort({ priority: -1, createdAt: -1 });
    } catch (error) {
      console.error('[RuleController] Error fetching rules:', error);
      throw error;
    }
  }

  // Create a new rule
  async createRule(ruleData) {
    try {
      // Remove any duration-related fields if present
      const { durationEnabled, duration, ...cleanedRuleData } = ruleData;

      const rule = new Rule({
        name: cleanedRuleData.name || `${cleanedRuleData.trigger} ${cleanedRuleData.condition} ${cleanedRuleData.value}`,
        ...cleanedRuleData
      });

      await rule.save();
      return rule;
    } catch (error) {
      console.error('[RuleController] Error creating rule:', error);
      throw error;
    }
  }

  // Get a rule by ID
  async getRuleById(id) {
    try {
      // Validate ID format
      if (!mongoose.Types.ObjectId.isValid(id)) {
        console.error(`[RuleController] Invalid ObjectID format: ${id}`);
        throw new Error('Invalid rule ID format');
      }

      const rule = await Rule.findById(id);

      if (!rule) {
        console.error(`[RuleController] Rule not found with ID: ${id}`);
        throw new Error('Rule not found');
      }

      return rule;
    } catch (error) {
      console.error('[RuleController] Error fetching rule:', error);
      throw error;
    }
  }

  // Update a rule
  async updateRule(id, ruleData) {
    try {
      // First validate the ID is a valid ObjectID
      if (!mongoose.Types.ObjectId.isValid(id)) {
        console.error(`[RuleController] Invalid ObjectID format: ${id}`);
        throw new Error('Invalid rule ID format');
      }

      // Get the existing rule to check for actuator changes
      const existingRule = await Rule.findById(id);
      if (!existingRule) {
        console.error(`[RuleController] Rule not found with ID: ${id}`);
        throw new Error('Rule not found');
      }

      // Check if the actuator is being changed and if the rule is currently active
      if (ruleData.actuatorId &&
        existingRule.actuatorId !== ruleData.actuatorId &&
        existingRule.currentlyActive) {
        // Deactivate the current actuator first
        await this.deactivateCurrentActuator(existingRule);
      }

      // Now update the rule
      const rule = await Rule.findByIdAndUpdate(id, ruleData, { new: true });

      return rule;
    } catch (error) {
      console.error('[RuleController] Error updating rule:', error);
      throw error;
    }
  }

  // Helper method to deactivate the current actuator
async deactivateCurrentActuator(rule) {
  try {
    // Get the actuator - FIX: Use the correct method name
    let actuator;
    try {
      // Try to get actuator from the actuators status array
      const actuators = await ActuatorController.getActuatorsStatus();
      actuator = actuators.find(a => a.id === rule.actuatorId);
      
      // If not found in status array, try getting individual actuator
      if (!actuator) {
        const { Actuator } = require('../models/Actuator');
        const actuatorDoc = await Actuator.findOne({ id: rule.actuatorId }).lean();
        if (actuatorDoc) {
          actuator = actuatorDoc;
        }
      }
    } catch (getError) {
      console.error(`[RuleController] ❌ Error getting actuator for deactivation:`, getError);
      const { Actuator } = require('../models/Actuator');
      actuator = await Actuator.findOne({ id: rule.actuatorId }).lean();
    }

    if (!actuator) {
      console.error(`[RuleController] ❌ Could not find actuator with ID ${rule.actuatorId}`);
      return;
    }

    // Only attempt to restore actuator state if it's in rule mode and triggered by THIS rule
    if (actuator.mode === 'rule' &&
      actuator.triggeredByRule &&
      actuator.triggeredByRule.toString() === rule._id.toString()) {
      // Determine the mode to revert to
      const targetMode = actuator.previousMode || 'manual';

      const settings = {
        id: rule.actuatorId,
        status: 'idle', // Set actuator to idle
        mode: targetMode, // Restore to previous mode
        overrideMode: false,
        triggeredByRule: null
      };

      try {
        const updatedActuator = await ActuatorController.updateSettings(rule.actuatorId, settings);
      } catch (updateError) {
        console.error(`[RuleController] ❌ Failed to restore actuator:`, updateError);
      }
    }
  } catch (error) {
    console.error(`[RuleController] Error deactivating current actuator:`, error);
  }
}
  // Delete a rule
  async deleteRule(id) {
    try {
      // Validate ID format
      if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new Error('Invalid rule ID format');
      }

      // First, check if rule is active and deactivate it if needed
      const rule = await Rule.findById(id);
      if (!rule) {
        throw new Error('Rule not found');
      }

      // If rule is active, deactivate it first to release any associated actuator
      if (rule.currentlyActive) {
        await this.deactivateRule(rule);
      }

      // Delete the rule
      await Rule.findByIdAndDelete(id);
      return { success: true, message: 'Rule deleted successfully' };
    } catch (error) {
      console.error('[RuleController] Error deleting rule:', error);
      throw error;
    }
  }

  // Toggle rule status
  async toggleRuleStatus(id) {
    try {
      // Validate ObjectID format (this should be done in the route as well)
      if (!mongoose.Types.ObjectId.isValid(id)) {
        console.error(`[RuleController] Invalid ObjectID format: ${id}`);
        throw new Error('Invalid rule ID format');
      }

      // Find the rule with minimal projection
      const rule = await Rule.findById(id);

      // Check if rule exists
      if (!rule) {
        console.error(`[RuleController] Rule not found with ID: ${id}`);
        throw new Error('Rule not found');
      }

      // CRITICAL FIX: If disabling a rule, immediately clean up any actuators it controls
      if (rule.enabled && rule.actuatorId) {
        console.log(`[RuleController] Disabling rule ${rule.name} - checking for controlled actuators`);
        
        // Get the actuator to check if it's controlled by this rule
        try {
          const actuator = await ActuatorController.getActuatorStatus(rule.actuatorId);
          
          if (actuator && 
              actuator.mode === 'rule' && 
              actuator.triggeredByRule && 
              actuator.triggeredByRule.toString() === rule._id.toString()) {
            
            console.log(`[RuleController] 🔧 Actuator ${actuator.name} is controlled by this rule - restoring to manual mode`);
            
            // End any active activity log first
            if (actuator.status === 'active' && actuator.currentRun) {
              try {
                await ActuatorController.endActivityLog(actuator.id, null, null);
                console.log(`[RuleController] Ended activity log for ${actuator.name}`);
              } catch (logError) {
                console.warn(`[RuleController] Failed to end activity log:`, logError.message);
              }
            }
            
            // Restore actuator to manual mode
            const settings = {
              mode: actuator.previousMode || 'manual',
              status: 'idle',
              overrideMode: false,
              triggeredByRule: null,
              enabled: true
            };
            
            await ActuatorController.updateSettings(rule.actuatorId, settings);
            console.log(`[RuleController] ✅ Actuator ${actuator.name} restored to ${settings.mode} mode`);
          }
        } catch (actuatorError) {
          console.warn(`[RuleController] Could not check/update actuator for rule ${rule.name}:`, actuatorError.message);
          // Continue with rule disable even if actuator update fails
        }
      }

      // Toggle the status
      rule.enabled = !rule.enabled;

      // If disabling an active rule, deactivate it first
      if (!rule.enabled && rule.currentlyActive) {
        await this.deactivateRule(rule);

        // Force rule properties to be false/null after deactivation to ensure state consistency
        rule.currentlyActive = false;
        rule.activeSince = null;
      }

      // Save changes to the rule
      await rule.save();

      console.log(`[RuleController] Rule ${rule.name} ${rule.enabled ? 'enabled' : 'disabled'} successfully`);

      return rule;
    } catch (error) {
      console.error(`[RuleController] Error in toggleRuleStatus:`, error);
      throw error; // Re-throw to let the route handler deal with it
    }
  }

  // Check and apply rules
 async checkAndApplyRules() {
    try {
      const rules = await Rule.find({ enabled: true }).sort({ priority: -1 });
      const reading = await this.getLatestReading();
      if(rules.length > 0){

      }
      // Get all actuators currently in rule mode
      let actuatorsInRuleMode = {};
      try {
        const actuatorList = await ActuatorController.getActuatorsStatus();
        actuatorList.forEach(actuator => {
          if (actuator.mode === 'rule' && actuator.triggeredByRule) {
            actuatorsInRuleMode[actuator.id] = actuator;
          }
        });
      } catch (error) {
        console.error('[RuleController] Error fetching actuator status:', error);
      }

      // Process rules sequentially to maintain control flow
      for (const rule of rules) {
        // Skip rules on cooldown
        if (rule.cooldownUntil && new Date(rule.cooldownUntil) > new Date()) {
          continue;
        }

        // Skip fertilizer dispensing rules that haven't met minimum interval
        if (rule.action.includes('Release Fertilizer') && rule.minInterval) {
          const now = new Date();
          const lastTriggered = rule.lastTriggered ? new Date(rule.lastTriggered) : null;

          if (lastTriggered) {
            // Calculate elapsed time since last trigger in minutes
            const elapsedMinutes = (now - lastTriggered) / (1000 * 60);

            // Check if minimum interval has passed
            if (elapsedMinutes < rule.minInterval) {
              continue;
            }
          }
        }

        const shouldActivate = await this.evaluateRule(rule, reading);
        
        // **CRITICAL CHANGE**: More explicit state management
        if (shouldActivate && !rule.currentlyActive) {
 
          
          // If this actuator is already controlled by a different rule, deactivate that rule first
          const targetActuator = actuatorsInRuleMode[rule.actuatorId];
          if (targetActuator &&
            targetActuator.triggeredByRule &&
            targetActuator.triggeredByRule.toString() !== rule._id.toString()) {
            // Find the other rule
            const conflictingRule = await Rule.findById(targetActuator.triggeredByRule);

            if (conflictingRule) {
              console.log(`[RuleController] Deactivating conflicting rule: ${conflictingRule.name}`);
              await this.deactivateRule(conflictingRule);

              // Update actuators in rule mode tracking
              delete actuatorsInRuleMode[rule.actuatorId];
            }
          }

          // For fertilizer rules, always check the EC level is below threshold
          if (rule.action.includes('Release Fertilizer') && rule.checkEcLevel) {
            const ecKey = this.getSensorKey('EC Level');
            if (reading[ecKey] && reading[ecKey].value >= rule.maxEcLevel) {
              console.log(`[RuleController] Skipping fertilizer rule ${rule.name} - EC too high`);
              continue;
            }
          }

          // Now apply this rule
          await this.applyRule(rule);

          // Update tracking of actuators in rule mode
          actuatorsInRuleMode[rule.actuatorId] = {
            id: rule.actuatorId,
            mode: 'rule',
            triggeredByRule: rule._id
          };

        } else if (!shouldActivate && rule.currentlyActive) {
          // **ENHANCED LOGIC**: Only deactivate under specific conditions
          const shouldDeactivate = rule.action.includes('Release') || 
                                 (rule.untilConditionEnabled && rule.untilTrigger && rule.untilCondition);
          
          if (shouldDeactivate) {
            console.log(`[RuleController] Deactivating rule: ${rule.name} (reason: ${rule.action.includes('Release') ? 'Release action' : 'Until condition met'})`);
            await this.deactivateRule(rule);

            // Remove from actuators tracking
            if (actuatorsInRuleMode[rule.actuatorId] &&
              actuatorsInRuleMode[rule.actuatorId].triggeredByRule.toString() === rule._id.toString()) {
              delete actuatorsInRuleMode[rule.actuatorId];
            }
          } else {
            // **IMPORTANT**: For Turn On/Off rules without until conditions, 
            // explicitly keep them active and do NOT deactivate
            console.log(`[RuleController] Keeping rule active: ${rule.name} (Turn On/Off without until condition)`);
          }
        } else if (rule.currentlyActive) {
          // Rule is active and should stay active - no action needed
          console.log(`[RuleController] Rule ${rule.name} remains active`);
        }
      }
    } catch (error) {
      console.error('[RuleController] Error checking rules:', error);
    }
  }

  // Get the latest sensor reading from real-time websocket data
  async getLatestReading() {
    try {
      const { getLatestSensorData } = require('../services/websocket');
      const realtimeData = getLatestSensorData();
      
      if (realtimeData) {
        return realtimeData;
      }
      
      // Fallback to database if no real-time data available
      const latestSensor = await Sensor.findOne().sort({ timestamp: -1 });

      if (!latestSensor) {
        return null;
      }

      // Extract only the actual readings (no metadata)
      return latestSensor.readings;
    } catch (error) {
      console.error('[RuleController] Error fetching latest reading:', error);
      return null;
    }
  }

  
  // Evaluate a specific rule against a reading
  async evaluateRule(rule, reading) {
    try {
      // Skip evaluation if rule is not enabled
      if (!rule.enabled) {
        return false;
      }
      
      // Get the sensor reading value based on the trigger type
      const triggerKey = this.getSensorKey(rule.trigger);
      if (!triggerKey || !reading[triggerKey]) {
        return false;
      }
      
      const sensorValue = reading[triggerKey].value;
      
      // Check for sensor error condition (like -127 for temperature)
      if (sensorValue === -127) {
        return false;
      }
      
      // Compare based on condition
      let conditionMet = false;
      switch (rule.condition) {
        case '<':
          conditionMet = sensorValue < rule.value;
          break;
        case '>':
          conditionMet = sensorValue > rule.value;
          break;
        case '=':
          // Use a small epsilon for floating point equality
          conditionMet = Math.abs(sensorValue - rule.value) < 0.1;
          break;
      }
      
      // Check if the rule is currently active
      if (rule.currentlyActive) {
        // For active rules with until conditions, only check the until condition
        if (rule.untilConditionEnabled) {
          const untilKey = this.getSensorKey(rule.untilTrigger);
          if (!untilKey || !reading[untilKey]) {
            console.log(`[RuleController] Cannot evaluate until condition for rule ${rule.name} - sensor data missing`);
            return true; // Keep active if we can't evaluate until condition
          }
          
          const untilValue = reading[untilKey].value;
          
          // Check for sensor error condition (like -127 for temperature)
          if (untilValue === -127) {
            console.log(`[RuleController] Sensor error for until condition in rule ${rule.name} - keeping active`);
            return true; // Keep active if sensor error
          }
          
          // Evaluate until condition
          let untilConditionMet = false;
          switch (rule.untilCondition) {
            case '<':
              untilConditionMet = untilValue < rule.untilValue;
              break;
            case '>':
              untilConditionMet = untilValue > rule.untilValue;
              break;
            case '=':
              untilConditionMet = Math.abs(untilValue - rule.untilValue) < 0.1;
              break;
          }
          
          // Deactivate rule if until condition is met
          if (untilConditionMet) {
            console.log(`[RuleController] Until condition met for rule ${rule.name} - deactivating`);
            return false;
          }
          
          // Keep active - don't check original trigger condition once activated
          return true;
        } else {
          // **CRITICAL FIX**: For rules without until conditions
          if (rule.action.includes('Release')) {
            // Release actions are momentary - deactivate after trigger
            console.log(`[RuleController] Release action rule ${rule.name} - deactivating after trigger`);
            return false;
          } else {
            // **FIX**: For Turn On/Off actions without until condition, 
            // ALWAYS stay active - never re-evaluate trigger condition
            console.log(`[RuleController] Rule ${rule.name} staying active (Turn On/Off without until condition)`);
            return true;
          }
        }
      } else {
        // Rule is not active yet, activate if condition is met
        if (conditionMet) {
          console.log(`[RuleController] Rule ${rule.name} condition met - activating`);
        }
        return conditionMet;
      }
    } catch (error) {
      console.error(`[RuleController] Error evaluating rule ${rule.name}:`, error);
      return false;
    }
  }

  // Helper function to get sensor reading key based on trigger type
  getSensorKey(trigger) {
    const keyMap = {
      'pH Level': 'ph',
      'EC Level': 'ec',
      'Water Level': 'waterLevel',
      'Air Temperature': 'airTemp',
      'Water Temperature': 'waterTemp'
    };
    return keyMap[trigger];
  }

  
// Apply a rule's action
async applyRule(rule) {
  try {
    console.log(`[RuleController] Applying rule "${rule.name}" to actuator ${rule.actuatorId}`);

    // Get the actuator - FIX: Use the correct method name
    let actuator;
    try {
      // Try to get actuator from the actuators status array
      const actuators = await ActuatorController.getActuatorsStatus();
      actuator = actuators.find(a => a.id === rule.actuatorId);
      
      // If not found in status array, try getting individual actuator
      if (!actuator) {
        const { Actuator } = require('../models/Actuator');
        const actuatorDoc = await Actuator.findOne({ id: rule.actuatorId }).lean();
        if (actuatorDoc) {
          actuator = actuatorDoc;
        }
      }
    } catch (getError) {
      console.error(`[RuleController] ❌ Error getting actuator:`, getError);
      // Try direct database query as fallback
      const { Actuator } = require('../models/Actuator');
      actuator = await Actuator.findOne({ id: rule.actuatorId }).lean();
    }

    if (!actuator) {
      console.error(`[RuleController] ❌ Could not find actuator with ID ${rule.actuatorId}`);
      return;
    }

    // Determine the correct actuator status based on the rule action
    let newStatus = 'active'; // Default for "Turn On" actions
    if (rule.action.includes('Turn Off')) {
      newStatus = 'idle';
    } else if (rule.action.includes('Release')) {
      // For release actions, just trigger a release
      console.log(`[RuleController] Rule action is a release operation`);
    }

    // Create explicit settings object with all required fields
    const settings = {
      id: rule.actuatorId,
      status: newStatus,
      mode: 'rule',
      overrideMode: true,
      triggeredByRule: rule._id,
      enabled: true // Make sure actuator is enabled
    };

    // Store previous mode if overriding a non-rule mode
    if (actuator.mode !== 'rule') {
      settings.previousMode = actuator.mode || 'manual';
    } else if (!actuator.previousMode) {
      settings.previousMode = 'manual';
    }

    // Add solution amount for release actions
    if (rule.action.includes('Release')) {
      settings.solutionAmount = rule.solutionAmount || 0;
    }

    // For continuous operations (Turn On/Off), set indefinite duration
    if (rule.action.includes('Turn On') && !rule.action.includes('Release')) {
      settings.duration = 86400; // 24 hours (effectively indefinite)
    }

    try {
      const updatedActuator = await ActuatorController.updateSettings(rule.actuatorId, settings);

      if (!updatedActuator) {
        throw new Error('Actuator update returned null');
      }

      // Start activity log for rule-triggered action
      if (newStatus === 'active') {
        await ActuatorController.startActivityLog(rule.actuatorId, {
          description: `${actuator.name} activated by rule: ${rule.name}`,
          type: 'rule',
          triggeredBy: 'rule',
          duration: settings.duration,
          dispensingType: 'auto'
        });
      }

    } catch (updateError) {
      console.error(`[RuleController] ❌ Failed to update actuator:`, updateError);
      throw updateError;
    }

    // Update rule status only after successful actuator update
    rule.lastTriggered = new Date();
    rule.currentlyActive = true;
    rule.activeSince = new Date();
    await rule.save();

    // FIXED: Create notification for rule activation using correct method
    try {
      if (NotificationController && typeof NotificationController.createRuleNotification === 'function') {
        await NotificationController.createRuleNotification(rule, 'rule_activated', {
          actuatorName: actuator.name,
          actionPerformed: rule.action,
          triggerValue: rule.value,
          triggerCondition: `${rule.trigger} ${rule.condition} ${rule.value}`
        });
      }
    } catch (notificationError) {
      console.warn(`[RuleController] Failed to send rule activation notification:`, notificationError.message);
      // Continue execution - notification failure shouldn't stop rule application
    }
  } catch (error) {
    console.error(`[RuleController] Error applying rule ${rule._id}:`, error);
  }
}



 // Deactivate a rule
async deactivateRule(rule) {
  try {
    // Get the actuator - FIX: Use the correct method name
    let actuator;
    try {
      // Try to get actuator from the actuators status array
      const actuators = await ActuatorController.getActuatorsStatus();
      actuator = actuators.find(a => a.id === rule.actuatorId);
      
      // If not found in status array, try getting individual actuator
      if (!actuator) {
        const { Actuator } = require('../models/Actuator');
        const actuatorDoc = await Actuator.findOne({ id: rule.actuatorId }).lean();
        if (actuatorDoc) {
          actuator = actuatorDoc;
        }
      }
    } catch (getError) {
      console.error(`[RuleController] ❌ Error getting actuator for deactivation:`, getError);
      // Try direct database query as fallback
      const { Actuator } = require('../models/Actuator');
      actuator = await Actuator.findOne({ id: rule.actuatorId }).lean();
    }

    if (!actuator) {
      // Still mark the rule as inactive in the database even if actuator isn't found
      rule.currentlyActive = false;
      rule.activeSince = null;
      await rule.save();
      return;
    }

    // Only attempt to restore actuator state if it's in rule mode and triggered by THIS rule
    if (actuator.mode === 'rule' &&
      actuator.triggeredByRule &&
      actuator.triggeredByRule.toString() === rule._id.toString()) {
      
      // Calculate actual runtime duration
      let actualDuration = null;
      if (actuator.startTime) {
        actualDuration = Math.floor((Date.now() - new Date(actuator.startTime).getTime()) / 1000);
      }

      // End activity log before changing status
      if (actuator.status === 'active') {
        await ActuatorController.endActivityLog(rule.actuatorId, actualDuration, null, true);
      }

      // Determine the mode to revert to
      const targetMode = actuator.previousMode || 'manual';

      const settings = {
        id: rule.actuatorId,
        status: 'idle', // Set actuator to idle
        mode: targetMode, // Restore to previous mode
        overrideMode: false,
        triggeredByRule: null,
        actualDuration: actualDuration
      };

      try {
        const updatedActuator = await ActuatorController.updateSettings(rule.actuatorId, settings);
        console.log(`[RuleController] Actuator ${rule.actuatorId} restored to previous state`);
      } catch (updateError) {
        console.error(`[RuleController] ❌ Failed to restore actuator:`, updateError);
      }
    }

    // Update rule status
    rule.currentlyActive = false;
    rule.activeSince = null;
    await rule.save();

    // FIXED: Create notification for rule deactivation using correct method
    try {
      if (NotificationController && typeof NotificationController.createRuleNotification === 'function') {
        await NotificationController.createRuleNotification(rule, 'rule_deactivated', {
          reason: 'Condition no longer met',
          actuatorName: actuator ? actuator.name : 'Unknown',
          deactivatedAt: new Date()
        });
      } else {
        console.log(`[RuleController] Rule "${rule.name}" deactivated - notification system not available`);
      }
    } catch (notificationError) {
      console.warn(`[RuleController] Failed to send rule deactivation notification:`, notificationError.message);
      // Continue execution - notification failure shouldn't stop rule deactivation
    }
  } catch (error) {
    console.error(`[RuleController] Error deactivating rule ${rule._id}:`, error);
  }
}

  // API endpoint methods for routes

  // Get all rules
  getAllRulesApi = asyncHandler(async (req, res) => {
    const rules = await this.getAllRules();
    res.json({ success: true, data: rules });
  });

  // Create a new rule
  createRuleApi = asyncHandler(async (req, res) => {
    const rule = await this.createRule(req.body);
    res.status(201).json({ success: true, data: rule });
  });

  // Get a rule by ID
  getRuleByIdApi = asyncHandler(async (req, res) => {
    const rule = await this.getRuleById(req.params.id);
    res.json({ success: true, data: rule });
  });

  // Update a rule
  updateRuleApi = asyncHandler(async (req, res) => {
    const rule = await this.updateRule(req.params.id, req.body);
    res.json({ success: true, data: rule });
  });

  // Delete a rule
  deleteRuleApi = asyncHandler(async (req, res) => {
    const rule = await this.deleteRule(req.params.id);
    res.json({ success: true, data: rule });
  });

  // Force check all rules (for testing)
  checkAndApplyRulesApi = asyncHandler(async (req, res) => {
    await this.checkAndApplyRules();
    res.json({ success: true, message: 'Rules checked and applied' });
  });

  // Toggle rule status
  toggleRuleStatusApi = (req, res) => {
    try {
      const { id } = req.params;
      if (!id) {
        return res.status(400).json({
          success: false,
          message: 'Rule ID is required'
        });
      }

      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid rule ID format'
        });
      }

      this.toggleRuleStatus(id)
        .then(rule => {
          return res.status(200).json({
            success: true,
            message: `Rule ${rule.enabled ? 'enabled' : 'disabled'} successfully`,
            data: rule
          });
        })
        .catch(err => {
          const statusCode = err.message.includes('not found') ? 404 : 500;
          return res.status(statusCode).json({
            success: false,
            message: err.message || 'Server error occurred'
          });
        });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Internal server error'
      });
    }
  };

  // Update rule fields (for debugging)
  updateRuleFieldsApi = asyncHandler(async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid rule ID format' });
    }

    try {
      // Update only specific fields that are present
      const updateData = {};
      const allowedFields = ['currentlyActive', 'activeSince', 'lastTriggered', 'enabled'];

      allowedFields.forEach(field => {
        if (req.body[field] !== undefined) {
          updateData[field] = req.body[field];
        }
      });

      if (Object.keys(updateData).length === 0) {
        return res.status(400).json({
          success: false,
          message: 'No valid fields to update'
        });
      }

      const rule = await Rule.findByIdAndUpdate(
        req.params.id,
        updateData,
        { new: true, runValidators: true }
      );

      if (!rule) {
        return res.status(404).json({
          success: false,
          message: 'Rule not found'
        });
      }

      res.json({ success: true, data: rule });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  });
}

module.exports = new RuleController();