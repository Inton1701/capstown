// ESP32 SMS Manager for Hydroponic System with SIM900A
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <WebServer.h>

// WiFi credentials
const char* ssid = "HESOYAM";
const char* password = "dikoalam";

// Server configuration
const char* serverURL = "http://192.168.1.8:5000/api";

// SIM900A configuration
#define SIM900_TX 17
#define SIM900_RX 16

HardwareSerial sim900(2); // ESP32 UART2

// Global variables
String serverToken = "";
bool simInitialized = false;
unsigned long lastStatusUpdate = 0;
const unsigned long STATUS_UPDATE_INTERVAL = 60000; // 1 minute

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

WebServer server(80);

String deviceId;
unsigned long lastFetch = 0;
const unsigned long FETCH_INTERVAL = 10000; // fetch every 10s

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

void setup() {
  Serial.begin(115200);
  sim900.begin(9600, SERIAL_8N1, SIM900_RX, SIM900_TX);

  Serial.println("ESP32 SMS Manager Starting...");

  // Initialize WiFi
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(1000);
    Serial.println("Connecting to WiFi...");
  }
  Serial.println("WiFi connected!");
  Serial.print("IP address: ");
  Serial.println(WiFi.localIP());

  // Initialize SIM900A
  initializeSIM900A();

  // Setup web server endpoints
  setupWebServer();

  // build a unique device ID (e.g. MAC-based)
  deviceId = "ESP32_" + WiFi.macAddress();

  Serial.println("ESP32 SMS Manager Ready!");
}

void loop() {
  // Handle web server
  server.handleClient();

  // periodically pull new SMS from server
  if (millis() - lastFetch >= FETCH_INTERVAL) {
    fetchPendingMessages();
    lastFetch = millis();
  }

  // Process message queue
  processMessageQueue();

  // Check for incoming SMS
  checkIncomingSMS();

  // Update SIM status periodically
  if (millis() - lastStatusUpdate > STATUS_UPDATE_INTERVAL) {
    updateSimStatus();
    lastStatusUpdate = millis();
  }

  delay(1000);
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

// Add function to handle direct SMS format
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
      
      // REMOVED: No longer sending immediate test response here
      // The server will handle sending the appropriate response
      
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

// Add function to test SMS reception capability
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
  sendSMS("+639127602337", "Hydroponic System Online! SIM900A ready. Text menu options: 1=Sensors, 2=Actuators, 3=Rules, 4=Plant status. Status indicators: OPTIMAL=good, WARNING=caution, CRITICAL=urgent, ACTIVE=running, IDLE=stopped, PAUSED=waiting");
}

void setupWebServer() {
  // SMS sending endpoint
  server.on("/sms/send", HTTP_POST, []() {
    if (server.hasArg("plain")) {
      DynamicJsonDocument doc(1024);
      deserializeJson(doc, server.arg("plain"));

      String phoneNumber = doc["phoneNumber"];
      String message = doc["message"];
      String messageId = doc["messageId"];

      if (phoneNumber.length() > 0 && message.length() > 0) {
        if (addToQueue(phoneNumber, message, messageId)) {
          server.send(200, "application/json", "{\"success\":true,\"message\":\"SMS queued\"}");
        } else {
          server.send(500, "application/json", "{\"success\":false,\"message\":\"Queue full\"}");
        }
      } else {
        server.send(400, "application/json", "{\"success\":false,\"message\":\"Invalid parameters\"}");
      }
    } else {
      server.send(400, "application/json", "{\"success\":false,\"message\":\"No data received\"}");
    }
  });

  // Status endpoint
  server.on("/status", HTTP_GET, []() {
    DynamicJsonDocument doc(512);
    doc["simInitialized"] = simInitialized;
    doc["queueSize"] = queueSize;
    doc["signalStrength"] = getSignalStrength();
    doc["networkStatus"] = getNetworkStatus();
    doc["uptime"] = millis();

    String response;
    serializeJson(doc, response);
    server.send(200, "application/json", response);
  });

  server.begin();
  Serial.println("Web server started on port 80");
}

bool addToQueue(String phoneNumber, String message, String messageId) {
  if (queueSize >= MAX_QUEUE_SIZE) {
    return false;
  }

  // Store the message as-is without cleaning
  messageQueue[queueTail].phoneNumber = phoneNumber;
  messageQueue[queueTail].message = message;
  messageQueue[queueTail].messageId = messageId;
  messageQueue[queueTail].attempts = 0;
  messageQueue[queueTail].nextRetry = millis();

  queueTail = (queueTail + 1) % MAX_QUEUE_SIZE;
  queueSize++;

  Serial.println("Message added to queue: " + message.substring(0, 50) + "...");
  return true;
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

  // Use standard SMS sending for all messages (no more long message handling)
  return sendStandardSMS(phoneNumber, message);
}

// Keep only sendStandardSMS function
bool sendStandardSMS(String phoneNumber, String message) {
  // Use phone number as-is without formatting
  Serial.println("Sending SMS to: " + phoneNumber);
  Serial.println("Message length: " + String(message.length()));
  Serial.println("Message preview: " + message.substring(0, min(100, (int)message.length())));

  // Clear any pending data first
  while (sim900.available()) {
    sim900.read();
  }

  sim900.print("AT+CMGS=\"" + phoneNumber + "\"\r");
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

void sendIncomingSMSToServer(String phoneNumber, String message, String messageId) {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(String(serverURL) + "/sms/receive");
    http.addHeader("Content-Type", "application/json");

    DynamicJsonDocument doc(1024);
    doc["phoneNumber"] = phoneNumber;
    doc["message"] = message;
    doc["messageId"] = messageId;
    doc["timestamp"] = millis();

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
    http.begin(String(serverURL) + "/sms/sim-status");
    http.addHeader("Content-Type", "application/json");

    DynamicJsonDocument doc(512);
    doc["signalStrength"] = getSignalStrength();
    doc["networkStatus"] = getNetworkStatus();
    doc["timestamp"] = millis();

    String jsonString;
    serializeJson(doc, jsonString);

    int httpResponseCode = http.POST(jsonString);

    if (httpResponseCode > 0) {  // Added missing opening parenthesis
      Serial.println("SIM status updated on server");
    } else {
      Serial.println("Failed to update SIM status: " + String(httpResponseCode));
    }

    http.end();
  }
}


// new: fetch and enqueue pending messages
void fetchPendingMessages() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(String(serverURL) + "/sms/pending-messages?deviceId=" + deviceId);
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

// Add function to acknowledge message receipt
void acknowledgeMessageToServer(String messageId) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(String(serverURL) + "/sms/acknowledge");
  http.addHeader("Content-Type", "application/json");

  DynamicJsonDocument doc(256);
  doc["messageId"] = messageId;
  doc["status"] = "received";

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

// Add function to report delivery status
void reportDeliveryStatus(String messageId, String status, bool success) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(String(serverURL) + "/sms/delivery-status");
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

