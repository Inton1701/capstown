// —— include libraries ——
#include <WiFiClientSecure.h>
#include <WiFi.h>
#include <ESPAsyncWebServer.h>
#include <AsyncTCP.h>
#include <DNSServer.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>

// —— pins & relays ——
// Default pin assignments (will be overridden by saved preferences)
#define DEFAULT_CHILLER_PIN        13
#define DEFAULT_FAN_PIN            16
#define DEFAULT_PUMP_PIN            4
#define DEFAULT_SAMPLE_PUMP_PIN    21
#define DEFAULT_NUTRIENT_A_PIN     14
#define DEFAULT_NUTRIENT_B_PIN     18
#define DEFAULT_NUTRIENT_C_PIN     19
#define DEFAULT_PH_DOWN_PIN        22
#define DEFAULT_PH_UP_PIN          23

struct RelayConfig {
  int pin;
  const char* name;
  const char* configKey;
  bool isActive;
};
RelayConfig relays[] = {
  { DEFAULT_CHILLER_PIN,    "Chiller",         "pin_chiller",    false },
  { DEFAULT_FAN_PIN,        "Fan",             "pin_fan",        false },
  { DEFAULT_PUMP_PIN,       "Irrigation Pump", "pin_pump",       false },
  { DEFAULT_SAMPLE_PUMP_PIN,"Sensor Pump",     "pin_sample",     false },
  { DEFAULT_NUTRIENT_A_PIN, "Fertilizer Pump A", "pin_nutA",     false },
  { DEFAULT_NUTRIENT_B_PIN, "Fertilizer Pump B", "pin_nutB",     false },
  { DEFAULT_NUTRIENT_C_PIN, "Fertilizer Pump C", "pin_nutC",     false },
  { DEFAULT_PH_DOWN_PIN,    "pH Down Pump",    "pin_phDown",     false },
  { DEFAULT_PH_UP_PIN,      "pH Up Pump",      "pin_phUp",       false }
};
const int numRelays = sizeof(relays) / sizeof(relays[0]);

// —— captive-portal & config ——
const byte DNS_PORT = 53;
const char* AP_SSID  = "ESP32_Actuator_Config";
const char* AP_PASS  = "12345678";

AsyncWebServer server(80);
DNSServer      dns;
Preferences    prefs;

String cfgSSID, cfgPass;
String cfgWSHost;
uint16_t cfgWSPort = 0;
String cfgWSPath;

WebSocketsClient webSocket;
bool isWsConnected = false;
unsigned long lastReconnect = 0;
unsigned long lastHeartbeat = 0;
unsigned long lastConnectionAttempt = 0;
const unsigned long RECONNECT_INTERVAL = 10000;
const unsigned long HEARTBEAT_INTERVAL = 30000;
const unsigned long CONNECTION_TIMEOUT = 60000;

bool prevWiFiConnected = false;
bool wsReconnecting = false;

// —— MANUAL MODE VARIABLES ——
bool manualMode = false;
bool manualModeRequested = false;

// ----- ASYNC WEB SERVER MUTEX -----
SemaphoreHandle_t webMutex;

// — forward declares —
void startAsyncWebServer();
void tryConnectSTA();
void setupWebSocket();
void webSocketEvent(WStype_t type, uint8_t* payload, size_t length);
void handleWSMessage(uint8_t* payload, size_t length);
void shutdownRelays();
String getCurrentStatusJson();
String buildMainHTML();
void sendHeartbeat();
void switchToManualMode();
void switchToAutoMode();
void loadPinConfiguration();
void savePinConfiguration();

void loadPinConfiguration() {
  prefs.begin("pins", true);
  
  for (int i = 0; i < numRelays; i++) {
    int savedPin = prefs.getInt(relays[i].configKey, relays[i].pin);
    relays[i].pin = savedPin;
    Serial.printf("[PIN] Loaded %s: Pin %d\n", relays[i].name, relays[i].pin);
  }
  
  prefs.end();
}

