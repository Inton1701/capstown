const { Sensor, SensorConfig } = require('../models/Sensor');
const WaterCalibration = require('../models/WaterCalibration');
const PhCalibration = require('../models/PhCalibration');
const EcCalibration = require('../models/EcCalibration');
const asyncHandler = require('express-async-handler');
const crypto = require('crypto');
const NotificationController = require('./NotificationController');
// Store active calibration sessions
const activeCalibrations = new Map();
const pendingCalibrationRequests = new Map();
const ecCalibrationSessions = new Map();
const phCalibrationSessions = new Map();
const phStabilizationSessions = new Map();
const ecStabilizationSessions = new Map();


const SensorController = {

    getSensorLimits: asyncHandler(async (req, res) => {
        try {
            const limits = await SensorConfig.getSensorLimits();

            res.json({
                success: true,
                data: limits
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error fetching sensor limits',
                error: error.message
            });
        }
    }),

    updateSensorLimits: asyncHandler(async (req, res) => {
        try {
            const { sensorType, minValue, maxValue, notificationsEnabled, warningThreshold } = req.body;

            // Validate input
            if (!sensorType || minValue === undefined || maxValue === undefined) {
                return res.status(400).json({
                    success: false,
                    message: 'Missing required fields: sensorType, minValue, maxValue'
                });
            }

            if (parseFloat(minValue) >= parseFloat(maxValue)) {
                return res.status(400).json({
                    success: false,
                    message: 'Minimum value must be less than maximum value'
                });
            }

            // Update sensor limits
            const updatedLimit = await SensorConfig.updateSensorLimits(sensorType, {
                minValue: parseFloat(minValue),
                maxValue: parseFloat(maxValue),
                notificationsEnabled: notificationsEnabled !== undefined ? notificationsEnabled : true,
                warningThreshold: warningThreshold !== undefined ? parseFloat(warningThreshold) : 0.1
            });

            res.json({
                success: true,
                message: 'Sensor limits updated successfully',
                data: updatedLimit
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error updating sensor limits',
                error: error.message
            });
        }
    }),

    getLatestReadings: asyncHandler(async (req, res) => {
        try {
            // Get the latest sensor readings
            const readings = await Sensor.findOne().sort({ timestamp: -1 });

            if (!readings) {
                return res.json({ success: true, data: null });
            }

            // Store original statuses for comparison
            const originalStatuses = {};
            if (readings.readings) {
                for (const sensorType of Object.keys(readings.readings)) {
                    const sensorData = readings.readings[sensorType];
                    if (sensorData && sensorData.status !== undefined) {
                        originalStatuses[sensorType] = sensorData.status;
                    }
                }
            }

            // Update sensor statuses based on current limits
            let statusChanged = false;
            if (readings.readings) {
                for (const sensorType of Object.keys(readings.readings)) {
                    const sensorData = readings.readings[sensorType];

                    if (sensorData && sensorData.value !== undefined) {
                        // Recalculate status based on current limits
                        const newStatus = await SensorConfig.getSensorStatus(sensorType, sensorData.value);

                        // Check if status changed
                        if (originalStatuses[sensorType] !== newStatus) {
                            statusChanged = true;
                        }

                        sensorData.status = newStatus;
                    }
                }
            }

            // Get the active water calibration for water level calculations
            const waterCalibration = await WaterCalibration.findOne({ isActive: true });

            // Calculate water level percentage if calibration exists
            if (readings && readings.readings.waterLevel &&
                readings.readings.waterLevel.value !== undefined && waterCalibration) {

                const distance = parseFloat(readings.readings.waterLevel.value);
                const percentage = waterCalibration.calculateWaterPercentage(distance);

                // Update water level data
                readings.readings.waterLevel.percentage = percentage;

                // Update status based on percentage using limits
                const newWaterLevelStatus = await SensorConfig.getSensorStatus('waterLevel', percentage);
                if (originalStatuses.waterLevel !== newWaterLevelStatus) {
                    statusChanged = true;
                }
                readings.readings.waterLevel.status = newWaterLevelStatus;
            }

            // If any status changed, check for notifications
            if (statusChanged) {
                try {

                    await NotificationController.checkSensorStatus(readings.readings);
                } catch (notificationError) {
                    // Error checking sensor status for notifications
                }
            }

            // Return the readings with updated statuses
            res.json({ success: true, data: readings });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error fetching latest sensor readings',
                error: error.message
            });
        }
    }),

    storeSensorData: asyncHandler(async (req, res) => {
        // Extract fields sent by the ESP
        const { readings = {} } = req.body;

        // Validate required fields
        if (
            readings.waterTemp === undefined ||
            readings.ec === undefined ||
            readings.ph === undefined ||
            readings.waterLevel === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: 'Missing required sensor readings (waterTemp, ec, ph, level)'
            });
        }

        // Check if we should throttle database saves based on save interval setting
        let shouldSaveToDatabase = true;
        let saveInterval = 5; // Default to 5 seconds
        let timeSinceLastSave = 0;

        try {
            const Settings = require('../models/Settings');
            const settings = await Settings.getOrCreateDefault();
            saveInterval = settings.dataManagement?.readingSaveInterval || 5;

            // Get the last reading timestamp
            const lastReading = await Sensor.findOne().sort({ timestamp: -1 });

            if (lastReading) {
                timeSinceLastSave = (new Date() - new Date(lastReading.timestamp)) / 1000;

                // If not enough time has passed, skip database save but continue with realtime broadcast
                if (timeSinceLastSave < saveInterval) {
                    shouldSaveToDatabase = false;
                }
            }
        } catch (settingsError) {
            // If we can't get settings, continue with normal behavior
            console.warn('Could not fetch save interval settings, proceeding with save:', settingsError.message);
        }

        // Check if pH voltage is included
        const ph_voltage = readings.ph_voltage !== undefined ? parseFloat(readings.ph_voltage) : undefined;
        let ph_value = parseFloat(readings.ph);

        // Validate and clamp pH value to valid range
        if (isNaN(ph_value) || ph_value < 0 || ph_value > 14) {
            ph_value = 0; // Set to 0 for uncalibrated/invalid readings
        }

        // Check if EC is an object with nested values
        let ec_value, ec_raw_adc, ec_voltage;

        if (typeof readings.ec === 'object') {
            // Extract values from object structure
            ec_value = readings.ec.value !== undefined ? parseFloat(readings.ec.value) : undefined;
            ec_raw_adc = readings.ec.raw_adc !== undefined ? parseFloat(readings.ec.raw_adc) : undefined;
            ec_voltage = readings.ec.voltage !== undefined ? parseFloat(readings.ec.voltage) : undefined;
        } else {
            // Handle flat structure for backward compatibility
            ec_value = parseFloat(readings.ec);
            ec_raw_adc = readings.ec_raw_adc !== undefined ? parseFloat(readings.ec_raw_adc) : undefined;
            ec_voltage = undefined;
        }

        // Validate EC value
        if (isNaN(ec_value) || ec_value < 0) {
            ec_value = 0;
        }

        // Validate water temperature
        let water_temp = parseFloat(readings.waterTemp);
        if (isNaN(water_temp) || water_temp < -50 || water_temp > 100) {
            water_temp = 0;
        }

        // Validate water level
        let water_level = parseFloat(readings.waterLevel);
        if (isNaN(water_level) || water_level < 0) {
            water_level = 0;
        }

        // Helper function to get sensor status
        const getSensorStatus = async (sensorType, value) => {
            return await SensorConfig.getSensorStatus(sensorType, value);
        };

        // Get the latest reading to preserve air temp and humidity values
        const latestReading = await Sensor.findOne().sort({ timestamp: -1 });

        // Build the reading object with validated values
        const readingsObject = {
            waterTemp: {
                value: water_temp,
                status: await getSensorStatus('waterTemp', water_temp)
            },
            ec: {
                value: ec_value,
                raw_adc: ec_raw_adc,
                voltage: ec_voltage,
                status: await getSensorStatus('ec', ec_value)
            },
            ph: {
                value: ph_value,
                raw_adc: readings.ph_raw_adc !== undefined ? parseFloat(readings.ph_raw_adc) : undefined,
                voltage: ph_voltage,
                status: await getSensorStatus('ph', ph_value)
            },
            waterLevel: {
                value: water_level,
                status: await getSensorStatus('waterLevel', water_level)
            }
        };

        // Calculate water level percentage if calibration exists
        const waterCalibration = await WaterCalibration.findOne({ isActive: true });
        if (waterCalibration && water_level > 0) {
            const percentage = waterCalibration.calculateWaterPercentage(water_level);
            readingsObject.waterLevel.percentage = percentage;

            // Update status based on percentage instead of raw distance
            readingsObject.waterLevel.status = await getSensorStatus('waterLevel', percentage);
        }

        // Handle air temperature and humidity with timeout check
        const SENSOR_TIMEOUT = 10000; // 10 seconds timeout
        const now = new Date();

        if (latestReading && latestReading.readings) {
            // Check for air temperature
            if (readings.airTemp !== undefined) {
                // Use new value if provided
                const airTemp = parseFloat(readings.airTemp);
                if (!isNaN(airTemp)) {
                    readingsObject.airTemp = {
                        value: airTemp,
                        status: await getSensorStatus('airTemp', airTemp),
                        timestamp: now
                    };
                }
            } else if (latestReading.readings.airTemp && latestReading.readings.airTemp.value) {
                // Check if the previous reading is not too old
                const lastTimestamp = latestReading.readings.airTemp.timestamp || latestReading.timestamp;
                const timeDiff = now - new Date(lastTimestamp);

                if (timeDiff <= SENSOR_TIMEOUT) {
                    // Preserve recent value
                    readingsObject.airTemp = {
                        value: latestReading.readings.airTemp.value,
                        status: await getSensorStatus('airTemp', latestReading.readings.airTemp.value),
                        timestamp: lastTimestamp
                    };
                } else {
                    // Reset to 0 if too old
                    readingsObject.airTemp = {
                        value: 0,
                        status: await getSensorStatus('airTemp', 0),
                        timestamp: now
                    };
                }
            } else {
                // No previous reading, set to 0
                readingsObject.airTemp = {
                    value: 0,
                    status: await getSensorStatus('airTemp', 0),
                    timestamp: now
                };
            }

            // Check for humidity
            if (readings.humidity !== undefined) {
                // Use new value if provided
                const humidity = parseFloat(readings.humidity);
                if (!isNaN(humidity)) {
                    readingsObject.humidity = {
                        value: humidity,
                        status: await getSensorStatus('humidity', humidity),
                        timestamp: now
                    };
                }
            } else if (latestReading.readings.humidity && latestReading.readings.humidity.value) {
                // Check if the previous reading is not too old
                const lastTimestamp = latestReading.readings.humidity.timestamp || latestReading.timestamp;
                const timeDiff = now - new Date(lastTimestamp);

                if (timeDiff <= SENSOR_TIMEOUT) {
                    // Preserve recent value
                    readingsObject.humidity = {
                        value: latestReading.readings.humidity.value,
                        status: await getSensorStatus('humidity', latestReading.readings.humidity.value),
                        timestamp: lastTimestamp
                    };
                } else {
                    // Reset to 0 if too old
                    readingsObject.humidity = {
                        value: 0,
                        status: await getSensorStatus('humidity', 0),
                        timestamp: now
                    };
                }
            } else {
                // No previous reading, set to 0
                readingsObject.humidity = {
                    value: 0,
                    status: await getSensorStatus('humidity', 0),
                    timestamp: now
                };
            }
        } else {
            // No previous readings, initialize air temp and humidity to 0
            readingsObject.airTemp = {
                value: 0,
                status: await getSensorStatus('airTemp', 0),
                timestamp: now
            };
            readingsObject.humidity = {
                value: 0,
                status: await getSensorStatus('humidity', 0),
                timestamp: now
            };
        }

        // Always broadcast realtime update via WebSocket (regardless of save interval)
        try {
            const { broadcastSensorUpdate } = require('../services/websocket');
            broadcastSensorUpdate(readingsObject);
        } catch (wsError) {
            // WebSocket broadcast failed silently
        }

        let reading = null;
        let responseMessage = 'Sensor data processed successfully';

        // Only save to database if save interval has passed
        if (shouldSaveToDatabase) {
            reading = await Sensor.create({
                deviceId: 'SENSOR001',
                readings: readingsObject,
                timestamp: new Date()
            });

            // Check sensor status and create notifications if needed (only when saving)
            try {
                await NotificationController.checkSensorStatus(reading.readings);
            } catch (notificationError) {
                // Don't fail the sensor data storage if notification fails
            }

            responseMessage = 'Sensor data saved to database and broadcasted';
        } else {
            responseMessage = `Reading throttled - save interval is ${saveInterval}s, last save was ${Math.round(timeSinceLastSave)}s ago. Realtime data broadcasted.`;
        }

        res.status(shouldSaveToDatabase ? 201 : 200).json({
            success: true,
            data: reading || { readings: readingsObject, timestamp: new Date(), throttled: !shouldSaveToDatabase },
            message: responseMessage,
            throttled: !shouldSaveToDatabase
        });
    }),

    getHistoricalData: asyncHandler(async (req, res) => {
        try {
            const { from, to, limit = 1000 } = req.query;

            let query = {};

            // Build date range query if provided
            if (from || to) {
                query.timestamp = {};
                if (from) {
                    query.timestamp.$gte = new Date(from);
                }
                if (to) {
                    const toDate = new Date(to);
                    // Set to end of day
                    toDate.setHours(23, 59, 59, 999);
                    query.timestamp.$lte = toDate;
                }
            }

            const readings = await Sensor.find(query)
                .sort({ timestamp: -1 })
                .limit(parseInt(limit));

            res.json({ success: true, data: readings });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error fetching historical data',
                error: error.message
            });
        }
    }),

    downloadReadings: asyncHandler(async (req, res) => {
        try {
            const { from, to } = req.query;

            let query = {};

            // Build date range query if provided
            if (from || to) {
                query.timestamp = {};
                if (from) {
                    query.timestamp.$gte = new Date(from);
                }
                if (to) {
                    const toDate = new Date(to);
                    // Set to end of day
                    toDate.setHours(23, 59, 59, 999);
                    query.timestamp.$lte = toDate;
                }
            }

            const readings = await Sensor.find(query).sort({ timestamp: -1 });
            res.json({ success: true, data: readings });
        } catch (error) {
            console.error('Error downloading readings:', error);
            res.status(500).json({
                success: false,
                message: 'Error downloading readings',
                error: error.message
            });
        }
    }),

    // New controller method for air temperature and humidity only
    storeAirTempHumidity: asyncHandler(async (req, res) => {
        try {
            const { airTemp, humidity } = req.body;

            // Validate input data
            if (airTemp === undefined || humidity === undefined) {
                return res.status(400).json({
                    success: false,
                    message: 'Both airTemp and humidity values are required'
                });
            }

            // Helper function to get sensor status
            const getSensorStatus = async (sensorType, value) => {
                return await SensorConfig.getSensorStatus(sensorType, value);
            };

            // Get the latest reading to preserve other sensor values with timeout check
            const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
            const SENSOR_TIMEOUT = 10000; // 10 seconds timeout
            const now = new Date();

            // Create base readings with timeout checks
            let baseReadings = {
                ph: {
                    value: 0,
                    status: await getSensorStatus('ph', 0)
                },
                ec: {
                    value: 0,
                    status: await getSensorStatus('ec', 0)
                },
                waterTemp: {
                    value: 0,
                    status: await getSensorStatus('waterTemp', 0)
                },
                waterLevel: {
                    value: 0,
                    status: await getSensorStatus('waterLevel', 0)
                }
            };

            // If we have latest readings, check if they're recent enough to preserve
            if (latestReading && latestReading.readings) {
                const lastReadingTime = new Date(latestReading.timestamp);
                const timeDiff = now - lastReadingTime;

                // Only preserve if readings are recent (within timeout)
                if (timeDiff <= SENSOR_TIMEOUT) {
                    if (latestReading.readings.ph && latestReading.readings.ph.value !== undefined) {
                        baseReadings.ph.value = latestReading.readings.ph.value;
                        baseReadings.ph.status = await getSensorStatus('ph', latestReading.readings.ph.value);
                        if (latestReading.readings.ph.raw_adc) baseReadings.ph.raw_adc = latestReading.readings.ph.raw_adc;
                        if (latestReading.readings.ph.voltage) baseReadings.ph.voltage = latestReading.readings.ph.voltage;
                    }

                    if (latestReading.readings.ec && latestReading.readings.ec.value !== undefined) {
                        baseReadings.ec.value = latestReading.readings.ec.value;
                        baseReadings.ec.status = await getSensorStatus('ec', latestReading.readings.ec.value);
                        if (latestReading.readings.ec.raw_adc) baseReadings.ec.raw_adc = latestReading.readings.ec.raw_adc;
                        if (latestReading.readings.ec.voltage) baseReadings.ec.voltage = latestReading.readings.ec.voltage;
                    }

                    if (latestReading.readings.waterTemp && latestReading.readings.waterTemp.value !== undefined) {
                        baseReadings.waterTemp.value = latestReading.readings.waterTemp.value;
                        baseReadings.waterTemp.status = await getSensorStatus('waterTemp', latestReading.readings.waterTemp.value);
                    }

                    if (latestReading.readings.waterLevel && latestReading.readings.waterLevel.value !== undefined) {
                        baseReadings.waterLevel.value = latestReading.readings.waterLevel.value;
                        baseReadings.waterLevel.status = await getSensorStatus('waterLevel', latestReading.readings.waterLevel.value);
                        if (latestReading.readings.waterLevel.percentage) baseReadings.waterLevel.percentage = latestReading.readings.waterLevel.percentage;
                        if (latestReading.readings.waterLevel.volume) baseReadings.waterLevel.volume = latestReading.readings.waterLevel.volume;
                        if (latestReading.readings.waterLevel.totalVolume) baseReadings.waterLevel.totalVolume = latestReading.readings.waterLevel.totalVolume;
                    }
                }
            }

            // Create air temp and humidity data objects with timestamps
            const airTempData = {
                value: parseFloat(airTemp),
                status: await getSensorStatus('airTemp', parseFloat(airTemp)),
                timestamp: now // Add current timestamp
            };

            const humidityData = {
                value: parseFloat(humidity),
                status: await getSensorStatus('humidity', parseFloat(humidity)),
                timestamp: now // Add current timestamp
            };

            // Create a new reading with updated air temp and humidity
            const reading = await Sensor.create({
                deviceId: 'SENSOR001',
                readings: {
                    ...baseReadings,
                    airTemp: airTempData,
                    humidity: humidityData
                },
                timestamp: new Date()
            });

            // Broadcast the air temp and humidity update via WebSocket
            try {
                const { broadcastTempHumUpdate } = require('../services/websocket');
                broadcastTempHumUpdate({
                    airTemp: airTempData,
                    humidity: humidityData
                });
            } catch (wsError) {
                // WebSocket broadcast failed silently
            }

            res.status(201).json({
                success: true,
                message: 'Air temperature and humidity data stored successfully',
                data: reading
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error storing air temperature and humidity data',
                error: error.message
            });
        }
    }),

    //  endpoint methods for pH calibration
    calibratePHSensor: asyncHandler(async (req, res) => {
        try {
            const { point, ph_value, voltage } = req.body;

            // Validate input
            if (!point || !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be "low", "mid", or "high".'
                });
            }

            if (ph_value === undefined || isNaN(parseFloat(ph_value)) ||
                parseFloat(ph_value) < 0 || parseFloat(ph_value) > 14) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid pH value. Must be a number between 0 and 14.'
                });
            }

            // Validate voltage if provided, or fetch from latest reading if not
            let voltageValue = null;
            if (voltage !== undefined) {
                voltageValue = parseFloat(voltage);
                if (isNaN(voltageValue) || voltageValue < 0 || voltageValue > 5) {
                    return res.status(400).json({
                        success: false,
                        message: 'Invalid voltage value. Must be a number between 0 and 5V.'
                    });
                }
            } else {
                // Get from latest sensor reading
                const latestReading = await Sensor.findOne().sort({ timestamp: -1 });

                if (!latestReading || !latestReading.readings.ph ||
                    latestReading.readings.ph.voltage === undefined) {
                    return res.status(400).json({
                        success: false,
                        message: 'No pH voltage data available. Please ensure the sensor is connected and sending data.'
                    });
                }

                voltageValue = latestReading.readings.ph.voltage;
            }

            // Find or create calibration record
            let phCalibration = await PhCalibration.findOne({ isActive: true });

            if (!phCalibration) {
                phCalibration = new PhCalibration({
                    isActive: true,
                    calibrationPoints: {
                        low: { calibrated: false },
                        mid: { calibrated: false },
                        high: { calibrated: false }
                    },
                    calibrationCurve: {
                        useVoltage: true
                    }
                });
            }

            // Update the calibration point
            phCalibration.calibrationPoints[point] = {
                voltage: voltageValue,
                ph_value: parseFloat(ph_value),
                calibrated: true
            };

            // Mark as calibrated if we have at least two points
            const calibratedPoints = Object.values(phCalibration.calibrationPoints)
                .filter(pt => pt.calibrated === true);

            phCalibration.isCalibrated = calibratedPoints.length >= 2;
            phCalibration.lastUpdated = new Date();

            // If we have all three points, store the values
            if (phCalibration.calibrationPoints.low.calibrated &&
                phCalibration.calibrationPoints.mid.calibrated &&
                phCalibration.calibrationPoints.high.calibrated) {

                phCalibration.calibrationCurve.volt_low = phCalibration.calibrationPoints.low.voltage;
                phCalibration.calibrationCurve.volt_neutral = phCalibration.calibrationPoints.mid.voltage;
                phCalibration.calibrationCurve.volt_high = phCalibration.calibrationPoints.high.voltage;
                phCalibration.calibrationCurve.ph_low = phCalibration.calibrationPoints.low.ph_value;
                phCalibration.calibrationCurve.ph_neutral = phCalibration.calibrationPoints.mid.ph_value;
                phCalibration.calibrationCurve.ph_high = phCalibration.calibrationPoints.high.ph_value;
            }

            // Save the calibration
            await phCalibration.save();

            // Return success response
            res.status(200).json({
                success: true,
                message: `pH sensor calibration recorded for ${point} point`,
                data: {
                    point,
                    voltage: voltageValue,
                    ph_value: parseFloat(ph_value),
                    isCalibrated: phCalibration.isCalibrated,
                    timestamp: phCalibration.lastUpdated
                }
            });
        } catch (error) {
            console.error('pH calibration error:', error);
            res.status(500).json({
                success: false,
                message: 'Server error during pH sensor calibration',
                error: error.message
            });
        }
    }),

    // Keep these methods for reference/dashboard display, but they won't be used for actual pH calculation
    getPHCalibration: asyncHandler(async (req, res) => {
        try {
            // Find the active calibration
            const phCalibration = await PhCalibration.findOne({ isActive: true });

            if (!phCalibration) {
                return res.status(200).json({
                    success: true,
                    data: {
                        exists: false,
                        isCalibrated: false,
                        message: 'No pH calibration data found'
                    }
                });
            }

            // Return the calibration data
            res.status(200).json({
                success: true,
                data: {
                    exists: true,
                    isCalibrated: phCalibration.isCalibrated,
                    calibrationPoints: phCalibration.calibrationPoints,
                    calibrationCurve: phCalibration.calibrationCurve,
                    lastUpdated: phCalibration.lastUpdated
                }
            });
        } catch (error) {
            console.error('Error fetching pH calibration data:', error);
            res.status(500).json({
                success: false,
                message: 'Error fetching pH calibration data',
                error: error.message
            });
        }
    }),

    // Simplified to just reset the stored calibration data
    resetPHCalibration: asyncHandler(async (req, res) => {
        try {
            // Delete all active calibrations
            await PhCalibration.deleteMany({ isActive: true });

            // Create a new default calibration
            const newCalibration = new PhCalibration({
                isActive: true,
                calibrationPoints: {
                    low: { calibrated: false },
                    mid: { calibrated: false },
                    high: { calibrated: false }
                },
                isCalibrated: false
            });

            await newCalibration.save();

            res.status(200).json({
                success: true,
                message: 'pH calibration reset successfully'
            });
        } catch (error) {
            console.error('Error resetting pH calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Error resetting pH calibration',
                error: error.message
            });
        }
    }),

    // New method for water level calibration
    calibrateWaterLevelSensor: asyncHandler(async (req, res) => {
        try {
            const {
                emptyReading,
                fullReading
            } = req.body;

            // Validate calibration readings
            // For ultrasonic sensors, empty reading (distance when empty) should be GREATER than full reading (distance when full)
            if (emptyReading === undefined || isNaN(parseFloat(emptyReading)) || parseFloat(emptyReading) < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid empty reading. Must be a non-negative number in cm.'
                });
            }

            if (fullReading === undefined || isNaN(parseFloat(fullReading)) || parseFloat(fullReading) < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid full reading. Must be a non-negative number in cm.'
                });
            }

            // For ultrasonic sensors, empty reading should be greater than full reading
            if (parseFloat(emptyReading) <= parseFloat(fullReading)) {
                return res.status(400).json({
                    success: false,
                    message: 'For ultrasonic sensors, empty reading must be greater than full reading (since empty means a larger distance to the water surface).'
                });
            }

            // Deactivate all existing calibrations
            await WaterCalibration.updateMany({}, { isActive: false });

            // Create new calibration
            const calibration = await WaterCalibration.create({
                calibration: {
                    emptyReading: parseFloat(emptyReading),
                    fullReading: parseFloat(fullReading)
                },
                isActive: true
            });

            res.status(200).json({
                success: true,
                message: 'Water level sensor calibrated successfully',
                data: {
                    calibration
                }
            });
        } catch (error) {
            console.error('Water level calibration error:', error);
            res.status(500).json({
                success: false,
                message: 'Server error during water level sensor calibration',
                error: error.message
            });
        }
    }),

    // Add a new method to get water level calibration
    getWaterLevelCalibration: asyncHandler(async (req, res) => {
        try {
            // Get the active water calibration
            const calibration = await WaterCalibration.findOne({ isActive: true });

            if (!calibration) {
                return res.status(200).json({
                    success: true,
                    data: {
                        exists: false,
                        // Default values that will be used if no calibration exists
                        defaults: {
                            emptyReading: 0,
                            fullReading: 0
                        }
                    }
                });
            }

            // Return the calibration data in a format the frontend can use
            res.status(200).json({
                success: true,
                data: {
                    exists: true,
                    calibration: {
                        emptyReading: calibration.calibration.emptyReading,
                        fullReading: calibration.calibration.fullReading,
                        lastUpdated: calibration.lastUpdated
                    }
                }
            });
        } catch (error) {
            console.error('Error getting water level calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error getting water level calibration',
                error: error.message
            });
        }
    }),

    // New method to start a server-controlled pH calibration session
    startPHCalibrationSession: asyncHandler(async (req, res) => {
        try {
            const { point, target_ph, current_voltage, device_id, request_id } = req.body;
            console.log(`[pH Calibration] Session start request: point=${point}, pH=${target_ph}, requestId=${request_id}`);

            // If request_id is provided, validate and remove it from pending requests
            if (request_id && request_id.length > 0) {
                console.log(`[pH Calibration] Checking for request ID: ${request_id}`);
                // Check if it exists
                if (pendingCalibrationRequests.has(request_id)) {
                    console.log(`[pH Calibration] Found and removing request ID: ${request_id}`);
                    // Delete it as it's now being processed
                    pendingCalibrationRequests.delete(request_id);
                } else {
                    console.log(`[pH Calibration] Request ID not found: ${request_id}`);
                }
            }

            // Validate inputs
            if (!point || !['low', 'mid', 'high'].includes(point)) {
                console.log(`[pH Calibration] Invalid point: ${point}`);
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be "low", "mid", or "high".'
                });
            }

            if (target_ph === undefined || isNaN(parseFloat(target_ph)) ||
                parseFloat(target_ph) < 0 || parseFloat(target_ph) > 14) {
                console.log(`[pH Calibration] Invalid pH value: ${target_ph}`);
                return res.status(400).json({
                    success: false,
                    message: 'Invalid pH value. Must be a number between 0 and 14.'
                });
            }

            // Generate a unique session ID
            const calibrationId = crypto.randomUUID();

            // Create a new calibration session
            const session = {
                id: calibrationId,
                point,
                targetPh: parseFloat(target_ph),
                startTime: Date.now(),
                deviceId: device_id || 'ESP32_HYDRO_01',
                lastUpdated: Date.now(),
                voltageReadings: [],
                phReadings: [],
                status: 'starting',
                stabilityCount: 0,
                lastStableVoltage: null,
                readyToComplete: false,
            };

            // Store initial voltage if provided
            if (current_voltage) {
                session.voltageReadings.push({
                    voltage: parseFloat(current_voltage),
                    timestamp: Date.now()
                });
            }

            // Store the session
            activeCalibrations.set(calibrationId, session);

            console.log(`[pH Calibration] Started session ${calibrationId} for point ${point}, target pH ${target_ph}`);

            // Return success with session ID
            res.status(201).json({
                success: true,
                message: `pH calibration session started for ${point} point (target: ${target_ph})`,
                data: {
                    calibrationId,
                    point,
                    targetPh: parseFloat(target_ph),
                    startTime: session.startTime
                }
            });
        } catch (error) {
            console.error('[pH Calibration] Error starting pH calibration session:', error);
            res.status(500).json({
                success: false,
                message: 'Server error starting calibration session',
                error: error.message
            });
        }
    }),

    // Update pH calibration session status
    updatePHCalibrationStatus: asyncHandler(async (req, res) => {
        try {
            const { calibrationId, voltage, ph, status, uptime_ms, elapsed_ms } = req.body;

            if (!activeCalibrations.has(calibrationId)) {
                return res.status(404).json({
                    success: false,
                    message: 'Calibration session not found'
                });
            }

            const session = activeCalibrations.get(calibrationId);
            session.lastUpdated = Date.now();
            const elapsedTime = Date.now() - session.startTime;

            if (voltage !== undefined) {
                session.voltageReadings.push({
                    voltage: parseFloat(voltage),
                    timestamp: Date.now()
                });

                if (session.voltageReadings.length > 10) {
                    session.voltageReadings.shift();
                }
            }

            if (ph !== undefined) {
                session.phReadings.push({
                    ph: parseFloat(ph),
                    timestamp: Date.now()
                });

                if (session.phReadings.length > 10) {
                    session.phReadings.shift();
                }
            }

            if (status) {
                session.status = status;
            }

            const isStable = checkCalibrationStability(session);
            const forceComplete = elapsedTime > 180000; // 3 minutes timeout

            const response = {
                success: true,
                message: 'Status updated',
                data: {
                    calibrationId,
                    status: session.status,
                    elapsed: elapsedTime,
                    stable: isStable,
                    action: 'continue'
                }
            };

            if (session.readyToComplete || status === 'timeout' || forceComplete) {
                session.readyToComplete = true;
                const finalVoltage = calculateFinalVoltage(session);
                const saved = await saveCalibrationPoint(session.point, session.targetPh, finalVoltage);

                if (saved) {
                    response.data.action = 'complete';
                    response.data.point = session.point;
                    response.data.ph_value = session.targetPh;
                    response.data.voltage = finalVoltage;

                    setTimeout(() => {
                        activeCalibrations.delete(calibrationId);
                    }, 5000);
                } else {
                    response.success = false;
                    response.message = 'Failed to save calibration point';
                }
            }

            res.json(response);
        } catch (error) {
            console.error('Error updating calibration status:', error);
            res.status(500).json({
                success: false,
                message: 'Server error updating calibration status',
                error: error.message
            });
        }
    }),

    // Manually complete pH calibration session
    completePHCalibration: asyncHandler(async (req, res) => {
        try {
            const { calibrationId, sessionId, voltage, ph_value, point, status, completion_time } = req.body;

            // Handle both old format (calibrationId) and new format (sessionId)
            const actualSessionId = sessionId || calibrationId;

            // If we have sessionId, try to find it in active calibrations
            if (actualSessionId && activeCalibrations.has(actualSessionId)) {
                const session = activeCalibrations.get(actualSessionId);
                const finalVoltage = voltage || calculateFinalVoltage(session);
                await saveCalibrationPoint(session.point, session.targetPh, finalVoltage);
                activeCalibrations.delete(actualSessionId);

                return res.json({
                    success: true,
                    message: 'Calibration completed successfully',
                    data: {
                        point: session.point,
                        ph_value: session.targetPh,
                        voltage: finalVoltage
                    }
                });
            }

            // Handle direct ESP32 completion (when ESP32 completes locally)
            if (point && ph_value !== undefined && voltage !== undefined) {
                console.log(`[pH Calibration] Direct ESP32 completion: ${point} point, pH=${ph_value}, voltage=${voltage}`);

                // Validate the point and values
                if (!['low', 'mid', 'high'].includes(point)) {
                    return res.status(400).json({
                        success: false,
                        message: 'Invalid calibration point'
                    });
                }

                if (isNaN(parseFloat(ph_value)) || isNaN(parseFloat(voltage))) {
                    return res.status(400).json({
                        success: false,
                        message: 'Invalid pH value or voltage'
                    });
                }

                // Save the calibration point directly
                const saved = await saveCalibrationPoint(point, parseFloat(ph_value), parseFloat(voltage));

                if (saved) {
                    // Clear any pending requests for this point
                    for (const [reqId, request] of pendingCalibrationRequests.entries()) {
                        if (request.type === 'ph' && request.point === point) {
                            pendingCalibrationRequests.delete(reqId);
                        }
                    }

                    return res.json({
                        success: true,
                        message: `pH calibration completed for ${point} point`,
                        data: {
                            point,
                            ph_value: parseFloat(ph_value),
                            voltage: parseFloat(voltage)
                        }
                    });
                } else {
                    return res.status(500).json({
                        success: false,
                        message: 'Failed to save calibration data'
                    });
                }
            }

            // If no valid session or direct data found
            return res.status(400).json({
                success: false,
                message: 'No valid calibration session or data provided'
            });

        } catch (error) {
            console.error('[pH Calibration] Error completing calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error completing calibration',
                error: error.message
            });
        }
    }),

    // Store pH calibration request from frontend
    // Store pH calibration request from frontend
    storePHCalibrationRequest: asyncHandler(async (req, res) => {
        try {
            const { point, ph_value } = req.body;
            console.log(`[pH Calibration] Received calibration request: point=${point}, ph_value=${ph_value}`);

            // Validate point
            if (!point || !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be "low", "mid", or "high"'
                });
            }

            // Validate pH value
            if (ph_value === undefined || isNaN(parseFloat(ph_value)) || parseFloat(ph_value) < 0 || parseFloat(ph_value) > 14) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid pH value. Must be between 0 and 14'
                });
            }

            const sessionId = crypto.randomUUID();
            const currentTime = Date.now();

            // Create simple stabilization session
            const stabilizationSession = {
                id: sessionId,
                point,
                ph_value: parseFloat(ph_value),
                timestamp: currentTime,
                status: 'stabilizing',
                stabilizationStartTime: currentTime,
                stabilizationEndTime: currentTime + 30000, // Fixed 30 seconds
            };

            phStabilizationSessions.set(sessionId, stabilizationSession);

            console.log(`[pH Calibration] Started 30-second stabilization for ${point} point: ${ph_value} pH`);

            // Simple 30-second timeout to move to calibration sessions
            const timeoutId = setTimeout(() => {
                if (phStabilizationSessions.has(sessionId)) {
                    const session = phStabilizationSessions.get(sessionId);

                    const calibrationRequest = {
                        id: session.id,
                        point: session.point,
                        ph_value: session.ph_value,
                        timestamp: Date.now(),
                        status: 'pending',
                        stabilizationCompleted: true
                    };

                    phCalibrationSessions.set(sessionId, calibrationRequest);
                    phStabilizationSessions.delete(sessionId);

                    console.log(`[pH Calibration] Stabilization complete, moved to calibration sessions: ${session.point}`);
                }
            }, 30000);

            stabilizationSession.timeoutId = timeoutId;

            res.status(200).json({
                success: true,
                message: 'pH calibration stabilization started',
                data: {
                    sessionId,
                    point,
                    ph_value: parseFloat(ph_value),
                    stabilizationTime: 30,
                    status: 'stabilizing'
                }
            });
        } catch (error) {
            console.error('[pH Calibration] Error starting stabilization:', error);
            res.status(500).json({
                success: false,
                message: 'Server error starting pH calibration stabilization',
                error: error.message
            });
        }
    }),


    // Check for pending pH calibration requests
    checkForPendingCalibration: asyncHandler(async (req, res) => {
        try {
            const { device_id, current_voltage } = req.body;
            // Find the oldest pending calibration request (after stabilization)
            let oldestSession = null;
            let oldestSessionId = null;
            let oldestTimestamp = Infinity;

            for (const [sessionId, session] of phCalibrationSessions.entries()) {
                if (session.status === 'pending' && session.timestamp < oldestTimestamp) {
                    oldestTimestamp = session.timestamp;
                    oldestSession = session;
                    oldestSessionId = sessionId;
                }
            }

            if (oldestSession) {
                // Mark as active and proceed with calibration
                oldestSession.status = 'active';
                oldestSession.lastUpdated = Date.now();

                console.log(`[pH Calibration] Found pending calibration: ${oldestSession.point} point, pH: ${oldestSession.ph_value}`);

                return res.json({
                    success: true,
                    message: 'Pending calibration found',
                    data: {
                        pending: true,
                        id: oldestSessionId,
                        point: oldestSession.point,
                        ph: oldestSession.ph_value,
                        timestamp: oldestSession.timestamp
                    }
                });
            }

            return res.json({
                success: true,
                message: 'No pending calibration requests',
                data: {
                    pending: false
                }
            });
        } catch (error) {
            console.error('[pH Calibration] Error checking for pending calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error checking for pending calibration',
                error: error.message
            });
        }
    }),

    // Get pH calibration status for specific point
    getCalibrationStatusForPoint: asyncHandler(async (req, res) => {
        try {
            const { point } = req.params;

            if (!point || !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point'
                });
            }

            // Check stabilization sessions first
            const stabilizingSessions = Array.from(phStabilizationSessions.values())
                .filter(session => session.point === point && session.status === 'stabilizing');

            if (stabilizingSessions.length > 0) {
                const session = stabilizingSessions[0];
                const elapsedTime = Date.now() - session.stabilizationStartTime;
                const remainingTime = Math.max(0, session.stabilizationEndTime - Date.now());

                return res.json({
                    success: true,
                    status: 'stabilizing',
                    message: `Stabilizing ${point} point`,
                    data: {
                        point,
                        sessionId: session.id,
                        targetPh: session.ph_value,
                        elapsedTime: Math.floor(elapsedTime / 1000),
                        remainingTime: Math.floor(remainingTime / 1000),
                        stabilityAchieved: session.stabilityAchieved
                    }
                });
            }

            // Check active calibration sessions (using phCalibrationSessions like EC)
            const activeSessions = Array.from(phCalibrationSessions.values())
                .filter(session => session.point === point && session.status === 'active');

            if (activeSessions.length > 0) {
                const session = activeSessions[0];
                const elapsedTime = Date.now() - session.timestamp;

                return res.json({
                    success: true,
                    status: 'active',
                    message: `Calibration in progress for ${point} point`,
                    data: {
                        point,
                        sessionId: session.id,
                        targetPh: session.ph_value,
                        elapsedTime: Math.floor(elapsedTime / 1000),
                        maxTime: 180
                    }
                });
            }

            // Check pending calibration sessions (using phCalibrationSessions like EC)
            const pendingSessions = Array.from(phCalibrationSessions.values())
                .filter(session => session.point === point && session.status === 'pending');

            if (pendingSessions.length > 0) {
                return res.json({
                    success: true,
                    status: 'pending',
                    message: `Calibration pending for ${point} point`,
                    data: {
                        point,
                        targetPh: pendingSessions[0].ph_value
                    }
                });
            }

            // Check existing calibration in database
            const phCalibration = await PhCalibration.findOne({ isActive: true });
            if (phCalibration && phCalibration.calibrationPoints[point]?.calibrated) {
                return res.json({
                    success: true,
                    status: 'completed',
                    message: `Calibration completed for ${point} point`,
                    data: {
                        point,
                        ph_value: phCalibration.calibrationPoints[point].ph_value,
                        voltage: phCalibration.calibrationPoints[point].voltage,
                        lastUpdated: phCalibration.lastUpdated
                    }
                });
            }

            return res.json({
                success: true,
                status: 'not-found',
                message: `No calibration found for ${point} point`,
                data: { point }
            });
        } catch (error) {
            console.error('[pH Calibration] Error checking calibration status:', error);
            res.status(500).json({
                success: false,
                message: 'Server error checking calibration status',
                error: error.message
            });
        }
    }),

    // EC sensor calibration
    calibrateECSensor: asyncHandler(async (req, res) => {
        try {
            const { point, ec_value, raw_adc } = req.body;

            if (!point || !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be "low", "mid", or "high".'
                });
            }

            if (ec_value === undefined || isNaN(parseFloat(ec_value)) || parseFloat(ec_value) < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid EC value. Must be a non-negative number.'
                });
            }

            let rawAdcValue = null;
            if (raw_adc !== undefined) {
                rawAdcValue = parseFloat(raw_adc);
            } else {
                const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
                if (!latestReading || !latestReading.readings.ec || latestReading.readings.ec.raw_adc === undefined) {
                    return res.status(400).json({
                        success: false,
                        message: 'No EC raw_adc reading available. Please provide raw_adc value.'
                    });
                }
                rawAdcValue = latestReading.readings.ec.raw_adc;
            }

            let ecCalibration = await EcCalibration.findOne({ isActive: true });

            if (!ecCalibration) {
                ecCalibration = new EcCalibration({
                    isActive: true,
                    calibrationPoints: {
                        low: { calibrated: false },
                        mid: { calibrated: false },
                        high: { calibrated: false }
                    }
                });
            }

            ecCalibration.calibrationPoints[point] = {
                raw_adc: rawAdcValue,
                ec_value: parseFloat(ec_value),
                calibrated: true
            };

            const lowPoint = ecCalibration.calibrationPoints.low;
            const midPoint = ecCalibration.calibrationPoints.mid;
            const highPoint = ecCalibration.calibrationPoints.high;

            ecCalibration.isCalibrated = lowPoint.calibrated && midPoint.calibrated && highPoint.calibrated;
            ecCalibration.lastUpdated = new Date();

            await ecCalibration.save();

            res.status(200).json({
                success: true,
                message: `EC sensor calibration recorded for ${point} point`,
                data: {
                    point,
                    raw_adc: rawAdcValue,
                    ec_value: parseFloat(ec_value),
                    isCalibrated: ecCalibration.isCalibrated,
                    timestamp: ecCalibration.lastUpdated
                }
            });
        } catch (error) {
            console.error('EC calibration error:', error);
            res.status(500).json({
                success: false,
                message: 'Server error during EC sensor calibration',
                error: error.message
            });
        }
    }),

    getECCalibration: asyncHandler(async (req, res) => {
        try {
            const ecCalibration = await EcCalibration.findOne({ isActive: true });

            if (!ecCalibration) {
                return res.status(200).json({
                    success: true,
                    data: {
                        exists: false,
                        isCalibrated: false,
                        message: 'No EC calibration data found'
                    }
                });
            }

            res.status(200).json({
                success: true,
                data: {
                    exists: true,
                    isCalibrated: ecCalibration.isCalibrated,
                    calibrationPoints: ecCalibration.calibrationPoints,
                    calibrationCurve: ecCalibration.calibrationCurve,
                    lastUpdated: ecCalibration.lastUpdated
                }
            });
        } catch (error) {
            console.error('Error fetching EC calibration data:', error);
            res.status(500).json({
                success: false,
                message: 'Error fetching EC calibration data',
                error: error.message
            });
        }
    }),

    resetECCalibration: asyncHandler(async (req, res) => {
        try {
            const { point } = req.body;

            if (point && !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point'
                });
            }

            let ecCalibration = await EcCalibration.findOne({ isActive: true });

            if (!ecCalibration) {
                // Create new calibration if none exists
                ecCalibration = new EcCalibration({
                    isActive: true,
                    calibrationPoints: {
                        low: { calibrated: false },
                        mid: { calibrated: false },
                        high: { calibrated: false }
                    },
                    isCalibrated: false
                });
            }

            if (point) {
                // Reset specific point
                ecCalibration.calibrationPoints[point] = {
                    raw_adc: undefined,
                    ec_value: undefined,
                    calibrated: false
                };

                // Update overall calibration status
                const calibratedPoints = Object.values(ecCalibration.calibrationPoints)
                    .filter(pt => pt.calibrated === true);
                ecCalibration.isCalibrated = calibratedPoints.length >= 2;

                console.log(`[EC Calibration] Reset ${point} calibration point`);
            } else {
                // Reset all points
                ecCalibration.calibrationPoints = {
                    low: { calibrated: false },
                    mid: { calibrated: false },
                    high: { calibrated: false }
                };
                ecCalibration.isCalibrated = false;

                console.log('[EC Calibration] Reset all calibration points');
            }

            ecCalibration.lastUpdated = new Date();
            await ecCalibration.save();

            // Clear any active sessions for the reset point(s)
            if (point) {
                for (const [sessionId, session] of ecCalibrationSessions.entries()) {
                    if (session.point === point) {
                        ecCalibrationSessions.delete(sessionId);
                    }
                }
            } else {
                ecCalibrationSessions.clear();
            }

            res.status(200).json({
                success: true,
                message: point ?
                    `EC calibration reset for ${point} point` :
                    'All EC calibration points reset successfully'
            });
        } catch (error) {
            console.error('[EC Calibration] Error resetting calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Error resetting EC calibration',
                error: error.message
            });
        }
    }),
    // Store EC calibration request
    storeECCalibrationRequest: asyncHandler(async (req, res) => {
        try {
            const { point, ec_value } = req.body;

            if (!point || !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be "low", "mid", or "high"'
                });
            }

            if (ec_value === undefined || isNaN(parseFloat(ec_value)) || parseFloat(ec_value) < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid EC value. Must be a positive number'
                });
            }

            const sessionId = crypto.randomUUID();
            const currentTime = Date.now();

            // Create simple stabilization session
            const stabilizationSession = {
                id: sessionId,
                point,
                ec_value: parseFloat(ec_value),
                timestamp: currentTime,
                status: 'stabilizing',
                stabilizationStartTime: currentTime,
                stabilizationEndTime: currentTime + 30000, // Fixed 30 seconds
            };

            ecStabilizationSessions.set(sessionId, stabilizationSession);

            console.log(`[EC Calibration] Started 30-second stabilization for ${point} point: ${ec_value} mS/cm`);


            const timeoutId = setTimeout(() => {
                if (ecStabilizationSessions.has(sessionId)) {
                    const session = ecStabilizationSessions.get(sessionId);

                    // Move directly to EC calibration sessions
                    const calibrationRequest = {
                        id: session.id,
                        point: session.point,
                        ec_value: session.ec_value,
                        timestamp: Date.now(),
                        status: 'pending',
                        stabilizationCompleted: true
                    };

                    ecCalibrationSessions.set(sessionId, calibrationRequest);
                    ecStabilizationSessions.delete(sessionId);

                    console.log(`[EC Calibration] Stabilization complete, moved to calibration queue: ${session.point}`);
                }
            }, 30000);

            // Store timeout ID in session for potential cancellation
            stabilizationSession.timeoutId = timeoutId;

            res.status(200).json({
                success: true,
                message: 'EC calibration stabilization started',
                data: {
                    sessionId,
                    point,
                    ec_value: parseFloat(ec_value),
                    stabilizationTime: 30,
                    status: 'stabilizing'
                }
            });
        } catch (error) {
            console.error('[EC Calibration] Error starting stabilization:', error);
            res.status(500).json({
                success: false,
                message: 'Server error starting EC calibration stabilization',
                error: error.message
            });
        }
    }),
    // Get EC calibration session status
    getECCalibrationStatus: asyncHandler(async (req, res) => {
        try {
            const { sessionId } = req.params;

            if (!ecCalibrationSessions.has(sessionId)) {
                return res.status(404).json({
                    success: false,
                    message: 'Calibration session not found'
                });
            }

            const session = ecCalibrationSessions.get(sessionId);

            res.status(200).json({
                success: true,
                data: {
                    status: session.status,
                    point: session.point,
                    ec_value: session.ec_value,
                    timestamp: session.timestamp,
                    lastUpdated: session.lastUpdated,
                    elapsedMs: session.elapsedMs,
                    currentReading: session.currentReading
                }
            });
        } catch (error) {
            console.error('Error checking EC calibration status:', error);
            res.status(500).json({
                success: false,
                message: 'Server error checking EC calibration status',
                error: error.message
            });
        }
    }),

    // Complete EC calibration session
    completeECCalibration: asyncHandler(async (req, res) => {
        try {
            const { sessionId, voltage, ec_value, status, point } = req.body;

            if (!sessionId || !ecCalibrationSessions.has(sessionId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid or expired calibration session'
                });
            }

            const session = ecCalibrationSessions.get(sessionId);

            // Validate completion data
            if (voltage === undefined || isNaN(parseFloat(voltage))) {
                return res.status(400).json({
                    success: false,
                    message: 'Valid voltage reading required for calibration completion'
                });
            }

            const finalVoltage = parseFloat(voltage);
            const finalEcValue = ec_value !== undefined ? parseFloat(ec_value) : session.ec_value;
            const calibrationPoint = point || session.point;

            console.log(`[EC Calibration] Completing calibration for ${calibrationPoint} point: EC=${finalEcValue}, Voltage=${finalVoltage}`);

            // Save to database
            await saveEcCalibrationPoint(calibrationPoint, finalEcValue, null, finalVoltage);

            // Remove completed session
            ecCalibrationSessions.delete(sessionId);

            // Check if full calibration is complete
            const ecCalibration = await EcCalibration.findOne({ isActive: true });
            const isFullyCalibrated = ecCalibration &&
                ecCalibration.calibrationPoints.low.calibrated &&
                ecCalibration.calibrationPoints.mid.calibrated &&
                ecCalibration.calibrationPoints.high.calibrated;

            res.json({
                success: true,
                message: `EC calibration completed successfully for ${calibrationPoint} point`,
                data: {
                    point: calibrationPoint,
                    ec_value: finalEcValue,
                    voltage: finalVoltage,
                    isFullyCalibrated,
                    timestamp: new Date()
                }
            });
        } catch (error) {
            console.error('[EC Calibration] Error completing calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error completing calibration',
                error: error.message
            });
        }
    }),

    // Get EC calibration status for specific point
    getECCalibrationStatusForPoint: asyncHandler(async (req, res) => {
        try {
            const { point } = req.params;

            if (!point || !['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point'
                });
            }

            // Check stabilization sessions first
            const stabilizingSessions = Array.from(ecStabilizationSessions.values())
                .filter(session => session.point === point && session.status === 'stabilizing');

            if (stabilizingSessions.length > 0) {
                const session = stabilizingSessions[0];
                const elapsedTime = Date.now() - session.stabilizationStartTime;
                const remainingTime = Math.max(0, session.stabilizationEndTime - Date.now());

                return res.json({
                    success: true,
                    status: 'stabilizing',
                    message: `Stabilizing ${point} point`,
                    data: {
                        point,
                        sessionId: session.id,
                        targetEc: session.ec_value,
                        elapsedTime: Math.floor(elapsedTime / 1000),
                        remainingTime: Math.floor(remainingTime / 1000),
                        stabilityAchieved: session.stabilityAchieved
                    }
                });
            }

            // Check active calibration sessions
            const activeSessions = Array.from(ecCalibrationSessions.values())
                .filter(session => session.point === point && session.status === 'active');

            if (activeSessions.length > 0) {
                const session = activeSessions[0];
                const elapsedTime = Date.now() - session.timestamp;

                return res.json({
                    success: true,
                    status: 'active',
                    message: `Calibration in progress for ${point} point`,
                    data: {
                        point,
                        sessionId: session.id,
                        targetEc: session.ec_value,
                        elapsedTime: Math.floor(elapsedTime / 1000),
                        maxTime: 180
                    }
                });
            }

            // Check pending calibration sessions
            const pendingSessions = Array.from(ecCalibrationSessions.values())
                .filter(session => session.point === point && session.status === 'pending');

            if (pendingSessions.length > 0) {
                return res.json({
                    success: true,
                    status: 'pending',
                    message: `Calibration pending for ${point} point`,
                    data: {
                        point,
                        targetEc: pendingSessions[0].ec_value
                    }
                });
            }

            // Check existing calibration in database
            const ecCalibration = await EcCalibration.findOne({ isActive: true });
            if (ecCalibration && ecCalibration.calibrationPoints[point]?.calibrated) {
                return res.json({
                    success: true,
                    status: 'completed',
                    message: `Calibration completed for ${point} point`,
                    data: {
                        point,
                        ec_value: ecCalibration.calibrationPoints[point].ec_value,
                        voltage: ecCalibration.calibrationPoints[point].voltage,
                        lastUpdated: ecCalibration.lastUpdated
                    }
                });
            }

            return res.json({
                success: true,
                status: 'not-found',
                message: `No calibration found for ${point} point`,
                data: { point }
            });
        } catch (error) {
            console.error('[EC Calibration] Error checking calibration status:', error);
            res.status(500).json({
                success: false,
                message: 'Server error checking calibration status',
                error: error.message
            });
        }
    }),

    // Check for pending EC calibration
    checkForECPendingCalibration: asyncHandler(async (req, res) => {
        try {
            const { device_id, current_voltage } = req.body;

            // Find the oldest pending calibration request (after stabilization)
            let oldestSession = null;
            let oldestSessionId = null;
            let oldestTimestamp = Infinity;

            for (const [sessionId, session] of ecCalibrationSessions.entries()) {
                if (session.status === 'pending' && session.timestamp < oldestTimestamp) {
                    oldestTimestamp = session.timestamp;
                    oldestSession = session;
                    oldestSessionId = sessionId;
                }
            }

            if (oldestSession) {
                oldestSession.status = 'active';
                oldestSession.lastUpdated = Date.now();

                console.log(`[EC Calibration] Found pending calibration: ${oldestSession.point} point, EC: ${oldestSession.ec_value}`);

                return res.json({
                    success: true,
                    message: 'Pending calibration found',
                    data: {
                        pending: true,
                        id: oldestSessionId,
                        point: oldestSession.point,
                        ec: oldestSession.ec_value,
                        timestamp: oldestSession.timestamp
                    }
                });
            }

            return res.json({
                success: true,
                message: 'No pending calibration requests',
                data: {
                    pending: false
                }
            });
        } catch (error) {
            console.error('[EC Calibration] Error checking for pending calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error checking for pending calibration',
                error: error.message
            });
        }
    }),
    // Calculate environmental averages
    getEnvironmentalAverage: asyncHandler(async (req, res) => {
        try {
            const { startDate, endDate } = req.query;

            if (!startDate || !endDate) {
                return res.status(400).json({
                    success: false,
                    message: 'startDate and endDate parameters are required'
                });
            }

            const start = new Date(startDate);
            const end = new Date(endDate);

            const readings = await Sensor.aggregate([
                {
                    $match: {
                        timestamp: {
                            $gte: start,
                            $lte: end
                        }
                    }
                },
                {
                    $group: {
                        _id: null,
                        avgAirTemp: {
                            $avg: {
                                $cond: [
                                    { $gt: ["$readings.airTemp.value", 0] },
                                    "$readings.airTemp.value",
                                    null
                                ]
                            }
                        },
                        avgHumidity: {
                            $avg: {
                                $cond: [
                                    { $gt: ["$readings.humidity.value", 0] },
                                    "$readings.humidity.value",
                                    null
                                ]
                            }
                        },
                        avgPh: {
                            $avg: {
                                $cond: [
                                    { $gt: ["$readings.ph.value", 0] },
                                    "$readings.ph.value",
                                    null
                                ]
                            }
                        },
                        avgEc: {
                            $avg: {
                                $cond: [
                                    { $gt: ["$readings.ec.value", 0] },
                                    "$readings.ec.value",
                                    null
                                ]
                            }
                        },
                        avgWaterTemp: {
                            $avg: {
                                $cond: [
                                    { $gt: ["$readings.waterTemp.value", 0] },
                                    "$readings.waterTemp.value",
                                    null
                                ]
                            }
                        },
                        dataCount: { $sum: 1 }
                    }
                }
            ]);

            if (readings.length === 0) {
                return res.json({
                    success: true,
                    message: 'No sensor data found for the specified date range',
                    data: {
                        airTemp: 0,
                        humidity: 0,
                        ph: 0,
                        ec: 0,
                        waterTemp: 0,
                        dataPoints: 0
                    }
                });
            }

            const result = readings[0];

            const environmentalData = {
                airTemp: result.avgAirTemp || 0,
                humidity: result.avgHumidity || 0,
                ph: result.avgPh || 0,
                ec: result.avgEc || 0,
                waterTemp: result.avgWaterTemp || 0,
                dataPoints: result.dataCount || 0
            };

            res.json({
                success: true,
                message: 'Environmental averages calculated successfully',
                data: environmentalData
            });

        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error calculating environmental averages',
                error: error.message
            });
        }
    }),

    // Update EC calibration session status
    updateECCalibrationStatus: asyncHandler(async (req, res) => {
        try {
            const { sessionId, raw_adc, voltage, ec_value, status, elapsed_ms } = req.body;

            if (!ecCalibrationSessions.has(sessionId)) {
                return res.status(404).json({
                    success: false,
                    message: 'Calibration session not found'
                });
            }

            const session = ecCalibrationSessions.get(sessionId);

            session.lastUpdated = Date.now();
            session.currentReading = {
                raw_adc: parseFloat(raw_adc),
                voltage: parseFloat(voltage),
                ec_value: ec_value ? parseFloat(ec_value) : session.ec_value
            };
            session.elapsedMs = elapsed_ms;

            if (!session.voltageReadings) {
                session.voltageReadings = [];
                session.stabilityCount = 0;
            }

            if (raw_adc) {
                session.voltageReadings.push({
                    raw_adc: parseFloat(raw_adc),
                    timestamp: Date.now()
                });

                if (session.voltageReadings.length > 10) {
                    session.voltageReadings.shift();
                }
            }

            let response = {
                success: true,
                message: 'Status updated',
                data: {
                    sessionId,
                    status: session.status,
                    elapsed: elapsed_ms,
                    action: 'continue'
                }
            };

            if (status === 'completed' || status === 'timeout') {
                session.status = 'completed';
                session.raw_adc = parseFloat(raw_adc);
                session.voltage = parseFloat(voltage);

                const saved = await saveEcCalibrationPoint(session.point, session.ec_value, parseFloat(raw_adc), parseFloat(voltage));

                if (saved) {
                    response.data.action = 'complete';
                    response.data.point = session.point;
                    response.data.ec_value = session.ec_value;
                    response.data.raw_adc = parseFloat(raw_adc);
                    response.data.voltage = parseFloat(voltage);

                    setTimeout(() => {
                        ecCalibrationSessions.delete(sessionId);
                    }, 5000);
                }
            }

            res.json(response);
        } catch (error) {
            console.error('Error updating EC calibration status:', error);
            res.status(500).json({
                success: false,
                message: 'Server error updating calibration status',
                error: error.message
            });
        }
    }),
    cleanupOldSessions: () => {
        const now = Date.now();
        const MAX_AGE = 10 * 60 * 1000; // 10 minutes

        // Clean pH stabilization sessions
        for (const [sessionId, session] of phStabilizationSessions.entries()) {
            if (now - session.timestamp > MAX_AGE) {
                phStabilizationSessions.delete(sessionId);
            }
        }

        // Clean EC stabilization sessions
        for (const [sessionId, session] of ecStabilizationSessions.entries()) {
            if (now - session.timestamp > MAX_AGE) {
                ecStabilizationSessions.delete(sessionId);
            }
        }

        // Clean pending calibration requests
        for (const [sessionId, session] of pendingCalibrationRequests.entries()) {
            if (now - session.timestamp > MAX_AGE) {
                pendingCalibrationRequests.delete(sessionId);
            }
        }

        // Clean EC calibration sessions
        for (const [sessionId, session] of ecCalibrationSessions.entries()) {
            if (now - session.timestamp > MAX_AGE) {
                ecCalibrationSessions.delete(sessionId);
            }
        }
    },
    // Add this new method for admin sensor testing
    testSensors: asyncHandler(async (req, res) => {
        try {
            const { readings = {} } = req.body;

            // Validate that at least one reading is provided
            if (!readings.ph && !readings.ec && !readings.waterTemp && !readings.waterLevel &&
                !readings.airTemp && !readings.humidity) {
                return res.status(400).json({
                    success: false,
                    message: 'At least one sensor reading must be provided'
                });
            }

            // Helper function to get sensor status
            const getSensorStatus = async (sensorType, value) => {
                return await SensorConfig.getSensorStatus(sensorType, value);
            };

            // Get the latest reading to preserve values not being tested
            const latestReading = await Sensor.findOne().sort({ timestamp: -1 });

            // Build the reading object, preserving existing values where not provided
            const readingsObject = {};

            // Handle pH
            if (readings.ph !== undefined) {
                let ph_value = parseFloat(readings.ph);
                if (isNaN(ph_value) || ph_value < 0 || ph_value > 14) {
                    ph_value = 0;
                }
                readingsObject.ph = {
                    value: ph_value,
                    status: await getSensorStatus('ph', ph_value)
                };
            } else if (latestReading?.readings?.ph) {
                readingsObject.ph = latestReading.readings.ph;
            } else {
                readingsObject.ph = {
                    value: 0,
                    status: await getSensorStatus('ph', 0)
                };
            }

            // Handle EC
            if (readings.ec !== undefined) {
                let ec_value = parseFloat(readings.ec);
                if (isNaN(ec_value) || ec_value < 0) {
                    ec_value = 0;
                }
                readingsObject.ec = {
                    value: ec_value,
                    status: await getSensorStatus('ec', ec_value)
                };
            } else if (latestReading?.readings?.ec) {
                readingsObject.ec = latestReading.readings.ec;
            } else {
                readingsObject.ec = {
                    value: 0,
                    status: await getSensorStatus('ec', 0)
                };
            }

            // Handle Water Temperature
            if (readings.waterTemp !== undefined) {
                let water_temp = parseFloat(readings.waterTemp);
                if (isNaN(water_temp) || water_temp < -50 || water_temp > 100) {
                    water_temp = 0;
                }
                readingsObject.waterTemp = {
                    value: water_temp,
                    status: await getSensorStatus('waterTemp', water_temp)
                };
            } else if (latestReading?.readings?.waterTemp) {
                readingsObject.waterTemp = latestReading.readings.waterTemp;
            } else {
                readingsObject.waterTemp = {
                    value: 0,
                    status: await getSensorStatus('waterTemp', 0)
                };
            }

            // Handle Water Level
            if (readings.waterLevel !== undefined) {
                let water_level = parseFloat(readings.waterLevel);
                if (isNaN(water_level) || water_level < 0) {
                    water_level = 0;
                }
                readingsObject.waterLevel = {
                    value: water_level,
                    status: await getSensorStatus('waterLevel', water_level)
                };

                // Calculate water level percentage if calibration exists
                const waterCalibration = await WaterCalibration.findOne({ isActive: true });
                if (waterCalibration && water_level > 0) {
                    const percentage = waterCalibration.calculateWaterPercentage(water_level);
                    readingsObject.waterLevel.percentage = percentage;
                    // Update status based on percentage instead of raw distance
                    readingsObject.waterLevel.status = await getSensorStatus('waterLevel', percentage);
                }
            } else if (latestReading?.readings?.waterLevel) {
                readingsObject.waterLevel = latestReading.readings.waterLevel;
            } else {
                readingsObject.waterLevel = {
                    value: 0,
                    status: await getSensorStatus('waterLevel', 0)
                };
            }

            // Handle Air Temperature
            if (readings.airTemp !== undefined) {
                let air_temp = parseFloat(readings.airTemp);
                if (isNaN(air_temp)) {
                    air_temp = 0;
                }
                readingsObject.airTemp = {
                    value: air_temp,
                    status: await getSensorStatus('airTemp', air_temp),
                    timestamp: new Date()
                };
            } else if (latestReading?.readings?.airTemp) {
                readingsObject.airTemp = latestReading.readings.airTemp;
            } else {
                readingsObject.airTemp = {
                    value: 0,
                    status: await getSensorStatus('airTemp', 0),
                    timestamp: new Date()
                };
            }

            // Handle Humidity
            if (readings.humidity !== undefined) {
                let humidity_value = parseFloat(readings.humidity);
                if (isNaN(humidity_value) || humidity_value < 0 || humidity_value > 100) {
                    humidity_value = 0;
                }
                readingsObject.humidity = {
                    value: humidity_value,
                    status: await getSensorStatus('humidity', humidity_value),
                    timestamp: new Date()
                };
            } else if (latestReading?.readings?.humidity) {
                readingsObject.humidity = latestReading.readings.humidity;
            } else {
                readingsObject.humidity = {
                    value: 0,
                    status: await getSensorStatus('humidity', 0),
                    timestamp: new Date()
                };
            }

            // Create the sensor reading
            const reading = await Sensor.create({
                deviceId: 'TEST_SENSOR',
                readings: readingsObject,
                timestamp: new Date()
            });

            // Broadcast realtime update via WebSocket
            try {
                const { broadcastSensorUpdate } = require('../services/websocket');
                broadcastSensorUpdate(readingsObject);
            } catch (wsError) {
                // WebSocket broadcast failed silently
            }

            // Check sensor status and create notifications if needed
            try {
                await NotificationController.checkSensorStatus(reading.readings);
            } catch (notificationError) {
                // Don't fail the sensor data storage if notification fails
            }

            res.status(201).json({
                success: true,
                message: 'Test sensor data stored successfully',
                data: reading
            });

        } catch (error) {
            console.error('Error in sensor testing:', error);
            res.status(500).json({
                success: false,
                message: 'Error storing test sensor data',
                error: error.message
            });
        }
    }),

    cancelPHCalibration: asyncHandler(async (req, res) => {
        try {
            const { point, sessionId } = req.body;

            console.log(`[pH Calibration] Cancel request received: point=${point}, sessionId=${sessionId}`);

            let cancelled = false;
            let cancelledFrom = '';

            // Check stabilization sessions first
            if (sessionId && phStabilizationSessions.has(sessionId)) {
                const session = phStabilizationSessions.get(sessionId);
                if (session.timeoutId) {
                    clearTimeout(session.timeoutId);
                }
                phStabilizationSessions.delete(sessionId);
                cancelled = true;
                cancelledFrom = 'stabilization';
                console.log(`[pH Calibration] Cancelled from stabilization: ${sessionId}`);
            }

            // Check pending calibration requests
            if (sessionId && pendingCalibrationRequests.has(sessionId)) {
                const request = pendingCalibrationRequests.get(sessionId);
                if (request.type === 'ph') {
                    pendingCalibrationRequests.delete(sessionId);
                    cancelled = true;
                    cancelledFrom = 'pending';
                    console.log(`[pH Calibration] Cancelled from pending: ${sessionId}`);
                }
            }

            // If no sessionId provided, try to find by point
            if (!cancelled && point) {
                // Cancel from stabilization sessions by point
                for (const [id, session] of phStabilizationSessions.entries()) {
                    if (session.point === point) {
                        if (session.timeoutId) {
                            clearTimeout(session.timeoutId);
                        }
                        phStabilizationSessions.delete(id);
                        cancelled = true;
                        cancelledFrom = 'stabilization';
                        console.log(`[pH Calibration] Cancelled by point from stabilization: ${point}`);
                        break;
                    }
                }

                // Cancel from pending requests by point
                if (!cancelled) {
                    for (const [id, request] of pendingCalibrationRequests.entries()) {
                        if (request.type === 'ph' && request.point === point) {
                            pendingCalibrationRequests.delete(id);
                            cancelled = true;
                            cancelledFrom = 'pending';
                            console.log(`[pH Calibration] Cancelled by point from pending: ${point}`);
                            break;
                        }
                    }
                }
            }

            if (cancelled) {
                res.json({
                    success: true,
                    message: `pH calibration cancelled from ${cancelledFrom} phase`,
                    data: { point, cancelledFrom }
                });
            } else {
                res.status(404).json({
                    success: false,
                    message: 'No active pH calibration found to cancel'
                });
            }

        } catch (error) {
            console.error('[pH Calibration] Error cancelling calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error cancelling pH calibration',
                error: error.message
            });
        }
    }),

    cancelECCalibration: asyncHandler(async (req, res) => {
        try {
            const { point, sessionId } = req.body;

            console.log(`[EC Calibration] Cancel request received: point=${point}, sessionId=${sessionId}`);

            let cancelled = false;
            let cancelledFrom = '';

            // Check stabilization sessions first
            if (sessionId && ecStabilizationSessions.has(sessionId)) {
                const session = ecStabilizationSessions.get(sessionId);
                if (session.timeoutId) {
                    clearTimeout(session.timeoutId);
                }
                ecStabilizationSessions.delete(sessionId);
                cancelled = true;
                cancelledFrom = 'stabilization';
                console.log(`[EC Calibration] Cancelled from stabilization: ${sessionId}`);
            }

            // Check EC calibration sessions
            if (sessionId && ecCalibrationSessions.has(sessionId)) {
                ecCalibrationSessions.delete(sessionId);
                cancelled = true;
                cancelledFrom = 'pending';
                console.log(`[EC Calibration] Cancelled from pending: ${sessionId}`);
            }

            // If no sessionId provided, try to find by point
            if (!cancelled && point) {
                // Cancel from stabilization sessions by point
                for (const [id, session] of ecStabilizationSessions.entries()) {
                    if (session.point === point) {
                        if (session.timeoutId) {
                            clearTimeout(session.timeoutId);
                        }
                        ecStabilizationSessions.delete(id);
                        cancelled = true;
                        cancelledFrom = 'stabilization';
                        console.log(`[EC Calibration] Cancelled by point from stabilization: ${point}`);
                        break;
                    }
                }

                // Cancel from EC calibration sessions by point
                if (!cancelled) {
                    for (const [id, session] of ecCalibrationSessions.entries()) {
                        if (session.point === point) {
                            ecCalibrationSessions.delete(id);
                            cancelled = true;
                            cancelledFrom = 'pending';
                            console.log(`[EC Calibration] Cancelled by point from pending: ${point}`);
                            break;
                        }
                    }
                }
            }

            if (cancelled) {
                res.json({
                    success: true,
                    message: `EC calibration cancelled from ${cancelledFrom} phase`,
                    data: { point, cancelledFrom }
                });
            } else {
                res.status(404).json({
                    success: false,
                    message: 'No active EC calibration found to cancel'
                });
            }

        } catch (error) {
            console.error('[EC Calibration] Error cancelling calibration:', error);
            res.status(500).json({
                success: false,
                message: 'Server error cancelling EC calibration',
                error: error.message
            });
        }
    }),

    // Simplified calibration endpoints - ESP32 handles calculations
    simplifiedPHCalibration: asyncHandler(async (req, res) => {
        try {
            const { point, ph_value, voltage } = req.body;

            if (!point || !ph_value || !voltage) {
                return res.status(400).json({
                    success: false,
                    message: 'Missing required fields: point, ph_value, voltage'
                });
            }

            if (!['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be low, mid, or high'
                });
            }

            let phCalibration = await PhCalibration.findOne({ isActive: true });
            if (!phCalibration) {
                phCalibration = new PhCalibration();
            }

            // Store calibration point
            phCalibration.calibrationPoints[point] = {
                voltage: parseFloat(voltage),
                ph_value: parseFloat(ph_value),
                calibrated: true
            };

            // Check if calibrated (need at least 2 points)
            const calibratedPoints = Object.values(phCalibration.calibrationPoints)
                .filter(pt => pt.calibrated === true);
            phCalibration.isCalibrated = calibratedPoints.length >= 2;
            phCalibration.lastUpdated = new Date();

            await phCalibration.save();

            res.status(200).json({
                success: true,
                message: `pH ${point} point calibrated`,
                data: {
                    point,
                    voltage: parseFloat(voltage),
                    ph_value: parseFloat(ph_value),
                    isCalibrated: phCalibration.isCalibrated
                }
            });
        } catch (error) {
            console.error('pH calibration error:', error);
            res.status(500).json({
                success: false,
                message: 'pH calibration failed',
                error: error.message
            });
        }
    }),

    // Simplified EC calibration
    simplifiedECCalibration: asyncHandler(async (req, res) => {
        try {
            const { point, ec_value, voltage } = req.body;

            if (!point || !ec_value || !voltage) {
                return res.status(400).json({
                    success: false,
                    message: 'Missing required fields: point, ec_value, voltage'
                });
            }

            if (!['low', 'mid', 'high'].includes(point)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid calibration point. Must be low, mid, or high'
                });
            }

            let ecCalibration = await EcCalibration.findOne({ isActive: true });
            if (!ecCalibration) {
                ecCalibration = new EcCalibration();
            }

            // Store calibration point
            ecCalibration.calibrationPoints[point] = {
                voltage: parseFloat(voltage),
                ec_value: parseFloat(ec_value),
                calibrated: true
            };

            // Check if calibrated (need all 3 points for EC)
            const calibratedPoints = Object.values(ecCalibration.calibrationPoints)
                .filter(pt => pt.calibrated === true);
            ecCalibration.isCalibrated = calibratedPoints.length >= 3;
            ecCalibration.lastUpdated = new Date();

            await ecCalibration.save();

            res.status(200).json({
                success: true,
                message: `EC ${point} point calibrated`,
                data: {
                    point,
                    voltage: parseFloat(voltage),
                    ec_value: parseFloat(ec_value),
                    isCalibrated: ecCalibration.isCalibrated
                }
            });
        } catch (error) {
            console.error('EC calibration error:', error);
            res.status(500).json({
                success: false,
                message: 'EC calibration failed',
                error: error.message
            });
        }
    }),

};

