import { z } from "zod";
import { cadSlug } from "./cad-generator";

/**
 * AETHERON OS · Gerador de firmware (Divisão 3)
 *
 * Gera um projeto PlatformIO (ESP32, framework Arduino, C++) a partir de uma especificação
 * declarativa. A segurança é estrutural, não opcional — todo firmware gerado inclui:
 *   - Parada de emergência por hardware: interrupção (ISR em IRAM) que corta os pinos de
 *     enable dos drivers escrevendo direto nos registradores de GPIO, com trava (latch) que
 *     só é liberada por comando explícito com o botão já restaurado; também é verificada por
 *     polling a cada ciclo (redundância caso uma borda seja perdida). Contato NC por padrão:
 *     fio rompido = parada.
 *   - Dead-man de comunicação: sem comando dentro do timeout, todas as saídas vão ao estado seguro.
 *   - Malha redundante: Wi-Fi primário/backup (WiFiMulti) e broker MQTT primário/backup com
 *     failover, reconexão não bloqueante com backoff exponencial + jitter, LWT "offline" retido.
 *   - Watchdog de tarefa (esp_task_wdt) compatível com Arduino-ESP32 2.x e 3.x.
 *   - Telemetria periódica em JSON e motivo do último estado seguro.
 */

const gpio = z.number().int().min(0).max(48);
const ident = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, "use snake_case curto (a-z, 0-9, _)");

export const firmwareSpecSchema = z
  .object({
    name: z.string().min(1).max(60),
    board: z.enum(["esp32dev", "esp32-s3-devkitc-1"]).default("esp32dev"),
    topicRoot: z
      .string()
      .regex(/^[a-z0-9_/-]{1,60}$/)
      .optional(),
    telemetryIntervalMs: z.number().int().min(100).max(60_000).default(1000),
    commandTimeoutMs: z.number().int().min(200).max(30_000).default(1500),
    watchdogTimeoutS: z.number().int().min(2).max(60).default(8),
    estop: z.object({
      pin: gpio,
      /** NC (normally closed to GND) is fail-safe: a broken wire also stops the machine. */
      contact: z.enum(["NC", "NO"]).default("NC"),
      debounceMs: z.number().int().min(1).max(500).default(30),
    }),
    outputs: z
      .array(
        z.object({
          name: ident,
          pin: gpio,
          kind: z.enum(["pwm", "digital"]),
          /** Level written in the safe state (0 = LOW, 1 = HIGH). */
          safeLevel: z.union([z.literal(0), z.literal(1)]).default(0),
          /** Driver enable pins cut directly by the E-stop ISR (must be digital). */
          estopCut: z.boolean().default(false),
        }),
      )
      .min(1)
      .max(16),
    sensors: z
      .array(z.object({ name: ident, pin: gpio, kind: z.enum(["analog", "digital"]) }))
      .max(16)
      .default([]),
  })
  .superRefine((spec, ctx) => {
    const pins = [spec.estop.pin, ...spec.outputs.map((o) => o.pin), ...spec.sensors.map((s) => s.pin)];
    const duplicate = pins.find((p, i) => pins.indexOf(p) !== i);
    if (duplicate !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `GPIO ${duplicate} usado mais de uma vez`, path: ["outputs"] });
    spec.outputs.forEach((o, i) => {
      if (o.estopCut && o.kind !== "digital") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "estopCut exige saída digital (pino de enable do driver)", path: ["outputs", i, "estopCut"] });
      }
      // GPIO 34–39 are input-only on the classic ESP32.
      if (spec.board === "esp32dev" && o.pin >= 34 && o.pin <= 39) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `GPIO ${o.pin} é somente entrada no ESP32`, path: ["outputs", i, "pin"] });
      }
    });
    if (!spec.outputs.some((o) => o.estopCut)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "defina ao menos uma saída com estopCut (enable do driver)", path: ["outputs"] });
    }
    if (spec.board === "esp32dev" && spec.estop.pin >= 34 && spec.estop.pin <= 39) {
      // Input-only pins have no internal pull-up: the NC loop would float.
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "use um GPIO com pull-up interno para a parada de emergência", path: ["estop", "pin"] });
    }
  });

