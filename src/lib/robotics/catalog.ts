import {
  analogDigitalPins,
  analogPins,
  arduino5vPins,
  bldcPins,
  bridgePins,
  dcMotorPins,
  dhtPins,
  digitalPins,
  ESP32_C3_BUSES,
  ESP32_C3_GPIO,
  ESP32_DEVKIT_GPIO,
  ESP32_S3_BUSES,
  ESP32_S3_GPIO,
  esp32Pins,
  esp8266Pins,
  gnd,
  hx711Pins,
  i2cIntPins,
  i2cPins,
  lidarUartPins,
  linearRegPins,
  loadPins,
  mcu3v3Pins,
  motor,
  oneWirePins,
  pas,
  picoPins,
  pin,
  regulatorPins,
  relayPins,
  rpiPins,
  servoPins,
  sigF,
  sigS,
  sourcePins,
  spiPins,
  stepDriverPins,
  stepperPins,
  stm32Pins,
  teensyPins,
  uartPins,
  ultrasonicPins,
  vin,
  vout,
} from "./pins";
import { CATEGORY_LABEL, type Category, type CodeKind, type ComponentDef, type PinDef, type Shape } from "./types";

/**
 * Catálogo de componentes reais. Cada família é declarada uma vez com seu perfil elétrico e
 * expandida nas variantes que existem no mercado (modelos, capacidades, tensões, valores E24…).
 */

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const slug = (s: string) =>
  normalize(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

interface Entry {
  name: string;
  category: Category;
  family: string;
  manufacturer?: string;
  description: string;
  pins: PinDef[];
  shape?: Shape;
  color?: string;
  accent?: string;
  tags?: string[];
  code?: CodeKind;
  i2cAddress?: number;
  library?: string;
  size?: { w: number; h: number };
  mounts?: { x: number; y: number }[];
  ohms?: number;
}

const DEFAULT_LOOK: Record<Category, { shape: Shape; color: string }> = {
  mcu: { shape: "board", color: "#1f2937" },
  sensor: { shape: "module", color: "#1d4ed8" },
  actuator: { shape: "module", color: "#b91c1c" },
  comms: { shape: "module", color: "#0f766e" },
  power: { shape: "module", color: "#1e3a8a" },
  passive: { shape: "chip", color: "#334155" },
  structure: { shape: "chassis", color: "#94a3b8" },
};

const catalog: ComponentDef[] = [];
const ids = new Set<string>();

function add(e: Entry): void {
  let id = slug(e.name);
  for (let n = 2; ids.has(id); n++) id = `${slug(e.name)}-${n}`;
  ids.add(id);
  const look = DEFAULT_LOOK[e.category];
  const manufacturer = e.manufacturer ?? "Genérico";
  const tags = e.tags ?? [];
  catalog.push({
    id,
    name: e.name,
    category: e.category,
    family: e.family,
    manufacturer,
    description: e.description,
    tags,
    pins: e.pins,
    shape: e.shape ?? look.shape,
    color: e.color ?? look.color,
    accent: e.accent,
    size: e.size,
    mounts: e.mounts,
    ohms: e.ohms,
    code: { kind: e.code ?? "none", i2cAddress: e.i2cAddress, library: e.library },
    search: normalize([e.name, e.family, manufacturer, CATEGORY_LABEL[e.category], ...tags].join(" ")),
  });
}

// ═════════════════════════ 1. MICROCONTROLADORES & SoCs ═════════════════════════

const ESPRESSIF = "Espressif";
const esp32Boards: [string, string][] = [
  ["ESP32-DevKitC V4 (WROOM-32E)", "#111827"],
  ["ESP32-DevKitC V4 (WROOM-32UE)", "#111827"],
  ["ESP32-DevKitC (WROVER-E)", "#111827"],
  ["ESP32-DevKitC (WROVER-IE)", "#111827"],
  ["NodeMCU-32S", "#0b1f3a"],
  ["DOIT ESP32 DevKit V1", "#0b1f3a"],
  ["Wemos LOLIN32", "#111827"],
  ["Wemos LOLIN D32", "#111827"],
  ["Wemos LOLIN D32 Pro", "#111827"],
  ["LILYGO TTGO T-Display ESP32", "#0f172a"],
  ["LILYGO T-Beam (ESP32 + LoRa + GPS)", "#0f172a"],
  ["Heltec WiFi LoRa 32 V3", "#0f172a"],
  ["Adafruit HUZZAH32 Feather", "#111827"],
  ["SparkFun ESP32 Thing Plus", "#991b1b"],
  ["M5Stack ATOM Lite", "#1f2937"],
  ["M5Stack Core2", "#1f2937"],
  ["Olimex ESP32-EVB", "#14532d"],
  ["Olimex ESP32-POE-ISO", "#14532d"],
  ["ESP32-PICO-KIT V4.1", "#111827"],
  ["ESP32-WROOM-32 módulo bare", "#334155"],
  ["ESP32-WROOM-32D módulo bare", "#334155"],
  ["ESP32-WROOM-32E módulo bare", "#334155"],
  ["ESP32-WROVER-B módulo bare", "#334155"],
  ["ESP32-WROVER-E módulo bare", "#334155"],
  ["ESP32-SOLO-1 módulo bare", "#334155"],
];
for (const [name, color] of esp32Boards) {
  add({ name, category: "mcu", family: "ESP32", manufacturer: name.includes("Adafruit") ? "Adafruit" : name.includes("SparkFun") ? "SparkFun" : name.includes("LILYGO") ? "LILYGO" : name.includes("Heltec") ? "Heltec" : name.includes("M5Stack") ? "M5Stack" : name.includes("Olimex") ? "Olimex" : name.includes("Wemos") ? "Wemos" : ESPRESSIF, description: "Xtensa LX6 dual-core 240 MHz, Wi-Fi 802.11 b/g/n + Bluetooth 4.2/BLE, lógica 3,3 V (não tolerante a 5 V).", pins: esp32Pins(ESP32_DEVKIT_GPIO), color, accent: "#c0c0c0", tags: ["esp32", "wifi", "bluetooth", "3.3v"] });
}
for (const mem of ["N4", "N8", "N16", "N4R2", "N8R2", "N8R8", "N16R8", "N16R8V", "N4R8", "N32R8V"]) {
  add({ name: `ESP32-S3-WROOM-1-${mem}`, category: "mcu", family: "ESP32-S3", manufacturer: ESPRESSIF, description: `Xtensa LX7 dual-core 240 MHz, Wi-Fi + BLE 5, USB OTG, instruções vetoriais para IA. Memória ${mem}.`, pins: esp32Pins(ESP32_S3_GPIO, ESP32_S3_BUSES, 99), color: "#111827", tags: ["esp32-s3", "wifi", "ble", "ai", "usb"] });
}
for (const name of ["ESP32-S3-DevKitC-1 N8R8", "ESP32-S3-DevKitC-1 N16R8", "ESP32-S3-DevKitM-1", "ESP32-S3-BOX-3", "ESP32-S3-EYE", "Seeed XIAO ESP32S3", "Seeed XIAO ESP32S3 Sense", "LILYGO T-Display-S3", "Adafruit ESP32-S3 Feather", "Arduino Nano ESP32", "Unexpected Maker FeatherS3", "M5Stack AtomS3", "Waveshare ESP32-S3-Zero"]) {
  add({ name, category: "mcu", family: "ESP32-S3", manufacturer: name.split(" ")[0], description: "ESP32-S3 dual-core 240 MHz com Wi-Fi, BLE 5 e USB nativo; lógica 3,3 V.", pins: esp32Pins(ESP32_S3_GPIO, ESP32_S3_BUSES, 99), color: "#111827", tags: ["esp32-s3", "wifi", "ble"] });
}
for (const name of ["ESP32-S2-SOLO", "ESP32-S2-SOLO-U", "ESP32-S2-WROVER", "ESP32-S2-Saola-1", "Wemos LOLIN S2 Mini", "Adafruit ESP32-S2 Feather", "Adafruit QT Py ESP32-S2"]) {
  add({ name, category: "mcu", family: "ESP32-S2", manufacturer: name.split(" ")[0], description: "Xtensa LX7 single-core 240 MHz, Wi-Fi, USB OTG nativo; lógica 3,3 V.", pins: esp32Pins(ESP32_S3_GPIO.slice(0, 20), ESP32_S3_BUSES, 99), color: "#111827", tags: ["esp32-s2", "wifi", "usb"] });
}
for (const name of ["ESP32-C3-MINI-1", "ESP32-C3-MINI-1U", "ESP32-C3-WROOM-02", "ESP32-C3-DevKitM-1", "ESP32-C3-DevKitC-02", "Seeed XIAO ESP32C3", "Wemos LOLIN C3 Mini", "ESP32-C3 SuperMini", "ESP32-C6-DevKitC-1", "ESP32-C6-WROOM-1", "Seeed XIAO ESP32C6", "ESP32-H2-DevKitM-1", "ESP32-C2-DevKitM-1", "ESP32-P4-Function-EV-Board"]) {
  add({ name, category: "mcu", family: name.includes("C6") ? "ESP32-C6" : name.includes("H2") ? "ESP32-H2" : name.includes("P4") ? "ESP32-P4" : "ESP32-C3", manufacturer: name.startsWith("Seeed") ? "Seeed" : name.startsWith("Wemos") ? "Wemos" : ESPRESSIF, description: "SoC RISC-V da Espressif com Wi-Fi/BLE (C6: Wi-Fi 6, Thread/Zigbee; H2: Thread/Zigbee); lógica 3,3 V.", pins: esp32Pins(ESP32_C3_GPIO, ESP32_C3_BUSES, 99), color: "#111827", tags: ["risc-v", "esp32-c3", "wifi", "ble"] });
}
for (const name of ["ESP32-CAM (AI-Thinker, OV2640)", "ESP32-CAM-MB (com programador USB)", "ESP-EYE", "M5Stack TimerCamera X", "Seeed XIAO ESP32S3 Sense (câmera)", "Freenove ESP32-WROVER CAM"]) {
  add({ name, category: "mcu", family: "ESP32-CAM", manufacturer: name.includes("AI-Thinker") ? "AI-Thinker" : name.split(" ")[0], description: "ESP32 com câmera OV2640, PSRAM e slot microSD; alimentação 5 V, lógica 3,3 V.", pins: esp32Pins([0, 2, 4, 12, 13, 14, 15, 16]), color: "#1f2937", tags: ["camera", "visao", "esp32", "ov2640"] });
}
for (const name of ["NodeMCU v2 (ESP-12E, CP2102)", "NodeMCU v3 LoLin (ESP-12E, CH340)", "Wemos D1 Mini", "Wemos D1 Mini Pro", "Wemos D1 R2", "Adafruit Feather HUZZAH ESP8266", "ESP-12F módulo bare", "ESP-12E módulo bare"]) {
  add({ name, category: "mcu", family: "ESP8266", manufacturer: name.includes("Wemos") ? "Wemos" : name.includes("Adafruit") ? "Adafruit" : "Ai-Thinker", description: "Tensilica L106 80/160 MHz com Wi-Fi 802.11 b/g/n; lógica 3,3 V, ADC até 3,3 V no módulo.", pins: esp8266Pins(), color: "#111827", tags: ["esp8266", "wifi"] });
}

// STM32: Nucleo / Discovery / Pill boards and bare chips on breakout.
const stm32Chips = [
  "STM32F030F4P6", "STM32F030C8T6", "STM32F042F6P6", "STM32F072RBT6", "STM32F103C6T6", "STM32F103C8T6", "STM32F103CBT6", "STM32F103RCT6", "STM32F103RET6",
  "STM32F103VET6", "STM32F103ZET6", "STM32F303CCT6", "STM32F401CCU6", "STM32F401CEU6", "STM32F401RET6", "STM32F405RGT6", "STM32F407VET6", "STM32F407VGT6",
  "STM32F407ZGT6", "STM32F411CEU6", "STM32F411RET6", "STM32F429ZIT6", "STM32F446RET6", "STM32F746NGH6", "STM32F767ZIT6", "STM32G030F6P6", "STM32G031K8T6",
  "STM32G071RBT6", "STM32G431CBU6", "STM32G474RET6", "STM32H723ZGT6", "STM32H743VIT6", "STM32H743ZIT6", "STM32H750VBT6", "STM32L031K6T6", "STM32L053R8T6",
  "STM32L073RZT6", "STM32L152RET6", "STM32L432KCU6", "STM32L476RGT6", "STM32L4R5ZIT6", "STM32U575ZIT6", "STM32WB55RGV6", "STM32WL55JCI7", "STM32C031C6T6",
];
for (const chip of stm32Chips) {
  add({ name: `${chip} (breakout)`, category: "mcu", family: `STM32${chip.slice(5, 7)}`, manufacturer: "STMicroelectronics", description: `MCU ARM Cortex-M ${chip}; GPIOs FT tolerantes a 5 V, ADC até 3,6 V.`, pins: stm32Pins(), color: "#0c4a6e", tags: ["stm32", "arm", "cortex-m"] });
}
const stm32Boards = [
  "Blue Pill (STM32F103C8T6)", "Black Pill (STM32F401CCU6)", "Black Pill (STM32F411CEU6)", "Nucleo-F030R8", "Nucleo-F072RB", "Nucleo-F103RB", "Nucleo-F302R8", "Nucleo-F401RE",
  "Nucleo-F411RE", "Nucleo-F446RE", "Nucleo-G071RB", "Nucleo-G431RB", "Nucleo-G474RE", "Nucleo-L053R8", "Nucleo-L073RZ", "Nucleo-L152RE", "Nucleo-L432KC", "Nucleo-L476RG",
  "Nucleo-F429ZI", "Nucleo-F746ZG", "Nucleo-F767ZI", "Nucleo-H743ZI2", "Nucleo-H723ZG", "STM32F4DISCOVERY", "STM32F429I-DISC1", "STM32F746G-DISCO", "STM32H747I-DISCO", "B-L475E-IOT01A",
];
for (const name of stm32Boards) {
  add({ name, category: "mcu", family: "STM32", manufacturer: name.includes("Pill") ? "WeAct" : "STMicroelectronics", description: "Placa de desenvolvimento STM32 (ARM Cortex-M) compatível com STM32duino; GPIOs FT tolerantes a 5 V.", pins: stm32Pins(), color: name.includes("Blue") ? "#1d4ed8" : name.includes("Black") ? "#0a0a0a" : "#f8fafc", accent: "#0c4a6e", tags: ["stm32", "arm", "nucleo"] });
}

// Arduino
const arduino5v: [string, number, number, boolean, string, string, string][] = [
  ["Arduino Uno R3", 14, 6, true, "A4", "A5", "#00878F"],
  ["Arduino Uno R4 Minima", 14, 6, true, "A4", "A5", "#00878F"],
  ["Arduino Uno R4 WiFi", 14, 6, true, "A4", "A5", "#00878F"],
  ["Arduino Nano (ATmega328P)", 14, 8, true, "A4", "A5", "#00878F"],
  ["Arduino Nano Every", 14, 8, true, "A4", "A5", "#00878F"],
  ["Arduino Mega 2560 Rev3", 54, 16, true, "D20", "D21", "#00878F"],
  ["Arduino Leonardo", 14, 6, true, "D2", "D3", "#00878F"],
  ["Arduino Micro", 14, 6, true, "D2", "D3", "#00878F"],
  ["Arduino Pro Mini 5V/16MHz", 14, 8, false, "A4", "A5", "#b91c1c"],
  ["Arduino Ethernet Rev3", 14, 6, true, "A4", "A5", "#00878F"],
  ["Arduino Yún Rev2", 14, 6, true, "D2", "D3", "#00878F"],
  ["SparkFun RedBoard Qwiic", 14, 6, true, "A4", "A5", "#b91c1c"],
  ["Elegoo Uno R3", 14, 6, true, "A4", "A5", "#1e3a8a"],
  ["Seeeduino V4.2", 14, 6, true, "A4", "A5", "#14532d"],
  ["Adafruit Metro 328", 14, 6, true, "A4", "A5", "#111827"],
  ["Pololu A-Star 32U4 Mini", 14, 6, false, "D2", "D3", "#047857"],
];
for (const [name, digital, analog, has3v3, sda, scl, color] of arduino5v) {
  add({ name, category: "mcu", family: "Arduino AVR 5V", manufacturer: name.split(" ")[0], description: "Placa Arduino com lógica de 5 V (AVR/RA4M1); pinos digitais e analógicos toleram até 5,5 V.", pins: arduino5vPins({ digital: Math.min(digital, 24), analog, has3v3, sda, scl }), color, accent: "#e5e7eb", tags: ["arduino", "5v", "avr"] });
}
const arduino3v3: [string, number, number, boolean][] = [
  ["Arduino Due", 24, 12, false], ["Arduino Nano 33 IoT", 14, 8, false], ["Arduino Nano 33 BLE", 14, 8, false], ["Arduino Nano 33 BLE Sense Rev2", 14, 8, false],
  ["Arduino Nano RP2040 Connect", 14, 8, false], ["Arduino MKR WiFi 1010", 15, 7, false], ["Arduino MKR Zero", 15, 7, false], ["Arduino MKR WAN 1310", 15, 7, false],
  ["Arduino Portenta H7", 22, 8, false], ["Arduino GIGA R1 WiFi", 24, 12, false], ["Arduino Nicla Sense ME", 10, 4, false], ["Arduino Pro Mini 3.3V/8MHz", 14, 8, false],
  ["Arduino Zero", 14, 6, false], ["Arduino Nano Matter", 14, 8, false],
];
for (const [name, digital, analog, tolerant] of arduino3v3) {
  add({ name, category: "mcu", family: "Arduino 3.3V", manufacturer: "Arduino", description: "Placa Arduino com lógica de 3,3 V (ARM/nRF/RP2040); pinos NÃO toleram 5 V.", pins: mcu3v3Pins({ digital: Math.min(digital, 20), analog, tolerant5v: tolerant, vinMax: 21 }), color: "#00878F", accent: "#e5e7eb", tags: ["arduino", "3.3v", "arm"] });
}

// Raspberry Pi SBCs & microcontrollers
for (const name of ["Raspberry Pi 3 Model B", "Raspberry Pi 3 Model B+", "Raspberry Pi 3 Model A+", "Raspberry Pi 4 Model B 1GB", "Raspberry Pi 4 Model B 2GB", "Raspberry Pi 4 Model B 4GB", "Raspberry Pi 4 Model B 8GB", "Raspberry Pi 5 2GB", "Raspberry Pi 5 4GB", "Raspberry Pi 5 8GB", "Raspberry Pi 5 16GB", "Raspberry Pi 400", "Raspberry Pi Zero", "Raspberry Pi Zero W", "Raspberry Pi Zero 2 W", "Raspberry Pi CM4 IO Board", "Raspberry Pi CM5 IO Board", "Orange Pi 5", "Orange Pi Zero 2W", "Radxa Rock 5B", "NVIDIA Jetson Nano Developer Kit", "NVIDIA Jetson Orin Nano Super", "BeagleBone Black", "Libre Computer Le Potato"]) {
  add({ name, category: "mcu", family: name.includes("Jetson") ? "NVIDIA Jetson" : name.includes("Raspberry") ? "Raspberry Pi SBC" : "SBC Linux", manufacturer: name.split(" ")[0], description: "Computador de placa única com Linux; header de 40 pinos com GPIO 3,3 V (não tolerante a 5 V). Roda ROS 2 nativamente.", pins: rpiPins(), color: "#15803d", accent: "#fbbf24", tags: ["sbc", "linux", "ros2", "raspberry"] });
}
for (const name of ["Raspberry Pi Pico", "Raspberry Pi Pico H", "Raspberry Pi Pico W", "Raspberry Pi Pico WH", "Raspberry Pi Pico 2", "Raspberry Pi Pico 2 W", "Seeed XIAO RP2040", "Adafruit Feather RP2040", "Adafruit QT Py RP2040", "Pimoroni Tiny 2040", "Waveshare RP2040-Zero", "SparkFun Pro Micro RP2040"]) {
  add({ name, category: "mcu", family: name.includes("2 ") || name.endsWith("2") ? "RP2350" : "RP2040", manufacturer: name.split(" ")[0], description: "Dual-core ARM Cortex-M0+/M33 com PIO; lógica 3,3 V, ADC em GP26–GP28.", pins: picoPins(), color: "#166534", tags: ["rp2040", "pico", "pio"] });
}
for (const name of ["Teensy 4.0", "Teensy 4.1", "Teensy 4.1 com PSRAM", "Teensy MicroMod", "Teensy 3.2", "Teensy LC"]) {
  add({ name, category: "mcu", family: "Teensy", manufacturer: "PJRC", description: "ARM Cortex-M7 600 MHz (4.x); lógica 3,3 V NÃO tolerante a 5 V.", pins: teensyPins(), color: "#14532d", tags: ["teensy", "arm", "audio"] });
}
for (const name of ["Sipeed Longan Nano (GD32VF103)", "Sipeed Maix Bit (K210)", "WCH CH32V003 F4P6 Dev", "WCH CH32V203 Dev", "WCH CH32V307 EVT", "Milk-V Duo", "Milk-V Duo S", "Pine64 Ox64 (BL808)", "Ai-Thinker BL602 (DT-BL10)", "SiFive HiFive1 Rev B"]) {
  add({ name, category: "mcu", family: "RISC-V", manufacturer: name.split(" ")[0], description: "Microcontrolador/SoC RISC-V; lógica 3,3 V.", pins: mcu3v3Pins({ digital: 14, analog: 4 }), color: "#312e81", tags: ["risc-v"] });
}
for (const name of ["Seeed XIAO SAMD21", "Seeed XIAO nRF52840", "Seeed XIAO nRF52840 Sense", "Adafruit Feather M0 Basic", "Adafruit Feather M4 Express", "Adafruit Feather nRF52840 Express", "Adafruit ItsyBitsy M4", "Adafruit Metro M4 Express", "Adafruit Circuit Playground Express", "Adafruit Grand Central M4", "SparkFun Thing Plus SAMD51", "SparkFun MicroMod ATP", "Particle Argon", "Particle Boron LTE", "Particle Photon 2", "BBC micro:bit V2", "Nordic nRF52840 DK", "Nordic nRF5340 DK", "Nordic nRF9160 DK", "Arduino Nano 33 BLE (nRF52840)", "Silicon Labs xG24 Explorer Kit", "TI LaunchPad MSP-EXP430G2ET", "TI LaunchPad CC1352R", "Microchip Curiosity Nano PIC18F", "NXP FRDM-K64F", "NXP MCXN947 FRDM", "Renesas EK-RA4M1"]) {
  add({ name, category: "mcu", family: "ARM/MCU 3.3V", manufacturer: name.split(" ")[0], description: "Placa microcontroladora de 3,3 V (SAMD/nRF/Kinetis/MSP/PIC).", pins: mcu3v3Pins({ digital: 14, analog: 6, vinMax: 6 }), color: "#111827", tags: ["arm", "3.3v"] });
}

// ═════════════════════════ 2. SENSORES ═════════════════════════

type SensorRow = [name: string, family: string, pins: PinDef[], code: CodeKind, extra?: Partial<Entry>];
const sensor = (rows: SensorRow[], description: string, tags: string[], color?: string) => {
  for (const [name, family, pins, code, extra] of rows) add({ name, category: "sensor", family, description, pins, code, tags, color, ...extra });
};

sensor(
  [
    ["MPU-6050 (GY-521)", "IMU 6 DOF", i2cIntPins(5.5, 4), "i2c", { i2cAddress: 0x68, library: "Adafruit_MPU6050", manufacturer: "InvenSense" }],
    ["MPU-6500", "IMU 6 DOF", i2cIntPins(3.6, 4), "i2c", { i2cAddress: 0x68, manufacturer: "InvenSense" }],
    ["MPU-9250 (GY-9250)", "IMU 9 DOF", i2cIntPins(5.5, 4), "i2c", { i2cAddress: 0x68, manufacturer: "InvenSense" }],
    ["ICM-20948 (9 DOF)", "IMU 9 DOF", i2cIntPins(3.6, 4), "i2c", { i2cAddress: 0x69, manufacturer: "TDK" }],
    ["ICM-42688-P", "IMU 6 DOF", i2cIntPins(3.6, 1), "i2c", { i2cAddress: 0x68, manufacturer: "TDK" }],
    ["BMI088", "IMU 6 DOF", i2cIntPins(3.6, 5), "i2c", { i2cAddress: 0x18, manufacturer: "Bosch" }],
    ["BMI160", "IMU 6 DOF", i2cIntPins(3.6, 1), "i2c", { i2cAddress: 0x69, manufacturer: "Bosch" }],
    ["BMI270", "IMU 6 DOF", i2cIntPins(3.6, 1), "i2c", { i2cAddress: 0x68, manufacturer: "Bosch" }],
    ["BNO055 (fusão 9 DOF)", "IMU absoluta", i2cIntPins(5.5, 12), "i2c", { i2cAddress: 0x28, library: "Adafruit_BNO055", manufacturer: "Bosch" }],
    ["BNO085", "IMU absoluta", i2cIntPins(3.6, 10), "i2c", { i2cAddress: 0x4a, manufacturer: "CEVA" }],
    ["BNO086", "IMU absoluta", i2cIntPins(3.6, 10), "i2c", { i2cAddress: 0x4a, manufacturer: "CEVA" }],
    ["LSM6DS3", "IMU 6 DOF", i2cIntPins(5.5, 1), "i2c", { i2cAddress: 0x6a, manufacturer: "STMicroelectronics" }],
    ["LSM6DSOX", "IMU 6 DOF", i2cIntPins(5.5, 1), "i2c", { i2cAddress: 0x6a, manufacturer: "STMicroelectronics" }],
    ["LSM9DS1", "IMU 9 DOF", i2cIntPins(5.5, 4), "i2c", { i2cAddress: 0x6b, manufacturer: "STMicroelectronics" }],
    ["ISM330DHCX", "IMU 6 DOF", i2cIntPins(5.5, 1), "i2c", { i2cAddress: 0x6a, manufacturer: "STMicroelectronics" }],
    ["ADXL345", "Acelerômetro", i2cIntPins(5.5, 1), "i2c", { i2cAddress: 0x53, manufacturer: "Analog Devices" }],
    ["ADXL335 (analógico)", "Acelerômetro", [vin("VCC", 3.3, 3.6, 1), gnd(), pin("X", "analog", { followsSupply: true, maxVolts: 3.6 }), pin("Y", "analog", { followsSupply: true, maxVolts: 3.6 }), pin("Z", "analog", { followsSupply: true, maxVolts: 3.6 })], "analog_in", { manufacturer: "Analog Devices" }],
    ["ADXL375 (±200 g)", "Acelerômetro", i2cIntPins(3.6, 1), "i2c", { i2cAddress: 0x53, manufacturer: "Analog Devices" }],
    ["MMA8452Q", "Acelerômetro", i2cIntPins(3.6, 1), "i2c", { i2cAddress: 0x1d, manufacturer: "NXP" }],
    ["LIS3DH", "Acelerômetro", i2cIntPins(5.5, 1), "i2c", { i2cAddress: 0x18, manufacturer: "STMicroelectronics" }],
    ["L3GD20H", "Giroscópio", i2cIntPins(5.5, 5), "i2c", { i2cAddress: 0x6b, manufacturer: "STMicroelectronics" }],
    ["HMC5883L (GY-273)", "Magnetômetro", i2cPins(5.5, 1), "i2c", { i2cAddress: 0x1e, manufacturer: "Honeywell" }],
    ["QMC5883L", "Magnetômetro", i2cPins(5.5, 1), "i2c", { i2cAddress: 0x0d, manufacturer: "QST" }],
    ["LIS3MDL", "Magnetômetro", i2cPins(5.5, 1), "i2c", { i2cAddress: 0x1c, manufacturer: "STMicroelectronics" }],
    ["MMC5983MA", "Magnetômetro", i2cPins(3.6, 1), "i2c", { i2cAddress: 0x30, manufacturer: "MEMSIC" }],
  ],
  "Unidade inercial / sensor de movimento para estimação de atitude e navegação.",
  ["imu", "i2c", "movimento"],
  "#1e3a8a",
);

sensor(
  [
    ["VL53L0X", "ToF", i2cPins(5.5, 19), "i2c", { i2cAddress: 0x29, library: "Adafruit_VL53L0X", manufacturer: "STMicroelectronics" }],
    ["VL53L1X", "ToF", i2cPins(5.5, 19), "i2c", { i2cAddress: 0x29, manufacturer: "STMicroelectronics" }],
    ["VL53L4CD", "ToF", i2cPins(5.5, 24), "i2c", { i2cAddress: 0x29, manufacturer: "STMicroelectronics" }],
    ["VL53L5CX (8x8 zonas)", "ToF multizona", i2cPins(5.5, 100), "i2c", { i2cAddress: 0x29, manufacturer: "STMicroelectronics" }],
    ["VL6180X", "ToF", i2cPins(5.5, 2), "i2c", { i2cAddress: 0x29, manufacturer: "STMicroelectronics" }],
    ["TF-Luna", "LiDAR 1D", lidarUartPins(70), "uart", { manufacturer: "Benewake" }],
    ["TFmini Plus", "LiDAR 1D", lidarUartPins(110), "uart", { manufacturer: "Benewake" }],
    ["TFmini-S", "LiDAR 1D", lidarUartPins(140), "uart", { manufacturer: "Benewake" }],
    ["TF02-Pro", "LiDAR 1D", lidarUartPins(200), "uart", { manufacturer: "Benewake" }],
    ["TF03-180", "LiDAR 1D", lidarUartPins(200), "uart", { manufacturer: "Benewake" }],
    ["RPLIDAR A1M8", "LiDAR 2D 360°", lidarUartPins(500), "uart", { manufacturer: "Slamtec" }],
    ["RPLIDAR A2M12", "LiDAR 2D 360°", lidarUartPins(600), "uart", { manufacturer: "Slamtec" }],
    ["RPLIDAR A3", "LiDAR 2D 360°", lidarUartPins(600), "uart", { manufacturer: "Slamtec" }],
    ["RPLIDAR C1", "LiDAR 2D 360°", lidarUartPins(230), "uart", { manufacturer: "Slamtec" }],
    ["RPLIDAR S2", "LiDAR 2D 360°", lidarUartPins(500), "uart", { manufacturer: "Slamtec" }],
    ["LDROBOT LD06", "LiDAR 2D 360°", lidarUartPins(180), "uart", { manufacturer: "LDROBOT" }],
    ["LDROBOT LD19", "LiDAR 2D 360°", lidarUartPins(180), "uart", { manufacturer: "LDROBOT" }],
    ["YDLIDAR X2", "LiDAR 2D 360°", lidarUartPins(350), "uart", { manufacturer: "YDLIDAR" }],
    ["YDLIDAR X4 Pro", "LiDAR 2D 360°", lidarUartPins(380), "uart", { manufacturer: "YDLIDAR" }],
    ["YDLIDAR G4", "LiDAR 2D 360°", lidarUartPins(450), "uart", { manufacturer: "YDLIDAR" }],
    ["HC-SR04", "Ultrassom", ultrasonicPins(), "ultrasonic"],
    ["HC-SR04+ (3–5 V)", "Ultrassom", [vin("VCC", 3.3, 5.5, 3), sigS("TRIG", 5.5), sigS("ECHO", 5.5), gnd()], "ultrasonic"],
    ["JSN-SR04T (à prova d'água)", "Ultrassom", ultrasonicPins(), "ultrasonic"],
    ["US-100", "Ultrassom", ultrasonicPins(), "ultrasonic", { manufacturer: "Y-Wang" }],
    ["RCWL-1601", "Ultrassom", [vin("VCC", 3.3, 5.5, 3), sigS("TRIG", 5.5), sigS("ECHO", 5.5), gnd()], "ultrasonic"],
    ["MaxBotix MB1010 LV-EZ1", "Ultrassom", analogPins(5.5, 3), "analog_in", { manufacturer: "MaxBotix" }],
    ["MaxBotix MB7389 HRXL", "Ultrassom", analogPins(5.5, 3), "analog_in", { manufacturer: "MaxBotix" }],
    ["Sharp GP2Y0A21YK0F (10–80 cm)", "IR analógico", analogPins(5.5, 30), "analog_in", { manufacturer: "Sharp" }],
    ["Sharp GP2Y0A02YK0F (20–150 cm)", "IR analógico", analogPins(5.5, 33), "analog_in", { manufacturer: "Sharp" }],
    ["Sharp GP2Y0A41SK0F (4–30 cm)", "IR analógico", analogPins(5.5, 12), "analog_in", { manufacturer: "Sharp" }],
    ["Sharp GP2Y0A710K0F (100–550 cm)", "IR analógico", analogPins(5.5, 30), "analog_in", { manufacturer: "Sharp" }],
  ],
  "Sensor de distância (ToF, LiDAR, ultrassom ou IR) para desvio de obstáculos e mapeamento.",
  ["distancia", "lidar", "obstaculo", "navegacao"],
  "#0f172a",
);

const camPins = (): PinDef[] => [vin("3V3", 3.3, 3.6, 60), gnd(), sigS("SIOD", 3.6, "i2c_sda"), sigS("SIOC", 3.6, "i2c_scl"), sigS("XCLK", 3.6), sigS("PCLK", 3.6), sigS("VSYNC", 3.6), sigS("HREF", 3.6), ...[2, 3, 4, 5, 6, 7, 8, 9].map((d) => sigS(`D${d}`, 3.6))];
sensor(
  [
    ["OV2640 (2 MP)", "Câmera DVP", camPins(), "none", { manufacturer: "OmniVision" }],
    ["OV5640 (5 MP, AF)", "Câmera DVP", camPins(), "none", { manufacturer: "OmniVision" }],
    ["OV7670 (VGA)", "Câmera DVP", camPins(), "none", { manufacturer: "OmniVision" }],
    ["OV3660 (3 MP)", "Câmera DVP", camPins(), "none", { manufacturer: "OmniVision" }],
    ["HuskyLens (visão por IA)", "Visão IA", uartPins(5, 5.5, 3.3, 5.5, 320), "uart", { manufacturer: "DFRobot" }],
    ["HuskyLens Pro", "Visão IA", uartPins(5, 5.5, 3.3, 5.5, 400), "uart", { manufacturer: "DFRobot" }],
    ["Pixy2 CMUcam5", "Visão IA", spiPins(5.5, 140), "spi", { manufacturer: "Charmed Labs" }],
    ["OpenMV Cam H7", "Visão IA", uartPins(5, 5.5, 3.3, 5.5, 170), "uart", { manufacturer: "OpenMV" }],
    ["OpenMV Cam H7 Plus", "Visão IA", uartPins(5, 5.5, 3.3, 5.5, 240), "uart", { manufacturer: "OpenMV" }],
    ["OpenMV Cam RT1062", "Visão IA", uartPins(5, 5.5, 3.3, 5.5, 200), "uart", { manufacturer: "OpenMV" }],
    ["Sipeed MaixCAM", "Visão IA", uartPins(5, 5.5, 3.3, 3.6, 400), "uart", { manufacturer: "Sipeed" }],
    ["Grove Vision AI V2", "Visão IA", i2cPins(5.5, 100), "i2c", { i2cAddress: 0x62, manufacturer: "Seeed" }],
    ["ArduCAM Mini 2MP Plus", "Câmera SPI", spiPins(5.5, 100), "spi", { manufacturer: "ArduCAM" }],
    ["ArduCAM Mini 5MP Plus", "Câmera SPI", spiPins(5.5, 130), "spi", { manufacturer: "ArduCAM" }],
    ["Raspberry Pi Camera Module 2", "Câmera CSI", [vin("3V3", 3.3, 3.6, 250), gnd(), pas("CSI")], "none", { manufacturer: "Raspberry Pi" }],
    ["Raspberry Pi Camera Module 3", "Câmera CSI", [vin("3V3", 3.3, 3.6, 250), gnd(), pas("CSI")], "none", { manufacturer: "Raspberry Pi" }],
    ["Raspberry Pi HQ Camera", "Câmera CSI", [vin("3V3", 3.3, 3.6, 300), gnd(), pas("CSI")], "none", { manufacturer: "Raspberry Pi" }],
    ["Raspberry Pi AI Camera (IMX500)", "Câmera CSI", [vin("3V3", 3.3, 3.6, 350), gnd(), pas("CSI")], "none", { manufacturer: "Raspberry Pi" }],
    ["Intel RealSense D435i", "Câmera de profundidade", [vin("USB 5V", 5, 5.5, 700), gnd(), pas("USB", "usb")], "none", { manufacturer: "Intel" }],
    ["Luxonis OAK-D Lite", "Câmera de profundidade", [vin("USB 5V", 5, 5.5, 900), gnd(), pas("USB", "usb")], "none", { manufacturer: "Luxonis" }],
  ],
  "Câmera / visão computacional para detecção, rastreamento e SLAM visual.",
  ["camera", "visao", "ia"],
  "#18181b",
);

const envI2c: [string, string, number, number, string, string?][] = [
  ["BME280", "Temp/Umidade/Pressão", 0x76, 5.5, "Bosch", "Adafruit_BME280"], ["BMP280", "Temp/Pressão", 0x76, 5.5, "Bosch", "Adafruit_BMP280"], ["BME680", "Temp/Umid/Pressão/Gás", 0x77, 5.5, "Bosch"], ["BME688", "Temp/Umid/Pressão/Gás IA", 0x77, 5.5, "Bosch"],
  ["BMP388", "Pressão", 0x77, 5.5, "Bosch"], ["BMP390", "Pressão", 0x77, 5.5, "Bosch"], ["BMP581", "Pressão", 0x47, 5.5, "Bosch"], ["DPS310", "Pressão", 0x77, 5.5, "Infineon"], ["MS5611 (GY-63)", "Pressão", 0x77, 5.5, "TE"],
  ["LPS22HB", "Pressão", 0x5c, 5.5, "STMicroelectronics"], ["SHT30", "Temp/Umidade", 0x44, 5.5, "Sensirion"], ["SHT31", "Temp/Umidade", 0x44, 5.5, "Sensirion"], ["SHT35", "Temp/Umidade", 0x44, 5.5, "Sensirion"],
  ["SHT40", "Temp/Umidade", 0x44, 5.5, "Sensirion"], ["SHT41", "Temp/Umidade", 0x44, 5.5, "Sensirion"], ["SHT45", "Temp/Umidade", 0x44, 5.5, "Sensirion"], ["SHTC3", "Temp/Umidade", 0x70, 3.6, "Sensirion"],
  ["HTU21D", "Temp/Umidade", 0x40, 3.6, "TE"], ["Si7021", "Temp/Umidade", 0x40, 5.5, "Silicon Labs"], ["AHT10", "Temp/Umidade", 0x38, 3.6, "Aosong"], ["AHT20", "Temp/Umidade", 0x38, 5.5, "Aosong"],
  ["AHT21", "Temp/Umidade", 0x38, 5.5, "Aosong"], ["AM2320", "Temp/Umidade", 0x5c, 5.5, "Aosong"], ["HDC1080", "Temp/Umidade", 0x40, 5.5, "Texas Instruments"], ["HDC2080", "Temp/Umidade", 0x40, 3.6, "Texas Instruments"],
  ["CCS811", "VOC/eCO2", 0x5a, 3.6, "ScioSense"], ["SGP30", "VOC/eCO2", 0x58, 5.5, "Sensirion"], ["SGP40", "Índice VOC", 0x59, 5.5, "Sensirion"], ["SGP41", "VOC/NOx", 0x59, 5.5, "Sensirion"],
  ["SCD30", "CO2 NDIR", 0x61, 5.5, "Sensirion"], ["SCD40", "CO2 fotoacústico", 0x62, 5.5, "Sensirion"], ["SCD41", "CO2 fotoacústico", 0x62, 5.5, "Sensirion"], ["ENS160", "Qualidade do ar", 0x53, 5.5, "ScioSense"],
  ["SPS30", "Material particulado", 0x69, 5.5, "Sensirion"], ["PMSA003I", "Material particulado", 0x12, 5.5, "Plantower"], ["TMP102", "Temperatura", 0x48, 3.6, "Texas Instruments"], ["TMP117", "Temperatura ±0,1 °C", 0x48, 5.5, "Texas Instruments"],
  ["MCP9808", "Temperatura", 0x18, 5.5, "Microchip"], ["LM75", "Temperatura", 0x48, 5.5, "NXP"], ["MLX90614", "Termômetro IR", 0x5a, 5.5, "Melexis"], ["MLX90640 (32x24)", "Câmera térmica", 0x33, 3.6, "Melexis"],
  ["AMG8833 (8x8)", "Câmera térmica", 0x69, 5.5, "Panasonic"], ["TSL2561", "Luminosidade", 0x39, 5.5, "ams"], ["TSL2591", "Luminosidade", 0x29, 5.5, "ams"], ["BH1750 (GY-302)", "Luminosidade", 0x23, 5.5, "ROHM"],
  ["VEML7700", "Luminosidade", 0x10, 5.5, "Vishay"], ["VEML6075", "UV", 0x10, 5.5, "Vishay"], ["LTR-390", "UV", 0x53, 5.5, "Lite-On"], ["SI1145", "UV/IR/Visível", 0x60, 5.5, "Silicon Labs"],
  ["APDS-9960", "Gesto/Cor/Proximidade", 0x39, 3.6, "Broadcom"], ["TCS34725", "Cor RGB", 0x29, 5.5, "ams"], ["AS7341 (11 canais)", "Espectrômetro", 0x39, 5.5, "ams"], ["AS7265x (18 canais)", "Espectrômetro", 0x49, 3.6, "ams"],
  ["MAX30100", "Oxímetro/BPM", 0x57, 5.5, "Maxim"], ["MAX30102", "Oxímetro/BPM", 0x57, 5.5, "Maxim"], ["MAX30105", "Partículas/BPM", 0x57, 5.5, "Maxim"], ["MAX30205", "Temperatura corporal", 0x48, 3.6, "Maxim"],
  ["INA219", "Corrente/Tensão", 0x40, 5.5, "Texas Instruments", "Adafruit_INA219"], ["INA226", "Corrente/Tensão", 0x40, 5.5, "Texas Instruments"], ["INA260", "Corrente/Tensão", 0x40, 5.5, "Texas Instruments"],
  ["INA3221 (3 canais)", "Corrente/Tensão", 0x40, 5.5, "Texas Instruments"], ["INA228", "Corrente/Energia", 0x40, 5.5, "Texas Instruments"], ["ADS1115 (ADC 16 bits)", "ADC", 0x48, 5.5, "Texas Instruments"],
  ["ADS1015 (ADC 12 bits)", "ADC", 0x48, 5.5, "Texas Instruments"], ["MCP3424 (ADC 18 bits)", "ADC", 0x68, 5.5, "Microchip"], ["AS5600", "Encoder magnético", 0x36, 5.5, "ams"],
  ["MPR121 (12 toques)", "Toque capacitivo", 0x5a, 3.6, "NXP"], ["CAP1188", "Toque capacitivo", 0x29, 5.5, "Microchip"], ["Qwiic Twist", "Encoder RGB", 0x3f, 3.6, "SparkFun"],
  ["Qwiic Joystick", "Joystick", 0x20, 3.6, "SparkFun"], ["NAU7802 (ADC de carga)", "Célula de carga", 0x2a, 5.5, "Nuvoton"], ["PCF8591 (ADC/DAC)", "ADC", 0x48, 5.5, "NXP"],
];
for (const [name, family, addr, maxSupply, manufacturer, library] of envI2c) {
  add({ name, category: "sensor", family, manufacturer, description: `Sensor I2C (${family}), endereço 0x${addr.toString(16)}. ${maxSupply > 4 ? "Módulo com regulador: 3,3–5 V (pull-ups seguem a alimentação)." : "Somente 3,3 V."}`, pins: i2cPins(maxSupply, 2), code: "i2c", i2cAddress: addr, library, tags: ["i2c", "ambiental"], color: "#4c1d95" });
}

sensor(
  [
    ["DHT11", "Temp/Umidade", dhtPins(), "dht", { library: "DHT", manufacturer: "Aosong" }],
    ["DHT22 / AM2302", "Temp/Umidade", dhtPins(), "dht", { library: "DHT", manufacturer: "Aosong" }],
    ["DHT21 / AM2301", "Temp/Umidade", dhtPins(), "dht", { library: "DHT", manufacturer: "Aosong" }],
    ["DS18B20 (TO-92)", "Temperatura 1-Wire", oneWirePins(), "onewire_temp", { library: "DallasTemperature", manufacturer: "Maxim" }],
    ["DS18B20 à prova d'água (1 m)", "Temperatura 1-Wire", oneWirePins(), "onewire_temp", { library: "DallasTemperature", manufacturer: "Maxim" }],
    ["DS18B20 à prova d'água (3 m)", "Temperatura 1-Wire", oneWirePins(), "onewire_temp", { library: "DallasTemperature", manufacturer: "Maxim" }],
    ["MAX6675 + Termopar K", "Termopar", spiPins(5.5, 2), "spi", { manufacturer: "Maxim" }],
    ["MAX31855 + Termopar K", "Termopar", spiPins(3.6, 2), "spi", { manufacturer: "Maxim" }],
    ["MAX31856 (multitermopar)", "Termopar", spiPins(5.5, 2), "spi", { manufacturer: "Maxim" }],
    ["MAX31865 + PT100", "RTD", spiPins(5.5, 3), "spi", { manufacturer: "Maxim" }],
    ["MAX31865 + PT1000", "RTD", spiPins(5.5, 3), "spi", { manufacturer: "Maxim" }],
    ["LM35DZ", "Temperatura analógica", [vin("+VS", 5, 20, 0.06), pin("VOUT", "analog", { volts: 1.5, maxVolts: 6 }), gnd()], "analog_in", { manufacturer: "Texas Instruments" }],
    ["TMP36", "Temperatura analógica", [vin("+VS", 3.3, 5.5, 0.05), pin("VOUT", "analog", { volts: 1.75, maxVolts: 5.5 }), gnd()], "analog_in", { manufacturer: "Analog Devices" }],
    ["LMT86", "Temperatura analógica", [vin("VDD", 3.3, 5.5, 0.01), pin("OUT", "analog", { volts: 2.1, maxVolts: 5.5 }), gnd()], "analog_in", { manufacturer: "Texas Instruments" }],
    ["MH-Z19B (CO2 NDIR)", "CO2", uartPins(5, 5.5, 3.3, 3.6, 60), "uart", { manufacturer: "Winsen" }],
    ["MH-Z19C (CO2 NDIR)", "CO2", uartPins(5, 5.5, 3.3, 3.6, 60), "uart", { manufacturer: "Winsen" }],
    ["SenseAir S8", "CO2", uartPins(5, 5.5, 3.3, 5.5, 40), "uart", { manufacturer: "SenseAir" }],
    ["PMS5003", "Material particulado", uartPins(5, 5.5, 3.3, 3.6, 100), "uart", { manufacturer: "Plantower" }],
    ["PMS7003", "Material particulado", uartPins(5, 5.5, 3.3, 3.6, 100), "uart", { manufacturer: "Plantower" }],
    ["SDS011", "Material particulado", uartPins(5, 5.5, 3.3, 5.5, 70), "uart", { manufacturer: "Nova Fitness" }],
  ],
  "Sensor ambiental de temperatura, umidade, gases ou partículas.",
  ["ambiental", "temperatura"],
  "#1e40af",
);

for (const mq of ["MQ-2 (GLP/fumaça)", "MQ-3 (álcool)", "MQ-4 (metano)", "MQ-5 (GLP/gás natural)", "MQ-6 (GLP/butano)", "MQ-7 (CO)", "MQ-8 (hidrogênio)", "MQ-9 (CO/inflamáveis)", "MQ-131 (ozônio)", "MQ-135 (qualidade do ar)", "MQ-136 (H2S)", "MQ-137 (amônia)", "MQ-138 (VOC)"]) {
  add({ name: `Módulo ${mq}`, category: "sensor", family: "Gás MQ", manufacturer: "Winsen/Hanwei", description: "Sensor de gás com aquecedor (≈150 mA a 5 V): saída analógica + digital por comparador. AO chega a 5 V.", pins: analogDigitalPins(5.5, 150), code: "analog_in", tags: ["gas", "mq", "analogico"], color: "#1e3a8a" });
}

const ntcValues = [1, 2.2, 4.7, 5, 10, 22, 47, 50, 100];
for (const k of ntcValues) {
  for (const beta of [3950, 3435]) {
    add({ name: `Termistor NTC ${k}k B${beta}`, category: "sensor", family: "NTC", description: `Termistor NTC ${k} kΩ a 25 °C, β=${beta}. Use em divisor resistivo para leitura analógica.`, pins: [pas("1"), pas("2")], shape: "resistor", color: "#1e293b", code: "none", tags: ["ntc", "temperatura", "termistor"] });
  }
}
for (const t of ["K", "J", "T", "E", "N", "R", "S"]) {
  add({ name: `Termopar tipo ${t}`, category: "sensor", family: "Termopar", description: `Termopar tipo ${t}; ligue a um conversor MAX31856.`, pins: [pas("+"), pas("-")], code: "none", tags: ["termopar", "temperatura"], color: "#713f12" });
}

for (const kg of [1, 2, 3, 5, 10, 20, 30, 50, 100, 200, 300, 500]) {
  add({ name: `Célula de carga barra ${kg} kg`, category: "sensor", family: "Célula de carga", description: `Célula de carga strain gauge (ponte completa) ${kg} kg; ligue a um HX711.`, pins: bridgePins(), code: "none", tags: ["carga", "peso", "hx711"], color: "#9ca3af" });
}
for (const kg of [50, 100, 200, 500, 1000, 2000]) {
  add({ name: `Célula de carga tipo S ${kg} kg`, category: "sensor", family: "Célula de carga", description: `Célula de carga tipo S ${kg} kg para tração/compressão; ligue a um HX711.`, pins: bridgePins(), code: "none", tags: ["carga", "peso", "hx711"], color: "#9ca3af" });
}
sensor(
  [
    ["HX711 (24 bits)", "Amplificador de carga", hx711Pins(), "hx711", { library: "HX711", manufacturer: "Avia" }],
    ["HX711 SparkFun Qwiic", "Amplificador de carga", hx711Pins(), "hx711", { library: "HX711", manufacturer: "SparkFun" }],
    ["HX710B", "Amplificador de pressão", hx711Pins(), "hx711", { manufacturer: "Avia" }],
    ["FSR402 (13 mm)", "Força resistiva", [pas("1"), pas("2")], "none", { manufacturer: "Interlink" }],
    ["FSR406 (40 mm)", "Força resistiva", [pas("1"), pas("2")], "none", { manufacturer: "Interlink" }],
    ["FSR408 (fita 600 mm)", "Força resistiva", [pas("1"), pas("2")], "none", { manufacturer: "Interlink" }],
    ["ACS712 5 A", "Corrente Hall", [vin("VCC", 5, 5.5, 10), gnd(), pin("OUT", "analog", { volts: 2.5, maxVolts: 5.5 }), pas("IP+"), pas("IP-")], "analog_in", { manufacturer: "Allegro" }],
    ["ACS712 20 A", "Corrente Hall", [vin("VCC", 5, 5.5, 10), gnd(), pin("OUT", "analog", { volts: 2.5, maxVolts: 5.5 }), pas("IP+"), pas("IP-")], "analog_in", { manufacturer: "Allegro" }],
    ["ACS712 30 A", "Corrente Hall", [vin("VCC", 5, 5.5, 10), gnd(), pin("OUT", "analog", { volts: 2.5, maxVolts: 5.5 }), pas("IP+"), pas("IP-")], "analog_in", { manufacturer: "Allegro" }],
    ["ACS758 50 A", "Corrente Hall", [vin("VCC", 5, 5.5, 10), gnd(), pin("OUT", "analog", { volts: 2.5, maxVolts: 5.5 }), pas("IP+"), pas("IP-")], "analog_in", { manufacturer: "Allegro" }],
    ["PZEM-004T v3 (energia AC)", "Energia AC", uartPins(5, 5.5, 5, 5.5, 20), "uart", { manufacturer: "Peacefair" }],
    ["ZMPT101B (tensão AC)", "Tensão AC", analogPins(5.5, 5), "analog_in"],
    ["SCT-013-030 (TC 30 A)", "Corrente AC", [pas("S1"), pas("S2")], "none", { manufacturer: "YHDC" }],
    ["Divisor de tensão 0–25 V", "Tensão DC", [pas("VCC_IN"), gnd(), pin("S", "analog", { volts: 3.3, maxVolts: 5.5 })], "analog_in"],
  ],
  "Sensor de força, carga, corrente ou energia.",
  ["carga", "corrente", "energia"],
  "#065f46",
);

sensor(
  [
    ["HC-SR501 (PIR)", "Presença PIR", [vin("VCC", 5, 20, 0.07), sigF("OUT", 3.3, 3.6), gnd()], "digital_in", { manufacturer: "Genérico" }],
    ["AM312 (mini PIR)", "Presença PIR", [vin("VCC", 3.3, 12, 0.02), sigF("OUT", 3.3, 3.6), gnd()], "digital_in"],
    ["RCWL-0516 (radar micro-ondas)", "Presença radar", [vin("VIN", 5, 28, 3), sigF("OUT", 3.3, 3.6), gnd()], "digital_in"],
    ["HLK-LD2410C (radar mmWave)", "Presença mmWave", lidarUartPins(80), "uart", { manufacturer: "Hi-Link" }],
    ["HLK-LD2450 (rastreamento mmWave)", "Presença mmWave", lidarUartPins(110), "uart", { manufacturer: "Hi-Link" }],
    ["A3144 (Hall digital)", "Hall", digitalPins(24, 5), "digital_in", { manufacturer: "Allegro" }],
    ["KY-003 (Hall)", "Hall", digitalPins(5.5, 5), "digital_in"],
    ["KY-040 (encoder rotativo)", "Encoder", [vin("+", 5, 5.5, 1), gnd(), sigS("CLK", 5.5), sigS("DT", 5.5), sigS("SW", 5.5)], "digital_in"],
    ["AS5048A (encoder SPI 14 bits)", "Encoder magnético", spiPins(5.5, 15), "spi", { manufacturer: "ams" }],
    ["Encoder óptico LPD3806 600 PPR", "Encoder", [vin("VCC", 5, 24, 40), gnd(), sigS("A", 24), sigS("B", 24)], "digital_in"],
    ["Encoder magnético N20 (Hall)", "Encoder", [vin("VCC", 3.3, 5.5, 5), gnd(), sigS("C1", 5.5), sigS("C2", 5.5)], "digital_in"],
    ["TCRT5000 (refletância IR)", "Linha IR", analogDigitalPins(5.5, 20), "digital_in", { manufacturer: "Vishay" }],
    ["QTR-8A (array 8 IR analógico)", "Linha IR", [vin("VCC", 5, 5.5, 100), gnd(), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => pin(`S${i}`, "analog", { followsSupply: true, maxVolts: 5.5 }))], "analog_in", { manufacturer: "Pololu" }],
    ["QTR-8RC (array 8 IR digital)", "Linha IR", [vin("VCC", 5, 5.5, 100), gnd(), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => sigS(`S${i}`, 5.5))], "digital_in", { manufacturer: "Pololu" }],
    ["Módulo 5 canais IR TCRT5000", "Linha IR", [vin("VCC", 5, 5.5, 60), gnd(), ...[1, 2, 3, 4, 5].map((i) => sigS(`OUT${i}`, 5.5))], "digital_in"],
    ["VS1838B (receptor IR 38 kHz)", "Receptor IR", digitalPins(5.5, 1.5), "digital_in", { manufacturer: "Vishay" }],
    ["Sensor de umidade do solo capacitivo v1.2", "Solo", analogPins(5.5, 5), "analog_in"],
    ["Sensor de umidade do solo resistivo (YL-69)", "Solo", analogDigitalPins(5.5, 35), "analog_in"],
    ["Sensor de nível de água", "Água", analogPins(5.5, 20), "analog_in"],
    ["Sensor de chuva FC-37", "Chuva", analogDigitalPins(5.5, 15), "analog_in"],
    ["Sensor de chama IR (KY-026)", "Chama", analogDigitalPins(5.5, 15), "digital_in"],
    ["Sensor de som KY-038", "Som", analogDigitalPins(5.5, 4), "analog_in"],
    ["MAX4466 (microfone amplificado)", "Som", analogPins(5.5, 1), "analog_in", { manufacturer: "Maxim" }],
    ["MAX9814 (microfone com AGC)", "Som", analogPins(5.5, 3), "analog_in", { manufacturer: "Maxim" }],
    ["INMP441 (microfone I2S)", "Som I2S", [vin("VDD", 3.3, 3.6, 1.4), gnd(), sigS("SCK", 3.6), sigS("WS", 3.6), sigS("SD", 3.6), sigS("L/R", 3.6)], "none", { manufacturer: "TDK" }],
    ["ICS-43434 (microfone I2S)", "Som I2S", [vin("VDD", 3.3, 3.6, 0.5), gnd(), sigS("BCLK", 3.6), sigS("WS", 3.6), sigS("SD", 3.6)], "none", { manufacturer: "TDK" }],
    ["KY-023 (joystick analógico)", "Joystick", [vin("+5V", 5, 5.5, 1), gnd(), pin("VRX", "analog", { followsSupply: true, maxVolts: 5.5 }), pin("VRY", "analog", { followsSupply: true, maxVolts: 5.5 }), sigS("SW", 5.5)], "analog_in"],
    ["TTP223 (toque capacitivo)", "Toque", digitalPins(5.5, 2, "SIG"), "digital_in"],
    ["TCS3200 (cor por frequência)", "Cor", [vin("VCC", 5, 5.5, 2), gnd(), sigS("S0", 5.5), sigS("S1", 5.5), sigS("S2", 5.5), sigS("S3", 5.5), sigS("OUT", 5.5)], "digital_in", { manufacturer: "ams" }],
    ["AD8232 (ECG)", "Biométrico", [vin("3.3V", 3.3, 3.6, 0.2), gnd(), pin("OUTPUT", "analog", { followsSupply: true, maxVolts: 3.6 }), sigS("LO+", 3.6), sigS("LO-", 3.6)], "analog_in", { manufacturer: "Analog Devices" }],
    ["Pulse Sensor (fotopletismógrafo)", "Biométrico", analogPins(5.5, 4), "analog_in", { manufacturer: "World Famous Electronics" }],
    ["Grove GSR (resposta galvânica)", "Biométrico", analogPins(5.5, 2), "analog_in", { manufacturer: "Seeed" }],
    ["MyoWare 2.0 (EMG)", "Biométrico", analogPins(5.5, 9), "analog_in", { manufacturer: "Advancer" }],
    ["R307 (biometria digital)", "Biométrico", uartPins(5, 5.5, 3.3, 5.5, 50), "uart", { manufacturer: "ZhianTec" }],
    ["AS608 (biometria digital)", "Biométrico", uartPins(3.3, 3.6, 3.3, 3.6, 60), "uart", { manufacturer: "Synochip" }],
    ["NEO-6M (GPS)", "GNSS", uartPins(5, 5.5, 3.3, 3.6, 45), "uart", { manufacturer: "u-blox" }],
    ["NEO-M8N (GNSS + bússola)", "GNSS", uartPins(5, 5.5, 3.3, 3.6, 50), "uart", { manufacturer: "u-blox" }],
    ["NEO-M9N (GNSS)", "GNSS", uartPins(5, 5.5, 3.3, 3.6, 40), "uart", { manufacturer: "u-blox" }],
    ["Beitian BN-880 (GNSS + bússola)", "GNSS", uartPins(5, 5.5, 3.3, 3.6, 50), "uart", { manufacturer: "Beitian" }],
    ["ZED-F9P (RTK centimétrico)", "GNSS RTK", uartPins(5, 5.5, 3.3, 3.6, 90), "uart", { manufacturer: "u-blox" }],
    ["Quectel L76K (GNSS)", "GNSS", uartPins(3.3, 4.3, 3.3, 3.6, 30), "uart", { manufacturer: "Quectel" }],
  ],
  "Sensor de presença, posição, linha, som, biometria ou localização.",
  ["presenca", "deteccao"],
  "#1d4ed8",
);

