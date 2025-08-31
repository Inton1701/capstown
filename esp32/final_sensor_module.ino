#include <Wire.h>
#include <Adafruit_ADS1X15.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

Adafruit_ADS1115 ads;
Preferences preferences;

// WiFi Configuration
const char* ssid = "HESOYAM";
const char* password = "dikoalam";

// API Endpoints
const char* apiEndpoint = "http://192.168.1.4:5000/api/readings";

// SIMPLIFIED pH Endpoints - Same pattern as EC
const char* phCalibEndpoint = "http://192.168.1.4:5000/api/sensors/calibrate/ph";
const char* phCalibCheckEndpoint = "http://192.168.1.4:5000/api/sensors/calibrate/ph/check";
const char* phCalibCompleteEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ph/complete";

// EC Endpoints
const char* ecCalibCompleteEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ec/complete";
const char* ecCalibCheckEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ec/check";
const char* ecCalibParamsEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ec/esp32";

// Hardware Configuration - OPTIMIZED for speed
const int phChannel = 0;
const int ecChannel = 1;
const int phSamples = 50;  // REDUCED - Same as EC for consistency
const int ecSamples = 20;  // Consistent sample count

// Calibration Structures
struct PHPoint {
  float pH;
  float voltage;
  bool valid;
};

struct ECPoint {
  float ec;
  float voltage;
  bool valid;
};

// Calibration Data
PHPoint phCalLow = {0, 0, false}, phCalMid = {0, 0, false}, phCalHigh = {0, 0, false};
ECPoint ecCalLow = {0, 0, false}, ecCalMid = {0, 0, false}, ecCalHigh = {0, 0, false};
bool phIsCalibrated = false;
bool ecIsCalibrated = false;

// FAST Timing Configuration - Same for both sensors
const unsigned long sendInterval = 2000;
const unsigned long calibrationCheckInterval = 3000;
const unsigned long fastStabilizationTime = 30000;  // 15 seconds for both
const unsigned long maxCalibrationTime = 180000;     // 3 minutes
const unsigned long statusUpdateInterval = 2000;

// Unified Calibration State - Same structure for both sensors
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

// IDENTICAL Stability Tracking for both sensors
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

void setup() {
  Serial.begin(115200);
  Serial.println("\n=== FAST Unified pH/EC Sensor Calibration System ===");
  
  Wire.begin();
  if (!ads.begin()) {
    Serial.println("[ERROR] Failed to initialize ADS1115");
    while (1);
  }
  ads.setGain(GAIN_ONE);
  Serial.println("[INIT] ADS1115 initialized successfully");

  connectToWiFi();
  loadCalibrationData();
  setDefaultCalibrations();
  fetchECCalibrationFromServer();
  printCalibrationStatus();
  
  Serial.println("[INIT] System ready - FAST calibration mode enabled");
  Serial.println("=====================================================\n");
}

void loop() {
  float phVoltage = readAverageVoltage(phChannel, phSamples);
  float ecVoltage = readAverageVoltage(ecChannel, ecSamples);
  float phValue = calculatePH(phVoltage);
  float ecValue = calculateEC(ecVoltage);

  // Handle calibrations - IDENTICAL logic for both sensors
  if (phCalibrationInProgress) {
    handleCalibration("pH", phVoltage, phTargetValue, phCalibrationStartTime, 
                     phLastStatusTime, phCalibrationPoint);
  }
  
  if (ecCalibrationInProgress) {
    handleCalibration("EC", ecVoltage, ecTargetValue, ecCalibrationStartTime, 
                     ecLastStatusTime, ecCalibrationPoint);
  }

  // Normal operation
  if (!phCalibrationInProgress && !ecCalibrationInProgress) {
    Serial.printf("[READINGS] pH: %.2f (%.3fV) %s | EC: %.2f mS/cm (%.3fV) %s\n", 
                  phValue, phVoltage, phIsCalibrated ? "CAL" : "RAW",
                  ecValue, ecVoltage, ecIsCalibrated ? "CAL" : "RAW");
    
    if (millis() - lastSendTime > sendInterval && WiFi.status() == WL_CONNECTED) {
      sendSensorDataToServer(phValue, phVoltage, ecValue, ecVoltage);
      lastSendTime = millis();
    }
    
    if (millis() - lastCalibrationCheckTime > calibrationCheckInterval && WiFi.status() == WL_CONNECTED) {
      checkForPendingCalibrations(phVoltage, ecVoltage);
      lastCalibrationCheckTime = millis();
    }
  }
  
  delay(50); // Fast loop
}

