#include <Wire.h>
#include <Adafruit_ADS1X15.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

Adafruit_ADS1115 ads;
Preferences preferences;

const char* ssid = "HARDCOPY";
const char* password = "1996Harold17";
const char* apiEndpoint = "http://192.168.254.157:5000/api/readings";
const char* calibEndpoint = "http://192.168.254.157:5000/api/sensors/calibrate/ph";
const char* calibStartEndpoint = "http://192.168.254.157:5000/api/sensors/calibrate/ph/start";
const char* calibStatusEndpoint = "http://192.168.254.157:5000/api/sensors/calibrate/ph/status";
const char* calibCheckEndpoint = "http://192.168.254.157:5000/api/sensors/calibrate/ph/check";

const int numSamples = 50;

struct CalPoint { float pH, volt; bool valid; };
CalPoint calLow = {0,0,false}, calMid = {0,0,false}, calHigh = {0,0,false};
bool isCalibrated = false;

unsigned long lastSendTime = 0, lastCalibrationCheckTime = 0;
const unsigned long sendInterval = 1000, calibrationCheckInterval = 5000;
bool calibrationInProgress = false, serverControlledCalibration = false;
float targetPH = 0.0;
unsigned long calibrationStartTime = 0, lastCalibStatusTime = 0;
const unsigned long MAX_CALIBRATION_TIME = 120000, calibStatusInterval = 1000;
float stabilityHistory[10];
int stabilityIndex = 0, stabilityCount = 0;
float lastStableVoltage = 0;
String calibrationId = "";

void loadCalibration() {
  preferences.begin("pHcal", true);
  calLow.valid = preferences.getBool("low_valid", false);
  calLow.pH = preferences.getFloat("low_pH", 0);
  calLow.volt = preferences.getFloat("low_volt", 0);
  calMid.valid = preferences.getBool("mid_valid", false);
  calMid.pH = preferences.getFloat("mid_pH", 0);
  calMid.volt = preferences.getFloat("mid_volt", 0);
  calHigh.valid = preferences.getBool("high_valid", false);
  calHigh.pH = preferences.getFloat("high_pH", 0);
  calHigh.volt = preferences.getFloat("high_volt", 0);
  preferences.end();
  isCalibrated = (calLow.valid + calMid.valid + calHigh.valid) >= 2;
}

void saveCalibration() {
  preferences.begin("pHcal", false);
  preferences.putBool("low_valid", calLow.valid);
  preferences.putFloat("low_pH", calLow.pH);
  preferences.putFloat("low_volt", calLow.volt);
  preferences.putBool("mid_valid", calMid.valid);
  preferences.putFloat("mid_pH", calMid.pH);
  preferences.putFloat("mid_volt", calMid.volt);
  preferences.putBool("high_valid", calHigh.valid);
  preferences.putFloat("high_pH", calHigh.pH);
  preferences.putFloat("high_volt", calHigh.volt);
  preferences.end();
  isCalibrated = (calLow.valid + calMid.valid + calHigh.valid) >= 2;
}

void printCalibration() {
  Serial.println("\nCalibration:");
  if (calLow.valid) Serial.printf(" LOW  pH=%.2f @ V=%.3f\n", calLow.pH, calLow.volt);
  if (calMid.valid) Serial.printf(" MID  pH=%.2f @ V=%.3f\n", calMid.pH, calMid.volt);
  if (calHigh.valid) Serial.printf(" HIGH pH=%.2f @ V=%.3f\n", calHigh.pH, calHigh.volt);
  if (!isCalibrated) Serial.println(" Need at least two points");
}

void connectToWiFi() {
  WiFi.begin(ssid, password);
  Serial.print("WiFi ");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print('.'); }
  Serial.println(" connected: " + WiFi.localIP().toString());
}

float readAverageVoltage(int samples) {
  long sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += ads.readADC_SingleEnded(0);
    delay(10);
  }
  float avg = sum / float(samples);
  float voltage = avg * 4.096 / 32767.0;
  if (calibrationInProgress && !serverControlledCalibration) {
    static unsigned long lastStabilityCheck = 0;
    unsigned long now = millis();
    if (now - lastStabilityCheck > 2000) {
      lastStabilityCheck = now;
      if (areReadingsStable() || (now - calibrationStartTime > MAX_CALIBRATION_TIME)) completeCalibration();
    }
  }
  return voltage;
}

