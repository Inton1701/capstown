#include <Wire.h>
#include <Adafruit_ADS1X15.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

Adafruit_ADS1115 ads;
Preferences preferences;

const char* ssid = "HESOYAM";
const char* password = "dikoalam";

const char* apiEndpoint = "http://192.168.1.4:5000/api/readings";
const char* ecCalibCompleteEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ec/complete";
const char* ecCalibCheckEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ec/check";
const char* ecCalibParamsEndpoint = "http://192.168.1.4:5000/api/sensors/calibration/ec/esp32";
const int ecChannel = 1; // ADS1115 A1
const int numSamples = 20; // Lowered for faster response

struct ECPoint {
  float ec;
  float voltage;
  bool valid;
};

ECPoint calLow = {0, 0, false}, calMid = {0, 0, false}, calHigh = {0, 0, false};
bool isCalibrated = false;

bool calibrationInProgress = false;
float targetEC = 0.0;
unsigned long calibrationStartTime = 0;
String calibrationId = "";
String calibrationPoint = "";
float stabilityHistory[10];
int stabilityIndex = 0, stabilityCount = 0;
float lastStableReading = 0;
const unsigned long MAX_CALIBRATION_TIME = 180000;
unsigned long lastCalibrationCheckTime = 0;
const unsigned long calibrationCheckInterval = 5000;
unsigned long lastSendTime = 0;
const unsigned long sendInterval = 2000;
unsigned long lastStatusUpdateTime = 0;
const unsigned long statusUpdateInterval = 1000;

// Function declarations
float readAverageVoltage(int channel, int samples);
float calculateEC(float voltage);
void handleCalibration(float voltage);
void sendECDataToServer(float ec, float voltage);
void checkForPendingCalibration(float voltage);
void fetchECCalibrationFromServer();
void resetCalibrationState();
void sendCalibrationResult(bool success, String status);
float linearInterpolate(float x, float x0, float y0, float x1, float y1);

void setDefaultECCalibration() {
  if (!calLow.valid && !calMid.valid && !calHigh.valid) {
    calLow.ec = 0.840;
    calLow.voltage = 0.5;   // example voltage for low point
    calLow.valid = true;

    calMid.ec = 1.413;
    calMid.voltage = 1.0;   // example voltage for mid point
    calMid.valid = true;

    calHigh.ec = 12.880;
    calHigh.voltage = 2.5;  // example voltage for high point
    calHigh.valid = true;

    Serial.println("Default EC calibration points set.");
    saveECCalibration();
  }
}

void setup() {
  Serial.begin(115200);
  Wire.begin();

  if (!ads.begin()) {
    Serial.println("Failed to initialize ADS.");
    while (1);
  }
  ads.setGain(GAIN_ONE); // ±4.096V range

  connectToWiFi();
  loadECCalibration();
  setDefaultECCalibration();
  fetchECCalibrationFromServer();
}

void loop() {
  float voltage = readAverageVoltage(ecChannel, numSamples);
  float ecValue = calculateEC(voltage);

  if (calibrationInProgress) {
    handleCalibration(voltage);
  } else {
    if (millis() - lastSendTime > sendInterval && WiFi.status() == WL_CONNECTED) {
      sendECDataToServer(ecValue, voltage);
      lastSendTime = millis();
    }
    if (millis() - lastCalibrationCheckTime > calibrationCheckInterval && WiFi.status() == WL_CONNECTED) {
      checkForPendingCalibration(voltage);
      lastCalibrationCheckTime = millis();
    }
    Serial.printf("EC Sensor: Voltage=%.3fV, EC=%.2f mS/cm\n", voltage, ecValue);
  }
  delay(100); // Even faster readings
}

void connectToWiFi() {
  Serial.print("Connecting to WiFi ");
  WiFi.begin(ssid, password);
  int attempt = 0;
  while (WiFi.status() != WL_CONNECTED && attempt < 20) {
    delay(500);
    Serial.print(".");
    attempt++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected: " + WiFi.localIP().toString());
  } else {
    Serial.println("\nWiFi connection failed. Continuing without network connectivity.");
  }
}

