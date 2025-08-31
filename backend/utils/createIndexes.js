const { Actuator } = require('../models/Actuator');
const { Sensor } = require('../models/Sensor');
const Notification = require('../models/Notification');

async function createDatabaseIndexes() {
  try {
    console.log('Creating database indexes for performance optimization...');

    // Actuator indexes
    await Actuator.collection.createIndex({ id: 1 }, { unique: true });
    await Actuator.collection.createIndex({ type: 1, status: 1 });
    await Actuator.collection.createIndex({ mode: 1, 'schedule.enabled': 1 });
    await Actuator.collection.createIndex({ status: 1, startTime: 1 });
    await Actuator.collection.createIndex({ 'activityLog.startTime': -1 });

    // Sensor indexes
    await Sensor.collection.createIndex({ timestamp: -1 });
    await Sensor.collection.createIndex({ 'readings.ec.value': 1 });

    // Notification indexes
    await Notification.collection.createIndex({ type: 1, severity: 1, createdAt: -1 });
    await Notification.collection.createIndex({ sensorType: 1, isActive: 1, createdAt: -1 });
    await Notification.collection.createIndex({ isRead: 1, isActive: 1 });

    console.log('Database indexes created successfully');
  } catch (error) {
    console.error('Error creating database indexes:', error);
  }
}

module.exports = createDatabaseIndexes;
