import type { PinBus, PinDef } from "./types";

/**
 * Electrical pin profiles. Every catalogue entry is built from one of these, so the short-circuit
 * engine knows real supply ranges, logic levels, tolerances and current figures for each family.
 */

type Extra = Partial<Omit<PinDef, "id" | "kind">>;

export const pin = (id: string, kind: PinDef["kind"], extra: Extra = {}): PinDef => ({ id, label: extra.label ?? id, kind, ...extra });
export const gnd = (id = "GND"): PinDef => pin(id, "ground");
export const vin = (id: string, volts: number, maxVolts: number, drawMa: number): PinDef => pin(id, "power_in", { volts, maxVolts, drawMa });
export const vout = (id: string, volts: number, maxCurrentMa: number): PinDef => pin(id, "power_out", { volts, maxVolts: volts * 1.1, maxCurrentMa });
/** Signal whose level follows the module supply (pull-ups / no level shifter). */
export const sigS = (id: string, maxVolts: number, bus?: PinBus): PinDef => pin(id, "signal", { followsSupply: true, maxVolts, bus });
/** Input-only signal: has a tolerance but never drives the line. */
export const sigIn = (id: string, maxVolts: number, bus?: PinBus): PinDef => pin(id, "signal", { maxVolts, bus });
/** Signal with a fixed logic level. */
export const sigF = (id: string, volts: number, maxVolts: number, bus?: PinBus): PinDef => pin(id, "signal", { volts, maxVolts, bus });
export const motor = (id: string): PinDef => pin(id, "motor");
export const pas = (id: string, bus?: PinBus): PinDef => pin(id, "passive", { bus });

// ── Microcontroller boards ─────────────────────────────────────────

const mcuGpio = (label: string, code: string, volts: number, maxVolts: number, bus?: PinBus, analog = false): PinDef =>
  pin(label, analog ? "analog" : "signal", { volts, maxVolts, code, bus });

const ESP32_BUSES: Record<number, PinBus> = { 21: "i2c_sda", 22: "i2c_scl", 18: "spi_sck", 19: "spi_miso", 23: "spi_mosi", 5: "spi_cs", 17: "uart_tx", 16: "uart_rx" };

export function esp32Pins(gpios: number[], buses: Record<number, PinBus> = ESP32_BUSES, analogFrom = 32): PinDef[] {
  return [
    vout("3V3", 3.3, 600),
    vout("5V", 5, 500), // USB 5 V rail (board assumed on USB)
    gnd("GND"),
    gnd("GND2"),
    ...gpios.map((g) => mcuGpio(`GPIO${g}`, String(g), 3.3, 3.6, buses[g], g >= analogFrom)),
  ];
}

export const ESP32_DEVKIT_GPIO = [2, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39];
export const ESP32_S3_GPIO = [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21, 38, 39, 40, 41, 42, 47, 48];
export const ESP32_S3_BUSES: Record<number, PinBus> = { 8: "i2c_sda", 9: "i2c_scl", 12: "spi_sck", 13: "spi_miso", 11: "spi_mosi", 10: "spi_cs", 17: "uart_tx", 18: "uart_rx" };
export const ESP32_C3_GPIO = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 21];
export const ESP32_C3_BUSES: Record<number, PinBus> = { 8: "i2c_sda", 9: "i2c_scl", 4: "spi_sck", 5: "spi_miso", 6: "spi_mosi", 7: "spi_cs", 21: "uart_tx", 20: "uart_rx" };

export function esp8266Pins(): PinDef[] {
  const d = ["D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8"];
  const bus: Record<string, PinBus> = { D1: "i2c_scl", D2: "i2c_sda", D5: "spi_sck", D6: "spi_miso", D7: "spi_mosi", D8: "spi_cs" };
  return [vout("3V3", 3.3, 500), vout("VU", 5, 500), gnd(), ...d.map((p) => mcuGpio(p, p, 3.3, 3.6, bus[p])), mcuGpio("A0", "A0", 3.3, 3.3, undefined, true)];
}

