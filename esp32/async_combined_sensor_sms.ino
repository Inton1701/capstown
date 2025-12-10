#include <WiFi.h>
#include <ESPAsyncWebServer.h>
#include <AsyncTCP.h>
#include <DNSServer.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <Adafruit_ADS1X15.h>
#include <math.h>
#include <HardwareSerial.h>
#include <WebSocketsClient.h>
#include <LiquidCrystal_I2C.h>
// ----- PIN DEFINITIONS -----
#define TRIG_PIN 5     // Ultrasonic trigger
#define ECHO_PIN 18    // Ultrasonic echo
#define ONE_WIRE_BUS 4 // DS18B20 data
#define SIM900_TX 17
#define SIM900_RX 16

// ----- AP CONFIG -----
const char *AP_SSID = "ESP32_Sensor_Module_Config";
const char *AP_PASS = "12345678";
const byte DNS_PORT = 53;

// ----- SERVER OBJECTS -----
AsyncWebServer server(80);
DNSServer dns;
Preferences prefs;

HardwareSerial sim900(2);

// ----- SAVED SETTINGS -----
String cfgSSID, cfgPass;
String cfgAPI;
String cfgWebSocketURL;
int cfgPort;

// ----- SENSOR OBJECTS -----
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);
Adafruit_ADS1115 ads;
WebSocketsClient webSocket;
LiquidCrystal_I2C lcd(0x27, 20, 4);

unsigned long lastSMSCheck = 0;
bool smsBufferProcessing = false;

struct SMSMessage {
    String phoneNumber;
    String message;
    String messageId;
    int attempts;
    unsigned long nextRetry;
};

const int MAX_QUEUE_SIZE = 10;
SMSMessage messageQueue[MAX_QUEUE_SIZE];
int queueHead = 0;
int queueTail = 0;
int queueSize = 0;

bool simInitialized = false;
unsigned long lastStatusUpdate = 0;
unsigned long lastSMSFetch = 0;
const unsigned long STATUS_UPDATE_INTERVAL = 30000;  
const unsigned long SMS_FETCH_INTERVAL = 5000;      
const unsigned long SMS_CHECK_INTERVAL = 1000;       

String deviceId;

// ----- COMBINED CALIBRATION SYSTEM -----
// Hardware Configuration
const int phChannel = 0;
const int ecChannel = 1;
const int phSamples = 50;
const int ecSamples = 20;

// Calibration Structures
struct PHPoint
{
    float pH;
    float voltage;
    bool valid;
};

struct ECPoint
{
    float ec;
    float voltage;
    bool valid;
};

// Calibration Data
PHPoint phCalLow = {0, 0, false}, phCalMid = {0, 0, false}, phCalHigh = {0, 0, false};
ECPoint ecCalLow = {0, 0, false}, ecCalMid = {0, 0, false}, ecCalHigh = {0, 0, false};
bool phIsCalibrated = false;
bool ecIsCalibrated = false;

// API Endpoints
String phCalibEndpoint;
String phCalibCheckEndpoint;
String phCalibCompleteEndpoint;
String ecCalibEndpoint;
String ecCalibCompleteEndpoint;
String ecCalibCheckEndpoint;
String ecCalibParamsEndpoint;

// Timing Configuration
unsigned long sendInterval = 2000; // Now configurable via web interface
const unsigned long calibrationCheckInterval = 3000;
const unsigned long fastStabilizationTime = 30000;
const unsigned long maxCalibrationTime = 180000;
const unsigned long statusUpdateInterval = 2000;

// Manual calibration flags
bool manualPhCalibActive = false;
bool manualEcCalibActive = false;
String manualCalibType = ""; // "ph" or "ec"
String manualCalibPoint = ""; // "low", "mid", "high"

// Water level calibration
float waterLevelEmpty = 50.0;  // Empty level in cm
float waterLevelFull = 5.0;    // Full level in cm

// Calibration State
bool phCalibrationInProgress = false;
bool ecCalibrationInProgress = false;
float lastValidPH = 7.0; // Default safe value
float lastValidEC = 1.0; // Default safe value
float phTargetValue = 0.0;
float ecTargetValue = 0.0;
unsigned long phCalibrationStartTime = 0;
unsigned long ecCalibrationStartTime = 0;
String phCalibrationId = "";
String ecCalibrationId = "";
String phCalibrationPoint = "";
String ecCalibrationPoint = "";

// Stability Tracking
float phStabilityHistory[5];
float ecStabilityHistory[5];
int phStabilityIndex = 0;
int ecStabilityIndex = 0;
int phStabilityCount = 0;
int ecStabilityCount = 0;
float phLastStableVoltage = 0;
float ecLastStableVoltage = 0;

unsigned long lastSendTime = 0;
unsigned long lastCalibrationCheckTime = 0;
unsigned long phLastStatusTime = 0;
unsigned long ecLastStatusTime = 0;

// ----- LCD DISPLAY VARIABLES -----
float displayWaterTemp = 0.0;
float displayWaterLevel = 0.0;
float displayAirTemp = 0.0;
float displayHumidity = 0.0;
float displayPh = 0.0;
float displayEc = 0.0;
unsigned long lastDisplayUpdate = 0;
const unsigned long displayUpdateInterval = 1000;

// ----- ASYNC WEB SERVER MUTEX -----
SemaphoreHandle_t webMutex;

// ----- FUNCTION DECLARATIONS -----
bool sendStandardSMS(String phoneNumber, String message);
void reportDeliveryStatus(String messageId, String status, bool success);
void handleCMTI(String response);
void handleDirectSMS(String response);
void readSMS(int index);
void sendIncomingSMSToServer(String phoneNumber, String message, String timestamp);
void acknowledgeMessageToServer(String messageId);
void completeCalibration(String sensorType);
void completePHCalibration();
void completeECCalibration();
void sendCalibrationResult(String sensorType, bool success, String message);
void resetCalibrationState(String sensorType);

// ----- WEBSOCKET AND LCD FUNCTION DECLARATIONS -----
void webSocketEvent(WStype_t type, uint8_t * payload, size_t length);
void initWebSocket();
void updateDisplay();
void initLCD();

// ─── SENSOR READ FUNCTIONS ────────────────────────────────────────────
// DS18B20 Water Temp
float readWaterTemperature()
{
    sensors.requestTemperatures();
    float temp = sensors.getTempCByIndex(0);
    if (temp == DEVICE_DISCONNECTED_C || temp == 85.0 || temp == -127.0 || isnan(temp))
    {
        Serial.printf("[TEMP] Invalid DS18B20 reading: %.2f°C - sensor disconnected/error\n", temp);
        return 0; // Return 0 instead of default 25
    }
    return temp;
}

// Ultrasonic water‑level (cm)
float readWaterLevel()
{
    digitalWrite(TRIG_PIN, LOW);
    delayMicroseconds(2);
    digitalWrite(TRIG_PIN, HIGH);
    delayMicroseconds(15);
    digitalWrite(TRIG_PIN, LOW);

    long duration = pulseIn(ECHO_PIN, HIGH, 30000); // 30ms timeout
    if (duration == 0)
    {
        Serial.println("[LEVEL] Ultrasonic sensor timeout - returning 0");
        return 0;
    }

    float distance = (duration / 2.0) / 29.1;

    // If distance is 30cm or below, return 0 (inaccurate reading zone)
    if (distance <= 30.0)
    {
        Serial.printf("[LEVEL] Distance %.1fcm <= 30cm (inaccurate zone) - sending 0cm\n", distance);
        return 0;
    }

    return distance;
}

// Water level percentage calculation
float getWaterLevelPercentage() {
    float level = readWaterLevel();
    if (level <= 0) return 0.0;
    
    // Convert distance to percentage (inverted: closer = higher percentage)
    float percentage = 100.0 - ((level - waterLevelEmpty) / (waterLevelFull - waterLevelEmpty)) * 100.0;
    percentage = constrain(percentage, 0.0, 100.0);
    return percentage;
}

// CALIBRATED pH and EC Functions
float readAverageVoltage(int channel, int samples)
{
    long sum = 0;
    int validReadings = 0;

    for (int i = 0; i < samples; i++)
    {
        int16_t adc = ads.readADC_SingleEnded(channel);
        if (adc >= 0 && adc <= 32767)
        { // Valid ADC range
            sum += adc;
            validReadings++;
        }
        delay(10);
    }

    if (validReadings == 0)
    {
        Serial.printf("[ADC] No valid readings from channel %d - returning 0\n", channel);
        return 0; // Return 0 instead of negative value
    }

    if (validReadings < samples * 0.5)
    { // Less than 50% valid readings
        Serial.printf("[ADC] Only %d/%d valid readings from channel %d - unstable\n", validReadings, samples, channel);
        return 0;
    }

    float avgAdc = sum / float(validReadings);
    float voltage = avgAdc * 4.096 / 32767.0;

    // Additional voltage validation
    if (voltage < 0 || voltage > 4.096 || isnan(voltage))
    {
        Serial.printf("[ADC] Invalid voltage calculated: %.3fV - returning 0\n", voltage);
        return 0;
    }

    return voltage;
}
float linearInterpolate(float x, float x0, float y0, float x1, float y1)
{
    if (abs(x1 - x0) < 0.001)
        return y0; // Avoid division by very small numbers
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
}

// Update calculatePH function
float calculatePH(float voltage)
{
    // Check for invalid voltage first
    if (voltage <= 0 || isnan(voltage) || !isfinite(voltage))
    {
        Serial.printf("[pH] Invalid voltage: %.3fV - returning 0\n", voltage);
        return 0;
    }

    if (!phIsCalibrated)
    {
        Serial.println("[pH] Not calibrated - returning 0");
        return 0; // Return 0 instead of default 7.0
    }

    // Use three-point calibration if available
    if (phCalLow.valid && phCalMid.valid && phCalHigh.valid)
    {
        if (voltage <= phCalLow.voltage)
        {
            return linearInterpolate(voltage, phCalLow.voltage, phCalLow.pH, phCalMid.voltage, phCalMid.pH);
        }
        else if (voltage <= phCalMid.voltage)
        {
            return linearInterpolate(voltage, phCalLow.voltage, phCalLow.pH, phCalMid.voltage, phCalMid.pH);
        }
        else if (voltage <= phCalHigh.voltage)
        {
            return linearInterpolate(voltage, phCalMid.voltage, phCalMid.pH, phCalHigh.voltage, phCalHigh.pH);
        }
        else
        {
            return linearInterpolate(voltage, phCalMid.voltage, phCalMid.pH, phCalHigh.voltage, phCalHigh.pH);
        }
    }

    // Use two-point calibration
    if (phCalLow.valid && phCalMid.valid)
    {
        return linearInterpolate(voltage, phCalLow.voltage, phCalLow.pH, phCalMid.voltage, phCalMid.pH);
    }
    if (phCalMid.valid && phCalHigh.valid)
    {
        return linearInterpolate(voltage, phCalMid.voltage, phCalMid.pH, phCalHigh.voltage, phCalHigh.pH);
    }
    if (phCalLow.valid && phCalHigh.valid)
    {
        return linearInterpolate(voltage, phCalLow.voltage, phCalLow.pH, phCalHigh.voltage, phCalHigh.pH);
    }

    // Single point calibration - return 0 instead of estimate
    Serial.println("[pH] Insufficient calibration points - returning 0");
    return 0;
}
float calculateEC(float voltage)
{
    // Check for invalid voltage first
    if (voltage <= 0 || isnan(voltage) || !isfinite(voltage))
    {
        Serial.printf("[EC] Invalid voltage: %.3fV - returning 0\n", voltage);
        return 0;
    }

    if (!ecIsCalibrated)
    {
        Serial.println("[EC] Not calibrated - returning 0");
        return 0; // Return 0 instead of default formula
    }

    if (ecCalMid.valid && ecCalLow.valid && ecCalHigh.valid)
    {
        if (voltage <= ecCalLow.voltage)
        {
            return linearInterpolate(voltage, ecCalLow.voltage, ecCalLow.ec, ecCalMid.voltage, ecCalMid.ec);
        }
        else if (voltage <= ecCalMid.voltage)
        {
            return linearInterpolate(voltage, ecCalLow.voltage, ecCalLow.ec, ecCalMid.voltage, ecCalMid.ec);
        }
        else if (voltage <= ecCalHigh.voltage)
        {
            return linearInterpolate(voltage, ecCalMid.voltage, ecCalMid.ec, ecCalHigh.voltage, ecCalHigh.ec);
        }
        else
        {
            return linearInterpolate(voltage, ecCalMid.voltage, ecCalMid.ec, ecCalHigh.voltage, ecCalHigh.ec);
        }
    }

    Serial.println("[EC] Insufficient calibration points - returning 0");
    return 0;
}