void savePinConfiguration() {
  prefs.begin("pins", false);
  
  for (int i = 0; i < numRelays; i++) {
    prefs.putInt(relays[i].configKey, relays[i].pin);
  }
  
  prefs.end();
  Serial.println("[PIN] Pin configuration saved");
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n" + String("=").substring(0, 50));
  Serial.println("🔌 ESP32 Actuator Controller with Manual Mode");
  Serial.println(String("=").substring(0, 50));
  // Create mutex for thread safety
  webMutex = xSemaphoreCreateMutex();
  if (webMutex == NULL) {
    Serial.println("[INIT] ❌ Failed to create mutex!");
    while (1);
  }

  // Load pin configuration first
  loadPinConfiguration();

  // Initialize relay pins
  for (int i = 0; i < numRelays; i++) {
    pinMode(relays[i].pin, OUTPUT);
    digitalWrite(relays[i].pin, HIGH); // Relays are active LOW
    relays[i].isActive = false;
  }
  Serial.println("[INIT] ✅ Relay pins initialized");

  // Load configuration
  prefs.begin("cfg", true);
    cfgSSID   = prefs.getString("ssid", "");
    cfgPass   = prefs.getString("pass", "");
    cfgWSHost = prefs.getString("ws_host", "");
    cfgWSPort = prefs.getUInt(  "ws_port", 0);
    cfgWSPath = prefs.getString("ws_path", "/");
    manualMode = prefs.getBool("manual_mode", false);
  prefs.end();

  Serial.printf("[CONFIG] SSID: %s\n", cfgSSID.c_str());
  Serial.printf("[CONFIG] WebSocket: %s:%u%s\n", cfgWSHost.c_str(), cfgWSPort, cfgWSPath.c_str());
  Serial.printf("[CONFIG] Manual Mode: %s\n", manualMode ? "ENABLED" : "DISABLED");

  // Start networking
  startAsyncWebServer();

  if (!manualMode && cfgSSID.length() && cfgPass.length()) {
    tryConnectSTA();
  } else if (manualMode) {
    Serial.println("[MANUAL] Manual mode enabled - WebSocket disabled");
  }
  
  prevWiFiConnected = (WiFi.status() == WL_CONNECTED);

  Serial.println("\n[INIT] ✅ System ready!");
  Serial.println("📡 AP Mode: " + WiFi.softAPIP().toString());
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("🌐 WiFi: " + WiFi.localIP().toString());
  }
  Serial.println(String("=").substring(0, 50) + "\n");
}

void loop() {
  dns.processNextRequest();

  // Handle manual mode switch request
  if (manualModeRequested) {
    manualModeRequested = false;
    if (manualMode) {
      switchToAutoMode();
    } else {
      switchToManualMode();
    }
    return; // Will restart, so no need to continue
  }

  // Only handle WebSocket in automatic mode
  if (!manualMode) {
    bool currentConnected = (WiFi.status() == WL_CONNECTED);
    
    // Handle WiFi connection changes
    if (currentConnected != prevWiFiConnected) {
      if (!currentConnected && prevWiFiConnected) {
        Serial.println("[SAFETY] WiFi lost – shutting down all relays.");
        shutdownRelays();
        isWsConnected = false;
        wsReconnecting = false;
      } else if (currentConnected && !prevWiFiConnected) {
        Serial.println("[WIFI] ✅ Reconnected! Setting up WebSocket...");
        delay(2000);
        setupWebSocket();
      }
      prevWiFiConnected = currentConnected;
    }

    if (currentConnected) {
      webSocket.loop();
      
      // Send periodic heartbeat to keep connection alive
      if (isWsConnected && millis() - lastHeartbeat > HEARTBEAT_INTERVAL) {
        sendHeartbeat();
        lastHeartbeat = millis();
      }
      
      // Handle reconnection with backoff
      if (!isWsConnected && !wsReconnecting && millis() - lastReconnect > RECONNECT_INTERVAL) {
        if (cfgWSHost.length() && cfgWSPort > 0) {
          lastReconnect = millis();
          Serial.println("[WS] Attempting to reconnect...");
          setupWebSocket();
        }
      }
      
      // Reset reconnecting flag after timeout
      if (wsReconnecting && millis() - lastConnectionAttempt > 30000) {
        wsReconnecting = false;
        Serial.println("[WS] Connection attempt timeout, will retry later");
      }
      
      // SAFETY: Check for connection timeout and shutdown relays if needed
      if (!isWsConnected && !wsReconnecting && millis() - lastReconnect > CONNECTION_TIMEOUT) {
        static bool timeoutWarningShown = false;
        if (!timeoutWarningShown) {
          Serial.println("[SAFETY] WebSocket connection timeout - ensuring all actuators are OFF");
          shutdownRelays();
          timeoutWarningShown = true;
        }
      } else {
        static bool timeoutWarningShown = false; // Reset flag when connection is restored
        timeoutWarningShown = false;
      }
    }
  }

  delay(100);
}

void switchToManualMode() {
  Serial.println("[MODE] Switching to MANUAL mode...");
  
  // Disconnect WebSocket
  if (webSocket.isConnected()) {
    webSocket.disconnect();
  }
  isWsConnected = false;
  wsReconnecting = false;
  
  // Save manual mode state
  prefs.begin("cfg", false);
  prefs.putBool("manual_mode", true);
  prefs.end();
  
  Serial.println("[MODE] Manual mode enabled - restarting system...");
  delay(1000);
  ESP.restart();
}

