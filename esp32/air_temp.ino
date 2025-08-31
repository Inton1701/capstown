#include <WiFi.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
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

// --- Captive Portal Constants ---
const byte DNS_PORT = 53;
const char* AP_SSID = "ESP32_Air_&_Humidity_Setup";
const char* AP_PASS = "12345678";
WebServer server(80);
DNSServer dns;
Preferences prefs;

// --- Runtime Config ---
String cfgSSID, cfgPass;
String cfgBaseURL, cfgAPIPath;
bool wifiConnected = false;

// ─── Forward Declarations ───
void handleRoot();
void handleConfig();
void sendAirData(float t1, float h1, float t2, float h2);
String formatSensor(float temp, float hum);

void setup() {
  Serial.begin(115200);
  delay(100);

  lcd.init(); lcd.backlight();
  dht1.begin(); dht2.begin();

  prefs.begin("cfg", true);
  cfgSSID    = prefs.getString("ssid", "");
  cfgPass    = prefs.getString("pass", "");
  cfgBaseURL = prefs.getString("baseURL", "");
  cfgAPIPath = prefs.getString("apiPath", "/api/readings/air");
  prefs.end();

  // Always run AP+STA so portal stays available
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASS);
  dns.start(DNS_PORT, "*", WiFi.softAPIP());
  server.on("/", HTTP_GET, handleRoot);
  server.on("/config", HTTP_POST, handleConfig);
  server.onNotFound(handleRoot);
  server.begin();
  Serial.print("AP started: "); Serial.print(AP_SSID);
  Serial.print(" IP="); Serial.println(WiFi.softAPIP());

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
  } else Serial.println("No Wi‑Fi creds");
}

void loop() {
  dns.processNextRequest(); server.handleClient();

  float t1 = dht1.readTemperature(), h1 = dht1.readHumidity();
  float t2 = dht2.readTemperature(), h2 = dht2.readHumidity();

  lcd.clear();
  lcd.setCursor(0,0); lcd.print("S1:" + formatSensor(t1,h1));
  lcd.setCursor(0,1); lcd.print("S2:" + formatSensor(t2,h2));

  if (wifiConnected && WiFi.status()==WL_CONNECTED) sendAirData(t1,h1,t2,h2);
  delay(2000);
}

String formatSensor(float temp, float hum) {
  String s;
  s = !isnan(temp)?"T:"+String(temp,1)+"C ":"T:ERR ";
  s += !isnan(hum)?"H:"+String(hum,0)+"%":"H:ERR";
  return s;
}

void sendAirData(float t1, float h1, float t2, float h2) {
  // compute average or fallback
  float tAve; int countT=0;
  if (!isnan(t1)) { tAve = t1; countT++; }
  if (!isnan(t2)) { tAve = countT ? (tAve + t2) / 2.0 : t2; countT++; }
  if (!countT) tAve = -999;

  float hAve; int countH=0;
  if (!isnan(h1)) { hAve = h1; countH++; }
  if (!isnan(h2)) { hAve = countH ? (hAve + h2) / 2.0 : h2; countH++; }
  if (!countH) hAve = -999;

  // Prepare endpoint URL; ensure protocol
  String endpoint = cfgBaseURL;
  if (!endpoint.startsWith("http://") && !endpoint.startsWith("https://")) {
    endpoint = String("http://") + endpoint;
  }
  // Append API path
  endpoint += cfgAPIPath;

  // Create simple JSON with top-level airTemp and humidity
  StaticJsonDocument<128> doc;
  doc["airTemp"] = tAve;
  doc["humidity"] = hAve;

  String payload; serializeJson(doc, payload);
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
}

void handleRoot() {
  String h = R"rawliteral(<html><body><form method='POST' action='/config'>
<label>SSID<input name='ssid'></label><br>
<label>Pass<input name='pass'></label><br>
<label>BaseURL<input name='baseURL'></label><br>
<label>API Path<input name='apiPath'></label><br>
<button>Save</button></form></body></html>)rawliteral";
  server.send(200,"text/html",h);
}

void handleConfig() {
  if(server.hasArg("ssid")) {
    prefs.begin("cfg",false);
    prefs.putString("ssid",server.arg("ssid"));
    prefs.putString("pass",server.arg("pass"));
    prefs.putString("baseURL",server.arg("baseURL"));
    prefs.putString("apiPath",server.arg("apiPath"));
    prefs.end();
  }
  server.send(200,"text/html","<h3>Saved, rebooting</h3>"); delay(500);
  ESP.restart();
}