/** 5 V AVR/Renesas boards (Uno, Nano, Mega, Leonardo, Pro Mini 5 V). */
export function arduino5vPins(opts: { digital: number; analog: number; has3v3: boolean; sda: string; scl: string }): PinDef[] {
  const pins: PinDef[] = [vout("5V", 5, 500), ...(opts.has3v3 ? [vout("3V3", 3.3, 50)] : []), vin("VIN", 9, 20, 50), gnd(), gnd("GND2")];
  const busFor = (label: string): PinBus | undefined =>
    label === opts.sda ? "i2c_sda" : label === opts.scl ? "i2c_scl" : label === "D13" ? "spi_sck" : label === "D12" ? "spi_miso" : label === "D11" ? "spi_mosi" : label === "D10" ? "spi_cs" : label === "D1" ? "uart_tx" : label === "D0" ? "uart_rx" : undefined;
  for (let i = 2; i < opts.digital; i++) pins.push(mcuGpio(`D${i}`, String(i), 5, 5.5, busFor(`D${i}`)));
  for (let i = 0; i < opts.analog; i++) pins.push(mcuGpio(`A${i}`, `A${i}`, 5, 5.5, busFor(`A${i}`), true));
  return pins;
}

/** 3.3 V Arduino-class boards (Due, Nano 33, MKR, Pro Mini 3.3 V, SAMD/nRF feathers). */
export function mcu3v3Pins(opts: { digital: number; analog: number; tolerant5v?: boolean; vinMax?: number }): PinDef[] {
  const max = opts.tolerant5v ? 5.5 : 3.6;
  const pins: PinDef[] = [vout("3V3", 3.3, 300), vout("VUSB", 5, 500), vin("VIN", 5, opts.vinMax ?? 6, 60), gnd(), gnd("GND2")];
  const bus: Record<string, PinBus> = { D11: "spi_mosi", D12: "spi_miso", D13: "spi_sck", D10: "spi_cs", D1: "uart_tx", D0: "uart_rx" };
  for (let i = 0; i < opts.digital; i++) pins.push(mcuGpio(`D${i}`, String(i), 3.3, max, bus[`D${i}`]));
  for (let i = 0; i < opts.analog; i++) pins.push(mcuGpio(`A${i}`, `A${i}`, 3.3, max, i === 4 ? "i2c_sda" : i === 5 ? "i2c_scl" : undefined, true));
  return pins;
}

/** STM32 boards: most GPIOs are 5 V tolerant (FT), ADC pins are not. */
export function stm32Pins(extra: string[] = []): PinDef[] {
  const analog = ["PA0", "PA1", "PA2", "PA3", "PA4", "PA5", "PA6", "PA7", "PB0", "PB1"];
  const ft = ["PA8", "PA9", "PA10", "PA15", "PB3", "PB4", "PB5", "PB6", "PB7", "PB8", "PB9", "PB10", "PB11", "PB12", "PB13", "PB14", "PB15", "PC13", ...extra];
  const bus: Record<string, PinBus> = { PB6: "i2c_scl", PB7: "i2c_sda", PA5: "spi_sck", PA6: "spi_miso", PA7: "spi_mosi", PA4: "spi_cs", PA9: "uart_tx", PA10: "uart_rx" };
  return [
    vout("3V3", 3.3, 300),
    vout("5V", 5, 500),
    gnd(),
    gnd("GND2"),
    ...analog.map((p) => mcuGpio(p, p, 3.3, 3.6, bus[p], true)),
    ...ft.map((p) => mcuGpio(p, p, 3.3, 5.5, bus[p])),
  ];
}

