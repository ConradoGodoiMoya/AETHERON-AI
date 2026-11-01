import { COMPONENT_BY_ID } from "./catalog";
import type { Analysis } from "./electrical";
import type { ComponentDef, PinDef, PlacedPart } from "./types";

/**
 * Síntese de código em tempo real a partir da bancada.
 *
 * Protocolo comum entre o firmware e o ROS 2:
 *   MCU → PC   uma linha JSON por ciclo: {"dht22_1":{"t":24.1,"h":51.0},"hcsr04_1":{"cm":37.2}}
 *   PC → MCU   "chave=valor\n" (ex.: "servo_1=90", "motor_1=-180", "rele_1=1")
 * O firmware usa as ligações reais (pino do componente → pino do MCU) feitas com os fios.
 */

export interface GeneratedCode {
  target: string | null;
  cpp: string;
  ros: string;
  warnings: string[];
}

interface Binding {
  part: PlacedPart;
  def: ComponentDef;
  key: string;
  /** Component pin id → MCU pin code ("18", "A0", "PA5", BCM number on SBCs). */
  pins: Map<string, string>;
}

type Platform = "esp32" | "esp8266" | "avr" | "stm32" | "rp2040" | "arm" | "sbc";

function platformOf(def: ComponentDef): Platform {
  const f = `${def.family} ${def.name}`.toLowerCase();
  if (f.includes("sbc") || (f.includes("raspberry pi") && !f.includes("pico")) || f.includes("jetson")) return "sbc";
  if (f.includes("esp8266")) return "esp8266";
  if (f.includes("esp")) return "esp32";
  if (f.includes("stm32")) return "stm32";
  if (f.includes("rp2040") || f.includes("rp2350") || f.includes("pico")) return "rp2040";
  if (f.includes("avr") || f.includes("5v")) return "avr";
  return "arm";
}

const ident = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18) || "dev";

function bindings(parts: PlacedPart[], analysis: Analysis, mcuUid: string): Binding[] {
  const counters = new Map<string, number>();
  const out: Binding[] = [];
  for (const part of parts) {
    if (part.uid === mcuUid || part.damaged) continue;
    const def = COMPONENT_BY_ID.get(part.defId);
    if (!def || def.code.kind === "none") continue;
    const pins = new Map<string, string>();
    for (const net of analysis.nets) {
      const mcuPin = net.pins.find((p) => p.uid === mcuUid && p.pin.code !== undefined);
      if (!mcuPin) continue;
      for (const p of net.pins) if (p.uid === part.uid) pins.set(p.pin.id, mcuPin.pin.code as string);
    }
    if (pins.size === 0) continue;
    const base = ident(def.name.split(" (")[0].split(" ").slice(0, 2).join("_"));
    const n = (counters.get(base) ?? 0) + 1;
    counters.set(base, n);
    out.push({ part, def, key: `${base}_${n}`, pins });
  }
  return out;
}

const pinOf = (b: Binding, ...ids: string[]) => ids.map((id) => b.pins.get(id)).find((v) => v !== undefined);
const firstSignal = (b: Binding, kinds: PinDef["kind"][]) => b.def.pins.find((p) => kinds.includes(p.kind) && b.pins.has(p.id));

interface CppParts {
  includes: Set<string>;
  globals: string[];
  setup: string[];
  read: string[];
  commands: string[];
  loop: string[];
}

