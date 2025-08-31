// —— include libraries ——
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>

// —— pins & relays ——
#define CHILLER_PIN        13
#define FAN_PIN            16
#define PUMP_PIN            4
#define SAMPLE_PUMP_PIN    21
#define NUTRIENT_A_PIN     14
#define NUTRIENT_B_PIN     18
#define NUTRIENT_C_PIN     19
#define PH_DOWN_PIN        22
#define PH_UP_PIN          23

struct RelayConfig {
  int pin;
  const char* name;
  bool isActive;
};
RelayConfig relays[] = {
  { CHILLER_PIN,    "Chiller",         false },
  { FAN_PIN,        "Fan",             false },
  { PUMP_PIN,       "Irrigation Pump", false },
  { SAMPLE_PUMP_PIN,"Sensor Pump",     false },
  { NUTRIENT_A_PIN, "Fertilizer Pump A", false },
  { NUTRIENT_B_PIN, "Fertilizer Pump B", false },
  { NUTRIENT_C_PIN, "Fertilizer Pump C", false },
  { PH_DOWN_PIN,    "pH Down Pump",    false },
  { PH_UP_PIN,      "pH Up Pump",      false }
};
const int numRelays = sizeof(relays) / sizeof(relays[0]);

// —— captive-portal & config ——
const byte DNS_PORT = 53;
const char* AP_SSID  = "ESP32_Actuator_Config";
const char* AP_PASS  = "12345678";

WebServer   server(80);
DNSServer   dns;
Preferences prefs;

String cfgSSID, cfgPass;
String cfgWSHost;
uint16_t cfgWSPort = 0;
String cfgWSPath;

WebSocketsClient webSocket;
bool isWsConnected = false;
unsigned long lastReconnect = 0;
const unsigned long RECONNECT_INTERVAL = 5000;

bool prevWiFiConnected = false;

// — forward declares —
void startSoftAP();
void handleRoot();
void tryConnectSTA();
void setupWebSocket();
void webSocketEvent(WStype_t type, uint8_t* payload, size_t length);
void handleWSMessage(uint8_t* payload, size_t length);
void shutdownRelays();

void setup() {
  Serial.begin(115200);
  delay(500);

  for (int i = 0; i < numRelays; i++) {
    pinMode(relays[i].pin, OUTPUT);
    digitalWrite(relays[i].pin, HIGH);
    relays[i].isActive = false;
  }

  prefs.begin("cfg", true);
    cfgSSID   = prefs.getString("ssid", "");
    cfgPass   = prefs.getString("pass", "");
    cfgWSHost = prefs.getString("ws_host", "");
    cfgWSPort = prefs.getUInt(  "ws_port", 0);
    cfgWSPath = prefs.getString("ws_path", "/");
  prefs.end();

  startSoftAP();

  if (cfgSSID.length() && cfgPass.length()) {
    tryConnectSTA();
  }
  prevWiFiConnected = (WiFi.status() == WL_CONNECTED);
}

void loop() {
  dns.processNextRequest();
  server.handleClient();

  bool currentConnected = (WiFi.status() == WL_CONNECTED);
  if (currentConnected != prevWiFiConnected) {
    if (!currentConnected && prevWiFiConnected) {
      Serial.println("WiFi lost – shutting down all relays.");
      shutdownRelays();
    }
    prevWiFiConnected = currentConnected;
  }

  if (currentConnected) {
    webSocket.loop();
    if (!isWsConnected && millis() - lastReconnect > RECONNECT_INTERVAL) {
      lastReconnect = millis();
      Serial.println("Reconnecting WebSocket...");
      setupWebSocket();
    }
  }
}

void startSoftAP() {
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASS);
  dns.start(DNS_PORT, "*", WiFi.softAPIP());
  Serial.printf("AP '%s' started. IP=%s\n", 
                AP_SSID, WiFi.softAPIP().toString().c_str());

  server.on("/", HTTP_GET, handleRoot);
  server.on("/", HTTP_POST, handleRoot);
  server.begin();
}

void shutdownRelays() {
  for (int i = 0; i < numRelays; i++) {
    digitalWrite(relays[i].pin, HIGH);
    relays[i].isActive = false;
  }
}

