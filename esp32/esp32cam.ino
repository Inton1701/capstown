#include <WiFi.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include "esp_camera.h"

// Camera Pin Config for ESP32-CAM (AI-Thinker)
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

const byte DNS_PORT = 53;
const char* AP_SSID = "ESP32CAM_Config";
const char* AP_PASS = "12345678";

Preferences prefs;
DNSServer dnsServer;
AsyncWebServer server(80);

String cfgSSID, cfgPass;
bool cameraReady = false;
unsigned long frameCount = 0;
unsigned long lastFrameTime = 0;
float currentFPS = 0;

// Performance monitoring
unsigned long lastPerformanceUpdate = 0;
const unsigned long performanceInterval = 5000; // Update every 5 seconds

// Mutex for thread safety
SemaphoreHandle_t webMutex;

void startCamera();
void startWebServer();

void setup() {
  Serial.begin(115200);
  Serial.setDebugOutput(true);

  // Create mutex for thread safety
  webMutex = xSemaphoreCreateMutex();

  // Load Wi-Fi credentials
  prefs.begin("wifi", true);
  cfgSSID = prefs.getString("ssid", "");
  cfgPass = prefs.getString("pass", "");
  prefs.end();

  // Start AP + STA
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASS);
  IPAddress myIP = WiFi.softAPIP();
  dnsServer.start(DNS_PORT, "*", myIP);
  Serial.println("Access Point Started:");
  Serial.println("  SSID: " + String(AP_SSID));
  Serial.println("  IP: " + myIP.toString());

  startCamera();
  startWebServer();

  if (!cfgSSID.isEmpty() && !cfgPass.isEmpty()) {
    Serial.println("Connecting to Wi-Fi: " + cfgSSID);
    WiFi.begin(cfgSSID.c_str(), cfgPass.c_str());
    if (WiFi.waitForConnectResult() == WL_CONNECTED) {
      Serial.println("Connected! IP: " + WiFi.localIP().toString());
    } else {
      Serial.println("Wi-Fi connection failed. Staying in AP mode.");
    }
  }
}

void loop() {
  dnsServer.processNextRequest();
  
  // Update performance metrics
  if (millis() - lastPerformanceUpdate > performanceInterval) {
    if (frameCount > 0 && lastFrameTime > 0) {
      currentFPS = frameCount * 1000.0 / performanceInterval;
      frameCount = 0;
    }
    lastPerformanceUpdate = millis();
  }
  
  delay(10); // Small delay to prevent watchdog issues
}

void startCamera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_LATEST; // Always get the latest frame

  // Optimized settings for better streaming performance
  if(psramFound()) {
    config.frame_size = FRAMESIZE_SVGA; // 800x600 - good balance
    config.jpeg_quality = 10; // Lower = better quality but larger files
    config.fb_count = 3; // Triple buffering for smoother streaming
    config.fb_location = CAMERA_FB_IN_PSRAM;
  } else {
    config.frame_size = FRAMESIZE_VGA; // 640x480
    config.jpeg_quality = 12;
    config.fb_count = 2;
    config.fb_location = CAMERA_FB_IN_DRAM;
  }

  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("❌ Camera init failed!");
    cameraReady = false;
  } else {
    Serial.println("✅ Camera initialized.");
    cameraReady = true;
    
    // Optimize camera settings for streaming performance
    sensor_t * s = esp_camera_sensor_get();
    if (s) {
      s->set_brightness(s, 0);     // -2 to 2
      s->set_contrast(s, 0);       // -2 to 2
      s->set_saturation(s, 0);     // -2 to 2
      s->set_special_effect(s, 0); // 0 to 6
      s->set_whitebal(s, 1);       // 0 = disable , 1 = enable
      s->set_awb_gain(s, 1);       // 0 = disable , 1 = enable
      s->set_wb_mode(s, 0);        // 0 to 4
      s->set_exposure_ctrl(s, 1);  // 0 = disable , 1 = enable
      s->set_aec2(s, 0);           // 0 = disable , 1 = enable
      s->set_ae_level(s, 0);       // -2 to 2
      s->set_aec_value(s, 300);    // 0 to 1200
      s->set_gain_ctrl(s, 1);      // 0 = disable , 1 = enable
      s->set_agc_gain(s, 0);       // 0 to 30
      s->set_gainceiling(s, (gainceiling_t)0);  // 0 to 6
      s->set_bpc(s, 0);            // 0 = disable , 1 = enable
      s->set_wpc(s, 1);            // 0 = disable , 1 = enable
      s->set_raw_gma(s, 1);        // 0 = disable , 1 = enable
      s->set_lenc(s, 1);           // 0 = disable , 1 = enable
      s->set_hmirror(s, 0);        // 0 = disable , 1 = enable
      s->set_vflip(s, 0);          // 0 = disable , 1 = enable
      s->set_dcw(s, 1);            // 0 = disable , 1 = enable
      s->set_colorbar(s, 0);       // 0 = disable , 1 = enable
    }
  }
}

