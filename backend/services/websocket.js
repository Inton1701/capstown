const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');

let wss;
const clients = new Map(); // Track connected clients with IDs and types
let latestSensorData = null; // Store latest real-time sensor data

const initWebSocket = (server) => {
    // Initialize with latest database reading if available
    initializeLatestSensorData();
    
    wss = new WebSocket.Server({ 
        server,
        path: '/ws',
        clientTracking: true,
        perMessageDeflate: false,
        maxPayload: 64 * 1024
    });

    wss.on('connection', (ws, req) => {
        // Assign unique ID to client
        const clientId = uuidv4();
        
        // Try to detect client type from headers or connection info
        let clientType = 'frontend'; // Default to frontend
        const userAgent = req.headers['user-agent'];
        const origin = req.headers['origin'];
        
        // ESP32 typically doesn't send these headers or sends specific ones
        if (!userAgent || userAgent.includes('ESP32') || !origin) {
            clientType = 'unknown'; // Will be set when ESP32 identifies itself
        }
        
        clients.set(ws, { 
            id: clientId, 
            type: clientType,
            deviceType: null,
            userAgent: userAgent || 'unknown',
            origin: origin || 'unknown'
        });

        // Send connection acknowledgment with client ID
        const connectionMsg = JSON.stringify({
            type: 'connection',
            data: { 
                status: 'connected', 
                clientId
            }
        });
        
        ws.send(connectionMsg);

        // Keep connection alive with ping/pong
        const interval = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
                ws.ping();
            } else {
                clearInterval(interval);
            }
        }, 60000);

        ws.on('pong', (data) => {
            // Pong received
        });

        ws.on('ping', (data) => {
            ws.pong(data);
        });

        // Handle messages from ESP32 or frontend
        ws.on('message', (message) => {
            try {
                const parsed = JSON.parse(message);
                const clientInfo = clients.get(ws);
                
                // Handle device connection - ESP32 identifies itself
                if (parsed.type === 'device_connect') {
                    // Mark this client as ESP32
                    clientInfo.type = 'esp32';
                    clientInfo.deviceType = parsed.data?.deviceType || 'ESP32_Actuator';
                    clientInfo.deviceName = parsed.data?.deviceName || 'Unknown_ESP32';
                    clients.set(ws, clientInfo);
                    
                    // Send acknowledgment to ESP32
                    ws.send(JSON.stringify({
                        type: 'device_connect_ack',
                        data: {
                            status: 'acknowledged',
                            clientId,
                            timestamp: Date.now()
                        }
                    }));
                }
                
                // Handle actuator state requests from ESP32
                else if (parsed.type === 'get_actuator_states') {
                    if (clientInfo.type === 'esp32') {
                        // Send minimal initial actuator states for ESP32
                        const initialStates = [
                            { name: "Chiller", status: "inactive" },
                            { name: "Fan", status: "inactive" },
                            { name: "Irrigation Pump", status: "inactive" },
                            { name: "Sensor Pump", status: "inactive" },
                            { name: "Fertilizer Pump A", status: "inactive" },
                            { name: "Fertilizer Pump B", status: "inactive" },
                            { name: "Fertilizer Pump C", status: "inactive" },
                            { name: "pH Down Pump", status: "inactive" },
                            { name: "pH Up Pump", status: "inactive" }
                        ];
                        
                        ws.send(JSON.stringify({
                            type: 'initial_actuator_states',
                            data: initialStates
                        }));
                    } else {
                        // Frontend requesting actuator states - send full data
                        const ActuatorController = require('../controllers/ActuatorController');
                        ActuatorController.getActuatorsStatus().then(actuators => {
                            ws.send(JSON.stringify({
                                type: 'initial_actuator_states',
                                data: actuators
                            }));
                        }).catch(error => {
                            // Error handled silently
                        });
                    }
                }
                
                // Handle ping from client
                else if (parsed.type === 'ping') {
                    ws.send(JSON.stringify({
                        type: 'pong',
                        data: { timestamp: Date.now() }
                    }));
                }
                
                // Handle connection acknowledgment from client
                else if (parsed.type === 'connection_ack') {
                    // Connection acknowledged
                }
                
                // Frontend-specific messages (these confirm it's a frontend client)
                else if (parsed.type === 'frontend_connect' || 
                         parsed.type === 'subscribe' ||
                         parsed.type === 'get_status' ||
                         parsed.type === 'frontend_ready') {
                    
                    if (clientInfo.type === 'unknown') {
                        clientInfo.type = 'frontend';
                        clients.set(ws, clientInfo);
                    }
                }
                
                // If no specific message type identified and still unknown, assume frontend
                else {
                    if (clientInfo.type === 'unknown') {
                        clientInfo.type = 'frontend';
                        clients.set(ws, clientInfo);
                    }
                }
                
            } catch (error) {
                // JSON parsing error handled silently
            }
        });

        ws.on('close', (code, reason) => {
            clearInterval(interval);
            clients.delete(ws);
        });

        ws.on('error', (error) => {
            clearInterval(interval);
            clients.delete(ws);
        });
    });

    wss.on('error', (error) => {
        // Server error handled silently
    });
};