void loadECCalibration() {
  preferences.begin("ecCal", true);

  calLow.valid = preferences.getBool("low_valid", false);
  calLow.ec = preferences.getFloat("low_ec", 0);
  calLow.voltage = preferences.getFloat("low_voltage", 0);

  calMid.valid = preferences.getBool("mid_valid", false);
  calMid.ec = preferences.getFloat("mid_ec", 0);
  calMid.voltage = preferences.getFloat("mid_voltage", 0);

  calHigh.valid = preferences.getBool("high_valid", false);
  calHigh.ec = preferences.getFloat("high_ec", 0);
  calHigh.voltage = preferences.getFloat("high_voltage", 0);

  preferences.end();

  isCalibrated = calLow.valid && calMid.valid && calHigh.valid;
  printECCalibration();
}

void saveECCalibration() {
  preferences.begin("ecCal", false);

  preferences.putBool("low_valid", calLow.valid);
  preferences.putFloat("low_ec", calLow.ec);
  preferences.putFloat("low_voltage", calLow.voltage);

  preferences.putBool("mid_valid", calMid.valid);
  preferences.putFloat("mid_ec", calMid.ec);
  preferences.putFloat("mid_voltage", calMid.voltage);

  preferences.putBool("high_valid", calHigh.valid);
  preferences.putFloat("high_ec", calHigh.ec);
  preferences.putFloat("high_voltage", calHigh.voltage);

  preferences.end();
  isCalibrated = calLow.valid && calMid.valid && calHigh.valid;
}

void printECCalibration() {
  Serial.println("\nEC Calibration Status:");
  if (calLow.valid) {
    Serial.printf(" LOW  EC=%.2f mS/cm @ Voltage=%.3fV\n", calLow.ec, calLow.voltage);
  }
  if (calMid.valid) {
    Serial.printf(" MID  EC=%.2f mS/cm @ Voltage=%.3fV\n", calMid.ec, calMid.voltage);
  }
  if (calHigh.valid) {
    Serial.printf(" HIGH EC=%.2f mS/cm @ Voltage=%.3fV\n", calHigh.ec, calHigh.voltage);
  }
  if (calLow.valid && calMid.valid && calHigh.valid) {
    Serial.println(" Three-point calibration active");
  } else if ((calLow.valid && calHigh.valid) || 
             (calLow.valid && calMid.valid) || 
             (calMid.valid && calHigh.valid)) {
    Serial.println(" Two-point calibration active");
  } else if (calLow.valid || calMid.valid || calHigh.valid) {
    Serial.println(" Single-point calibration active (limited accuracy)");
  } else {
    Serial.println(" No calibration points are set. Using raw voltage.");
  }
  Serial.println();
}

float readAverageVoltage(int channel, int samples) {
  long sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += ads.readADC_SingleEnded(channel);
    // No inner delay for fastest response
  }
  float avgAdc = sum / float(samples);
  return avgAdc * 4.096 / 32767.0; // Convert ADC to voltage (ADS1115)
}

float calculateEC(float voltage) {
  if (calMid.valid && calLow.valid && calHigh.valid) {
    if (voltage <= calMid.voltage) {
      return linearInterpolate(voltage, calLow.voltage, calLow.ec, calMid.voltage, calMid.ec);
    } else {
      return linearInterpolate(voltage, calMid.voltage, calMid.ec, calHigh.voltage, calHigh.ec);
    }
  } else if (calLow.valid && calHigh.valid) {
    return linearInterpolate(voltage, calLow.voltage, calLow.ec, calHigh.voltage, calHigh.ec);
  } else if (calMid.valid && calLow.valid) {
    if (voltage <= calMid.voltage) {
      return linearInterpolate(voltage, calLow.voltage, calLow.ec, calMid.voltage, calMid.ec);
    } else {
      float slope = (calMid.ec - calLow.ec) / (calMid.voltage - calLow.voltage);
      return calMid.ec + slope * (voltage - calMid.voltage);
    }
  } else if (calMid.valid && calHigh.valid) {
    if (voltage >= calMid.voltage) {
      return linearInterpolate(voltage, calMid.voltage, calMid.ec, calHigh.voltage, calHigh.ec);
    } else {
      float slope = (calHigh.ec - calMid.ec) / (calHigh.voltage - calMid.voltage);
      return calMid.ec + slope * (voltage - calMid.voltage);
    }
  } else if (calMid.valid) {
    return (voltage / calMid.voltage) * calMid.ec;
  } else if (calLow.valid) {
    return (voltage / calLow.voltage) * calLow.ec;
  } else if (calHigh.valid) {
    return (voltage / calHigh.voltage) * calHigh.ec;
  }
  return voltage; // fallback
}