void switchToAutoMode() {
  Serial.println("[MODE] Switching to AUTO mode...");
  
  // Save automatic mode state
  prefs.begin("cfg", false);
  prefs.putBool("manual_mode", false);
  prefs.end();
  
  Serial.println("[MODE] Automatic mode enabled - restarting system...");
  delay(1000);
  ESP.restart();
}

void sendHeartbeat() {
  if (isWsConnected && !manualMode) {
    DynamicJsonDocument doc(128);
    doc["type"] = "ping";
    doc["timestamp"] = millis();
    String msg;
    serializeJson(doc, msg);
    webSocket.sendTXT(msg);
    Serial.println("[WS] ❤️ Heartbeat sent");
  }
}

// ─── JSON API FUNCTIONS ──────────────────────────────────────────────
String getCurrentStatusJson() {
  if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    StaticJsonDocument<1024> doc;
    
    // System status
    doc["system"]["wifi_connected"] = WiFi.status() == WL_CONNECTED;
    doc["system"]["wifi_rssi"] = WiFi.RSSI();
    doc["system"]["websocket_connected"] = isWsConnected && !manualMode;
    doc["system"]["websocket_reconnecting"] = wsReconnecting && !manualMode;
    doc["system"]["manual_mode"] = manualMode;
    doc["system"]["ap_clients"] = WiFi.softAPgetStationNum();
    doc["system"]["free_heap"] = ESP.getFreeHeap();
    doc["system"]["uptime"] = millis() / 60000; // minutes
    
    // Configuration
    doc["config"]["ssid"] = cfgSSID;
    doc["config"]["ws_host"] = cfgWSHost;
    doc["config"]["ws_port"] = cfgWSPort;
    doc["config"]["ws_path"] = cfgWSPath;
    
    // Relay status
    JsonArray relayArray = doc.createNestedArray("relays");
    for (int i = 0; i < numRelays; i++) {
      JsonObject relay = relayArray.createNestedObject();
      relay["name"] = relays[i].name;
      relay["pin"] = relays[i].pin;
      relay["status"] = relays[i].isActive ? "active" : "inactive";
    }
    
    String jsonString;
    serializeJson(doc, jsonString);
    
    xSemaphoreGive(webMutex);
    return jsonString;
  }
  return "{}";
}

