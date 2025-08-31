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

// ----- PIN DEFINITIONS -----
#define TRIG_PIN 5     // Ultrasonic trigger
#define ECHO_PIN 18    // Ultrasonic echo
#define ONE_WIRE_BUS 4 // DS18B20 data

// SIM900A configuration
#define SIM900_TX 17
#define SIM900_RX 16

// ----- AP CONFIG -----
const char *AP_SSID = "ESP32_Hydroponic_System";
const char *AP_PASS = "12345678";
const byte DNS_PORT = 53;

// ----- SERVER OBJECTS -----
AsyncWebServer server(80);
DNSServer dns;
Preferences prefs;

// ----- SAVED SETTINGS -----
String cfgSSID, cfgPass;
String cfgAPI;
int cfgPort;

// ----- SENSOR OBJECTS -----
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);
Adafruit_ADS1115 ads;

// ----- SIM900A CONFIGURATION -----
HardwareSerial sim900(2); // ESP32 UART2
bool simInitialized = false;
unsigned long lastStatusUpdate = 0;
const unsigned long STATUS_UPDATE_INTERVAL = 60000; // 1 minute
String deviceId;

// Message queue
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
String ecCalibCompleteEndpoint;
String ecCalibCheckEndpoint;
String ecCalibParamsEndpoint;

// Timing Configuration
const unsigned long sendInterval = 2000;
const unsigned long calibrationCheckInterval = 3000;
const unsigned long fastStabilizationTime = 30000;
const unsigned long maxCalibrationTime = 180000;
const unsigned long statusUpdateInterval = 2000;
unsigned long lastFetch = 0;
const unsigned long FETCH_INTERVAL = 10000; // fetch SMS every 10s

// Calibration State
bool phCalibrationInProgress = false;
bool ecCalibrationInProgress = false;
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

// ----- ASYNC WEB SERVER MUTEX -----
SemaphoreHandle_t webMutex;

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

    phCalibEndpoint = baseUrl + "/api/sensors/calibrate/ph";
    phCalibCheckEndpoint = baseUrl + "/api/sensors/calibrate/ph/check";
    phCalibCompleteEndpoint = baseUrl + "/api/sensors/calibration/ph/complete";
    ecCalibCompleteEndpoint = baseUrl + "/api/sensors/calibration/ec/complete";
    ecCalibCheckEndpoint = baseUrl + "/api/sensors/calibration/ec/check";
    ecCalibParamsEndpoint = baseUrl + "/api/sensors/calibration/ec/esp32";

    Serial.printf("[API] Base URL: %s\n", baseUrl.c_str());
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
    float stabilityThreshold = 0.008; // 8mV threshold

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
        endpoint = phCalibCompleteEndpoint;
        doc["sessionId"] = phCalibrationId;
        doc["voltage"] = phLastStableVoltage;
        doc["ph_value"] = phTargetValue;
        doc["point"] = phCalibrationPoint;
    }
    else
    {
        endpoint = ecCalibCompleteEndpoint;
        doc["sessionId"] = ecCalibrationId;
        doc["voltage"] = ecLastStableVoltage;
        doc["ec_value"] = ecTargetValue;
        doc["point"] = ecCalibrationPoint;
    }

    doc["status"] = status;
    doc["completion_time"] = millis();
    doc["device_id"] = deviceId;

    if (!endpoint.isEmpty())
    {
        http.begin(endpoint);
        http.addHeader("Content-Type", "application/json");
        http.setTimeout(5000);

        String jsonStr;
        serializeJson(doc, jsonStr);

        int httpResponseCode = http.POST(jsonStr);
        Serial.printf("[%s CAL] Result sent to server (HTTP: %d)\n", sensorType.c_str(), httpResponseCode);

        http.end();
    }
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
    requestDoc["device_id"] = deviceId;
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
        requestDoc["device_id"] = deviceId;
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

// ─── SMS FUNCTIONS ────────────────────────────────────────────────────
// Helper function: read and return all available SIM900 output for up to `timeout` ms
String readSim900(unsigned long timeout = 1000) {
  String resp = "";
  unsigned long end = millis() + timeout;
  while (millis() < end) {
    while (sim900.available()) {
      resp += (char)sim900.read();
    }
  }
  return resp;
}

