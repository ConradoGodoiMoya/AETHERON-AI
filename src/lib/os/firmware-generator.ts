import { z } from "zod";
import { cadSlug } from "./cad-generator";

/**
 * AETHERON OS · Gerador de firmware e ROS 2 (Divisão 3)
 *
 * Gera, a partir de uma especificação declarativa:
 *   1. Firmware ESP32 em C++17 (PlatformIO, framework Arduino sobre FreeRTOS), orientado a eventos:
 *      - tarefas com prioridade e núcleo fixos (segurança > controle > sensores > comunicação),
 *        criadas com alocação estática (sem heap depois do boot), fila de comandos e mutex;
 *      - parada de emergência por hardware: ISR em IRAM corta os enables dos drivers direto nos
 *        registradores de GPIO e notifica a tarefa de segurança; trava (latch) até reset explícito;
 *        polling com debounce como caminho redundante; contato NC (fio rompido = parada);
 *      - malhas PID (anti-windup por integração condicional, derivada sobre a medição com filtro,
 *        saída limitada) em frequência fixa via vTaskDelayUntil;
 *      - sensores analógicos, digitais, I2C, SPI e UART com detecção de falha;
 *      - dead-man de comunicação, falha de sensor → estado seguro, watchdog por tarefa (TWDT);
 *      - Wi-Fi/MQTT redundantes com failover, backoff exponencial + jitter e LWT.
 *   2. Pacote ROS 2 (ament_python) que faz a ponte MQTT ↔ tópicos ROS para simulação,
 *      teleoperação e integração com a pilha de navegação.
 */

const gpio = z.number().int().min(0).max(48);
const ident = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, "use snake_case curto (a-z, 0-9, _)");
const byte = z.number().int().min(0).max(255);

const sensorSchema = z.object({
  name: ident,
  kind: z.enum(["analog", "digital", "i2c", "spi", "uart"]),
  /** analog/digital: GPIO; spi: chip-select; uart: RX. */
  pin: gpio.optional(),
  /** i2c: 7-bit address. */
  address: z.number().int().min(0x08).max(0x77).optional(),
  /** i2c: register to read; spi: command byte sent before reading. */
  register: byte.optional(),
  /** Bytes read (big-endian) for i2c/spi. */
  bytes: z.union([z.literal(1), z.literal(2)]).default(2),
  signed: z.boolean().default(false),
  /** uart: TX pin and baud rate. */
  txPin: gpio.optional(),
  baud: z.number().int().min(1200).max(1_000_000).default(9600),
  /** Engineering value = raw × scale + offset. */
  scale: z.number().finite().default(1),
  offset: z.number().finite().default(0),
});

const loopSchema = z.object({
  name: ident,
  /** Sensor name used as the process variable. */
  sensor: ident,
  /** PWM output name driven by the loop. */
  output: ident,
  setpoint: z.number().finite(),
  kp: z.number().finite().min(0),
  ki: z.number().finite().min(0).default(0),
  kd: z.number().finite().min(0).default(0),
  rateHz: z.number().int().min(1).max(1000).default(100),
  outputMin: z.number().finite().default(0),
  outputMax: z.number().finite().default(255),
  /** Reverse acting: output grows when the measurement is ABOVE the setpoint (cooling, braking). */
  reverse: z.boolean().default(false),
});

export const firmwareSpecSchema = z
  .object({
    name: z.string().min(1).max(60),
    board: z.enum(["esp32dev", "esp32-s3-devkitc-1"]).default("esp32dev"),
    topicRoot: z
      .string()
      .regex(/^[a-z0-9_/-]{1,60}$/)
      .optional(),
    telemetryIntervalMs: z.number().int().min(100).max(60_000).default(1000),
    sensorIntervalMs: z.number().int().min(1).max(10_000).default(20),
    commandTimeoutMs: z.number().int().min(200).max(30_000).default(1500),
    watchdogTimeoutS: z.number().int().min(2).max(60).default(8),
    estop: z.object({
      pin: gpio,
      /** NC (normally closed to GND) is fail-safe: a broken wire also stops the machine. */
      contact: z.enum(["NC", "NO"]).default("NC"),
      debounceMs: z.number().int().min(1).max(500).default(30),
    }),
    i2c: z.object({ sda: gpio, scl: gpio, frequencyHz: z.number().int().min(10_000).max(1_000_000).default(400_000) }).optional(),
    spi: z.object({ sck: gpio, miso: gpio, mosi: gpio, frequencyHz: z.number().int().min(100_000).max(40_000_000).default(1_000_000) }).optional(),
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
    sensors: z.array(sensorSchema).max(16).default([]),
    controlLoops: z.array(loopSchema).max(8).default([]),
  })
  .superRefine((spec, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
    const classic = spec.board === "esp32dev";

    const pins: number[] = [spec.estop.pin, ...spec.outputs.map((o) => o.pin)];
    spec.sensors.forEach((s, i) => {
      if (s.kind === "analog" || s.kind === "digital") {
        if (s.pin === undefined) issue(`sensor ${s.name}: informe pin`, ["sensors", i, "pin"]);
        else pins.push(s.pin);
      }
      if (s.kind === "i2c") {
        if (s.address === undefined) issue(`sensor ${s.name}: informe address (I2C de 7 bits)`, ["sensors", i, "address"]);
        if (s.register === undefined) issue(`sensor ${s.name}: informe register`, ["sensors", i, "register"]);
        if (!spec.i2c) issue("sensores I2C exigem o bloco i2c { sda, scl }", ["i2c"]);
      }
      if (s.kind === "spi") {
        if (s.pin === undefined) issue(`sensor ${s.name}: informe pin (chip-select)`, ["sensors", i, "pin"]);
        else pins.push(s.pin);
        if (!spec.spi) issue("sensores SPI exigem o bloco spi { sck, miso, mosi }", ["spi"]);
      }
      if (s.kind === "uart") {
        if (s.pin === undefined || s.txPin === undefined) issue(`sensor ${s.name}: informe pin (RX) e txPin`, ["sensors", i]);
        else pins.push(s.pin, s.txPin);
      }
    });
    if (spec.sensors.filter((s) => s.kind === "uart").length > 1) issue("apenas um sensor UART é suportado (Serial2)", ["sensors"]);
    if (spec.i2c) pins.push(spec.i2c.sda, spec.i2c.scl);
    if (spec.spi) pins.push(spec.spi.sck, spec.spi.miso, spec.spi.mosi);

    const duplicate = pins.find((p, i) => pins.indexOf(p) !== i);
    if (duplicate !== undefined) issue(`GPIO ${duplicate} usado mais de uma vez`, ["outputs"]);

    const names = [...spec.outputs.map((o) => o.name), ...spec.sensors.map((s) => s.name), ...spec.controlLoops.map((l) => l.name)];
    const dupName = names.find((n, i) => names.indexOf(n) !== i);
    if (dupName) issue(`nome "${dupName}" repetido entre saídas, sensores e malhas`, ["outputs"]);

    spec.outputs.forEach((o, i) => {
      if (o.estopCut && o.kind !== "digital") issue("estopCut exige saída digital (pino de enable do driver)", ["outputs", i, "estopCut"]);
      // GPIO 34–39 are input-only on the classic ESP32.
      if (classic && o.pin >= 34 && o.pin <= 39) issue(`GPIO ${o.pin} é somente entrada no ESP32`, ["outputs", i, "pin"]);
    });
    if (!spec.outputs.some((o) => o.estopCut)) issue("defina ao menos uma saída com estopCut (enable do driver)", ["outputs"]);
    // Input-only pins have no internal pull-up: the NC loop would float.
    if (classic && spec.estop.pin >= 34 && spec.estop.pin <= 39) issue("use um GPIO com pull-up interno para a parada de emergência", ["estop", "pin"]);

    const usedOutputs = new Set<string>();
    spec.controlLoops.forEach((l, i) => {
      if (!spec.sensors.some((s) => s.name === l.sensor)) issue(`malha ${l.name}: sensor "${l.sensor}" não existe`, ["controlLoops", i, "sensor"]);
      const out = spec.outputs.find((o) => o.name === l.output);
      if (!out) issue(`malha ${l.name}: saída "${l.output}" não existe`, ["controlLoops", i, "output"]);
      else if (out.kind !== "pwm") issue(`malha ${l.name}: a saída de uma malha PID deve ser PWM`, ["controlLoops", i, "output"]);
      if (usedOutputs.has(l.output)) issue(`saída "${l.output}" já é controlada por outra malha`, ["controlLoops", i, "output"]);
      usedOutputs.add(l.output);
      if (l.outputMin >= l.outputMax) issue(`malha ${l.name}: outputMin deve ser menor que outputMax`, ["controlLoops", i]);
      if (l.outputMin < 0 || l.outputMax > 255) issue(`malha ${l.name}: limites de saída entre 0 e 255 (PWM de 8 bits)`, ["controlLoops", i]);
    });
  });

export type FirmwareSpec = z.infer<typeof firmwareSpecSchema>;

