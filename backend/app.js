const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const { PORT } = require('./config/config');
const bodyParser = require('body-parser');
const initializeActuators = require('./utils/initActuators');
const initializeSensors = require('./utils/initSensors');
const http = require('http');
const scheduler = require('./services/scheduler');
const ruleService = require('./services/ruleService');
const { initializeAutoDosing } = require('./services/autoDosing');
const fs = require('fs');
const path = require('path');
const { ensurePythonServerRunning } = require('./services/pythonBridge');
require('dotenv').config();

// Initialize express
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
const server = http.createServer(app);

// Enable CORS with specific configuration
app.use(cors({
    origin: [
        'http://localhost:8080',
        'http://192.168.1.8:8080', // Add your frontend URL explicitly
        process.env.VUE_NET_URL,
        `http://${process.env.VUE_NET_URL?.replace('http://', '') || ''}`
    ].filter(Boolean),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    credentials: true,
    maxAge: 86400
}));

// Connect to database and initialize actuators
connectDB()
    .then(async () => {
        console.log('MongoDB connection established');
        try {
            await initializeActuators();
            
        
            
            initializeAutoDosing();
            
            // Ensure Python model server is running
            try {
                await ensurePythonServerRunning();
                console.log('Python model server is running');
            } catch (error) {
                console.warn('Warning: Python model server could not be started:', error.message);
                console.warn('Plant analysis will fall back to JavaScript implementation');
            }
        } catch (error) {
            console.error('Error initializing system components:', error);
        }
    })
    .catch(err => {
        console.error('Database connection error:', err);
        process.exit(1);
    });

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Added body-parser middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));



// Add request timeout handling middleware
app.use((req, res, next) => {
  // Set a 30 second timeout for all requests
  req.setTimeout(30000, () => {
    console.error(`[Timeout] Request timed out: ${req.method} ${req.url}`);
    if (!res.headersSent) {
      res.status(408).json({
        success: false,
        message: 'Request timeout'
      });
    }
  });
  next();
});

// Ensure public directory exists
const publicDir = path.join(__dirname, 'public');
const plantImagesDir = path.join(publicDir, 'plant-images');

if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
    console.log('Created public directory');
}

if (!fs.existsSync(plantImagesDir)) {
    fs.mkdirSync(plantImagesDir, { recursive: true });
    console.log('Created plant-images directory');
}

// Serve static files
app.use('/plant-images', express.static(path.join(__dirname, 'public', 'plant-images')));
app.use(express.static(path.join(__dirname, 'public')));

// Initialize WebSocket services first - using the same server instance
const websocketService = require('./services/websocket');
websocketService.initWebSocket(server);

// Start services
scheduler.start();
ruleService.start(); // Start the rule service

// Routes
app.use('/api', require('./routes/api'));

// Add auto-dosing initialization with better error handling
try {
  // Initialize auto-dosing after WebSocket and other services are ready
  console.log('Initializing auto-dosing service...');
  const { initializeAutoDosing, restoreAutoDosingState } = require('./services/autoDosing');
  
  // First initialize the service
  initializeAutoDosing();
  
  // Then attempt to restore previous state if it exists
  restoreAutoDosingState().then(restored => {
    if (restored) {
      console.log('Auto-dosing state was successfully restored');
    } else {
      console.log('No previous auto-dosing state to restore');
    }
  }).catch(err => {
    console.error('Error restoring auto-dosing state:', err.message);
  });
} catch (error) {
  console.error('Failed to initialize auto-dosing service:', error.message);
  console.log('System will continue without auto-dosing functionality');
}

// Add graceful shutdown handler for auto-dosing
process.on('SIGINT', async () => {
  console.log('Received shutdown signal, cleaning up...');
  
  try {
    // Safely stop auto-dosing
    const ActuatorController = require('./controllers/ActuatorController');
    await ActuatorController.stopAutoDosing();
    console.log('Auto-dosing stopped successfully');
  } catch (error) {
    console.error('Error stopping auto-dosing:', error.message);
  }
  
  console.log('Shutdown complete');
  process.exit(0);
});

// Improve error handling middleware
app.use((err, req, res, next) => {
  console.error('Server Error:', err);
  console.error(err.stack);
  
  // Send appropriate status code based on error
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error',
    error: process.env.NODE_ENV === 'production' ? null : err.stack
  });
});

// IMPORTANT: Use a single server for both HTTP and WebSocket
const HOST = '0.0.0.0';
server.listen(PORT, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
    console.log(`WebSocket server available at ws://${HOST}:${PORT}`);
});