setInterval(() => {
    SensorController.cleanupOldSessions();
}, 5 * 60 * 1000);

// Check if pH calibration readings are stable
function checkCalibrationStability(session) {
    if (session.voltageReadings.length < 5) {
        return false;
    }

    const elapsedTime = Date.now() - session.startTime;
    if (elapsedTime < 30000) {
        return false;
    }

    const recentReadings = session.voltageReadings.slice(-5);
    const voltages = recentReadings.map(r => r.voltage);

    const min = Math.min(...voltages);
    const max = Math.max(...voltages);
    const avg = voltages.reduce((sum, v) => sum + v, 0) / voltages.length;

    const stabilityThreshold = 0.03;
    const variation = max - min;

    const isStable = variation < stabilityThreshold;

    if (isStable) {
        session.stabilityCount++;
        session.lastStableVoltage = avg;

        if (session.stabilityCount >= 3) {
            session.readyToComplete = true;
            return true;
        }
    } else {
        if (session.stabilityCount > 0) {
            session.stabilityCount = 0;
        }
    }

    return false;
}
// Calculate final voltage from readings
function calculateFinalVoltage(session) {
    if (session.readyToComplete && session.voltageReadings.length >= 5) {
        const recentReadings = session.voltageReadings.slice(-5);
        const voltages = recentReadings.map(r => r.voltage);
        return voltages.reduce((sum, v) => sum + v, 0) / voltages.length;
    }

    if (session.voltageReadings.length > 0) {
        return session.voltageReadings[session.voltageReadings.length - 1].voltage;
    }

    return 0;
}
// Save pH calibration point to database
async function saveCalibrationPoint(point, ph_value, voltage) {
    try {
        let phCalibration = await PhCalibration.findOne({ isActive: true });

        if (!phCalibration) {
            phCalibration = new PhCalibration({
                isActive: true,
                calibrationPoints: {
                    low: { calibrated: false },
                    mid: { calibrated: false },
                    high: { calibrated: false }
                },
                calibrationCurve: {
                    useVoltage: true
                }
            });
        }

        phCalibration.calibrationPoints[point] = {
            voltage: voltage,
            ph_value: ph_value,
            calibrated: true
        };

        const calibratedPoints = Object.values(phCalibration.calibrationPoints)
            .filter(pt => pt.calibrated === true);

        phCalibration.isCalibrated = calibratedPoints.length >= 2;
        phCalibration.lastUpdated = new Date();

        const points = phCalibration.calibrationPoints;

        if (points.low.calibrated) {
            phCalibration.calibrationCurve.volt_low = points.low.voltage;
            phCalibration.calibrationCurve.ph_low = points.low.ph_value;
        }

        if (points.mid.calibrated) {
            phCalibration.calibrationCurve.volt_neutral = points.mid.voltage;
            phCalibration.calibrationCurve.ph_neutral = points.mid.ph_value;
        }

        if (points.high.calibrated) {
            phCalibration.calibrationCurve.volt_high = points.high.voltage;
            phCalibration.calibrationCurve.ph_high = points.high.ph_value;
        }

        await phCalibration.save();
        return true;
    } catch (error) {
        console.error('[Calibration] Error saving calibration point:', error);
        return false;
    }
}