export type FirmwareSpec = z.infer<typeof firmwareSpecSchema>;

export const FIRMWARE_SPEC_JSON_SCHEMA = {
  type: "object" as const,
  properties: {
    name: { type: "string" },
    board: { type: "string", enum: ["esp32dev", "esp32-s3-devkitc-1"] },
    topicRoot: { type: "string", description: "Raiz dos tópicos MQTT, ex.: aetheron/rover-r1" },
    telemetryIntervalMs: { type: "number" },
    commandTimeoutMs: { type: "number", description: "Dead-man: sem comando nesse tempo → estado seguro" },
    watchdogTimeoutS: { type: "number" },
    estop: {
      type: "object",
      properties: { pin: { type: "number" }, contact: { type: "string", enum: ["NC", "NO"] }, debounceMs: { type: "number" } },
      required: ["pin"],
    },
    outputs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          pin: { type: "number" },
          kind: { type: "string", enum: ["pwm", "digital"] },
          safeLevel: { type: "number", enum: [0, 1] },
          estopCut: { type: "boolean", description: "Pino de enable cortado pela interrupção de emergência" },
        },
        required: ["name", "pin", "kind"],
      },
    },
    sensors: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, pin: { type: "number" }, kind: { type: "string", enum: ["analog", "digital"] } },
        required: ["name", "pin", "kind"],
      },
    },
  },
  required: ["name", "estop", "outputs"],
};

// ── Generated sources ──────────────────────────────────────────────

function configHeader(spec: FirmwareSpec, slug: string): string {
  const topicRoot = spec.topicRoot ?? `aetheron/${slug}`;
  const outputs = spec.outputs
    .map((o) => `  {"${o.name}", ${o.pin}, ${o.kind === "pwm" ? "true " : "false"}, ${o.safeLevel}, ${o.estopCut ? "true " : "false"}},`)
    .join("\n");
  const sensors =
    spec.sensors.length > 0
      ? spec.sensors.map((s) => `  {"${s.name}", ${s.pin}, ${s.kind === "analog" ? "true " : "false"}},`).join("\n")
      : `  {"_none", 0, false},  // placeholder: C++ forbids zero-length arrays`;

  return `// ${spec.name} — configuração gerada pelo AETHERON OS (não edite à mão; regenere pela especificação)
#pragma once
#include <Arduino.h>

#define DEVICE_NAME            "${slug}"
#define MQTT_TOPIC_ROOT        "${topicRoot}"
#define TELEMETRY_INTERVAL_MS  ${spec.telemetryIntervalMs}UL
#define COMMAND_TIMEOUT_MS     ${spec.commandTimeoutMs}UL
#define WATCHDOG_TIMEOUT_S     ${spec.watchdogTimeoutS}
#define ESTOP_PIN              ${spec.estop.pin}
#define ESTOP_CONTACT_NC       ${spec.estop.contact === "NC" ? 1 : 0}
#define ESTOP_DEBOUNCE_MS      ${spec.estop.debounceMs}UL
#define PWM_FREQ_HZ            20000
#define PWM_RESOLUTION_BITS    8
#define PWM_MAX                ((1 << PWM_RESOLUTION_BITS) - 1)

struct OutputDef {
  const char* name;
  uint8_t pin;
  bool pwm;
  uint8_t safeLevel;
  bool estopCut;  // driver enable pin, cut directly by the E-stop ISR
};

struct SensorDef {
  const char* name;
  uint8_t pin;
  bool analog;
};

static const OutputDef OUTPUTS[] = {
${outputs}
};
static const uint8_t OUTPUT_COUNT = sizeof(OUTPUTS) / sizeof(OUTPUTS[0]);

static const SensorDef SENSORS[] = {
${sensors}
};
static const uint8_t SENSOR_COUNT = ${spec.sensors.length};
`;
}

