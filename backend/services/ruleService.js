const RuleController = require('../controllers/RuleController');
const ActuatorController = require('../controllers/ActuatorController');
const Rule = require('../models/Rule');
const { Actuator } = require('../models/Actuator');
const { broadcastActuatorUpdate } = require('./websocket');

class RuleService {
  constructor() {
    this.checkInterval = null;
    this.unauthorizedCheckInterval = null;
    this.CHECK_INTERVAL_MS = 5000; // Check rules every 5 seconds
    this.UNAUTHORIZED_CHECK_INTERVAL_MS = 10000; // Check for unauthorized activations every 10 seconds
    this.isRunning = false;
    this.lastUnauthorizedCheck = null;
    this.violationsFound = 0;
    this.violationsFixed = 0;
  }

  start() {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    // Start main rule checking
    this.checkInterval = setInterval(() => {
      this.checkRules();
    }, this.CHECK_INTERVAL_MS);

    // Start unauthorized activation monitoring
    this.unauthorizedCheckInterval = setInterval(() => {
      this.checkForUnauthorizedRuleActivations();
    }, this.UNAUTHORIZED_CHECK_INTERVAL_MS);

    // Run initial unauthorized check after a delay
    setTimeout(() => {
      this.checkForUnauthorizedRuleActivations();
    }, 3000);
  }

  async checkRules() {
    try {
      RuleController.fertilizerDispensingActive = ActuatorController.isFertilizerDispensingActive();
      
      // Get previous rule states for SMS notifications
      const Rule = require('../models/Rule');
      const previousStates = {};
      const rules = await Rule.find({});
      rules.forEach(rule => {
        previousStates[rule._id.toString()] = rule.currentlyActive;
      });
      
      await RuleController.checkAndApplyRules();
      
      // Check for rule state changes and send SMS + notifications
      const updatedRules = await Rule.find({});
      const smsService = require('./smsService');
      const NotificationController = require('../controllers/NotificationController');
      
      for (const rule of updatedRules) {
        const ruleId = rule._id.toString();
        const wasActive = previousStates[ruleId];
        const isActive = rule.currentlyActive;
        
        // Rule just activated
        if (!wasActive && isActive && rule.enabled) {
          console.log(`[RuleService] Rule activated: ${rule.name}`);
          try {
            // Create notification (which will also send SMS)
            await NotificationController.createRuleNotification(rule, 'rule_activated', {
              trigger: rule.trigger,
              value: rule.value,
              actuatorId: rule.actuatorId
            });
          } catch (error) {
            console.error(`[RuleService] Error creating notification for rule activation:`, error);
          }
        }
        // Rule just deactivated
        else if (wasActive && !isActive && rule.enabled) {
          console.log(`[RuleService] Rule deactivated: ${rule.name}`);
          try {
            // Create notification (which will also send SMS)
            await NotificationController.createRuleNotification(rule, 'rule_deactivated', {
              reason: 'Sensor values returned to normal range'
            });
          } catch (error) {
            console.error(`[RuleService] Error creating notification for rule deactivation:`, error);
          }
        }
      }
    } catch (error) {
      console.error('[RuleService] Error checking rules:', error);
    }
  }

  async checkForUnauthorizedRuleActivations() {
    try {
      this.lastUnauthorizedCheck = new Date();

      // Get all actuators in rule mode
      const actuators = await ActuatorController.getActuatorsStatus();
      const ruleControlledActuators = actuators.filter(actuator => actuator.mode === 'rule');
      
      if (ruleControlledActuators.length === 0) {
        return;
      }

      // Check each actuator in rule mode
      for (const actuator of ruleControlledActuators) {
        const isAuthorized = await this.validateActuatorRuleState(actuator);
        if (!isAuthorized) {
          this.violationsFound++;
          // Fix the unauthorized activation
          await this.fixUnauthorizedActivation(actuator);
          this.violationsFixed++;
        }
      }

    } catch (error) {
      console.error('[RuleService] Error checking for unauthorized activations:', error);
    }
  }