// JSON API function for camera status
String getCameraStatusJson() {
  if (xSemaphoreTake(webMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    StaticJsonDocument<512> doc;
    
    // Camera status
    doc["camera"]["ready"] = cameraReady;
    doc["camera"]["fps"] = currentFPS;
    doc["camera"]["frame_count"] = frameCount;
    doc["camera"]["resolution"] = psramFound() ? "SVGA (800x600)" : "VGA (640x480)";
    doc["camera"]["jpeg_quality"] = psramFound() ? 10 : 12;
    doc["camera"]["fb_count"] = psramFound() ? 3 : 2;
    
    // System status
    doc["system"]["wifi_rssi"] = WiFi.RSSI();
    doc["system"]["free_heap"] = ESP.getFreeHeap();
    doc["system"]["largest_free_block"] = ESP.getMaxAllocHeap();
    doc["system"]["uptime"] = millis() / 60000; // minutes
    doc["system"]["ap_clients"] = WiFi.softAPgetStationNum();
    doc["system"]["wifi_connected"] = WiFi.status() == WL_CONNECTED;
    doc["system"]["psram_found"] = psramFound();
    doc["system"]["psram_size"] = ESP.getPsramSize();
    doc["system"]["psram_free"] = ESP.getFreePsram();
    
    // Configuration
    doc["config"]["ssid"] = cfgSSID;
    doc["config"]["ap_ssid"] = String(AP_SSID);
    doc["config"]["ap_ip"] = WiFi.softAPIP().toString();
    if (WiFi.status() == WL_CONNECTED) {
      doc["config"]["sta_ip"] = WiFi.localIP().toString();
    }
    
    String jsonString;
    serializeJson(doc, jsonString);
    
    xSemaphoreGive(webMutex);
    return jsonString;
  }
  return "{}";
}

// Build modern HTML page similar to async_air_temp
// ...existing code...

// Build modern HTML page similar to async_air_temp
String buildMainHTML() {
  String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32-CAM Monitor</title>"
                "<meta name='viewport' content='width=device-width, initial-scale=1'>"
                "<style>"
                "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:10px;background:#f5f5f5;margin:0;}"
                "h1,h2{color:#333;margin-top:20px;}"
                "input,button{width:100%;padding:10px;margin:5px 0;box-sizing:border-box;border:1px solid #ddd;border-radius:5px;}"
                "button{background:#4CAF50;color:white;border:none;cursor:pointer;font-weight:bold;}"
                "button:hover{background:#45a049;}"
                "button.danger{background:#f44336;}"
                "button.danger:hover{background:#d32f2f;}"
                "button.secondary{background:#2196f3;}"
                "button.secondary:hover{background:#1976d2;}"
                ".card{background:white;padding:15px;margin:10px 0;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);}"
                ".status{background:#e3f2fd;border-left:4px solid #2196f3;}"
                ".ok{background:#e8f5e8;border-left:4px solid #4caf50;}"
                ".error{background:#ffebee;border-left:4px solid #f44336;}"
                ".warning{background:#fff3e0;border-left:4px solid #ff9800;}"
                ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px;}"
                ".value{font-size:1.2em;font-weight:bold;color:#2c5282;}"
                ".small{font-size:0.9em;color:#666;}"
                ".stream-container{text-align:center;margin:20px 0;position:relative;}"
                "#stream{max-width:100%;height:auto;border:2px solid #ddd;border-radius:8px;background:#000;display:block;margin:0 auto;}"
                ".stream-overlay{position:absolute;top:10px;left:10px;background:rgba(0,0,0,0.7);color:white;padding:5px 10px;border-radius:5px;font-size:12px;}"
                ".controls{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin:20px 0;}"
                ".controls button{flex:1;min-width:150px;}"
                ".loading{text-align:center;padding:40px;color:#666;background:#f0f0f0;border:2px dashed #ddd;border-radius:8px;}"
                "@media (max-width:600px){body{padding:5px;}.grid{grid-template-columns:1fr;}.controls{flex-direction:column;}}"
                "</style></head><body>";

  html += "<h1>📹 ESP32-CAM Monitor</h1>";
  html += "<div id='status-panel'></div>";
  
  // Always show stream panel immediately
  html += "<h2>📹 Live Stream</h2>";
  html += "<div class=\"card\">";
  html += "<div class=\"stream-container\">";
  html += "<div id=\"stream-loading\" class=\"loading\">📡 Connecting to camera stream...</div>";
  html += "<img src=\"\" id=\"stream\" style=\"display:none;\" alt=\"Live Stream\">";
  html += "<div class=\"stream-overlay\" id=\"stream-overlay\" style=\"display:none;\">Live • 0 FPS</div>";
  html += "</div>";
  html += "<div class=\"controls\">";
  html += "<button class=\"secondary\" onclick=\"refreshStream()\">🔄 Refresh Stream</button>";
  html += "<button onclick=\"captureImage()\">📸 Capture Photo</button>";
  html += "<button class=\"danger\" onclick=\"restartCamera()\">🔄 Restart Camera</button>";
  html += "</div>";
  html += "<div id=\"stream-status\" class=\"small\">Stream Status: Initializing...</div>";
  html += "</div>";
  
  html += "<div id='config-form'></div>";

  html += "<script>"
          "let lastUpdate = 0;"
          "let currentData = {};"
          "let streamStarted = false;"
          "let streamRetryCount = 0;"
          "let maxRetries = 5;"
          
          "function initializeStream(){"
          "  const stream = document.getElementById('stream');"
          "  const loading = document.getElementById('stream-loading');"
          "  const overlay = document.getElementById('stream-overlay');"
          "  "
          "  stream.onload = function(){"
          "    loading.style.display = 'none';"
          "    stream.style.display = 'block';"
          "    overlay.style.display = 'block';"
          "    updateStreamStatus('✅ Active');"
          "    streamRetryCount = 0;"
          "  };"
          "  "
          "  stream.onerror = function(){"
          "    stream.style.display = 'none';"
          "    overlay.style.display = 'none';"
          "    if(streamRetryCount < maxRetries){"
          "      streamRetryCount++;"
          "      loading.innerHTML = '⚠️ Stream error, retrying... (' + streamRetryCount + '/' + maxRetries + ')';"
          "      loading.style.display = 'block';"
          "      updateStreamStatus('🔄 Retrying...');"
          "      setTimeout(() => {"
          "        stream.src = '/stream?' + new Date().getTime();"
          "      }, 2000);"
          "    } else {"
          "      loading.innerHTML = '❌ Stream unavailable. Camera may not be ready.';"
          "      loading.style.display = 'block';"
          "      updateStreamStatus('❌ Failed');"
          "    }"
          "  };"
          "  "
          "  // Start the stream"
          "  stream.src = '/stream?' + new Date().getTime();"
          "}"
          
          "function updateStatus(){"
          "  fetch('/api/status')"
          "    .then(r => r.json())"
          "    .then(data => {"
          "      currentData = data;"
          "      document.getElementById('status-panel').innerHTML = buildStatusHTML(data);"
          "      "
          "      // Update stream overlay with FPS"
          "      const overlay = document.getElementById('stream-overlay');"
          "      if(overlay && data.camera.ready){"
          "        overlay.textContent = 'Live • ' + data.camera.fps.toFixed(1) + ' FPS';"
          "      }"
          "      "
          "      // Start stream if camera is ready and not started yet"
          "      if(!streamStarted && data.camera.ready){"
          "        initializeStream();"
          "        streamStarted = true;"
          "      }"
          "      "
          "      if(lastUpdate === 0){"
          "        document.getElementById('config-form').innerHTML = buildConfigHTML(data);"
          "        lastUpdate = 1;"
          "      }"
          "    })"
          "    .catch(e => {"
          "      console.error('Status update failed:', e);"
          "      updateStreamStatus('⚠️ Connection lost');"
          "    });"
          "}"

          "function buildStatusHTML(data){"
          "  let html = '<h2>📊 System Status</h2><div class=\"grid\">';"
          
          "  let cameraClass = data.camera.ready ? 'ok' : 'error';"
          "  html += '<div class=\"card ' + cameraClass + '\">';"
          "  html += '<strong>📹 Camera Status</strong><br>';"
          "  html += 'Status: ' + (data.camera.ready ? '✅ Ready' : '❌ Error') + '<br>';"
          "  html += 'FPS: <span class=\"value\">' + data.camera.fps.toFixed(1) + '</span><br>';"
          "  html += 'Resolution: ' + data.camera.resolution + '<br>';"
          "  html += 'Quality: ' + data.camera.jpeg_quality + '/63 (lower=better)<br>';"
          "  html += 'Frame Buffers: ' + data.camera.fb_count;"
          "  html += '</div>';"

          "  html += '<div class=\"card status\">';"
          "  html += '<strong>📡 Network Status</strong><br>';"
          "  html += 'WiFi: ' + (data.system.wifi_connected ? '✅ Connected (' + data.system.wifi_rssi + ' dBm)' : '❌ Disconnected') + '<br>';"
          "  html += 'AP Clients: ' + data.system.ap_clients + '<br>';"
          "  html += 'AP IP: ' + data.config.ap_ip + '<br>';"
          "  if(data.config.sta_ip) html += 'STA IP: ' + data.config.sta_ip + '<br>';"
          "  html += 'Uptime: ' + data.system.uptime + ' min';"
          "  html += '</div>';"

          "  let memClass = data.system.free_heap < 50000 ? 'warning' : 'ok';"
          "  html += '<div class=\"card ' + memClass + '\">';"
          "  html += '<strong>🧠 Memory Status</strong><br>';"
          "  html += 'Free Heap: <span class=\"value\">' + Math.round(data.system.free_heap/1024) + ' KB</span><br>';"
          "  html += 'Largest Block: ' + Math.round(data.system.largest_free_block/1024) + ' KB<br>';"
          "  if(data.system.psram_found){"
          "    html += 'PSRAM: <span class=\"value\">' + Math.round(data.system.psram_free/1024) + ' KB</span> free<br>';"
          "    html += 'Total PSRAM: ' + Math.round(data.system.psram_size/1024) + ' KB';"
          "  } else {"
          "    html += 'PSRAM: ❌ Not found';"
          "  }"
          "  html += '</div>';"

          "  html += '</div>';"
          "  return html;"
          "}"

          "function buildConfigHTML(data){"
          "  let html = '<h2>⚙️ Configure Wi-Fi</h2>';"
          "  html += '<div class=\"card\">';"
          "  html += '<form method=\"POST\" action=\"/config\">';"
          "  html += '<label><strong>WiFi SSID:</strong></label>';"
          "  html += '<input name=\"ssid\" required placeholder=\"Enter WiFi network name\" value=\"' + (data.config.ssid || '') + '\">';"
          "  html += '<label><strong>WiFi Password:</strong></label>';"
          "  html += '<input name=\"pass\" type=\"password\" required placeholder=\"Enter WiFi password\">';"
          "  html += '<button type=\"submit\">💾 Save Configuration & Reboot</button>';"
          "  html += '</form></div>';"
          "  return html;"
          "}"

          "function updateStreamStatus(status){"
          "  const statusElement = document.getElementById('stream-status');"
          "  if(statusElement){"
          "    statusElement.textContent = 'Stream Status: ' + status;"
          "  }"
          "}"

          "function captureImage(){"
          "  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');"
          "  const link = document.createElement('a');"
          "  link.href = '/capture';"
          "  link.download = 'esp32cam_' + timestamp + '.jpg';"
          "  link.click();"
          "}"

          "function refreshStream(){"
          "  const stream = document.getElementById('stream');"
          "  const loading = document.getElementById('stream-loading');"
          "  const overlay = document.getElementById('stream-overlay');"
          "  "
          "  if(stream){"
          "    stream.style.display = 'none';"
          "    overlay.style.display = 'none';"
          "    loading.style.display = 'block';"
          "    loading.innerHTML = '🔄 Refreshing stream...';"
          "    streamRetryCount = 0;"
          "    updateStreamStatus('🔄 Refreshing...');"
          "    stream.src = '/stream?' + new Date().getTime();"
          "  }"
          "}"

          "function restartCamera(){"
          "  if(confirm('Restart the camera? This will interrupt the stream.')){"
          "    fetch('/restart')"
          "      .then(() => {"
          "        updateStreamStatus('🔄 Camera restarting...');"
          "        setTimeout(() => location.reload(), 3000);"
          "      })"
          "      .catch(e => {"
          "        console.error('Restart failed:', e);"
          "        updateStreamStatus('❌ Restart failed');"
          "      });"
          "  }"
          "}"

          "// Initialize on page load"
          "updateStatus();"
          "setInterval(updateStatus, 3000);" // Update every 3 seconds
          "</script></body></html>";

  return html;
}