void initializeSIM900A() {
  Serial.println("Initializing SIM900A...");

  // Wait for SIM900A to respond
  int attempts = 0;
  while (attempts < 10) {
    sim900.println("AT");
    delay(1000);
    if (sim900.find("OK")) {
      Serial.println("SIM900A responded!");
      break;
    }
    attempts++;
    Serial.println("Waiting for SIM900A response...");
  }

  if (attempts >= 10) {
    Serial.println("Failed to initialize SIM900A!");
    return;
  }

  // Configure SIM900A for standard SMS
  sim900.println("AT+CMGF=1"); // Text mode
  delay(1000);
  Serial.println("Set to text mode");

  // Set SMS notification mode
  sim900.println("AT+CNMI=2,2,0,0,0");
  delay(1000);
  Serial.println("Set SMS notification mode");

  sim900.println("AT+CPMS=\"SM\",\"SM\",\"SM\"");
  delay(1000);
  Serial.println("Set SMS storage to SIM");

  // Check SMS center number
  sim900.println("AT+CSCA?");
  delay(1000);
  String response = readSim900(3000);
  Serial.println("SMS Center: " + response);

  // Delete all messages to free space
  sim900.println("AT+CMGDA=\"DEL ALL\"");
  delay(2000);
  Serial.println("Cleared all messages");

  simInitialized = true;
  Serial.println("SIM900A initialized successfully!");

  // Test SMS reception capability
  delay(2000);
  testSMSReception();

  // Send initialization message without emojis
  sendSMS("+639127602337", "Hydroponic System Online! SIM900A ready. Text menu options: 1=Sensors, 2=Actuators, 3=Rules, 4=Plant status.");
}

void testSMSReception() {
  Serial.println("Testing SMS reception capability...");
  
  // Check if SMS text mode is set
  sim900.println("AT+CMGF?");
  delay(1000);
  String response = readSim900(3000);
  Serial.println("SMS mode check: " + response);
  
  // Check message storage
  sim900.println("AT+CPMS?");
  delay(1000);
  response = readSim900(3000);
  Serial.println("Message storage: " + response);
  
  // List all messages
  sim900.println("AT+CMGL=\"ALL\"");
  delay(2000);
  response = readSim900(5000);
  Serial.println("All messages: " + response);
  
  // Check network registration
  sim900.println("AT+CREG?");
  delay(1000);
  response = readSim900(3000);
  Serial.println("Network registration: " + response);
}

void checkIncomingSMS() {
  if (!simInitialized) {
    return;
  }

  // Check for any available data from SIM900
  String response = "";
  while (sim900.available()) {
    response += (char)sim900.read();
  }
  
  if (response.length() > 0) {
    Serial.println("SIM900 Response: " + response);
    
    // Check for new message notification
    if (response.indexOf("+CMTI:") >= 0) {
      Serial.println("New SMS notification detected!");
      int commaIndex = response.indexOf(",");
      if (commaIndex > 0) {
        int index = response.substring(commaIndex + 1).toInt();
        Serial.println("SMS index: " + String(index));
        readSMS(index);
      }
    }
    
    // Check for direct SMS content (some modules send this way)
    if (response.indexOf("+CMT:") >= 0) {
      Serial.println("Direct SMS content detected!");
      // Handle direct SMS format
      handleDirectSMS(response);
    }
  }
}

void handleDirectSMS(String response) {
  Serial.println("Processing direct SMS...");
  
  String phoneNumber = "";
  String message = "";
  
  // Extract phone number from +CMT header
  int phoneStart = response.indexOf("\"+") + 2;
  int phoneEnd = response.indexOf("\"", phoneStart);
  if (phoneStart > 1 && phoneEnd > phoneStart) {
    phoneNumber = response.substring(phoneStart, phoneEnd);
  }
  
  // Extract message content (usually after the second line)
  int firstNewline = response.indexOf("\n");
  if (firstNewline > 0) {
    int secondNewline = response.indexOf("\n", firstNewline + 1);
    if (secondNewline > 0) {
      message = response.substring(secondNewline + 1);
      message.trim();
    }
  }
  
  if (phoneNumber.length() > 0 && message.length() > 0) {
    Serial.println("Direct SMS from: " + phoneNumber);
    Serial.println("Direct SMS message: " + message);
    sendIncomingSMSToServer(phoneNumber, message, String(millis()));
  }
}

