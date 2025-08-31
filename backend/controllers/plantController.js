const Plant = require('../models/Plant');
const asyncHandler = require('express-async-handler');
const { analyzeImage, GROWTH_STAGES } = require('../services/plantAnalyzer');
const { generateRecommendations } = require('../services/Recommendation');
const { Sensor } = require('../models/Sensor'); // Ensure this is correct
const sharp = require('sharp'); 
const fs = require('fs');
const path = require('path');
const { analyzePlantImage } = require('../services/pythonBridge');

const plantController = {
getPlantStatus: asyncHandler(async (req, res) => {
    try {
        let plant = await Plant.findOne().sort({ lastChecked: -1 });
        
        if (plant) {
            // Calculate age based on start date
            if (plant.growthTracking?.startDate && plant.growthTracking.isActive) {
                const today = new Date();
                const startDate = new Date(plant.growthTracking.startDate);
                
                // Set both dates to start of day to avoid time zone issues
                today.setHours(0, 0, 0, 0);
                startDate.setHours(0, 0, 0, 0);
                
                const diffTime = today - startDate;
              const ageInDays = Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
                
                plant.metrics.age = Math.max(0, ageInDays);
                plant.growthTracking.currentDay = Math.max(0, ageInDays);
                await plant.save();
            }
            
            // Generate fresh recommendations based on current conditions
            try {
                const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
                
                if (latestReading && plant.predictions?.stageIndex !== undefined) {
                    const recommendations = await generateRecommendations(
                        plant.predictions.stageIndex,
                        {
                            ph: latestReading.ph,
                            ec: latestReading.ec,
                            waterTemp: latestReading.waterTemp,
                            humidity: latestReading.humidity,
                            waterLevel: latestReading.waterLevel
                        }
                    );
                    plant.recommendations = recommendations;
                    await plant.save();
                }
            } catch (error) {
                // Silent error handling
            }
        }
        
        res.status(200).json({ success: true, data: plant });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
}),


    updatePlantAnalysis: asyncHandler(async (req, res) => {
        try {
            const { growthStage, metrics } = req.body;
            
            let plant = await Plant.findOne().sort({ lastChecked: -1 });
            if (!plant) {
                plant = new Plant();
            }

            plant.growthStage = growthStage;
            plant.metrics = metrics;
            plant.lastChecked = new Date();

            await plant.save();
            res.status(200).json({ success: true, data: plant });
        } catch (error) {
            res.status(500).json({ success: false, message: error.message });
        }
    }),

    getPlantImage: asyncHandler(async (req, res) => {
        try {
            const { filename } = req.params;
            const imagePath = path.join(__dirname, '..', 'public', 'plant-images', filename);
            
            if (!fs.existsSync(imagePath)) {
                return res.status(404).json({
                    success: false,
                    message: 'Image not found'
                });
            }
            
            // Set proper headers for image serving
            const ext = path.extname(filename).toLowerCase();
            const mimeTypes = {
                '.jpg': 'image/jpeg',
                '.jpeg': 'image/jpeg',
                '.png': 'image/png',
                '.gif': 'image/gif',
                '.webp': 'image/webp'
            };
            
            const mimeType = mimeTypes[ext] || 'image/jpeg';
            res.setHeader('Content-Type', mimeType);
            res.setHeader('Cache-Control', 'public, max-age=31536000');
            
            const imageBuffer = fs.readFileSync(imagePath);
            res.send(imageBuffer);
        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Error serving image'
            });
        }
    }),

    analyzePlantImage: asyncHandler(async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'No image file provided'
                });
            }

            const imageBuffer = req.file.buffer;
            
            // Create images directory
            const imagesDir = path.join(__dirname, '..', 'public', 'plant-images');
            if (!fs.existsSync(imagesDir)) {
                fs.mkdirSync(imagesDir, { recursive: true });
            }
            
            const timestamp = Date.now();
            const filename = `plant_${timestamp}.jpg`;
            const thumbnailFilename = `plant_${timestamp}_thumb.jpg`;
            
            // Save high-quality image for analysis
            const fullSizeImage = await sharp(imageBuffer)
                .resize(600, 450, { 
                    fit: 'inside',
                    withoutEnlargement: true
                })
                .jpeg({ quality: 80, progressive: true })
                .toBuffer();
            
            const imagePath = path.join(imagesDir, filename);
            fs.writeFileSync(imagePath, fullSizeImage);
            
            // Create small thumbnail for MongoDB storage
            const thumbnailBuffer = await sharp(imageBuffer)
                .resize(120, 90, { 
                    fit: 'cover'
                })
                .jpeg({ 
                    quality: 50,
                    progressive: true 
                })
                .toBuffer();
            
            const thumbnailPath = path.join(imagesDir, thumbnailFilename);
            fs.writeFileSync(thumbnailPath, thumbnailBuffer);
            
            // Check thumbnail size and compress if needed
            let finalThumbnail = thumbnailBuffer;
            if (thumbnailBuffer.length / 1024 > 200) {
                finalThumbnail = await sharp(imageBuffer)
                    .resize(80, 60) 
                    .jpeg({ quality: 40 })
                    .toBuffer();
            }
            
            // Convert thumbnail to base64 for MongoDB storage
            const thumbnailBase64 = finalThumbnail.toString('base64');
            
            // Try Python model first
            let pythonPrediction;
            try {
                pythonPrediction = await analyzePlantImage(imageBuffer);
            } catch (pythonError) {
                pythonPrediction = null;
            }
            
            // Get JS analysis as backup
            const jsAnalysis = await analyzeImage(imageBuffer);
            
            // Create or update plant record
            let plant = await Plant.findOne().sort({ lastChecked: -1 });
            if (!plant) {
                plant = new Plant();
            }
            
            let calculatedAge = 0;
            if (plant.growthTracking?.startDate && plant.growthTracking.isActive) {
                const today = new Date();
                const startDate = new Date(plant.growthTracking.startDate);
                
                // Set both dates to start of day to avoid time zone issues
                today.setHours(0, 0, 0, 0);
                startDate.setHours(0, 0, 0, 0);
                
                const diffTime = today - startDate;
                calculatedAge = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                calculatedAge = Math.max(0, calculatedAge);
            }
            
            // Store previous image in history
            if (plant.image || plant.imageData) {
                const historyEntry = {
                    imageData: plant.imageData,
                    imagePath: plant.image,
                    thumbnailPath: plant.thumbnailPath,
                    growthStage: {
                        name: plant.growthStage?.name || 'Unknown',
                        color: plant.growthStage?.color || 'info',
                        stageIndex: plant.predictions?.stageIndex || 0
                    },
                    predictions: {
                        accuracy: plant.predictions?.accuracy || 0,
                        confidence: plant.predictions?.confidence || 0
                    },
                    timestamp: plant.lastChecked || new Date()
                };
                
                if (!plant.imageHistory) {
                    plant.imageHistory = [];
                }
                
                plant.imageHistory.unshift(historyEntry);
                
                // Keep only last 10 entries
                if (plant.imageHistory.length > 10) {
                    // Delete old image files before removing from array
                    const itemsToRemove = plant.imageHistory.slice(10);
                    for (const item of itemsToRemove) {
                        if (item.imagePath) {
                            const fullImagePath = path.join(__dirname, '..', 'public', item.imagePath);
                            if (fs.existsSync(fullImagePath)) {
                                fs.unlinkSync(fullImagePath);
                            }
                        }
                        if (item.thumbnailPath) {
                            const thumbPath = path.join(__dirname, '..', 'public', item.thumbnailPath);
                            if (fs.existsSync(thumbPath)) {
                                fs.unlinkSync(thumbPath);
                            }
                        }
                    }
                    plant.imageHistory = plant.imageHistory.slice(0, 10);
                }
            }
            
            // Determine growth stage
            const growthStageIndex = pythonPrediction ? pythonPrediction.growth_stage : jsAnalysis.rawData.modelOutput;
            
            plant.growthStage = GROWTH_STAGES[growthStageIndex];
            plant.metrics = { age: calculatedAge };
            
            // Set predictions
            if (pythonPrediction) {
                plant.predictions = {
                    stageIndex: pythonPrediction.growth_stage,
                    weekNumber: pythonPrediction.growth_stage,
                    rawValues: pythonPrediction.predictions,
                    percentages: pythonPrediction.predictions.map(p => parseFloat((p * 100).toFixed(2))),
                    labels: GROWTH_STAGES.map(stage => stage.name),
                    confidence: parseFloat((pythonPrediction.confidence * 100).toFixed(2)),
                    accuracy: parseFloat((pythonPrediction.confidence * 100).toFixed(1)),
                    source: 'python-model'
                };
            } else {
                plant.predictions = jsAnalysis.predictions;
            }
            
            // Generate recommendations
            try {
                const latestReading = await Sensor.findOne().sort({ timestamp: -1 });
                
                if (latestReading) {
                    const recommendations = await generateRecommendations(
                        growthStageIndex,
                        {
                            ph: latestReading.ph,
                            ec: latestReading.ec,
                            waterTemp: latestReading.waterTemp,
                            humidity: latestReading.humidity,
                            waterLevel: latestReading.waterLevel
                        }
                    );
                    plant.recommendations = recommendations;
                }
            } catch (error) {
                plant.recommendations = [];
            }
            
            // Save current image data
            plant.image = `/plant-images/${filename}`;
            plant.thumbnailPath = `/plant-images/${thumbnailFilename}`;
            plant.imageData = `data:image/jpeg;base64,${thumbnailBase64}`;
            plant.imageFormat = 'jpeg';
            plant.lastChecked = new Date();
            
            await plant.save();
            
            res.status(200).json({
                success: true,
                data: plant,
                modelSource: pythonPrediction ? 'python-keras' : 'javascript-simulation'
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: error.message || 'Failed to analyze plant image',
                error: process.env.NODE_ENV === 'production' ? null : error.stack
            });
        }
    }),

    getPlantImageHistory: asyncHandler(async (req, res) => {
        try {
            const plant = await Plant.findOne().sort({ lastChecked: -1 });
            if (!plant || !plant.imageHistory || plant.imageHistory.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'No plant image history found'
                });
            }
            
            res.status(200).json({
                success: true,
                data: plant.imageHistory
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: error.message || 'Failed to get plant image history'
            });
        }
    }),

    startGrowthTracking: asyncHandler(async (req, res) => {
        try {
            const { startDate } = req.body;
            
            if (!startDate) {
                return res.status(400).json({
                    success: false,
                    message: 'Start date is required'
                });
            }

            let plant = await Plant.findOne().sort({ lastChecked: -1 });
            if (!plant) {
                plant = new Plant();
            }

            plant.growthTracking = {
                startDate: new Date(startDate),
                isActive: true,
                currentDay: 1
            };

            await plant.save();

            res.status(200).json({
                success: true,
                message: 'Growth tracking started successfully',
                data: {
                    startDate: plant.growthTracking.startDate,
                    isActive: plant.growthTracking.isActive,
                    currentDay: plant.growthTracking.currentDay
                }
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: error.message || 'Failed to start growth tracking'
            });
        }
    }),

    stopGrowthTracking: asyncHandler(async (req, res) => {
        try {
            const plant = await Plant.findOne().sort({ lastChecked: -1 });
            
            if (!plant || !plant.growthTracking?.isActive) {
                return res.status(404).json({
                    success: false,
                    message: 'No active growth tracking found'
                });
            }

            plant.growthTracking.isActive = false;
            await plant.save();

            res.status(200).json({
                success: true,
                message: 'Growth tracking stopped successfully',
                data: plant.growthTracking
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: error.message || 'Failed to stop growth tracking'
            });
        }
    }),