/** Raspberry Pi 40-pin header (BCM numbering, 3.3 V, NOT 5 V tolerant). */
export function rpiPins(): PinDef[] {
  const bcm = [2, 3, 4, 17, 27, 22, 10, 9, 11, 0, 5, 6, 13, 19, 26, 14, 15, 18, 23, 24, 25, 8, 7, 12, 16, 20, 21];
  const bus: Record<number, PinBus> = { 2: "i2c_sda", 3: "i2c_scl", 10: "spi_mosi", 9: "spi_miso", 11: "spi_sck", 8: "spi_cs", 14: "uart_tx", 15: "uart_rx", 18: "pwm" };
  return [vout("5V", 5, 1000), vout("3V3", 3.3, 500), gnd(), gnd("GND2"), ...bcm.map((g) => mcuGpio(`GPIO${g}`, String(g), 3.3, 3.6, bus[g]))];
}

/** RP2040 / RP2350 boards (Pico family). */
export function picoPins(): PinDef[] {
  const gp = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 26, 27, 28];
  const bus: Record<number, PinBus> = { 4: "i2c_sda", 5: "i2c_scl", 18: "spi_sck", 16: "spi_miso", 19: "spi_mosi", 17: "spi_cs", 0: "uart_tx", 1: "uart_rx" };
  return [vout("VBUS", 5, 500), vin("VSYS", 5, 5.5, 50), vout("3V3", 3.3, 300), gnd(), gnd("GND2"), ...gp.map((g) => mcuGpio(`GP${g}`, String(g), 3.3, 3.6, bus[g], g >= 26))];
}

/** Teensy 4.x (i.MX RT1062): 3.3 V, NOT 5 V tolerant. */
export function teensyPins(count = 24): PinDef[] {
  const bus: Record<number, PinBus> = { 18: "i2c_sda", 19: "i2c_scl", 13: "spi_sck", 12: "spi_miso", 11: "spi_mosi", 10: "spi_cs", 1: "uart_tx", 0: "uart_rx" };
  const pins: PinDef[] = [vout("VUSB", 5, 500), vin("VIN", 5, 5.5, 100), vout("3V3", 3.3, 250), gnd(), gnd("GND2")];
  for (let i = 0; i < count; i++) pins.push(mcuGpio(`D${i}`, String(i), 3.3, 3.6, bus[i], i >= 14 && i <= 23));
  return pins;
}

// ── Peripheral modules ─────────────────────────────────────────────

/** I2C breakout. `maxSupply` 5.5 = on-board regulator; 3.6 = 3.3 V-only part. */
export const i2cPins = (maxSupply: number, drawMa = 5): PinDef[] => [vin("VCC", maxSupply > 4 ? 5 : 3.3, maxSupply, drawMa), gnd(), sigS("SDA", maxSupply, "i2c_sda"), sigS("SCL", maxSupply, "i2c_scl")];
export const i2cIntPins = (maxSupply: number, drawMa = 5): PinDef[] => [...i2cPins(maxSupply, drawMa), sigS("INT", maxSupply)];
export const spiPins = (maxSupply: number, drawMa = 10): PinDef[] => [
  vin("VCC", maxSupply > 4 ? 5 : 3.3, maxSupply, drawMa),
  gnd(),
  sigS("SCK", maxSupply, "spi_sck"),
  sigS("MISO", maxSupply, "spi_miso"),
  sigS("MOSI", maxSupply, "spi_mosi"),
  sigS("CS", maxSupply, "spi_cs"),
];
/** UART module with a fixed logic level (common for 5 V-powered radios with 3.3 V logic). */
export const uartPins = (supply: number, maxSupply: number, logic: number, rxMax: number, drawMa = 30): PinDef[] => [
  vin("VCC", supply, maxSupply, drawMa),
  gnd(),
  sigF("TX", logic, rxMax, "uart_tx"),
  sigIn("RX", rxMax, "uart_rx"),
];
export const analogPins = (maxSupply: number, drawMa = 5): PinDef[] => [vin("VCC", maxSupply > 4 ? 5 : 3.3, maxSupply, drawMa), gnd(), pin("AO", "analog", { followsSupply: true, maxVolts: maxSupply })];
export const analogDigitalPins = (maxSupply: number, drawMa = 10): PinDef[] => [...analogPins(maxSupply, drawMa), sigS("DO", maxSupply)];
export const digitalPins = (maxSupply: number, drawMa = 5, out = "OUT"): PinDef[] => [vin("VCC", maxSupply > 4 ? 5 : 3.3, maxSupply, drawMa), gnd(), sigS(out, maxSupply)];
export const dhtPins = (): PinDef[] => [vin("VCC", 5, 6, 2.5), sigS("DATA", 6, "onewire"), gnd()];
export const oneWirePins = (): PinDef[] => [vin("VDD", 5, 5.5, 1.5), sigS("DQ", 5.5, "onewire"), gnd()];
/** 5 V-only ultrasonic: ECHO drives a 5 V level (needs a divider on 3.3 V MCUs). */
export const ultrasonicPins = (): PinDef[] => [vin("VCC", 5, 5.5, 15), sigIn("TRIG", 5.5), sigF("ECHO", 5, 5.5), gnd()];
/** UART LiDAR: 5 V supply, 3.3 V logic. */
export const lidarUartPins = (drawMa: number): PinDef[] => [vin("VCC", 5, 5.5, drawMa), gnd(), sigF("TX", 3.3, 3.6, "uart_tx"), sigIn("RX", 5.5, "uart_rx")];
export const hx711Pins = (): PinDef[] => [vin("VCC", 5, 5.5, 1.5), gnd(), sigS("DT", 5.5), sigS("SCK", 5.5), pas("E+"), pas("E-"), pas("A+"), pas("A-")];
export const bridgePins = (): PinDef[] => [pas("E+"), pas("E-"), pas("A+"), pas("A-")];

