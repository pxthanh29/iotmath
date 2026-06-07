#include <WiFi.h>
#include <ESPAsyncWebServer.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include "I2Cdev.h"
#include "MPU6050_6Axis_MotionApps20.h"

// ===== WIFI =====
const char* WIFI_SSID = "Ngoc Nhi t1 ";
const char* WIFI_PASSWORD = "1234567890";

// ===== SERVER =====
AsyncWebServer server(80);
AsyncEventSource events("/events");

// ===== MPU =====
MPU6050 mpu;
bool dmpReady = false;
uint8_t fifoBuffer[64];
Quaternion q;

// ===== RTOS =====
QueueHandle_t dataQueue;
SemaphoreHandle_t i2cMutex;
EventGroupHandle_t systemEvent;

// EVENT BIT
#define WIFI_READY (1 << 0)
#define MPU_READY  (1 << 1)

// ===== DATA =====
typedef struct {
  float w, x, y, z;
} QuaternionData;

// =======================
// TASK: MPU (REAL-TIME)
// =======================
void taskMPU(void *pvParameters) {

  TickType_t lastWakeTime = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(50); // 50ms

  // đợi hệ thống sẵn sàng
  xEventGroupWaitBits(systemEvent, WIFI_READY | MPU_READY, false, true, portMAX_DELAY);

  while (1) {

    if (xSemaphoreTake(i2cMutex, portMAX_DELAY)) {

      if (mpu.dmpGetCurrentFIFOPacket(fifoBuffer)) {

        mpu.dmpGetQuaternion(&q, fifoBuffer);

        QuaternionData data = {q.w, q.x, q.y, q.z};

        // gửi queue + kiểm tra overflow
        if (xQueueSend(dataQueue, &data, 0) != pdPASS) {
          // queue full → bỏ data cũ (tránh nghẽn)
          QuaternionData dummy;
          xQueueReceive(dataQueue, &dummy, 0);
          xQueueSend(dataQueue, &data, 0);
        }
      }

      xSemaphoreGive(i2cMutex);
    }

    // REAL-TIME chuẩn
    vTaskDelayUntil(&lastWakeTime, period);
  }
}

// =======================
// TASK: SEND WEB
// =======================
void taskSend(void *pvParameters) {

  QuaternionData data;

  // chỉ cần đợi WiFi
  xEventGroupWaitBits(systemEvent, WIFI_READY, false, true, portMAX_DELAY);

  while (1) {

    if (xQueueReceive(dataQueue, &data, portMAX_DELAY)) {

      JsonDocument doc;
      doc["w"] = data.w;
      doc["x"] = data.x;
      doc["y"] = data.y;
      doc["z"] = data.z;

      char buffer[128];
      serializeJson(doc, buffer);

      events.send(buffer, "data", millis());
    }
  }
}

// =======================
// SETUP
// =======================
void setup() {
  Serial.begin(115200);

  // ===== RTOS INIT =====
  dataQueue = xQueueCreate(10, sizeof(QuaternionData));
  i2cMutex = xSemaphoreCreateMutex();
  systemEvent = xEventGroupCreate();

  // ===== WIFI =====
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print(".");
  }

  Serial.println("\nWiFi connected");
  Serial.println(WiFi.localIP());

  xEventGroupSetBits(systemEvent, WIFI_READY);

  // ===== FS =====
  if (!LittleFS.begin(true)) {
    Serial.println("LittleFS error");
    return;
  }

  // ===== SERVER =====
  server.serveStatic("/", LittleFS, "/").setDefaultFile("index.html");

  events.onConnect([](AsyncEventSourceClient *client) {
    client->send("connected", NULL, millis(), 1000);
  });

  server.addHandler(&events);
  server.begin();

  // ===== MPU =====
  Wire.begin();
  Wire.setClock(400000);

  Serial.println("Init MPU...");
  mpu.initialize();

  if (!mpu.testConnection()) {
    Serial.println("MPU fail");
    return;
  }

  if (mpu.dmpInitialize() == 0) {

    mpu.CalibrateAccel(6);
    mpu.CalibrateGyro(6);
    mpu.setDMPEnabled(true);

    dmpReady = true;

    xEventGroupSetBits(systemEvent, MPU_READY);

    Serial.println("MPU ready!");
  } else {
    Serial.println("DMP fail");
  }

  // ===== CREATE TASK =====

  // Task MPU → Core 0 (sensor)
  xTaskCreatePinnedToCore(
    taskMPU,
    "MPU Task",
    4096,
    NULL,
    4,
    NULL,
    0
  );

  // Task Send → Core 1 (network)
  xTaskCreatePinnedToCore(
    taskSend,
    "Send Task",
    4096,
    NULL,
    2,
    NULL,
    1
  );
}

// ===== LOOP =====
void loop() {}