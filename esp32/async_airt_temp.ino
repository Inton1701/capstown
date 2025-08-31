#include <WiFi.h>
#include <ESPAsyncWebServer.h>
#include <AsyncTCP.h>
#include <DNSServer.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <LCDI2C_Multilingual.h>
#include "DHT.h"

// --- LCD configuration: I2C address 0x27 and display size 16x2 ---
LCDI2C_Generic lcd(0x27, 16, 2);

// --- Sensor settings: two DHT22 sensors on GPIO pins 4 and 5 ---
#define DHTPIN1 4
#define DHTPIN2 5
#define DHTTYPE DHT22
DHT dht1(DHTPIN1, DHTTYPE);
DHT dht2(DHTPIN2, DHTTYPE);

// ----- AP CONFIG -----
const char* AP_SSID = "ESP32_Air_Humidity_Setup";
const char* AP_PASS = "12345678";
const byte DNS_PORT = 53;

// ----- SERVER OBJECTS -----
AsyncWebServer server(80);
DNSServer dns;
Preferences prefs;

// ----- SAVED SETTINGS (keeping original structure) -----
String cfgSSID, cfgPass;
String cfgBaseURL, cfgAPIPath;
bool wifiConnected = false;

// ----- TIMING -----
const unsigned long sendInterval = 2000; // Send data every 2 seconds (same as original)
const unsigned long lcdUpdateInterval = 2000; // Update LCD every 2 seconds
unsigned long lastSendTime = 0;
unsigned long lastLCDUpdate = 0;

// ----- SENSOR DATA -----
float temp1, humidity1, temp2, humidity2;

// ----- ASYNC WEB SERVER MUTEX -----
SemaphoreHandle_t webMutex;

// ─── SENSOR READ FUNCTIONS ────────────────────────────────────────────
void readSensors() {
    temp1 = dht1.readTemperature();
    humidity1 = dht1.readHumidity();
    temp2 = dht2.readTemperature();
    humidity2 = dht2.readHumidity();
}

String formatSensor(float temp, float hum) {
    String s;
    s = !isnan(temp) ? "T:" + String(temp, 1) + "C " : "T:ERR ";
    s += !isnan(hum) ? "H:" + String(hum, 0) + "%" : "H:ERR";
    return s;
}

void updateLCD() {
    lcd.clear();
    lcd.setCursor(0, 0); 
    lcd.print("S1:" + formatSensor(temp1, humidity1));
    lcd.setCursor(0, 1); 
    lcd.print("S2:" + formatSensor(temp2, humidity2));
}

// ─── JSON API FUNCTIONS ──────────────────────────────────────────────
String getCurrentReadingsJson() {
    if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
        StaticJsonDocument<512> doc;
        
        // Individual sensor readings
        doc["sensor1"]["temperature"] = !isnan(temp1) ? temp1 : -999;
        doc["sensor1"]["humidity"] = !isnan(humidity1) ? humidity1 : -999;
        doc["sensor1"]["status"] = (!isnan(temp1) && !isnan(humidity1)) ? "OK" : "ERROR";
        
        doc["sensor2"]["temperature"] = !isnan(temp2) ? temp2 : -999;
        doc["sensor2"]["humidity"] = !isnan(humidity2) ? humidity2 : -999;
        doc["sensor2"]["status"] = (!isnan(temp2) && !isnan(humidity2)) ? "OK" : "ERROR";
        
        // System status
        doc["system"]["wifi_rssi"] = WiFi.RSSI();
        doc["system"]["free_heap"] = ESP.getFreeHeap();
        doc["system"]["uptime"] = millis() / 60000; // minutes
        doc["system"]["ap_clients"] = WiFi.softAPgetStationNum();
        doc["system"]["wifi_connected"] = WiFi.status() == WL_CONNECTED;
        
        // Configuration (keeping original structure)
        doc["config"]["ssid"] = cfgSSID;
        doc["config"]["baseURL"] = cfgBaseURL;
        doc["config"]["apiPath"] = cfgAPIPath;
        
        String jsonString;
        serializeJson(doc, jsonString);
        
        xSemaphoreGive(webMutex);
        return jsonString;
    }
    return "{}";
}