// ─── HTML PAGE BUILDER ──────────────────────────────────────────────
String buildMainHTML() {
  String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32 Actuator Controller</title>"
                "<meta name='viewport' content='width=device-width, initial-scale=1'>"
                "<style>"
                "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:10px;background:#f5f5f5;margin:0;}"
                "h1,h2{color:#333;margin-top:20px;}"
                "input,button{width:100%;padding:10px;margin:5px 0;box-sizing:border-box;border:1px solid #ddd;border-radius:5px;}"
                "button{background:#4CAF50;color:white;border:none;cursor:pointer;font-weight:bold;}"
                "button:hover{background:#45a049;}"
                ".manual-btn{background:#ff9800;}"
                ".manual-btn:hover{background:#f57c00;}"
                ".auto-btn{background:#2196f3;}"
                ".auto-btn:hover{background:#1976d2;}"
                ".relay-btn{width:48%;margin:1%;display:inline-block;}"
                ".relay-on{background:#4caf50;}"
                ".relay-off{background:#f44336;}"
                ".sensor{background:white;padding:15px;margin:10px 0;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);}"
                ".status{background:#e3f2fd;border-left:4px solid #2196f3;}"
                ".active{background:#e8f5e8;border-left:4px solid #4caf50;}"
                ".inactive{background:#fff3e0;border-left:4px solid #ff9800;}"
                ".manual{background:#fff3e0;border-left:4px solid #ff9800;}"
                ".reconnecting{background:#fff8e1;border-left:4px solid #ffc107;}"
                ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px;}"
                ".relay-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;}"
                ".value{font-size:1.2em;font-weight:bold;color:#2c5282;}"
                ".small{font-size:0.9em;color:#666;}"
                ".relay-item{display:flex;justify-content:space-between;align-items:center;padding:5px 0;}"
                "@media (max-width:600px){body{padding:5px;}.grid,.relay-grid{grid-template-columns:1fr;}}"
                "</style></head><body>";

  html += "<h1>🔌 ESP32 Actuator Controller</h1>";
  html += "<div id='mode-control'></div>";
  html += "<div id='status'></div>";
  html += "<div id='relays'></div>";
  html += "<div id='config-form'></div>";

  html += "<script>"
          "let lastUpdate = 0;"
          "let currentData = {};"
          
          "function updateStatus(){"
          "  fetch('/api/status')"
          "    .then(r => r.json())"
          "    .then(data => {"
          "      currentData = data;"
          "      document.getElementById('mode-control').innerHTML = buildModeControlHTML(data);"
          "      document.getElementById('status').innerHTML = buildStatusHTML(data);"
          "      document.getElementById('relays').innerHTML = buildRelaysHTML(data);"
          "      if(lastUpdate === 0){"
          "        document.getElementById('config-form').innerHTML = buildConfigHTML(data);"
          "        lastUpdate = 1;"
          "      }"
          "    })"
          "    .catch(e => console.error('Update failed:', e));"
          "}"

          "function toggleRelay(relayName, currentStatus){"
          "  let newStatus = currentStatus === 'active' ? 'inactive' : 'active';"
          "  fetch('/api/relay?name=' + encodeURIComponent(relayName) + '&status=' + encodeURIComponent(newStatus), {"
          "    method: 'POST'"
          "  })"
          "  .then(() => updateStatus())"
          "  .catch(e => console.error('Relay toggle failed:', e));"
          "}"

          "function switchMode(mode){"
          "  if(confirm('This will restart the system. Continue?')){"
          "    fetch('/api/mode', {"
          "      method: 'POST'"
          "    })"
          "    .then(() => {"
          "      alert('System is restarting...');"
          "      setTimeout(() => location.reload(), 5000);"
          "    })"
          "    .catch(e => console.error('Mode switch failed:', e));"
          "  }"
          "}"

          "function buildModeControlHTML(data){"
          "  let html = '<h2>🎛️ Control Mode</h2><div class=\"sensor ' + (data.system.manual_mode ? 'manual' : 'status') + '\">';"
          "  html += '<strong>Current Mode: ' + (data.system.manual_mode ? '🔧 MANUAL' : '🤖 AUTOMATIC') + '</strong><br><br>';"
          "  if(data.system.manual_mode){"
          "    html += '<button class=\"auto-btn\" onclick=\"switchMode(\\'auto\\')\">🤖 Switch to Automatic Mode</button>';"
          "    html += '<p class=\"small\">In manual mode, you can control relays directly. WebSocket is disabled.</p>';"
          "  } else {"
          "    html += '<button class=\"manual-btn\" onclick=\"switchMode(\\'manual\\')\">🔧 Switch to Manual Mode</button>';"
          "    html += '<p class=\"small\">In automatic mode, relays are controlled by the backend server via WebSocket.</p>';"
          "  }"
          "  html += '</div>';"
          "  return html;"
          "}"

          "function buildStatusHTML(data){"
          "  let html = '<h2>📊 System Status</h2><div class=\"grid\">';"
          
          "  let wsStatus = '';"
          "  if(data.system.manual_mode){"
          "    wsStatus = '🔧 Manual Mode (Disabled)';"
          "  } else if(data.system.websocket_connected) {"
          "    wsStatus = '✅ Connected';"
          "  } else if(data.system.websocket_reconnecting) {"
          "    wsStatus = '🔄 Reconnecting...';"
          "  } else {"
          "    wsStatus = '❌ Disconnected';"
          "  }"
          
          "  html += '<div class=\"sensor status\">';"
          "  html += '<strong>📡 Network Status</strong><br>';"
          "  html += 'WiFi: ' + (data.system.wifi_connected ? '✅ Connected (' + data.system.wifi_rssi + ' dBm)' : '❌ Disconnected') + '<br>';"
          "  html += 'WebSocket: ' + wsStatus + '<br>';"
          "  html += 'AP Clients: ' + data.system.ap_clients + '<br>';"
          "  html += 'Uptime: ' + data.system.uptime + ' min<br>';"
          "  html += 'Free RAM: ' + Math.round(data.system.free_heap/1024) + ' KB';"
          "  html += '</div>';"

          "  html += '<div class=\"sensor status\">';"
          "  html += '<strong>⚙️ Current Configuration</strong><br>';"
          "  html += 'SSID: ' + (data.config.ssid || 'Not configured') + '<br>';"
          "  html += 'WS Host: ' + (data.config.ws_host || 'Not configured') + '<br>';"
          "  html += 'WS Port: ' + (data.config.ws_port || 'Not configured') + '<br>';"
          "  html += 'WS Path: ' + (data.config.ws_path || 'Not configured');"
          "  html += '</div>';"

          "  html += '</div>';"
          "  return html;"
          "}"          "function buildRelaysHTML(data){"
          "  let html = '<h2>🔌 Relay Status</h2><div class=\"relay-grid\">';"
          
          "  data.relays.forEach(relay => {"
          "    let statusClass = relay.status === 'active' ? 'active' : 'inactive';"
          "    let statusIcon = relay.status === 'active' ? '🟢 ON' : '⚪ OFF';"
          "    html += '<div class=\"sensor ' + statusClass + '\">';"
          "    html += '<div class=\"relay-item\">';"
          "    html += '<strong>' + relay.name + '</strong>';"
          "    html += '<span class=\"value\">' + statusIcon + '</span>';"
          "    html += '</div>';"
          "    html += '<span class=\"small\">📍 GPIO Pin: <strong>' + relay.pin + '</strong> | Status: ' + relay.status + '</span>';"
          "    if(data.system.manual_mode){"
          "      let btnClass = relay.status === 'active' ? 'relay-off' : 'relay-on';"
          "      let btnText = relay.status === 'active' ? 'Turn OFF' : 'Turn ON';"
          "      html += '<button class=\"relay-btn ' + btnClass + '\" onclick=\"toggleRelay(\\'' + relay.name + '\\', \\'' + relay.status + '\\')\">' + btnText + '</button>';"
          "    }"
          "    html += '</div>';"
          "  });"

          "  html += '</div>';"
          "  return html;"
          "}"          "function buildConfigHTML(data){"
          "  let html = '<h2>⚙️ Configure WiFi & WebSocket</h2>';"
          "  html += '<div class=\"sensor\">';"
          "  html += '<form method=\"POST\" action=\"/save\">';"
          "  html += '<label><strong>WiFi SSID:</strong></label>';"
          "  html += '<input name=\"ssid\" required placeholder=\"Enter WiFi network name\" value=\"' + (data.config.ssid || '') + '\">';"
          "  html += '<label><strong>WiFi Password:</strong></label>';"
          "  html += '<input name=\"pass\" type=\"password\" required placeholder=\"Enter WiFi password\">';"
          "  html += '<label><strong>WebSocket Host:</strong></label>';"
          "  html += '<input name=\"ws_host\" required placeholder=\"192.168.1.6\" value=\"' + (data.config.ws_host || '') + '\">';"
          "  html += '<label><strong>WebSocket Port:</strong></label>';"
          "  html += '<input name=\"ws_port\" type=\"number\" required placeholder=\"5000\" value=\"' + (data.config.ws_port || '') + '\">';"
          "  html += '<label><strong>WebSocket Path:</strong></label>';"
          "  html += '<input name=\"ws_path\" placeholder=\"/\" value=\"' + (data.config.ws_path || '/') + '\">';"
          "  html += '<button type=\"submit\">💾 Save Configuration & Reboot</button>';"
          "  html += '</form></div>';"
          
          "  html += '<h2>📍 Pin Configuration</h2>';"
          "  html += '<div class=\"sensor\">';"
          "  html += '<form method=\"POST\" action=\"/save_pins\">';"
          "  data.relays.forEach(relay => {"
          "    html += '<label><strong>' + relay.name + ':</strong></label>';"
          "    html += '<input name=\"pin_' + relay.name.replace(/\\s+/g, '_').toLowerCase() + '\" type=\"number\" min=\"0\" max=\"39\" value=\"' + relay.pin + '\" placeholder=\"GPIO Pin\">';"
          "  });"
          "  html += '<button type=\"submit\">📍 Save Pin Configuration & Reboot</button>';"
          "  html += '</form></div>';"
          
          "  if(!data.system.manual_mode){"
          "    html += '<div class=\"sensor reconnecting\">';"
          "    html += '<strong>💡 Troubleshooting Tips:</strong><br>';"
          "    html += '• Ensure WebSocket server is running on the backend<br>';"
          "    html += '• Check firewall settings on server<br>';"
          "    html += '• Verify WebSocket path (usually \"/\" or \"/socket.io/\")<br>';"
          "    html += '• Check server logs for connection errors';"
          "    html += '</div>';"
          "  }"
          "  return html;"
          "}"

          "updateStatus();"
          "setInterval(updateStatus, 3000);" // Update every 3 seconds
          "</script></body></html>";

  return html;
}