export const FIRMWARE_SPEC_JSON_SCHEMA = {
  type: "object" as const,
  properties: {
    name: { type: "string" },
    board: { type: "string", enum: ["esp32dev", "esp32-s3-devkitc-1"] },
    topicRoot: { type: "string", description: "Raiz dos tópicos MQTT, ex.: aetheron/rover-r1" },
    telemetryIntervalMs: { type: "number" },
    sensorIntervalMs: { type: "number", description: "Período máximo de leitura dos sensores (as malhas PID podem exigir leitura mais rápida)" },
    commandTimeoutMs: { type: "number", description: "Dead-man: sem comando nesse tempo → estado seguro" },
    watchdogTimeoutS: { type: "number" },
    estop: {
      type: "object",
      properties: { pin: { type: "number" }, contact: { type: "string", enum: ["NC", "NO"] }, debounceMs: { type: "number" } },
      required: ["pin"],
    },
    i2c: { type: "object", properties: { sda: { type: "number" }, scl: { type: "number" }, frequencyHz: { type: "number" } }, required: ["sda", "scl"] },
    spi: {
      type: "object",
      properties: { sck: { type: "number" }, miso: { type: "number" }, mosi: { type: "number" }, frequencyHz: { type: "number" } },
      required: ["sck", "miso", "mosi"],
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
        properties: {
          name: { type: "string" },
          kind: { type: "string", enum: ["analog", "digital", "i2c", "spi", "uart"] },
          pin: { type: "number", description: "analog/digital: GPIO; spi: chip-select; uart: RX" },
          address: { type: "number", description: "i2c: endereço de 7 bits" },
          register: { type: "number", description: "i2c: registrador; spi: byte de comando" },
          bytes: { type: "number", enum: [1, 2] },
          signed: { type: "boolean" },
          txPin: { type: "number", description: "uart: TX" },
          baud: { type: "number" },
          scale: { type: "number", description: "valor = bruto × scale + offset" },
          offset: { type: "number" },
        },
        required: ["name", "kind"],
      },
    },
    controlLoops: {
      type: "array",
      description: "Malhas PID: sensor (variável de processo) → saída PWM",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          sensor: { type: "string" },
          output: { type: "string" },
          setpoint: { type: "number" },
          kp: { type: "number" },
          ki: { type: "number" },
          kd: { type: "number" },
          rateHz: { type: "number" },
          outputMin: { type: "number" },
          outputMax: { type: "number" },
          reverse: { type: "boolean", description: "Ação reversa (ex.: ventilação: mais saída quando a medição passa do setpoint)" },
        },
        required: ["name", "sensor", "output", "setpoint", "kp"],
      },
    },
  },
  required: ["name", "estop", "outputs"],
};

// ── Generated sources ──────────────────────────────────────────────

const SENSOR_KIND: Record<FirmwareSpec["sensors"][number]["kind"], string> = {
  analog: "SensorKind::Analog",
  digital: "SensorKind::Digital",
  i2c: "SensorKind::I2c",
  spi: "SensorKind::Spi",
  uart: "SensorKind::Uart",
};

/** C++ float literal (always has a decimal point and the f suffix). */
function f(n: number): string {
  const s = Number.isInteger(n) ? n.toFixed(1) : String(n);
  return `${s}f`;
}

function configHeader(spec: FirmwareSpec, slug: string): string {
  const topicRoot = spec.topicRoot ?? `aetheron/${slug}`;
  const outputs = spec.outputs.map((o) => `    OutputDef{"${o.name}", ${o.pin}, ${o.kind === "pwm"}, ${o.safeLevel}, ${o.estopCut}},`).join("\n");
  const sensors = spec.sensors
    .map(
      (s) =>
        `    SensorDef{"${s.name}", ${SENSOR_KIND[s.kind]}, ${s.pin ?? 0}, ${s.txPin ?? 0}, 0x${(s.address ?? 0).toString(16).padStart(2, "0")}, ${s.register ?? 0}, ${s.bytes}, ${s.signed}, ${s.baud}, ${f(s.scale)}, ${f(s.offset)}},`,
    )
    .join("\n");
  const loops = spec.controlLoops
    .map((l) => {
      const sensor = spec.sensors.findIndex((s) => s.name === l.sensor);
      const output = spec.outputs.findIndex((o) => o.name === l.output);
      return `    LoopDef{"${l.name}", ${sensor}, ${output}, ${f(l.setpoint)}, ${f(l.kp)}, ${f(l.ki)}, ${f(l.kd)}, ${l.rateHz}, ${f(l.outputMin)}, ${f(l.outputMax)}, ${l.reverse}},`;
    })
    .join("\n");

  const loopPeriods = spec.controlLoops.map((l) => Math.max(1, Math.floor(1000 / l.rateHz)));
  const controlTickMs = loopPeriods.length > 0 ? Math.min(...loopPeriods) : 10;
  const sensorPeriodMs = Math.max(1, Math.min(spec.sensorIntervalMs, ...loopPeriods));
  const uart = spec.sensors.find((s) => s.kind === "uart");

  return `// ${spec.name} — configuração gerada pelo AETHERON OS. Regenere pela especificação em vez de editar à mão.
#pragma once
#include <array>
#include <cstdint>

namespace cfg {

inline constexpr const char* kDeviceName = "${slug}";
inline constexpr const char* kTopicRoot = "${topicRoot}";
inline constexpr uint32_t kTelemetryIntervalMs = ${spec.telemetryIntervalMs};
inline constexpr uint32_t kCommandTimeoutMs = ${spec.commandTimeoutMs};
inline constexpr uint32_t kWatchdogTimeoutS = ${spec.watchdogTimeoutS};
inline constexpr uint32_t kSensorPeriodMs = ${sensorPeriodMs};
inline constexpr uint32_t kControlTickMs = ${controlTickMs};
inline constexpr uint32_t kSafetyPeriodMs = 5;
inline constexpr uint8_t kSensorFaultThreshold = 3;    // consecutive bus errors before a sensor is invalid
inline constexpr uint32_t kUartStaleMs = 1000;         // UART sensor without a fresh line → invalid

inline constexpr uint8_t kEstopPin = ${spec.estop.pin};
inline constexpr bool kEstopNormallyClosed = ${spec.estop.contact === "NC"};
inline constexpr uint32_t kEstopDebounceMs = ${spec.estop.debounceMs};

inline constexpr uint32_t kPwmFrequencyHz = 20000;
inline constexpr uint8_t kPwmResolutionBits = 8;
inline constexpr int32_t kPwmMax = (1 << kPwmResolutionBits) - 1;

inline constexpr bool kHasI2c = ${spec.i2c ? "true" : "false"};
inline constexpr uint8_t kI2cSda = ${spec.i2c?.sda ?? 0};
inline constexpr uint8_t kI2cScl = ${spec.i2c?.scl ?? 0};
inline constexpr uint32_t kI2cFrequencyHz = ${spec.i2c?.frequencyHz ?? 400_000};

inline constexpr bool kHasSpi = ${spec.spi ? "true" : "false"};
inline constexpr uint8_t kSpiSck = ${spec.spi?.sck ?? 0};
inline constexpr uint8_t kSpiMiso = ${spec.spi?.miso ?? 0};
inline constexpr uint8_t kSpiMosi = ${spec.spi?.mosi ?? 0};
inline constexpr uint32_t kSpiFrequencyHz = ${spec.spi?.frequencyHz ?? 1_000_000};

inline constexpr bool kHasUart = ${uart ? "true" : "false"};

struct OutputDef {
  const char* name;
  uint8_t pin;
  bool pwm;
  uint8_t safeLevel;
  bool estopCut;  // driver enable pin, cut directly by the E-stop ISR
};

enum class SensorKind : uint8_t { Analog, Digital, I2c, Spi, Uart };

struct SensorDef {
  const char* name;
  SensorKind kind;
  uint8_t pin;      // analog/digital GPIO, SPI chip-select or UART RX
  uint8_t txPin;    // UART TX
  uint8_t address;  // I2C 7-bit address
  uint8_t reg;      // I2C register or SPI command byte
  uint8_t bytes;    // 1 or 2, big-endian
  bool isSigned;
  uint32_t baud;
  float scale;      // value = raw * scale + offset
  float offset;
};

struct LoopDef {
  const char* name;
  uint8_t sensor;  // index into kSensors
  uint8_t output;  // index into kOutputs
  float setpoint;
  float kp;
  float ki;
  float kd;
  uint16_t rateHz;
  float outputMin;
  float outputMax;
  bool reverse;
};

inline constexpr std::array<OutputDef, ${spec.outputs.length}> kOutputs{{
${outputs}
}};

inline constexpr std::array<SensorDef, ${spec.sensors.length}> kSensors{{${sensors ? `\n${sensors}\n` : ""}}};

inline constexpr std::array<LoopDef, ${spec.controlLoops.length}> kLoops{{${loops ? `\n${loops}\n` : ""}}};

}  // namespace cfg
`;
}