// ═════════════════════════ 3. ATUADORES & MOTORES ═════════════════════════

const servos: [string, number, number, string][] = [
  ["SG90 (9 g)", 6, 650, "TowerPro"], ["MG90S (metal, 13 g)", 6, 700, "TowerPro"], ["MG92B", 6, 750, "TowerPro"], ["ES08MA II", 6, 600, "EMAX"],
  ["MG995", 7.2, 1200, "TowerPro"], ["MG996R", 7.2, 1400, "TowerPro"], ["DS3218 (20 kg)", 6.8, 1800, "DSServo"], ["DS3225 (25 kg)", 6.8, 2000, "DSServo"],
  ["DS3235 (35 kg)", 7.4, 2500, "DSServo"], ["DS51150 (150 kg)", 8.4, 4000, "DSServo"], ["Futaba S3003", 6, 800, "Futaba"], ["Hitec HS-311", 6, 700, "Hitec"],
  ["Hitec HS-645MG", 6, 1000, "Hitec"], ["Hitec D845WP", 7.4, 2500, "Hitec"], ["Savox SC-1256TG", 6, 2800, "Savox"], ["FEETECH FS90R (rotação contínua)", 6, 700, "FEETECH"],
  ["FEETECH FS5103R (rotação contínua)", 6, 1000, "FEETECH"], ["Parallax Feedback 360°", 6, 1000, "Parallax"], ["Servo linear Actuonix PQ12-R", 6, 550, "Actuonix"], ["GoBilda 2000 Series", 7.4, 2500, "goBILDA"],
];
for (const [name, max, draw, manufacturer] of servos) {
  add({ name: `Servo ${name}`, category: "actuator", family: "Servo", manufacturer, description: `Servo PWM 50 Hz; alimentação até ${max} V, pico de ~${draw} mA. Alimente por fonte separada, não pelo regulador do MCU.`, pins: servoPins(max, draw), shape: "servo", color: "#1e3a8a", code: "servo", tags: ["servo", "pwm"] });
}
const smartServos: [string, number, number][] = [["Dynamixel XL330-M288-T", 6, 1500], ["Dynamixel XL430-W250-T", 12, 1400], ["Dynamixel XC430-W150-T", 12, 1400], ["Dynamixel XM430-W350-T", 12, 2300], ["Dynamixel AX-12A", 12, 900], ["Dynamixel MX-28AT", 14.8, 1400], ["FEETECH STS3215 (TTL)", 7.4, 2700], ["FEETECH SCS0009", 6, 1000], ["LewanSoul LX-16A", 8.4, 3000], ["Hiwonder HTD-45H", 12.6, 3500]];
for (const [name, max, draw] of smartServos) {
  add({ name, category: "actuator", family: "Servo inteligente", manufacturer: name.split(" ")[0], description: "Servo serial half-duplex TTL com feedback de posição, temperatura e carga.", pins: [vin("VDD", max > 8 ? 12 : max > 7 ? 7.4 : 5, max, draw), gnd(), sigF("DATA", 5, 5.5, "uart_tx")], shape: "servo", color: "#111827", code: "uart", tags: ["servo", "dynamixel", "serial"] });
}

