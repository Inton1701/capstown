/**
 * Water Level Calculation Utilities
 * Shared functions for calculating water level percentage from sensor readings
 */

/**
 * Calculate water level percentage from ultrasonic sensor distance
 * @param {number} currentReading - Current distance reading from sensor (cm)
 * @param {number} emptyReading - Distance reading when tank is empty (cm)
 * @param {number} fullReading - Distance reading when tank is full (cm)
 * @returns {number} Water level percentage (0-100)
 */
export const calculateWaterPercentage = (currentReading, emptyReading, fullReading) => {
  // Validate inputs
  if (!currentReading || !emptyReading || !fullReading) {
    return 0;
  }
  
  // Ensure empty reading is greater than full reading (empty = further distance)
  if (emptyReading <= fullReading) {
    return 0;
  }
  
  // Clamp the current reading between full and empty ranges
  const clampedReading = Math.max(fullReading, Math.min(emptyReading, currentReading));
  
  // Calculate percentage (inverted because smaller distance = more water)
  const percentage = ((emptyReading - clampedReading) / (emptyReading - fullReading)) * 100;
  
  // Ensure percentage is between 0 and 100
  return Math.max(0, Math.min(100, percentage));
};

/**
 * Check if water level calibration data is valid
 * @param {number} emptyReading - Empty tank reading
 * @param {number} fullReading - Full tank reading
 * @returns {boolean} True if calibration is valid
 */
export const isValidWaterCalibration = (emptyReading, fullReading) => {
  return emptyReading && fullReading && emptyReading > fullReading;
};

/**
 * Get water level status based on percentage
 * @param {number} percentage - Water level percentage
 * @returns {object} Status object with level, color, and icon
 */
export const getWaterLevelStatus = (percentage) => {
  if (percentage >= 70) {
    return {
      level: 'high',
      color: 'success',
      icon: 'fas fa-water',
      message: 'Water level is good'
    };
  } else if (percentage >= 30) {
    return {
      level: 'medium',
      color: 'warning', 
      icon: 'fas fa-exclamation-triangle',
      message: 'Water level is moderate'
    };
  } else {
    return {
      level: 'low',
      color: 'danger',
      icon: 'fas fa-exclamation-circle',
      message: 'Water level is low'
    };
  }
};