float calculatePH(float voltage) {
  if (!isCalibrated) {
    float val = 7.0 + ((2.5 - voltage) / 0.18);
    return constrain(val, 0, 14);
  }
  if (calLow.valid && calMid.valid && calHigh.valid) {
    if (voltage >= calMid.volt) return calLow.pH + (calMid.pH - calLow.pH) * (calLow.volt - voltage) / (calLow.volt - calMid.volt);
    else return calMid.pH + (calHigh.pH - calMid.pH) * (calMid.volt - voltage) / (calMid.volt - calHigh.volt);
  }
  if (calLow.valid && calMid.valid) return calLow.pH + (calMid.pH - calLow.pH) * (calLow.volt - voltage) / (calLow.volt - calMid.volt);
  if (calMid.valid && calHigh.valid) return calMid.pH + (calHigh.pH - calMid.pH) * (calMid.volt - voltage) / (calMid.volt - calHigh.volt);
  if (calLow.valid && calHigh.valid) return calLow.pH + (calHigh.pH - calLow.pH) * (calLow.volt - voltage) / (calLow.volt - calHigh.volt);
  if (calMid.valid) return calMid.pH + ((calMid.volt - voltage) / 0.18);
  if (calLow.valid) return calLow.pH + ((calLow.volt - voltage) / 0.18);
  if (calHigh.valid) return calHigh.pH + ((calHigh.volt - voltage) / 0.18);
  return 7.0;
}

void sendDataToServer(float pH, float voltage) {
  if (!*apiEndpoint) return;
  HTTPClient http;
  http.begin(apiEndpoint);
  http.addHeader("Content-Type", "application/json");
  DynamicJsonDocument doc(256);
  JsonObject readings = doc.createNestedObject("readings");
  readings["ph"] = pH;
  readings["using_raw_voltage"] = !isCalibrated;
  readings["ph_voltage"] = voltage;
  readings["waterTemp"] = 25.0;
  readings["ec"] = 1.5;
  readings["level"] = 50.0;
  String body; serializeJson(doc, body);
  http.POST(body);
  http.end();
}

void sendCalibrationToServer(float pH, float voltage, String point) {
  if (!*calibEndpoint) return;
  sendDataToServer(pH, voltage);
  delay(1000);
  HTTPClient http;
  http.begin(calibEndpoint);
  http.addHeader("Content-Type", "application/json");
  DynamicJsonDocument doc(256);
  doc["point"] = point;
  doc["ph_value"] = pH;
  doc["voltage"] = voltage;
  doc["raw_adc"] = ads.readADC_SingleEnded(0);
  String body; serializeJson(doc, body);
  http.POST(body);
  http.end();
}

bool startServerControlledCalibration(float targetPh, float currentVoltage, String requestId = "") {
  HTTPClient http;
  http.begin(calibStartEndpoint);
  http.addHeader("Content-Type", "application/json");
  String pointName = (targetPh < 5.5) ? "low" : (targetPh >= 8.0) ? "high" : "mid";
  DynamicJsonDocument doc(256);
  doc["point"] = pointName;
  doc["target_ph"] = targetPh;
  doc["current_voltage"] = currentVoltage;
  doc["device_id"] = "ESP32_HYDRO_01";
  doc["request_id"] = requestId;
  String body; serializeJson(doc, body);
  int code = http.POST(body);
  String response = http.getString();
  if (code == 200 || code == 201) {
    DynamicJsonDocument respDoc(512);
    if (!deserializeJson(respDoc, response) && respDoc["success"] && respDoc["data"]["calibrationId"]) {
      calibrationId = respDoc["data"]["calibrationId"].as<String>();
      targetPH = targetPh;
      calibrationInProgress = serverControlledCalibration = true;
      calibrationStartTime = millis();
      lastCalibStatusTime = 0;
      http.end();
      return true;
    }
  }
  http.end();
  return false;
}

bool areReadingsStable() {
  if (!calibrationInProgress || millis() - calibrationStartTime < 10000) return false;
  float currentVoltage = readAverageVoltage(20);
  float currentPH = isCalibrated ? calculatePH(currentVoltage) : 7.0 + ((2.5 - currentVoltage) / 0.18);
  stabilityHistory[stabilityIndex] = currentVoltage;
  stabilityIndex = (stabilityIndex + 1) % 10;
  if (++stabilityCount < 10) return false;
  float sum = 0, min_v = 5.0, max_v = 0.0;
  for (int i = 0; i < 10; i++) {
    sum += stabilityHistory[i];
    if (stabilityHistory[i] < min_v) min_v = stabilityHistory[i];
    if (stabilityHistory[i] > max_v) max_v = stabilityHistory[i];
  }
  float avg_voltage = sum / 10, variation = max_v - min_v;
  bool is_stable = variation < 0.02;
  bool is_accurate = fabs(currentPH - targetPH) < 0.1;
  if (is_stable && is_accurate) {
    if (fabs(avg_voltage - lastStableVoltage) > 0.02 && lastStableVoltage != 0) {
      stabilityCount = 1; lastStableVoltage = avg_voltage; return false;
    }
    lastStableVoltage = avg_voltage; return true;
  }
  return false;
}