const PID_HPP = String.raw`// Controlador PID discreto — gerado pelo AETHERON OS (C++17, sem alocação dinâmica).
//  - Derivada sobre a medição (sem "derivative kick" quando o setpoint muda), com filtro passa-baixa.
//  - Anti-windup por integração condicional: o integrador congela enquanto a saída está saturada
//    no mesmo sentido do erro.
//  - Saída sempre limitada a [outMin, outMax]; dt medido em tempo real pelo chamador.
#pragma once
#include <algorithm>
#include <cmath>

class Pid {
 public:
  struct Gains {
    float kp;
    float ki;
    float kd;
  };

  Pid() = default;

  void configure(Gains gains, float outMin, float outMax, bool reverse, float derivativeFilter = 0.2f) {
    gains_ = gains;
    outMin_ = outMin;
    outMax_ = outMax;
    reverse_ = reverse;
    alpha_ = std::clamp(derivativeFilter, 0.0f, 1.0f);
    reset();
  }

  void reset() {
    integral_ = 0.0f;
    derivative_ = 0.0f;
    hasLast_ = false;
  }

  /** Returns the clamped control output. Non-finite inputs or dt yield outMin (fail-safe). */
  float update(float setpoint, float measurement, float dtSeconds) {
    if (!std::isfinite(setpoint) || !std::isfinite(measurement) || !(dtSeconds > 0.0f) || dtSeconds > 1.0f) {
      reset();
      return outMin_;
    }
    const float error = reverse_ ? (measurement - setpoint) : (setpoint - measurement);

    if (hasLast_) {
      const float dMeasurement = (measurement - lastMeasurement_) / dtSeconds;
      const float raw = reverse_ ? dMeasurement : -dMeasurement;
      derivative_ += alpha_ * (raw - derivative_);
    }
    lastMeasurement_ = measurement;
    hasLast_ = true;

    const float proportional = gains_.kp * error;
    const float derivative = gains_.kd * derivative_;
    const float candidateIntegral = integral_ + gains_.ki * error * dtSeconds;
    const float unclamped = proportional + candidateIntegral + derivative;

    const bool saturatedHigh = unclamped > outMax_ && error > 0.0f;
    const bool saturatedLow = unclamped < outMin_ && error < 0.0f;
    if (!saturatedHigh && !saturatedLow) integral_ = std::clamp(candidateIntegral, outMin_ - outMax_, outMax_ - outMin_);

    return std::clamp(proportional + integral_ + derivative, outMin_, outMax_);
  }

 private:
  Gains gains_{0.0f, 0.0f, 0.0f};
  float outMin_ = 0.0f;
  float outMax_ = 0.0f;
  bool reverse_ = false;
  float alpha_ = 0.2f;
  float integral_ = 0.0f;
  float derivative_ = 0.0f;
  float lastMeasurement_ = 0.0f;
  bool hasLast_ = false;
};
`;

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