// Save EC calibration point to database
async function saveEcCalibrationPoint(point, ec_value, raw_adc, voltage) {
    try {
        let ecCalibration = await EcCalibration.findOne({ isActive: true });

        if (!ecCalibration) {
            ecCalibration = new EcCalibration({
                isActive: true,
                calibrationPoints: {
                    low: { calibrated: false },
                    mid: { calibrated: false },
                    high: { calibrated: false }
                },
                isCalibrated: false
            });
        }

        // Update the specific calibration point
        ecCalibration.calibrationPoints[point] = {
            raw_adc: raw_adc || undefined,
            ec_value: parseFloat(ec_value),
            voltage: voltage || undefined,
            calibrated: true
        };

        // Check if we have enough points for calibration
        const calibratedPoints = Object.values(ecCalibration.calibrationPoints)
            .filter(pt => pt.calibrated === true);

        // Need at least 2 points, prefer all 3
        ecCalibration.isCalibrated = calibratedPoints.length >= 2;
        ecCalibration.lastUpdated = new Date();

        await ecCalibration.save();

        console.log(`[EC Calibration] Saved ${point} point: EC=${ec_value}, Voltage=${voltage}, Total calibrated points: ${calibratedPoints.length}`);

        return ecCalibration;
    } catch (error) {
        console.error('[EC Calibration] Error saving calibration point:', error);
        throw error;
    }
}