// UNIFIED calibration handler - Same logic for both sensors
void handleCalibration(String sensorType, float voltage, float targetValue, 
                      unsigned long calibrationStartTime, unsigned long &lastStatusTime, 
                      String calibrationPoint) {
  unsigned long currentTime = millis();
  unsigned long elapsedTime = currentTime - calibrationStartTime;
  
  // Check for timeout
  if (elapsedTime > maxCalibrationTime) {
    Serial.printf("[%s CAL] Timeout after %d seconds - completing with current reading\n", 
                  sensorType.c_str(), maxCalibrationTime/1000);
    completeCalibration(sensorType);
    return;
  }
  
  // Status updates
  if (currentTime - lastStatusTime > statusUpdateInterval) {
    int elapsedSeconds = elapsedTime / 1000;
    int remainingSeconds = (maxCalibrationTime / 1000) - elapsedSeconds;
    Serial.printf("[%s CAL] %s point (%.2f %s): %ds elapsed, %ds remaining\n", 
                  sensorType.c_str(), calibrationPoint.c_str(), targetValue,
                  sensorType == "pH" ? "pH" : "mS/cm", elapsedSeconds, remainingSeconds);
    lastStatusTime = currentTime;
  }
  
  // LOCAL completion when stable - SAME for both sensors
  if (areReadingsStable(sensorType, voltage)) {
    Serial.printf("[%s CAL] ✓ Readings stable - completing calibration locally\n", sensorType.c_str());
    completeCalibration(sensorType);
  }
}

// IDENTICAL stability checking for both sensors
bool areReadingsStable(String sensorType, float voltage) {
  float* stabilityHistory;
  int* stabilityIndex;
  int* stabilityCount;
  float* lastStableVoltage;
  unsigned long calibrationStartTime;
  
  if (sensorType == "pH") {
    stabilityHistory = phStabilityHistory;
    stabilityIndex = &phStabilityIndex;
    stabilityCount = &phStabilityCount;
    lastStableVoltage = &phLastStableVoltage;
    calibrationStartTime = phCalibrationStartTime;
  } else {
    stabilityHistory = ecStabilityHistory;
    stabilityIndex = &ecStabilityIndex;
    stabilityCount = &ecStabilityCount;
    lastStableVoltage = &ecLastStableVoltage;
    calibrationStartTime = ecCalibrationStartTime;
  }
  
  // Fast stabilization - same for both
  if (millis() - calibrationStartTime < fastStabilizationTime) {
    return false;
  }
  
  // Update stability history
  stabilityHistory[*stabilityIndex] = voltage;
  *stabilityIndex = (*stabilityIndex + 1) % 5;
  
  if (++(*stabilityCount) < 5) {
    return false;
  }
  
  // Calculate variance
  float sum = 0, min_v = 5.0, max_v = 0.0;
  for (int i = 0; i < 5; i++) {
    sum += stabilityHistory[i];
    if (stabilityHistory[i] < min_v) min_v = stabilityHistory[i];
    if (stabilityHistory[i] > max_v) max_v = stabilityHistory[i];
  }
  
  float avgVoltage = sum / 5.0;
  float variation = max_v - min_v;
  
  // SAME stability threshold for both sensors
  float stabilityThreshold = 0.008;  // 8mV for both pH and EC
  
  bool isStable = variation < stabilityThreshold;
  
  Serial.printf("[%s CAL] Stability: %.4fV variation (thresh: %.4fV) - %s\n", 
                sensorType.c_str(), variation, stabilityThreshold, 
                isStable ? "STABLE" : "CHECKING");
  
  if (isStable) {
    *lastStableVoltage = avgVoltage;
    return true;
  }
  
  return false;
}