// ...existing code...
void startWebServer() {
  // Main page with modern UI
  server.on("/", HTTP_GET, [](AsyncWebServerRequest *request) {
    request->send(200, "text/html", buildMainHTML());
  });

  // API endpoint for real-time status
  server.on("/api/status", HTTP_GET, [](AsyncWebServerRequest *request) {
    String json = getCameraStatusJson();
    request->send(200, "application/json", json);
  });

  // Save Wi-Fi credentials
  server.on("/config", HTTP_POST, [](AsyncWebServerRequest *request) {
    if (request->hasParam("ssid", true) && request->hasParam("pass", true)) {
      String ssid = request->getParam("ssid", true)->value();
      String pass = request->getParam("pass", true)->value();

      prefs.begin("wifi", false);
      prefs.putString("ssid", ssid);
      prefs.putString("pass", pass);
      prefs.end();

      request->send(200, "text/html", "<h3>Configuration saved! Rebooting...</h3>");
      delay(1000);
      ESP.restart();
    } else {
      request->send(400, "text/plain", "Missing parameters");
    }
  });

  // Single image capture
  server.on("/capture", HTTP_GET, [](AsyncWebServerRequest *request) {
    if (!cameraReady) {
      request->send(500, "text/plain", "Camera not ready");
      return;
    }
    
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) {
      request->send(500, "text/plain", "Camera capture failed");
      return;
    }
    
    AsyncWebServerResponse *response = request->beginResponse_P(200, "image/jpeg", fb->buf, fb->len);
    response->addHeader("Content-Disposition", "inline; filename=esp32cam_capture.jpg");
    response->addHeader("Access-Control-Allow-Origin", "*");
    response->addHeader("Cache-Control", "no-cache");
    request->send(response);
    esp_camera_fb_return(fb);
  });

  // Optimized MJPEG Stream endpoint
  server.on("/stream", HTTP_GET, [](AsyncWebServerRequest *request) {
    if (!cameraReady) {
      request->send(500, "text/plain", "Camera not ready");
      return;
    }

    AsyncWebServerResponse *response = request->beginChunkedResponse(
      "multipart/x-mixed-replace; boundary=frame", 
      [](uint8_t *buffer, size_t maxLen, size_t index) -> size_t {
        
        camera_fb_t *fb = esp_camera_fb_get();
        if (!fb) {
          return 0; // No frame available
        }
        
        frameCount++;
        lastFrameTime = millis();
        
        size_t len = 0;
        
        // Build MJPEG boundary headers
        len = snprintf((char*)buffer, maxLen, 
          "\r\n--frame\r\n"
          "Content-Type: image/jpeg\r\n"
          "Content-Length: %u\r\n"
          "X-Timestamp: %lu\r\n\r\n", 
          fb->len, millis());
        
        // Copy image data if there's enough space
        if (len + fb->len <= maxLen) {
          memcpy(buffer + len, fb->buf, fb->len);
          len += fb->len;
        } else {
          len = 0; // Buffer too small, skip this frame
        }
        
        esp_camera_fb_return(fb);
        
        // Minimal delay for frame rate control (~20-25 FPS)
        delay(40);
        
        return len;
      }
    );
    
    response->addHeader("Access-Control-Allow-Origin", "*");
    response->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    response->addHeader("Pragma", "no-cache");
    response->addHeader("Expires", "0");
    request->send(response);
  });

  // Restart endpoint
  server.on("/restart", HTTP_GET, [](AsyncWebServerRequest *request) {
    request->send(200, "text/plain", "ESP32-CAM is restarting...");
    delay(1000);
    ESP.restart();
  });

  // Handle 404 - redirect to main page for captive portal
  server.onNotFound([](AsyncWebServerRequest *request) {
    request->redirect("/");
  });

  server.begin();
  Serial.println("🌐 Modern web server started");
  Serial.println("📷 Live stream: /stream");
  Serial.println("📸 Capture: /capture");
  Serial.println("📊 API status: /api/status");
}