// Add simplified calibration endpoints to SensorController
SensorController.storePHCalibrationPoint = asyncHandler(async (req, res) => {
    try {
        console.log('[pH Calibration] storePHCalibrationPoint called with body:', req.body);
        const { point, ph_value, voltage } = req.body;

        // Validate input
        if (!point || !ph_value) {
            console.log('[pH Calibration] Missing required fields:', { point, ph_value });
            return res.status(400).json({
                success: false,
                message: 'Missing required fields: point, ph_value'
            });
        }

        // Validate point type
        if (!['low', 'mid', 'high'].includes(point)) {
            console.log('[pH Calibration] Invalid point type:', point);
            return res.status(400).json({
                success: false,
                message: 'Invalid point type. Must be low, mid, or high'
            });
        }

        // Validate pH value
        const phVal = parseFloat(ph_value);
        if (isNaN(phVal) || phVal < 0 || phVal > 14) {
            console.log('[pH Calibration] Invalid pH value:', ph_value);
            return res.status(400).json({
                success: false,
                message: 'Invalid pH value. Must be between 0 and 14'
            });
        }

        console.log('[pH Calibration] Looking for existing calibration...');
        // Find or create calibration record
        let calibration = await PhCalibration.findOne({ isActive: true });
        if (!calibration) {
            console.log('[pH Calibration] Creating new calibration record');
            calibration = new PhCalibration({
                isActive: true,
                calibrationPoints: {
                    low: { calibrated: false },
                    mid: { calibrated: false },
                    high: { calibrated: false }
                },
                calibrationCurve: {},
                isCalibrated: false
            });
        } else {
            console.log('[pH Calibration] Found existing calibration record');
        }

        // Ensure calibrationCurve exists
        if (!calibration.calibrationCurve) {
            console.log('[pH Calibration] Initializing calibrationCurve');
            calibration.calibrationCurve = {};
        }

        // Ensure calibrationPoints exists
        if (!calibration.calibrationPoints) {
            console.log('[pH Calibration] Initializing calibrationPoints');
            calibration.calibrationPoints = {
                low: { calibrated: false },
                mid: { calibrated: false },
                high: { calibrated: false }
            };
        }

        console.log('[pH Calibration] Updating calibration point:', point);
        // Update calibration point
        calibration.calibrationPoints[point] = {
            ph_value: phVal,
            voltage: voltage || undefined,
            calibrated: true
        };

        // Update calibration curve
        calibration.calibrationCurve[`ph_${point}`] = phVal;
        if (voltage) {
            calibration.calibrationCurve[`volt_${point}`] = parseFloat(voltage);
        }

        // Check if calibrated
        const calibratedPoints = Object.values(calibration.calibrationPoints)
            .filter(pt => pt.calibrated === true);
        calibration.isCalibrated = calibratedPoints.length >= 2;
        calibration.lastUpdated = new Date();

        console.log('[pH Calibration] Saving calibration to database...');
        await calibration.save();
        console.log('[pH Calibration] Calibration saved successfully');

        // Clear any stabilization sessions for this point
        for (const [sessionId, session] of phStabilizationSessions.entries()) {
            if (session.point === point) {
                phStabilizationSessions.delete(sessionId);
            }
        }

        // Clear any calibration sessions for this point
        for (const [sessionId, session] of phCalibrationSessions.entries()) {
            if (session.point === point) {
                phCalibrationSessions.delete(sessionId);
            }
        }

        const response = {
            success: true,
            message: `pH ${point} point calibrated successfully`,
            data: {
                point,
                ph_value: phVal,
                voltage,
                calibrated: true,
                totalCalibratedPoints: calibratedPoints.length,
                isCalibrated: calibration.isCalibrated
            }
        };

        console.log('[pH Calibration] Sending response:', response);
        res.json(response);

    } catch (error) {
        console.error('Error storing pH calibration point:', error);
        res.status(500).json({
            success: false,
            message: 'Error storing pH calibration point',
            error: error.message
        });
    }
});