// ─── ASYNC WEB SERVER SETUP ──────────────────────────────────────────
void startAsyncWebServer() {
  WiFi.mode(WIFI_AP_STA);

  // Configure AP with specific IP settings
  WiFi.softAPConfig(IPAddress(192, 168, 4, 1),
                    IPAddress(192, 168, 4, 1),
                    IPAddress(255, 255, 255, 0));

  bool result = WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);

  if (!result) {
    Serial.println("[AP] Failed to create AP! Retrying...");
    delay(1000);
    result = WiFi.softAP(AP_SSID, AP_PASS);
  }

  IPAddress apIP = WiFi.softAPIP();
  Serial.printf("[AP] Status: %s\n", result ? "SUCCESS" : "FAILED");
  Serial.printf("[AP] IP: %s\n", apIP.toString().c_str());
  Serial.printf("[AP] SSID: %s\n", AP_SSID);
  Serial.printf("[AP] Password: %s\n", AP_PASS);

  // Start DNS server for captive portal
  dns.start(DNS_PORT, "*", apIP);
  Serial.printf("[DNS] Server started on port %d\n", DNS_PORT);

  // Main page - returns HTML
  server.on("/", HTTP_GET, [](AsyncWebServerRequest *request) {
    request->send(200, "text/html", buildMainHTML());
  });

  // API endpoint for real-time status - returns JSON
  server.on("/api/status", HTTP_GET, [](AsyncWebServerRequest *request) {
    String json = getCurrentStatusJson();
    request->send(200, "application/json", json);
  });

  // API endpoint for manual relay control (using URL parameters)
  server.on("/api/relay", HTTP_POST, [](AsyncWebServerRequest *request) {
    if (!manualMode) {
      request->send(403, "application/json", "{\"error\":\"Manual mode not enabled\"}");
      return;
    }

    // Use URL parameters instead of JSON body for simplicity
    if (request->hasParam("name") && request->hasParam("status")) {
      String relayName = request->getParam("name")->value();
      String status = request->getParam("status")->value();
      bool turnOn = (status == "active");

      if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(500)) == pdTRUE) {
        bool found = false;
        for (int i = 0; i < numRelays; i++) {
          if (relayName == relays[i].name) {
            digitalWrite(relays[i].pin, turnOn ? LOW : HIGH); // Relays are active LOW
            relays[i].isActive = turnOn;
            Serial.printf("[MANUAL] %s → %s (Pin %d)\n", relays[i].name, turnOn ? "ON" : "OFF", relays[i].pin);
            found = true;
            break;
          }
        }
        xSemaphoreGive(webMutex);

        if (found) {
          request->send(200, "application/json", "{\"success\":true}");
        } else {
          request->send(404, "application/json", "{\"error\":\"Relay not found\"}");
        }
      } else {
        request->send(500, "application/json", "{\"error\":\"System busy\"}");
      }
    } else {
      request->send(400, "application/json", "{\"error\":\"Missing parameters\"}");
    }
  });

  // API endpoint for mode switching (simplified)
  server.on("/api/mode", HTTP_POST, [](AsyncWebServerRequest *request) {
    request->send(200, "application/json", "{\"success\":true}");
    manualModeRequested = true; // Set flag to handle in main loop
  });

  // Configuration save endpoint
  server.on("/save", HTTP_POST, [](AsyncWebServerRequest *request) {
    if (request->hasParam("ssid", true) && request->hasParam("pass", true) &&
        request->hasParam("ws_host", true) && request->hasParam("ws_port", true)) {
      
      String newSSID = request->getParam("ssid", true)->value();
      String newPass = request->getParam("pass", true)->value();
      String newWSHost = request->getParam("ws_host", true)->value();
      int newWSPort = request->getParam("ws_port", true)->value().toInt();
      String newWSPath = request->hasParam("ws_path", true) ? 
                         request->getParam("ws_path", true)->value() : "/";
      
      // Validate inputs
      if (newSSID.length() == 0 || newWSHost.length() == 0 || newWSPort <= 0) {
        request->send(400, "text/html", "<h3>❌ Invalid input! Please check all fields.</h3>");
        return;
      }
      
      // Save configuration
      prefs.begin("cfg", false);
      prefs.putString("ssid", newSSID);
      prefs.putString("pass", newPass);
      prefs.putString("ws_host", newWSHost);
      prefs.putUInt("ws_port", newWSPort);
      prefs.putString("ws_path", newWSPath);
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
  // Pin configuration save endpoint
  server.on("/save_pins", HTTP_POST, [](AsyncWebServerRequest *request) {
    bool hasChanges = false;
    String errorMsg = "";
    
    // Validate and update pin assignments
    for (int i = 0; i < numRelays; i++) {
      String paramName = "pin_" + String(relays[i].name);
      paramName.toLowerCase();
      paramName.replace(" ", "_");
      paramName.replace("fertilizer_pump_", "fertilizer_pump_");
      
      if (request->hasParam(paramName, true)) {
        int newPin = request->getParam(paramName, true)->value().toInt();
        
        // Validate pin number (ESP32 GPIO pins)
        if (newPin < 0 || newPin > 39 || newPin == 6 || newPin == 7 || newPin == 8 || newPin == 9 || newPin == 10 || newPin == 11) {
          errorMsg = "Invalid pin " + String(newPin) + " for " + String(relays[i].name) + ". Use GPIO 0-5, 12-39 (excluding 6-11).";
          break;
        }
        
        // Check for duplicate pins
        for (int j = 0; j < numRelays; j++) {
          if (j != i && relays[j].pin == newPin) {
            errorMsg = "Pin " + String(newPin) + " is already used by " + String(relays[j].name);
            break;
          }
        }
        
        if (!errorMsg.isEmpty()) break;
        
        if (relays[i].pin != newPin) {
          relays[i].pin = newPin;
          hasChanges = true;
        }
      }
    }
    
    if (!errorMsg.isEmpty()) {
      request->send(400, "text/html", "<h3>❌ Error: " + errorMsg + "</h3>");
      return;
    }
    
    if (hasChanges) {
      savePinConfiguration();
      
      request->send(200, "text/html", 
        "<html><head><meta charset='utf-8'></head><body>"
        "<h3>✅ Pin Configuration Saved!</h3>"
        "<p>The device will reboot in 3 seconds to apply new pin assignments...</p>"
        "<script>setTimeout(()=>window.location.href='/',3000);</script>"
        "</body></html>");
      
      delay(3000);
      ESP.restart();
    } else {
      request->send(200, "text/html", 
        "<html><head><meta charset='utf-8'></head><body>"
        "<h3>ℹ️ No Changes Made</h3>"
        "<p>Pin configuration is already up to date.</p>"
        "<script>setTimeout(()=>window.location.href='/',2000);</script>"
        "</body></html>");
    }
  });

  // Handle 404 - redirect to main page for captive portal
  server.onNotFound([](AsyncWebServerRequest *request) {
    request->redirect("/");
  });

  // CORS headers for API calls
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers", "Content-Type");

  server.begin();
  Serial.println("[WEB] Async server started successfully");
}

void shutdownRelays() {
  if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    for (int i = 0; i < numRelays; i++) {
      digitalWrite(relays[i].pin, HIGH); // Turn OFF (relays are active LOW)
      relays[i].isActive = false;
    }
    xSemaphoreGive(webMutex);
  }
  Serial.println("[SAFETY] All relays shut down");
}

void tryConnectSTA() {
  if (cfgSSID.isEmpty()) {
    Serial.println("[WIFI] No SSID configured, staying in AP mode only");
    return;
  }

  Serial.printf("[WIFI] Connecting to '%s'...\n", cfgSSID.c_str());
  WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());

  unsigned long startTime = millis();
  while (millis() - startTime < 15000) { // 15 second timeout
    if (WiFi.status() == WL_CONNECTED) break;
    delay(500);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WIFI] ✅ Connected! IP: %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("[WIFI] Signal strength: %d dBm\n", WiFi.RSSI());
    delay(2000); // Give connection time to stabilize
    setupWebSocket();
  } else {
    Serial.printf("\n[WIFI] ❌ Connection failed (Status: %d)\n", WiFi.status());
    Serial.println("[WIFI] Will retry in AP mode. Check SSID/password.");
  }
}