// Broadcast fertilizer progress ONLY to frontend clients
const broadcastFertilizerProgress = (data) => {
    if (!wss) return;
    data.serverTimestamp = Date.now();
    
    wss.clients.forEach((client) => {
        const clientInfo = clients.get(client);
        // Only send to frontend clients
        if (client.readyState === WebSocket.OPEN && clientInfo?.type === 'frontend') {
            client.send(JSON.stringify({
                type: 'fertilizer_progress',
                data
            }));
        }
    });
};

// Check if auto-dosing is active helper
const isAutoDosingActive = () => {
    try {
        const ActuatorController = require('../controllers/ActuatorController');
        const status = ActuatorController.getAutoDosingStatus();
        return status.active === true;
    } catch (error) {
        return false;
    }
};

// Send initial auto-dosing status ONLY to frontend clients
const sendInitialAutoDosingStatus = (ws) => {
    const clientInfo = clients.get(ws);
    if (clientInfo?.type !== 'frontend') return; // Only send to frontend
    
    try {
        const ActuatorController = require('../controllers/ActuatorController');
        const status = ActuatorController.getAutoDosingStatus();
        
        if (status.active) {
            ws.send(JSON.stringify({
                type: 'fertilizer_progress',
                data: {
                    isDispensing: status.inMixingPhase || status.recentlyActive.length > 0,
                    autoDosingMode: true,
                    currentEC: status.currentEC,
                    targetEC: status.targetEC,
                    inMixingPhase: status.inMixingPhase,
                    mixingTimeRemaining: status.mixingTimeRemaining,
                    mixingEndTime: status.mixingEndTime,
                    nextCheckTime: status.nextCheckTime,
                    serverTimestamp: Date.now()
                }
            }));
        }
    } catch (error) {
        // Error handled silently
    }
};

// Send actuator updates with filtered messages based on client type
const broadcastActuatorUpdate = (data) => {
    if (!wss) return;

    wss.clients.forEach((client) => {
        const clientInfo = clients.get(client);
        
        if (client.readyState === WebSocket.OPEN) {
            if (clientInfo?.type === 'esp32') {
                // ESP32 gets minimal data - only what's needed for relay control
                client.send(JSON.stringify({
                    type: 'actuator_update',
                    data: {
                        name: data.name,
                        status: data.status
                    }
                }));
            } 
            else if (clientInfo?.type === 'frontend') {
                // Frontend gets full data
                client.send(JSON.stringify({
                    type: 'actuator_update',
                    data
                }));
            }
            else {
                // Unknown type - send full data to be safe (likely frontend)
                client.send(JSON.stringify({
                    type: 'actuator_update',
                    data
                }));
            }
        }
    });
};