float linearInterpolate(float x, float x0, float y0, float x1, float y1) {
  if (x1 == x0) return y0;
  return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
}

bool areReadingsStable() {
  if (stabilityCount < 10 || (millis() - calibrationStartTime) < 30000) {
    stabilityCount++;
    return false;
  }
  float currentReading = readAverageVoltage(ecChannel, numSamples);
  stabilityHistory[stabilityIndex] = currentReading;
  stabilityIndex = (stabilityIndex + 1) % 10;
  float min_v = 100000, max_v = 0, sum = 0;
  for (int i = 0; i < 10; i++) {
    sum += stabilityHistory[i];
    if (stabilityHistory[i] < min_v) min_v = stabilityHistory[i];
    if (stabilityHistory[i] > max_v) max_v = stabilityHistory[i];
  }
  float diff = max_v - min_v;
  float avg = sum / 10;
  Serial.printf("Stability check: diff=%.4fV, avg=%.4fV\n", diff, avg);
  if (diff < 0.002) { // ~2mV
    lastStableReading = avg;
    return true;
  }
  return false;
}

void handleCalibration(float voltage) {
  unsigned long currentTime = millis();
  if ((currentTime - calibrationStartTime) > MAX_CALIBRATION_TIME) {
    Serial.println("Calibration timeout after 3 minutes!");
    sendCalibrationResult(false, "timeout");
    resetCalibrationState();
    return;
  }
  if (currentTime - lastStatusUpdateTime > statusUpdateInterval) {
    lastStatusUpdateTime = currentTime;
    int elapsedSeconds = (currentTime - calibrationStartTime) / 1000;
    int remainingSeconds = (MAX_CALIBRATION_TIME / 1000) - elapsedSeconds;
    Serial.printf("Calibrating %s point (%.2f mS/cm): %d sec elapsed, %d sec remaining\n", 
      calibrationPoint.c_str(), targetEC, elapsedSeconds, remainingSeconds);
  }
  if (!areReadingsStable()) {
    Serial.println("Waiting for stable readings...");
    return;
  }
  if (calibrationPoint == "low") {
    calLow.ec = targetEC;
    calLow.voltage = lastStableReading;
    calLow.valid = true;
    Serial.printf("Low point calibrated: EC=%.2f, Voltage=%.3fV\n", calLow.ec, calLow.voltage);
  } else if (calibrationPoint == "mid") {
    calMid.ec = targetEC;
    calMid.voltage = lastStableReading;
    calMid.valid = true;
    Serial.printf("Mid point calibrated: EC=%.2f, Voltage=%.3fV\n", calMid.ec, calMid.voltage);
  } else if (calibrationPoint == "high") {
    calHigh.ec = targetEC;
    calHigh.voltage = lastStableReading;
    calHigh.valid = true;
    Serial.printf("High point calibrated: EC=%.2f, Voltage=%.3fV\n", calHigh.ec, calHigh.voltage);
  }
  saveECCalibration();
  printECCalibration();
  sendCalibrationResult(true, "success");
  resetCalibrationState();
}

void resetCalibrationState() {
  calibrationInProgress = false;
  calibrationId = "";
  calibrationPoint = "";
  stabilityCount = 0;
  stabilityIndex = 0;
}

void sendCalibrationResult(bool success, String status) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Cannot send calibration result: WiFi not connected");
    return;
  }
  HTTPClient http;
  http.begin(ecCalibCompleteEndpoint);
  http.addHeader("Content-Type", "application/json");

  StaticJsonDocument<256> doc;
  doc["sessionId"] = calibrationId;
  doc["voltage"] = lastStableReading;
  doc["ec_value"] = targetEC;
  doc["status"] = status;
  doc["point"] = calibrationPoint;

  String jsonStr;
  serializeJson(doc, jsonStr);

  Serial.printf("Sending calibration result to: %s\n", ecCalibCompleteEndpoint);
  Serial.printf("Payload: %s\n", jsonStr.c_str());

  int httpResponseCode = http.POST(jsonStr);

  if (httpResponseCode == 200 || httpResponseCode == 201) {
    Serial.printf("Successfully sent calibration result, HTTP code: %d\n", httpResponseCode);
  } else {
    Serial.printf("Failed to send calibration result, HTTP code: %d\n", httpResponseCode);
    String response = http.getString();
    Serial.println("Server response: " + response);
  }
  http.end();
}