// ─── HTML PAGE BUILDER ──────────────────────────────────────────────
String buildMainHTML() {
    String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32 Air & Humidity Monitor</title>"
                  "<meta name='viewport' content='width=device-width, initial-scale=1'>"
                  "<style>"
                  "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:10px;background:#f5f5f5;margin:0;}"
                  "h1,h2{color:#333;margin-top:20px;}"
                  "input,button{width:100%;padding:10px;margin:5px 0;box-sizing:border-box;border:1px solid #ddd;border-radius:5px;}"
                  "button{background:#4CAF50;color:white;border:none;cursor:pointer;font-weight:bold;}"
                  "button:hover{background:#45a049;}"
                  ".sensor{background:white;padding:15px;margin:10px 0;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);}"
                  ".status{background:#e3f2fd;border-left:4px solid #2196f3;}"
                  ".ok{background:#e8f5e8;border-left:4px solid #4caf50;}"
                  ".error{background:#ffebee;border-left:4px solid #f44336;}"
                  ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px;}"
                  ".value{font-size:1.2em;font-weight:bold;color:#2c5282;}"
                  ".small{font-size:0.9em;color:#666;}"
                  "@media (max-width:600px){body{padding:5px;}.grid{grid-template-columns:1fr;}}"
                  "</style></head><body>";

    html += "<h1>🌡️ ESP32 Air & Humidity Monitor</h1>";
    html += "<div id='readings'></div>";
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
            "      if(lastUpdate === 0){"
            "        document.getElementById('config-form').innerHTML = buildConfigHTML(data);"
            "        lastUpdate = 1;"
            "      }"
            "    })"
            "    .catch(e => console.error('Update failed:', e));"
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
            "  html += '<strong>⚙️ Current Configuration</strong><br>';"
            "  html += 'SSID: ' + (data.config.ssid || 'Not configured') + '<br>';"
            "  html += 'Base URL: ' + (data.config.baseURL || 'Not configured') + '<br>';"
            "  html += 'API Path: ' + (data.config.apiPath || 'Not configured');"
            "  html += '</div>';"

            "  let s1Class = data.sensor1.status === 'OK' ? 'ok' : 'error';"
            "  html += '<div class=\"sensor ' + s1Class + '\">';"
            "  html += '<strong>🌡️ Sensor 1 (DHT22)</strong><br>';"
            "  html += '<span class=\"value\">Temp: ' + (data.sensor1.temperature !== -999 ? data.sensor1.temperature.toFixed(1) + '°C' : 'ERROR') + '</span><br>';"
            "  html += '<span class=\"value\">Humidity: ' + (data.sensor1.humidity !== -999 ? data.sensor1.humidity.toFixed(1) + '%' : 'ERROR') + '</span><br>';"
            "  html += '<span class=\"small\">Status: ' + data.sensor1.status + '</span>';"
            "  html += '</div>';"

            "  let s2Class = data.sensor2.status === 'OK' ? 'ok' : 'error';"
            "  html += '<div class=\"sensor ' + s2Class + '\">';"
            "  html += '<strong>🌡️ Sensor 2 (DHT22)</strong><br>';"
            "  html += '<span class=\"value\">Temp: ' + (data.sensor2.temperature !== -999 ? data.sensor2.temperature.toFixed(1) + '°C' : 'ERROR') + '</span><br>';"
            "  html += '<span class=\"value\">Humidity: ' + (data.sensor2.humidity !== -999 ? data.sensor2.humidity.toFixed(1) + '%' : 'ERROR') + '</span><br>';"
            "  html += '<span class=\"small\">Status: ' + data.sensor2.status + '</span>';"
            "  html += '</div>';"

            "  html += '</div>';"
            "  return html;"
            "}"

            "function buildConfigHTML(data){"
            "  let html = '<h2>⚙️ Configure Wi-Fi & API</h2>';"
            "  html += '<div class=\"sensor\">';"
            "  html += '<form method=\"POST\" action=\"/config\">';"
            "  html += '<label><strong>WiFi SSID:</strong></label>';"
            "  html += '<input name=\"ssid\" required placeholder=\"Enter WiFi network name\" value=\"' + (data.config.ssid || '') + '\">';"
            "  html += '<label><strong>WiFi Password:</strong></label>';"
            "  html += '<input name=\"pass\" type=\"password\" required placeholder=\"Enter WiFi password\">';"
            "  html += '<label><strong>Base URL:</strong></label>';"
            "  html += '<input name=\"baseURL\" required placeholder=\"http://192.168.1.100:5000\" value=\"' + (data.config.baseURL || '') + '\">';"
            "  html += '<label><strong>API Path:</strong></label>';"
            "  html += '<input name=\"apiPath\" required placeholder=\"/api/readings/air\" value=\"' + (data.config.apiPath || '/api/readings/air') + '\">';"
            "  html += '<button type=\"submit\">💾 Save Configuration & Reboot</button>';"
            "  html += '</form></div>';"
            "  return html;"
            "}"

            "updateReadings();"
            "setInterval(updateReadings, 3000);" // Update every 3 seconds
            "</script></body></html>";

    return html;
}

