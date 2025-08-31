const { Actuator } = require('../models/Actuator');

// Optimal ranges for each growth stage
const OPTIMAL_CONDITIONS = {
    0: { // Seedling
        ph: { min: 5.5, max: 6.5, optimal: 6.0 },
        ec: { min: 0.8, max: 1.2, optimal: 1.0 },
        waterTemp: { min: 18, max: 22, optimal: 20 },
        humidity: { min: 70, max: 85, optimal: 75 },
        waterLevel: { min: 80, max: 100, optimal: 90 }
    },
    1: { // Early Growth
        ph: { min: 5.5, max: 6.5, optimal: 6.0 },
        ec: { min: 1.0, max: 1.4, optimal: 1.2 },
        waterTemp: { min: 18, max: 22, optimal: 20 },
        humidity: { min: 65, max: 80, optimal: 70 },
        waterLevel: { min: 75, max: 100, optimal: 85 }
    },
    2: { // Vegetative
        ph: { min: 5.8, max: 6.2, optimal: 6.0 },
        ec: { min: 1.2, max: 1.8, optimal: 1.5 },
        waterTemp: { min: 18, max: 22, optimal: 20 },
        humidity: { min: 60, max: 75, optimal: 65 },
        waterLevel: { min: 70, max: 100, optimal: 80 }
    },
    3: { // Early Heading
        ph: { min: 5.8, max: 6.2, optimal: 6.0 },
        ec: { min: 1.4, max: 2.0, optimal: 1.7 },
        waterTemp: { min: 16, max: 20, optimal: 18 },
        humidity: { min: 55, max: 70, optimal: 60 },
        waterLevel: { min: 70, max: 100, optimal: 80 }
    },
    4: { // Heading
        ph: { min: 5.8, max: 6.2, optimal: 6.0 },
        ec: { min: 1.6, max: 2.2, optimal: 1.9 },
        waterTemp: { min: 16, max: 20, optimal: 18 },
        humidity: { min: 50, max: 65, optimal: 55 },
        waterLevel: { min: 65, max: 100, optimal: 75 }
    },
    5: { // Maturation
        ph: { min: 5.8, max: 6.2, optimal: 6.0 },
        ec: { min: 1.4, max: 2.0, optimal: 1.7 },
        waterTemp: { min: 14, max: 18, optimal: 16 },
        humidity: { min: 50, max: 65, optimal: 55 },
        waterLevel: { min: 60, max: 100, optimal: 70 }
    },
    6: { // Harvest Ready
        ph: { min: 5.8, max: 6.2, optimal: 6.0 },
        ec: { min: 1.0, max: 1.6, optimal: 1.3 },
        waterTemp: { min: 14, max: 18, optimal: 16 },
        humidity: { min: 45, max: 60, optimal: 50 },
        waterLevel: { min: 50, max: 100, optimal: 60 }
    }
};

/**
 * Generate recommendations based on growth stage and environmental conditions
 * @param {number} growthStageIndex - Current growth stage (0-6)
 * @param {Object} environmentalData - Current sensor readings
 * @returns {Array} Array of recommendations
 */