function emitCpp(b: Binding, platform: Platform, c: CppParts, warnings: string[]): void {
  const k = b.key;
  const kind = b.def.code.kind;
  const field = (name: string, expr: string) => `  emit("${k}", "${name}", ${expr});`;

  switch (kind) {
    case "dht": {
      const pin = pinOf(b, "DATA");
      if (!pin) return;
      c.includes.add("#include <DHT.h>");
      c.globals.push(`DHT ${k}(${pin}, ${b.def.name.includes("DHT11") ? "DHT11" : b.def.name.includes("DHT21") ? "DHT21" : "DHT22"});`);
      c.setup.push(`  ${k}.begin();`);
      c.read.push(field("t", `${k}.readTemperature()`), field("h", `${k}.readHumidity()`));
      return;
    }
    case "onewire_temp": {
      const pin = pinOf(b, "DQ");
      if (!pin) return;
      c.includes.add("#include <OneWire.h>").add("#include <DallasTemperature.h>");
      c.globals.push(`OneWire ${k}_bus(${pin});`, `DallasTemperature ${k}(&${k}_bus);`);
      c.setup.push(`  ${k}.begin();`, `  ${k}.setWaitForConversion(false);`, `  ${k}.requestTemperatures();`);
      c.read.push(field("t", `${k}.getTempCByIndex(0)`), `  ${k}.requestTemperatures();`);
      return;
    }
    case "i2c": {
      const sda = pinOf(b, "SDA", "SIOD");
      const scl = pinOf(b, "SCL", "SIOC");
      if (!sda || !scl) {
        warnings.push(`${k}: ligue SDA e SCL ao microcontrolador.`);
        return;
      }
      c.includes.add("#include <Wire.h>");
      c.setup.unshift(platform === "esp32" || platform === "esp8266" ? `  Wire.begin(${sda}, ${scl});` : "  Wire.begin();");
      const addr = `0x${(b.def.code.i2cAddress ?? 0).toString(16).padStart(2, "0")}`;
      const lib = b.def.code.library;
      if (lib === "Adafruit_MPU6050") {
        c.includes.add("#include <Adafruit_MPU6050.h>");
        c.globals.push(`Adafruit_MPU6050 ${k};`, `bool ${k}_ok = false;`);
        c.setup.push(`  ${k}_ok = ${k}.begin(${addr});`);
        c.read.push(`  if (${k}_ok) {`, `    sensors_event_t a, g, temp;`, `    ${k}.getEvent(&a, &g, &temp);`, `  ${field("ax", "a.acceleration.x")}`, `  ${field("ay", "a.acceleration.y")}`, `  ${field("az", "a.acceleration.z")}`, `  ${field("gz", "g.gyro.z")}`, "  }");
      } else if (lib === "Adafruit_BME280" || lib === "Adafruit_BMP280") {
        c.includes.add(`#include <${lib}.h>`);
        c.globals.push(`${lib} ${k};`, `bool ${k}_ok = false;`);
        c.setup.push(`  ${k}_ok = ${k}.begin(${addr});`);
        c.read.push(`  if (${k}_ok) {`, `  ${field("t", `${k}.readTemperature()`)}`, `  ${field("p_hpa", `${k}.readPressure() / 100.0f`)}`, ...(lib === "Adafruit_BME280" ? [`  ${field("h", `${k}.readHumidity()`)}`] : []), "  }");
      } else if (lib === "Adafruit_VL53L0X") {
        c.includes.add("#include <Adafruit_VL53L0X.h>");
        c.globals.push(`Adafruit_VL53L0X ${k};`, `bool ${k}_ok = false;`);
        c.setup.push(`  ${k}_ok = ${k}.begin();`);
        c.read.push(`  if (${k}_ok) {`, `    VL53L0X_RangingMeasurementData_t m;`, `    ${k}.rangingTest(&m, false);`, `    if (m.RangeStatus != 4) emit("${k}", "mm", m.RangeMilliMeter);`, "  }");
      } else if (lib === "Adafruit_INA219") {
        c.includes.add("#include <Adafruit_INA219.h>");
        c.globals.push(`Adafruit_INA219 ${k}(${addr});`, `bool ${k}_ok = false;`);
        c.setup.push(`  ${k}_ok = ${k}.begin();`);
        c.read.push(`  if (${k}_ok) {`, `  ${field("v", `${k}.getBusVoltage_V()`)}`, `  ${field("ma", `${k}.getCurrent_mA()`)}`, "  }");
      } else if (lib === "Adafruit_BNO055") {
        c.includes.add("#include <Adafruit_BNO055.h>");
        c.globals.push(`Adafruit_BNO055 ${k}(55, ${addr});`, `bool ${k}_ok = false;`);
        c.setup.push(`  ${k}_ok = ${k}.begin();`);
        c.read.push(`  if (${k}_ok) {`, `    sensors_event_t e;`, `    ${k}.getEvent(&e);`, `  ${field("yaw", "e.orientation.x")}`, `  ${field("pitch", "e.orientation.y")}`, `  ${field("roll", "e.orientation.z")}`, "  }");
      } else {
        c.read.push(`  Wire.beginTransmission(${addr});`, `  emit("${k}", "online", Wire.endTransmission() == 0 ? 1 : 0);`);
      }
      return;
    }
    case "analog_in": {
      for (const p of b.def.pins.filter((q) => q.kind === "analog" && b.pins.has(q.id))) {
        c.read.push(field(ident(p.label), `analogRead(${b.pins.get(p.id)})`));
      }
      return;
    }
    case "digital_in": {
      for (const p of b.def.pins.filter((q) => (q.kind === "signal" || q.kind === "passive") && b.pins.has(q.id))) {
        const pin = b.pins.get(p.id) as string;
        c.setup.push(`  pinMode(${pin}, INPUT_PULLUP);`);
        c.read.push(field(ident(p.label), `digitalRead(${pin})`));
      }
      return;
    }
    case "digital_out":
    case "pwm_out": {
      const out = b.def.pins.filter((q) => q.kind !== "ground" && b.pins.has(q.id));
      out.forEach((p) => {
        const pin = b.pins.get(p.id) as string;
        const cmd = out.length > 1 ? `${k}_${ident(p.label)}` : k;
        c.globals.push(`int32_t ${cmd}_state = 0;`);
        c.setup.push(`  pinMode(${pin}, OUTPUT);`, `  digitalWrite(${pin}, LOW);`);
        c.commands.push(
          kind === "pwm_out"
            ? `  if (strcmp(key, "${cmd}") == 0) { ${cmd}_state = constrain((int32_t)value, 0, 255); analogWrite(${pin}, ${cmd}_state); return; }`
            : `  if (strcmp(key, "${cmd}") == 0) { ${cmd}_state = value > 0.5f ? 1 : 0; digitalWrite(${pin}, ${cmd}_state ? HIGH : LOW); return; }`,
        );
        c.read.push(`  emit("${cmd}", "state", ${cmd}_state);`);
      });
      return;
    }
    case "servo": {
      const pin = pinOf(b, "SIG");
      if (!pin) return;
      c.includes.add(platform === "esp32" ? "#include <ESP32Servo.h>" : "#include <Servo.h>");
      c.globals.push(`Servo ${k};`, `int32_t ${k}_deg = 90;`);
      c.setup.push(`  ${k}.attach(${pin});`, `  ${k}.write(${k}_deg);`);
      c.commands.push(`  if (strcmp(key, "${k}") == 0) { ${k}_deg = constrain((int32_t)value, 0, 180); ${k}.write(${k}_deg); return; }`);
      c.read.push(`  emit("${k}", "deg", ${k}_deg);`);
      return;
    }
    case "stepper": {
      c.includes.add("#include <AccelStepper.h>");
      const step = pinOf(b, "STEP");
      const dir = pinOf(b, "DIR");
      const coils = ["IN1", "IN3", "IN2", "IN4"].map((id) => b.pins.get(id));
      if (step && dir) {
        c.globals.push(`AccelStepper ${k}(AccelStepper::DRIVER, ${step}, ${dir});`);
        const en = pinOf(b, "EN");
        if (en) c.setup.push(`  pinMode(${en}, OUTPUT);`, `  digitalWrite(${en}, LOW);  // driver habilitado (ativo em LOW)`);
      } else if (coils.every(Boolean)) {
        c.globals.push(`AccelStepper ${k}(AccelStepper::FULL4WIRE, ${coils.join(", ")});`);
      } else {
        warnings.push(`${k}: ligue STEP e DIR (ou IN1–IN4) ao microcontrolador.`);
        return;
      }
      c.setup.push(`  ${k}.setMaxSpeed(1000);`, `  ${k}.setAcceleration(500);`);
      c.commands.push(`  if (strcmp(key, "${k}") == 0) { ${k}.moveTo((long)value); return; }`);
      c.loop.push(`  ${k}.run();`);
      c.read.push(`  emit("${k}", "pos", ${k}.currentPosition());`);
      return;
    }
    case "dc_driver": {
      const pwm = pinOf(b, "PWMA", "ENA", "EN1", "RPWM", "PWM");
      const in1 = pinOf(b, "AIN1", "IN1");
      const in2 = pinOf(b, "AIN2", "IN2");
      const lpwm = pinOf(b, "LPWM");
      const enables = ["STBY", "R_EN", "L_EN"].map((id) => b.pins.get(id)).filter((v): v is string => v !== undefined);
      if (!pwm && !(in1 && in2)) {
        warnings.push(`${k}: ligue PWM/ENA e IN1/IN2 (ou RPWM/LPWM) ao microcontrolador.`);
        return;
      }
      for (const p of [pwm, in1, in2, lpwm, ...enables].filter((v): v is string => v !== undefined)) c.setup.push(`  pinMode(${p}, OUTPUT);`);
      for (const e of enables) c.setup.push(`  digitalWrite(${e}, HIGH);`);
      c.globals.push(`int32_t ${k}_speed = 0;`);
      const body = lpwm
        ? `analogWrite(${pwm}, ${k}_speed > 0 ? ${k}_speed : 0); analogWrite(${lpwm}, ${k}_speed < 0 ? -${k}_speed : 0);`
        : pwm && in1 && in2
          ? `digitalWrite(${in1}, ${k}_speed >= 0 ? HIGH : LOW); digitalWrite(${in2}, ${k}_speed >= 0 ? LOW : HIGH); analogWrite(${pwm}, abs(${k}_speed));`
          : in1 && in2
            ? `analogWrite(${in1}, ${k}_speed > 0 ? ${k}_speed : 0); analogWrite(${in2}, ${k}_speed < 0 ? -${k}_speed : 0);`
            : `analogWrite(${pwm}, abs(${k}_speed));`;
      c.commands.push(`  if (strcmp(key, "${k}") == 0) { ${k}_speed = constrain((int32_t)value, -255, 255); ${body} return; }`);
      c.read.push(`  emit("${k}", "speed", ${k}_speed);`);
      return;
    }
    case "ultrasonic": {
      const trig = pinOf(b, "TRIG");
      const echo = pinOf(b, "ECHO");
      if (!trig || !echo) return;
      c.setup.push(`  pinMode(${trig}, OUTPUT);`, `  pinMode(${echo}, INPUT);`);
      c.globals.push(
        `float ${k}_cm() {`,
        `  digitalWrite(${trig}, LOW); delayMicroseconds(2);`,
        `  digitalWrite(${trig}, HIGH); delayMicroseconds(10); digitalWrite(${trig}, LOW);`,
        `  const unsigned long us = pulseIn(${echo}, HIGH, 25000UL);  // timeout ≈ 4 m`,
        `  return us == 0 ? NAN : us / 58.0f;`,
        "}",
      );
      c.read.push(field("cm", `${k}_cm()`));
      return;
    }
    case "uart": {
      const tx = pinOf(b, "TX", "TXD", "DATA");
      const rx = pinOf(b, "RX", "RXD");
      if (!tx) {
        warnings.push(`${k}: ligue o TX do módulo a um pino RX do microcontrolador.`);
        return;
      }
      const baud = b.def.name.includes("LiDAR") || b.def.family.includes("LiDAR") ? 115200 : 9600;
      if (platform === "esp32") {
        c.setup.push(`  Serial2.begin(${baud}, SERIAL_8N1, ${tx}, ${rx ?? -1});`);
        c.globals.push(`HardwareSerial& ${k}_port = Serial2;`);
      } else if (platform === "avr") {
        c.includes.add("#include <SoftwareSerial.h>");
        c.globals.push(`SoftwareSerial ${k}_port(${tx}, ${rx ?? tx});`);
        c.setup.push(`  ${k}_port.begin(${baud});`);
      } else {
        c.globals.push(`HardwareSerial& ${k}_port = Serial1;`);
        c.setup.push(`  Serial1.begin(${baud});`);
      }
      c.globals.push(`uint32_t ${k}_bytes = 0;`);
      c.loop.push(`  while (${k}_port.available() > 0) { ${k}_port.read(); ${k}_bytes++; }`);
      c.read.push(`  emit("${k}", "bytes", ${k}_bytes);`);
      return;
    }
    case "neopixel": {
      const pin = pinOf(b, "DIN");
      if (!pin) return;
      const count = Number(/(\d+)\s*LEDs?/.exec(b.def.name)?.[1] ?? (b.def.name.includes("8x8") ? 64 : b.def.name.includes("16x16") ? 256 : 1));
      c.includes.add("#include <Adafruit_NeoPixel.h>");
      c.globals.push(`Adafruit_NeoPixel ${k}(${count}, ${pin}, NEO_GRB + NEO_KHZ800);`, `int32_t ${k}_level = 0;`);
      c.setup.push(`  ${k}.begin();`, `  ${k}.setBrightness(64);`, `  ${k}.show();`);
      c.commands.push(`  if (strcmp(key, "${k}") == 0) { ${k}_level = constrain((int32_t)value, 0, 255); ${k}.fill(${k}.Color(${k}_level, ${k}_level, ${k}_level)); ${k}.show(); return; }`);
      c.read.push(`  emit("${k}", "level", ${k}_level);`);
      return;
    }
    case "hx711": {
      const dt = pinOf(b, "DT");
      const sck = pinOf(b, "SCK");
      if (!dt || !sck) return;
      c.includes.add("#include <HX711.h>");
      c.globals.push(`HX711 ${k};`);
      c.setup.push(`  ${k}.begin(${dt}, ${sck});`);
      c.read.push(`  if (${k}.is_ready()) emit("${k}", "raw", (float)${k}.read());`);
      return;
    }
    case "spi": {
      const cs = pinOf(b, "CS", "CSN", "NSS", "SCS", "SDA");
      if (!cs) return;
      c.includes.add("#include <SPI.h>");
      if (!c.setup.includes("  SPI.begin();")) c.setup.push("  SPI.begin();");
      c.setup.push(`  pinMode(${cs}, OUTPUT);`, `  digitalWrite(${cs}, HIGH);  // ${b.def.name}: CS inativo`);
      c.read.push(`  emit("${k}", "cs", digitalRead(${cs}));`);
      return;
    }
    default:
      return;
  }
}

