#include <WiFi.h>
#include <WebServer.h>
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
#define TRIG_PIN       5    // Ultrasonic trigger
#define ECHO_PIN      18    // Ultrasonic echo
#define ONE_WIRE_BUS  16    // DS18B20 data

// ----- AP CONFIG -----
const char* AP_SSID = "ESP32_Sensor_Module_Config";
const char* AP_PASS = "12345678";
const byte DNS_PORT = 53;

// ----- SERVER OBJECTS -----
WebServer server(80);
DNSServer  dns;
Preferences prefs;

// ----- SAVED SETTINGS -----
String cfgSSID, cfgPass;
String cfgAPI;
int    cfgPort;

// ----- SENSOR OBJECTS -----
OneWire         oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);
Adafruit_ADS1115 ads;

// ----- CALIBRATION & CONSTS -----
float calibration_value = 21.50;    // pH midpoint
#define TEMP_COEFF  0.02
#define ADS_VREF    5.0

// ─── SENSOR READ FUNCTIONS ────────────────────────────────────────────
// DS18B20 Water Temp
float readWaterTemperature() {
  sensors.requestTemperatures();
  return sensors.getTempCByIndex(0);
}

// EC reading (using same polynomial), from ADS1115 channel A1
float readEC(float waterTemp) {
  int raw = ads.readADC_SingleEnded(1);
  float volt = raw * (6.144 / 32767.0);
  float coef = 1.0 + TEMP_COEFF * (waterTemp - 25.0);
  float compV = volt / coef;
  float ec = (133.42 * pow(compV,3)
            - 255.86 * pow(compV,2)
            + 857.39 * compV) * 0.5;
  return max(ec, 0.0f);
}

// pH from ADS1115 channel A0 (noise‑reduced)
float readPH() {
  int buf[10], t;
  unsigned long sum = 0;
  for(int i=0;i<10;i++){ 
    buf[i] = ads.readADC_SingleEnded(0);
    delay(30);
  }
  // sort
  for(int i=0;i<9;i++) {
    for(int j=i+1;j<10;j++) {
      if(buf[i]>buf[j]) {
        t = buf[i];
        buf[i] = buf[j];
        buf[j] = t;
      }
    }
  }
  for(int i=2;i<8;i++) sum += buf[i];
  float v = sum * ADS_VREF / 32767.0 / 6.0;
  return -5.70 * v + calibration_value;
}

// Ultrasonic water‑level (cm)
float readWaterLevel() {
  digitalWrite(TRIG_PIN, LOW);  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(15);
  digitalWrite(TRIG_PIN, LOW);
  long d = pulseIn(ECHO_PIN, HIGH);
  return (d/2.0)/29.1;
}

// ─── AP + CAPTIVE PORTAL ──────────────────────────────────────────────
void startSoftAP() {
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASS);
  dns.start(DNS_PORT, "*", WiFi.softAPIP());

  server.on("/", HTTP_GET,  handleRoot);
  server.on("/", HTTP_POST, handleSave);
  server.begin();

  Serial.printf("AP Mode → SSID:%s PASS:%s IP:%s\n",
    AP_SSID, AP_PASS, WiFi.softAPIP().toString().c_str());
}

// Serve web UI
void handleRoot() {
  float wt  = readWaterTemperature();
  float ec  = readEC(wt);
  float ph  = readPH();
  float lvl = readWaterLevel();

  String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32 Config</title>"
                "<style>body{font-family:Arial;padding:10px;}input,button{width:100%;padding:6px;}h2{margin-top:20px;}</style></head><body>";
  html += "<h2>Live Sensor Readings</h2>";
  html += "<p>Water Temp: " + String(wt) + " &deg;C</p>";
  html += "<p>EC:         " + String(ec) + " μS/cm</p>";
  html += "<p>pH Level:   " + String(ph) + "</p>";
  html += "<p>Water Level:" + String(lvl)+ " cm</p>";

  html += "<h2>Configure Wi‑Fi & API</h2>"
          "<form method='POST' action='/'>"
          "<label>SSID:</label><input name='ssid' required value='" + cfgSSID + "'><br>"
          "<label>Password:</label><input name='pass' type='password' required value='" + cfgPass + "'><br>"
          "<label>API URL:</label><input name='api' required value='" + cfgAPI + "'><br>"
          "<label>Port:</label><input name='port' required value='" + String(cfgPort) + "'><br>"
          "<button type='submit'>Save & Reboot</button>"
          "</form></body></html>";

  server.send(200, "text/html", html);
}

// Handle form submit
void handleSave() {
  if (server.hasArg("ssid") && server.hasArg("pass")
   && server.hasArg("api")  && server.hasArg("port")) {
    prefs.begin("config", false);
      prefs.putString("ssid", server.arg("ssid"));
      prefs.putString("pass", server.arg("pass"));
      prefs.putString("api",  server.arg("api"));
      prefs.putInt   ("port", server.arg("port").toInt());
    prefs.end();

    server.send(200, "text/html", "<h3>Saved! Rebooting...</h3>"
                                 "<script>setTimeout(()=>location.reload(),1500);</script>");
    delay(1500);
    ESP.restart();
  } else {
    server.send(400, "text/plain", "Missing fields");
  }
}

// ─── WIFI STA + HTTP POST ─────────────────────────────────────────────
void tryConnectSTA() {
  if (cfgSSID.isEmpty()) return;
  Serial.printf("Joining Wi‑Fi '%s' …\n", cfgSSID.c_str());
  WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());
  unsigned long t0 = millis();
  while (millis() - t0 < 10000) {
    if (WiFi.status() == WL_CONNECTED) break;
    delay(500); Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n✔ Connected STA IP=%s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("\n✘ STA failed");
  }
}

void sendReadings() {
  if (WiFi.status() != WL_CONNECTED) return;

  float wt  = readWaterTemperature();
  float ec  = readEC(wt);
  float ph  = readPH();
  float lvl = readWaterLevel();

  StaticJsonDocument<256> doc;
  JsonObject rd = doc.createNestedObject("readings");
  rd["waterTemp"] = wt;
  rd["ec"]        = ec;
  rd["ph"]        = ph;
  rd["level"]     = lvl;

  String payload;
  serializeJson(doc, payload);

  HTTPClient http;
  String url;
  if (cfgAPI.indexOf(":") > -1) {
    url = String("http://") + cfgAPI + "/api/readings";
  } else {
    url = String("http://") + cfgAPI + ":" + cfgPort + "/api/readings";
  }
  http.begin(url);
  http.addHeader("Content-Type","application/json");
  int code = http.POST(payload);
  Serial.printf("POST> %s → %d\n", url.c_str(), code);
  http.end();
}

// ─── SETUP & LOOP ────────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(200);

  // Load saved config
  prefs.begin("config", true);
  cfgSSID = prefs.getString("ssid","");
  cfgPass = prefs.getString("pass","");
  cfgAPI  = prefs.getString("api", "");
  cfgPort = prefs.getInt("port", 0);
  prefs.end();

  // Init sensors
  sensors.begin();
  if (!ads.begin()) { Serial.println("ADS1115 init fail"); while(1); }
  ads.setGain(GAIN_TWOTHIRDS);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  // Start AP + portal, then STA
  startSoftAP();
  tryConnectSTA();
}

unsigned long lastSend = 0;
void loop() {
  dns.processNextRequest();
  server.handleClient();

  if (millis() - lastSend > 10000) {
    sendReadings();
    lastSend = millis();
  }
}