float readPH()
{
    float voltage = readAverageVoltage(phChannel, phSamples);
    return calculatePH(voltage);
}

float readEC(float waterTemp)
{
    float voltage = readAverageVoltage(ecChannel, ecSamples);
    float ec = calculateEC(voltage);

    // Temperature compensation
    float tempCoeff = 1.0 + 0.02 * (waterTemp - 25.0);
    return ec * tempCoeff;
}

// ─── CALIBRATION FUNCTIONS ────────────────────────────────────────────
void loadCalibrationData()
{
    Serial.println("[CAL] Loading calibration data from EEPROM...");

    prefs.begin("pHcal", true);
    phCalLow.valid = prefs.getBool("low_valid", false);
    phCalLow.pH = prefs.getFloat("low_pH", 0);
    phCalLow.voltage = prefs.getFloat("low_volt", 0);
    phCalMid.valid = prefs.getBool("mid_valid", false);
    phCalMid.pH = prefs.getFloat("mid_pH", 0);
    phCalMid.voltage = prefs.getFloat("mid_volt", 0);
    phCalHigh.valid = prefs.getBool("high_valid", false);
    phCalHigh.pH = prefs.getFloat("high_pH", 0);
    phCalHigh.voltage = prefs.getFloat("high_volt", 0);
    prefs.end();

    prefs.begin("ecCal", true);
    ecCalLow.valid = prefs.getBool("low_valid", false);
    ecCalLow.ec = prefs.getFloat("low_ec", 0);
    ecCalLow.voltage = prefs.getFloat("low_voltage", 0);
    ecCalMid.valid = prefs.getBool("mid_valid", false);
    ecCalMid.ec = prefs.getFloat("mid_ec", 0);
    ecCalMid.voltage = prefs.getFloat("mid_voltage", 0);
    ecCalHigh.valid = prefs.getBool("high_valid", false);
    ecCalHigh.ec = prefs.getFloat("high_ec", 0);
    ecCalHigh.voltage = prefs.getFloat("high_voltage", 0);
    prefs.end();

    phIsCalibrated = (phCalLow.valid + phCalMid.valid + phCalHigh.valid) >= 2;
    ecIsCalibrated = ecCalLow.valid && ecCalMid.valid && ecCalHigh.valid;

    Serial.printf("[CAL] pH: %d points, EC: %d points\n",
                  phCalLow.valid + phCalMid.valid + phCalHigh.valid,
                  ecCalLow.valid + ecCalMid.valid + ecCalHigh.valid);
}

void saveCalibrationData()
{
    prefs.begin("pHcal", false);
    prefs.putBool("low_valid", phCalLow.valid);
    prefs.putFloat("low_pH", phCalLow.pH);
    prefs.putFloat("low_volt", phCalLow.voltage);
    prefs.putBool("mid_valid", phCalMid.valid);
    prefs.putFloat("mid_pH", phCalMid.pH);
    prefs.putFloat("mid_volt", phCalMid.voltage);
    prefs.putBool("high_valid", phCalHigh.valid);
    prefs.putFloat("high_pH", phCalHigh.pH);
    prefs.putFloat("high_volt", phCalHigh.voltage);
    prefs.end();

    prefs.begin("ecCal", false);
    prefs.putBool("low_valid", ecCalLow.valid);
    prefs.putFloat("low_ec", ecCalLow.ec);
    prefs.putFloat("low_voltage", ecCalLow.voltage);
    prefs.putBool("mid_valid", ecCalMid.valid);
    prefs.putFloat("mid_ec", ecCalMid.ec);
    prefs.putFloat("mid_voltage", ecCalMid.voltage);
    prefs.putBool("high_valid", ecCalHigh.valid);
    prefs.putFloat("high_ec", ecCalHigh.ec);
    prefs.putFloat("high_voltage", ecCalHigh.voltage);
    prefs.end();

    phIsCalibrated = (phCalLow.valid + phCalMid.valid + phCalHigh.valid) >= 2;
    ecIsCalibrated = ecCalLow.valid && ecCalMid.valid && ecCalHigh.valid;

    Serial.println("[CAL] Calibration data saved to EEPROM");
}

void setDefaultCalibrations()
{
    // Set default EC calibration if none exists
    if (!ecCalLow.valid && !ecCalMid.valid && !ecCalHigh.valid)
    {
        ecCalLow.ec = 0.840;
        ecCalLow.voltage = 0.5;
        ecCalLow.valid = true;
        ecCalMid.ec = 1.413;
        ecCalMid.voltage = 1.0;
        ecCalMid.valid = true;
        ecCalHigh.ec = 12.880;
        ecCalHigh.voltage = 2.5;
        ecCalHigh.valid = true;
        Serial.println("[CAL] Default EC calibration points set");
        saveCalibrationData();
    }
}

void buildAPIEndpoints()
{
    if (cfgAPI.isEmpty())
        return;

    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0)
    {
        baseUrl = String("http://") + cfgAPI;
    }
    else
    {
        baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }

    // Existing sensor endpoints
    phCalibEndpoint = baseUrl + "/api/sensors/calibration/ph/simple";
    phCalibCheckEndpoint = baseUrl + "/api/sensors/calibrate/ph/check";
    phCalibCompleteEndpoint = baseUrl + "/api/sensors/calibration/ph/complete";
    ecCalibEndpoint = baseUrl + "/api/sensors/calibration/ec/simple";
    ecCalibCompleteEndpoint = baseUrl + "/api/sensors/calibration/ec/complete";
    ecCalibCheckEndpoint = baseUrl + "/api/sensors/calibration/ec/check";
    ecCalibParamsEndpoint = baseUrl + "/api/sensors/calibration/ec/esp32";

    // Add SMS endpoints
    String smsEndpoint = baseUrl + "/api/sms";
    
    Serial.printf("[API] Base URL: %s\n", baseUrl.c_str());
}

// ─── SMS FUNCTIONS ────────────────────────────────────────────────
String readSim900(unsigned long timeout = 1000) {
    String resp = "";
    unsigned long end = millis() + timeout;
    while (millis() < end) {
        if (sim900.available()) {
            resp += (char)sim900.read();
        }
        delay(10);
    }
    return resp;
}

int getSignalStrength() {
    sim900.println("AT+CSQ");
    delay(1000);

    String response = readSim900(3000);

    if (response.indexOf("+CSQ:") >= 0) {
        int start = response.indexOf("+CSQ: ") + 6;
        int end = response.indexOf(",", start);
        if (start > 5 && end > start) {
            int rssi = response.substring(start, end).toInt();
            if (rssi == 99) return 0; // Unknown or not detectable
            return rssi * 2 - 113; // Convert to dBm
        }
    }
    return 0;
}

String getNetworkStatus() {
    sim900.println("AT+CREG?");
    delay(1000);

    String response = readSim900(3000);

    if (response.indexOf("+CREG:") >= 0) {
        int start = response.indexOf(",") + 1;
        int end = response.indexOf("\n", start);
        if (start > 0 && end > start) {
            int status = response.substring(start, end).toInt();
            switch (status) {
                case 0: return "not_registered";
                case 1: return "registered_home";
                case 2: return "searching";
                case 3: return "registration_denied";
                case 5: return "registered_roaming";
                default: return "unknown";
            }
        }
    }
    return "unknown";
}

void updateSimStatus() {
    if (WiFi.status() != WL_CONNECTED || cfgAPI.isEmpty()) return;
    
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
        baseUrl = String("http://") + cfgAPI;
    } else {
        baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    String url = baseUrl + "/api/sms/sim-status";
    
    HTTPClient http;
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(5000);
    
    StaticJsonDocument<256> doc;
    doc["signalStrength"] = getSignalStrength();
    doc["networkStatus"] = getNetworkStatus();
    doc["timestamp"] = millis();
    doc["deviceId"] = deviceId;
    
    String jsonStr;
    serializeJson(doc, jsonStr);
    
    int httpResponseCode = http.POST(jsonStr);
    if (httpResponseCode > 0) {
        Serial.println("[SMS] SIM status updated on server");
    } else {
        Serial.println("[SMS] Failed to update SIM status: " + String(httpResponseCode));
    }
    
    http.end();
}


void initializeSIM900A() {
    Serial.println("[SMS] Initializing SIM900A...");
    
    // Faster initialization with shorter timeouts
    int attempts = 0;
    while (attempts < 5) {  // Reduced from 10 to 5 attempts
        sim900.println("AT");
        delay(500);  // Reduced from 1000ms
        String response = readSim900(1000);  // Reduced timeout
        if (response.indexOf("OK") >= 0) {
            Serial.println("[SMS] ✅ SIM900A responding");
            break;
        }
        attempts++;
        Serial.printf("[SMS] Attempt %d/5...\n", attempts);
    }

    if (attempts >= 5) {
        Serial.println("[SMS] ❌ Failed to initialize SIM900A!");
        return;
    }

    // Fast configuration
    sim900.println("AT+CMGF=1");
    delay(500);
    readSim900(1000);
    
    sim900.println("AT+CNMI=1,2,0,0,0"); // Changed from 2,2,0,0,0 for faster response
    delay(500);
    readSim900(1000);
    
    sim900.println("AT+CPMS=\"SM\",\"SM\",\"SM\"");
    delay(500);
    readSim900(1000);
    
    // Clear messages quickly
    sim900.println("AT+CMGDA=\"DEL ALL\"");
    delay(1000);
    readSim900(2000);
    
    simInitialized = true;
    Serial.println("[SMS] ✅ SIM900A ready!");

    // Send test message without blocking
    delay(1000);
    if (sendStandardSMS("+639127602337", "System Online - Fast SMS Ready!")) {
        Serial.println("[SMS] ✅ Test message sent");
    }
}


bool addToQueue(String phoneNumber, String message, String messageId) {
    if (queueSize >= MAX_QUEUE_SIZE) {
        return false;
    }

    messageQueue[queueTail].phoneNumber = phoneNumber;
    messageQueue[queueTail].message = message;
    messageQueue[queueTail].messageId = messageId;
    messageQueue[queueTail].attempts = 0;
    messageQueue[queueTail].nextRetry = millis();

    queueTail = (queueTail + 1) % MAX_QUEUE_SIZE;
    queueSize++;

    Serial.println("[SMS] Message added to queue: " + message.substring(0, 50) + "...");
    return true;
}

// COMPLETE REPLACEMENT: sendStandardSMS function
bool sendStandardSMS(String phoneNumber, String message) {
    Serial.println("[SMS] Sending SMS to: " + phoneNumber);
    
    // Clear buffer quickly
    while (sim900.available()) {
        sim900.read();
    }
    
    // Send AT command with shorter timeout
    sim900.print("AT+CMGS=\"" + phoneNumber + "\"\r");
    
    // Wait for prompt with reduced timeout
    unsigned long startTime = millis();
    String resp = "";
    bool promptReceived = false;
    
    while (millis() - startTime < 3000) {  // Reduced from 5000ms to 3000ms
        if (sim900.available()) {
            char c = sim900.read();
            resp += c;
            if (c == '>') {
                promptReceived = true;
                break;
            }
        }
        delay(10);
    }
    
    if (promptReceived) {
        // Clear any remaining data
        while (sim900.available()) {
            sim900.read();
        }
        
        // Send message and end with Ctrl+Z
        sim900.print(message);
        delay(50);  // Reduced delay
        sim900.write(26); // Ctrl+Z
        
        // Wait for response with optimized timeout
        String finalResponse = "";
        startTime = millis();
        
        while (millis() - startTime < 15000) {  // Reduced from 30000ms to 15000ms
            if (sim900.available()) {
                String chunk = sim900.readStringUntil('\n');
                finalResponse += chunk + "\n";
                
                if (finalResponse.indexOf("OK") >= 0) {
                    Serial.println("[SMS] ✅ SMS sent successfully!");
                    return true;
                } else if (finalResponse.indexOf("ERROR") >= 0) {
                    Serial.println("[SMS] ❌ SMS sending failed: " + finalResponse);
                    return false;
                }
            }
            
            // Yield to other tasks every 100ms
            if ((millis() - startTime) % 100 == 0) {
                delay(1);
                yield();
            }
        }
        
        Serial.println("[SMS] ❌ Timeout waiting for SMS delivery");
        return false;
    } else {
        Serial.println("[SMS] ❌ No '>' prompt received");
        return false;
    }
}