void completeCalibration() {
  if (!calibrationInProgress) return;
  stabilityCount = 0; lastStableVoltage = 0;
  float finalVoltage = readAverageVoltage(numSamples * 2);
  float finalPH = isCalibrated ? calculatePH(finalVoltage) : 7.0 + ((2.5 - finalVoltage) / 0.18);
  CalPoint* pt = nullptr;
  String pointName;
  if (targetPH < 5.5) { pt = &calLow; pointName = "low"; }
  else if (targetPH < 8.0) { pt = &calMid; pointName = "mid"; }
  else { pt = &calHigh; pointName = "high"; }
  pt->pH = targetPH; pt->volt = finalVoltage; pt->valid = true;
  saveCalibration();
  if (WiFi.status() == WL_CONNECTED) sendCalibrationToServer(targetPH, finalVoltage, pointName);
  calibrationInProgress = false;
  if (isCalibrated) printCalibration();
}

void sendCalibrationStatus(float voltage, float pH, String status) {
  if (!(WiFi.status() == WL_CONNECTED && calibrationId.length())) return;
  HTTPClient http;
  http.begin(calibStatusEndpoint);
  http.addHeader("Content-Type", "application/json");
  DynamicJsonDocument doc(256);
  doc["calibrationId"] = calibrationId;
  doc["voltage"] = voltage;
  doc["ph"] = pH;
  doc["status"] = status;
  doc["uptime_ms"] = millis();
  doc["elapsed_ms"] = millis() - calibrationStartTime;
  String body; serializeJson(doc, body);
  int code = http.POST(body);
  String response = http.getString();
  if (code == 200 || code == 201) {
    DynamicJsonDocument respDoc(512);
    if (!deserializeJson(respDoc, response) && respDoc["data"]["action"] == "complete") {
      String pointName = respDoc["data"]["point"];
      float ph_value = respDoc["data"]["ph_value"];
      float voltage_value = respDoc["data"]["voltage"];
      CalPoint* pt = nullptr;
      if (pointName == "low") pt = &calLow;
      else if (pointName == "mid") pt = &calMid;
      else if (pointName == "high") pt = &calHigh;
      if (pt) { pt->pH = ph_value; pt->volt = voltage_value; pt->valid = true; saveCalibration(); }
      calibrationInProgress = serverControlledCalibration = false; calibrationId = "";
      if (isCalibrated) printCalibration();
    }
  }
  http.end();
  lastCalibStatusTime = millis();
}

void checkForPendingCalibration(float currentVoltage) {
  HTTPClient http;
  http.begin(calibCheckEndpoint);
  http.addHeader("Content-Type", "application/json");
  DynamicJsonDocument doc(128);
  doc["device_id"] = "ESP32_HYDRO_01";
  doc["current_voltage"] = currentVoltage;
  String body; serializeJson(doc, body);
  int code = http.POST(body);
  if (code == 200) {
    String response = http.getString();
    DynamicJsonDocument respDoc(512);
    if (!deserializeJson(respDoc, response) && respDoc["success"] && respDoc["data"]["pending"]) {
      float targetPh = respDoc["data"]["target_ph"];
      String point = respDoc["data"]["point"];
      String requestId = respDoc["data"]["request_id"];
      startServerControlledCalibration(targetPh, currentVoltage, requestId);
    }
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  ads.begin();
  ads.setGain(GAIN_ONE);
  loadCalibration();
  connectToWiFi();
  printCalibration();
}

void loop() {
  float voltage = readAverageVoltage(numSamples);
  float pH = calculatePH(voltage);

  if (calibrationInProgress) {
    if (millis() - calibrationStartTime > MAX_CALIBRATION_TIME) {
      if (serverControlledCalibration) sendCalibrationStatus(voltage, pH, "timeout");
      else completeCalibration();
      serverControlledCalibration = false;
    }
    if (serverControlledCalibration && millis() - lastCalibStatusTime > calibStatusInterval) {
      sendCalibrationStatus(voltage, pH, "in_progress");
      lastCalibStatusTime = millis();
    }
  } else {
    if (isCalibrated) Serial.printf("V:%.3f pH:%.2f\n", voltage, pH);
    else Serial.printf("V:%.3f pH:%.2f (uncal)\n", voltage, pH);
    if (WiFi.status() == WL_CONNECTED && millis() - lastCalibrationCheckTime > calibrationCheckInterval) {
      checkForPendingCalibration(voltage);
      lastCalibrationCheckTime = millis();
    }
  }
  if (!calibrationInProgress && millis() - lastSendTime > sendInterval && WiFi.status() == WL_CONNECTED) {
    sendDataToServer(pH, voltage);
    lastSendTime = millis();
  }
  delay(1000);
}