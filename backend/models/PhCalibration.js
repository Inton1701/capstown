const mongoose = require('mongoose');

const phCalibrationSchema = new mongoose.Schema({
  isActive: {
    type: Boolean,
    default: true
  },
  calibrationPoints: {
    low: {
      voltage: { type: Number, required: false },
      ph_value: { type: Number, required: false, min: 0, max: 14 },
      calibrated: { type: Boolean, default: false }
    },
    mid: {
      voltage: { type: Number, required: false },
      ph_value: { type: Number, required: false, min: 0, max: 14 },
      calibrated: { type: Boolean, default: false }
    },
    high: {
      voltage: { type: Number, required: false },
      ph_value: { type: Number, required: false, min: 0, max: 14 },
      calibrated: { type: Boolean, default: false }
    }
  },
  isCalibrated: {
    type: Boolean,
    default: false
  },
  lastUpdated: {
    type: Date,
    default: Date.now
  }
});

// Remove calculation logic - ESP32 handles all calculations
// Keep only data storage and retrieval methods

const PhCalibration = mongoose.model('PhCalibration', phCalibrationSchema);
module.exports = PhCalibration;