void readSMS(int index) {
  Serial.println("Reading SMS at index: " + String(index));

  // Clear any pending data
  while (sim900.available()) {
    sim900.read();
  }
  
  sim900.println("AT+CMGR=" + String(index));
  delay(2000); // Increased delay

  String response = "";
  unsigned long timeout = millis() + 10000; // Increased timeout

  while (millis() < timeout) {
    if (sim900.available()) {
      response += (char)sim900.read();
    }
    delay(10); // Small delay to allow data to arrive
  }

  Serial.println("Full SMS response: " + response);

  if (response.indexOf("+CMGR:") >= 0) {
    // Parse SMS
    String phoneNumber = "";
    String message = "";

    // Extract phone number - improved parsing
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

    // Extract message - improved parsing
    int headerEnd = response.indexOf("\n", response.indexOf("+CMGR:"));
    if (headerEnd > 0) {
      int msgStart = headerEnd + 1;
      int msgEnd = response.indexOf("\n\nOK");
      if (msgEnd == -1) msgEnd = response.indexOf("\nOK");
      if (msgEnd == -1) msgEnd = response.length();
      
      if (msgStart < msgEnd) {
        message = response.substring(msgStart, msgEnd);
        message.trim();
        // Remove any remaining control characters
        message.replace("\r", "");
        message.replace("\n", " ");
      }
    }

    Serial.println("Parsed phone: '" + phoneNumber + "'");
    Serial.println("Parsed message: '" + message + "'");

    if (phoneNumber.length() > 0 && message.length() > 0) {
      Serial.println("✓ SMS parsed successfully!");
      Serial.println("From: " + phoneNumber);
      Serial.println("Message: " + message);

      // Send to server first
      sendIncomingSMSToServer(phoneNumber, message, String(millis()));
    } else {
      Serial.println("✗ Failed to parse SMS properly");
    }
  } else {
    Serial.println("✗ No +CMGR response found");
  }

  // Delete the message to free space
  delay(1000);
  sim900.println("AT+CMGD=" + String(index));
  delay(1000);
  Serial.println("SMS deleted from index " + String(index));
}

void processMessageQueue() {
  if (queueSize == 0 || !simInitialized) {
    return;
  }

  SMSMessage* msg = &messageQueue[queueHead];

  if (millis() >= msg->nextRetry) {
    Serial.println("Processing SMS: " + msg->phoneNumber + " - " + msg->message);

    if (sendSMS(msg->phoneNumber, msg->message)) {
      Serial.println("SMS sent successfully!");
      
      // Report successful delivery to server
      reportDeliveryStatus(msg->messageId, "sent", true);
      
      // Remove from queue
      queueHead = (queueHead + 1) % MAX_QUEUE_SIZE;
      queueSize--;
    } else {
      msg->attempts++;
      if (msg->attempts >= 3) {
        Serial.println("SMS failed after 3 attempts, removing from queue");
        
        // Report failed delivery to server
        reportDeliveryStatus(msg->messageId, "failed", false);
        
        queueHead = (queueHead + 1) % MAX_QUEUE_SIZE;
        queueSize--;
      } else {
        msg->nextRetry = millis() + 30000; // Retry in 30 seconds
        Serial.println("SMS failed, will retry in 30 seconds");
      }
    }
  }
}

bool sendSMS(String phoneNumber, String message) {
  if (!simInitialized) {
    return false;
  }

  // Use standard SMS sending for all messages
  return sendStandardSMS(phoneNumber, message);
}

bool sendStandardSMS(String phoneNumber, String message) {
  String formattedNumber = formatPhoneNumber(phoneNumber);
  
  Serial.println("Sending SMS to: " + formattedNumber);
  Serial.println("Message length: " + String(message.length()));
  Serial.println("Message preview: " + message.substring(0, min(100, (int)message.length())));

  // Clear any pending data first
  while (sim900.available()) {
    sim900.read();
  }

  sim900.print("AT+CMGS=\"" + formattedNumber + "\"\r");
  Serial.println(">> AT+CMGS command sent");
  
  String resp = readSim900(5000);
  Serial.println("SIM900 response: " + resp);

  if (resp.indexOf('>') >= 0) {
    Serial.println(">> Got prompt, sending message body...");
    
    while (sim900.available()) {
      sim900.read();
    }
    
    sim900.print(message);
    delay(100);
    sim900.write(26); // Ctrl+Z
    Serial.println(">> Message body sent with Ctrl+Z");
    
    String finalResponse = "";
    unsigned long startTime = millis();
    unsigned long timeout = 30000; // Increased timeout to 30 seconds
    
    while (millis() - startTime < timeout) {
      if (sim900.available()) {
        String chunk = sim900.readStringUntil('\n');
        finalResponse += chunk + "\n";
        Serial.println(">> Response chunk: " + chunk);
        
        if (finalResponse.indexOf("OK") >= 0) {
          Serial.println("✓ SMS sent successfully!");
          return true;
        } else if (finalResponse.indexOf("ERROR") >= 0) {
          Serial.println("✗ SMS sending failed with ERROR");
          Serial.println("Full error response: " + finalResponse);
          return false;
        }
        
        if (finalResponse.length() > 1000) {
          finalResponse = "";
        }
      }
      delay(50);
    }
    
    Serial.println("✗ Timeout waiting for SMS delivery confirmation");
    Serial.println("Final response received: " + finalResponse);
    return false;
  } else {
    Serial.println("✗ No '>' prompt received");
    Serial.println("Full response: " + resp);
    return false;
  }
}