getGrowthTrackingStatus: asyncHandler(async (req, res) => {
    try {
        const plant = await Plant.findOne().sort({ lastChecked: -1 });
        
        if (!plant || !plant.growthTracking) {
            return res.status(200).json({
                success: true,
                data: {
                    isActive: false,
                    startDate: null,
                    currentDay: 0
                }
            });
        }

        let currentDay = plant.growthTracking.currentDay;
        if (plant.growthTracking.isActive && plant.growthTracking.startDate) {
            const today = new Date();
            const startDate = new Date(plant.growthTracking.startDate);
            
            // Set both dates to start of day to avoid time zone issues
            today.setHours(0, 0, 0, 0);
            startDate.setHours(0, 0, 0, 0);
            
            const diffTime = today - startDate;
            currentDay = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            
            plant.growthTracking.currentDay = Math.max(0, currentDay);
            await plant.save();
        }

        res.status(200).json({
            success: true,
            data: {
                isActive: plant.growthTracking.isActive,
                startDate: plant.growthTracking.startDate,
                currentDay: currentDay
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to get growth tracking status'
        });
    }
}),

    resetGrowthTracking: asyncHandler(async (req, res) => {
        try {
            const plant = await Plant.findOne().sort({ lastChecked: -1 });
            
            if (!plant) {
                return res.status(404).json({
                    success: false,
                    message: 'No plant record found'
                });
            }

            plant.growthTracking = {
                startDate: null,
                isActive: false,
                currentDay: 0
            };

            await plant.save();

            res.status(200).json({
                success: true,
                message: 'Growth tracking reset successfully',
                data: plant.growthTracking
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                message: error.message || 'Failed to reset growth tracking'
            });
        }
    }),

    // Delete individual history images
deleteHistoryImage: asyncHandler(async (req, res) => {
    try {
        const { imageIndex } = req.params;
        const index = parseInt(imageIndex);
        
        if (isNaN(index)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid image index'
            });
        }
        
        const plant = await Plant.findOne().sort({ lastChecked: -1 });
        
        if (!plant || !plant.imageHistory || plant.imageHistory.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No plant image history found'
            });
        }
        
        if (index < 0 || index >= plant.imageHistory.length) {
            return res.status(400).json({
                success: false,
                message: 'Image index out of range'
            });
        }
        
        // Get the image to delete
        const imageToDelete = plant.imageHistory[index];
        
        // Delete physical files if they exist
        if (imageToDelete.imagePath) {
            const fullImagePath = path.join(__dirname, '..', 'public', imageToDelete.imagePath);
            
            if (fs.existsSync(fullImagePath)) {
                try {
                    fs.unlinkSync(fullImagePath);
                } catch (fileError) {
                    // Silent error handling
                }
            }
        }
        
        if (imageToDelete.thumbnailPath) {
            const thumbPath = path.join(__dirname, '..', 'public', imageToDelete.thumbnailPath);
            
            if (fs.existsSync(thumbPath)) {
                try {
                    fs.unlinkSync(thumbPath);
                } catch (fileError) {
                    // Silent error handling
                }
            }
        }
        
        // Remove from array
        plant.imageHistory.splice(index, 1);
        await plant.save();
        
        res.status(200).json({
            success: true,
            message: 'Image deleted successfully',
            data: {
                remainingCount: plant.imageHistory.length,
                imageHistory: plant.imageHistory
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to delete history image'
        });
    }
}),