// COMPLETE REPLACEMENT: processMessageQueue function
void processMessageQueue() {
    if (queueSize == 0 || !simInitialized) return;
    
    SMSMessage& msg = messageQueue[queueHead];
    
    if (millis() >= msg.nextRetry) {
        Serial.printf("[SMS] Processing message %d/%d in queue\n", queueHead + 1, queueSize);
        
        bool success = sendStandardSMS(msg.phoneNumber, msg.message);
        
        if (success) {
            reportDeliveryStatus(msg.messageId, "delivered", true);
            queueHead = (queueHead + 1) % MAX_QUEUE_SIZE;
            queueSize--;
            Serial.printf("[SMS] ✅ Message sent! Queue now has %d messages\n", queueSize);
        } else {
            msg.attempts++;
            if (msg.attempts >= 3) {
                reportDeliveryStatus(msg.messageId, "failed", false);
                queueHead = (queueHead + 1) % MAX_QUEUE_SIZE;
                queueSize--;
                Serial.printf("[SMS] ❌ Message failed after 3 attempts. Queue: %d\n", queueSize);
            } else {
                // Faster retry intervals: 15s, 30s, 45s instead of 30s, 60s, 90s
                msg.nextRetry = millis() + (msg.attempts * 15000);
                Serial.printf("[SMS] ⚠️ Retry %d in %d seconds\n", msg.attempts, msg.attempts * 15);
            }
        }
    }
}

// COMPLETE REPLACEMENT: checkIncomingSMS function
void checkIncomingSMS() {
    if (!simInitialized || smsBufferProcessing) return;
    
    String response = "";
    int bytesAvailable = 0;
    
    // Quick check if data is available
    while (sim900.available()) {
        response += (char)sim900.read();
        bytesAvailable++;
        
        // Prevent blocking - process in chunks
        if (bytesAvailable > 200) {
            break;
        }
    }
    
    if (response.length() > 0) {
        Serial.println("[SMS] ⚡ Raw SMS data received: " + response.substring(0, 50) + "...");
        
        // Handle different SMS notification types immediately
        if (response.indexOf("+CMTI:") >= 0) {
            // SMS stored in memory - read it immediately
            handleCMTI(response);
        } else if (response.indexOf("+CMT:") >= 0) {
            // Direct SMS delivery - process immediately
            handleDirectSMS(response);
        } else if (response.indexOf("RING") >= 0) {
            // Ignore calls but log
            Serial.println("[SMS] 📞 Call ignored");
        }
    }
}

// NEW FUNCTION: Fast CMTI handler for stored messages
void handleCMTI(String response) {
    Serial.println("[SMS] 📩 New SMS stored in memory");
    
    int commaIndex = response.indexOf(",");
    if (commaIndex > 0) {
        int index = response.substring(commaIndex + 1).toInt();
        Serial.printf("[SMS] Reading SMS at index: %d\n", index);
        
        // Read message immediately without delay
        readSMS(index);
    }
}

// COMPLETE REPLACEMENT: handleDirectSMS function
void handleDirectSMS(String response) {
    Serial.println("[SMS] 📩 Direct SMS received");
    
    String phoneNumber = "";
    String message = "";
    
    // Extract phone number faster
    int phoneStart = response.indexOf("\"+") + 2;
    int phoneEnd = response.indexOf("\"", phoneStart);
    if (phoneStart > 1 && phoneEnd > phoneStart) {
        phoneNumber = response.substring(phoneStart, phoneEnd);
    }
    
    // Extract message content faster
    int firstNewline = response.indexOf("\n");
    if (firstNewline > 0) {
        int msgStart = response.indexOf("\n", firstNewline + 1) + 1;
        if (msgStart > 0) {
            message = response.substring(msgStart);
            message.trim();
            message.replace("\r", "");
        }
    }
    
    if (phoneNumber.length() > 0 && message.length() > 0) {
        Serial.printf("[SMS] ✅ Fast SMS from %s: %s\n", phoneNumber.c_str(), message.substring(0, 20).c_str());
        
        // Send to server immediately in background
        sendIncomingSMSToServer(phoneNumber, message, String(millis()));
    }
}

// COMPLETE REPLACEMENT: readSMS function
void readSMS(int index) {
    if (smsBufferProcessing) return;
    smsBufferProcessing = true;
    
    Serial.printf("[SMS] ⚡ Fast reading SMS at index: %d\n", index);

    // Clear buffer quickly
    while (sim900.available()) {
        sim900.read();
    }
    
    sim900.println("AT+CMGR=" + String(index));
    delay(500); // Reduced from 2000ms

    String response = "";
    unsigned long timeout = millis() + 5000; // Reduced from 10000ms

    while (millis() < timeout) {
        if (sim900.available()) {
            response += (char)sim900.read();
            
            // Early exit if we have complete message
            if (response.indexOf("\nOK") >= 0 || response.indexOf("ERROR") >= 0) {
                break;
            }
        }
        delay(5); // Reduced delay
    }

    if (response.indexOf("+CMGR:") >= 0) {
        String phoneNumber = "";
        String message = "";

        // Faster parsing
        int phoneStart = response.indexOf("\"+");
        if (phoneStart == -1) {
            phoneStart = response.indexOf("\"");
        }
        if (phoneStart >= 0) {
            phoneStart += (response.charAt(phoneStart + 1) == '+') ? 2 : 1;
            int phoneEnd = response.indexOf("\"", phoneStart);
            if (phoneEnd > phoneStart) {
                phoneNumber = response.substring(phoneStart, phoneEnd);
            }
        }

        int headerEnd = response.indexOf("\n", response.indexOf("+CMGR:"));
        if (headerEnd > 0) {
            int msgStart = headerEnd + 1;
            int msgEnd = response.indexOf("\n\nOK");
            if (msgEnd == -1) msgEnd = response.indexOf("\nOK");
            if (msgEnd == -1) msgEnd = response.length();
            
            if (msgStart < msgEnd) {
                message = response.substring(msgStart, msgEnd);
                message.trim();
                message.replace("\r", "");
                message.replace("\n", " ");
            }
        }

        if (phoneNumber.length() > 0 && message.length() > 0) {
            Serial.printf("[SMS] ✅ Fast parsed: %s -> %s\n", phoneNumber.c_str(), message.substring(0, 30).c_str());
            sendIncomingSMSToServer(phoneNumber, message, String(millis()));
        }
    }

    // Delete message quickly
    delay(200); // Reduced delay
    sim900.println("AT+CMGD=" + String(index));
    delay(300); // Reduced delay
    
    smsBufferProcessing = false;
}

// NEW FUNCTION: Check for missed messages
void checkForMissedSMS() {
    if (!simInitialized || smsBufferProcessing) return;
    
    Serial.println("[SMS] 🔍 Checking for missed messages...");
    
    // List unread messages
    sim900.println("AT+CMGL=\"REC UNREAD\"");
    delay(1000);
    
    String response = readSim900(3000);
    
    if (response.indexOf("+CMGL:") >= 0) {
        Serial.println("[SMS] 📨 Found unread messages, processing...");
        
        // Parse and process each message index
        int searchPos = 0;
        while (true) {
            int cmglPos = response.indexOf("+CMGL:", searchPos);
            if (cmglPos == -1) break;
            
            int commaPos = response.indexOf(",", cmglPos);
            if (commaPos > cmglPos) {
                int index = response.substring(cmglPos + 7, commaPos).toInt();
                if (index > 0) {
                    Serial.printf("[SMS] Processing missed message at index: %d\n", index);
                    readSMS(index);
                    delay(500); // Small delay between messages
                }
            }
            searchPos = cmglPos + 1;
        }
    }
}
void testSMSReception() {
    Serial.println("[SMS] Testing SMS reception capability...");
    
    // Check if SMS text mode is set
    sim900.println("AT+CMGF?");
    delay(1000);
    String response = readSim900(3000);
    Serial.println("[SMS] SMS mode check: " + response);
    
    // Check message storage
    sim900.println("AT+CPMS?");
    delay(1000);
    response = readSim900(3000);
    Serial.println("[SMS] Message storage: " + response);
    
    // List all messages
    sim900.println("AT+CMGL=\"ALL\"");
    delay(2000);
    response = readSim900(5000);
    Serial.println("[SMS] All messages: " + response);
    
    // Check network registration
    sim900.println("AT+CREG?");
    delay(1000);
    response = readSim900(3000);
    Serial.println("[SMS] Network registration: " + response);
}
void fetchPendingMessages() {
    if (WiFi.status() != WL_CONNECTED || cfgAPI.isEmpty()) return;
    
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
        baseUrl = String("http://") + cfgAPI;
    } else {
        baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    String url = baseUrl + "/api/sms/pending-messages?deviceId=" + deviceId;
    
    HTTPClient http;
    http.begin(url);
    http.setTimeout(5000);
    
    int httpResponseCode = http.GET();
    Serial.println("[SMS] Fetch response code: " + String(httpResponseCode));
    
    if (httpResponseCode == 200) {
        String payload = http.getString();
        Serial.println("[SMS] Server response: " + payload);
        
        StaticJsonDocument<2048> doc;
        DeserializationError error = deserializeJson(doc, payload);
        
        if (error) {
            Serial.println("[SMS] JSON parsing failed: " + String(error.c_str()));
            http.end();
            return;
        }
        
        if (doc["success"]) {
            JsonObject data = doc["data"];
            if (data["hasPendingMessages"]) {
                JsonArray messages = data["messages"];
                
                Serial.println("[SMS] Found " + String(messages.size()) + " pending messages");
                
                for (JsonVariant m : messages) {
                    String phoneNumber = m["phoneNumber"] | "";
                    String messageText = m["message"] | "";
                    String messageId = m["messageId"] | "";
                    
                    Serial.println("[SMS] Queuing message ID: " + messageId + " to " + phoneNumber);
                    
                    if (addToQueue(phoneNumber, messageText, messageId)) {
                        acknowledgeMessageToServer(messageId);
                    }
                }
            } else {
                Serial.println("[SMS] No pending messages");
            }
        } else {
            Serial.println("[SMS] Server error: " + doc["message"].as<String>());
        }
    } else {
        Serial.println("[SMS] HTTP error: " + String(httpResponseCode));
    }
    
    http.end();
}
void sendIncomingSMSToServer(String phoneNumber, String message, String messageId) {
    if (WiFi.status() != WL_CONNECTED || cfgAPI.isEmpty()) return;
    
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
        baseUrl = String("http://") + cfgAPI;
    } else {
        baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    String url = baseUrl + "/api/sms/incoming";
    
    HTTPClient http;
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(5000);
    
    StaticJsonDocument<256> doc;
    doc["phoneNumber"] = phoneNumber;
    doc["message"] = message;
    doc["messageId"] = messageId;
    doc["deviceId"] = deviceId;
    doc["timestamp"] = millis();
    
    String jsonStr;
    serializeJson(doc, jsonStr);
    
    int httpResponseCode = http.POST(jsonStr);
    Serial.printf("[SMS] Incoming SMS sent to server (HTTP: %d)\n", httpResponseCode);
    
    http.end();
}

void acknowledgeMessageToServer(String messageId) {
    if (WiFi.status() != WL_CONNECTED || cfgAPI.isEmpty()) return;
    
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
        baseUrl = String("http://") + cfgAPI;
    } else {
        baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    String url = baseUrl + "/api/sms/acknowledge/" + messageId;
    
    HTTPClient http;
    http.begin(url);
    http.setTimeout(5000);
    
    int httpResponseCode = http.POST("");
    Serial.printf("[SMS] Message acknowledged (HTTP: %d)\n", httpResponseCode);
    
    http.end();
}

void reportDeliveryStatus(String messageId, String status, bool success) {
    if (WiFi.status() != WL_CONNECTED || cfgAPI.isEmpty()) return;
    
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
        baseUrl = String("http://") + cfgAPI;
    } else {
        baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    String url = baseUrl + "/api/sms/delivery-status";
    
    HTTPClient http;
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(5000);
    
    StaticJsonDocument<128> doc;
    doc["messageId"] = messageId;
    doc["status"] = status;
    doc["success"] = success;
    doc["deviceId"] = deviceId;
    
    String jsonStr;
    serializeJson(doc, jsonStr);
    
    int httpResponseCode = http.POST(jsonStr);
    Serial.printf("[SMS] Delivery status reported (HTTP: %d)\n", httpResponseCode);
    
    http.end();
}