const nemaMotors = ["NEMA 8 (20 mm)", "NEMA 11 (28 mm)", "NEMA 14 (35 mm)", "NEMA 17 34 mm 0,4 A", "NEMA 17 40 mm 1,7 A", "NEMA 17 48 mm 2,0 A", "NEMA 17 60 mm 2,5 A", "NEMA 17 pancake 23 mm", "NEMA 17 com redução 5:1", "NEMA 17 com fuso T8", "NEMA 23 56 mm 2,8 A", "NEMA 23 76 mm 3,0 A", "NEMA 23 112 mm 4,2 A", "NEMA 34 86 mm 6,0 A"];
for (const name of nemaMotors) add({ name: `Motor de passo ${name}`, category: "actuator", family: "Passo bipolar", description: "Motor de passo bipolar 1,8°/passo (200 passos/volta). Ligue a um driver (A4988, DRV8825, TMC2209).", pins: stepperPins(), shape: "motor", color: "#27272a", code: "none", tags: ["passo", "stepper", "nema"] });
add({ name: "Motor de passo 28BYJ-48 5 V", category: "actuator", family: "Passo unipolar", description: "Motor unipolar 5 V com redução 1:64; use o driver ULN2003.", pins: [motor("VCC"), motor("IN1"), motor("IN2"), motor("IN3"), motor("IN4")], shape: "motor", color: "#94a3b8", code: "none", tags: ["passo", "28byj-48"] });
add({ name: "Motor de passo 28BYJ-48 12 V", category: "actuator", family: "Passo unipolar", description: "Motor unipolar 12 V com redução 1:64; use o driver ULN2003.", pins: [motor("VCC"), motor("IN1"), motor("IN2"), motor("IN3"), motor("IN4")], shape: "motor", color: "#94a3b8", code: "none", tags: ["passo", "28byj-48"] });