const MAIN_CPP = String.raw`// Firmware gerado pelo AETHERON OS — ESP32 · C++17 · FreeRTOS · PlatformIO
//
//  Núcleo 1 (tempo real)                         Núcleo 0 (rede)
//  ┌──────────────────────────────┐              ┌──────────────────────────────┐
//  │ safety   prio 5   5 ms / ISR │◄── fila ─────│ comms    prio 2   Wi-Fi/MQTT │
//  │ control  prio 4   PID fixo   │   comandos   │ telemetria, failover, LWT    │
//  │ sensors  prio 3   I2C/SPI/.. │              └──────────────────────────────┘
//  └──────────────┬───────────────┘
//                 │ mutex (estado compartilhado)        ISR E-stop → registradores GPIO
//                 ▼                                      + notificação da tarefa safety
//            saídas PWM / digitais
//
// Regras: alocação estática (sem heap depois do boot), cada tarefa assinada no watchdog,
// toda decisão de segurança passa pela tarefa safety, estado inicial travado.

#include <Arduino.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include <Wire.h>
#include <PubSubClient.h>
#include <esp_arduino_version.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <esp_timer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include "soc/gpio_struct.h"

#include <array>
#include <atomic>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "config.h"
#include "pid.hpp"
#include "secrets.h"

namespace {

using cfg::kLoops;
using cfg::kOutputs;
using cfg::kSensors;

constexpr size_t kOutputCount = kOutputs.size();
constexpr size_t kSensorCount = kSensors.size();
constexpr size_t kLoopCount = kLoops.size();

// ─────────────────────────── Tipos ───────────────────────────

enum class SafeReason : uint8_t { Boot, EstopHardware, EstopRemote, CommsTimeout, LinkLost, SensorFault };

const char* reasonName(SafeReason r) {
  switch (r) {
    case SafeReason::Boot: return "boot";
    case SafeReason::EstopHardware: return "estop_hardware";
    case SafeReason::EstopRemote: return "estop_remoto";
    case SafeReason::CommsTimeout: return "timeout_comandos";
    case SafeReason::LinkLost: return "link_perdido";
    case SafeReason::SensorFault: return "falha_sensor";
  }
  return "desconhecido";
}

enum class CommandType : uint8_t { Estop, Reset, Ping, Output, Setpoint, LoopEnable };

struct Command {
  CommandType type;
  uint8_t index;
  float value;
};

struct SensorReading {
  float value = NAN;
  bool valid = false;
  uint8_t errors = 0;
};

/** Everything shared between tasks; only accessed with g_stateMutex held. */
struct SharedState {
  bool latched = true;          // E-stop latch: actuators stay safe until an explicit reset
  bool outputsActive = false;   // something is energised → dead-man applies
  SafeReason lastReason = SafeReason::Boot;
  uint32_t lastCommandMs = 0;
  std::array<int32_t, kOutputCount> outputValue{};
  std::array<SensorReading, kSensorCount> sensors{};
  std::array<bool, kLoopCount> loopEnabled{};
  std::array<float, kLoopCount> loopSetpoint{};
  std::array<float, kLoopCount> loopOutput{};
};

// ─────────────────────── Recursos estáticos ───────────────────────

SharedState g_state;
StaticSemaphore_t g_stateMutexBuffer;
SemaphoreHandle_t g_stateMutex = nullptr;

constexpr UBaseType_t kCommandQueueLength = 16;
StaticQueue_t g_commandQueueBuffer;
uint8_t g_commandQueueStorage[kCommandQueueLength * sizeof(Command)];
QueueHandle_t g_commandQueue = nullptr;

constexpr uint32_t kSafetyStack = 4096;
constexpr uint32_t kControlStack = 4096;
constexpr uint32_t kSensorStack = 4096;
constexpr uint32_t kCommsStack = 8192;
StackType_t g_safetyStack[kSafetyStack];
StackType_t g_controlStack[kControlStack];
StackType_t g_sensorStack[kSensorStack];
StackType_t g_commsStack[kCommsStack];
StaticTask_t g_safetyTcb;
StaticTask_t g_controlTcb;
StaticTask_t g_sensorTcb;
StaticTask_t g_commsTcb;
TaskHandle_t g_safetyTask = nullptr;

// Written by the ISR / other tasks without the mutex.
std::atomic<bool> g_estopTripped{false};
std::atomic<bool> g_linkUp{false};
std::atomic<bool> g_publishRequested{true};
// Register masks for the ISR (computed once in setup, read-only afterwards).
volatile uint32_t g_cutLow0 = 0, g_cutHigh0 = 0, g_cutLow1 = 0, g_cutHigh1 = 0;

std::array<Pid, kLoopCount> g_pids;

WiFiMulti g_wifi;
WiFiClient g_net;
PubSubClient g_mqtt(g_net);

/** RAII guard for the shared-state mutex. */
class StateLock {
 public:
  StateLock() { xSemaphoreTake(g_stateMutex, portMAX_DELAY); }
  ~StateLock() { xSemaphoreGive(g_stateMutex); }
  StateLock(const StateLock&) = delete;
  StateLock& operator=(const StateLock&) = delete;
};

uint32_t nowMs() { return static_cast<uint32_t>(esp_timer_get_time() / 1000); }

// ───────────────────── Saídas e estado seguro ─────────────────────

void writeOutput(size_t i, int32_t value) {
  const cfg::OutputDef& o = kOutputs[i];
  if (o.pwm) {
    const uint32_t duty = static_cast<uint32_t>(constrain(value, 0, cfg::kPwmMax));
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcWrite(o.pin, duty);
#else
    ledcWrite(static_cast<uint8_t>(i), duty);
#endif
    g_state.outputValue[i] = static_cast<int32_t>(duty);
  } else {
    const int32_t level = value ? 1 : 0;
    digitalWrite(o.pin, level ? HIGH : LOW);
    g_state.outputValue[i] = level;
  }
}

/** Drives every E-stop-cut enable pin to its safe level in one register write per bank. */
inline void IRAM_ATTR cutEnables() {
  GPIO.out_w1tc = g_cutLow0;
  GPIO.out_w1ts = g_cutHigh0;
  GPIO.out1_w1tc.val = g_cutLow1;
  GPIO.out1_w1ts.val = g_cutHigh1;
}

/** Task-context emergency stop (remote command or full queue); the safety task latches it. */
void tripFromTask() {
  cutEnables();
  g_estopTripped.store(true);
}

/** Caller must hold the state lock. */
void enterSafeStateLocked(SafeReason reason) {
  for (size_t i = 0; i < kOutputCount; i++) writeOutput(i, kOutputs[i].pwm ? 0 : kOutputs[i].safeLevel);
  for (size_t i = 0; i < kLoopCount; i++) {
    g_state.loopEnabled[i] = false;
    g_state.loopOutput[i] = 0.0f;
  }
  if (g_state.outputsActive || reason != g_state.lastReason) Serial.printf("[SAFE] estado seguro: %s\n", reasonName(reason));
  g_state.outputsActive = false;
  g_state.lastReason = reason;
  g_publishRequested.store(true);
}

// ISR: no allocation, no Serial, no flash access — only GPIO register writes and a task notify.
void IRAM_ATTR onEmergencyStop() {
  cutEnables();
  g_estopTripped.store(true);
  BaseType_t woken = pdFALSE;
  if (g_safetyTask != nullptr) vTaskNotifyGiveFromISR(g_safetyTask, &woken);
  if (woken == pdTRUE) portYIELD_FROM_ISR();
}

bool estopInputActive() {
  const int level = digitalRead(cfg::kEstopPin);
  // NC to GND: pressed or broken wire → pull-up wins → HIGH. NO to GND: pressed → LOW.
  return cfg::kEstopNormallyClosed ? level == HIGH : level == LOW;
}

// ─────────────────────────── Comandos ───────────────────────────

int findIndex(const char* name, bool loops) {
  if (loops) {
    for (size_t i = 0; i < kLoopCount; i++)
      if (std::strcmp(kLoops[i].name, name) == 0) return static_cast<int>(i);
  } else {
    for (size_t i = 0; i < kOutputCount; i++)
      if (std::strcmp(kOutputs[i].name, name) == 0) return static_cast<int>(i);
  }
  return -1;
}

int loopOwningOutput(size_t output) {
  for (size_t i = 0; i < kLoopCount; i++)
    if (kLoops[i].output == output) return static_cast<int>(i);
  return -1;
}

/** Runs in the safety task: the single authority over arming and actuation commands. */
void applyCommand(const Command& c, uint32_t now) {
  StateLock lock;
  g_state.lastCommandMs = now;
  switch (c.type) {
    case CommandType::Ping:
      return;
    case CommandType::Estop:
      cutEnables();  // same register path as the hardware interrupt
      g_state.latched = true;
      enterSafeStateLocked(SafeReason::EstopRemote);
      return;
    case CommandType::Reset:
      if (estopInputActive()) {
        Serial.println("[ESTOP] reset recusado: botão ainda acionado");
      } else {
        g_estopTripped.store(false);
        g_state.latched = false;
        Serial.println("[ESTOP] destravado por comando");
      }
      g_publishRequested.store(true);
      return;
    case CommandType::Output:
      if (g_state.latched || c.index >= kOutputCount || loopOwningOutput(c.index) >= 0) return;
      writeOutput(c.index, static_cast<int32_t>(std::lround(c.value)));
      g_state.outputsActive = true;
      return;
    case CommandType::Setpoint:
      if (c.index < kLoopCount && std::isfinite(c.value)) g_state.loopSetpoint[c.index] = c.value;
      return;
    case CommandType::LoopEnable:
      if (c.index >= kLoopCount) return;
      if (c.value > 0.5f) {
        if (g_state.latched || !g_state.sensors[kLoops[c.index].sensor].valid) return;
        g_pids[c.index].reset();
        g_state.loopEnabled[c.index] = true;
        g_state.outputsActive = true;
      } else {
        g_state.loopEnabled[c.index] = false;
        writeOutput(kLoops[c.index].output, 0);
      }
      return;
  }
}

/** MQTT callback (comms task): parse and enqueue, never actuate here. */
void onMessage(char* rawTopic, uint8_t* payload, unsigned int length) {
  char value[32];
  const size_t n = length < sizeof(value) - 1 ? length : sizeof(value) - 1;
  std::memcpy(value, payload, n);
  value[n] = '\0';

  const size_t rootLen = std::strlen(cfg::kTopicRoot);
  if (std::strncmp(rawTopic, cfg::kTopicRoot, rootLen) != 0) return;
  const char* sub = rawTopic + rootLen;

  Command c{CommandType::Ping, 0, 0.0f};
  auto withSuffix = [&](const char* prefix, bool loops, CommandType type) {
    const size_t len = std::strlen(prefix);
    if (std::strncmp(sub, prefix, len) != 0) return false;
    const int index = findIndex(sub + len, loops);
    if (index < 0) return false;
    c = Command{type, static_cast<uint8_t>(index), std::strtof(value, nullptr)};
    return true;
  };

  if (std::strcmp(sub, "/cmd/estop") == 0) c.type = CommandType::Estop;
  else if (std::strcmp(sub, "/cmd/reset") == 0) c.type = CommandType::Reset;
  else if (std::strcmp(sub, "/cmd/ping") == 0) c.type = CommandType::Ping;
  else if (!withSuffix("/cmd/out/", false, CommandType::Output) && !withSuffix("/cmd/setpoint/", true, CommandType::Setpoint) &&
           !withSuffix("/cmd/loop/", true, CommandType::LoopEnable)) {
    return;
  }

  // E-stop must never be dropped: if the queue is full, trip directly.
  if (xQueueSend(g_commandQueue, &c, 0) != pdTRUE && c.type == CommandType::Estop) tripFromTask();
}

// ─────────────────────────── Tarefa: segurança ───────────────────────────

void safetyTask(void*) {
  esp_task_wdt_add(nullptr);
  uint32_t estopSince = 0;
  for (;;) {
    // Wakes on the E-stop ISR notification or every kSafetyPeriodMs.
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(cfg::kSafetyPeriodMs));
    esp_task_wdt_reset();
    const uint32_t now = nowMs();

    // Redundant debounced polling of the E-stop input.
    if (estopInputActive()) {
      if (estopSince == 0) estopSince = now == 0 ? 1 : now;
      if (now - estopSince >= cfg::kEstopDebounceMs) g_estopTripped.store(true);
    } else {
      estopSince = 0;
    }

    Command c;
    while (xQueueReceive(g_commandQueue, &c, 0) == pdTRUE) applyCommand(c, now);

    StateLock lock;
    if (g_estopTripped.load() && (!g_state.latched || g_state.outputsActive)) {
      g_state.latched = true;
      enterSafeStateLocked(SafeReason::EstopHardware);
    }
    if (g_state.outputsActive) {
      // Dead-man: actuators may only stay active while commands keep arriving over a live link.
      if (!g_linkUp.load()) {
        enterSafeStateLocked(SafeReason::LinkLost);
      } else if (now - g_state.lastCommandMs > cfg::kCommandTimeoutMs) {
        enterSafeStateLocked(SafeReason::CommsTimeout);
      } else {
        for (size_t i = 0; i < kLoopCount; i++) {
          if (g_state.loopEnabled[i] && !g_state.sensors[kLoops[i].sensor].valid) {
            enterSafeStateLocked(SafeReason::SensorFault);
            break;
          }
        }
      }
    }
  }
}

// ─────────────────────────── Tarefa: controle PID ───────────────────────────

void controlTask(void*) {
  esp_task_wdt_add(nullptr);
  std::array<int64_t, kLoopCount> nextDueUs{};
  std::array<int64_t, kLoopCount> lastRunUs{};
  TickType_t lastWake = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(cfg::kControlTickMs) > 0 ? pdMS_TO_TICKS(cfg::kControlTickMs) : 1;

  for (;;) {
    vTaskDelayUntil(&lastWake, period);
    esp_task_wdt_reset();
    const int64_t nowUs = esp_timer_get_time();

    for (size_t i = 0; i < kLoopCount; i++) {
      const cfg::LoopDef& loop = kLoops[i];
      if (nowUs < nextDueUs[i]) continue;
      const int64_t intervalUs = 1000000LL / loop.rateHz;
      nextDueUs[i] = nowUs + intervalUs;

      StateLock lock;
      if (g_state.latched || !g_state.loopEnabled[i]) {
        lastRunUs[i] = 0;
        continue;
      }
      const SensorReading& pv = g_state.sensors[loop.sensor];
      if (!pv.valid) continue;  // the safety task trips on sensor faults
      const float dt = lastRunUs[i] == 0 ? static_cast<float>(intervalUs) / 1e6f : static_cast<float>(nowUs - lastRunUs[i]) / 1e6f;
      lastRunUs[i] = nowUs;
      const float out = g_pids[i].update(g_state.loopSetpoint[i], pv.value, dt);
      g_state.loopOutput[i] = out;
      writeOutput(loop.output, static_cast<int32_t>(std::lround(out)));
    }
  }
}

// ─────────────────────────── Tarefa: sensores ───────────────────────────

/** Sign-extends a big-endian raw value of 1 or 2 bytes. */
int32_t decodeRaw(uint16_t raw, uint8_t bytes, bool isSigned) {
  if (!isSigned) return raw;
  return bytes == 1 ? static_cast<int8_t>(raw & 0xFF) : static_cast<int16_t>(raw);
}

bool readI2c(const cfg::SensorDef& s, int32_t& out) {
  Wire.beginTransmission(s.address);
  Wire.write(s.reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(static_cast<int>(s.address), static_cast<int>(s.bytes)) != s.bytes) return false;
  uint16_t raw = 0;
  for (uint8_t b = 0; b < s.bytes; b++) raw = static_cast<uint16_t>((raw << 8) | static_cast<uint8_t>(Wire.read()));
  out = decodeRaw(raw, s.bytes, s.isSigned);
  return true;
}

bool readSpi(const cfg::SensorDef& s, int32_t& out) {
  SPI.beginTransaction(SPISettings(cfg::kSpiFrequencyHz, MSBFIRST, SPI_MODE0));
  digitalWrite(s.pin, LOW);
  SPI.transfer(s.reg);
  uint16_t raw = 0;
  for (uint8_t b = 0; b < s.bytes; b++) raw = static_cast<uint16_t>((raw << 8) | SPI.transfer(0x00));
  digitalWrite(s.pin, HIGH);
  SPI.endTransaction();
  out = decodeRaw(raw, s.bytes, s.isSigned);
  return true;
}

/** Non-blocking line reader for the UART sensor: the device prints one number per line. */
struct UartLine {
  char buffer[32]{};
  size_t length = 0;
  float lastValue = NAN;
  uint32_t lastAtMs = 0;
};
UartLine g_uart;

void pollUart() {
  if constexpr (cfg::kHasUart) {
    while (Serial2.available() > 0) {
      const char ch = static_cast<char>(Serial2.read());
      if (ch == '\n' || ch == '\r') {
        if (g_uart.length > 0) {
          g_uart.buffer[g_uart.length] = '\0';
          char* end = nullptr;
          const float v = std::strtof(g_uart.buffer, &end);
          if (end != g_uart.buffer && std::isfinite(v)) {
            g_uart.lastValue = v;
            g_uart.lastAtMs = nowMs();
          }
          g_uart.length = 0;
        }
      } else if (g_uart.length < sizeof(g_uart.buffer) - 1) {
        g_uart.buffer[g_uart.length++] = ch;
      } else {
        g_uart.length = 0;  // overlong line: discard
      }
    }
  }
}

void sensorTask(void*) {
  esp_task_wdt_add(nullptr);
  TickType_t lastWake = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(cfg::kSensorPeriodMs) > 0 ? pdMS_TO_TICKS(cfg::kSensorPeriodMs) : 1;
  std::array<float, kSensorCount> values{};
  std::array<bool, kSensorCount> ok{};

  for (;;) {
    vTaskDelayUntil(&lastWake, period);
    esp_task_wdt_reset();
    pollUart();

    // Bus I/O happens outside the lock; only the results are published under it.
    for (size_t i = 0; i < kSensorCount; i++) {
      const cfg::SensorDef& s = kSensors[i];
      int32_t raw = 0;
      bool success = true;
      switch (s.kind) {
        case cfg::SensorKind::Analog: raw = analogRead(s.pin); break;
        case cfg::SensorKind::Digital: raw = digitalRead(s.pin); break;
        case cfg::SensorKind::I2c: success = readI2c(s, raw); break;
        case cfg::SensorKind::Spi: success = readSpi(s, raw); break;
        case cfg::SensorKind::Uart:
          success = std::isfinite(g_uart.lastValue) && nowMs() - g_uart.lastAtMs <= cfg::kUartStaleMs;
          values[i] = g_uart.lastValue * s.scale + s.offset;
          ok[i] = success;
          continue;
      }
      ok[i] = success;
      values[i] = success ? static_cast<float>(raw) * s.scale + s.offset : NAN;
    }

    StateLock lock;
    for (size_t i = 0; i < kSensorCount; i++) {
      SensorReading& r = g_state.sensors[i];
      if (ok[i]) {
        r.value = values[i];
        r.errors = 0;
        r.valid = true;
      } else if (r.errors < cfg::kSensorFaultThreshold) {
        r.errors++;
        if (r.errors >= cfg::kSensorFaultThreshold) r.valid = false;
      }
    }
  }
}

// ─────────────────────────── Tarefa: comunicação ───────────────────────────

constexpr uint32_t kBackoffMaxMs = 30000;
char g_topic[96];
char g_telemetry[768];

const char* topic(const char* suffix) {
  std::snprintf(g_topic, sizeof(g_topic), "%s/%s", cfg::kTopicRoot, suffix);
  return g_topic;
}

uint32_t nextBackoff(uint32_t current) {
  const uint32_t doubled = current * 2 > kBackoffMaxMs ? kBackoffMaxMs : current * 2;
  return doubled + static_cast<uint32_t>(random(0, 250));  // jitter avoids reconnect storms across a fleet
}

/** Appends with bounds checking; returns false once the buffer is full. */
bool append(size_t& len, const char* fmt, ...) {
  if (len >= sizeof(g_telemetry)) return false;
  va_list args;
  va_start(args, fmt);
  const int written = std::vsnprintf(g_telemetry + len, sizeof(g_telemetry) - len, fmt, args);
  va_end(args);
  if (written < 0 || static_cast<size_t>(written) >= sizeof(g_telemetry) - len) {
    len = sizeof(g_telemetry);
    return false;
  }
  len += static_cast<size_t>(written);
  return true;
}

void publishTelemetry(uint8_t brokerIndex) {
  SharedState snapshot;
  {
    StateLock lock;
    snapshot = g_state;
  }
  size_t len = 0;
  append(len, "{\"device\":\"%s\",\"uptime_ms\":%lu,\"estop\":%s,\"safe_reason\":\"%s\",\"rssi\":%d,\"broker\":\"%s\",\"heap_min\":%u,\"outputs\":{",
         cfg::kDeviceName, static_cast<unsigned long>(nowMs()), snapshot.latched ? "true" : "false", reasonName(snapshot.lastReason),
         WiFi.RSSI(), brokerIndex == 0 ? "primary" : "backup", static_cast<unsigned>(esp_get_minimum_free_heap_size()));
  for (size_t i = 0; i < kOutputCount; i++) append(len, "%s\"%s\":%ld", i ? "," : "", kOutputs[i].name, static_cast<long>(snapshot.outputValue[i]));
  append(len, "},\"sensors\":{");
  for (size_t i = 0; i < kSensorCount; i++) {
    const SensorReading& r = snapshot.sensors[i];
    if (r.valid) append(len, "%s\"%s\":%.3f", i ? "," : "", kSensors[i].name, static_cast<double>(r.value));
    else append(len, "%s\"%s\":null", i ? "," : "", kSensors[i].name);
  }
  append(len, "},\"loops\":{");
  for (size_t i = 0; i < kLoopCount; i++) {
    append(len, "%s\"%s\":{\"enabled\":%s,\"setpoint\":%.3f,\"output\":%.1f}", i ? "," : "", kLoops[i].name, snapshot.loopEnabled[i] ? "true" : "false",
           static_cast<double>(snapshot.loopSetpoint[i]), static_cast<double>(snapshot.loopOutput[i]));
  }
  if (append(len, "}}")) g_mqtt.publish(topic("telemetry"), g_telemetry, false);
}

void commsTask(void*) {
  esp_task_wdt_add(nullptr);
  uint8_t brokerIndex = 0;
  uint8_t brokerFailures = 0;
  uint32_t nextWifiAttemptMs = 0;
  uint32_t nextMqttAttemptMs = 0;
  uint32_t wifiBackoffMs = 500;
  uint32_t mqttBackoffMs = 500;
  uint32_t lastTelemetryMs = 0;
  char subscription[96];

  for (;;) {
    esp_task_wdt_reset();
    const uint32_t now = nowMs();

    if (WiFi.status() != WL_CONNECTED) {
      g_linkUp.store(false);
      if (static_cast<int32_t>(now - nextWifiAttemptMs) >= 0) {
        // WiFiMulti picks the strongest known AP (primary or backup); bounded wait keeps the task alive.
        if (g_wifi.run(1500) == WL_CONNECTED) {
          Serial.printf("[NET] Wi-Fi conectado: %s (%s)\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
          wifiBackoffMs = 500;
        } else {
          wifiBackoffMs = nextBackoff(wifiBackoffMs);
          nextWifiAttemptMs = now + wifiBackoffMs;
        }
      }
    } else if (!g_mqtt.connected()) {
      g_linkUp.store(false);
      if (static_cast<int32_t>(now - nextMqttAttemptMs) >= 0) {
        if (brokerIndex == 0) g_mqtt.setServer(MQTT_HOST_PRIMARY, MQTT_PORT_PRIMARY);
        else g_mqtt.setServer(MQTT_HOST_BACKUP, MQTT_PORT_BACKUP);
        char clientId[48];
        std::snprintf(clientId, sizeof(clientId), "%s-%04X", cfg::kDeviceName, static_cast<unsigned>(ESP.getEfuseMac() & 0xFFFF));
        // Last Will: the broker publishes "offline" (retained) if this device drops silently.
        if (g_mqtt.connect(clientId, MQTT_USER, MQTT_PASS, topic("status"), 1, true, "offline")) {
          Serial.printf("[NET] MQTT conectado ao broker %s\n", brokerIndex == 0 ? "primário" : "backup");
          g_mqtt.publish(topic("status"), "online", true);
          std::snprintf(subscription, sizeof(subscription), "%s/cmd/#", cfg::kTopicRoot);
          g_mqtt.subscribe(subscription, 1);
          mqttBackoffMs = 500;
          brokerFailures = 0;
          g_linkUp.store(true);
          g_publishRequested.store(true);
        } else {
          // Fail over to the other broker after repeated failures.
          if (++brokerFailures >= 3) {
            brokerIndex ^= 1;
            brokerFailures = 0;
            Serial.printf("[NET] failover para broker %s\n", brokerIndex == 0 ? "primário" : "backup");
          }
          mqttBackoffMs = nextBackoff(mqttBackoffMs);
          nextMqttAttemptMs = now + mqttBackoffMs;
        }
      }
    } else {
      g_mqtt.loop();
      g_linkUp.store(true);
      if (g_publishRequested.exchange(false) || now - lastTelemetryMs >= cfg::kTelemetryIntervalMs) {
        lastTelemetryMs = now;
        publishTelemetry(brokerIndex);
      }
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

// ─────────────────────────── Inicialização ───────────────────────────

void setupWatchdog() {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  const esp_task_wdt_config_t config = {
      .timeout_ms = cfg::kWatchdogTimeoutS * 1000,
      .idle_core_mask = 0,
      .trigger_panic = true,
  };
  // The core usually initialises the TWDT already; reconfigure it, or initialise if it is off.
  if (esp_task_wdt_reconfigure(&config) != ESP_OK) esp_task_wdt_init(&config);
#else
  // ESP-IDF 4.x: calling init again updates the timeout of an already running TWDT.
  esp_task_wdt_init(cfg::kWatchdogTimeoutS, true);
#endif
}

void halt(const char* what) {
  Serial.printf("[FATAL] %s — saídas em estado seguro, reiniciando em 3 s\n", what);
  delay(3000);
  esp_restart();
}

}  // namespace

void setup() {
  // 1) Outputs to the safe level before anything else (boot glitches must not move actuators).
  for (size_t i = 0; i < kOutputCount; i++) {
    const cfg::OutputDef& o = kOutputs[i];
    if (o.pwm) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
      ledcAttach(o.pin, cfg::kPwmFrequencyHz, cfg::kPwmResolutionBits);
#else
      ledcSetup(static_cast<uint8_t>(i), cfg::kPwmFrequencyHz, cfg::kPwmResolutionBits);
      ledcAttachPin(o.pin, static_cast<uint8_t>(i));
#endif
    } else {
      pinMode(o.pin, OUTPUT);
    }
    writeOutput(i, o.pwm ? 0 : o.safeLevel);

    // 2) Precompute the register masks the E-stop ISR writes.
    if (o.estopCut) {
      const uint32_t bit = 1UL << (o.pin % 32);
      if (o.pin < 32) {
        if (o.safeLevel) g_cutHigh0 |= bit;
        else g_cutLow0 |= bit;
      } else {
        if (o.safeLevel) g_cutHigh1 |= bit;
        else g_cutLow1 |= bit;
      }
    }
  }

  Serial.begin(115200);
  Serial.printf("\n[BOOT] %s — firmware AETHERON (C++17 · FreeRTOS)\n", cfg::kDeviceName);

  // 3) Kernel objects, statically allocated.
  g_stateMutex = xSemaphoreCreateMutexStatic(&g_stateMutexBuffer);
  g_commandQueue = xQueueCreateStatic(kCommandQueueLength, sizeof(Command), g_commandQueueStorage, &g_commandQueueBuffer);
  if (g_stateMutex == nullptr || g_commandQueue == nullptr) halt("falha ao criar mutex/fila");

  // 4) Sensors and buses.
  if constexpr (cfg::kHasI2c) {
    Wire.begin(static_cast<int>(cfg::kI2cSda), static_cast<int>(cfg::kI2cScl), static_cast<uint32_t>(cfg::kI2cFrequencyHz));
    Wire.setTimeOut(5);
  }
  if constexpr (cfg::kHasSpi) SPI.begin(cfg::kSpiSck, cfg::kSpiMiso, cfg::kSpiMosi);
  for (size_t i = 0; i < kSensorCount; i++) {
    const cfg::SensorDef& s = kSensors[i];
    switch (s.kind) {
      case cfg::SensorKind::Analog: pinMode(s.pin, INPUT); break;
      case cfg::SensorKind::Digital: {
        bool pullUp = true;  // digital inputs (buttons, bumpers) must not float
#if CONFIG_IDF_TARGET_ESP32
        if (s.pin >= 34 && s.pin <= 39) pullUp = false;  // input-only pins have no internal pull-up
#endif
        pinMode(s.pin, pullUp ? INPUT_PULLUP : INPUT);
        break;
      }
      case cfg::SensorKind::Spi:
        pinMode(s.pin, OUTPUT);
        digitalWrite(s.pin, HIGH);  // chip-select idle
        break;
      case cfg::SensorKind::Uart: Serial2.begin(s.baud, SERIAL_8N1, s.pin, s.txPin); break;
      case cfg::SensorKind::I2c: break;
    }
  }

  // 5) Control loops start disabled with their configured setpoints.
  for (size_t i = 0; i < kLoopCount; i++) {
    const cfg::LoopDef& l = kLoops[i];
    g_pids[i].configure(Pid::Gains{l.kp, l.ki, l.kd}, l.outputMin, l.outputMax, l.reverse);
    g_state.loopSetpoint[i] = l.setpoint;
  }

  // 6) Network configuration (the comms task drives the connection).
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  g_wifi.addAP(WIFI_SSID_PRIMARY, WIFI_PASS_PRIMARY);
  g_wifi.addAP(WIFI_SSID_BACKUP, WIFI_PASS_BACKUP);
  g_mqtt.setCallback(onMessage);
  g_mqtt.setBufferSize(sizeof(g_telemetry) + 128);
  g_mqtt.setKeepAlive(10);
  g_mqtt.setSocketTimeout(2);

  setupWatchdog();
  {
    StateLock lock;
    enterSafeStateLocked(SafeReason::Boot);
  }

  // 7) Tasks: safety first, so the E-stop is armed before anything can move.
  g_safetyTask = xTaskCreateStaticPinnedToCore(safetyTask, "safety", kSafetyStack, nullptr, 5, g_safetyStack, &g_safetyTcb, 1);
  pinMode(cfg::kEstopPin, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(cfg::kEstopPin), onEmergencyStop, cfg::kEstopNormallyClosed ? RISING : FALLING);
  if (kLoopCount > 0) xTaskCreateStaticPinnedToCore(controlTask, "control", kControlStack, nullptr, 4, g_controlStack, &g_controlTcb, 1);
  if (kSensorCount > 0) xTaskCreateStaticPinnedToCore(sensorTask, "sensors", kSensorStack, nullptr, 3, g_sensorStack, &g_sensorTcb, 1);
  xTaskCreateStaticPinnedToCore(commsTask, "comms", kCommsStack, nullptr, 2, g_commsStack, &g_commsTcb, 0);
  if (g_safetyTask == nullptr) halt("falha ao criar a tarefa de segurança");
}

// All work runs in the FreeRTOS tasks above; the Arduino loop task only sleeps.
void loop() { vTaskDelay(portMAX_DELAY); }
`;