String formatPhoneNumber(String phoneNumber) {
  String formattedNumber = phoneNumber;
  
  // Remove formatting characters
  formattedNumber.replace(" ", "");
  formattedNumber.replace("-", "");
  formattedNumber.replace("(", "");
  formattedNumber.replace(")", "");
  
  // Handle different number formats
  if (formattedNumber.startsWith("+")) {
    // Already formatted
  } else if (formattedNumber.startsWith("63") && formattedNumber.length() >= 12) {
    formattedNumber = "+" + formattedNumber;
  } else if (formattedNumber.startsWith("9") && formattedNumber.length() == 10) {
    formattedNumber = "+63" + formattedNumber;
  } else if (formattedNumber.startsWith("0") && formattedNumber.length() == 11) {
    formattedNumber = "+63" + formattedNumber.substring(1);
  } else if (formattedNumber.length() >= 10 && !formattedNumber.startsWith("+")) {
    formattedNumber = "+63" + formattedNumber;
  }
  
  return formattedNumber;
}

void sendIncomingSMSToServer(String phoneNumber, String message, String messageId) {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
      baseUrl = String("http://") + cfgAPI;
    } else {
      baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    http.begin(baseUrl + "/api/sms/receive");
    http.addHeader("Content-Type", "application/json");

    DynamicJsonDocument doc(1024);
    doc["phoneNumber"] = phoneNumber;
    doc["message"] = message;
    doc["messageId"] = messageId;
    doc["timestamp"] = millis();
    doc["deviceId"] = deviceId;

    String jsonString;
    serializeJson(doc, jsonString);

    int httpResponseCode = http.POST(jsonString);

    if (httpResponseCode > 0) {
      String response = http.getString();
      Serial.println("Server response: " + response);
    } else {
      Serial.println("Error sending SMS to server: " + String(httpResponseCode));
    }

    http.end();
  }
}

int getSignalStrength() {
  sim900.println("AT+CSQ");
  delay(1000);

  String response = "";
  unsigned long timeout = millis() + 3000;

  while (millis() < timeout) {
    if (sim900.available()) {
      response += sim900.readString();
      break;
    }
  }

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

  String response = "";
  unsigned long timeout = millis() + 3000;

  while (millis() < timeout) {
    if (sim900.available()) {
      response += sim900.readString();
      break;
    }
  }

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
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    String baseUrl;
    if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
      baseUrl = String("http://") + cfgAPI;
    } else {
      baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
    }
    
    http.begin(baseUrl + "/api/sms/sim-status");
    http.addHeader("Content-Type", "application/json");

    DynamicJsonDocument doc(512);
    doc["signalStrength"] = getSignalStrength();
    doc["networkStatus"] = getNetworkStatus();
    doc["timestamp"] = millis();
    doc["deviceId"] = deviceId;

    String jsonString;
    serializeJson(doc, jsonString);

    int httpResponseCode = http.POST(jsonString);

    if (httpResponseCode > 0) {
      Serial.println("SIM status updated on server");
    } else {
      Serial.println("Failed to update SIM status: " + String(httpResponseCode));
    }

    http.end();
  }
}