const stepDrivers: [string, number, string][] = [["A4988", 35, "Allegro"], ["DRV8825", 45, "Texas Instruments"], ["DRV8834 (baixa tensão)", 10.8, "Texas Instruments"], ["DRV8880", 45, "Texas Instruments"], ["TMC2208", 36, "Trinamic"], ["TMC2209", 29, "Trinamic"], ["TMC2130 (SPI)", 46, "Trinamic"], ["TMC2226", 29, "Trinamic"], ["TMC5160 (SPI)", 60, "Trinamic"], ["LV8729", 36, "ON Semi"], ["TB6600 (4 A)", 42, "Toshiba"], ["DM542 (driver industrial)", 50, "Leadshine"]];
for (const [name, vmax, manufacturer] of stepDrivers) add({ name: `Driver de passo ${name}`, category: "actuator", family: "Driver de passo", manufacturer, description: `Driver STEP/DIR para motor bipolar; VMOT até ${vmax} V, lógica 3,3–5 V. Capacitor ≥100 µF no VMOT.`, pins: stepDriverPins(vmax), color: name.includes("TMC") ? "#065f46" : "#7f1d1d", code: "stepper", tags: ["driver", "passo", "step-dir"] });
add({ name: "Driver ULN2003 (28BYJ-48)", category: "actuator", family: "Driver de passo", manufacturer: "Texas Instruments", description: "Array Darlington para o 28BYJ-48; entradas aceitam 3,3–5 V.", pins: [vin("+", 5, 12, 20), gnd("-"), sigF("IN1", 3.3, 5.5), sigF("IN2", 3.3, 5.5), sigF("IN3", 3.3, 5.5), sigF("IN4", 3.3, 5.5), motor("A"), motor("B"), motor("C"), motor("D")], color: "#14532d", code: "stepper", tags: ["uln2003", "driver"] });