function cppFor(mcu: ComponentDef, platform: Platform, list: Binding[], warnings: string[]): string {
  const c: CppParts = { includes: new Set(["#include <Arduino.h>"]), globals: [], setup: [], read: [], commands: [], loop: [] };
  for (const b of list) emitCpp(b, platform, c, warnings);
  const dedupSetup = c.setup.filter((line, i) => !line.startsWith("  Wire.begin") || c.setup.findIndex((l) => l.startsWith("  Wire.begin")) === i);

  return `// Firmware gerado pela Bancada Aetheron — ${mcu.name}
// Protocolo: telemetria JSON por linha (115200 baud) e comandos "chave=valor".
${[...c.includes].join("\n")}

${c.globals.join("\n")}${c.globals.length ? "\n" : ""}
static bool g_first = true;
static const char* g_group = nullptr;  // device literal currently open in the JSON line

/** Writes one numeric field, grouping fields of the same device into a JSON object. */
static void emit(const char* device, const char* name, float value) {
  if (g_group == nullptr || strcmp(g_group, device) != 0) {
    if (g_group != nullptr) Serial.print('}');
    Serial.print(g_first ? "" : ",");
    Serial.print('"');
    Serial.print(device);
    Serial.print("\\":{");
    g_group = device;
    g_first = false;
  } else {
    Serial.print(',');
  }
  Serial.print('"');
  Serial.print(name);
  Serial.print("\\":");
  if (isnan(value)) Serial.print("null");
  else Serial.print(value, 3);
}

static void handleCommand(const char* key, float value) {
${c.commands.join("\n") || "  (void)key;\n  (void)value;"}
}

static void pollCommands() {
  static char line[48];
  static size_t len = 0;
  while (Serial.available() > 0) {
    const char ch = static_cast<char>(Serial.read());
    if (ch == '\\n' || ch == '\\r') {
      if (len == 0) continue;
      line[len] = '\\0';
      len = 0;
      char* eq = strchr(line, '=');
      if (eq == nullptr) continue;
      *eq = '\\0';
      handleCommand(line, strtof(eq + 1, nullptr));
    } else if (len < sizeof(line) - 1) {
      line[len++] = ch;
    } else {
      len = 0;  // overlong command: discard
    }
  }
}

void setup() {
  Serial.begin(115200);
${dedupSetup.join("\n")}
}

void loop() {
  pollCommands();
${c.loop.join("\n")}${c.loop.length ? "\n" : ""}  static uint32_t lastReport = 0;
  if (millis() - lastReport >= 100) {
    lastReport = millis();
    g_first = true;
    g_group = nullptr;
    Serial.print('{');
${c.read.map((l) => `  ${l}`).join("\n")}
    if (g_group != nullptr) Serial.print('}');
    Serial.println('}');
  }
}
`;
}