void fetchPendingMessages() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String baseUrl;
  if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
    baseUrl = String("http://") + cfgAPI;
  } else {
    baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
  }
  
  http.begin(baseUrl + "/api/sms/pending-messages?deviceId=" + deviceId);
  int code = http.GET();
  
  Serial.println("Fetch response code: " + String(code));
  
  if (code == 200) {
    String response = http.getString();
    Serial.println("Server response: " + response);
    
    DynamicJsonDocument doc(2048);
    DeserializationError error = deserializeJson(doc, response);
    
    if (error) {
      Serial.println("JSON parsing failed: " + String(error.c_str()));
      http.end();
      return;
    }
    
    if (doc["success"]) {
      // Check if there are pending messages
      JsonObject data = doc["data"];
      if (data["hasPendingMessages"]) {
        JsonArray messages = data["messages"];
        
        Serial.println("Found " + String(messages.size()) + " pending messages");
        
        for (JsonVariant m : messages) {
          String phoneNumber = m["phoneNumber"];
          String messageText = m["message"];
          String messageId = m["messageId"];
          
          Serial.println("Queuing message ID: " + messageId + " to " + phoneNumber);
          
          if (addToQueue(phoneNumber, messageText, messageId)) {
            // Acknowledge receipt to server
            acknowledgeMessageToServer(messageId);
          }
        }
      } else {
        Serial.println("No pending messages");
      }
    } else {
      Serial.println("Server error: " + doc["message"].as<String>());
    }
  } else {
    Serial.println("HTTP error: " + String(code));
  }
  
  http.end();
}

void acknowledgeMessageToServer(String messageId) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String baseUrl;
  if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
    baseUrl = String("http://") + cfgAPI;
  } else {
    baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
  }
  
  http.begin(baseUrl + "/api/sms/acknowledge");
  http.addHeader("Content-Type", "application/json");

  DynamicJsonDocument doc(256);
  doc["messageId"] = messageId;
  doc["status"] = "received";
  doc["deviceId"] = deviceId;

  String jsonString;
  serializeJson(doc, jsonString);

  int httpResponseCode = http.POST(jsonString);
  
  if (httpResponseCode > 0) {
    Serial.println("Message " + messageId + " acknowledged");
  } else {
    Serial.println("Failed to acknowledge message " + messageId);
  }

  http.end();
}

void reportDeliveryStatus(String messageId, String status, bool success) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String baseUrl;
  if (cfgAPI.indexOf(":") > -1 || cfgPort == 0) {
    baseUrl = String("http://") + cfgAPI;
  } else {
    baseUrl = String("http://") + cfgAPI + ":" + cfgPort;
  }
  
  http.begin(baseUrl + "/api/sms/delivery-status");
  http.addHeader("Content-Type", "application/json");

  DynamicJsonDocument doc(512);
  doc["messageId"] = messageId;
  doc["status"] = status;
  doc["success"] = success;
  doc["deviceId"] = deviceId;

  String jsonString;
  serializeJson(doc, jsonString);

  int httpResponseCode = http.POST(jsonString);
  
  if (httpResponseCode > 0) {
    Serial.println("Delivery status reported for " + messageId + ": " + status);
  } else {
    Serial.println("Failed to report delivery status for " + messageId);
  }

  http.end();
}

String cleanMessageText(String message) {
  // Remove any problematic characters that might cause SMS issues
  message.replace("°", "");  // Remove degree symbols
  message.replace("•", "-"); // Replace bullets with dashes
  
  // Remove non-ASCII characters
  String cleaned = "";
  for (int i = 0; i < message.length(); i++) {
    char c = message.charAt(i);
    if (c >= 32 && c <= 126) { // Keep printable ASCII characters
      cleaned += c;
    } else if (c == '\n' || c == '\r') { // Keep newlines
      cleaned += c;
    }
  }
  
  return cleaned;
}

bool addToQueue(String phoneNumber, String message, String messageId) {
  if (queueSize >= MAX_QUEUE_SIZE) {
    return false;
  }

  // Clean the message before adding to queue
  String cleanedMessage = cleanMessageText(message);

  messageQueue[queueTail].phoneNumber = phoneNumber;
  messageQueue[queueTail].message = cleanedMessage;
  messageQueue[queueTail].messageId = messageId;
  messageQueue[queueTail].attempts = 0;
  messageQueue[queueTail].nextRetry = millis();

  queueTail = (queueTail + 1) % MAX_QUEUE_SIZE;
  queueSize++;

  Serial.println("Message added to queue (cleaned): " + cleanedMessage.substring(0, 50) + "...");
  return true;
}

