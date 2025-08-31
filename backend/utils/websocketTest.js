/**
 * Utility for testing WebSocket communication
 */
const WebSocket = require('ws');
const { broadcastTempHumUpdate, broadcastActuatorUpdate } = require('../services/websocket');

// Test sending temperature and humidity data
const sendTestTempHumData = () => {
    const testData = {
        temperature: (20 + Math.random() * 10).toFixed(2),
        humidity: (50 + Math.random() * 30).toFixed(2)
    };
    
    broadcastTempHumUpdate(testData);
    
    return testData;
};

// Test sending actuator data
const sendTestActuatorData = () => {
    const testData = {
        id: 'test-actuator',
        name: 'Test Actuator',
        state: Math.random() > 0.5 ? 'on' : 'off',
        timestamp: new Date().toISOString()
    };
    
    broadcastActuatorUpdate(testData);
    
    return testData;
};

// Manual WebSocket client for testing
const createTestClient = (url = 'ws://localhost:5000/ws') => {
    const ws = new WebSocket(url);
    
    ws.on('open', () => {
    });
    
    ws.on('message', (data) => {
        try {
            const parsed = JSON.parse(data);

        } catch (err) {

        }
    });
    
    ws.on('close', () => {

    });
    
    ws.on('error', (err) => {

    });
    
    return ws;
};

module.exports = {
    sendTestTempHumData,
    sendTestActuatorData,
    createTestClient
};