// UNIFIED completion handler
void completeCalibration(String sensorType) {
  if (sensorType == "pH") {
    completePHCalibration();
  } else {
    completeECCalibration();
  }
}

void completePHCalibration() {
  if (!phCalibrationInProgress) return;
  
  float finalVoltage = phLastStableVoltage > 0 ? phLastStableVoltage : readAverageVoltage(phChannel, phSamples);
  
  // Update calibration point
  PHPoint* point = nullptr;
  if (phCalibrationPoint == "low") point = &phCalLow;
  else if (phCalibrationPoint == "mid") point = &phCalMid;
  else if (phCalibrationPoint == "high") point = &phCalHigh;
  
  if (point) {
    point->pH = phTargetValue;
    point->voltage = finalVoltage;
    point->valid = true;
    
    saveCalibrationData();
    Serial.printf("[pH CAL] ✓ COMPLETED %s point: pH=%.2f @ %.3fV (FAST MODE)\n", 
                  phCalibrationPoint.c_str(), phTargetValue, finalVoltage);
    
    // Send completion to server - SAME as EC
    sendCalibrationResult("pH", true, "success");
  }
  
  resetCalibrationState("pH");
  printCalibrationStatus();
}

void completeECCalibration() {
  if (!ecCalibrationInProgress) return;
  
  float finalVoltage = ecLastStableVoltage > 0 ? ecLastStableVoltage : readAverageVoltage(ecChannel, ecSamples);
  
  ECPoint* point = nullptr;
  if (ecCalibrationPoint == "low") point = &ecCalLow;
  else if (ecCalibrationPoint == "mid") point = &ecCalMid;
  else if (ecCalibrationPoint == "high") point = &ecCalHigh;
  
  if (point) {
    point->ec = ecTargetValue;
    point->voltage = finalVoltage;
    point->valid = true;
    
    saveCalibrationData();
    Serial.printf("[EC CAL] ✓ COMPLETED %s point: EC=%.2f @ %.3fV (FAST MODE)\n", 
                  ecCalibrationPoint.c_str(), ecTargetValue, finalVoltage);
    
    sendCalibrationResult("EC", true, "success");
  }
  
  resetCalibrationState("EC");
  printCalibrationStatus();
}