// ─── WEB SERVER AND HTML ────────────────────────────────────────────
// Update getCurrentReadingsJson function to include configuration and SMS data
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

        StaticJsonDocument<1024> doc; // Increased size for config and SMS data
        doc["waterTemp"] = wt;
        doc["ph"]["value"] = ph;
        doc["ph"]["voltage"] = phVoltage;
        doc["ph"]["calibrated"] = phIsCalibrated;
        doc["ec"]["value"] = ec;
        doc["ec"]["voltage"] = ecVoltage;
        doc["ec"]["calibrated"] = ecIsCalibrated;
        doc["waterLevel"] = lvl >= 0 ? lvl : -1;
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
        
        // SMS system status
        doc["sms"]["initialized"] = simInitialized;
        doc["sms"]["queue_size"] = queueSize;
        doc["sms"]["signal_strength"] = getSignalStrength();
        doc["sms"]["network_status"] = getNetworkStatus();

        // Add configuration data
        doc["config"]["ssid"] = cfgSSID;
        doc["config"]["api"] = cfgAPI;
        doc["config"]["port"] = cfgPort;

        String jsonString;
        serializeJson(doc, jsonString);

        xSemaphoreGive(webMutex);
        return jsonString;
    }
    return "{}";
}

// Update the buildMainHTML function with proper JavaScript escaping and SMS info
String buildMainHTML()
{
    String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32 Integrated Hydroponic System</title>"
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

    html += "<h1>🌱 ESP32 Integrated Hydroponic System</h1>";
    html += "<div id='readings'></div>";
    html += "<div id='calibration-status'></div>";
    html += "<div id='config-form'></div>";

    html += "<script>"
            "let lastUpdate = 0;"
            "let currentData = {};"
            "function updateReadings(){"
            "  fetch('/api/readings')"
            "    .then(r => r.json())"
            "    .then(data => {"
            "      currentData = data;"
            "      document.getElementById('readings').innerHTML = buildReadingsHTML(data);"
            "      document.getElementById('calibration-status').innerHTML = buildCalibrationHTML(data);"
            "      if(!data.phCalibrating && !data.ecCalibrating && lastUpdate === 0){"
            "        document.getElementById('config-form').innerHTML = buildConfigHTML(data);"
            "        lastUpdate = 1;"
            "      }"
            "    })"
            "    .catch(e => console.error('Update failed:', e));"
            "}"

            "function buildReadingsHTML(data){"
            "  let html = '<h2>📊 Live System Status</h2><div class=\"grid\">';"
            "  html += '<div class=\"sensor status\">';"
            "  html += '<strong>📡 System Status</strong><br>';"
            "  html += 'WiFi: ' + (data.system.wifi_connected ? '✅ Connected (' + data.system.wifi_rssi + ' dBm)' : '❌ Disconnected') + '<br>';"
            "  html += 'AP Clients: ' + data.system.ap_clients + '<br>';"
            "  html += 'Uptime: ' + data.system.uptime + ' min<br>';"
            "  html += 'Free RAM: ' + Math.round(data.system.free_heap/1024) + ' KB';"
            "  html += '</div>';"

            "  html += '<div class=\"sensor status\">';"
            "  html += '<strong>📱 SMS Module</strong><br>';"
            "  html += 'Status: ' + (data.sms.initialized ? '✅ Initialized' : '❌ Not Ready') + '<br>';"
            "  html += 'Network: ' + data.sms.network_status.replace(\"_\", \" \") + '<br>';"
            "  html += 'Signal: ' + data.sms.signal_strength + ' dBm<br>';"
            "  html += 'Queue: ' + data.sms.queue_size + ' messages';"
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
            "  html += '<input name=\"ssid\" required placeholder=\"Enter WiFi network name\" value=\"' + (data.config.ssid || '') + '\">';"
            "  html += '<label><strong>WiFi Password:</strong></label>';"
            "  html += '<input name=\"pass\" type=\"password\" placeholder=\"Enter WiFi password\">';"
            "  html += '<label><strong>API Server URL:</strong></label>';"
            "  html += '<input name=\"api\" required placeholder=\"192.168.1.100 or domain.com\" value=\"' + (data.config.api || '') + '\">';"
            "  html += '<label><strong>API Port:</strong></label>';"
            "  html += '<input name=\"port\" type=\"number\" required value=\"' + (data.config.port || 5000) + '\">';"
            "  html += '<button type=\"submit\">💾 Save Configuration & Reboot</button>';"
            "  html += '</form></div>';"
            "  return html;"
            "}"

            "updateReadings();"
            "setInterval(updateReadings, 2000);"
            "</script></body></html>";

    return html;
}
// ─── ASYNC WEB SERVER SETUP ──────────────────────────────────────────
void startAsyncWebServer()
{
    WiFi.mode(WIFI_AP_STA);

    // Configure AP with specific IP settings
    WiFi.softAPConfig(IPAddress(192, 168, 4, 1),
                      IPAddress(192, 168, 4, 1),
                      IPAddress(255, 255, 255, 0));

    bool result = WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);

    if (!result)
    {
        Serial.println("[AP] Failed to create AP! Retrying...");
        delay(1000);
        result = WiFi.softAP(AP_SSID, AP_PASS);
    }

    IPAddress apIP = WiFi.softAPIP();
    Serial.printf("[AP] Status: %s\n", result ? "SUCCESS" : "FAILED");
    Serial.printf("[AP] IP: %s\n", apIP.toString().c_str());
    Serial.printf("[AP] SSID: %s\n", AP_SSID);
    Serial.printf("[AP] Password: %s\n", AP_PASS);
    Serial.printf("[AP] Connect to WiFi and open: http://%s\n", apIP.toString().c_str());

    // Start DNS server for captive portal
    dns.start(DNS_PORT, "*", apIP);
    Serial.printf("[DNS] Server started on port %d\n", DNS_PORT);

    // Main page - returns HTML
    server.on("/", HTTP_GET, [](AsyncWebServerRequest *request)
              { request->send(200, "text/html", buildMainHTML()); });

    // API endpoint for real-time data - returns JSON
    server.on("/api/readings", HTTP_GET, [](AsyncWebServerRequest *request)
              {
    String json = getCurrentReadingsJson();
    request->send(200, "application/json", json); });

    // Configuration save endpoint
    server.on("/save", HTTP_POST, [](AsyncWebServerRequest *request)
              {
    if (request->hasParam("ssid", true) && request->hasParam("pass", true) &&
        request->hasParam("api", true) && request->hasParam("port", true)) {
      
      String newSSID = request->getParam("ssid", true)->value();
      String newPass = request->getParam("pass", true)->value();
      String newAPI = request->getParam("api", true)->value();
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
    } });

    // Handle 404 - redirect to main page for captive portal
    server.onNotFound([](AsyncWebServerRequest *request)
                      { request->redirect("/"); });

    // CORS headers for API calls
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers", "Content-Type");

    server.begin();
    Serial.println("[WEB] Async server started successfully");
    Serial.println("=========================================");
}