function rosSerialBridge(mcu: ComponentDef, list: Binding[]): string {
  const actuators = list.filter((b) => ["digital_out", "pwm_out", "servo", "stepper", "dc_driver", "neopixel"].includes(b.def.code.kind)).map((b) => b.key);
  return `"""Nó ROS 2 gerado pela Bancada Aetheron — ponte serial com ${mcu.name}.

Publica   sensors/<dispositivo>/<campo> (std_msgs/Float32) e telemetry (std_msgs/String, JSON)
Assina    cmd/<atuador> (std_msgs/Float32) → envia "atuador=valor" ao microcontrolador
Executar: ros2 run <pacote> bench_bridge --ros-args -p port:=/dev/ttyUSB0
"""

import json

import rclpy
import serial
from rclpy.node import Node
from rclpy.publisher import Publisher
from std_msgs.msg import Float32, String

ACTUATORS = [${actuators.map((a) => `"${a}"`).join(", ")}]


class BenchBridge(Node):
    def __init__(self) -> None:
        super().__init__("bench_bridge")
        self.declare_parameter("port", "/dev/ttyUSB0")
        self.declare_parameter("baud", 115200)
        port = str(self.get_parameter("port").value)
        baud = int(self.get_parameter("baud").value)
        self.link = serial.Serial(port, baud, timeout=0)
        self.buffer = b""
        self.telemetry = self.create_publisher(String, "telemetry", 10)
        self.sensor_pubs: dict[str, Publisher] = {}
        for name in ACTUATORS:
            self.create_subscription(Float32, f"cmd/{name}", lambda msg, n=name: self.send(n, msg.data), 10)
        self.create_timer(0.01, self.poll)
        self.get_logger().info(f"ponte serial em {port} @ {baud}")

    def send(self, name: str, value: float) -> None:
        self.link.write(f"{name}={value:.3f}\\n".encode("ascii"))

    def poll(self) -> None:
        self.buffer += self.link.read(self.link.in_waiting or 1)
        while b"\\n" in self.buffer:
            raw, self.buffer = self.buffer.split(b"\\n", 1)
            line = raw.decode("utf-8", errors="replace").strip()
            if not line.startswith("{"):
                continue
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                self.get_logger().warning("linha de telemetria inválida descartada")
                continue
            self.telemetry.publish(String(data=line))
            for device, fields in data.items():
                for field, value in (fields or {}).items():
                    if isinstance(value, (int, float)):
                        topic = f"sensors/{device}/{field}"
                        if topic not in self.sensor_pubs:
                            self.sensor_pubs[topic] = self.create_publisher(Float32, topic, 10)
                        self.sensor_pubs[topic].publish(Float32(data=float(value)))

    def destroy_node(self) -> None:
        self.link.close()
        super().destroy_node()


def main(args=None) -> None:
    rclpy.init(args=args)
    node = BenchBridge()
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
}

function rosSbc(mcu: ComponentDef, list: Binding[], warnings: string[]): string {
  const imports = new Set<string>();
  const init: string[] = [];
  const reads: string[] = [];
  const subs: string[] = [];
  for (const b of list) {
    const k = b.key;
    const kind = b.def.code.kind;
    if (kind === "digital_out" || kind === "pwm_out") {
      const p = firstSignal(b, ["signal", "power_in", "passive"]);
      if (!p) continue;
      imports.add(kind === "pwm_out" ? "PWMOutputDevice" : "DigitalOutputDevice");
      init.push(`        self.${k} = ${kind === "pwm_out" ? "PWMOutputDevice" : "DigitalOutputDevice"}(${b.pins.get(p.id)})`);
      subs.push(`        self.create_subscription(Float32, "cmd/${k}", lambda m: setattr(self.${k}, "value", ${kind === "pwm_out" ? "max(0.0, min(1.0, m.data / 255.0))" : "1 if m.data > 0.5 else 0"}), 10)`);
    } else if (kind === "digital_in") {
      const p = firstSignal(b, ["signal", "passive"]);
      if (!p) continue;
      imports.add("DigitalInputDevice");
      init.push(`        self.${k} = DigitalInputDevice(${b.pins.get(p.id)}, pull_up=True)`);
      reads.push(`        self.publish("${k}", "state", float(self.${k}.value))`);
    } else if (kind === "servo") {
      const pin = pinOf(b, "SIG");
      if (!pin) continue;
      imports.add("AngularServo");
      init.push(`        self.${k} = AngularServo(${pin}, min_angle=0, max_angle=180)`);
      subs.push(`        self.create_subscription(Float32, "cmd/${k}", lambda m: setattr(self.${k}, "angle", max(0.0, min(180.0, m.data))), 10)`);
    } else if (kind === "ultrasonic") {
      const trig = pinOf(b, "TRIG");
      const echo = pinOf(b, "ECHO");
      if (!trig || !echo) continue;
      imports.add("DistanceSensor");
      init.push(`        self.${k} = DistanceSensor(echo=${echo}, trigger=${trig}, max_distance=4)`);
      reads.push(`        self.publish("${k}", "cm", self.${k}.distance * 100.0)`);
    } else if (kind === "analog_in") {
      warnings.push(`${k}: o Raspberry Pi não tem ADC — use um ADS1115 (I2C) para leituras analógicas.`);
    } else if (kind === "i2c") {
      imports.add("SMBus");
      init.push(`        self.${k}_addr = 0x${(b.def.code.i2cAddress ?? 0).toString(16).padStart(2, "0")}`);
      reads.push(`        self.publish("${k}", "online", self.probe(self.${k}_addr))`);
    }
  }
  const gpiozero = [...imports].filter((i) => i !== "SMBus");
  return `"""Nó ROS 2 gerado pela Bancada Aetheron — ${mcu.name} (GPIO direto via gpiozero).

Publica sensors/<dispositivo>/<campo> (std_msgs/Float32); assina cmd/<atuador> (std_msgs/Float32).
"""

import rclpy
from rclpy.node import Node
from rclpy.publisher import Publisher
from std_msgs.msg import Float32
${gpiozero.length ? `from gpiozero import ${gpiozero.join(", ")}\n` : ""}${imports.has("SMBus") ? "from smbus2 import SMBus\n" : ""}

class BenchNode(Node):
    def __init__(self) -> None:
        super().__init__("bench_gpio")
        self.pubs: dict[str, Publisher] = {}
${imports.has("SMBus") ? "        self.bus = SMBus(1)\n" : ""}${init.join("\n")}
${subs.join("\n")}
        self.create_timer(0.1, self.tick)

    def publish(self, device: str, field: str, value: float) -> None:
        topic = f"sensors/{device}/{field}"
        if topic not in self.pubs:
            self.pubs[topic] = self.create_publisher(Float32, topic, 10)
        self.pubs[topic].publish(Float32(data=float(value)))
${imports.has("SMBus") ? `
    def probe(self, address: int) -> float:
        try:
            self.bus.read_byte(address)
            return 1.0
        except OSError:
            return 0.0
` : ""}
    def tick(self) -> None:
${reads.join("\n") || "        return"}


def main(args=None) -> None:
    rclpy.init(args=args)
    node = BenchNode()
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
}