void checkForPendingCalibrations(float phVoltage, float ecVoltage) {
  if (phCalibrationInProgress || ecCalibrationInProgress) return;
  
  // Check pH calibration - SIMPLIFIED like EC
  HTTPClient http;
  http.begin(phCalibCheckEndpoint);
  http.addHeader("Content-Type", "application/json");
  
  StaticJsonDocument<128> requestDoc;
  requestDoc["device_id"] = "ESP32_UNIFIED_SENSOR";
  requestDoc["current_voltage"] = phVoltage;
  String requestJson;
  serializeJson(requestDoc, requestJson);
  
  int httpResponseCode = http.POST(requestJson);
  if (httpResponseCode == 200) {
    String payload = http.getString();
    StaticJsonDocument<256> doc;
    if (!deserializeJson(doc, payload) && doc["success"] && doc["data"]["pending"]) {
      phCalibrationId = doc["data"]["id"] | "";
      phCalibrationPoint = doc["data"]["point"] | "";
      phTargetValue = doc["data"]["ph"] | 0.0;
      
      if (phCalibrationPoint.length() > 0) {
        phCalibrationInProgress = true;
        phCalibrationStartTime = millis();
        phStabilityCount = 0;
        phStabilityIndex = 0;
        Serial.printf("[pH CAL] ✓ Started FAST calibration for %s point (target: %.2f pH)\n", 
                      phCalibrationPoint.c_str(), phTargetValue);
      }
    }
  }
  http.end();
  
  // Check EC calibration (only if pH not active)
  if (!phCalibrationInProgress) {
    http.begin(ecCalibCheckEndpoint);
    http.addHeader("Content-Type", "application/json");
    
    requestDoc.clear();
    requestDoc["device_id"] = "ESP32_UNIFIED_SENSOR";
    requestDoc["current_voltage"] = ecVoltage;
    serializeJson(requestDoc, requestJson);
    
    httpResponseCode = http.POST(requestJson);
    if (httpResponseCode == 200) {
      String payload = http.getString();
      StaticJsonDocument<256> doc;
      if (!deserializeJson(doc, payload) && doc["success"] && doc["data"]["pending"]) {
        ecCalibrationId = doc["data"]["id"] | "";
        ecCalibrationPoint = doc["data"]["point"] | "";
        ecTargetValue = doc["data"]["ec"] | 0.0;
        
        if (ecCalibrationPoint.length() > 0) {
          ecCalibrationInProgress = true;
          ecCalibrationStartTime = millis();
          ecStabilityCount = 0;
          ecStabilityIndex = 0;
          Serial.printf("[EC CAL] ✓ Started FAST calibration for %s point (target: %.2f mS/cm)\n", 
                        ecCalibrationPoint.c_str(), ecTargetValue);
        }
      }
    }
    http.end();
  }
}

// UNIFIED calibration result sender
void sendCalibrationResult(String sensorType, bool success, String status) {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  String endpoint;
  StaticJsonDocument<256> doc;
  
  if (sensorType == "pH") {
    endpoint = phCalibCompleteEndpoint;
    doc["sessionId"] = phCalibrationId;
    doc["voltage"] = phLastStableVoltage;
    doc["ph_value"] = phTargetValue;
    doc["point"] = phCalibrationPoint;
  } else {
    endpoint = ecCalibCompleteEndpoint;
    doc["sessionId"] = ecCalibrationId;
    doc["voltage"] = ecLastStableVoltage;
    doc["ec_value"] = ecTargetValue;
    doc["point"] = ecCalibrationPoint;
  }
  
  doc["status"] = status;
  doc["completion_time"] = millis();
  
  http.begin(endpoint);
  http.addHeader("Content-Type", "application/json");
  
  String jsonStr;
  serializeJson(doc, jsonStr);
  
  int httpResponseCode = http.POST(jsonStr);
  Serial.printf("[%s CAL] Result sent to server (HTTP: %d)\n", sensorType.c_str(), httpResponseCode);
  
  http.end();
}

void resetCalibrationState(String sensorType) {
  if (sensorType == "pH") {
    phCalibrationInProgress = false;
    phCalibrationId = "";
    phCalibrationPoint = "";
    phStabilityCount = 0;
    phStabilityIndex = 0;
    phLastStableVoltage = 0;
    Serial.println("[pH CAL] ✓ Calibration session reset");
  } else if (sensorType == "EC") {
    ecCalibrationInProgress = false;
    ecCalibrationId = "";
    ecCalibrationPoint = "";
    ecStabilityCount = 0;
    ecStabilityIndex = 0;
    ecLastStableVoltage = 0;
    Serial.println("[EC CAL] ✓ Calibration session reset");
  }
}

// [Include all other helper functions - loadCalibrationData, saveCalibrationData, etc.]
void connectToWiFi() {
  Serial.printf("[WIFI] Connecting to %s", ssid);
  WiFi.begin(ssid, password);
  
  int attempt = 0;
  while (WiFi.status() != WL_CONNECTED && attempt < 20) {
    delay(500);
    Serial.print(".");
    attempt++;
  }
  
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WIFI] Connected - IP: %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("\n[WIFI] Connection failed - continuing offline");
  }
}

