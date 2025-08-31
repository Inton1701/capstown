const mongoose = require('mongoose');

const PlantSchema = mongoose.Schema({
    growthStage: {
        name: {
            type: String,
            default: 'Seedling'
        },
        color: {
            type: String,
            default: 'primary'
        }
    },
    metrics: {
        age: {
            type: Number,
            default: 0
        }
    },
    // Add growth tracking fields
    growthTracking: {
        startDate: {
            type: Date,
            default: null
        },
        isActive: {
            type: Boolean,
            default: false
        },
        currentDay: {
            type: Number,
            default: 0
        }
    },
    predictions: {
        stageIndex: {
            type: Number,
            default: 0
        },
        weekNumber: {
            type: Number,
            default: 0
        },
        rawValues: [Number],
        percentages: [Number],
        labels: [String],
        confidence: {
            type: Number,
            default: 0
        }
    },
    // Add recommendations system
    recommendations: [{
        type: {
            type: String,
            enum: ['environmental', 'actuator', 'general'],
            required: true
        },
        priority: {
            type: String,
            enum: ['low', 'medium', 'high', 'critical'],
            default: 'medium'
        },
        title: String,
        description: String,
        action: String,
        target: String, // actuator name or environmental parameter
        targetValue: String,
        reason: String,
        timestamp: {
            type: Date,
            default: Date.now
        }
    }],
    image: {
        type: String,
        default: ''
    },
    imageData: {
        type: String,
        default: ''
    },
    imageFormat: {
        type: String,
        default: 'jpeg'
    },
    imageHistory: [{
        imageData: String,
        growthStage: {
            name: String,
            color: String,
            stageIndex: Number
        },
        predictions: {
            accuracy: Number,
            confidence: Number
        },
        timestamp: {
            type: Date,
            default: Date.now
        }
    }],
    lastChecked: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('Plant', PlantSchema);