const dcDriver = (name: string, family: string, manufacturer: string, description: string, pins: PinDef[], color = "#7f1d1d") =>
  add({ name, category: "actuator", family, manufacturer, description, pins, color, code: "dc_driver", tags: ["driver", "motor dc", "ponte h"] });
dcDriver("Driver L298N (ponte H dupla 2 A)", "Ponte H", "STMicroelectronics", "Ponte H dupla 2 A, até 35 V; regulador 5 V on-board (jumper). Queda de ~2 V nos transistores.", [vin("12V", 12, 35, 36), gnd(), vout("5V", 5, 500), sigF("ENA", 3.3, 7), sigF("IN1", 3.3, 7), sigF("IN2", 3.3, 7), sigF("IN3", 3.3, 7), sigF("IN4", 3.3, 7), sigF("ENB", 3.3, 7), motor("OUT1"), motor("OUT2"), motor("OUT3"), motor("OUT4")]);
dcDriver("Driver L293D (shield/chip)", "Ponte H", "Texas Instruments", "Ponte H quádrupla 600 mA, até 36 V.", [vin("VS", 9, 36, 20), vin("VSS", 5, 7, 20), gnd(), sigF("EN1", 3.3, 7), sigF("IN1", 3.3, 7), sigF("IN2", 3.3, 7), motor("OUT1"), motor("OUT2")]);
for (const [name, vmax] of [["TB6612FNG", 15], ["DRV8833", 10.8], ["DRV8871 (3,6 A)", 45], ["DRV8874", 37], ["MX1508", 10], ["Pololu MAX14870", 36]] as const) {
  dcDriver(`Driver ${name}`, "Ponte H", name.startsWith("Pololu") ? "Pololu" : "Texas Instruments", `Ponte H MOSFET de baixa perda; motor até ${vmax} V, lógica 3,3–5 V.`, [vin("VM", 6, vmax, 5), vin("VCC", 3.3, 5.5, 2), gnd(), sigF("PWMA", 3.3, 5.5, "pwm"), sigF("AIN1", 3.3, 5.5), sigF("AIN2", 3.3, 5.5), sigF("BIN1", 3.3, 5.5), sigF("BIN2", 3.3, 5.5), sigF("PWMB", 3.3, 5.5, "pwm"), sigF("STBY", 3.3, 5.5), motor("AO1"), motor("AO2"), motor("BO1"), motor("BO2")], "#991b1b");
}
for (const [name, vmax, amps] of [["BTS7960 (IBT-2) 43 A", 27, 43], ["VNH5019 (Pololu)", 24, 12], ["Cytron MDD10A (10 A dual)", 30, 10], ["Cytron MD30C (30 A)", 30, 30], ["Sabertooth 2x32", 30, 32], ["RoboClaw 2x15A", 34, 15]] as const) {
  dcDriver(`Driver ${name}`, "Ponte H potência", name.split(" ")[0], `Driver de alta corrente (${amps} A); bateria até ${vmax} V, lógica 3,3–5 V.`, [vin("B+", 12, vmax, 20), gnd("B-"), vin("VCC", 5, 5.5, 5), gnd(), sigF("RPWM", 3.3, 5.5, "pwm"), sigF("LPWM", 3.3, 5.5, "pwm"), sigF("R_EN", 3.3, 5.5), sigF("L_EN", 3.3, 5.5), motor("M+"), motor("M-")], "#450a0a");
}

const dcMotors: [string, string][] = [];
for (const v of [3, 6, 12]) for (const rpm of [30, 50, 100, 200, 300, 500, 1000]) dcMotors.push([`Motor N20 ${v} V ${rpm} RPM`, "Micro motor com redução N20"]);
for (const v of [6, 12, 24]) for (const rpm of [10, 30, 60, 100, 170, 300]) dcMotors.push([`Motor JGA25-370 ${v} V ${rpm} RPM com encoder`, "Motor DC com redução e encoder"]);
for (const v of [12, 24]) for (const rpm of [7, 10, 19, 33, 66, 107, 178, 330]) dcMotors.push([`Motor JGB37-520 ${v} V ${rpm} RPM com encoder`, "Motor DC com redução e encoder"]);
for (const ratio of ["1:48 (TT amarelo)", "1:120 (TT)", "1:90 (TT metal)"]) dcMotors.push([`Motor TT 3–6 V ${ratio}`, "Motor TT de chassis didático"]);
for (const name of ["Motor DC 130 3–6 V", "Motor DC 280 6 V", "Motor DC 365 12 V", "Motor DC 545 12 V", "Motor DC 775 12–24 V", "Pololu 37D 70:1 12 V com encoder", "Pololu 25D 34:1 12 V", "Pololu Micro Metal 50:1 HPCB 6 V", "Pololu Micro Metal 298:1 HP 6 V", "Motor coreless 8520 3,7 V", "Motor de vibração 1027 (moeda)", "Motor de vibração 1034", "Motor de limpador 12 V"]) dcMotors.push([name, "Motor DC"]);
for (const [name, family] of dcMotors) add({ name, category: "actuator", family, description: "Motor de corrente contínua: acione por ponte H/driver, nunca direto no pino do microcontrolador.", pins: dcMotorPins(), shape: "motor", color: name.includes("TT") ? "#facc15" : "#a1a1aa", code: "none", tags: ["motor", "dc"] });

const bldc: string[] = [];
for (const [size, kvs] of [["1104", [4000, 7500]], ["1404", [3800, 4600]], ["2204", [2300, 2600]], ["2207", [1750, 1950, 2400, 2750]], ["2212", [920, 1000, 1400, 2200]], ["2306", [1900, 2450, 2750]], ["2306.5", [1950]], ["2806.5", [1300]], ["3508", [380, 580, 700]], ["4108", [380, 600]], ["5010", [360]], ["6374", [190]], ["GM2804 gimbal", [100]], ["GM4108 gimbal", [90]], ["MAD 5010", [110]]] as const) {
  for (const kv of kvs) bldc.push(`Motor BLDC ${size} ${kv}KV`);
}
for (const name of bldc) add({ name, category: "actuator", family: "BLDC", description: "Motor brushless trifásico; acione com ESC ou FOC (SimpleFOC/ODrive).", pins: bldcPins(), shape: "motor", color: "#0f172a", code: "none", tags: ["bldc", "brushless", "drone"] });
for (const [amps, cells] of [[12, 3], [20, 4], [30, 4], [40, 6], [45, 6], [60, 6], [80, 6], [120, 8]] as const) {
  for (const fw of ["BLHeli_S", "BLHeli_32", "AM32"]) {
    add({ name: `ESC ${amps} A ${fw} (2–${cells}S)`, category: "actuator", family: "ESC", manufacturer: fw, description: `Controlador eletrônico de velocidade ${amps} A para bateria 2–${cells}S; sinal PWM/DShot.`, pins: [vin("BAT+", 11.1, cells * 4.25, 30), gnd("BAT-"), sigF("SIG", 3.3, 5.5, "pwm"), gnd("SGND"), motor("A"), motor("B"), motor("C")], color: "#1e1b4b", code: "servo", tags: ["esc", "bldc", "drone"] });
  }
}
for (const [name, max] of [["ODrive S1 (FOC)", 48], ["SimpleFOC Mini", 20], ["B-G431B-ESC1 (FOC)", 25], ["VESC 6 MkVI", 60], ["DRV8302 FOC", 60]] as const) {
  add({ name, category: "actuator", family: "Controlador FOC", manufacturer: name.split(" ")[0], description: `Controle de campo orientado para BLDC; barramento até ${max} V.`, pins: [vin("V+", 24, max, 50), gnd(), sigF("SIG", 3.3, 5.5, "pwm"), sigF("TX", 3.3, 5.5, "uart_tx"), sigF("RX", 3.3, 5.5, "uart_rx"), motor("A"), motor("B"), motor("C")], color: "#0b1f3a", code: "uart", tags: ["foc", "bldc"] });
}

for (const coil of [5, 12, 24]) {
  for (const ch of [1, 2, 4, 8, 16]) {
    if (ch === 16 && coil === 24) continue;
    add({ name: `Módulo relé ${ch} canal${ch > 1 ? "is" : ""} ${coil} V (SRD-${String(coil).padStart(2, "0")}VDC)`, category: "actuator", family: "Relé", manufacturer: "Songle", description: `Relé de ${ch} canal(is), bobina ${coil} V, contato 10 A/250 VAC com optoacoplador. Entradas aceitam 3,3–5 V.`, pins: relayPins(coil, ch), color: "#1d4ed8", code: "digital_out", tags: ["rele", "relay", "carga"] });
  }
}
for (const [name, v] of [["Relé de estado sólido SSR-25DA", 32], ["Relé de estado sólido SSR-40DA", 32], ["Relé de estado sólido G3MB-202P (2 A)", 5.5]] as const) {
  add({ name, category: "actuator", family: "Relé SSR", manufacturer: "Fotek/Omron", description: "Relé de estado sólido controlado por tensão contínua.", pins: [vin("DC+", 5, v, 10), gnd("DC-"), pas("AC1"), pas("AC2")], color: "#111827", code: "digital_out", tags: ["ssr", "rele"] });
}
for (const [name, v, max, draw] of [["Solenoide push-pull 5 V", 5, 6, 1100], ["Solenoide push-pull 12 V", 12, 13, 650], ["Fechadura solenoide 12 V", 12, 13, 600], ["Válvula solenoide 1/2\" 12 V", 12, 13, 450], ["Bomba d'água submersa 3–5 V", 5, 6, 220], ["Bomba peristáltica 12 V", 12, 13, 300], ["Bomba diafragma 385 12 V", 12, 13, 1000], ["Ventoinha 40 mm 5 V", 5, 5.5, 120], ["Ventoinha 80 mm 12 V", 12, 13, 150], ["Ventoinha 120 mm 12 V", 12, 13, 250], ["Atuador linear 12 V curso 100 mm", 12, 13, 3000], ["Atuador linear 12 V curso 200 mm", 12, 13, 3000], ["Eletroímã 12 V 2,5 kg", 12, 13, 300], ["Peltier TEC1-12706", 12, 15.4, 6000], ["Buzzer ativo 5 V", 5, 5.5, 30], ["Buzzer ativo 3,3 V", 3.3, 3.6, 25], ["Alto-falante 8 Ω 0,5 W", 3.3, 3.6, 60]] as const) {
  add({ name, category: "actuator", family: "Carga DC", description: `Carga de ${v} V (${draw} mA). Acione por MOSFET/relé com diodo de roda livre em cargas indutivas.`, pins: loadPins(v, max, draw), color: "#3f3f46", code: "digital_out", tags: ["carga", "atuador"] });
}
add({ name: "Buzzer passivo", category: "actuator", family: "Buzzer", description: "Buzzer piezo passivo: gere a frequência por PWM (tone()).", pins: [sigF("+", 3.3, 5.5, "pwm"), gnd("-")], color: "#111827", code: "pwm_out", tags: ["buzzer", "som"] });
add({ name: "Módulo amplificador MAX98357A (I2S)", category: "actuator", family: "Áudio", manufacturer: "Maxim", description: "Amplificador classe D I2S 3 W.", pins: [vin("VIN", 5, 5.5, 650), gnd(), sigS("BCLK", 5.5), sigS("LRC", 5.5), sigS("DIN", 5.5), motor("SPK+"), motor("SPK-")], code: "none", tags: ["audio", "i2s"] });

// ═════════════════════════ 4. COMUNICAÇÃO & IoT ═════════════════════════

const comms = (name: string, family: string, manufacturer: string, description: string, pins: PinDef[], code: CodeKind, tags: string[]) =>
  add({ name, category: "comms", family, manufacturer, description, pins, code, tags });