void fetchECCalibrationFromServer()
{
    if (WiFi.status() != WL_CONNECTED || ecCalibParamsEndpoint.isEmpty())
        return;

    Serial.println("[CAL] Fetching EC calibration from server...");

    HTTPClient http;
    http.begin(ecCalibParamsEndpoint);
    http.setTimeout(5000);
    int httpResponseCode = http.GET();

    if (httpResponseCode == 200)
    {
        String payload = http.getString();
        StaticJsonDocument<512> doc;
        DeserializationError error = deserializeJson(doc, payload);

        if (!error && doc["success"])
        {
            bool updated = false;

            if (doc["data"]["cal_low"])
            {
                float newEC = doc["data"]["cal_low"]["ec"] | 0.0;
                float newVolt = doc["data"]["cal_low"]["voltage"] | 0.0;
                if (newEC > 0 && newVolt > 0)
                {
                    ecCalLow.ec = newEC;
                    ecCalLow.voltage = newVolt;
                    ecCalLow.valid = true;
                    updated = true;
                }
            }

            if (doc["data"]["cal_mid"])
            {
                float newEC = doc["data"]["cal_mid"]["ec"] | 0.0;
                float newVolt = doc["data"]["cal_mid"]["voltage"] | 0.0;
                if (newEC > 0 && newVolt > 0)
                {
                    ecCalMid.ec = newEC;
                    ecCalMid.voltage = newVolt;
                    ecCalMid.valid = true;
                    updated = true;
                }
            }

            if (doc["data"]["cal_high"])
            {
                float newEC = doc["data"]["cal_high"]["ec"] | 0.0;
                float newVolt = doc["data"]["cal_high"]["voltage"] | 0.0;
                if (newEC > 0 && newVolt > 0)
                {
                    ecCalHigh.ec = newEC;
                    ecCalHigh.voltage = newVolt;
                    ecCalHigh.valid = true;
                    updated = true;
                }
            }

            if (updated)
            {
                saveCalibrationData();
                Serial.println("[CAL] ✅ EC calibration updated from server");
            }
        }
    }
    else
    {
        Serial.printf("[CAL] Failed to fetch EC calibration (HTTP: %d)\n", httpResponseCode);
    }

    http.end();
}

// ─── CALIBRATION HANDLERS ────────────────────────────────────────────
bool areReadingsStable(String sensorType, float voltage)
{
    float *stabilityHistory;
    int *stabilityIndex;
    int *stabilityCount;
    float *lastStableVoltage;
    unsigned long calibrationStartTime;

    if (sensorType == "pH")
    {
        stabilityHistory = phStabilityHistory;
        stabilityIndex = &phStabilityIndex;
        stabilityCount = &phStabilityCount;
        lastStableVoltage = &phLastStableVoltage;
        calibrationStartTime = phCalibrationStartTime;
    }
    else
    {
        stabilityHistory = ecStabilityHistory;
        stabilityIndex = &ecStabilityIndex;
        stabilityCount = &ecStabilityCount;
        lastStableVoltage = &ecLastStableVoltage;
        calibrationStartTime = ecCalibrationStartTime;
    }

    // Minimum stabilization time
    if (millis() - calibrationStartTime < fastStabilizationTime)
    {
        return false;
    }

    // Update stability history
    stabilityHistory[*stabilityIndex] = voltage;
    *stabilityIndex = (*stabilityIndex + 1) % 5;

    if (++(*stabilityCount) < 5)
    {
        return false; // Need at least 5 readings
    }

    // Calculate variance
    float sum = 0, min_v = 5.0, max_v = 0.0;
    for (int i = 0; i < 5; i++)
    {
        sum += stabilityHistory[i];
        if (stabilityHistory[i] < min_v)
            min_v = stabilityHistory[i];
        if (stabilityHistory[i] > max_v)
            max_v = stabilityHistory[i];
    }

    float avgVoltage = sum / 5.0;
    float variation = max_v - min_v;
    float stabilityThreshold = 0.05; // 50mV threshold

    bool isStable = variation < stabilityThreshold;

    Serial.printf("[%s CAL] Stability: %.4fV variation (thresh: %.4fV) - %s\n",
                  sensorType.c_str(), variation, stabilityThreshold,
                  isStable ? "STABLE" : "CHECKING");

    if (isStable)
    {
        *lastStableVoltage = avgVoltage;
        return true;
    }

    return false;
}

void handleCalibration(String sensorType, float voltage, float targetValue,
                       unsigned long calibrationStartTime, unsigned long &lastStatusTime,
                       String calibrationPoint)
{
    unsigned long currentTime = millis();
    unsigned long elapsedTime = currentTime - calibrationStartTime;

    // Check for timeout
    if (elapsedTime > maxCalibrationTime)
    {
        Serial.printf("[%s CAL] Timeout - completing calibration\n", sensorType.c_str());
        completeCalibration(sensorType);
        return;
    }

    // Status updates
    if (currentTime - lastStatusTime > statusUpdateInterval)
    {
        int elapsedSeconds = elapsedTime / 1000;
        int remainingSeconds = (maxCalibrationTime / 1000) - elapsedSeconds;
        Serial.printf("[%s CAL] %s point (%.2f): %ds elapsed, %ds remaining, voltage: %.3fV\n",
                      sensorType.c_str(), calibrationPoint.c_str(), targetValue,
                      elapsedSeconds, remainingSeconds, voltage);
        lastStatusTime = currentTime;
    }

    // Check for stability and complete
    if (areReadingsStable(sensorType, voltage))
    {
        Serial.printf("[%s CAL] ✓ Readings stable - completing calibration\n", sensorType.c_str());
        completeCalibration(sensorType);
    }
}

void completeCalibration(String sensorType)
{
    if (sensorType == "pH")
    {
        completePHCalibration();
    }
    else
    {
        completeECCalibration();
    }
}

void completePHCalibration()
{
    if (!phCalibrationInProgress)
        return;

    float finalVoltage = phLastStableVoltage > 0 ? phLastStableVoltage : readAverageVoltage(phChannel, phSamples);

    PHPoint *point = nullptr;
    if (phCalibrationPoint == "low")
        point = &phCalLow;
    else if (phCalibrationPoint == "mid")
        point = &phCalMid;
    else if (phCalibrationPoint == "high")
        point = &phCalHigh;

    if (point)
    {
        point->pH = phTargetValue;
        point->voltage = finalVoltage;
        point->valid = true;

        saveCalibrationData();
        Serial.printf("[pH CAL] ✓ COMPLETED %s point: pH=%.2f @ %.3fV\n",
                      phCalibrationPoint.c_str(), phTargetValue, finalVoltage);

        sendCalibrationResult("pH", true, "success");
    }

    resetCalibrationState("pH");
}

void completeECCalibration()
{
    if (!ecCalibrationInProgress)
        return;

    float finalVoltage = ecLastStableVoltage > 0 ? ecLastStableVoltage : readAverageVoltage(ecChannel, ecSamples);

    ECPoint *point = nullptr;
    if (ecCalibrationPoint == "low")
        point = &ecCalLow;
    else if (ecCalibrationPoint == "mid")
        point = &ecCalMid;
    else if (ecCalibrationPoint == "high")
        point = &ecCalHigh;

    if (point)
    {
        point->ec = ecTargetValue;
        point->voltage = finalVoltage;
        point->valid = true;

        saveCalibrationData();
        Serial.printf("[EC CAL] ✓ COMPLETED %s point: EC=%.2f @ %.3fV\n",
                      ecCalibrationPoint.c_str(), ecTargetValue, finalVoltage);

        sendCalibrationResult("EC", true, "success");
    }

    resetCalibrationState("EC");
}

void sendCalibrationResult(String sensorType, bool success, String status)
{
    if (WiFi.status() != WL_CONNECTED)
        return;

    HTTPClient http;
    String endpoint;
    StaticJsonDocument<256> doc;

    if (sensorType == "pH")
    {
        // Send to the complete endpoint first
        endpoint = phCalibCompleteEndpoint;
        doc["sessionId"] = phCalibrationId;
        doc["voltage"] = phLastStableVoltage;
        doc["ph_value"] = phTargetValue;
        doc["point"] = phCalibrationPoint;
        
        // Also send to the simple endpoint to store calibration data
        if (success && !phCalibCompleteEndpoint.isEmpty()) {
            http.begin(phCalibCompleteEndpoint);
            http.addHeader("Content-Type", "application/json");
            http.setTimeout(5000);

            String jsonStr;
            serializeJson(doc, jsonStr);
            int httpResponseCode = http.POST(jsonStr);
            Serial.printf("[pH CAL] Complete endpoint called (HTTP: %d)\n", httpResponseCode);
            http.end();
            
            // Now store the calibration data
            HTTPClient http2;
            http2.begin(phCalibEndpoint);
            http2.addHeader("Content-Type", "application/json");
            http2.setTimeout(5000);
            
            StaticJsonDocument<128> storeDoc;
            storeDoc["point"] = phCalibrationPoint;
            storeDoc["ph_value"] = phTargetValue;
            storeDoc["voltage"] = phLastStableVoltage;
            
            String storeJson;
            serializeJson(storeDoc, storeJson);
            httpResponseCode = http2.POST(storeJson);
            Serial.printf("[pH CAL] Data stored (HTTP: %d)\n", httpResponseCode);
            http2.end();
        }
    }
    else
    {
        // Send to the complete endpoint first
        endpoint = ecCalibCompleteEndpoint;
        doc["sessionId"] = ecCalibrationId;
        doc["voltage"] = ecLastStableVoltage;
        doc["ec_value"] = ecTargetValue;
        doc["point"] = ecCalibrationPoint;
        
        // Also send to the simple endpoint to store calibration data
        if (success && !ecCalibCompleteEndpoint.isEmpty()) {
            http.begin(ecCalibCompleteEndpoint);
            http.addHeader("Content-Type", "application/json");
            http.setTimeout(5000);

            String jsonStr;
            serializeJson(doc, jsonStr);
            int httpResponseCode = http.POST(jsonStr);
            Serial.printf("[EC CAL] Complete endpoint called (HTTP: %d)\n", httpResponseCode);
            http.end();
            
            // Now store the calibration data
            HTTPClient http2;
            http2.begin(ecCalibEndpoint);
            http2.addHeader("Content-Type", "application/json");
            http2.setTimeout(5000);
            
            StaticJsonDocument<128> storeDoc;
            storeDoc["point"] = ecCalibrationPoint;
            storeDoc["ec_value"] = ecTargetValue;
            storeDoc["voltage"] = ecLastStableVoltage;
            
            String storeJson;
            serializeJson(storeDoc, storeJson);
            httpResponseCode = http2.POST(storeJson);
            Serial.printf("[EC CAL] Data stored (HTTP: %d)\n", httpResponseCode);
            http2.end();
        }
    }

    doc["status"] = status;
    doc["completion_time"] = millis();
    doc["device_id"] = "ESP32_SENSOR_MODULE";
}

void resetCalibrationState(String sensorType)
{
    if (sensorType == "pH")
    {
        phCalibrationInProgress = false;
        phCalibrationId = "";
        phCalibrationPoint = "";
        phStabilityCount = 0;
        phStabilityIndex = 0;
        phLastStableVoltage = 0;
        Serial.println("[pH CAL] Calibration state reset");
    }
    else if (sensorType == "EC")
    {
        ecCalibrationInProgress = false;
        ecCalibrationId = "";
        ecCalibrationPoint = "";
        ecStabilityCount = 0;
        ecStabilityIndex = 0;
        ecLastStableVoltage = 0;
        Serial.println("[EC CAL] Calibration state reset");
    }
}