SensorController.storeECCalibrationPoint = asyncHandler(async (req, res) => {
    try {
        const { point, ec_value, voltage, raw_adc } = req.body;

        // Validate input
        if (!point || !ec_value) {
            return res.status(400).json({
                success: false,
                message: 'Missing required fields: point, ec_value'
            });
        }

        // Validate point type
        if (!['low', 'mid', 'high'].includes(point)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid point type. Must be low, mid, or high'
            });
        }

        // Validate EC value
        const ecVal = parseFloat(ec_value);
        if (isNaN(ecVal) || ecVal < 0 || ecVal > 20) {
            return res.status(400).json({
                success: false,
                message: 'Invalid EC value. Must be between 0 and 20'
            });
        }

        // Find or create calibration record
        let calibration = await EcCalibration.findOne({ isActive: true });
        if (!calibration) {
            calibration = new EcCalibration({
                isActive: true,
                calibrationPoints: {
                    low: { calibrated: false },
                    mid: { calibrated: false },
                    high: { calibrated: false }
                },
                isCalibrated: false
            });
        }

        // Ensure calibrationPoints exists
        if (!calibration.calibrationPoints) {
            calibration.calibrationPoints = {
                low: { calibrated: false },
                mid: { calibrated: false },
                high: { calibrated: false }
            };
        }

        // Update calibration point
        calibration.calibrationPoints[point] = {
            ec_value: ecVal,
            voltage: voltage || undefined,
            raw_adc: raw_adc || undefined,
            calibrated: true
        };

        // Check if calibrated
        const calibratedPoints = Object.values(calibration.calibrationPoints)
            .filter(pt => pt.calibrated === true);
        calibration.isCalibrated = calibratedPoints.length >= 2;
        calibration.lastUpdated = new Date();

        await calibration.save();

        res.json({
            success: true,
            message: `EC ${point} point calibrated successfully`,
            data: {
                point,
                ec_value: ecVal,
                voltage,
                raw_adc,
                calibrated: true,
                totalCalibratedPoints: calibratedPoints.length,
                isCalibrated: calibration.isCalibrated
            }
        });

    } catch (error) {
        console.error('Error storing EC calibration point:', error);
        res.status(500).json({
            success: false,
            message: 'Error storing EC calibration point',
            error: error.message
        });
    }
});