void handleRoot() {
  if (server.method() == HTTP_POST) {
    if (server.hasArg("ssid") && server.hasArg("pass") &&
        server.hasArg("ws_host") && server.hasArg("ws_port")) {
      prefs.begin("cfg", false);
        prefs.putString("ssid",    server.arg("ssid"));
        prefs.putString("pass",    server.arg("pass"));
        prefs.putString("ws_host", server.arg("ws_host"));
        prefs.putUInt(  "ws_port", server.arg("ws_port").toInt());
        prefs.putString("ws_path", server.arg("ws_path"));
      prefs.end();

      server.send(200, "text/html",
        "<h3>Saved! Rebooting...</h3><script>setTimeout(()=>location.reload(),1500);</script>");
      delay(1500);
      ESP.restart();
      return;
    }
    server.send(400, "text/plain", "Missing fields");
    return;
  }

  String html = "<!DOCTYPE html><html><head><meta charset='utf-8'>"
                "<title>ESP32 Dashboard</title>"
                "<style>body{font-family:Arial;padding:20px;max-width:480px;margin:auto;}h2{margin-top:30px;}input,button{width:100%;padding:8px;margin:6px 0;}</style>"
                "</head><body>";

  html += "<h2>Network & WebSocket</h2><p>WiFi: " +
           String(WiFi.status()==WL_CONNECTED?"✅ Connected":"❌ Disconnected") + "</p>"
          "<p>WebSocket: " +
           String(isWsConnected?"✅ Connected":"❌ Disconnected") + "</p>";

  html += "<h2>Actuator Status</h2><ul>";
  for (int i = 0; i < numRelays; i++) {
    html += "<li>" + String(relays[i].name) + ": " + (relays[i].isActive?"🟢 ON":"⚪️ OFF") + "</li>";
  }
  html += "</ul>";

  html += "<h2>Configure WiFi & WebSocket</h2>"
          "<form method='POST' action='/'>"
            "<label>SSID</label><input name='ssid' required value='" + cfgSSID + "'>"
            "<label>Password</label><input name='pass' type='password' required value='" + cfgPass + "'>"
            "<label>WS Host</label><input name='ws_host' required value='" + cfgWSHost + "'>"
            "<label>WS Port</label><input name='ws_port' required value='" + String(cfgWSPort) + "'>"
            "<label>WS Path</label><input name='ws_path' value='" + cfgWSPath + "'>"
            "<button type='submit'>Save & Reboot</button>"
          "</form></body></html>";
  server.send(200, "text/html", html);
}

void tryConnectSTA() {
  Serial.printf("Connecting to '%s'...", cfgSSID.c_str());
  WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());
  unsigned long start = millis();
  while (millis() - start < 8000) {
    if (WiFi.status() == WL_CONNECTED) break;
    delay(500); Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n✔ Connected! STA IP=%s\n", WiFi.localIP().toString().c_str());
    setupWebSocket();
  } else {
    Serial.println("\n✘ STA failed, keeping AP active");
  }
}

void setupWebSocket() {
  prefs.begin("cfg", true);
    cfgWSHost = prefs.getString("ws_host", "");
    cfgWSPort = prefs.getUInt(  "ws_port", 0);
    cfgWSPath = prefs.getString("ws_path", "/");
  prefs.end();
  if (!cfgWSHost.length() || !cfgWSPort) return;

  webSocket.begin(cfgWSHost.c_str(), cfgWSPort, cfgWSPath.c_str());
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(RECONNECT_INTERVAL);
  webSocket.enableHeartbeat(15000, 3000, 2);

  Serial.printf("WebSocket → %s:%u%s\n", cfgWSHost.c_str(), cfgWSPort, cfgWSPath.c_str());
}

void webSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_CONNECTED:
      isWsConnected = true;
      Serial.println("WS Connected");
      {
        DynamicJsonDocument doc(256);
        doc["type"] = "device_connect";
        auto d = doc.createNestedObject("data");
        d["deviceType"] = "ESP32";
        d["deviceName"] = "ESP32_Controller";
        String msg; serializeJson(doc, msg);
        webSocket.sendTXT(msg);
      }

      // 🔄 Request actuator states from server
      {
        DynamicJsonDocument request(128);
        request["type"] = "get_actuator_states";
        String out;
        serializeJson(request, out);
        webSocket.sendTXT(out);
      }
      break;

    case WStype_DISCONNECTED:
      isWsConnected = false;
      Serial.println("WS Disconnected");
      break;

    case WStype_TEXT:
      handleWSMessage(payload, length);
      break;

    default:
      break;
  }
}

void handleWSMessage(uint8_t* payload, size_t length) {
  DynamicJsonDocument doc(2048);
  if (deserializeJson(doc, payload, length)) return;

  String msgType = doc["type"].as<String>();

  if (msgType == "actuator_update") {
    String name = doc["data"]["name"].as<String>();
    bool turnOn = (doc["data"]["status"].as<String>() == "active");
    for (int i = 0; i < numRelays; i++) {
      if (name == relays[i].name) {
        digitalWrite(relays[i].pin, turnOn ? LOW : HIGH);
        relays[i].isActive = turnOn;
        Serial.printf("%s → %s\n", relays[i].name, turnOn ? "ON" : "OFF");
      }
    }
  }

  else if (msgType == "initial_actuator_states") {
    JsonArray arr = doc["data"].as<JsonArray>();
    for (JsonObject obj : arr) {
      String name = obj["name"].as<String>();
      bool active = obj["status"].as<String>() == "active";
      for (int i = 0; i < numRelays; i++) {
        if (name == relays[i].name) {
          digitalWrite(relays[i].pin, active ? LOW : HIGH);
          relays[i].isActive = active;
          Serial.printf("Initial: %s → %s\n", relays[i].name, active ? "ON" : "OFF");
        }
      }
    }
  }
}