void checkForPendingCalibrations(float phVoltage, float ecVoltage)
{
    if (phCalibrationInProgress || ecCalibrationInProgress)
        return;
    if (phCalibCheckEndpoint.isEmpty() || ecCalibCheckEndpoint.isEmpty())
        return;

    // Check pH calibration
    HTTPClient http;
    http.begin(phCalibCheckEndpoint);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(5000);

    StaticJsonDocument<128> requestDoc;
    requestDoc["device_id"] = "ESP32_SENSOR_MODULE";
    requestDoc["current_voltage"] = phVoltage;
    String requestJson;
    serializeJson(requestDoc, requestJson);

    int httpResponseCode = http.POST(requestJson);
    if (httpResponseCode == 200)
    {
        String payload = http.getString();
        StaticJsonDocument<256> doc;
        if (!deserializeJson(doc, payload) && doc["success"] && doc["data"]["pending"])
        {
            phCalibrationId = doc["data"]["id"] | "";
            phCalibrationPoint = doc["data"]["point"] | "";
            phTargetValue = doc["data"]["ph"] | 0.0;

            if (phCalibrationPoint.length() > 0)
            {
                phCalibrationInProgress = true;
                phCalibrationStartTime = millis();
                phStabilityCount = 0;
                phStabilityIndex = 0;
                Serial.printf("[pH CAL] ✓ Started calibration for %s point (target: %.2f pH)\n",
                              phCalibrationPoint.c_str(), phTargetValue);
            }
        }
    }
    http.end();

    // Check EC calibration (only if pH not active)
    if (!phCalibrationInProgress)
    {
        http.begin(ecCalibCheckEndpoint);
        http.addHeader("Content-Type", "application/json");
        http.setTimeout(5000);

        requestDoc.clear();
        requestDoc["device_id"] = "ESP32_SENSOR_MODULE";
        requestDoc["current_voltage"] = ecVoltage;
        serializeJson(requestDoc, requestJson);

        httpResponseCode = http.POST(requestJson);
        if (httpResponseCode == 200)
        {
            String payload = http.getString();
            StaticJsonDocument<256> doc;
            if (!deserializeJson(doc, payload) && doc["success"] && doc["data"]["pending"])
            {
                ecCalibrationId = doc["data"]["id"] | "";
                ecCalibrationPoint = doc["data"]["point"] | "";
                ecTargetValue = doc["data"]["ec"] | 0.0;

                if (ecCalibrationPoint.length() > 0)
                {
                    ecCalibrationInProgress = true;
                    ecCalibrationStartTime = millis();
                    ecStabilityCount = 0;
                    ecStabilityIndex = 0;
                    Serial.printf("[EC CAL] ✓ Started calibration for %s point (target: %.2f mS/cm)\n",
                                  ecCalibrationPoint.c_str(), ecTargetValue);
                }
            }
        }
        http.end();
    }
}


// Update getCurrentReadingsJson function to include configuration data
String getCurrentReadingsJson()
{
    if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE)
    {
        float wt = readWaterTemperature();
        float phVoltage = readAverageVoltage(phChannel, phSamples);
        float ecVoltage = readAverageVoltage(ecChannel, ecSamples);
        float ph = calculatePH(phVoltage);
        float ec = calculateEC(ecVoltage);
        float lvl = readWaterLevel();

        StaticJsonDocument<768> doc; // Increased size for config data
        doc["waterTemp"] = wt;
        doc["ph"]["value"] = ph;
        doc["ph"]["voltage"] = phVoltage;
        doc["ph"]["calibrated"] = phIsCalibrated;
        doc["ec"]["value"] = ec;
        doc["ec"]["voltage"] = ecVoltage;
        doc["ec"]["calibrated"] = ecIsCalibrated;
        doc["waterLevel"] = lvl >= 0 ? lvl : -1;
        doc["waterLevelPercent"] = lvl >= 0 ? getWaterLevelPercentage() : -1;
        doc["phCalibrating"] = phCalibrationInProgress;
        doc["ecCalibrating"] = ecCalibrationInProgress;

        if (phCalibrationInProgress)
        {
            doc["phCalibration"]["point"] = phCalibrationPoint;
            doc["phCalibration"]["target"] = phTargetValue;
            doc["phCalibration"]["elapsed"] = (millis() - phCalibrationStartTime) / 1000;
            doc["phCalibration"]["remaining"] = (maxCalibrationTime / 1000) - ((millis() - phCalibrationStartTime) / 1000);
        }

        if (ecCalibrationInProgress)
        {
            doc["ecCalibration"]["point"] = ecCalibrationPoint;
            doc["ecCalibration"]["target"] = ecTargetValue;
            doc["ecCalibration"]["elapsed"] = (millis() - ecCalibrationStartTime) / 1000;
            doc["ecCalibration"]["remaining"] = (maxCalibrationTime / 1000) - ((millis() - ecCalibrationStartTime) / 1000);
        }

        // System status
        doc["system"]["wifi_rssi"] = WiFi.RSSI();
        doc["system"]["free_heap"] = ESP.getFreeHeap();
        doc["system"]["uptime"] = millis() / 60000; // minutes
        doc["system"]["ap_clients"] = WiFi.softAPgetStationNum();
        doc["system"]["wifi_connected"] = WiFi.status() == WL_CONNECTED;

                doc["sms"]["initialized"] = simInitialized;
        doc["sms"]["queueSize"] = queueSize;
        doc["sms"]["deviceId"] = deviceId;
        if (simInitialized) {
            doc["sms"]["signalStrength"] = getSignalStrength();
            doc["sms"]["networkStatus"] = getNetworkStatus();
        }

        // Add configuration data
        doc["config"]["ssid"] = cfgSSID;
        doc["config"]["api"] = cfgAPI;
        doc["config"]["wsurl"] = cfgWebSocketURL;
        doc["config"]["port"] = cfgPort;
        doc["config"]["sendInterval"] = sendInterval / 1000; // Convert back to seconds for display
        doc["config"]["waterLevelEmpty"] = waterLevelEmpty;  // Add empty level
        doc["config"]["waterLevelFull"] = waterLevelFull;    // Add full level

        String jsonString;
        serializeJson(doc, jsonString);

        xSemaphoreGive(webMutex);
        return jsonString;
    }
    return "{}";
}