void setupWebSocket() {
  if (manualMode) {
    Serial.println("[WS] Manual mode enabled - skipping WebSocket setup");
    return;
  }

  if (!cfgWSHost.length() || !cfgWSPort) {
    Serial.println("[WS] WebSocket not configured");
    return;
  }

  if (wsReconnecting) {
    Serial.println("[WS] Already attempting connection, skipping...");
    return;
  }

  wsReconnecting = true;
  lastConnectionAttempt = millis();

  if (webSocket.isConnected()) {
    webSocket.disconnect();
    delay(1000);
  }

  Serial.printf("[WS] Connecting to ws://%s:%u%s\n", cfgWSHost.c_str(), cfgWSPort, cfgWSPath.c_str());
  
  webSocket.begin(cfgWSHost.c_str(), cfgWSPort, cfgWSPath.c_str());
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(RECONNECT_INTERVAL);
  
  // Configure heartbeat - IMPORTANT: Enable proper ping/pong handling
  webSocket.enableHeartbeat(30000, 3000, 2); // ping every 30s, timeout after 3s, max 2 retries
}

void webSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  if (manualMode) return; // Ignore WebSocket events in manual mode

  switch (type) {
    case WStype_CONNECTED:
      {
        isWsConnected = true;
        wsReconnecting = false;
        lastHeartbeat = millis();
        Serial.printf("[WS] ✅ Connected to: %s\n", payload);
        
        // Send device identification
        DynamicJsonDocument doc(256);
        doc["type"] = "device_connect";
        auto d = doc.createNestedObject("data");
        d["deviceType"] = "ESP32_Actuator";
        d["deviceName"] = "ESP32_Controller";
        d["version"] = "1.0";
        String msg; 
        serializeJson(doc, msg);
        webSocket.sendTXT(msg);
        Serial.printf("[WS] Sent device_connect: %s\n", msg.c_str());

        // Request initial actuator states from server
        delay(1000); // Give server time to process device_connect
        DynamicJsonDocument request(128);
        request["type"] = "get_actuator_states";
        String out;
        serializeJson(request, out);
        webSocket.sendTXT(out);
        Serial.printf("[WS] Requested actuator states: %s\n", out.c_str());
      }
      break;

    case WStype_DISCONNECTED:
      isWsConnected = false;
      wsReconnecting = false;
      Serial.printf("[WS] ❌ Disconnected - Reason: %u\n", type);
      
      // SAFETY: Turn off all actuators when WebSocket disconnects
      Serial.println("[SAFETY] WebSocket disconnected - shutting down all actuators");
      shutdownRelays();
      break;

    case WStype_TEXT:
      Serial.printf("[WS] 📨 Received: %s\n", payload);
      handleWSMessage(payload, length);
      break;

    case WStype_ERROR:
      Serial.printf("[WS] ❌ Error: %s\n", payload);
      isWsConnected = false;
      wsReconnecting = false;
      
      // SAFETY: Turn off all actuators on WebSocket error
      Serial.println("[SAFETY] WebSocket error - shutting down all actuators");
      shutdownRelays();
      break;

    case WStype_PONG:
      Serial.println("[WS] 🏓 Pong received");
      break;

    default:
      Serial.printf("[WS] Unhandled event type: %u\n", type);
      break;
  }
}