const SECRETS_EXAMPLE = `// Copie para include/secrets.h e preencha. secrets.h NUNCA deve ir para o controle de versão.
#pragma once

#define WIFI_SSID_PRIMARY   "rede-principal"
#define WIFI_PASS_PRIMARY   "senha-principal"
#define WIFI_SSID_BACKUP    "rede-reserva"
#define WIFI_PASS_BACKUP    "senha-reserva"

#define MQTT_HOST_PRIMARY   "broker1.exemplo.com"
#define MQTT_PORT_PRIMARY   1883
#define MQTT_HOST_BACKUP    "broker2.exemplo.com"
#define MQTT_PORT_BACKUP    1883
#define MQTT_USER           "dispositivo"
#define MQTT_PASS           "senha-mqtt"
`;

const MAIN_CPP = String.raw`// Firmware gerado pelo AETHERON OS — ESP32 · Arduino · PlatformIO
// Camadas de segurança: E-stop por hardware (ISR + polling), dead-man de comunicação,
// Wi-Fi/MQTT redundantes com failover, watchdog de tarefa e estado seguro na inicialização.

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include <PubSubClient.h>
#include <esp_task_wdt.h>
#include <esp_arduino_version.h>
#include "soc/gpio_struct.h"

#include "config.h"
#include "secrets.h"

// ─────────────────────────── Estado ───────────────────────────

enum class SafeReason : uint8_t { BOOT, ESTOP_HARDWARE, ESTOP_REMOTE, COMMS_TIMEOUT, LINK_LOST };

static const char* reasonName(SafeReason r) {
  switch (r) {
    case SafeReason::BOOT: return "boot";
    case SafeReason::ESTOP_HARDWARE: return "estop_hardware";
    case SafeReason::ESTOP_REMOTE: return "estop_remoto";
    case SafeReason::COMMS_TIMEOUT: return "timeout_comandos";
    case SafeReason::LINK_LOST: return "link_perdido";
  }
  return "desconhecido";
}

// Written by the ISR, read by the loop.
static volatile bool g_estopTripped = false;
// Register masks for the ISR (computed once in setup, kept in DRAM).
static volatile uint32_t g_cutLow0 = 0, g_cutHigh0 = 0, g_cutLow1 = 0, g_cutHigh1 = 0;

static bool g_estopLatched = true;   // start latched: actuators stay safe until explicitly armed
static bool g_outputsActive = false;
static SafeReason g_lastSafeReason = SafeReason::BOOT;
static uint32_t g_lastCommandMs = 0;
static uint32_t g_lastTelemetryMs = 0;
static int16_t g_outputValue[OUTPUT_COUNT];

static WiFiMulti g_wifi;
static WiFiClient g_net;
static PubSubClient g_mqtt(g_net);
static uint8_t g_brokerIndex = 0;      // 0 = primário, 1 = backup
static uint8_t g_brokerFailures = 0;
static uint32_t g_nextWifiAttemptMs = 0;
static uint32_t g_nextMqttAttemptMs = 0;
static uint32_t g_wifiBackoffMs = 500;
static uint32_t g_mqttBackoffMs = 500;
static const uint32_t BACKOFF_MAX_MS = 30000;

static char g_topic[96];
static char g_buf[512];

static const char* topic(const char* suffix) {
  snprintf(g_topic, sizeof(g_topic), "%s/%s", MQTT_TOPIC_ROOT, suffix);
  return g_topic;
}

// ───────────────────── Parada de emergência ─────────────────────

static bool estopInputActive() {
  const int level = digitalRead(ESTOP_PIN);
#if ESTOP_CONTACT_NC
  return level == HIGH;  // NC to GND: pressed or broken wire → pull-up wins → HIGH
#else
  return level == LOW;   // NO to GND: pressed → LOW
#endif
}

// ISR: no allocation, no Serial, no flash access — only GPIO register writes.
static void IRAM_ATTR onEmergencyStop() {
  GPIO.out_w1tc = g_cutLow0;
  GPIO.out_w1ts = g_cutHigh0;
  GPIO.out1_w1tc.val = g_cutLow1;
  GPIO.out1_w1ts.val = g_cutHigh1;
  g_estopTripped = true;
}

static void writeOutput(uint8_t i, int16_t value) {
  const OutputDef& o = OUTPUTS[i];
  g_outputValue[i] = value;
  if (o.pwm) {
    const uint32_t duty = constrain(value, 0, PWM_MAX);
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcWrite(o.pin, duty);
#else
    ledcWrite(i, duty);
#endif
  } else {
    digitalWrite(o.pin, value ? HIGH : LOW);
  }
}

static void publishState();

static void enterSafeState(SafeReason reason) {
  for (uint8_t i = 0; i < OUTPUT_COUNT; i++) {
    const OutputDef& o = OUTPUTS[i];
    writeOutput(i, o.pwm ? 0 : o.safeLevel);
  }
  if (g_outputsActive || reason != g_lastSafeReason) {
    Serial.printf("[SAFE] estado seguro: %s\n", reasonName(reason));
  }
  g_outputsActive = false;
  g_lastSafeReason = reason;
  publishState();
}

static void tripEstop(SafeReason reason) {
  onEmergencyStop();  // same register path as the hardware interrupt
  g_estopLatched = true;
  enterSafeState(reason);
}

// ───────────────────────── Comandos MQTT ─────────────────────────
//   <root>/cmd/estop          "1"            → parada remota (trava)
//   <root>/cmd/reset          qualquer       → destrava, se o botão estiver restaurado
//   <root>/cmd/out/<nome>     inteiro        → valor da saída (PWM 0..PWM_MAX ou 0/1)
//   <root>/cmd/ping           qualquer       → mantém o dead-man vivo sem mudar saídas

static void onMessage(char* rawTopic, uint8_t* payload, unsigned int length) {
  char value[32];
  const unsigned int n = length < sizeof(value) - 1 ? length : sizeof(value) - 1;
  memcpy(value, payload, n);
  value[n] = '\0';

  const size_t rootLen = strlen(MQTT_TOPIC_ROOT);
  if (strncmp(rawTopic, MQTT_TOPIC_ROOT, rootLen) != 0) return;
  const char* sub = rawTopic + rootLen;
  g_lastCommandMs = millis();

  if (strcmp(sub, "/cmd/estop") == 0) {
    tripEstop(SafeReason::ESTOP_REMOTE);
    return;
  }
  if (strcmp(sub, "/cmd/reset") == 0) {
    if (estopInputActive()) {
      Serial.println("[ESTOP] reset recusado: botão ainda acionado");
    } else {
      g_estopTripped = false;
      g_estopLatched = false;
      Serial.println("[ESTOP] destravado por comando");
    }
    publishState();
    return;
  }
  if (strcmp(sub, "/cmd/ping") == 0) return;

  static const char OUT_PREFIX[] = "/cmd/out/";
  if (strncmp(sub, OUT_PREFIX, sizeof(OUT_PREFIX) - 1) == 0) {
    if (g_estopLatched) return;  // latched: ignore actuation until reset
    const char* name = sub + sizeof(OUT_PREFIX) - 1;
    for (uint8_t i = 0; i < OUTPUT_COUNT; i++) {
      if (strcmp(OUTPUTS[i].name, name) == 0) {
        // Enable pins return to their active level only through an explicit command.
        writeOutput(i, (int16_t)atoi(value));
        g_outputsActive = true;
        return;
      }
    }
  }
}

// ───────────────────── Malha de comunicação ─────────────────────

static uint32_t nextBackoff(uint32_t current) {
  const uint32_t doubled = current * 2 > BACKOFF_MAX_MS ? BACKOFF_MAX_MS : current * 2;
  return doubled + (uint32_t)random(0, 250);  // jitter avoids reconnect storms across a fleet
}

static void configureBroker() {
  if (g_brokerIndex == 0) {
    g_mqtt.setServer(MQTT_HOST_PRIMARY, MQTT_PORT_PRIMARY);
  } else {
    g_mqtt.setServer(MQTT_HOST_BACKUP, MQTT_PORT_BACKUP);
  }
}

static void serviceWifi(uint32_t now) {
  if (WiFi.status() == WL_CONNECTED) {
    g_wifiBackoffMs = 500;
    return;
  }
  if ((int32_t)(now - g_nextWifiAttemptMs) < 0) return;
  // WiFiMulti picks the strongest known AP (primary or backup); bounded wait keeps the loop alive.
  if (g_wifi.run(1500) == WL_CONNECTED) {
    Serial.printf("[NET] Wi-Fi conectado: %s (%s)\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
    g_wifiBackoffMs = 500;
  } else {
    g_wifiBackoffMs = nextBackoff(g_wifiBackoffMs);
    g_nextWifiAttemptMs = now + g_wifiBackoffMs;
  }
}

static void serviceMqtt(uint32_t now) {
  if (WiFi.status() != WL_CONNECTED) return;
  if (g_mqtt.connected()) {
    g_mqtt.loop();
    return;
  }
  if ((int32_t)(now - g_nextMqttAttemptMs) < 0) return;

  configureBroker();
  char clientId[48];
  snprintf(clientId, sizeof(clientId), "%s-%04X", DEVICE_NAME, (unsigned)(ESP.getEfuseMac() & 0xFFFF));
  // Last Will: the broker publishes "offline" (retained) if this device drops silently.
  if (g_mqtt.connect(clientId, MQTT_USER, MQTT_PASS, topic("status"), 1, true, "offline")) {
    Serial.printf("[NET] MQTT conectado ao broker %s\n", g_brokerIndex == 0 ? "primário" : "backup");
    g_mqtt.publish(topic("status"), "online", true);
    snprintf(g_buf, sizeof(g_buf), "%s/cmd/#", MQTT_TOPIC_ROOT);
    g_mqtt.subscribe(g_buf, 1);
    g_mqttBackoffMs = 500;
    g_brokerFailures = 0;
    g_lastCommandMs = now;  // fresh link: restart the dead-man window
    publishState();
  } else {
    // Fail over to the other broker after repeated failures.
    if (++g_brokerFailures >= 3) {
      g_brokerIndex ^= 1;
      g_brokerFailures = 0;
      Serial.printf("[NET] failover para broker %s\n", g_brokerIndex == 0 ? "primário" : "backup");
    }
    g_mqttBackoffMs = nextBackoff(g_mqttBackoffMs);
    g_nextMqttAttemptMs = now + g_mqttBackoffMs;
  }
}

// ─────────────────────────── Telemetria ───────────────────────────

static void publishState() {
  if (!g_mqtt.connected()) return;
  int len = snprintf(g_buf, sizeof(g_buf), "{\"device\":\"%s\",\"uptime_ms\":%lu,\"estop\":%s,\"safe_reason\":\"%s\",\"rssi\":%d,\"broker\":\"%s\",\"outputs\":{",
                     DEVICE_NAME, (unsigned long)millis(), g_estopLatched ? "true" : "false", reasonName(g_lastSafeReason), WiFi.RSSI(),
                     g_brokerIndex == 0 ? "primary" : "backup");
  for (uint8_t i = 0; i < OUTPUT_COUNT && len < (int)sizeof(g_buf) - 64; i++) {
    len += snprintf(g_buf + len, sizeof(g_buf) - len, "%s\"%s\":%d", i ? "," : "", OUTPUTS[i].name, g_outputValue[i]);
  }
  len += snprintf(g_buf + len, sizeof(g_buf) - len, "},\"sensors\":{");
  for (uint8_t i = 0; i < SENSOR_COUNT && len < (int)sizeof(g_buf) - 48; i++) {
    const SensorDef& s = SENSORS[i];
    const int value = s.analog ? analogRead(s.pin) : digitalRead(s.pin);
    len += snprintf(g_buf + len, sizeof(g_buf) - len, "%s\"%s\":%d", i ? "," : "", s.name, value);
  }
  snprintf(g_buf + len, sizeof(g_buf) - len, "}}");
  g_mqtt.publish(topic("telemetry"), g_buf, false);
}

// ───────────────────────────── Setup ─────────────────────────────

static void setupWatchdog() {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  const esp_task_wdt_config_t cfg = {
      .timeout_ms = WATCHDOG_TIMEOUT_S * 1000,
      .idle_core_mask = 0,
      .trigger_panic = true,
  };
  // The core usually initialises the TWDT already; reconfigure it, or initialise if it is off.
  if (esp_task_wdt_reconfigure(&cfg) != ESP_OK) esp_task_wdt_init(&cfg);
#else
  // ESP-IDF 4.x: calling init again updates the timeout of an already running TWDT.
  esp_task_wdt_init(WATCHDOG_TIMEOUT_S, true);
#endif
  esp_task_wdt_add(NULL);  // watch the loop task
}

void setup() {
  // 1) Outputs to the safe level before anything else (boot glitches must not move actuators).
  for (uint8_t i = 0; i < OUTPUT_COUNT; i++) {
    const OutputDef& o = OUTPUTS[i];
    if (o.pwm) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
      ledcAttach(o.pin, PWM_FREQ_HZ, PWM_RESOLUTION_BITS);
#else
      ledcSetup(i, PWM_FREQ_HZ, PWM_RESOLUTION_BITS);
      ledcAttachPin(o.pin, i);
#endif
    } else {
      pinMode(o.pin, OUTPUT);
    }
    writeOutput(i, o.pwm ? 0 : o.safeLevel);

    // 2) Precompute the register masks the E-stop ISR writes.
    if (o.estopCut) {
      const uint32_t bit = 1UL << (o.pin % 32);
      if (o.pin < 32) {
        if (o.safeLevel) g_cutHigh0 |= bit; else g_cutLow0 |= bit;
      } else {
        if (o.safeLevel) g_cutHigh1 |= bit; else g_cutLow1 |= bit;
      }
    }
  }

  Serial.begin(115200);
  Serial.printf("\n[BOOT] %s — firmware AETHERON\n", DEVICE_NAME);

  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const SensorDef& s = SENSORS[i];
    bool pullUp = !s.analog;  // digital inputs (buttons, bumpers) must not float
#if CONFIG_IDF_TARGET_ESP32
    if (s.pin >= 34 && s.pin <= 39) pullUp = false;  // input-only pins have no internal pull-up
#endif
    pinMode(s.pin, pullUp ? INPUT_PULLUP : INPUT);
  }

  // 3) Hardware emergency stop.
  pinMode(ESTOP_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(ESTOP_PIN), onEmergencyStop, ESTOP_CONTACT_NC ? RISING : FALLING);

  // 4) Redundant network mesh.
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  g_wifi.addAP(WIFI_SSID_PRIMARY, WIFI_PASS_PRIMARY);
  g_wifi.addAP(WIFI_SSID_BACKUP, WIFI_PASS_BACKUP);
  g_mqtt.setCallback(onMessage);
  g_mqtt.setBufferSize(sizeof(g_buf));
  g_mqtt.setKeepAlive(10);
  g_mqtt.setSocketTimeout(2);

  setupWatchdog();
  enterSafeState(SafeReason::BOOT);
}

// ───────────────────────────── Loop ─────────────────────────────

void loop() {
  esp_task_wdt_reset();
  const uint32_t now = millis();

  // Hardware E-stop: latched from the ISR, and re-checked by polling (debounced) as a redundant path.
  static uint32_t estopSince = 0;
  if (estopInputActive()) {
    if (estopSince == 0) estopSince = now;
    if (now - estopSince >= ESTOP_DEBOUNCE_MS) g_estopTripped = true;
  } else {
    estopSince = 0;
  }
  if (g_estopTripped && (!g_estopLatched || g_outputsActive)) {
    tripEstop(SafeReason::ESTOP_HARDWARE);
  }

  serviceWifi(now);
  serviceMqtt(now);

  // Dead-man: actuators may only stay active while commands keep arriving over a live link.
  if (g_outputsActive) {
    if (!g_mqtt.connected()) {
      enterSafeState(SafeReason::LINK_LOST);
    } else if (now - g_lastCommandMs > COMMAND_TIMEOUT_MS) {
      enterSafeState(SafeReason::COMMS_TIMEOUT);
    }
  }

  if (now - g_lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    g_lastTelemetryMs = now;
    publishState();
  }

  delay(5);
}
`;