// Data cleanup methods
SensorController.cleanupOldReadings = asyncHandler(async (req, res) => {
    try {
        const { retentionDays } = req.body;
        const retentionDaysNum = parseInt(retentionDays) || 30;

        // Calculate cutoff date
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - retentionDaysNum);

        // Delete old readings
        const { Reading } = require('../models/Reading');
        const result = await Reading.deleteMany({
            createdAt: { $lt: cutoffDate }
        });

        console.log(`Cleanup: Deleted ${result.deletedCount} readings older than ${retentionDaysNum} days`);

        res.json({
            success: true,
            message: `Deleted ${result.deletedCount} old readings`,
            data: {
                deletedCount: result.deletedCount,
                cutoffDate: cutoffDate.toISOString(),
                retentionDays: retentionDaysNum
            }
        });
    } catch (error) {
        console.error('Error cleaning up old readings:', error);
        res.status(500).json({
            success: false,
            message: 'Error cleaning up old readings',
            error: error.message
        });
    }
});

SensorController.clearAllReadings = asyncHandler(async (req, res) => {
    try {
        // Delete all readings
        const { Reading } = require('../models/Reading');
        const result = await Reading.deleteMany({});

        console.log(`Clear All: Deleted ${result.deletedCount} total readings`);

        res.json({
            success: true,
            message: `Deleted all ${result.deletedCount} readings`,
            data: {
                deletedCount: result.deletedCount,
                clearedAt: new Date().toISOString()
            }
        });
    } catch (error) {
        console.error('Error clearing all readings:', error);
        res.status(500).json({
            success: false,
            message: 'Error clearing all readings',
            error: error.message
        });
    }
});