// ── Actuators ──────────────────────────────────────────────────────

export const servoPins = (maxSupply: number, drawMa: number): PinDef[] => [vin("V+", 5, maxSupply, drawMa), gnd(), sigF("SIG", 3.3, 5.5, "pwm")];
export const dcMotorPins = (): PinDef[] => [motor("M+"), motor("M-")];
export const bldcPins = (): PinDef[] => [motor("A"), motor("B"), motor("C")];
export const stepperPins = (): PinDef[] => [motor("A+"), motor("A-"), motor("B+"), motor("B-")];
export const relayPins = (coilVolts: number, channels: number): PinDef[] => [
  vin("VCC", coilVolts, coilVolts * 1.1, 70 * channels),
  gnd(),
  ...Array.from({ length: channels }, (_, i) => sigF(`IN${i + 1}`, 3.3, 5.5)),
  ...Array.from({ length: Math.min(channels, 2) }, (_, i) => [pas(`COM${i + 1}`), pas(`NO${i + 1}`), pas(`NC${i + 1}`)]).flat(),
];
export const stepDriverPins = (vmotMax: number): PinDef[] => [
  vin("VMOT", 12, vmotMax, 20),
  gnd("GND_M"),
  vin("VDD", 3.3, 5.5, 5),
  gnd(),
  sigF("STEP", 3.3, 5.5),
  sigF("DIR", 3.3, 5.5),
  sigF("EN", 3.3, 5.5),
  motor("1A"),
  motor("1B"),
  motor("2A"),
  motor("2B"),
];
export const loadPins = (volts: number, maxVolts: number, drawMa: number): PinDef[] => [vin("+", volts, maxVolts, drawMa), gnd("-")];

// ── Power ──────────────────────────────────────────────────────────

export const sourcePins = (volts: number, maxCurrentMa: number, plus = "+", minus = "-"): PinDef[] => [vout(plus, volts, maxCurrentMa), gnd(minus)];
export const regulatorPins = (inNominal: number, inMax: number, outVolts: number, outMa: number): PinDef[] => [
  vin("IN+", inNominal, inMax, 10),
  gnd("IN-"),
  vout("OUT+", outVolts, outMa),
  gnd("OUT-"),
];
export const linearRegPins = (inMax: number, outVolts: number, outMa: number): PinDef[] => [vin("IN", outVolts + 2, inMax, 5), gnd(), vout("OUT", outVolts, outMa)];