const nrfPins = (): PinDef[] => [vin("VCC", 3.3, 3.6, 12), gnd(), sigF("CE", 3.3, 5.25), sigF("CSN", 3.3, 5.25, "spi_cs"), sigF("SCK", 3.3, 5.25, "spi_sck"), sigF("MOSI", 3.3, 5.25, "spi_mosi"), sigF("MISO", 3.3, 3.6, "spi_miso"), sigF("IRQ", 3.3, 3.6)];
comms("NRF24L01+ (antena PCB)", "2,4 GHz", "Nordic", "Transceptor 2,4 GHz SPI; alimentação SOMENTE 3,3 V (entradas toleram 5 V). Use capacitor de 10 µF no VCC.", nrfPins(), "spi", ["nrf24", "radio", "spi"]);
comms("NRF24L01+ PA+LNA (SMA)", "2,4 GHz", "Nordic", "Versão com amplificador (≈1 km); 3,3 V, picos de 115 mA.", nrfPins().map((p) => (p.id === "VCC" ? { ...p, drawMa: 115 } : p)), "spi", ["nrf24", "radio"]);
comms("Adaptador NRF24L01 com regulador 3,3 V", "2,4 GHz", "Genérico", "Base com AMS1117: aceita 5 V no VCC.", [vin("VCC", 5, 12, 20), gnd(), sigF("CE", 3.3, 5.25), sigF("CSN", 3.3, 5.25, "spi_cs"), sigF("SCK", 3.3, 5.25, "spi_sck"), sigF("MOSI", 3.3, 5.25, "spi_mosi"), sigF("MISO", 3.3, 3.6, "spi_miso")], "spi", ["nrf24"]);
for (const [name, family, maxVcc, rxMax] of [["HC-05", "Bluetooth Classic", 6, 3.6], ["HC-06", "Bluetooth Classic", 6, 3.6], ["HM-10 (BLE CC2541)", "BLE", 6, 3.6], ["HC-08 (BLE)", "BLE", 6, 3.6], ["JDY-31 (SPP)", "Bluetooth Classic", 6, 3.6], ["JDY-23 (BLE)", "BLE", 3.6, 3.6], ["AT-09 (BLE)", "BLE", 6, 3.6], ["ESP-01S (ESP8266 AT)", "Wi-Fi", 3.6, 3.6], ["ESP-01 (ESP8266 AT)", "Wi-Fi", 3.6, 3.6]] as const) {
  comms(`Módulo ${name}`, family, "Genérico", `Módulo serial ${family}: lógica 3,3 V; RX não tolera 5 V (use divisor). VCC até ${maxVcc} V.`, uartPins(maxVcc > 4 ? 5 : 3.3, maxVcc, 3.3, rxMax, 40), "uart", ["bluetooth", "uart", "sem fio"]);
}
const loraSpi = (): PinDef[] => [vin("3.3V", 3.3, 3.9, 120), gnd(), sigF("SCK", 3.3, 3.9, "spi_sck"), sigF("MISO", 3.3, 3.9, "spi_miso"), sigF("MOSI", 3.3, 3.9, "spi_mosi"), sigF("NSS", 3.3, 3.9, "spi_cs"), sigF("RESET", 3.3, 3.9), sigF("DIO0", 3.3, 3.9), sigF("DIO1", 3.3, 3.9)];
for (const name of ["RFM95W 868 MHz (SX1276)", "RFM95W 915 MHz (SX1276)", "RFM96W 433 MHz (SX1278)", "Ai-Thinker Ra-02 433 MHz (SX1278)", "Ai-Thinker Ra-01 433 MHz", "HopeRF RFM98W 433 MHz", "Ebyte E22-900M22S (SX1262)", "Ebyte E22-400M30S (SX1268)", "Waveshare Core1262-HF", "Semtech SX1280 2,4 GHz (E28)", "Adafruit RFM95W LoRa FeatherWing"]) {
  comms(`LoRa ${name}`, "LoRa SPI", name.split(" ")[0], "Transceptor LoRa SPI; SOMENTE 3,3 V (alimentação e lógica até 3,9 V).", loraSpi(), "spi", ["lora", "radio", "lpwan"]);
}
for (const band of ["433", "868", "915"]) {
  for (const pw of ["T20D", "T27D", "T30D", "T33D"]) {
    comms(`LoRa UART Ebyte E32-${band}${pw}`, "LoRa UART", "Ebyte", `Módulo LoRa transparente UART ${band} MHz (${pw}); VCC 3,3–5,2 V, lógica 3,3 V.`, [...uartPins(5, 5.2, 3.3, 3.6, pw === "T33D" ? 900 : 130), sigF("M0", 3.3, 3.6), sigF("M1", 3.3, 3.6), sigF("AUX", 3.3, 3.6)], "uart", ["lora", "uart"]);
  }
  for (const pw of ["T22D", "T30D"]) {
    comms(`LoRa UART Ebyte E22-${band === "433" ? "400" : "900"}${pw} (${band} MHz)`, "LoRa UART", "Ebyte", `Módulo LoRa SX1268/SX1262 UART ${pw}; relay e WOR.`, [...uartPins(5, 5.5, 3.3, 3.6, 650), sigF("M0", 3.3, 3.6), sigF("M1", 3.3, 3.6), sigF("AUX", 3.3, 3.6)], "uart", ["lora", "uart"]);
    comms(`LoRa UART Ebyte E220-${band === "433" ? "400" : "900"}${pw} (${band} MHz)`, "LoRa UART", "Ebyte", `Módulo LoRa LLCC68 UART ${pw}.`, [...uartPins(5, 5.5, 3.3, 3.6, 600), sigF("M0", 3.3, 3.6), sigF("M1", 3.3, 3.6), sigF("AUX", 3.3, 3.6)], "uart", ["lora", "uart"]);
  }
}
const cellular: [string, number, number, string][] = [["SIM800L (GSM/GPRS)", 4.4, 2000, "SIMCom"], ["SIM800C", 4.4, 2000, "SIMCom"], ["SIM900A", 4.5, 2000, "SIMCom"], ["SIM7600E-H (4G LTE + GPS)", 5.5, 2000, "SIMCom"], ["SIM7600G-H (4G global + GPS)", 5.5, 2000, "SIMCom"], ["SIM7600SA-H (4G LatAm)", 5.5, 2000, "SIMCom"], ["SIM7000G (NB-IoT/Cat-M + GPS)", 5.5, 500, "SIMCom"], ["SIM7080G (NB-IoT/Cat-M)", 5.5, 500, "SIMCom"], ["A7670SA (4G Cat-1)", 5.5, 2000, "SIMCom"], ["Quectel EC25-AU (4G)", 5.5, 2000, "Quectel"], ["Quectel BG96 (Cat-M/NB)", 5.5, 600, "Quectel"], ["Quectel EG915U (Cat-1)", 5.5, 1500, "Quectel"]];
for (const [name, max, draw, manufacturer] of cellular) {
  comms(`Celular ${name}`, "Celular", manufacturer, max < 5 ? `Módulo celular: VCC 3,4–${max} V (5 V queima o módulo), picos de ${draw} mA; lógica 2,8 V.` : `Placa celular com regulador: VCC 5 V, picos de ${draw} mA; lógica 3,3 V.`, uartPins(max < 5 ? 4 : 5, max, max < 5 ? 2.8 : 3.3, max < 5 ? 3.1 : 3.6, draw), "uart", ["gsm", "4g", "celular", "gps"]);
}
comms("CAN MCP2515 + TJA1050 (8 MHz)", "CAN Bus", "Microchip", "Controlador CAN SPI com transceptor TJA1050 (exige 5 V); INT/MISO em 5 V — cuidado com MCUs de 3,3 V.", [vin("VCC", 5, 5.5, 50), gnd(), sigS("CS", 5.5, "spi_cs"), sigS("SO", 5.5, "spi_miso"), sigS("SI", 5.5, "spi_mosi"), sigS("SCK", 5.5, "spi_sck"), sigS("INT", 5.5), pas("CANH", "can"), pas("CANL", "can")], "spi", ["can", "automotivo"]);
comms("CAN MCP2515 + TJA1050 (16 MHz)", "CAN Bus", "Microchip", "Versão com cristal de 16 MHz.", [vin("VCC", 5, 5.5, 50), gnd(), sigS("CS", 5.5, "spi_cs"), sigS("SO", 5.5, "spi_miso"), sigS("SI", 5.5, "spi_mosi"), sigS("SCK", 5.5, "spi_sck"), sigS("INT", 5.5), pas("CANH", "can"), pas("CANL", "can")], "spi", ["can"]);
for (const [name, max] of [["SN65HVD230", 3.6], ["TJA1051T/3", 5.5], ["MCP2551", 5.5], ["ISO1050 (isolado)", 5.5]] as const) {
  comms(`Transceptor CAN ${name}`, "CAN Bus", "Texas Instruments/NXP", "Transceptor CAN para controladores integrados (ESP32 TWAI, STM32 bxCAN).", [vin("VCC", max > 4 ? 5 : 3.3, max, 10), gnd(), sigS("CTX", max, "can"), sigS("CRX", max, "can"), pas("CANH", "can"), pas("CANL", "can")], "uart", ["can", "twai"]);
}
for (const [name, max] of [["MAX485", 5.5], ["MAX3485", 3.6], ["MAX13487 (auto-direção)", 5.5], ["SP3485", 3.6], ["Módulo TTL-RS485 auto-direção", 5.5]] as const) {
  comms(`RS485 ${name}`, "RS485", "Maxim", "Transceptor RS485 half-duplex para Modbus RTU.", [vin("VCC", max > 4 ? 5 : 3.3, max, 1), gnd(), sigS("DI", max, "uart_tx"), sigS("RO", max, "uart_rx"), sigS("DE", max), sigS("RE", max), pas("A", "rs485"), pas("B", "rs485")], "uart", ["rs485", "modbus"]);
}
comms("Ethernet W5500 (módulo)", "Ethernet", "WIZnet", "Ethernet SPI com pilha TCP/IP em hardware; I/O tolerante a 5 V.", [vin("3.3V", 3.3, 3.6, 130), gnd(), sigF("SCLK", 3.3, 5.5, "spi_sck"), sigF("MISO", 3.3, 5.5, "spi_miso"), sigF("MOSI", 3.3, 5.5, "spi_mosi"), sigF("SCS", 3.3, 5.5, "spi_cs"), sigF("INT", 3.3, 5.5), sigF("RST", 3.3, 5.5)], "spi", ["ethernet", "w5500"]);
comms("Ethernet W5500 Lite (5 V)", "Ethernet", "WIZnet", "Versão com regulador: aceita 5 V.", [vin("5V", 5, 5.5, 150), gnd(), sigF("SCLK", 3.3, 5.5, "spi_sck"), sigF("MISO", 3.3, 5.5, "spi_miso"), sigF("MOSI", 3.3, 5.5, "spi_mosi"), sigF("SCS", 3.3, 5.5, "spi_cs")], "spi", ["ethernet"]);
comms("Ethernet ENC28J60", "Ethernet", "Microchip", "Ethernet SPI 10 Mb/s; alimentação 3,3 V, entradas toleram 5 V.", [vin("VCC", 3.3, 3.6, 180), gnd(), sigF("SCK", 3.3, 5.5, "spi_sck"), sigF("SO", 3.3, 3.6, "spi_miso"), sigF("SI", 3.3, 5.5, "spi_mosi"), sigF("CS", 3.3, 5.5, "spi_cs"), sigF("INT", 3.3, 3.6)], "spi", ["ethernet"]);
comms("Ethernet LAN8720 (RMII)", "Ethernet", "Microchip", "PHY RMII para ESP32 (WT32-ETH01/Olimex).", [vin("VCC", 3.3, 3.6, 60), gnd(), sigS("MDC", 3.6), sigS("MDIO", 3.6), sigS("CRS", 3.6), sigS("TX_EN", 3.6)], "none", ["ethernet", "rmii"]);
comms("RFID RC522 13,56 MHz", "RFID/NFC", "NXP", "Leitor MIFARE SPI; SOMENTE 3,3 V.", [vin("3.3V", 3.3, 3.6, 26), gnd(), sigF("SDA", 3.3, 3.6, "spi_cs"), sigF("SCK", 3.3, 3.6, "spi_sck"), sigF("MOSI", 3.3, 3.6, "spi_mosi"), sigF("MISO", 3.3, 3.6, "spi_miso"), sigF("RST", 3.3, 3.6), sigF("IRQ", 3.3, 3.6)], "spi", ["rfid", "nfc"]);
comms("NFC PN532 v3", "RFID/NFC", "NXP", "Leitor NFC I2C/SPI/UART; 3,3–5 V.", i2cPins(5.5, 100), "i2c", ["nfc"]);
comms("RFID RDM6300 125 kHz", "RFID/NFC", "Genérico", "Leitor EM4100 UART; TX em 5 V.", uartPins(5, 5.5, 5, 5.5, 50), "uart", ["rfid"]);
comms("CC1101 433 MHz", "Sub-GHz", "Texas Instruments", "Transceptor sub-GHz SPI; 3,3 V.", loraSpi().slice(0, 7), "spi", ["cc1101", "radio"]);
comms("Rádio 433 MHz FS1000A + XY-MK-5V", "Sub-GHz", "Genérico", "Par TX/RX ASK simples.", [vin("VCC", 5, 12, 10), gnd(), sigF("DATA", 5, 5.5)], "digital_out", ["433", "radio"]);
comms("XBee 3 (Zigbee/802.15.4)", "Zigbee", "Digi", "Módulo Zigbee UART 3,3 V.", uartPins(3.3, 3.6, 3.3, 3.6, 45), "uart", ["zigbee", "xbee"]);
for (const [name, logic] of [["USB-UART CP2102", 3.3], ["USB-UART CH340G", 5], ["USB-UART FT232RL", 5], ["USB-UART CH9102F", 3.3], ["Conversor RS232 MAX3232", 3.3]] as const) {
  comms(`Conversor ${name}`, "USB-Serial", name.split(" ")[1] ?? "Genérico", `Ponte USB ↔ UART com lógica ${logic} V.`, [vout("5V", 5, 500), vout("3V3", 3.3, 50), gnd(), sigF("TXD", logic, 5.5, "uart_tx"), sigF("RXD", logic, 5.5, "uart_rx")], "uart", ["usb", "serial"]);
}
comms("Conversor de nível lógico 4 canais (BSS138)", "Nível lógico", "Genérico", "Converte sinais bidirecionais entre 3,3 V (LV) e 5 V (HV).", [vin("HV", 5, 5.5, 1), vin("LV", 3.3, 3.6, 1), gnd(), gnd("GND2"), sigF("HV1", 5, 5.5), sigF("HV2", 5, 5.5), sigF("HV3", 5, 5.5), sigF("HV4", 5, 5.5), sigF("LV1", 3.3, 3.6), sigF("LV2", 3.3, 3.6), sigF("LV3", 3.3, 3.6), sigF("LV4", 3.3, 3.6)], "none", ["nivel logico", "level shifter"]);
comms("Conversor de nível TXS0108E (8 canais)", "Nível lógico", "Texas Instruments", "Conversor bidirecional automático 8 canais.", [vin("VCCB", 5, 5.5, 1), vin("VCCA", 3.3, 3.6, 1), gnd(), sigF("A1", 3.3, 3.6), sigF("A2", 3.3, 3.6), sigF("B1", 5, 5.5), sigF("B2", 5, 5.5), sigF("OE", 3.3, 3.6)], "none", ["nivel logico"]);

// ═════════════════════════ 5. ALIMENTAÇÃO ═════════════════════════