void sendECDataToServer(float ec, float voltage) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Cannot send data: WiFi not connected");
    return;
  }
  HTTPClient http;
  http.begin(apiEndpoint);
  http.addHeader("Content-Type", "application/json");

  StaticJsonDocument<512> doc;
  JsonObject readings = doc.createNestedObject("readings");
  JsonObject ecObj = readings.createNestedObject("ec");
  ecObj["value"] = ec;
  ecObj["voltage"] = voltage;

  readings["waterTemp"] = 25.0;
  readings["ph"] = 7.0;
  readings["waterLevel"] = 50.0;

  doc["deviceId"] = "ESP32_EC_SENSOR";
  doc["timestamp"] = "2023-05-23T12:00:00Z";

  String jsonStr;
  serializeJson(doc, jsonStr);

  Serial.println("Sending data: " + jsonStr);

  int httpResponseCode = http.POST(jsonStr);

  if (httpResponseCode == 200 || httpResponseCode == 201) {
    Serial.printf("Successfully sent EC data, HTTP code: %d\n", httpResponseCode);
  } else {
    Serial.printf("Failed to send EC data, HTTP code: %d\n", httpResponseCode);
    String response = http.getString();
    Serial.println("Server response: " + response);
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

    if (!error) {
      calLow.ec = doc["cal_low"]["ec"] | 0.0;
      calLow.voltage = doc["cal_low"]["voltage"] | 0.0;
      calLow.valid = (calLow.ec != 0 && calLow.voltage != 0);

      calMid.ec = doc["cal_mid"]["ec"] | 0.0;
      calMid.voltage = doc["cal_mid"]["voltage"] | 0.0;
      calMid.valid = (calMid.ec != 0 && calMid.voltage != 0);

      calHigh.ec = doc["cal_high"]["ec"] | 0.0;
      calHigh.voltage = doc["cal_high"]["voltage"] | 0.0;
      calHigh.valid = (calHigh.ec != 0 && calHigh.voltage != 0);

      saveECCalibration();
      Serial.println("Calibration loaded from server:");
      printECCalibration();
    } else {
      Serial.println("Failed to parse calibration JSON from server.");
    }
  } else {
    Serial.printf("Failed to fetch calibration from server, HTTP code: %d\n", httpResponseCode);
  }
  http.end();
}

void checkForPendingCalibration(float voltage) {
  if (calibrationInProgress) return;
  HTTPClient http;
  http.begin(ecCalibCheckEndpoint);
  http.addHeader("Content-Type", "application/json");

  StaticJsonDocument<128> requestDoc;
  requestDoc["device_id"] = "ESP32_EC";
  requestDoc["current_voltage"] = voltage;
  String requestJson;
  serializeJson(requestDoc, requestJson);

  int httpResponseCode = http.POST(requestJson);

  if (httpResponseCode == 200) {
    String payload = http.getString();
    StaticJsonDocument<256> doc;
    DeserializationError error = deserializeJson(doc, payload);
    if (!error) {
      bool hasPending = doc["data"]["pending"] | false;
      if (hasPending) {
        calibrationId = doc["data"]["id"] | "";
        calibrationPoint = doc["data"]["point"] | "";
        targetEC = doc["data"]["ec"] | 0.0;

        if (calibrationPoint == "low" || calibrationPoint == "mid" || calibrationPoint == "high") {
          calibrationInProgress = true;
          calibrationStartTime = millis();
          lastStatusUpdateTime = calibrationStartTime;
          stabilityCount = 0;
          stabilityIndex = 0;
          Serial.printf("Calibration started for %s point, target EC=%.2f\n", calibrationPoint.c_str(), targetEC);
          Serial.printf("Calibration will time out after %d seconds if readings don't stabilize\n", MAX_CALIBRATION_TIME/1000);
        } else {
          Serial.println("Invalid calibration point received.");
        }
      }
    } else {
      Serial.println("Failed to parse calibration check JSON.");
    }
  } else {
    Serial.printf("Calibration check HTTP code: %d\n", httpResponseCode);
  }
  http.end();
}