void handleWSMessage(uint8_t* payload, size_t length) {
  if (manualMode) return; // Ignore WebSocket messages in manual mode

  DynamicJsonDocument doc(2048);
  DeserializationError error = deserializeJson(doc, payload, length);
  
  if (error) {
    Serial.printf("[WS] ❌ JSON parse error: %s\n", error.c_str());
    return;
  }

  String msgType = doc["type"].as<String>();
  Serial.printf("[WS] Processing message type: %s\n", msgType.c_str());

  if (msgType == "actuator_update") {
    if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(500)) == pdTRUE) {
      String name = doc["data"]["name"].as<String>();
      bool turnOn = (doc["data"]["status"].as<String>() == "active");
      
      Serial.printf("[WS] Actuator update: %s -> %s\n", name.c_str(), turnOn ? "ON" : "OFF");
      
      bool found = false;
      for (int i = 0; i < numRelays; i++) {
        if (name == relays[i].name) {
          digitalWrite(relays[i].pin, turnOn ? LOW : HIGH); // Relays are active LOW
          relays[i].isActive = turnOn;
          Serial.printf("[RELAY] %s → %s (Pin %d)\n", relays[i].name, turnOn ? "ON" : "OFF", relays[i].pin);
          found = true;
          break;
        }
      }
      
      if (!found) {
        Serial.printf("[WS] ❌ Relay not found: %s\n", name.c_str());
      }
      
      xSemaphoreGive(webMutex);
    } else {
      Serial.println("[WS] ❌ Could not acquire mutex for actuator update");
    }
  }

  else if (msgType == "initial_actuator_states") {
    if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(500)) == pdTRUE) {
      JsonArray arr = doc["data"].as<JsonArray>();
      Serial.printf("[WS] Setting initial states for %d actuators\n", arr.size());
      
      for (JsonObject obj : arr) {
        String name = obj["name"].as<String>();
        bool active = obj["status"].as<String>() == "active";
        
        bool found = false;
        for (int i = 0; i < numRelays; i++) {
          if (name == relays[i].name) {
            digitalWrite(relays[i].pin, active ? LOW : HIGH); // Relays are active LOW
            relays[i].isActive = active;
            Serial.printf("[RELAY] Initial: %s → %s (Pin %d)\n", relays[i].name, active ? "ON" : "OFF", relays[i].pin);
            found = true;
            break;
          }
        }
        
        if (!found) {
          Serial.printf("[WS] ❌ Initial relay not found: %s\n", name.c_str());
        }
      }
      
      xSemaphoreGive(webMutex);
    } else {
      Serial.println("[WS] ❌ Could not acquire mutex for initial states");
    }
  }

  else if (msgType == "pong") {
    Serial.println("[WS] 🏓 Received pong response");
  }

  else {
    Serial.printf("[WS] ❓ Unknown message type: %s\n", msgType.c_str());
  }
}