// Update the buildMainHTML function with proper JavaScript escaping
String buildMainHTML()
{
    String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32 Sensor Module</title>"
                  "<meta name='viewport' content='width=device-width, initial-scale=1'>"
                  "<style>"
                  "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:10px;background:#f5f5f5;margin:0;}"
                  "h1,h2{color:#333;margin-top:20px;}"
                  "input,button{width:100%;padding:10px;margin:5px 0;box-sizing:border-box;border:1px solid #ddd;border-radius:5px;}"
                  "button{background:#4CAF50;color:white;border:none;cursor:pointer;font-weight:bold;}"
                  "button:hover{background:#45a049;}"
                  ".sensor{background:white;padding:15px;margin:10px 0;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);}"
                  ".status{background:#e3f2fd;border-left:4px solid #2196f3;}"
                  ".calibrated{background:#e8f5e8;border-left:4px solid #4caf50;}"
                  ".raw{background:#fff3e0;border-left:4px solid #ff9800;}"
                  ".warning{background:#ffebee;border-left:4px solid #f44336;}"
                  ".active{background:#fff9c4;border-left:4px solid #ffc107;animation:pulse 2s infinite;}"
                  ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px;}"
                  ".value{font-size:1.2em;font-weight:bold;color:#2c5282;}"
                  ".small{font-size:0.9em;color:#666;}"
                  ".progress{background:#e0e0e0;border-radius:10px;height:20px;margin:5px 0;}"
                  ".progress-bar{background:#4caf50;height:100%;border-radius:10px;transition:width 0.3s;}"
                  "@keyframes pulse{0%,100%{opacity:1;}50%{opacity:0.7;}}"
                  "@media (max-width:600px){body{padding:5px;}.grid{grid-template-columns:1fr;}}"
                  "</style></head><body>";

    html += "<h1>🌱 ESP32 Sensor Module</h1>";
    html += "<div id='readings'></div>";
    html += "<div id='calibration-status'></div>";
    html += "<div id='manual-calibration'></div>";
    html += "<div id='config-form'></div>";

    html += "<script>"
              "let lastUpdate = 0;"
            "let currentData = {};"
            "let userIsTyping = false;"  // Add this flag
            "function updateReadings(){"
            "  fetch('/api/readings')"
            "    .then(r => r.json())"
            "    .then(data => {"
            "      currentData = data;"
            "      document.getElementById('readings').innerHTML = buildReadingsHTML(data);"
            "      document.getElementById('calibration-status').innerHTML = buildCalibrationHTML(data);"
            "      if (!userIsTyping) {"  // Only update if user is not typing
            "        document.getElementById('manual-calibration').innerHTML = buildManualCalibrationHTML();"
            "        setupInputListeners();"  // Re-attach event listeners
            "      }"
            "      if(!data.phCalibrating && !data.ecCalibrating && lastUpdate === 0){"
            "        document.getElementById('config-form').innerHTML = buildConfigHTML(data);"
            "        lastUpdate = 1;"
            "      }"
            "    })"
            "    .catch(e => console.error('Update failed:', e));"
            "}"

             "function setupInputListeners() {"
            "  const inputs = document.querySelectorAll('#manual-calibration input, #manual-calibration select');"
            "  inputs.forEach(input => {"
            "    input.addEventListener('focus', () => {"
            "      userIsTyping = true;"
            "      console.log('User started typing in:', input.id);"
            "    });"
            "    input.addEventListener('blur', () => {"
            "      setTimeout(() => {"
            "        userIsTyping = false;"
            "        console.log('User finished typing in:', input.id);"
            "      }, 1000);"  // 1 second delay after blur
            "    });"
            "    input.addEventListener('input', () => {"
            "      userIsTyping = true;"
            "    });"
            "  });"
            "}"


            "function buildReadingsHTML(data){"
            "  let html = '<h2>📊 Live Sensor Readings</h2><div class=\"grid\">';"
            "  html += '<div class=\"sensor status\">';"
            "  html += '<strong>📡 System Status</strong><br>';"
            "  html += 'WiFi: ' + (data.system.wifi_connected ? '✅ Connected (' + data.system.wifi_rssi + ' dBm)' : '❌ Disconnected') + '<br>';"
            "  html += 'AP Clients: ' + data.system.ap_clients + '<br>';"
            "  html += 'Uptime: ' + data.system.uptime + ' min<br>';"
            "  html += 'Free RAM: ' + Math.round(data.system.free_heap/1024) + ' KB';"
            "  html += '</div>';"

            "  html += '<div class=\"sensor status\">';"
            "  html += '<strong>📱 SMS Module Status</strong><br>';"
            "  html += 'SIM Module: ' + (data.sms.initialized ? '✅ Ready' : '❌ Not Ready') + '<br>';"
            "  html += 'Device ID: ' + data.sms.deviceId + '<br>';"
            "  html += 'Queue: ' + data.sms.queueSize + ' messages<br>';"
            "  if (data.sms.initialized) {"
            "    html += 'Signal: ' + data.sms.signalStrength + ' dBm<br>';"
            "    html += 'Network: ' + data.sms.networkStatus;"
            "  } else {"
            "    html += 'Signal: Not available<br>';"
            "    html += 'Network: Not available';"
            "  }"
            "  html += '</div>';"

            "  html += '<div class=\"sensor status\">';"
            "  html += '<strong>⚙️ Current Configuration</strong><br>';"
            "  html += 'SSID: ' + (data.config.ssid || 'Not configured') + '<br>';"
            "  html += 'API: ' + (data.config.api || 'Not configured') + '<br>';"
            "  html += 'Port: ' + (data.config.port || 'Not configured');"
            "  html += '</div>';"

            "  html += '<div class=\"sensor\">';"
            "  html += '<strong>🌡️ Water Temperature</strong><br>';"
            "  html += '<span class=\"value\">' + data.waterTemp.toFixed(2) + ' °C</span>';"
            "  html += '</div>';"

            "  let phClass = data.ph.calibrated ? 'calibrated' : 'raw';"
            "  html += '<div class=\"sensor ' + phClass + '\">';"
            "  html += '<strong>⚗️ pH Level</strong><br>';"
            "  html += '<span class=\"value\">' + data.ph.value.toFixed(2) + ' pH</span><br>';"
            "  html += '<span class=\"small\">Voltage: ' + data.ph.voltage.toFixed(3) + 'V | ' + (data.ph.calibrated ? 'CALIBRATED' : 'RAW') + '</span>';"
            "  html += '</div>';"

            "  let ecClass = data.ec.calibrated ? 'calibrated' : 'raw';"
            "  html += '<div class=\"sensor ' + ecClass + '\">';"
            "  html += '<strong>⚡ EC Level</strong><br>';"
            "  html += '<span class=\"value\">' + data.ec.value.toFixed(2) + ' mS/cm</span><br>';"
            "  html += '<span class=\"small\">Voltage: ' + data.ec.voltage.toFixed(3) + 'V | ' + (data.ec.calibrated ? 'CALIBRATED' : 'RAW') + '</span>';"
            "  html += '</div>';"

            "  html += '<div class=\"sensor\">';"
            "  html += '<strong>💧 Water Level</strong><br>';"
            "  html += '<span class=\"value\">' + (data.waterLevel >= 0 ? data.waterLevel.toFixed(1) + ' cm' : 'Error') + '</span>';"
            "  if (data.waterLevelPercent >= 0) {"
            "    html += '<br><span class=\"small\">Level: ' + data.waterLevelPercent.toFixed(1) + '%</span>';"
            "  }"
            "  html += '</div>';"

            "  html += '</div>';"
            "  return html;"
            "}"

            "function buildCalibrationHTML(data){"
            "  let html = '';"
            "  if(data.phCalibrating || data.ecCalibrating){"
            "    html += '<div class=\"sensor active\">';"
            "    html += '<strong>🔧 CALIBRATION IN PROGRESS</strong><br>';"
            "    if(data.phCalibrating){"
            "      let progress = (data.phCalibration.elapsed / (data.phCalibration.elapsed + data.phCalibration.remaining)) * 100;"
            "      html += '📏 pH ' + data.phCalibration.point + ' point (target: ' + data.phCalibration.target.toFixed(2) + ' pH)<br>';"
            "      html += 'Time: ' + data.phCalibration.elapsed + 's elapsed, ' + data.phCalibration.remaining + 's remaining<br>';"
            "      html += '<div class=\"progress\"><div class=\"progress-bar\" style=\"width:' + progress + '%\"></div></div>';"
            "    }"
            "    if(data.ecCalibrating){"
            "      let progress = (data.ecCalibration.elapsed / (data.ecCalibration.elapsed + data.ecCalibration.remaining)) * 100;"
            "      html += '📊 EC ' + data.ecCalibration.point + ' point (target: ' + data.ecCalibration.target.toFixed(2) + ' mS/cm)<br>';"
            "      html += 'Time: ' + data.ecCalibration.elapsed + 's elapsed, ' + data.ecCalibration.remaining + 's remaining<br>';"
            "      html += '<div class=\"progress\"><div class=\"progress-bar\" style=\"width:' + progress + '%\"></div></div>';"
            "    }"
            "    html += '<span class=\"small\">⚠️ Do not disturb sensors during calibration</span>';"
            "    html += '</div>';"
            "  }"
            "  return html;"
            "}"

            "function buildConfigHTML(data){"
            "  let html = '<h2>⚙️ Configure Wi-Fi & API</h2>';"
            "  html += '<div class=\"sensor\">';"
            "  html += '<form method=\"POST\" action=\"/save\">';"
            "  html += '<label><strong>WiFi SSID:</strong></label>';"
            "  html += '<input name=\"ssid\" required placeholder=\"Enter WiFi network name\" value=\"' + (data.config.ssid || 'Not Set') + '\">';"
            "  html += '<label><strong>WiFi Password:</strong></label>';"
            "  html += '<input name=\"pass\" type=\"password\" required placeholder=\"Enter WiFi password\">';"
            "  html += '<label><strong>API Server URL:</strong></label>';"
            "  html += '<input name=\"api\" required placeholder=\"192.168.1.100 or domain.com\" value=\"' + (data.config.api || 'Not Set') + '\">';"
            "  html += '<label><strong>API Port:</strong></label>';"
            "  html += '<input name=\"port\" type=\"number\" required value=\"' + (data.config.port || 5000) + '\">';"
            "  html += '<label><strong>WebSocket URL (Optional):</strong></label>';"
            "  html += '<input name=\"wsurl\" placeholder=\"ws://192.168.1.100:5000/ws or leave empty to use API settings\" value=\"' + (data.config.wsurl || '') + '\">';"
            "  html += '<button type=\"submit\">💾 Save Configuration & Reboot</button>';"
            "  html += '</form></div>';"
            "  return html;"
            "}"

                  "function buildManualCalibrationHTML(){"
            "  let html = '<h2>🔧 Manual Calibration Controls</h2>';"
            "  html += '<div class=\"sensor\">';"
            "  "
            "  html += '<div style=\"margin-bottom: 20px;\">';"
            "  html += '<label><strong>Calibration Point:</strong></label>';"
            "  html += '<select id=\"calibPoint\" style=\"width: 100%; padding: 8px; margin-bottom: 10px;\">';"
            "  html += '<option value=\"low\">Low Point</option>';"
            "  html += '<option value=\"mid\">Mid Point</option>';"
            "  html += '<option value=\"high\">High Point</option>';"
            "  html += '</select>';"
            "  html += '<label><strong>Calibration Point Value:</strong></label>';"
            "  html += '<input type=\"number\" id=\"calibValue\" step=\"0.01\" style=\"width: 100%; padding: 8px; margin-bottom: 10px;\" placeholder=\"Enter calibration value\">';"
            "  html += '</div>';"
            "  "
            "  html += '<div style=\"margin-bottom: 20px;\">';"
            "  html += '<button onclick=\"startCalibration(\\'pH\\')\" style=\"width: 48%; margin-right: 2%; padding: 10px; background: #4CAF50; color: white; border: none; border-radius: 4px;\">📏 Calibrate pH</button>';"
            "  html += '<button onclick=\"startCalibration(\\'EC\\')\" style=\"width: 48%; padding: 10px; background: #2196F3; color: white; border: none; border-radius: 4px;\">📊 Calibrate EC</button>';"
            "  html += '</div>';"
            "  "
            "  html += '<div style=\"margin-bottom: 20px;\">';"
            "  html += '<h3>💧 Water Level Calibration</h3>';"
            "  html += '<label><strong>Empty Range Value (cm):</strong></label>';"
            "  let currentEmpty = currentData && currentData.config && currentData.config.waterLevelEmpty ? currentData.config.waterLevelEmpty : '';"
            "  html += '<input type=\"number\" id=\"emptyValue\" step=\"0.1\" style=\"width: 100%; padding: 8px; margin: 5px 0;\" value=\"' + currentEmpty + '\" placeholder=\"Enter empty level in cm\">';"
            "  html += '<button onclick=\"calibrateWaterLevel(\\'empty\\')\" style=\"width: 100%; margin-bottom: 10px; padding: 10px; background: #FF9800; color: white; border: none; border-radius: 4px;\">📏 Set Empty</button>';"
            "  html += '<label><strong>Full Range Value (cm):</strong></label>';"
            "  let currentFull = currentData && currentData.config && currentData.config.waterLevelFull ? currentData.config.waterLevelFull : '';"
            "  html += '<input type=\"number\" id=\"fullValue\" step=\"0.1\" style=\"width: 100%; padding: 8px; margin: 5px 0;\" value=\"' + currentFull + '\" placeholder=\"Enter full level in cm\">';"
            "  html += '<button onclick=\"calibrateWaterLevel(\\'full\\')\" style=\"width: 100%; padding: 10px; background: #9C27B0; color: white; border: none; border-radius: 4px;\">📏 Set Full</button>';"
            "  html += '</div>';"
            "  "
            "  html += '<div style=\"margin-bottom: 20px;\">';"
            "  html += '<label><strong>Send Interval (seconds):</strong></label>';"
            "  let currentInterval = currentData && currentData.config && currentData.config.sendInterval ? currentData.config.sendInterval : '';"
            "  html += '<input type=\"number\" id=\"sendInterval\" min=\"1\" max=\"86400\" style=\"width: 100%; padding: 8px; margin: 5px 0;\" value=\"' + currentInterval + '\" placeholder=\"Enter send interval in seconds\">';"
            "  html += '<button onclick=\"updateSendInterval()\" style=\"width: 100%; padding: 10px; background: #607D8B; color: white; border: none; border-radius: 4px;\">⏰ Update Interval</button>';"
            "  html += '</div>';"
            "  "
            "  html += '</div>';"
            "  return html;"
            "}"

            "function startCalibration(sensorType) {"
            "  if (currentData.phCalibrating || currentData.ecCalibrating) {"
            "    alert('⚠️ Only one calibration at a time is allowed!');"
            "    return;"
            "  }"
            "  "
            "  let calibPoint = document.getElementById('calibPoint').value;"
            "  let calibValue = parseFloat(document.getElementById('calibValue').value);"
            "  "
            "  if (!calibValue || calibValue <= 0) {"
            "    alert('⚠️ Please enter a valid calibration point value!');"
            "    return;"
            "  }"
            "  "
            "  let confirmMsg = 'Start ' + sensorType + ' calibration for ' + calibPoint + ' point with value ' + calibValue + '?';"
            "  "
            "  if (confirm(confirmMsg)) {"
            "    let formData = new FormData();"
            "    formData.append('sensorType', sensorType);"
            "    formData.append('calibrationPoint', calibPoint);"
            "    formData.append('calibrationValue', calibValue);"
            "    "
            "    fetch('/api/start-calibration', {"
            "      method: 'POST',"
            "      body: formData"
            "    })"
            "    .then(r => r.json())"
            "    .then(result => {"
            "      if (result.success) {"
            "        alert('✅ ' + sensorType + ' calibration started!');"
            "      } else {"
            "        alert('❌ ' + result.message);"
            "      }"
            "    })"
            "    .catch(e => alert('❌ Error: ' + e));"
            "  }"
            "}"

            "function calibrateWaterLevel(type) {"
            "  let inputId = type === 'empty' ? 'emptyValue' : 'fullValue';"
            "  let levelValue = parseFloat(document.getElementById(inputId).value);"
            "  "
            "  if (!levelValue || levelValue <= 0) {"
            "    alert('⚠️ Please enter a valid ' + type + ' level value!');"
            "    return;"
            "  }"
            "  "
            "  let confirmMsg = 'Set ' + type + ' water level to ' + levelValue + ' cm?';"
            "  "
            "  if (confirm(confirmMsg)) {"
            "    let formData = new FormData();"
            "    formData.append('type', type);"
            "    formData.append('value', levelValue);"
            "    "
            "    fetch('/api/water-level-calibration', {"
            "      method: 'POST',"
            "      body: formData"
            "    })"
            "    .then(r => r.json())"
            "    .then(result => {"
            "      if (result.success) {"
            "        alert('✅ Water level ' + type + ' point set to ' + levelValue + ' cm!');"
            "      } else {"
            "        alert('❌ ' + result.message);"
            "      }"
            "    })"
            "    .catch(e => alert('❌ Error: ' + e));"
            "  }"
            "}"

            "function updateSendInterval() {"
            "  let interval = parseInt(document.getElementById('sendInterval').value);"
            "  "
            "  if (interval <= 0 || interval > 86400) {"  // Changed from interval < 10
            "    alert('❌ Send interval must be between 1 and 86400 seconds!');"  // Updated message
            "    return;"
            "  }"
            "  "
            "  let formData = new FormData();"
            "  formData.append('sendInterval', interval);"
            "  "
            "  fetch('/api/update-interval', {"
            "    method: 'POST',"
            "    body: formData"
            "  })"
            "  .then(r => r.json())"
            "  .then(result => {"
            "    if (result.success) {"
            "      alert('✅ Send interval updated to ' + interval + ' seconds!');"
            "    } else {"
            "      alert('❌ ' + result.message);"
            "    }"
            "  })"
            "  .catch(e => alert('❌ Error: ' + e));"
            "}"

            "updateReadings();"
             "setupInputListeners();" 
            "setInterval(updateReadings, 2000);"
            "</script></body></html>";

    return html;
}
// ─── ASYNC WEB SERVER SETUP ──────────────────────────────────────────
void startAsyncWebServer()
{
    // Use AP+STA mode like the working code
    WiFi.mode(WIFI_AP_STA);
    
    // Simple AP setup
    WiFi.softAP(AP_SSID, AP_PASS);
    dns.start(DNS_PORT, "*", WiFi.softAPIP());
    
    Serial.printf("[AP] Started: %s\n", AP_SSID);
    Serial.printf("[AP] IP: %s\n", WiFi.softAPIP().toString().c_str());

    // Main page - returns HTML
    server.on("/", HTTP_GET, [](AsyncWebServerRequest *request) {
        Serial.printf("[WEB] Root request from: %s\n", request->client()->remoteIP().toString().c_str());
        request->send(200, "text/html", buildMainHTML());
    });

    // API endpoint for real-time data - returns JSON
    server.on("/api/readings", HTTP_GET, [](AsyncWebServerRequest *request) {
        String json = getCurrentReadingsJson();
        request->send(200, "application/json", json);
    });

    // Configuration save endpoint
    server.on("/save", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("ssid", true) && request->hasParam("pass", true) &&
            request->hasParam("api", true) && request->hasParam("port", true)) {
          
          String newSSID = request->getParam("ssid", true)->value();
          String newPass = request->getParam("pass", true)->value();
          String newAPI = request->getParam("api", true)->value();
          String newWebSocketURL = request->hasParam("wsurl", true) ? request->getParam("wsurl", true)->value() : "";
          int newPort = request->getParam("port", true)->value().toInt();
          
          // Validate inputs
          if (newSSID.length() == 0 || newAPI.length() == 0 || newPort <= 0) {
            request->send(400, "text/html", "<h3>❌ Invalid input! Please check all fields.</h3>");
            return;
          }
          
          // Save configuration
          prefs.begin("config", false);
          prefs.putString("ssid", newSSID);
          prefs.putString("pass", newPass);
          prefs.putString("api", newAPI);
          prefs.putString("wsurl", newWebSocketURL);
          prefs.putInt("port", newPort);
          prefs.end();
          
          request->send(200, "text/html", 
            "<html><head><meta charset='utf-8'></head><body>"
            "<h3>✅ Configuration Saved!</h3>"
            "<p>The device will reboot in 3 seconds...</p>"
            "<p>After reboot, connect to: <strong>" + newSSID + "</strong></p>"
            "<script>setTimeout(()=>window.location.href='/',3000);</script>"
            "</body></html>");
          
          // Restart after delay
          delay(3000);
          ESP.restart();
          
        } else {
          request->send(400, "text/html", "<h3>❌ Missing required fields</h3>");
        }
    });

    // Clear WiFi credentials endpoint for troubleshooting
    server.on("/clear-wifi", HTTP_GET, [](AsyncWebServerRequest *request) {
        prefs.begin("config", false);
        prefs.remove("ssid");
        prefs.remove("pass");
        prefs.end();
        
        request->send(200, "text/html", 
            "<html><head><meta charset='utf-8'></head><body>"
            "<h3>✅ WiFi Credentials Cleared!</h3>"
            "<p>The device will reboot in 3 seconds...</p>"
            "<p>After reboot, you can configure new WiFi credentials.</p>"
            "<script>setTimeout(()=>window.location.href='/',3000);</script>"
            "</body></html>");
        
        delay(3000);
        ESP.restart();
    });

    // Handle 404 - redirect to main page for captive portal
    server.onNotFound([](AsyncWebServerRequest *request) {
        request->redirect("/");
    });

    // CORS headers for API calls
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers", "Content-Type");

    // Enhanced SMS status endpoint
    server.on("/api/sms/status", HTTP_GET, [](AsyncWebServerRequest *request) {
        StaticJsonDocument<512> doc;
        doc["simInitialized"] = simInitialized;
        doc["queueSize"] = queueSize;
        doc["deviceId"] = deviceId;
        doc["uptime"] = millis();
        
        if (simInitialized) {
            doc["signalStrength"] = getSignalStrength();
            doc["networkStatus"] = getNetworkStatus();
        } else {
            doc["signalStrength"] = 0;
            doc["networkStatus"] = "unknown";
        }
        
        String jsonStr;
        serializeJson(doc, jsonStr);
        request->send(200, "application/json", jsonStr);
    });

    // SMS send endpoint
    server.on("/sms/send", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("plain", true)) {
            String body = request->getParam("plain", true)->value();
            StaticJsonDocument<1024> doc;
            
            if (!deserializeJson(doc, body)) {
                String phoneNumber = doc["phoneNumber"] | "";
                String message = doc["message"] | "";
                String messageId = doc["messageId"] | "";

                if (phoneNumber.length() > 0 && message.length() > 0) {
                    if (addToQueue(phoneNumber, message, messageId)) {
                        request->send(200, "application/json", "{\"success\":true,\"message\":\"SMS queued\"}");
                    } else {
                        request->send(500, "application/json", "{\"success\":false,\"message\":\"Queue full\"}");
                    }
                } else {
                    request->send(400, "application/json", "{\"success\":false,\"message\":\"Invalid parameters\"}");
                }
            } else {
                request->send(400, "application/json", "{\"success\":false,\"message\":\"Invalid JSON\"}");
            }
        } else {
            request->send(400, "application/json", "{\"success\":false,\"message\":\"No data received\"}");
        }
    });

    // SMS receive endpoint
    server.on("/sms/receive", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("plain", true)) {
            String body = request->getParam("plain", true)->value();
            StaticJsonDocument<1024> doc;
            
            if (!deserializeJson(doc, body)) {
                String phoneNumber = doc["phoneNumber"] | "";
                String message = doc["message"] | "";
                String messageId = doc["messageId"] | "";
                
                Serial.printf("[SMS] Received via API: %s -> %s\n", phoneNumber.c_str(), message.c_str());
                
                // Forward to server if configured
                sendIncomingSMSToServer(phoneNumber, message, messageId);
                
                request->send(200, "application/json", "{\"success\":true}");
            } else {
                request->send(400, "application/json", "{\"success\":false,\"message\":\"Invalid JSON\"}");
            }
        } else {
            request->send(400, "application/json", "{\"success\":false,\"message\":\"No data received\"}");
        }
    });

    // Manual calibration endpoint - SIMPLIFIED to prevent resets
     server.on("/api/start-calibration", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("sensorType", true) && 
            request->hasParam("calibrationPoint", true) && 
            request->hasParam("calibrationValue", true)) {
            
            String sensorType = request->getParam("sensorType", true)->value();
            String calibPoint = request->getParam("calibrationPoint", true)->value();
            float calibValue = request->getParam("calibrationValue", true)->value().toFloat();
            
            if (calibValue <= 0) {
                request->send(200, "application/json", "{\"success\":false,\"message\":\"Invalid calibration value\"}");
                return;
            }
            
            // Check if any calibration is already in progress
            if (phCalibrationInProgress || ecCalibrationInProgress) {
                request->send(200, "application/json", "{\"success\":false,\"message\":\"Another calibration is already active\"}");
                return;
            }
            
            if (sensorType == "pH") {
                // Actually start the pH calibration
                phCalibrationInProgress = true;
                phCalibrationPoint = calibPoint;
                phTargetValue = calibValue;
                phCalibrationStartTime = millis();
                phStabilityCount = 0;
                phStabilityIndex = 0;
                phLastStableVoltage = 0;
                phCalibrationId = "manual_" + String(millis()); // Generate ID for manual calibration
                
                Serial.printf("[MANUAL CAL] ✅ Starting pH %s point calibration (target: %.2f)\n", calibPoint.c_str(), calibValue);
                request->send(200, "application/json", "{\"success\":true,\"message\":\"pH calibration started\"}");
                
            } else if (sensorType == "EC") {
                // Actually start the EC calibration
                ecCalibrationInProgress = true;
                ecCalibrationPoint = calibPoint;
                ecTargetValue = calibValue;
                ecCalibrationStartTime = millis();
                ecStabilityCount = 0;
                ecStabilityIndex = 0;
                ecLastStableVoltage = 0;
                ecCalibrationId = "manual_" + String(millis()); // Generate ID for manual calibration
                
                Serial.printf("[MANUAL CAL] ✅ Starting EC %s point calibration (target: %.2f)\n", calibPoint.c_str(), calibValue);
                request->send(200, "application/json", "{\"success\":true,\"message\":\"EC calibration started\"}");
                
            } else {
                request->send(200, "application/json", "{\"success\":false,\"message\":\"Invalid sensor type\"}");
            }
        } else {
            request->send(400, "application/json", "{\"success\":false,\"message\":\"Missing required parameters\"}");
        }
    });

    // Water level calibration endpoint - SIMPLIFIED to prevent resets
    server.on("/api/water-level-calibration", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("type", true) && request->hasParam("value", true)) {
            String type = request->getParam("type", true)->value();
            float value = request->getParam("value", true)->value().toFloat();
            
            if (value <= 0) {
                request->send(200, "application/json", "{\"success\":false,\"message\":\"Invalid water level value\"}");
                return;
            }
            
            prefs.begin("calib", false);
            if (type == "empty") {
                waterLevelEmpty = value;
                prefs.putFloat("wl_empty", waterLevelEmpty);
                Serial.printf("[WATER CAL] Empty level set to: %.1f cm\n", waterLevelEmpty);
            } else if (type == "full") {
                waterLevelFull = value;
                prefs.putFloat("wl_full", waterLevelFull);
                Serial.printf("[WATER CAL] Full level set to: %.1f cm\n", waterLevelFull);
            } else {
                prefs.end();
                request->send(200, "application/json", "{\"success\":false,\"message\":\"Invalid calibration type\"}");
                return;
            }
            prefs.end();
            
            request->send(200, "application/json", "{\"success\":true,\"message\":\"Water level calibrated\"}");
        } else {
            request->send(400, "application/json", "{\"success\":false,\"message\":\"Missing required parameters\"}");
        }
    });

    // Send interval update endpoint - SIMPLIFIED to prevent resets
    server.on("/api/update-interval", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("sendInterval", true)) {
            int interval = request->getParam("sendInterval", true)->value().toInt();
            
            if (interval <= 0 || interval > 86400) {  // Changed from interval < 10
                request->send(200, "application/json", "{\"success\":false,\"message\":\"Interval must be between 1 and 86400 seconds\"}");  // Updated message
                return;
            }
            
            sendInterval = interval * 1000; // Convert seconds to milliseconds
            prefs.begin("config", false);
            prefs.putULong("sendInterval", sendInterval);
            prefs.end();
            
            Serial.printf("[CONFIG] Send interval updated to %d seconds (%lu ms)\n", interval, sendInterval);
            request->send(200, "application/json", "{\"success\":true,\"message\":\"Send interval updated\"}");
        } else {
            request->send(400, "application/json", "{\"success\":false,\"message\":\"Missing required parameter\"}");
        }
    });

    // Start the server
    server.begin();
    Serial.println("[WEB] ✅ Async server started successfully");
    Serial.println("=========================================");
}
// ─── WIFI STA + HTTP POST ─────────────────────────────────────────────
void tryConnectSTA() {
    if (cfgSSID.length() && cfgPass.length()) {
        WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());
        Serial.print("[WIFI] Connecting to "); Serial.println(cfgSSID);
        Serial.printf("[WIFI] Password length: %d characters\n", cfgPass.length());
        
        unsigned long start = millis();
        while (millis() - start < 8000) {
            if (WiFi.status() == WL_CONNECTED) break;
            delay(500); Serial.print('.');
        }
        
        if (WiFi.status() == WL_CONNECTED) {
            Serial.println("\n[WIFI] ✅ Connected!");
            Serial.printf("[WIFI] IP: %s\n", WiFi.localIP().toString().c_str());
            Serial.printf("[WIFI] Signal strength: %d dBm\n", WiFi.RSSI());
            Serial.printf("[WIFI] Gateway: %s\n", WiFi.gatewayIP().toString().c_str());
        } else {
            Serial.printf("\n[WIFI] ❌ Connection failed (Status: %d)\n", WiFi.status());
            Serial.println("[WIFI] Status codes: 0=IDLE, 1=NO_SSID, 3=CONNECTED, 4=CONNECT_FAILED, 6=DISCONNECTED");
        }
    } else {
        Serial.println("[WIFI] No WiFi credentials configured");
    }
}