function platformioIni(spec: FirmwareSpec): string {
  return `; ${spec.name} — gerado pelo AETHERON OS
[env:${spec.board}]
platform = espressif32
board = ${spec.board}
framework = arduino
monitor_speed = 115200
lib_deps =
    knolleary/PubSubClient@^2.8
build_flags =
    -DCORE_DEBUG_LEVEL=1
`;
}

function readme(spec: FirmwareSpec, slug: string): string {
  const topicRoot = spec.topicRoot ?? `aetheron/${slug}`;
  return `# Firmware · ${spec.name}

ESP32 (${spec.board}) · Arduino · PlatformIO — gerado pelo AETHERON OS.

## Compilar e gravar

1. Copie \`include/secrets.example.h\` para \`include/secrets.h\` e preencha Wi-Fi/MQTT (primário e backup).
2. \`pio run -t upload && pio device monitor\`

## Camadas de segurança

| Camada | Comportamento |
| --- | --- |
| Parada de emergência (GPIO ${spec.estop.pin}, contato ${spec.estop.contact}) | Interrupção em IRAM corta os pinos de enable (${spec.outputs.filter((o) => o.estopCut).map((o) => `${o.name}/GPIO ${o.pin}`).join(", ")}) direto nos registradores; trava até \`${topicRoot}/cmd/reset\` com o botão restaurado. Também verificada por polling (debounce ${spec.estop.debounceMs} ms). |
| Fio rompido | Com contato NC, um fio cortado equivale a apertar o botão. |
| Dead-man de comunicação | Sem comando em ${spec.commandTimeoutMs} ms (ou link MQTT caído), todas as saídas vão ao estado seguro. |
| Inicialização | Saídas no nível seguro antes de qualquer outra coisa; o sistema começa travado. |
| Rede redundante | Wi-Fi primário/backup (WiFiMulti); broker MQTT primário/backup com failover após 3 falhas; backoff exponencial com jitter; LWT \`offline\` retido. |
| Watchdog | ${spec.watchdogTimeoutS} s na tarefa do loop (reinicia o ESP32 se travar). |

> A parada de emergência em firmware **complementa** — não substitui — um corte físico de energia dos motores (relé/contator em série com o botão) exigido por normas de segurança de máquinas.

## Tópicos MQTT

- \`${topicRoot}/status\` — \`online\` / \`offline\` (retido, LWT)
- \`${topicRoot}/telemetry\` — JSON a cada ${spec.telemetryIntervalMs} ms
- \`${topicRoot}/cmd/out/<saida>\` — valor (PWM 0–255 ou 0/1): ${spec.outputs.map((o) => `\`${o.name}\``).join(", ")}
- \`${topicRoot}/cmd/ping\` — mantém o dead-man vivo
- \`${topicRoot}/cmd/estop\` · \`${topicRoot}/cmd/reset\`

## Sensores

${spec.sensors.length > 0 ? spec.sensors.map((s) => `- ${s.name}: GPIO ${s.pin} (${s.kind === "analog" ? "analógico" : "digital, pull-up interno — ativo em LOW"})`).join("\n") : "- nenhum"}
`;
}

export function firmwareFilesFromSpec(spec: FirmwareSpec): { path: string; content: string }[] {
  const slug = cadSlug(spec.name);
  const base = `firmware/${slug}`;
  return [
    { path: `${base}/platformio.ini`, content: platformioIni(spec) },
    { path: `${base}/src/main.cpp`, content: MAIN_CPP },
    { path: `${base}/include/config.h`, content: configHeader(spec, slug) },
    { path: `${base}/include/secrets.example.h`, content: SECRETS_EXAMPLE },
    { path: `${base}/.gitignore`, content: "include/secrets.h\n.pio/\n" },
    { path: `${base}/README.md`, content: readme(spec, slug) },
  ];
}