// Add new sensor testing methods to SensorController
SensorController.startSensorTesting = asyncHandler(async (req, res) => {
    try {
        const sensorTestingService = require('../services/SensorTestingService');
        const config = req.body;

        const result = await sensorTestingService.startTesting(config);

        res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('Error starting sensor testing:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to start sensor testing'
        });
    }
});

// Stop continuous sensor testing
SensorController.stopSensorTesting = asyncHandler(async (req, res) => {
    try {
        const sensorTestingService = require('../services/SensorTestingService');

        const result = await sensorTestingService.stopTesting();

        res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('Error stopping sensor testing:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to stop sensor testing'
        });
    }
});

// Get sensor testing status
SensorController.getSensorTestingStatus = asyncHandler(async (req, res) => {
    try {
        const sensorTestingService = require('../services/SensorTestingService');

        const state = sensorTestingService.getState();

        res.status(200).json({
            success: true,
            data: state
        });
    } catch (error) {
        console.error('Error getting sensor testing status:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to get sensor testing status'
        });
    }
});

// Update sensor testing configuration (ranges only while running)
SensorController.updateSensorTestingConfig = asyncHandler(async (req, res) => {
    try {
        const sensorTestingService = require('../services/SensorTestingService');
        const { ranges } = req.body;

        if (!ranges || typeof ranges !== 'object') {
            return res.status(400).json({
                success: false,
                message: 'Ranges configuration is required'
            });
        }

        const result = await sensorTestingService.updateConfig(ranges);

        res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('Error updating sensor testing config:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to update sensor testing configuration'
        });
    }
});

module.exports = SensorController;