// ─── WEBSOCKET FUNCTIONS ────────────────────────────────────────────
void webSocketEvent(WStype_t type, uint8_t * payload, size_t length) {
    switch(type) {
        case WStype_DISCONNECTED:
            Serial.println("[WS] Disconnected");
            break;
        case WStype_CONNECTED:
            Serial.printf("[WS] Connected to: %s\n", payload);
            break;
        case WStype_TEXT:
            {
                String message = String((char*)payload);
                DynamicJsonDocument doc(1024);
                DeserializationError error = deserializeJson(doc, message);
                
                if (!error && doc["type"] == "sensor_update") {
                    JsonObject data = doc["data"];
                    JsonObject readings = data["readings"];
                    
                    if (readings.containsKey("waterTemp")) {
                        displayWaterTemp = readings["waterTemp"]["value"];
                    }
                    if (readings.containsKey("waterLevel")) {
                        displayWaterLevel = readings["waterLevel"]["value"];
                    }
                    if (readings.containsKey("airTemp")) {
                        displayAirTemp = readings["airTemp"]["value"];
                    }
                    if (readings.containsKey("humidity")) {
                        displayHumidity = readings["humidity"]["value"];
                    }
                    if (readings.containsKey("ph")) {
                        displayPh = readings["ph"]["value"];
                    }
                    if (readings.containsKey("ec")) {
                        displayEc = readings["ec"]["value"];
                    }
                }
            }
            break;
        case WStype_BIN:
        case WStype_ERROR:
        case WStype_FRAGMENT_TEXT_START:
        case WStype_FRAGMENT_BIN_START:
        case WStype_FRAGMENT:
        case WStype_FRAGMENT_FIN:
            break;
    }
}