void loadCalibrationData() {
  Serial.println("[CAL] Loading calibration data from EEPROM...");
  
  preferences.begin("pHcal", true);
  phCalLow.valid = preferences.getBool("low_valid", false);
  phCalLow.pH = preferences.getFloat("low_pH", 0);
  phCalLow.voltage = preferences.getFloat("low_volt", 0);
  phCalMid.valid = preferences.getBool("mid_valid", false);
  phCalMid.pH = preferences.getFloat("mid_pH", 0);
  phCalMid.voltage = preferences.getFloat("mid_volt", 0);
  phCalHigh.valid = preferences.getBool("high_valid", false);
  phCalHigh.pH = preferences.getFloat("high_pH", 0);
  phCalHigh.voltage = preferences.getFloat("high_volt", 0);
  preferences.end();
  
  preferences.begin("ecCal", true);
  ecCalLow.valid = preferences.getBool("low_valid", false);
  ecCalLow.ec = preferences.getFloat("low_ec", 0);
  ecCalLow.voltage = preferences.getFloat("low_voltage", 0);
  ecCalMid.valid = preferences.getBool("mid_valid", false);
  ecCalMid.ec = preferences.getFloat("mid_ec", 0);
  ecCalMid.voltage = preferences.getFloat("mid_voltage", 0);
  ecCalHigh.valid = preferences.getBool("high_valid", false);
  ecCalHigh.ec = preferences.getFloat("high_ec", 0);
  ecCalHigh.voltage = preferences.getFloat("high_voltage", 0);
  preferences.end();
  
  phIsCalibrated = (phCalLow.valid + phCalMid.valid + phCalHigh.valid) >= 2;
  ecIsCalibrated = ecCalLow.valid && ecCalMid.valid && ecCalHigh.valid;
}

void saveCalibrationData() {
  preferences.begin("pHcal", false);
  preferences.putBool("low_valid", phCalLow.valid);
  preferences.putFloat("low_pH", phCalLow.pH);
  preferences.putFloat("low_volt", phCalLow.voltage);
  preferences.putBool("mid_valid", phCalMid.valid);
  preferences.putFloat("mid_pH", phCalMid.pH);
  preferences.putFloat("mid_volt", phCalMid.voltage);
  preferences.putBool("high_valid", phCalHigh.valid);
  preferences.putFloat("high_pH", phCalHigh.pH);
  preferences.putFloat("high_volt", phCalHigh.voltage);
  preferences.end();
  
  preferences.begin("ecCal", false);
  preferences.putBool("low_valid", ecCalLow.valid);
  preferences.putFloat("low_ec", ecCalLow.ec);
  preferences.putFloat("low_voltage", ecCalLow.voltage);
  preferences.putBool("mid_valid", ecCalMid.valid);
  preferences.putFloat("mid_ec", ecCalMid.ec);
  preferences.putFloat("mid_voltage", ecCalMid.voltage);
  preferences.putBool("high_valid", ecCalHigh.valid);
  preferences.putFloat("high_ec", ecCalHigh.ec);
  preferences.putFloat("high_voltage", ecCalHigh.voltage);
  preferences.end();
  
  phIsCalibrated = (phCalLow.valid + phCalMid.valid + phCalHigh.valid) >= 2;
  ecIsCalibrated = ecCalLow.valid && ecCalMid.valid && ecCalHigh.valid;
}