// ─── WIFI STA + HTTP POST ─────────────────────────────────────────────
void tryConnectSTA()
{
    if (cfgSSID.isEmpty())
    {
        Serial.println("[WIFI] No SSID configured, staying in AP mode only");
        return;
    }

    Serial.printf("[WIFI] Connecting to '%s'...\n", cfgSSID.c_str());
    WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());

    unsigned long startTime = millis();
    while (millis() - startTime < 15000)
    { // 15 second timeout
        if (WiFi.status() == WL_CONNECTED)
            break;
        delay(500);
        Serial.print(".");
    }

    if (WiFi.status() == WL_CONNECTED)
    {
        Serial.printf("\n[WIFI] ✅ Connected! IP: %s\n", WiFi.localIP().toString().c_str());
        Serial.printf("[WIFI] Signal strength: %d dBm\n", WiFi.RSSI());
    }
    else
    {
        Serial.printf("\n[WIFI] ❌ Connection failed (Status: %d)\n", WiFi.status());
        Serial.println("[WIFI] Will retry in AP mode. Check SSID/password.");
    }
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
        doc["deviceId"] = deviceId;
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
// ─── SETUP & MAIN LOOP ────────────────────────────────────────────────
void setup()
{
    Serial.begin(115200);
    delay(1000);
    Serial.println("\n" + String("=").substring(0, 50));
    Serial.println("🌱 ESP32 Integrated Hydroponic System");
    Serial.println(String("=").substring(0, 50));

    // Create mutex for thread safety
    webMutex = xSemaphoreCreateMutex();
    if (webMutex == NULL)
    {
        Serial.println("[INIT] ❌ Failed to create mutex!");
        while (1)
            ;
    }

    // Load configuration
    prefs.begin("config", true);
    cfgSSID = prefs.getString("ssid", "");
    cfgPass = prefs.getString("pass", "");
    cfgAPI = prefs.getString("api", "");
    cfgPort = prefs.getInt("port", 5000);
    prefs.end();

    Serial.printf("[CONFIG] SSID: %s\n", cfgSSID.c_str());
    Serial.printf("[CONFIG] API: %s:%d\n", cfgAPI.c_str(), cfgPort);

    // Initialize sensors
    Serial.println("[INIT] Starting sensor initialization...");

    sensors.begin();
    int deviceCount = sensors.getDeviceCount();
    Serial.printf("[INIT] DS18B20 sensors found: %d\n", deviceCount);

    Wire.begin();
    if (!ads.begin())
    {
        Serial.println("[INIT] ❌ ADS1115 initialization failed!");
        while (1)
        {
            delay(1000);
            Serial.println("[INIT] Retrying ADS1115...");
            if (ads.begin())
                break;
        }
    }
    ads.setGain(GAIN_ONE);
    Serial.println("[INIT] ✅ ADS1115 initialized");

    // Initialize ultrasonic sensor pins
    pinMode(TRIG_PIN, OUTPUT);
    pinMode(ECHO_PIN, INPUT);
    Serial.println("[INIT] ✅ Ultrasonic sensor pins configured");

    // Start networking and web server
    startAsyncWebServer();
    tryConnectSTA();

    // Set device ID
    deviceId = "ESP32_" + WiFi.macAddress();
    deviceId.replace(":", "");
    Serial.printf("[INIT] Device ID: %s\n", deviceId.c_str());

    // Initialize SIM900A
    sim900.begin(9600, SERIAL_8N1, SIM900_RX, SIM900_TX);
    initializeSIM900A();

    // Initialize calibration system
    buildAPIEndpoints();
    loadCalibrationData();
    setDefaultCalibrations();

    if (WiFi.status() == WL_CONNECTED)
    {
        fetchECCalibrationFromServer();
    }

    Serial.println("\n[INIT] ✅ System ready!");
    Serial.println("📡 AP Mode: " + WiFi.softAPIP().toString());
    if (WiFi.status() == WL_CONNECTED)
    {
        Serial.println("🌐 WiFi: " + WiFi.localIP().toString());
    }
    Serial.println(String("=").substring(0, 50) + "\n");
}