function platformioIni(spec: FirmwareSpec): string {
  return `; ${spec.name} — gerado pelo AETHERON OS
[env:${spec.board}]
; Pinned for reproducible builds (Arduino-ESP32 2.0.17). The sources also support Arduino-ESP32 3.x.
platform = espressif32@6.9.0
board = ${spec.board}
framework = arduino
monitor_speed = 115200
lib_deps =
    knolleary/PubSubClient@^2.8
build_unflags =
    -std=gnu++11
build_flags =
    -std=gnu++17
    -Wall
    -Wextra
    ; Loops over empty sensor/loop tables are valid generated code.
    -Wno-type-limits
    -DCORE_DEBUG_LEVEL=1
`;
}

function readme(spec: FirmwareSpec, slug: string): string {
  const topicRoot = spec.topicRoot ?? `aetheron/${slug}`;
  const sensorLine = (s: FirmwareSpec["sensors"][number]): string => {
    const value = s.scale !== 1 || s.offset !== 0 ? ` · valor = bruto × ${s.scale} + ${s.offset}` : "";
    switch (s.kind) {
      case "analog": return `- ${s.name}: analógico, GPIO ${s.pin}${value}`;
      case "digital": return `- ${s.name}: digital, GPIO ${s.pin} (pull-up interno, ativo em LOW)${value}`;
      case "i2c": return `- ${s.name}: I2C 0x${(s.address ?? 0).toString(16)}, registrador 0x${(s.register ?? 0).toString(16)}, ${s.bytes} byte(s)${s.signed ? " com sinal" : ""}${value}`;
      case "spi": return `- ${s.name}: SPI, CS GPIO ${s.pin}, comando 0x${(s.register ?? 0).toString(16)}, ${s.bytes} byte(s)${value}`;
      case "uart": return `- ${s.name}: UART (Serial2) RX ${s.pin} / TX ${s.txPin}, ${s.baud} baud, um número por linha${value}`;
    }
  };

  return `# Firmware · ${spec.name}

ESP32 (${spec.board}) · C++17 · FreeRTOS · PlatformIO — gerado pelo AETHERON OS.

## Compilar e gravar

1. Copie \`include/secrets.example.h\` para \`include/secrets.h\` e preencha Wi-Fi/MQTT (primário e backup).
2. \`pio run -t upload && pio device monitor\`

> **Windows:** o toolchain do ESP32 não funciona em pastas com espaços (ex.: usuário "Meu Nome"). Nesse caso, defina \`PLATFORMIO_CORE_DIR=C:\\pio\` e mantenha o projeto num caminho curto e sem espaços (ex.: \`C:\\projetos\\${slug}\`).

## Arquitetura

\`\`\`
 Núcleo 1 (tempo real)                         Núcleo 0 (rede)
 safety   prio 5  5 ms + ISR  ◄── fila ──────  comms  prio 2  Wi-Fi/MQTT, telemetria
 control  prio 4  PID (${spec.controlLoops.length} malha(s))       comandos
 sensors  prio 3  ${spec.sensors.length} sensor(es)
        │ mutex do estado compartilhado
        ▼
   saídas PWM/digitais          ISR E-stop → registradores GPIO + notifica safety
\`\`\`

- **Orientado a eventos:** comandos MQTT viram mensagens numa fila; só a tarefa *safety* arma, desarma e aciona saídas manuais. A ISR de emergência notifica a tarefa *safety* diretamente.
- **Memória:** tarefas, fila e mutex com alocação estática; nenhuma alocação dinâmica depois do boot; buffers com limite verificado.
- **Watchdog:** cada tarefa está assinada no watchdog de tarefas (${spec.watchdogTimeoutS} s). Uma tarefa travada reinicia o ESP32.

## Camadas de segurança

| Camada | Comportamento |
| --- | --- |
| Parada de emergência (GPIO ${spec.estop.pin}, contato ${spec.estop.contact}) | ISR em IRAM corta os enables (${spec.outputs.filter((o) => o.estopCut).map((o) => `${o.name}/GPIO ${o.pin}`).join(", ")}) direto nos registradores e acorda a tarefa de segurança; trava até \`${topicRoot}/cmd/reset\` com o botão restaurado. Polling com debounce de ${spec.estop.debounceMs} ms como redundância. |
| Fio rompido | Com contato NC, um fio cortado equivale a apertar o botão. |
| Dead-man de comunicação | Sem comando em ${spec.commandTimeoutMs} ms (ou link MQTT caído), todas as saídas vão ao estado seguro e as malhas PID são desligadas. |
| Falha de sensor | ${3} erros seguidos de barramento (ou UART sem leitura por 1 s) invalidam o sensor; uma malha ativa com sensor inválido leva ao estado seguro. |
| Inicialização | Saídas no nível seguro antes de qualquer outra coisa; o sistema começa travado e as malhas desligadas. |
| Rede redundante | Wi-Fi primário/backup (WiFiMulti); broker MQTT primário/backup com failover após 3 falhas; backoff exponencial com jitter; LWT \`offline\` retido. |

> A parada de emergência em firmware **complementa**, e não substitui, um corte físico de energia dos motores (relé/contator em série com o botão), exigido por normas de segurança de máquinas.

## Controle PID

${
  spec.controlLoops.length > 0
    ? spec.controlLoops
        .map(
          (l) =>
            `- **${l.name}**: ${l.sensor} → ${l.output}, setpoint ${l.setpoint}, Kp ${l.kp} · Ki ${l.ki} · Kd ${l.kd}, ${l.rateHz} Hz, saída ${l.outputMin}–${l.outputMax}${l.reverse ? ", ação reversa" : ""}`,
        )
        .join("\n")
    : "- nenhuma malha configurada"
}

Derivada sobre a medição com filtro, anti-windup por integração condicional e saída limitada. As malhas começam desligadas: habilite com \`${topicRoot}/cmd/loop/<malha>\` = \`1\` depois do reset.

## Tópicos MQTT

- \`${topicRoot}/status\`: \`online\` / \`offline\` (retido, LWT)
- \`${topicRoot}/telemetry\`: JSON a cada ${spec.telemetryIntervalMs} ms (saídas, sensores, malhas, motivo do estado seguro, heap mínimo)
- \`${topicRoot}/cmd/out/<saida>\`: valor (PWM 0–255 ou 0/1) para saídas sem malha: ${spec.outputs.map((o) => `\`${o.name}\``).join(", ")}
- \`${topicRoot}/cmd/setpoint/<malha>\` · \`${topicRoot}/cmd/loop/<malha>\` (1 liga, 0 desliga)
- \`${topicRoot}/cmd/ping\`: mantém o dead-man vivo
- \`${topicRoot}/cmd/estop\` · \`${topicRoot}/cmd/reset\`

## Sensores

${spec.sensors.length > 0 ? spec.sensors.map(sensorLine).join("\n") : "- nenhum"}
`;
}