void initWebSocket() {
    String host, path;
    int port;
    
    if (cfgWebSocketURL.length() > 0) {
        // Use custom WebSocket URL
        String wsUrl = cfgWebSocketURL;
        
        // Remove protocol prefix if present
        if (wsUrl.startsWith("ws://")) {
            wsUrl = wsUrl.substring(5);
        } else if (wsUrl.startsWith("wss://")) {
            wsUrl = wsUrl.substring(6);
        }
        
        // Parse host, port, and path
        int portIndex = wsUrl.indexOf(':');
        int pathIndex = wsUrl.indexOf('/');
        
        if (portIndex > 0 && (pathIndex == -1 || portIndex < pathIndex)) {
            // Port is specified
            host = wsUrl.substring(0, portIndex);
            if (pathIndex > 0) {
                port = wsUrl.substring(portIndex + 1, pathIndex).toInt();
                path = wsUrl.substring(pathIndex);
            } else {
                port = wsUrl.substring(portIndex + 1).toInt();
                path = "/";
            }
        } else if (pathIndex > 0) {
            // No port specified, path present
            host = wsUrl.substring(0, pathIndex);
            port = 80; // Default WebSocket port
            path = wsUrl.substring(pathIndex);
        } else {
            // Only host specified
            host = wsUrl;
            port = 80;
            path = "/";
        }
        
        Serial.printf("[WS] Using custom WebSocket URL: %s:%d%s\n", host.c_str(), port, path.c_str());
    } else {
        // Use default API settings
        host = cfgAPI;
        port = cfgPort;
        path = "/ws";
        Serial.printf("[WS] Using default WebSocket: %s:%d%s\n", host.c_str(), port, path.c_str());
    }
    
    webSocket.begin(host, port, path);
    webSocket.onEvent(webSocketEvent);
    webSocket.setReconnectInterval(5000);
    Serial.println("[WS] WebSocket initialized");
}

// ─── LCD FUNCTIONS ────────────────────────────────────────────────
void initLCD() {
    lcd.init();
    lcd.backlight();
    lcd.setCursor(0, 0);
    lcd.print("ECOPONICS");
    lcd.setCursor(0, 1);
    lcd.print("Initializing...");
    delay(2000);
    Serial.println("[LCD] LCD initialized");
}

void updateDisplay() {
    if (millis() - lastDisplayUpdate < displayUpdateInterval) {
        return;
    }
    
    lcd.clear();
    
    // Line 1: ECOPONICS
    lcd.setCursor(0, 0);
    lcd.print("ECOPONICS");
    
    // Line 2: wt temp: 0.0 C wt lvl: 100%
    lcd.setCursor(0, 1);
    lcd.print("wt temp:");
    lcd.print(displayWaterTemp, 1);
    lcd.print("C wt lvl:");
    lcd.print((int)displayWaterLevel);
    lcd.print("%");
    
    // Line 3: air temp: 0.0 C hum: 100%
    lcd.setCursor(0, 2);
    lcd.print("air temp:");
    lcd.print(displayAirTemp, 1);
    lcd.print("C hum:");
    lcd.print((int)displayHumidity);
    lcd.print("%");
    
    // Line 4: ph: 0.00 ec: 0.00
    lcd.setCursor(0, 3);
    lcd.print("ph:");
    lcd.print(displayPh, 2);
    lcd.print(" ec:");
    lcd.print(displayEc, 2);
    
    lastDisplayUpdate = millis();
}

void sendReadings()
{
    if (WiFi.status() != WL_CONNECTED)
    {
        Serial.println("[HTTP] WiFi not connected - skipping data send");
        return;
    }

    if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE)
    {
        // Read all sensors with strict error handling
        float waterTemp = readWaterTemperature();
        float phVoltage = readAverageVoltage(phChannel, phSamples);
        float ecVoltage = readAverageVoltage(ecChannel, ecSamples);
        float waterLevel = readWaterLevel();

        // Strict validation - no default values allowed
        if (waterTemp <= 0 || waterTemp < -10 || waterTemp > 60 || isnan(waterTemp))
        {
            Serial.printf("[TEMP] Invalid/disconnected sensor: %.2f°C - sending 0\n", waterTemp);
            waterTemp = 0;
        }

    float ph = calculatePH(phVoltage);
    float ec = calculateEC(ecVoltage);

        // Update local display variables with current sensor readings
        displayWaterTemp = waterTemp;
        displayWaterLevel = getWaterLevelPercentage();
        displayPh = ph;
        displayEc = ec;

        // Water level already handles errors in readWaterLevel
        if (waterLevel < 0 || isnan(waterLevel))
        {
            waterLevel = 0;
        }

        String baseUrl;
        if (cfgAPI.indexOf(":") > -1 || cfgPort == 0)
        {
            baseUrl = String("http://") + cfgAPI;
        }
        else
        {
            baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
        }

        String fullUrl = baseUrl + "/api/readings";
        Serial.printf("[HTTP] Target URL: %s\n", fullUrl.c_str());

        HTTPClient http;
        http.begin(fullUrl);
        http.addHeader("Content-Type", "application/json");
        http.setTimeout(10000);

        StaticJsonDocument<512> doc;
        doc["readings"]["waterTemp"] = waterTemp;
    doc["readings"]["ph"] = ph;
    doc["readings"]["ph_voltage"] = phVoltage;
    doc["readings"]["ph_raw_adc"] = phVoltage > 0 ? phVoltage * 32767.0 / 4.096 : 0;

    JsonObject ecObj = doc["readings"].createNestedObject("ec");
    ecObj["value"] = ec;
    ecObj["voltage"] = ecVoltage;
    ecObj["raw_adc"] = ecVoltage > 0 ? ecVoltage * 32767.0 / 4.096 : 0;

        doc["readings"]["waterLevel"] = waterLevel;

        String jsonStr;
        serializeJson(doc, jsonStr);

        Serial.printf("[HTTP] Payload: %s\n", jsonStr.c_str());
        Serial.printf("[HTTP] Sending: T=%.1f°C, pH=%.2f(%.3fV), EC=%.2f(%.3fV), Level=%.1fcm\n",
                      waterTemp, ph, phVoltage, ec, ecVoltage, waterLevel);

        int httpResponseCode = http.POST(jsonStr);

        if (httpResponseCode > 0)
        {
            String response = http.getString();
            if (httpResponseCode == 200 || httpResponseCode == 201)
            {
                Serial.println("[HTTP] ✅ Data sent successfully");
                Serial.printf("[HTTP] Response: %s\n", response.c_str());
            }
            else
            {
                Serial.printf("[HTTP] ❌ Server error %d\n", httpResponseCode);
                Serial.printf("[HTTP] Error response: %s\n", response.c_str());
            }
        }
        else
        {
            Serial.printf("[HTTP] ❌ Request failed with error: %d\n", httpResponseCode);
            Serial.printf("[HTTP] Error details: %s\n", http.errorToString(httpResponseCode).c_str());
        }

        http.end();
        xSemaphoreGive(webMutex);
    }
    else
    {
        Serial.println("[HTTP] ⚠️ Could not acquire mutex - skipping send");
    }
}
// COMPLETE REPLACEMENT: setup function
void setup()
{
    Serial.begin(115200);
    delay(100);

    // Create mutex for thread safety
    webMutex = xSemaphoreCreateMutex();

    // Load configuration (keeping original structure)
    prefs.begin("config", true);
    cfgSSID = prefs.getString("ssid", "");
    cfgPass = prefs.getString("pass", "");
    cfgAPI = prefs.getString("api", "");
    cfgWebSocketURL = prefs.getString("wsurl", "");
    cfgPort = prefs.getInt("port", 5000);
    sendInterval = prefs.getULong("sendInterval", 1 * 1000); // Default 1 second
    prefs.end();

    // Load calibration data including water level bounds
    prefs.begin("calib", true);
    waterLevelEmpty = prefs.getFloat("wl_empty", 50.0);  // Default empty at 50cm
    waterLevelFull = prefs.getFloat("wl_full", 5.0);     // Default full at 5cm
    prefs.end();

    // Initialize hardware
    sensors.begin();
    Wire.begin();
    ads.begin();
    ads.setGain(GAIN_ONE);
    pinMode(TRIG_PIN, OUTPUT);
    pinMode(ECHO_PIN, INPUT);
    
    // Initialize LCD
    initLCD();
    
    // Initialize calibration system
    loadCalibrationData();
    setDefaultCalibrations();

    // Start networking (AP+STA mode)
    startAsyncWebServer();
    tryConnectSTA();

    // Initialize SMS module
    Serial.println("[INIT] Initializing SMS module...");
    sim900.begin(9600, SERIAL_8N1, SIM900_RX, SIM900_TX);
    deviceId = "ESP32_" + WiFi.macAddress();
    
    // Build API endpoints
    buildAPIEndpoints();
    
    // Initialize SMS after network is ready
    initializeSIM900A();
    
    Serial.println("\n[INIT] ✅ System ready!");
    Serial.printf("📡 AP Mode: Connect to '%s' -> http://%s\n", 
                  AP_SSID, WiFi.softAPIP().toString().c_str());
    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("🌐 WiFi Connected: " + WiFi.localIP().toString());
        // Initialize WebSocket if WiFi is connected
        if (!cfgWebSocketURL.isEmpty() || !cfgAPI.isEmpty()) {
            initWebSocket();
        }
    }
    Serial.println(String("=").substring(0, 50) + "\n");
}

void loop()
{
    static unsigned long lastDiagnostic = 0;

    // Handle DNS requests (highest priority)
    dns.processNextRequest();

    // Get current sensor readings
    float phVoltage = readAverageVoltage(phChannel, phSamples);
    float ecVoltage = readAverageVoltage(ecChannel, ecSamples);

    // Handle active calibrations
    if (phCalibrationInProgress) {
        handleCalibration("pH", phVoltage, phTargetValue, phCalibrationStartTime,
                          phLastStatusTime, phCalibrationPoint);
    }

    if (ecCalibrationInProgress) {
        handleCalibration("EC", ecVoltage, ecTargetValue, ecCalibrationStartTime,
                          ecLastStatusTime, ecCalibrationPoint);
    }

    // ✅ FIXED: Send sensor data ALWAYS (even during calibration)
    if (millis() - lastSendTime > sendInterval) {
        sendReadings();
        lastSendTime = millis();
    }

    // WebSocket loop
    webSocket.loop();
    
    // Update LCD display
    updateDisplay();

    // Check for pending calibrations (only when not already calibrating)
    if (!phCalibrationInProgress && !ecCalibrationInProgress) {
        if (millis() - lastCalibrationCheckTime > calibrationCheckInterval &&
            WiFi.status() == WL_CONNECTED) {
            checkForPendingCalibrations(phVoltage, ecVoltage);
            lastCalibrationCheckTime = millis();
        }
    }

    // SMS operations - NOW WITH HIGHER PRIORITY AND FASTER PROCESSING
    if (simInitialized) {
        // Check for incoming SMS every loop (no delay!)
        checkIncomingSMS();
        
        // Process outgoing message queue
        processMessageQueue();
        
        // Check for missed messages every 30 seconds
        static unsigned long lastMissedCheck = 0;
        if (millis() - lastMissedCheck > 30000) {
            checkForMissedSMS();
            lastMissedCheck = millis();
        }
        
        // Fetch pending messages from server
        if (millis() - lastSMSFetch > SMS_FETCH_INTERVAL && WiFi.status() == WL_CONNECTED) {
            fetchPendingMessages();
            lastSMSFetch = millis();
        }
        
        // Update SIM status
        if (millis() - lastStatusUpdate > STATUS_UPDATE_INTERVAL) {
            updateSimStatus();
            lastStatusUpdate = millis();
        }
    }

    // WiFi connection monitoring and reconnection
    static unsigned long lastWiFiCheck = 0;
    if (millis() - lastWiFiCheck > 30000) { // Check every 30 seconds
        if (cfgSSID.length() && cfgPass.length() && WiFi.status() != WL_CONNECTED) {
            Serial.println("[WIFI] Connection lost, attempting to reconnect...");
            tryConnectSTA();
        } else if (WiFi.status() == WL_CONNECTED && !webSocket.isConnected() && (!cfgWebSocketURL.isEmpty() || !cfgAPI.isEmpty())) {
            // Reconnect WebSocket if WiFi is connected but WebSocket is not
            initWebSocket();
        }
        lastWiFiCheck = millis();
    }

    // Diagnostic output
    if (millis() - lastDiagnostic > 30000) {
        Serial.printf("[STATUS] Uptime: %lu min, Heap: %d, SMS Queue: %d\n",
                      millis() / 60000, ESP.getFreeHeap(), queueSize);
        Serial.printf("[STATUS] AP: %d clients, WiFi: %s, SMS: %s\n",
                      WiFi.softAPgetStationNum(),
                      WiFi.status() == WL_CONNECTED ? "Connected" : "Disconnected",
                      simInitialized ? "Ready" : "Not Ready");
        lastDiagnostic = millis();
    }

    // Minimal delay for faster SMS processing
    delay(10); // Reduced from 50ms to 10ms for faster response
}