async function generateRecommendations(growthStageIndex, environmentalData) {
    const recommendations = [];
    const optimal = OPTIMAL_CONDITIONS[growthStageIndex];
    
    if (!optimal || !environmentalData) {
        return recommendations;
    }

    // Get current actuator states
    const actuators = await Actuator.find({});
    const actuatorMap = {};
    actuators.forEach(actuator => {
        actuatorMap[actuator.name] = actuator;
    });

    // Check pH levels
    if (environmentalData.ph) {
        const ph = parseFloat(environmentalData.ph);
        if (ph < optimal.ph.min) {
            recommendations.push({
                type: 'actuator',
                priority: 'high',
                title: 'pH Too Low',
                description: `Current pH (${ph.toFixed(1)}) is below optimal range (${optimal.ph.min}-${optimal.ph.max})`,
                action: 'Activate pH Up pump',
                target: 'ph_up_pump',
                targetValue: `${optimal.ph.optimal}`,
                reason: `Seedlings/plants need proper pH for nutrient uptake`
            });
        } else if (ph > optimal.ph.max) {
            recommendations.push({
                type: 'actuator',
                priority: 'high',
                title: 'pH Too High',
                description: `Current pH (${ph.toFixed(1)}) is above optimal range (${optimal.ph.min}-${optimal.ph.max})`,
                action: 'Activate pH Down pump',
                target: 'ph_down_pump',
                targetValue: `${optimal.ph.optimal}`,
                reason: `High pH can cause nutrient lockout`
            });
        }
    }

    // Check EC levels
    if (environmentalData.ec) {
        const ec = parseFloat(environmentalData.ec);
        if (ec < optimal.ec.min) {
            recommendations.push({
                type: 'environmental',
                priority: 'medium',
                title: 'EC Too Low',
                description: `Current EC (${ec.toFixed(1)} mS/cm) is below optimal range (${optimal.ec.min}-${optimal.ec.max})`,
                action: 'Add more nutrients to solution',
                target: 'nutrient_solution',
                targetValue: `${optimal.ec.optimal} mS/cm`,
                reason: `Plants need adequate nutrients for growth stage`
            });
        } else if (ec > optimal.ec.max) {
            recommendations.push({
                type: 'environmental',
                priority: 'medium',
                title: 'EC Too High',
                description: `Current EC (${ec.toFixed(1)} mS/cm) is above optimal range (${optimal.ec.min}-${optimal.ec.max})`,
                action: 'Dilute nutrient solution or change water',
                target: 'nutrient_solution',
                targetValue: `${optimal.ec.optimal} mS/cm`,
                reason: `High EC can cause nutrient burn and root damage`
            });
        }
    }

    // Check water temperature
    if (environmentalData.waterTemp) {
        const waterTemp = parseFloat(environmentalData.waterTemp);
        if (waterTemp > optimal.waterTemp.max) {
            const chillerStatus = actuatorMap['chiller']?.status === 'on';
            if (!chillerStatus) {
                recommendations.push({
                    type: 'actuator',
                    priority: 'high',
                    title: 'Water Temperature Too High',
                    description: `Current water temperature (${waterTemp.toFixed(1)}°C) is above optimal range (${optimal.waterTemp.min}-${optimal.waterTemp.max}°C)`,
                    action: 'Activate chiller',
                    target: 'chiller',
                    targetValue: `${optimal.waterTemp.optimal}°C`,
                    reason: `High water temperature reduces oxygen levels and promotes algae growth`
                });
            }
        } else if (waterTemp < optimal.waterTemp.min) {
            recommendations.push({
                type: 'environmental',
                priority: 'medium',
                title: 'Water Temperature Too Low',
                description: `Current water temperature (${waterTemp.toFixed(1)}°C) is below optimal range (${optimal.waterTemp.min}-${optimal.waterTemp.max}°C)`,
                action: 'Consider adding water heater',
                target: 'water_heater',
                targetValue: `${optimal.waterTemp.optimal}°C`,
                reason: `Low water temperature slows nutrient uptake and root growth`
            });
        }
    }

    // Check humidity levels
    if (environmentalData.humidity) {
        const humidity = parseFloat(environmentalData.humidity);
        if (humidity > optimal.humidity.max) {
            const fanStatus = actuatorMap['exhaust_fan']?.status === 'on';
            if (!fanStatus) {
                recommendations.push({
                    type: 'actuator',
                    priority: 'medium',
                    title: 'Humidity Too High',
                    description: `Current humidity (${humidity.toFixed(1)}%) is above optimal range (${optimal.humidity.min}-${optimal.humidity.max}%)`,
                    action: 'Activate exhaust fan',
                    target: 'exhaust_fan',
                    targetValue: `${optimal.humidity.optimal}%`,
                    reason: `High humidity promotes fungal diseases and poor transpiration`
                });
            }
        } else if (humidity < optimal.humidity.min) {
            recommendations.push({
                type: 'environmental',
                priority: 'low',
                title: 'Humidity Too Low',
                description: `Current humidity (${humidity.toFixed(1)}%) is below optimal range (${optimal.humidity.min}-${optimal.humidity.max}%)`,
                action: 'Increase humidity or reduce ventilation',
                target: 'humidity_control',
                targetValue: `${optimal.humidity.optimal}%`,
                reason: `Low humidity increases water stress and reduces growth rate`
            });
        }
    }

    // Check water level
    if (environmentalData.waterLevel) {
        const waterLevel = parseFloat(environmentalData.waterLevel);
        if (waterLevel < optimal.waterLevel.min) {
            const pumpStatus = actuatorMap['irrigation_pump']?.status === 'on';
            if (!pumpStatus) {
                recommendations.push({
                    type: 'actuator',
                    priority: 'critical',
                    title: 'Water Level Too Low',
                    description: `Current water level (${waterLevel.toFixed(1)}%) is below minimum threshold (${optimal.waterLevel.min}%)`,
                    action: 'Activate irrigation pump to refill reservoir',
                    target: 'irrigation_pump',
                    targetValue: `${optimal.waterLevel.optimal}%`,
                    reason: `Low water level can cause pump damage and plant stress`
                });
            }
        }
    }

    // Add growth stage specific recommendations
    const stageRecommendations = getGrowthStageRecommendations(growthStageIndex);
    recommendations.push(...stageRecommendations);

    return recommendations;
}