void loop()
{
    static unsigned long lastDiagnostic = 0;

    // Handle DNS requests for captive portal
    dns.processNextRequest();

    // SMS tasks
    if (millis() - lastFetch >= FETCH_INTERVAL) {
        fetchPendingMessages();
        lastFetch = millis();
    }
    processMessageQueue();
    checkIncomingSMS();
    if (millis() - lastStatusUpdate > STATUS_UPDATE_INTERVAL) {
        updateSimStatus();
        lastStatusUpdate = millis();
    }

    // Diagnostic output every 30 seconds
    if (millis() - lastDiagnostic > 30000)
    {
        Serial.printf("[STATUS] Uptime: %lu min, Free heap: %d bytes\n",
                      millis() / 60000, ESP.getFreeHeap());
        Serial.printf("[STATUS] AP clients: %d, WiFi: %s (%d dBm)\n",
                      WiFi.softAPgetStationNum(),
                      WiFi.status() == WL_CONNECTED ? "Connected" : "Disconnected",
                      WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0);
        lastDiagnostic = millis();
    }

    // Get current sensor readings (protected by mutex in async functions)
    float phVoltage = readAverageVoltage(phChannel, phSamples);
    float ecVoltage = readAverageVoltage(ecChannel, ecSamples);

    // Handle active calibrations
    if (phCalibrationInProgress)
    {
        handleCalibration("pH", phVoltage, phTargetValue, phCalibrationStartTime,
                          phLastStatusTime, phCalibrationPoint);
    }

    if (ecCalibrationInProgress)
    {
        handleCalibration("EC", ecVoltage, ecTargetValue, ecCalibrationStartTime,
                          ecLastStatusTime, ecCalibrationPoint);
    }

    // Normal operation when not calibrating
    if (!phCalibrationInProgress && !ecCalibrationInProgress)
    {
        // Send sensor data periodically
        if (millis() - lastSendTime > sendInterval)
        {
            sendReadings();
            lastSendTime = millis();
        }

        // Check for pending calibrations
        if (millis() - lastCalibrationCheckTime > calibrationCheckInterval &&
            WiFi.status() == WL_CONNECTED)
        {
            checkForPendingCalibrations(phVoltage, ecVoltage);
            lastCalibrationCheckTime = millis();
        }
    }

    // Small delay to prevent watchdog issues
    delay(50);
}