// ── ROS 2 bridge package ───────────────────────────────────────────

function rosPackageName(slug: string): string {
  return `${slug.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "aetheron"}_bridge`;
}

function rosFiles(spec: FirmwareSpec, slug: string): { path: string; content: string }[] {
  const pkg = rosPackageName(slug);
  const base = `ros2/${pkg}`;
  const topicRoot = spec.topicRoot ?? `aetheron/${slug}`;
  const pyList = (items: string[]) => `[${items.map((s) => `"${s}"`).join(", ")}]`;
  const manualOutputs = spec.outputs.filter((o) => !spec.controlLoops.some((l) => l.output === o.name)).map((o) => o.name);

  const packageXml = `<?xml version="1.0"?>
<?xml-model href="http://download.ros.org/schema/package_format3.xsd" schematypens="http://www.w3.org/2001/XMLSchema"?>
<package format="3">
  <name>${pkg}</name>
  <version>0.1.0</version>
  <description>Ponte MQTT ↔ ROS 2 para ${spec.name}, gerada pelo AETHERON OS.</description>
  <maintainer email="engenharia@aetheron.local">Aetheron OS</maintainer>
  <license>Apache-2.0</license>

  <exec_depend>rclpy</exec_depend>
  <exec_depend>std_msgs</exec_depend>
  <exec_depend>launch</exec_depend>
  <exec_depend>launch_ros</exec_depend>
  <exec_depend>python3-paho-mqtt</exec_depend>

  <test_depend>python3-pytest</test_depend>

  <export>
    <build_type>ament_python</build_type>
  </export>
</package>
`;

  const setupPy = `from glob import glob

from setuptools import setup

package_name = "${pkg}"

setup(
    name=package_name,
    version="0.1.0",
    packages=[package_name],
    data_files=[
        ("share/ament_index/resource_index/packages", ["resource/" + package_name]),
        ("share/" + package_name, ["package.xml"]),
        ("share/" + package_name + "/launch", glob("launch/*.launch.py")),
        ("share/" + package_name + "/config", glob("config/*.yaml")),
    ],
    install_requires=["setuptools", "paho-mqtt"],
    zip_safe=True,
    maintainer="Aetheron OS",
    maintainer_email="engenharia@aetheron.local",
    description="Ponte MQTT <-> ROS 2 para ${spec.name}",
    license="Apache-2.0",
    entry_points={"console_scripts": ["bridge = ${pkg}.bridge_node:main"]},
)
`;

  const setupCfg = `[develop]
script_dir=$base/lib/${pkg}
[install]
install_scripts=$base/lib/${pkg}
`;

  const params = `${pkg}:
  ros__parameters:
    mqtt_host: "localhost"
    mqtt_port: 1883
    mqtt_user: ""
    topic_root: "${topicRoot}"
    # Heartbeat keeps the firmware dead-man alive only while ROS commands keep arriving.
    heartbeat_hz: 5.0
    command_timeout_s: ${(spec.commandTimeoutMs / 1000).toFixed(1)}
`;

  const launch = `from launch import LaunchDescription
from launch.substitutions import PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.substitutions import FindPackageShare


def generate_launch_description() -> LaunchDescription:
    params = PathJoinSubstitution([FindPackageShare("${pkg}"), "config", "params.yaml"])
    return LaunchDescription(
        [
            Node(
                package="${pkg}",
                executable="bridge",
                name="${pkg}",
                namespace="${slug.replace(/-/g, "_")}",
                parameters=[params],
                output="screen",
                respawn=True,
                respawn_delay=2.0,
            )
        ]
    )
`;

  const node = `"""Ponte MQTT <-> ROS 2 para ${spec.name} (gerada pelo AETHERON OS).

Tópicos ROS (relativos ao namespace do nó):
  publica   telemetry (std_msgs/String, JSON do firmware)
            status (std_msgs/String: online/offline)
            sensors/<nome> (std_msgs/Float32)
            loops/<malha>/output (std_msgs/Float32)
  assina    cmd/<saida> (std_msgs/Int32)
            setpoint/<malha> (std_msgs/Float32)
            loop_enable/<malha> (std_msgs/Bool)
            estop, reset (std_msgs/Empty)

Segurança: o heartbeat MQTT (cmd/ping) só é enviado enquanto chegam comandos ROS dentro de
command_timeout_s. Se a pilha ROS parar, o dead-man do firmware leva as saídas ao estado seguro.
A senha MQTT vem da variável de ambiente AETHERON_MQTT_PASS, nunca de arquivo versionado.
"""

import json
import os
import threading
import time

import paho.mqtt.client as mqtt
import rclpy
from rclpy.node import Node
from std_msgs.msg import Bool, Empty, Float32, Int32, String

MANUAL_OUTPUTS = ${pyList(manualOutputs)}
SENSORS = ${pyList(spec.sensors.map((s) => s.name))}
LOOPS = ${pyList(spec.controlLoops.map((l) => l.name))}


def make_client() -> mqtt.Client:
    # paho-mqtt 2.x requires the callback API version; 1.x does not have it.
    if hasattr(mqtt, "CallbackAPIVersion"):
        return mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    return mqtt.Client()


class AetheronBridge(Node):
    def __init__(self) -> None:
        super().__init__("${pkg}")
        self.declare_parameter("mqtt_host", "localhost")
        self.declare_parameter("mqtt_port", 1883)
        self.declare_parameter("mqtt_user", "")
        self.declare_parameter("topic_root", "${topicRoot}")
        self.declare_parameter("heartbeat_hz", 5.0)
        self.declare_parameter("command_timeout_s", ${(spec.commandTimeoutMs / 1000).toFixed(1)})

        self.root = str(self.get_parameter("topic_root").value).rstrip("/")
        self.command_timeout_s = float(self.get_parameter("command_timeout_s").value)
        self._last_command = 0.0
        self._lock = threading.Lock()

        self.telemetry_pub = self.create_publisher(String, "telemetry", 10)
        self.status_pub = self.create_publisher(String, "status", 10)
        self.sensor_pubs = {name: self.create_publisher(Float32, f"sensors/{name}", 10) for name in SENSORS}
        self.loop_pubs = {name: self.create_publisher(Float32, f"loops/{name}/output", 10) for name in LOOPS}

        for name in MANUAL_OUTPUTS:
            self.create_subscription(Int32, f"cmd/{name}", lambda msg, n=name: self._send(f"cmd/out/{n}", str(msg.data)), 10)
        for name in LOOPS:
            self.create_subscription(Float32, f"setpoint/{name}", lambda msg, n=name: self._send(f"cmd/setpoint/{n}", f"{msg.data:.4f}"), 10)
            self.create_subscription(Bool, f"loop_enable/{name}", lambda msg, n=name: self._send(f"cmd/loop/{n}", "1" if msg.data else "0"), 10)
        self.create_subscription(Empty, "estop", lambda _msg: self._send("cmd/estop", "1"), 10)
        self.create_subscription(Empty, "reset", lambda _msg: self._send("cmd/reset", "1"), 10)

        self.client = make_client()
        user = str(self.get_parameter("mqtt_user").value)
        if user:
            self.client.username_pw_set(user, os.environ.get("AETHERON_MQTT_PASS", ""))
        self.client.on_connect = self._on_connect
        self.client.on_message = self._on_message
        self.client.reconnect_delay_set(min_delay=1, max_delay=30)
        host = str(self.get_parameter("mqtt_host").value)
        port = int(self.get_parameter("mqtt_port").value)
        self.client.connect_async(host, port, keepalive=10)
        self.client.loop_start()

        heartbeat_hz = max(0.5, float(self.get_parameter("heartbeat_hz").value))
        self.create_timer(1.0 / heartbeat_hz, self._heartbeat)
        self.get_logger().info(f"ponte ativa: mqtt://{host}:{port} raiz {self.root}")

    def _send(self, suffix: str, payload: str) -> None:
        with self._lock:
            self._last_command = time.monotonic()
        result = self.client.publish(f"{self.root}/{suffix}", payload, qos=1)
        if result.rc != mqtt.MQTT_ERR_SUCCESS:
            self.get_logger().warning(f"falha ao publicar {suffix}: rc={result.rc}")

    def _heartbeat(self) -> None:
        with self._lock:
            fresh = time.monotonic() - self._last_command <= self.command_timeout_s
        if fresh and self.client.is_connected():
            self.client.publish(f"{self.root}/cmd/ping", "1", qos=0)

    def _on_connect(self, client, _userdata, _flags, reason_code, _properties=None) -> None:
        if reason_code == 0 or getattr(reason_code, "is_failure", True) is False:
            client.subscribe([(f"{self.root}/telemetry", 0), (f"{self.root}/status", 1)])
            self.get_logger().info("MQTT conectado")
        else:
            self.get_logger().error(f"MQTT recusou a conexão: {reason_code}")

    def _on_message(self, _client, _userdata, message) -> None:
        payload = message.payload.decode("utf-8", errors="replace")
        if message.topic.endswith("/status"):
            self.status_pub.publish(String(data=payload))
            return
        self.telemetry_pub.publish(String(data=payload))
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            self.get_logger().warning("telemetria inválida descartada")
            return
        for name, value in (data.get("sensors") or {}).items():
            if name in self.sensor_pubs and isinstance(value, (int, float)):
                self.sensor_pubs[name].publish(Float32(data=float(value)))
        for name, loop in (data.get("loops") or {}).items():
            if name in self.loop_pubs and isinstance(loop, dict) and isinstance(loop.get("output"), (int, float)):
                self.loop_pubs[name].publish(Float32(data=float(loop["output"])))

    def destroy_node(self) -> None:
        self.client.loop_stop()
        self.client.disconnect()
        super().destroy_node()


def main(args=None) -> None:
    rclpy.init(args=args)
    node = AetheronBridge()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == "__main__":
    main()
`;

  const rosReadme = `# ROS 2 · ${pkg}

Ponte entre o firmware de **${spec.name}** (MQTT) e o ROS 2 (Humble ou mais recente), gerada pelo AETHERON OS.
Use para teleoperação, gravação com \`ros2 bag\`, visualização no RViz e para ligar um controlador de navegação
às saídas do robô.

\`\`\`
 [Nav2 / teleop / seu nó]  ──ROS 2──►  ${pkg}  ──MQTT──►  ESP32 (${spec.board})
        ▲                                  │
        └──── sensors/*, loops/*, telemetry ◄┘
\`\`\`

## Instalar

\`\`\`bash
cd ~/ros2_ws/src && cp -r <projeto>/ros2/${pkg} .
cd ~/ros2_ws && rosdep install --from-paths src -y --ignore-src
colcon build --packages-select ${pkg} && source install/setup.bash
\`\`\`

## Executar

\`\`\`bash
export AETHERON_MQTT_PASS='senha-do-broker'
ros2 launch ${pkg} bridge.launch.py
\`\`\`

Ajuste \`config/params.yaml\` (broker, usuário, raiz \`${topicRoot}\`).

## Tópicos

| Tópico | Tipo | Direção |
| --- | --- | --- |
${manualOutputs.map((o) => `| \`cmd/${o}\` | std_msgs/Int32 | ROS → robô |`).join("\n")}
${spec.controlLoops.map((l) => `| \`setpoint/${l.name}\` · \`loop_enable/${l.name}\` | Float32 · Bool | ROS → robô |`).join("\n")}
| \`estop\` · \`reset\` | std_msgs/Empty | ROS → robô |
${spec.sensors.map((s) => `| \`sensors/${s.name}\` | std_msgs/Float32 | robô → ROS |`).join("\n")}
${spec.controlLoops.map((l) => `| \`loops/${l.name}/output\` | std_msgs/Float32 | robô → ROS |`).join("\n")}
| \`telemetry\` · \`status\` | std_msgs/String | robô → ROS |

## Segurança

O heartbeat MQTT só é enviado enquanto chegam comandos ROS (janela de ${(spec.commandTimeoutMs / 1000).toFixed(1)} s).
Se o ROS, a rede ou este nó caírem, o dead-man do firmware desliga as saídas. O nó reinicia sozinho (\`respawn\`).
`;

  return [
    { path: `${base}/package.xml`, content: packageXml },
    { path: `${base}/setup.py`, content: setupPy },
    { path: `${base}/setup.cfg`, content: setupCfg },
    { path: `${base}/resource/${pkg}`, content: "" },
    { path: `${base}/${pkg}/__init__.py`, content: "" },
    { path: `${base}/${pkg}/bridge_node.py`, content: node },
    { path: `${base}/launch/bridge.launch.py`, content: launch },
    { path: `${base}/config/params.yaml`, content: params },
    { path: `${base}/README.md`, content: rosReadme },
  ];
}

export function firmwareFilesFromSpec(spec: FirmwareSpec): { path: string; content: string }[] {
  const slug = cadSlug(spec.name);
  const base = `firmware/${slug}`;
  return [
    { path: `${base}/platformio.ini`, content: platformioIni(spec) },
    { path: `${base}/src/main.cpp`, content: MAIN_CPP },
    { path: `${base}/include/config.h`, content: configHeader(spec, slug) },
    { path: `${base}/include/pid.hpp`, content: PID_HPP },
    { path: `${base}/include/secrets.example.h`, content: SECRETS_EXAMPLE },
    { path: `${base}/.gitignore`, content: "include/secrets.h\n.pio/\n" },
    { path: `${base}/README.md`, content: readme(spec, slug) },
    ...rosFiles(spec, slug),
  ];
}
