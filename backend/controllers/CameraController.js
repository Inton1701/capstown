const mongoose = require('mongoose');
const asyncHandler = require('express-async-handler');
// Remove this line: const fetch = require('node-fetch');

// Add this function at the top to handle dynamic import
let fetch;
const getFetch = async () => {
    if (!fetch) {
        const { default: fetchModule } = await import('node-fetch');
        fetch = fetchModule;
    }
    return fetch;
};

// Define a schema for camera settings
const CameraSettingsSchema = new mongoose.Schema({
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

// Create model if it doesn't exist
let CameraSettings;
try {
    CameraSettings = mongoose.model('CameraSettings');
} catch (error) {
    CameraSettings = mongoose.model('CameraSettings', CameraSettingsSchema);
}

/**
 * Check ESP32-CAM Status
 * @param {string} ipAddress - IP address of ESP32-CAM
 * @returns {Promise<Object>} - Status information
 */
async function checkESP32Status(ipAddress) {
    try {
        const fetch = await getFetch();
        // Set a short timeout since we just want to check if it's responsive
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000);
        
        const response = await fetch(`http://${ipAddress}`, {
            method: 'GET',
            signal: controller.signal
        });
        
        clearTimeout(timeoutId);
        
        return {
            online: true,
            status: response.status,
            message: 'ESP32-CAM is online'
        };
    } catch (error) {
        return {
            online: false,
            error: error.message,
            message: 'ESP32-CAM is offline or unreachable'
        };
    }
}

async function getCameraSettings() {
    try {
        let settings = await CameraSettings.findOne().sort({ lastUpdated: -1 });
        if (!settings) {
            settings = {
                ipAddress: '',
                streamPath: '/stream',
                defaultSource: 'device'
            };
        }
        return settings;
    } catch (error) {
        console.error('Error getting camera settings:', error);
        return {
            ipAddress: '',
            streamPath: '/stream',
            defaultSource: 'device'
        };
    }
}

const CameraController = {
    // Get camera settings
    getSettings: asyncHandler(async (req, res) => {
        try {
            // Get the latest settings or create default if none exists
            let settings = await CameraSettings.findOne().sort({ lastUpdated: -1 });
            
            if (!settings) {
                settings = new CameraSettings({
                    ipAddress: '',
                    streamPath: '/stream',
                    defaultSource: 'device'
                });
                await settings.save();
            }
            
            res.status(200).json({
                success: true,
                data: settings
            });
        } catch (error) {
            console.error('Error getting camera settings:', error);
            res.status(500).json({
                success: false,
                message: error.message || 'Error retrieving camera settings'
            });
        }
    }),
    
    // Save camera settings
    saveSettings: asyncHandler(async (req, res) => {
        try {
            const { ipAddress, streamPath, defaultSource } = req.body;
            
            // Validate required fields
            if (!ipAddress) {
                return res.status(400).json({
                    success: false,
                    message: 'IP address is required'
                });
            }
            
            // Create new settings object (always create new to keep history)
            const settings = new CameraSettings({
                ipAddress,
                streamPath: streamPath || '/stream',
                defaultSource: defaultSource || 'device',
                lastUpdated: new Date()
            });
            
            await settings.save();
            
            res.status(200).json({
                success: true,
                data: settings,
                message: 'Camera settings saved successfully'
            });
        } catch (error) {
            console.error('Error saving camera settings:', error);
            res.status(500).json({
                success: false,
                message: error.message || 'Error saving camera settings'
            });
        }
    }),
    
    // Trigger ESP32-CAM stream
    triggerStream: asyncHandler(async (req, res) => {
        try {
            const fetch = await getFetch();
            // Get the latest camera settings
            const settings = await CameraSettings.findOne().sort({ lastUpdated: -1 });
            
            if (!settings || !settings.ipAddress) {
                return res.status(400).json({
                    success: false,
                    message: 'ESP32-CAM IP address not configured'
                });
            }
            
            // Send a request to the ESP32's camera page to "warm up" the camera
            const cameraUrl = `http://${settings.ipAddress}/camera`;
            console.log(`Triggering ESP32-CAM stream at: ${cameraUrl}`);
            
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 5000);
                
                const response = await fetch(cameraUrl, {
                    method: 'GET',
                    signal: controller.signal
                });
                
                clearTimeout(timeoutId);
                
                res.status(200).json({
                    success: true,
                    message: 'ESP32-CAM stream triggered successfully',
                    status: response.status
                });
            } catch (error) {
                console.error('Error triggering stream:', error);
                res.status(500).json({
                    success: false,
                    message: 'Failed to trigger ESP32-CAM stream',
                    error: error.message
                });
            }
        } catch (error) {
            console.error('Error triggering ESP32-CAM stream:', error);
            res.status(500).json({
                success: false,
                message: error.message || 'Error triggering ESP32-CAM stream'
            });
        }
    }),
    
    // Restart ESP32-CAM
    restartCamera: asyncHandler(async (req, res) => {
        try {
            const fetch = await getFetch();
            // Get the latest camera settings
            const settings = await CameraSettings.findOne().sort({ lastUpdated: -1 });
            
            if (!settings || !settings.ipAddress) {
                return res.status(400).json({
                    success: false,
                    message: 'ESP32-CAM IP address not configured'
                });
            }
            
            // Create a restart endpoint for the ESP32-CAM (will need to be implemented on ESP32)
            const restartUrl = `http://${settings.ipAddress}/restart`;
            console.log(`Restarting ESP32-CAM at: ${restartUrl}`);
            
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 5000);
                
                const response = await fetch(restartUrl, {
                    method: 'GET',
                    signal: controller.signal
                });
                
                clearTimeout(timeoutId);
                
                res.status(200).json({
                    success: true,
                    message: 'ESP32-CAM restart command sent successfully'
                });
            } catch (error) {
                console.error('Error restarting camera:', error);
                res.status(500).json({
                    success: false,
                    message: 'Failed to restart ESP32-CAM',
                    error: error.message
                });
            }
        } catch (error) {
            console.error('Error restarting ESP32-CAM:', error);
            res.status(500).json({
                success: false,
                message: error.message || 'Error restarting ESP32-CAM'
            });
        }
    }),
    
    // Check ESP32-CAM status (exposed as part of the API)
    checkStatus: asyncHandler(async (req, res) => {
        try {
            const settings = await CameraSettings.findOne().sort({ lastUpdated: -1 });
            
            if (!settings || !settings.ipAddress) {
                return res.status(400).json({
                    success: false,
                    message: 'ESP32-CAM IP address not configured'
                });
            }
            
            const status = await checkESP32Status(settings.ipAddress);
            
            res.status(200).json({
                success: true,
                data: status
            });
        } catch (error) {
            console.error('Error checking ESP32-CAM status:', error);
            res.status(500).json({
                success: false,
                message: error.message || 'Error checking ESP32-CAM status'
            });
        }
    }),
    
    captureFrame: asyncHandler(async (req, res) => {
        try {
            const fetch = await getFetch();
            const settings = await getCameraSettings();
            if (!settings.ipAddress) {
                return res.status(400).json({
                    success: false,
                    message: 'ESP32-CAM IP address not configured'
                });
            }

            // Use the capture endpoint instead of stream
            const captureUrl = `http://${settings.ipAddress}/capture`;
            console.log('Capturing frame from:', captureUrl);

            // Add timeout and proper error handling
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);

            const response = await fetch(captureUrl, {
                method: 'GET',
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`Failed to capture: ${response.status} ${response.statusText}`);
            }

            // Get image as buffer
            const imageBuffer = await response.buffer();
            
            // Convert to base64
            const base64Image = imageBuffer.toString('base64');
            const imageData = `data:image/jpeg;base64,${base64Image}`;

            res.json({
                success: true,
                imageData: imageData,
                message: 'Frame captured successfully'
            });

        } catch (error) {
            console.error('Error capturing frame:', error);
            res.status(500).json({
                success: false,
                message: 'Failed to capture frame from ESP32-CAM',
                error: error.message
            });
        }
    })
};

// Also export the utility function for use elsewhere
CameraController.checkESP32Status = checkESP32Status;

module.exports = CameraController;