  async validateActuatorRuleState(actuator) {
    try {
      const triggeredByRuleId = actuator.triggeredByRule;

      // CRITICAL FIX: Check if fertilizer dispensing is active and allow sensor pump and irrigation pump
      const isFertilizerActive = ActuatorController.isFertilizerDispensingActive();

      if (isFertilizerActive) {
        if (actuator.type === 'sensor-pump') {
          return true;
        }
        if (actuator.type === 'pump' && actuator.name === 'Irrigation Pump') {
          return true;
        }
      }

      if (!triggeredByRuleId) {
        return false;
      }

      const rule = await Rule.findById(triggeredByRuleId);

      if (!rule) {
        return false;
      }

      if (!rule.enabled) {
        return false;
      }

      if (!rule.currentlyActive) {
        return false;
      }

      if (rule.actuatorId !== actuator.id) {
        return false;
      }

      if (actuator.overrideMode) {
        if (actuator.lastUpdated) {
          const timeSinceUpdate = Date.now() - new Date(actuator.lastUpdated).getTime();
          if (timeSinceUpdate < 300000) { // 5 minutes
            return true;
          }
        }
      }

      return true;

    } catch (error) {
      console.error(`[RuleService] Error validating ${actuator.name}:`, error);
      return false; // Assume unauthorized on error
    }
  }

  async fixUnauthorizedActivation(actuator) {
    try {
      // CRITICAL FIX: Double-check fertilizer dispensing status before fixing
      const isFertilizerActive = ActuatorController.isFertilizerDispensingActive();

      if (isFertilizerActive) {
        if (actuator.type === 'sensor-pump') {
          return;
        }
        if (actuator.type === 'pump' && actuator.name === 'Irrigation Pump') {
          return;
        }
      }

      // End any active activity log
      if (actuator.status === 'active' && actuator.currentRun) {
        try {
          await ActuatorController.endActivityLog(actuator.id, null, null);
        } catch (logError) {
          // Optionally handle log error
        }
      }

      // Determine target mode and status
      let targetMode = 'manual';
      let targetStatus = 'idle';

      // Try to restore previous mode if available
      if (actuator.previousMode && actuator.previousMode !== 'rule') {
        targetMode = actuator.previousMode;
      }

      // Special handling for different actuator types
      if (actuator.type === 'sensor-pump') {
        targetMode = 'manual';
        targetStatus = 'idle';
      } else if (actuator.type === 'pump' && actuator.name === 'Irrigation Pump') {
        if (actuator.schedule && actuator.schedule.enabled) {
          targetMode = 'auto';
        }
        targetStatus = 'idle';
      }

      // Update the actuator in database
      const updatedActuator = await Actuator.findOneAndUpdate(
        { id: actuator.id },
        { 
          $set: { 
            mode: targetMode,
            status: targetStatus,
            overrideMode: false,
            enabled: true
          },
          $unset: { 
            triggeredByRule: "",
            previousMode: "",
            previousStatus: "",
            overrideMessage: ""
          }
        },
        { new: true }
      );

      if (updatedActuator) {
        broadcastActuatorUpdate({
          ...updatedActuator.toObject(),
          mode: targetMode,
          status: targetStatus,
          overrideMode: false,
          triggeredByRule: null,
          unauthorizedActivationFixed: true,
          fixedAt: new Date().toISOString()
        });
      } else {
        throw new Error('Failed to update actuator in database');
      }

    } catch (error) {
      console.error(`[RuleService] ❌ Failed to fix ${actuator.name}:`, error);

      // Emergency fallback
      try {
        await Actuator.findOneAndUpdate(
          { id: actuator.id },
          { 
            $set: { 
              mode: 'manual', 
              status: 'idle',
              overrideMode: false,
              enabled: true
            },
            $unset: { 
              triggeredByRule: "",
              previousMode: "",
              previousStatus: "",
              overrideMessage: ""
            }
          }
        );
      } catch (fallbackError) {
        console.error(`[RuleService] 💥 Emergency fallback failed:`, fallbackError);
      }
    }
  }

  getUnauthorizedCheckStatus() {
    return {
      isRunning: this.isRunning,
      lastCheck: this.lastUnauthorizedCheck,
      violationsFound: this.violationsFound,
      violationsFixed: this.violationsFixed,
      checkInterval: this.UNAUTHORIZED_CHECK_INTERVAL_MS
    };
  }

  async forceUnauthorizedCheck() {
    await this.checkForUnauthorizedRuleActivations();
  }

  stop() {
    this.isRunning = false;
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
    if (this.unauthorizedCheckInterval) {
      clearInterval(this.unauthorizedCheckInterval);
      this.unauthorizedCheckInterval = null;
    }
  }
}

module.exports = new RuleService();