export function generateCode(parts: PlacedPart[], analysis: Analysis): GeneratedCode {
  const live = parts.filter((p) => !p.damaged);
  const mcuPart =
    live.find((p) => {
      const def = COMPONENT_BY_ID.get(p.defId);
      return def?.category === "mcu" && platformOf(def) !== "sbc";
    }) ?? live.find((p) => COMPONENT_BY_ID.get(p.defId)?.category === "mcu");
  const mcu = mcuPart && COMPONENT_BY_ID.get(mcuPart.defId);
  if (!mcuPart || !mcu) {
    const hint = "Adicione um microcontrolador (ESP32, Arduino, STM32, Raspberry Pi…) e ligue os componentes aos pinos dele.";
    return { target: null, cpp: `// ${hint}\n`, ros: `# ${hint}\n`, warnings: [] };
  }
  const platform = platformOf(mcu);
  const list = bindings(live, analysis, mcuPart.uid);
  const warnings: string[] = [];
  if (platform === "sbc") {
    return {
      target: mcu.name,
      cpp: `// ${mcu.name} roda Linux: o controle dos pinos está no nó ROS 2 (aba ao lado), com gpiozero.\n// Para firmware C++ dedicado, adicione um microcontrolador à bancada.\n`,
      ros: rosSbc(mcu, list, warnings),
      warnings,
    };
  }
  const cpp = cppFor(mcu, platform, list, warnings);
  return { target: mcu.name, cpp, ros: rosSerialBridge(mcu, list), warnings };
}
