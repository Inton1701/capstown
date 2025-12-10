// Create a new file if it doesn't exist yet or add to existing WebSocket handling

export const setupWebSocket = (url) => {
  const ws = new WebSocket(url);
  
  ws.onopen = () => {
    // Explicitly identify as frontend client
    ws.send(JSON.stringify({ 
      type: 'frontend_connect',
      data: {
        clientType: 'frontend',
        userAgent: navigator.userAgent,
        timestamp: Date.now()
      }
    }));
    
    // Request initial actuator states
    ws.send(JSON.stringify({ type: 'get_actuator_states' }));
  };
  
  ws.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      
      // Handle connection acknowledgment
      if (message.type === 'connection') {
        return;
      }
      
      if (message.type === 'actuator_update') {
        // Dispatch an event that components can listen for
        const updateEvent = new CustomEvent('actuator-update', {
          detail: message.data
        });
        window.dispatchEvent(updateEvent);
      }
      // Handle initial actuator states
      else if (message.type === 'initial_actuator_states') {
        // Dispatch an event with all initial actuator states
        const initialStateEvent = new CustomEvent('initial-actuator-states', {
          detail: message.data
        });
        window.dispatchEvent(initialStateEvent);
      }
      // Handle fertilizer progress updates
      else if (message.type === 'fertilizer_progress') {
        const fertilizerEvent = new CustomEvent('fertilizer-progress', {
          detail: message.data
        });
        window.dispatchEvent(fertilizerEvent);
      }
      // Handle sensor updates
      else if (message.type === 'sensor_update') {
        const sensorEvent = new CustomEvent('sensor_update', {
          detail: message.data
        });
        window.dispatchEvent(sensorEvent);
      }
      // Handle air temperature and humidity updates
      else if (message.type === 'air_temp_humidity_update') {
        const tempHumEvent = new CustomEvent('air_temp_humidity_update', {
          detail: message.data
        });
        window.dispatchEvent(tempHumEvent);
      }
      // Handle sensor test updates
      else if (message.type === 'sensor_test_update') {
        const sensorTestEvent = new CustomEvent('sensor_test_update', {
          detail: message.data
        });
        window.dispatchEvent(sensorTestEvent);
      }
      // Handle notifications
      else if (message.type === 'notification') {
        const notificationEvent = new CustomEvent('notification', {
          detail: message.notification
        });
        window.dispatchEvent(notificationEvent);
      }
    } catch (error) {
      // Silently handle parsing errors
    }
  };
  
  ws.onclose = () => {
    // Connection closed
  };
  
  ws.onerror = (error) => {
    // Connection error
  };
  
  return ws;
};

// Add listener helpers
export const addActuatorUpdateListener = (callback) => {
  window.addEventListener('actuator-update', (event) => {
    callback(event.detail);
  });
};

export const removeActuatorUpdateListener = (callback) => {
  window.removeEventListener('actuator-update', callback);
};

export const addFertilizerProgressListener = (callback) => {
  window.addEventListener('fertilizer-progress', (event) => {
    callback(event.detail);
  });
};

export const removeFertilizerProgressListener = (callback) => {
  window.removeEventListener('fertilizer-progress', callback);
};

export const addNotificationListener = (callback) => {
  window.addEventListener('notification', (event) => {
    callback(event.detail);
  });
};

export const removeNotificationListener = (callback) => {
  window.removeEventListener('notification', callback);
};

export const addSensorUpdateListener = (callback) => {
  window.addEventListener('sensor_update', (event) => {
    callback(event.detail);
  });
};

export const removeSensorUpdateListener = (callback) => {
  window.removeEventListener('sensor_update', callback);
};

export const addTempHumidityUpdateListener = (callback) => {
  window.addEventListener('air_temp_humidity_update', (event) => {
    callback(event.detail);
  });
};

export const removeTempHumidityUpdateListener = (callback) => {
  window.removeEventListener('air_temp_humidity_update', callback);
};

export const addSensorTestUpdateListener = (callback) => {
  window.addEventListener('sensor_test_update', (event) => {
    callback(event.detail);
  });
};

export const removeSensorTestUpdateListener = (callback) => {
  window.removeEventListener('sensor_test_update', callback);
};