// Broadcast notifications ONLY to frontend clients
const broadcastNotification = (notification) => {
    if (!wss) return;
    
    const notificationMessage = JSON.stringify({
        type: 'notification',
        notification: notification
    });

    wss.clients.forEach((client) => {
        const clientInfo = clients.get(client);
        // Only send to frontend clients (including unknown types to be safe)
        if (client.readyState === WebSocket.OPEN && 
            (clientInfo?.type === 'frontend' || clientInfo?.type === 'unknown')) {
            try {
                client.send(notificationMessage);
            } catch (error) {
                // Error handled silently
            }
        }
    });
};

// Broadcast sensor updates ONLY to frontend clients
const broadcastSensorUpdate = (sensorData) => {
    if (!wss) return;
    
    // Store latest sensor data for real-time access
    latestSensorData = sensorData;
    
    // Ensure airTemp and humidity have timestamps if they're included in the data
    if (sensorData.airTemp && !sensorData.airTemp.timestamp) {
        sensorData.airTemp.timestamp = new Date();
    }
    
    if (sensorData.humidity && !sensorData.humidity.timestamp) {
        sensorData.humidity.timestamp = new Date();
    }
    
    const message = JSON.stringify({
        type: 'sensor_update',
        data: sensorData,
        timestamp: Date.now()
    });

    wss.clients.forEach((client) => {
        const clientInfo = clients.get(client);
        // Only send to frontend clients
        if (client.readyState === WebSocket.OPEN && clientInfo?.type === 'frontend') {
            try {
                client.send(message);
            } catch (error) {
                // Error sending sensor update
            }
        }
    });
};

// Broadcast air temperature and humidity updates ONLY to frontend clients
const broadcastTempHumUpdate = (data) => {
    if (!wss) return;
    
    // Update latest sensor data with new air temp and humidity
    if (latestSensorData) {
        latestSensorData.airTemp = data.airTemp;
        latestSensorData.humidity = data.humidity;
    } else {
        // If no previous data, create new object with just temp and humidity
        latestSensorData = {
            airTemp: data.airTemp,
            humidity: data.humidity
        };
    }
    
    // Ensure the data includes timestamps for each sensor
    if (data.airTemp && !data.airTemp.timestamp) {
        data.airTemp.timestamp = new Date();
    }
    
    if (data.humidity && !data.humidity.timestamp) {
        data.humidity.timestamp = new Date();
    }
    
    const message = JSON.stringify({
        type: 'air_temp_humidity_update',
        data: data,
        timestamp: Date.now()
    });

    wss.clients.forEach((client) => {
        const clientInfo = clients.get(client);
        // Only send to frontend clients
        if (client.readyState === WebSocket.OPEN && clientInfo?.type === 'frontend') {
            try {
                client.send(message);
            } catch (error) {
                // Error sending air temp/humidity update
            }
        }
    });
};

// Broadcast sensor testing updates to all frontend clients
const broadcastSensorTestUpdate = (data) => {
    if (!wss) return;
    
    const message = JSON.stringify({
        type: 'sensor_test_update',
        data: data,
        timestamp: Date.now()
    });

    wss.clients.forEach((client) => {
        const clientInfo = clients.get(client);
        // Only send to frontend clients
        if (client.readyState === WebSocket.OPEN && clientInfo?.type === 'frontend') {
            try {
                client.send(message);
            } catch (error) {
                console.warn('Error sending sensor test update:', error.message);
            }
        }
    });
};

// Initialize latest sensor data from database on startup
const initializeLatestSensorData = async () => {
    try {
        const { Sensor } = require('../models/Sensor');
        const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
        if (latestReading && latestReading.readings) {
            latestSensorData = latestReading.readings;
        }
    } catch (error) {
        // Silently handle initialization error
    }
};

// Get latest real-time sensor data
const getLatestSensorData = () => {
    return latestSensorData;
};

module.exports = {
    initWebSocket,
    broadcastActuatorUpdate,
    broadcastFertilizerProgress,
    isAutoDosingActive,
    sendInitialAutoDosingStatus,
    broadcastNotification,
    broadcastSensorUpdate,
    broadcastTempHumUpdate,
    broadcastSensorTestUpdate,
    getLatestSensorData
};