// ─── ASYNC WEB SERVER SETUP ──────────────────────────────────────────
void startAsyncWebServer() {
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP(AP_SSID, AP_PASS);
    dns.start(DNS_PORT, "*", WiFi.softAPIP());
    
    Serial.print("AP started: "); Serial.print(AP_SSID);
    Serial.print(" IP="); Serial.println(WiFi.softAPIP());

    // Main page - returns HTML
    server.on("/", HTTP_GET, [](AsyncWebServerRequest *request) {
        request->send(200, "text/html", buildMainHTML());
    });

    // API endpoint for real-time data - returns JSON
    server.on("/api/readings", HTTP_GET, [](AsyncWebServerRequest *request) {
        String json = getCurrentReadingsJson();
        request->send(200, "application/json", json);
    });

    // Configuration save endpoint (keeping original route)
    server.on("/config", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (request->hasParam("ssid", true)) {
            prefs.begin("cfg", false);
            prefs.putString("ssid", request->getParam("ssid", true)->value());
            prefs.putString("pass", request->getParam("pass", true)->value());
            prefs.putString("baseURL", request->getParam("baseURL", true)->value());
            prefs.putString("apiPath", request->getParam("apiPath", true)->value());
            prefs.end();
        }
        
        request->send(200, "text/html", "<h3>Saved, rebooting</h3>");
        delay(500);
        ESP.restart();
    });

    // Handle 404 - redirect to main page for captive portal
    server.onNotFound([](AsyncWebServerRequest *request) {
        request->redirect("/");
    });

    server.begin();
    Serial.println("[WEB] Async server started successfully");
}

// ─── WIFI CONNECTION ─────────────────────────────────────────────────
void tryConnectSTA() {
    if (cfgSSID.length() && cfgPass.length()) {
        WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());
        Serial.print("Connecting to Wi‑Fi "); Serial.println(cfgSSID);
        unsigned long start = millis();
        while (millis() - start < 8000) {
            if (WiFi.status() == WL_CONNECTED) break;
            delay(500); Serial.print('.');
        }
        if (WiFi.status() == WL_CONNECTED) {
            wifiConnected = true;
            Serial.println("\n✔ Connected");
            Serial.print("IP: "); Serial.println(WiFi.localIP());
        } else {
            Serial.println("\n✘ STA connect failed");
        }
    } else {
        Serial.println("No Wi‑Fi creds");
    }
}

// ─── DATA TRANSMISSION (KEEPING ORIGINAL API) ─────────────────────────
void sendAirData(float t1, float h1, float t2, float h2) {
    if (!wifiConnected || WiFi.status() != WL_CONNECTED) return;

    if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
        // compute average or fallback (keeping original logic)
        float tAve; int countT=0;
        if (!isnan(t1)) { tAve = t1; countT++; }
        if (!isnan(t2)) { tAve = countT ? (tAve + t2) / 2.0 : t2; countT++; }
        if (!countT) tAve = -999;

        float hAve; int countH=0;
        if (!isnan(h1)) { hAve = h1; countH++; }
        if (!isnan(h2)) { hAve = countH ? (hAve + h2) / 2.0 : h2; countH++; }
        if (!countH) hAve = -999;

        // Prepare endpoint URL; ensure protocol (keeping original logic)
        String endpoint = cfgBaseURL;
        if (!endpoint.startsWith("http://") && !endpoint.startsWith("https://")) {
            endpoint = String("http://") + endpoint;
        }
        // Append API path
        endpoint += cfgAPIPath;

        // Create simple JSON with top-level airTemp and humidity (keeping original format)
        StaticJsonDocument<128> doc;
        doc["airTemp"] = tAve;
        doc["humidity"] = hAve;

        String payload; 
        serializeJson(doc, payload);
        Serial.println("POST " + endpoint + ": " + payload);

        HTTPClient http;
        http.begin(endpoint);
        http.addHeader("Content-Type","application/json");
        int code = http.POST(payload);
        if (code > 0) {
            Serial.print("Response code: "); Serial.println(code);
            Serial.println(http.getString());
        } else {
            Serial.print("POST failed, code: "); Serial.println(code);
        }
        http.end();
        
        xSemaphoreGive(webMutex);
    }
}

// ─── SETUP & MAIN LOOP ────────────────────────────────────────────────
void setup() {
    Serial.begin(115200);
    delay(100);

    // Create mutex for thread safety
    webMutex = xSemaphoreCreateMutex();

    lcd.init(); lcd.backlight();
    dht1.begin(); dht2.begin();

    // Load configuration (keeping original structure)
    prefs.begin("cfg", true);
    cfgSSID = prefs.getString("ssid", "");
    cfgPass = prefs.getString("pass", "");
    cfgBaseURL = prefs.getString("baseURL", "");
    cfgAPIPath = prefs.getString("apiPath", "/api/readings/air");
    prefs.end();

    // Start networking
    startAsyncWebServer();
    tryConnectSTA();
}

void loop() {
    dns.processNextRequest();

    // Read sensors
    readSensors();

    // Update LCD every 2 seconds
    if (millis() - lastLCDUpdate > lcdUpdateInterval) {
        updateLCD();
        lastLCDUpdate = millis();
    }

    // Send data every 2 seconds (keeping original timing)
    if (millis() - lastSendTime > sendInterval) {
        if (wifiConnected && WiFi.status() == WL_CONNECTED) {
            sendAirData(temp1, humidity1, temp2, humidity2);
        }
        lastSendTime = millis();
    }

    delay(100); // Small delay to prevent watchdog issues
}