const powerAdd = (name: string, family: string, description: string, pins: PinDef[], extra: Partial<Entry> = {}) => add({ name, category: "power", family, description, pins, tags: ["energia", "alimentacao", ...(extra.tags ?? [])], ...extra });
for (const s of [1, 2, 3, 4, 5, 6]) {
  for (const mah of [300, 450, 650, 850, 1000, 1300, 1500, 2200, 3000, 4000, 5000, 6000]) {
    if (s === 1 && mah > 3000) continue;
    if (s >= 5 && mah < 850) continue;
    const c = mah <= 850 ? 75 : mah <= 2200 ? 50 : 35;
    powerAdd(`Bateria LiPo ${s}S ${(s * 3.7).toFixed(1)} V ${mah} mAh ${c}C${s >= 2 ? " (XT60)" : " (JST)"}`, "LiPo", `Pack LiPo ${s}S: nominal ${(s * 3.7).toFixed(1)} V, carga completa ${(s * 4.2).toFixed(1)} V, até ${Math.round((c * mah) / 1000)} A. Inversão de polaridade = incêndio.`, sourcePins(s * 4.2, c * mah, "+", "-"), { shape: "battery", color: s >= 4 ? "#111827" : "#1e3a8a", tags: ["lipo", "bateria", `${s}s`] });
  }
}
const cells: [string, number, string][] = [["Samsung 25R 2500 mAh", 20000, "Samsung"], ["Samsung 30Q 3000 mAh", 15000, "Samsung"], ["Samsung 35E 3500 mAh", 8000, "Samsung"], ["LG HG2 3000 mAh", 20000, "LG"], ["LG MJ1 3500 mAh", 10000, "LG"], ["Sony/Murata VTC6 3000 mAh", 15000, "Murata"], ["Panasonic NCR18650B 3400 mAh", 6800, "Panasonic"], ["Molicel P26A 2600 mAh", 35000, "Molicel"], ["Molicel P28A 2800 mAh", 35000, "Molicel"], ["EVE 33V 3200 mAh", 10000, "EVE"]];
for (const [name, amps, manufacturer] of cells) powerAdd(`Célula 18650 ${name}`, "Li-ion 18650", `Célula Li-ion 3,6 V nominal (4,2 V cheia), descarga até ${amps / 1000} A.`, sourcePins(4.2, amps), { manufacturer, shape: "battery", color: "#047857", tags: ["18650", "li-ion"] });
for (const [name, amps] of [["Molicel P42A 4200 mAh", 45000], ["Samsung 40T 4000 mAh", 35000], ["Samsung 50E 5000 mAh", 9800], ["LG M50LT 5000 mAh", 7300]] as const) powerAdd(`Célula 21700 ${name}`, "Li-ion 21700", "Célula Li-ion 21700 de alta capacidade.", sourcePins(4.2, amps), { shape: "battery", color: "#0369a1", tags: ["21700", "li-ion"] });
for (const n of [1, 2, 3, 4]) powerAdd(`Suporte ${n}x 18650 em série`, "Suporte de baterias", `Suporte para ${n} células 18650 em série (${(n * 4.2).toFixed(1)} V cheio).`, sourcePins(n * 4.2, 10000), { shape: "battery", color: "#111827", tags: ["18650", "suporte"] });
for (const n of [2, 3, 4, 6, 8]) powerAdd(`Suporte ${n}x AA (${(n * 1.5).toFixed(1)} V)`, "Suporte de pilhas", `Suporte para ${n} pilhas AA alcalinas (${(n * 1.6).toFixed(1)} V novas).`, sourcePins(n * 1.6, 2000), { shape: "battery", color: "#111827", tags: ["aa", "pilha"] });
powerAdd("Bateria 9 V", "Bateria primária", "Bateria alcalina 9 V (≈500 mAh).", sourcePins(9.6, 500), { shape: "battery", color: "#ca8a04" });
powerAdd("Bateria CR2032 3 V", "Bateria primária", "Bateria de lítio tipo moeda 225 mAh.", sourcePins(3.0, 20), { shape: "battery", color: "#9ca3af" });
for (const [name, v] of [["Pack NiMH 6 V 2000 mAh", 7.2], ["Pack NiMH 7,2 V 3000 mAh", 8.4], ["Bateria chumbo-ácido 12 V 7 Ah", 13.8], ["Bateria LiFePO4 12,8 V 6 Ah", 14.6], ["Bateria LiFePO4 3,2 V 32700 6 Ah", 3.65]] as const) powerAdd(name, "Pack recarregável", "Bateria recarregável.", sourcePins(v, 20000), { shape: "battery", color: "#1f2937" });

for (const s of [1, 2, 3, 4]) {
  for (const amps of [3, 10, 20, 40]) {
    powerAdd(`BMS ${s}S ${amps} A (Li-ion)`, "BMS", `Proteção ${s}S: sobrecarga (4,25 V/célula), descarga profunda, curto e sobrecorrente de ${amps} A.`, [vin("B+", s * 4.2, s * 4.3, 1), gnd("B-"), vout("P+", s * 4.2, amps * 1000), gnd("P-")], { color: "#065f46", tags: ["bms", "protecao"] });
  }
}
for (const [name, out] of [["TP4056 Micro-USB", false], ["TP4056 USB-C", false], ["TP4056 USB-C com proteção (DW01A)", true], ["TP4056 Micro-USB com proteção", true]] as const) {
  powerAdd(`Carregador ${name}`, "Carregador Li-ion", "Carregador linear 1 A para 1 célula Li-ion (4,2 V).", [vin("IN+", 5, 8, 1000), gnd("IN-"), vout("B+", 4.2, 1000), gnd("B-"), ...(out ? [vout("OUT+", 4.2, 3000), gnd("OUT-")] : [])], { color: "#1e40af", tags: ["tp4056", "carregador"] });
}
for (const [name, inMax, outV, outMa] of [["IP5306 (power bank 5 V 2,1 A)", 5.5, 5, 2100], ["MCP73831 (carregador 500 mA)", 6, 4.2, 500], ["BQ24074 (carregador com power path)", 10, 4.4, 1500], ["CN3791 (MPPT solar)", 28, 4.2, 4000]] as const) {
  powerAdd(`Carregador ${name}`, "Carregador Li-ion", "Gerenciamento de carga de bateria.", regulatorPins(5, inMax, outV, outMa), { tags: ["carregador"] });
}
const bucks: [string, number, number, number][] = [
  ["LM2596 ajustável (saída 5 V)", 40, 5, 3000], ["LM2596 fixo 3,3 V", 40, 3.3, 3000], ["LM2596 fixo 5 V", 40, 5, 3000], ["LM2596 fixo 12 V", 40, 12, 3000], ["LM2596 com display de tensão", 40, 5, 3000],
  ["XL4015 5 A (saída 5 V)", 36, 5, 5000], ["XL4016 8 A (saída 12 V)", 40, 12, 8000], ["MP1584EN (saída 5 V)", 28, 5, 3000], ["MP1584EN (saída 3,3 V)", 28, 3.3, 3000], ["Mini-360 MP2307 (saída 5 V)", 23, 5, 1800],
  ["Pololu D24V50F5 (5 V 5 A)", 38, 5, 5000], ["Pololu D24V22F5 (5 V 2,5 A)", 36, 5, 2500], ["Pololu D36V28F5 (5 V 3,2 A)", 50, 5, 3200], ["Pololu D24V10F3 (3,3 V 1 A)", 36, 3.3, 1000],
  ["Step-down 12/24 V → 5 V 3 A USB", 32, 5, 3000], ["Step-down 300 W 20 A (saída 12 V)", 40, 12, 20000], ["DROK buck-boost 1,2–36 V (saída 12 V)", 32, 12, 3000],
];
for (const [name, inMax, outV, outMa] of bucks) powerAdd(`Regulador buck ${name}`, "Regulador step-down", `Conversor buck: entrada até ${inMax} V → ${outV} V / ${outMa / 1000} A.`, regulatorPins(12, inMax, outV, outMa), { color: "#1e3a8a", tags: ["buck", "step-down", "regulador"] });
const boosts: [string, number, number, number][] = [["MT3608 (saída 5 V)", 24, 5, 2000], ["MT3608 (saída 12 V)", 24, 12, 2000], ["XL6009 (saída 12 V)", 32, 12, 4000], ["XL6009 (saída 24 V)", 32, 24, 3000], ["XL6019 (saída 19 V)", 40, 19, 5000], ["Pololu U3V40F12 (12 V)", 12, 12, 2000], ["Pololu S7V8F3 buck-boost 3,3 V", 11.8, 3.3, 1000], ["Pololu S9V11F5 buck-boost 5 V", 16, 5, 1500], ["Pololu U1V10F5 boost 5 V", 5.5, 5, 600], ["Boost 0,9–5 V → 5 V USB", 5, 5, 600], ["Boost 150 W (saída 19 V)", 32, 19, 6000]];
for (const [name, inMax, outV, outMa] of boosts) powerAdd(`Regulador boost ${name}`, "Regulador step-up", `Conversor elevador: entrada até ${inMax} V → ${outV} V.`, regulatorPins(3.7, inMax, outV, outMa), { color: "#7c2d12", tags: ["boost", "step-up", "regulador"] });
const linears: [string, number, number, number][] = [["LM7805", 35, 5, 1500], ["LM7809", 35, 9, 1500], ["LM7812", 35, 12, 1500], ["LM7833", 35, 3.3, 1500], ["L78L05 (100 mA)", 30, 5, 100], ["AMS1117-3.3", 15, 3.3, 800], ["AMS1117-5.0", 15, 5, 800], ["AP2112K-3.3", 6, 3.3, 600], ["HT7333", 12, 3.3, 250], ["MCP1700-3302", 6, 3.3, 250], ["LD1117V33", 15, 3.3, 800], ["LM1117-3.3", 15, 3.3, 800], ["LM317 (saída 5 V)", 40, 5, 1500], ["LM338 (saída 12 V)", 35, 12, 5000], ["LP2985-33", 16, 3.3, 150], ["TPS7A4700 (baixo ruído)", 36, 5, 1000]];
for (const [name, inMax, outV, outMa] of linears) powerAdd(`Regulador linear ${name}`, "Regulador linear", `LDO/linear: entrada até ${inMax} V → ${outV} V / ${outMa} mA. Dissipa (Vin−Vout)×I em calor.`, linearRegPins(inMax, outV, outMa), { shape: "chip", color: "#111827", tags: ["ldo", "linear", "regulador"] });
for (const v of [5, 9, 12, 15, 20]) powerAdd(`Gatilho USB-C PD ${v} V`, "USB-C PD", `Negocia ${v} V de um carregador USB Power Delivery.`, sourcePins(v, v >= 15 ? 3000 : 3000, "VBUS", "GND"), { tags: ["usb-c", "pd"] });
for (const [v, a] of [[5, 2], [5, 3], [5, 10], [9, 2], [12, 2], [12, 5], [12, 10], [12, 30], [24, 2], [24, 5], [24, 10], [36, 10], [48, 5]] as const) {
  powerAdd(`Fonte chaveada ${v} V ${a} A`, "Fonte de bancada", `Fonte AC/DC ${v} V / ${a} A (${v * a} W).`, sourcePins(v, a * 1000, "V+", "V-"), { color: "#9ca3af", tags: ["fonte", "psu"] });
}
powerAdd("Fonte de bancada ajustável 30 V 5 A (saída 12 V)", "Fonte de bancada", "Fonte de laboratório com limite de corrente.", sourcePins(12, 5000, "V+", "V-"), { color: "#1f2937" });
powerAdd("Porta USB 5 V (computador)", "USB", "Alimentação de uma porta USB 2.0 (500 mA).", sourcePins(5, 500, "VBUS", "GND"), { color: "#334155" });
powerAdd("Carregador USB 5 V 2 A", "USB", "Fonte USB 5 V / 2 A.", sourcePins(5, 2000, "VBUS", "GND"), { color: "#334155" });
powerAdd("Painel solar 6 V 2 W", "Solar", "Painel fotovoltaico (Voc ≈ 7,2 V).", sourcePins(7.2, 330), { color: "#1e3a8a", tags: ["solar"] });
powerAdd("Painel solar 18 V 20 W", "Solar", "Painel fotovoltaico (Voc ≈ 21,6 V).", sourcePins(21.6, 1100), { color: "#1e3a8a", tags: ["solar"] });
powerAdd("Supercapacitor 2,7 V 100 F", "Supercapacitor", "Armazenamento de energia de alta potência.", [vin("+", 2.5, 2.7, 0), gnd("-")], { shape: "capacitor", color: "#0f172a" });
powerAdd("Conector XT60 (par)", "Conector", "Conector de potência 60 A.", [pas("+"), pas("-")], { shape: "chip", color: "#eab308" });
powerAdd("Conector XT30 (par)", "Conector", "Conector de potência 30 A.", [pas("+"), pas("-")], { shape: "chip", color: "#eab308" });
powerAdd("Jack DC 5,5×2,1 mm", "Conector", "Entrada de fonte DC.", [pas("+"), pas("-")], { shape: "chip", color: "#111827" });
powerAdd("Chave liga/desliga KCD1", "Chave", "Interruptor gangorra 6 A.", [pas("1"), pas("2")], { shape: "chip", color: "#111827" });
powerAdd("Fusível lâmina 5 A", "Proteção", "Fusível automotivo.", [pas("1"), pas("2")], { shape: "chip", color: "#ea580c" });
powerAdd("Fusível rearmável PTC 500 mA", "Proteção", "Polyfuse rearmável.", [pas("1"), pas("2")], { shape: "chip", color: "#ca8a04" });

// ═════════════════════════ 6. PASSIVOS & SEMICONDUTORES ═════════════════════════