/**
 * Get growth stage specific recommendations
 * @param {number} stageIndex - Growth stage index
 * @returns {Array} Stage-specific recommendations
 */
function getGrowthStageRecommendations(stageIndex) {
    const recommendations = [];
    
    switch (stageIndex) {
        case 0: // Seedling
            recommendations.push({
                type: 'general',
                priority: 'low',
                title: 'Seedling Stage Care',
                description: 'Your lettuce is in the seedling stage',
                action: 'Maintain gentle conditions and monitor closely',
                target: 'general_care',
                targetValue: 'Stable environment',
                reason: 'Seedlings are sensitive to environmental changes'
            });
            break;
        case 1: // Early Growth
            recommendations.push({
                type: 'general',
                priority: 'low',
                title: 'Early Growth Stage',
                description: 'Plant is establishing its root system',
                action: 'Ensure adequate water flow and nutrients',
                target: 'general_care',
                targetValue: 'Stable nutrient flow',
                reason: 'Strong root development is crucial for future growth'
            });
            break;
        case 2: // Vegetative
            recommendations.push({
                type: 'general',
                priority: 'medium',
                title: 'Vegetative Growth',
                description: 'Plant is actively growing leaves',
                action: 'Increase nutrient concentration slightly',
                target: 'nutrient_management',
                targetValue: 'Higher EC levels',
                reason: 'Rapid leaf growth requires more nutrients'
            });
            break;
        case 3: // Early Heading
            recommendations.push({
                type: 'general',
                priority: 'medium',
                title: 'Early Heading Stage',
                description: 'Plant is beginning to form its head',
                action: 'Reduce temperature slightly and maintain nutrients',
                target: 'temperature_control',
                targetValue: 'Cooler conditions',
                reason: 'Cooler temperatures promote tight head formation'
            });
            break;
        case 4: // Heading
            recommendations.push({
                type: 'general',
                priority: 'medium',
                title: 'Heading Stage',
                description: 'Plant is actively forming its head',
                action: 'Maintain cool conditions and high nutrients',
                target: 'environmental_control',
                targetValue: 'Optimal heading conditions',
                reason: 'Critical stage for final head size and quality'
            });
            break;
        case 5: // Maturation
            recommendations.push({
                type: 'general',
                priority: 'low',
                title: 'Maturation Stage',
                description: 'Plant is maturing and will be ready soon',
                action: 'Begin reducing nutrients and prepare for harvest',
                target: 'harvest_preparation',
                targetValue: 'Reduced nutrients',
                reason: 'Prepares plant for harvest and improves taste'
            });
            break;
        case 6: // Harvest Ready
            recommendations.push({
                type: 'general',
                priority: 'high',
                title: 'Harvest Ready!',
                description: 'Your lettuce is ready for harvest',
                action: 'Harvest soon for best quality and taste',
                target: 'harvest_action',
                targetValue: 'Immediate harvest',
                reason: 'Delayed harvest may result in bitter taste and bolting'
            });
            break;
    }
    
    return recommendations;
}

module.exports = {
    generateRecommendations,
    OPTIMAL_CONDITIONS
};