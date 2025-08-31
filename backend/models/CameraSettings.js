const mongoose = require('mongoose');

const CameraSettingsSchema = mongoose.Schema({
    ipAddress: {
        type: String,
        default: ''
    },
    streamPath: {
        type: String,
        default: '/stream'
    },
    defaultSource: {
        type: String,
        enum: ['device', 'ip'],
        default: 'device'
    },
    lastUpdated: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('CameraSettings', CameraSettingsSchema);