// Clear all image history
clearImageHistory: asyncHandler(async (req, res) => {
    try {
        const plant = await Plant.findOne().sort({ lastChecked: -1 });
        
        if (!plant || !plant.imageHistory || plant.imageHistory.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No plant image history found'
            });
        }
        
        // Delete all physical files
        for (const item of plant.imageHistory) {
            if (item.imagePath) {
                const fullImagePath = path.join(__dirname, '..', 'public', item.imagePath);
                
                if (fs.existsSync(fullImagePath)) {
                    try {
                        fs.unlinkSync(fullImagePath);
                    } catch (fileError) {
                        // Silent error handling
                    }
                }
            }
            
            if (item.thumbnailPath) {
                const thumbPath = path.join(__dirname, '..', 'public', item.thumbnailPath);
                
                if (fs.existsSync(thumbPath)) {
                    try {
                        fs.unlinkSync(thumbPath);
                    } catch (fileError) {
                        // Silent error handling
                    }
                }
            }
        }
        
        // Clear the array
        const deletedCount = plant.imageHistory.length;
        plant.imageHistory = [];
        await plant.save();
        
        res.status(200).json({
            success: true,
            message: `All ${deletedCount} images cleared successfully`
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to clear image history'
        });
    }
}),
};
module.exports = plantController;