void setDefaultCalibrations() {
  if (!ecCalLow.valid && !ecCalMid.valid && !ecCalHigh.valid) {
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

void printCalibrationStatus() {
  Serial.println("\n=== CALIBRATION STATUS ===");
  
  Serial.println("pH Sensor:");
  if (phCalLow.valid) Serial.printf("  LOW:  pH=%.2f @ %.3fV\n", phCalLow.pH, phCalLow.voltage);
  if (phCalMid.valid) Serial.printf("  MID:  pH=%.2f @ %.3fV\n", phCalMid.pH, phCalMid.voltage);
  if (phCalHigh.valid) Serial.printf("  HIGH: pH=%.2f @ %.3fV\n", phCalHigh.pH, phCalHigh.voltage);
  Serial.printf("  Status: %s\n", phIsCalibrated ? "CALIBRATED" : "NEEDS CALIBRATION");
  
  Serial.println("EC Sensor:");
  if (ecCalLow.valid) Serial.printf("  LOW:  EC=%.2f @ %.3fV\n", ecCalLow.ec, ecCalLow.voltage);
  if (ecCalMid.valid) Serial.printf("  MID:  EC=%.2f @ %.3fV\n", ecCalMid.ec, ecCalMid.voltage);
  if (ecCalHigh.valid) Serial.printf("  HIGH: EC=%.2f @ %.3fV\n", ecCalHigh.ec, ecCalHigh.voltage);
  Serial.printf("  Status: %s\n", ecIsCalibrated ? "CALIBRATED" : "NEEDS CALIBRATION");
  
  Serial.println("===========================\n");
}

float readAverageVoltage(int channel, int samples) {
  long sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += ads.readADC_SingleEnded(channel);
    delayMicroseconds(100);
  }
  float avgAdc = sum / float(samples);
  return avgAdc * 4.096 / 32767.0;
}

float calculatePH(float voltage) {
  if (!phIsCalibrated) {
    float pH = 7.0 + ((2.5 - voltage) / 0.18);
    return constrain(pH, 0, 14);
  }
  
  if (phCalLow.valid && phCalMid.valid && phCalHigh.valid) {
    if (voltage >= phCalMid.voltage) {
      return linearInterpolate(voltage, phCalMid.voltage, phCalMid.pH, phCalLow.voltage, phCalLow.pH);
    } else {
      return linearInterpolate(voltage, phCalMid.voltage, phCalMid.pH, phCalHigh.voltage, phCalHigh.pH);
    }
  }
  
  if (phCalLow.valid && phCalMid.valid) {
    return linearInterpolate(voltage, phCalLow.voltage, phCalLow.pH, phCalMid.voltage, phCalMid.pH);
  }
  if (phCalMid.valid && phCalHigh.valid) {
    return linearInterpolate(voltage, phCalMid.voltage, phCalMid.pH, phCalHigh.voltage, phCalHigh.pH);
  }
  if (phCalLow.valid && phCalHigh.valid) {
    return linearInterpolate(voltage, phCalLow.voltage, phCalLow.pH, phCalHigh.voltage, phCalHigh.pH);
  }
  
  if (phCalMid.valid) return phCalMid.pH + ((phCalMid.voltage - voltage) / 0.18);
  if (phCalLow.valid) return phCalLow.pH + ((phCalLow.voltage - voltage) / 0.18);
  if (phCalHigh.valid) return phCalHigh.pH + ((phCalHigh.voltage - voltage) / 0.18);
  
  return 7.0;
}

float calculateEC(float voltage) {
  if (ecCalMid.valid && ecCalLow.valid && ecCalHigh.valid) {
    if (voltage <= ecCalMid.voltage) {
      return linearInterpolate(voltage, ecCalLow.voltage, ecCalLow.ec, ecCalMid.voltage, ecCalMid.ec);
    } else {
      return linearInterpolate(voltage, ecCalMid.voltage, ecCalMid.ec, ecCalHigh.voltage, ecCalHigh.ec);
    }
  } else if (ecCalLow.valid && ecCalHigh.valid) {
    return linearInterpolate(voltage, ecCalLow.voltage, ecCalLow.ec, ecCalHigh.voltage, ecCalHigh.ec);
  } else if (ecCalMid.valid && ecCalLow.valid) {
    if (voltage <= ecCalMid.voltage) {
      return linearInterpolate(voltage, ecCalLow.voltage, ecCalLow.ec, ecCalMid.voltage, ecCalMid.ec);
    } else {
      float slope = (ecCalMid.ec - ecCalLow.ec) / (ecCalMid.voltage - ecCalLow.voltage);
      return ecCalMid.ec + slope * (voltage - ecCalMid.voltage);
    }
  } else if (ecCalMid.valid && ecCalHigh.valid) {
    if (voltage >= ecCalMid.voltage) {
      return linearInterpolate(voltage, ecCalMid.voltage, ecCalMid.ec, ecCalHigh.voltage, ecCalHigh.ec);
    } else {
      float slope = (ecCalHigh.ec - ecCalMid.ec) / (ecCalHigh.voltage - ecCalMid.voltage);
      return ecCalMid.ec + slope * (voltage - ecCalMid.voltage);
    }
  } else if (ecCalMid.valid) {
    return (voltage / ecCalMid.voltage) * ecCalMid.ec;
  } else if (ecCalLow.valid) {
    return (voltage / ecCalLow.voltage) * ecCalLow.ec;
  } else if (ecCalHigh.valid) {
    return (voltage / ecCalHigh.voltage) * ecCalHigh.ec;
  }
  
  return voltage;
}

float linearInterpolate(float x, float x0, float y0, float x1, float y1) {
  if (x1 == x0) return y0;
  return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
}

void sendSensorDataToServer(float ph, float phVoltage, float ec, float ecVoltage) {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  http.begin(apiEndpoint);
  http.addHeader("Content-Type", "application/json");
  
  StaticJsonDocument<512> doc;
  JsonObject readings = doc.createNestedObject("readings");
  
  readings["ph"] = ph;
  readings["ph_voltage"] = phVoltage;
  readings["using_raw_voltage"] = !phIsCalibrated;
  
  JsonObject ecObj = readings.createNestedObject("ec");
  ecObj["value"] = ec;
  ecObj["voltage"] = ecVoltage;
  
  readings["waterTemp"] = 25.0;
  readings["waterLevel"] = 50.0;
  
  doc["deviceId"] = "ESP32_UNIFIED_SENSOR";
  doc["timestamp"] = "2023-05-23T12:00:00Z";
  
  String jsonStr;
  serializeJson(doc, jsonStr);
  
  int httpResponseCode = http.POST(jsonStr);
  if (httpResponseCode == 200 || httpResponseCode == 201) {
    Serial.printf("[DATA] Successfully sent sensor data (HTTP: %d)\n", httpResponseCode);
  }
  
  http.end();
}

void fetchECCalibrationFromServer() {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  http.begin(ecCalibParamsEndpoint);
  int httpResponseCode = http.GET();
  
  if (httpResponseCode == 200) {
    String payload = http.getString();
    StaticJsonDocument<512> doc;
    DeserializationError error = deserializeJson(doc, payload);
    
    if (!error && doc["success"]) {
      ecCalLow.ec = doc["data"]["cal_low"]["ec"] | 0.0;
      ecCalLow.voltage = doc["data"]["cal_low"]["voltage"] | 0.0;
      ecCalLow.valid = (ecCalLow.ec != 0 && ecCalLow.voltage != 0);
      
      ecCalMid.ec = doc["data"]["cal_mid"]["ec"] | 0.0;
      ecCalMid.voltage = doc["data"]["cal_mid"]["voltage"] | 0.0;
      ecCalMid.valid = (ecCalMid.ec != 0 && ecCalMid.voltage != 0);
      
      ecCalHigh.ec = doc["data"]["cal_high"]["ec"] | 0.0;
      ecCalHigh.voltage = doc["data"]["cal_high"]["voltage"] | 0.0;
      ecCalHigh.valid = (ecCalHigh.ec != 0 && ecCalHigh.voltage != 0);
      
      saveCalibrationData();
      Serial.println("[CAL] EC calibration loaded from server");
      printCalibrationStatus();
    }
  }
  
  http.end();
}