const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const ohmLabel = (ohms: number) => (ohms >= 1e6 ? `${+(ohms / 1e6).toFixed(2)} MΩ` : ohms >= 1e3 ? `${+(ohms / 1e3).toFixed(2)} kΩ` : `${+ohms.toFixed(2)} Ω`);
for (const decade of [1, 10, 100, 1e3, 1e4, 1e5, 1e6]) {
  for (const base of E24) {
    const ohms = Math.round(base * decade * 100) / 100;
    add({ name: `Resistor ${ohmLabel(ohms)} 1/4 W 1%`, category: "passive", family: "Resistor E24", description: `Resistor de filme metálico ${ohmLabel(ohms)}, 1/4 W, tolerância 1%.`, pins: [pas("1"), pas("2")], shape: "resistor", color: "#60a5fa", ohms, code: "none", tags: ["resistor", "e24", ohmLabel(ohms).replace(" ", "").toLowerCase()] });
  }
}
const capLabel = (pf: number) => (pf >= 1e6 ? `${+(pf / 1e6).toFixed(2)} µF` : pf >= 1e3 ? `${+(pf / 1e3).toFixed(2)} nF` : `${pf} pF`);
for (const decade of [10, 100, 1e3, 1e4, 1e5]) {
  for (const base of [1.0, 1.5, 2.2, 3.3, 4.7, 6.8]) {
    const pf = Math.round(base * decade);
    add({ name: `Capacitor cerâmico ${capLabel(pf)} 50 V`, category: "passive", family: "Capacitor cerâmico", description: `Capacitor cerâmico multicamada ${capLabel(pf)}, 50 V, sem polaridade.`, pins: [pas("1"), pas("2")], shape: "capacitor", color: "#ca8a04", code: "none", tags: ["capacitor", "ceramico"] });
  }
}
add({ name: "Capacitor cerâmico 1 µF 50 V", category: "passive", family: "Capacitor cerâmico", description: "Capacitor cerâmico 1 µF.", pins: [pas("1"), pas("2")], shape: "capacitor", color: "#ca8a04", code: "none", tags: ["capacitor"] });
for (const uf of [1, 2.2, 4.7, 10, 22, 47, 100, 220, 470, 1000, 2200, 4700]) {
  for (const v of [16, 25, 50]) {
    if (uf >= 2200 && v === 50) continue;
    add({ name: `Capacitor eletrolítico ${uf} µF ${v} V`, category: "passive", family: "Capacitor eletrolítico", description: `Eletrolítico ${uf} µF / ${v} V, POLARIZADO: tensão reversa ou acima de ${v} V faz o capacitor estufar e explodir.`, pins: [vin("+", v * 0.7, v, 0), gnd("-")], shape: "capacitor", color: "#1e3a8a", code: "none", tags: ["capacitor", "eletrolitico", "polarizado"] });
  }
}
const leds: [string, number, string][] = [["vermelho", 2.0, "#ef4444"], ["verde", 2.2, "#22c55e"], ["azul", 3.2, "#3b82f6"], ["amarelo", 2.1, "#eab308"], ["branco", 3.2, "#f8fafc"], ["laranja", 2.1, "#f97316"], ["UV 395 nm", 3.4, "#a855f7"], ["infravermelho 940 nm", 1.3, "#7f1d1d"], ["rosa", 3.2, "#ec4899"], ["verde-água", 3.2, "#2dd4bf"]];
for (const size of ["3 mm", "5 mm", "10 mm"]) {
  for (const [color, vf, hex] of leds) {
    add({ name: `LED ${size} ${color}`, category: "passive", family: "LED", description: `LED ${color} ${size}, Vf ≈ ${vf} V, 20 mA. SEMPRE use resistor em série (ex.: 220–330 Ω em 5 V).`, pins: [vin("A", vf, vf + 0.6, 20), gnd("K")], shape: "led", color: hex, code: "digital_out", tags: ["led", color] });
  }
}
for (const kind of ["cátodo comum", "ânodo comum"]) add({ name: `LED RGB 5 mm ${kind}`, category: "passive", family: "LED RGB", description: "LED RGB de 4 terminais; resistor por canal.", pins: [pas("R"), pas("G"), pas("B"), kind.startsWith("c") ? gnd("COM") : vin("COM", 3.2, 3.8, 60)], shape: "led", color: "#f8fafc", code: "pwm_out", tags: ["led", "rgb"] });
const pixels: [string, number][] = [["Fita WS2812B 30 LEDs/m (1 m)", 30], ["Fita WS2812B 60 LEDs/m (1 m)", 60], ["Fita WS2812B 144 LEDs/m (1 m)", 144], ["Anel WS2812B 8 LEDs", 8], ["Anel WS2812B 12 LEDs", 12], ["Anel WS2812B 16 LEDs", 16], ["Anel WS2812B 24 LEDs", 24], ["Matriz WS2812B 8x8", 64], ["Matriz WS2812B 16x16", 256], ["Barra WS2812B 8 LEDs", 8], ["Fita SK6812 RGBW 60 LEDs/m", 60], ["LED WS2812B unitário (PCB)", 1]];
for (const [name, n] of pixels) add({ name, category: "passive", family: "LED endereçável", manufacturer: "Worldsemi", description: `${n} LED(s) endereçáveis; 5 V até ${n * 60} mA no branco total. DIN exige ≥0,7×VDD (3,5 V em 5 V).`, pins: [vin("5V", 5, 5.5, n * 60), gnd(), pin("DIN", "signal", { maxVolts: 5.5 }), sigF("DOUT", 5, 5.5)], shape: "led", color: "#111827", code: "neopixel", library: "Adafruit_NeoPixel", tags: ["ws2812b", "neopixel", "led"] });
for (const [name, family] of [["1N4007 (1 A 1000 V)", "Diodo retificador"], ["1N4148 (sinal)", "Diodo de sinal"], ["1N5819 Schottky 1 A", "Diodo Schottky"], ["1N5822 Schottky 3 A", "Diodo Schottky"], ["SS34 Schottky 3 A (SMD)", "Diodo Schottky"], ["Zener 3,3 V BZX55C3V3", "Diodo Zener"], ["Zener 5,1 V BZX55C5V1", "Diodo Zener"], ["Zener 12 V BZX55C12", "Diodo Zener"], ["TVS SMBJ5.0A", "Diodo TVS"], ["Ponte retificadora KBP307", "Ponte retificadora"]] as const) {
  add({ name: `Diodo ${name}`, category: "passive", family, description: `${family}.`, pins: [pas("A"), pas("K")], shape: "chip", color: "#111827", code: "none", tags: ["diodo"] });
}
for (const name of ["2N2222A (NPN)", "BC547 (NPN)", "BC548 (NPN)", "BC337 (NPN)", "BC557 (PNP)", "BC327 (PNP)", "2N3904 (NPN)", "2N3906 (PNP)", "S8050 (NPN)", "S8550 (PNP)", "TIP120 (Darlington NPN)", "TIP122 (Darlington NPN)", "TIP31C (NPN potência)", "TIP42C (PNP potência)", "BD139 (NPN)", "BD140 (PNP)"]) {
  add({ name: `Transistor ${name}`, category: "passive", family: "Transistor BJT", description: "Transistor bipolar para chaveamento/amplificação; use resistor na base.", pins: [pas("E"), pas("B"), pas("C")], shape: "chip", color: "#111827", code: "digital_out", tags: ["transistor", "bjt"] });
}
for (const name of ["IRF520N", "IRF540N", "IRLZ44N (nível lógico)", "IRLB8721 (nível lógico)", "IRF3205", "IRFZ44N", "2N7000", "BS170", "AO3400 (SMD)", "IRF9540N (canal P)", "FQP30N06L (nível lógico)", "IRF4905 (canal P)"]) {
  add({ name: `MOSFET ${name}`, category: "passive", family: "MOSFET", description: "MOSFET de potência; para 3,3 V prefira versões de nível lógico (IRLZ44N, IRLB8721).", pins: [pas("G"), pas("D"), pas("S")], shape: "chip", color: "#111827", code: "digital_out", tags: ["mosfet", "chaveamento"] });
}
add({ name: "Módulo MOSFET IRF520 (carga até 24 V)", category: "passive", family: "Módulo MOSFET", description: "Módulo de chaveamento low-side; IRF520 não satura bem com 3,3 V.", pins: [vin("VIN", 12, 24, 0), gnd(), sigF("SIG", 3.3, 5.5, "pwm"), pas("V+"), pas("V-")], color: "#7f1d1d", code: "pwm_out", tags: ["mosfet", "modulo"] });
add({ name: "Módulo MOSFET duplo D4184 (15 A)", category: "passive", family: "Módulo MOSFET", description: "Chaveamento PWM até 36 V com MOSFET de nível lógico.", pins: [vin("DC+", 12, 36, 0), gnd("DC-"), sigF("PWM", 3.3, 5.5, "pwm"), pas("OUT+"), pas("OUT-")], color: "#1e3a8a", code: "pwm_out", tags: ["mosfet", "modulo"] });
for (const name of ["PC817", "4N35", "6N137 (alta velocidade)", "TLP281-4 (4 canais)"]) add({ name: `Optoacoplador ${name}`, category: "passive", family: "Optoacoplador", description: "Isolação galvânica entre circuitos.", pins: [pas("A"), pas("K"), pas("C"), pas("E")], shape: "chip", color: "#111827", code: "none", tags: ["opto", "isolacao"] });
for (const k of [1, 2, 5, 10, 20, 50, 100, 500]) add({ name: `Potenciômetro ${k} kΩ linear`, category: "passive", family: "Potenciômetro", description: `Potenciômetro rotativo ${k} kΩ (B${k}K); cursor como divisor de tensão.`, pins: [pas("1"), pin("W", "analog", { maxVolts: 50 }), pas("3")], shape: "chip", color: "#1d4ed8", code: "analog_in", tags: ["potenciometro"] });
for (const k of [10, 100]) add({ name: `Potenciômetro deslizante ${k} kΩ`, category: "passive", family: "Potenciômetro", description: "Potenciômetro linear deslizante.", pins: [pas("1"), pin("W", "analog", { maxVolts: 50 }), pas("3")], shape: "chip", color: "#1d4ed8", code: "analog_in", tags: ["potenciometro"] });
for (const name of ["Botão táctil 6x6 mm", "Botão táctil 12x12 mm", "Botão de emergência NC 22 mm", "Chave fim de curso KW12", "Chave fim de curso óptica", "Chave tilt SW-520D", "Chave reed", "Microchave com alavanca", "Chave DIP 4 vias", "Teclado matricial 4x4"]) {
  add({ name, category: "passive", family: "Chave/Botão", description: "Entrada mecânica: use INPUT_PULLUP e leia LOW quando acionada.", pins: [pas("1"), pas("2")], shape: "chip", color: name.includes("emergência") ? "#dc2626" : "#111827", code: "digital_in", tags: ["botao", "chave", "entrada"] });
}
for (const mhz of [4, 8, 12, 16, 20, 25]) add({ name: `Cristal ${mhz} MHz HC-49`, category: "passive", family: "Cristal", description: "Cristal de quartzo com capacitores de carga de 22 pF.", pins: [pas("1"), pas("2")], shape: "chip", color: "#9ca3af", code: "none", tags: ["cristal", "clock"] });
for (const uh of [10, 22, 47, 100, 220]) add({ name: `Indutor ${uh} µH 3 A`, category: "passive", family: "Indutor", description: "Indutor de potência para conversores.", pins: [pas("1"), pas("2")], shape: "chip", color: "#334155", code: "none", tags: ["indutor"] });
for (const name of ["Display OLED 0,96\" SSD1306 I2C", "Display OLED 1,3\" SH1106 I2C", "Display LCD 16x2 I2C (PCF8574)", "Display LCD 20x4 I2C (PCF8574)", "Display TFT 1,8\" ST7735 SPI", "Display TFT 2,4\" ILI9341 SPI", "Display e-Paper 2,9\" SPI", "Display 7 segmentos TM1637", "Matriz LED 8x8 MAX7219"]) {
  const spi = name.includes("SPI") || name.includes("MAX7219");
  add({ name, category: "passive", family: "Display", description: "Display para interface local.", pins: spi ? spiPins(5.5, 40) : name.includes("TM1637") ? [vin("VCC", 5, 5.5, 30), gnd(), sigS("CLK", 5.5), sigS("DIO", 5.5)] : i2cPins(5.5, 20), code: spi ? "spi" : name.includes("TM1637") ? "digital_out" : "i2c", i2cAddress: name.includes("LCD") ? 0x27 : 0x3c, color: "#0f172a", tags: ["display", "tela"] });
}
for (const name of ["Protoboard 830 pontos", "Protoboard 400 pontos", "Protoboard 170 pontos (mini)"]) add({ name, category: "passive", family: "Protoboard", description: "Placa de ensaio sem solda.", pins: [pas("+"), pas("-")], shape: "chip", color: "#f1f5f9", code: "none", tags: ["protoboard"] });

// ═════════════════════════ 7. CHASSIS & ESTRUTURAS ═════════════════════════

const chassisMounts = (w: number, h: number, cols: number, rows: number) =>
  Array.from({ length: cols * rows }, (_, i) => ({ x: Math.round(((i % cols) + 1) * (w / (cols + 1))), y: Math.round((Math.floor(i / cols) + 1) * (h / (rows + 1))) }));
const chassis: [string, string, number, number, number, number, string][] = [
  ["Chassi 2WD acrílico (2 motores TT)", "Chassi 2WD", 340, 220, 3, 2, "#93c5fd"],
  ["Chassi 2WD redondo acrílico", "Chassi 2WD", 300, 300, 3, 3, "#c4b5fd"],
  ["Chassi 4WD acrílico duplo andar", "Chassi 4WD", 380, 260, 3, 3, "#93c5fd"],
  ["Chassi 4WD alumínio", "Chassi 4WD", 400, 280, 4, 3, "#cbd5e1"],
  ["Chassi Mecanum 4WD alumínio", "Chassi Mecanum", 420, 300, 4, 3, "#cbd5e1"],
  ["Chassi omni 3 rodas (kiwi)", "Chassi Omni", 340, 340, 3, 3, "#e2e8f0"],
  ["Chassi esteira (tank) T100", "Chassi esteira", 420, 260, 4, 2, "#475569"],
  ["Chassi esteira (tank) TP101 metal", "Chassi esteira", 440, 280, 4, 3, "#475569"],
  ["Chassi seguidor de linha compacto", "Chassi 2WD", 260, 180, 2, 2, "#fca5a5"],
  ["Chassi balancing robot (2 rodas)", "Chassi autoequilibrante", 220, 320, 2, 3, "#e2e8f0"],
  ["Plataforma hexápode 18 DOF", "Hexápode", 380, 380, 3, 3, "#e2e8f0"],
  ["Quadro drone F450", "Drone", 400, 400, 3, 3, "#111827"],
  ["Quadro drone 5\" freestyle (carbono)", "Drone", 320, 320, 2, 2, "#18181b"],
  ["Braço robótico 4 DOF MeArm (acrílico)", "Braço robótico", 280, 300, 2, 3, "#fdba74"],
  ["Braço robótico 4 DOF alumínio", "Braço robótico", 300, 320, 2, 3, "#cbd5e1"],
  ["Braço robótico 6 DOF alumínio (MG996R)", "Braço robótico", 340, 360, 3, 3, "#cbd5e1"],
  ["Braço robótico 6 DOF SO-ARM100", "Braço robótico", 320, 360, 3, 3, "#f8fafc"],
  ["Suporte pan-tilt SG90", "Pan-tilt", 160, 160, 2, 2, "#111827"],
  ["Gimbal pan-tilt alumínio MG996R", "Pan-tilt", 200, 200, 2, 2, "#cbd5e1"],
  ["Base giratória com rolamento 120 mm", "Base", 220, 220, 2, 2, "#94a3b8"],
];
for (const [name, family, w, h, cols, rows, color] of chassis) {
  add({ name, category: "structure", family, description: "Estrutura mecânica com pontos de fixação: solte módulos perto dos furos para encaixe magnético.", pins: [], shape: "chassis", color, size: { w, h }, mounts: chassisMounts(w, h, cols, rows), code: "none", tags: ["chassi", "estrutura", "robo"] });
}
for (const profile of ["2020", "2040", "2060", "2080", "4040", "3030"]) {
  for (const mm of [100, 200, 300, 400, 500, 600, 1000]) {
    const w = Math.max(80, Math.min(400, mm / 2));
    const holes = Math.max(2, Math.round(mm / 100));
    const mounts = Array.from({ length: holes }, (_, i) => ({ x: Math.round(((i + 1) * w) / (holes + 1)), y: 9 }));
    add({ name: `Perfil V-Slot ${profile} ${mm} mm`, category: "structure", family: "Perfil V-Slot", manufacturer: "OpenBuilds", description: `Perfil de alumínio ${profile} (canal V/T) com ${mm} mm.`, pins: [], shape: "profile", color: "#cbd5e1", size: { w, h: Number(profile.slice(2)) > 20 ? 30 : 18 }, mounts, code: "none", tags: ["v-slot", "perfil", "aluminio"] });
  }
}
const wheels = ["Roda 65 mm (motor TT)", "Roda 43 mm (N20)", "Roda 34 mm (N20)", "Roda 85 mm borracha", "Roda 100 mm off-road", "Roda Mecanum 60 mm (esquerda)", "Roda Mecanum 60 mm (direita)", "Roda Mecanum 80 mm (esquerda)", "Roda Mecanum 80 mm (direita)", "Roda Mecanum 97 mm (esquerda)", "Roda Mecanum 97 mm (direita)", "Roda Omni 48 mm", "Roda Omni 58 mm", "Roda Omni 100 mm", "Roda boba (caster) 1\"", "Roda boba Pololu ball caster 3/8\"", "Esteira de borracha 4WD"];
for (const name of wheels) add({ name, category: "structure", family: name.includes("Mecanum") ? "Roda Mecanum" : name.includes("Omni") ? "Roda Omni" : "Roda", description: "Roda para robôs móveis.", pins: [], shape: "wheel", color: "#18181b", size: { w: 70, h: 70 }, code: "none", tags: ["roda", "mobilidade"] });
for (const name of ["Cantoneira 2020 (L)", "Placa de junção em T 2020", "Suporte de motor NEMA 17", "Suporte de motor JGA25", "Acoplamento flexível 5x8 mm", "Fuso trapezoidal T8 300 mm", "Rolamento 608ZZ", "Polia GT2 20 dentes", "Correia GT2 6 mm (1 m)", "Eixo linear 8 mm 300 mm", "Rolamento linear LM8UU", "Espaçador M3 latão 10 mm (kit)", "Parafuso M3x8 (kit)", "Inserto roscado M3 (kit)"]) {
  add({ name, category: "structure", family: "Mecânica", description: "Peça mecânica de montagem.", pins: [], shape: "profile", color: "#a1a1aa", size: { w: 90, h: 24 }, mounts: [{ x: 45, y: 12 }], code: "none", tags: ["mecanica", "fixacao"] });
}

export const COMPONENTS: readonly ComponentDef[] = catalog;
export const COMPONENT_BY_ID: ReadonlyMap<string, ComponentDef> = new Map(catalog.map((c) => [c.id, c]));

export function categoryCounts(): Record<Category, number> {
  const counts = { mcu: 0, sensor: 0, actuator: 0, comms: 0, power: 0, passive: 0, structure: 0 } satisfies Record<Category, number>;
  for (const c of catalog) counts[c.category]++;
  return counts;
}

/** Token search over name/family/manufacturer/tags; every token must match. */
export function searchComponents(query: string, category: Category | "all", limit = 120): ComponentDef[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  const out: ComponentDef[] = [];
  for (const c of catalog) {
    if (category !== "all" && c.category !== category) continue;
    if (tokens.every((t) => c.search.includes(t))) {
      out.push(c);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function countMatches(query: string, category: Category | "all"): number {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  let n = 0;
  for (const c of catalog) if ((category === "all" || c.category === category) && tokens.every((t) => c.search.includes(t))) n++;
  return n;
}
