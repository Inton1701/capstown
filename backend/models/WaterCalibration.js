const mongoose = require('mongoose');

const waterCalibrationSchema = new mongoose.Schema({
    calibration: {
        emptyReading: { type: Number, required: true },  // Sensor reading when tank is empty (cm)
        fullReading: { type: Number, required: true }    // Sensor reading when tank is full (cm)
    },
    isActive: {
        type: Boolean,
        default: false
    },
    lastUpdated: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

// Method to calculate water percentage from distance reading
waterCalibrationSchema.methods.calculateWaterPercentage = function(currentReading) {
    try {
        // For ultrasonic sensors: 
        // - emptyReading (larger distance) = 0% water
        // - fullReading (smaller distance) = 100% water
        
        const emptyDistance = this.calibration.emptyReading;
        const fullDistance = this.calibration.fullReading;
        
        // Clamp the reading between full and empty
        const clampedReading = Math.max(fullDistance, Math.min(emptyDistance, currentReading));
        
        // Calculate percentage (inverted because smaller distance = more water)
        const percentage = ((emptyDistance - clampedReading) / (emptyDistance - fullDistance)) * 100;
        
        // Ensure percentage is between 0 and 100
        return Math.max(0, Math.min(100, percentage));
    } catch (error) {
        console.error('Error calculating water percentage:', error);
        return 0;
    }
};

module.exports = mongoose.model('WaterCalibration', waterCalibrationSchema);
