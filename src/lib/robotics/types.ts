/**
 * Aetheron Robotics Studio — tipos do catálogo, da bancada e do motor elétrico.
 * Os mesmos tipos são usados pela biblioteca, pelo detector de curtos e pelo gerador de código.
 */

export type Category = "mcu" | "sensor" | "actuator" | "comms" | "power" | "passive" | "structure";

export const CATEGORY_LABEL: Record<Category, string> = {
  mcu: "Microcontroladores & SoCs",
  sensor: "Sensores",
  actuator: "Atuadores & Motores",
  comms: "Comunicação & IoT",
  power: "Alimentação",
  passive: "Passivos & Semicondutores",
  structure: "Chassis & Estruturas",
};

/**
 * Electrical role of a pin.
 *  power_out  supplies `volts` (regulator output, battery +, MCU 3V3/5V pin)
 *  power_in   consumes from a supply; `volts` nominal, `maxVolts` absolute maximum
 *  ground     reference / battery −
 *  signal     logic I/O; `volts` = logic level (or follows the part's supply), `maxVolts` tolerance
 *  analog     analog I/O with the same voltage rules as signals
 *  motor      winding / load terminals (high current, not logic)
 *  passive    two-terminal parts with no polarity rules (resistor, ceramic capacitor)
 */
export type PinKind = "power_out" | "power_in" | "ground" | "signal" | "analog" | "motor" | "passive";

/** Bus function used to colour wires and generate code. */
export type PinBus = "i2c_sda" | "i2c_scl" | "spi_sck" | "spi_miso" | "spi_mosi" | "spi_cs" | "uart_tx" | "uart_rx" | "pwm" | "onewire" | "can" | "rs485" | "usb";

export interface PinDef {
  id: string;
  label: string;
  kind: PinKind;
  bus?: PinBus;
  /** power_out: supplied volts; power_in: nominal; signal: logic level. */
  volts?: number;
  /** Absolute maximum the pin tolerates. */
  maxVolts?: number;
  /** Signal level follows whatever feeds the part's power_in pin (modules without level shifting). */
  followsSupply?: boolean;
  /** power_out: current capability (mA). */
  maxCurrentMa?: number;
  /** power_in: typical consumption (mA). */
  drawMa?: number;
  /** MCU pins: identifier used in generated C++ (e.g. "4", "A0", "PA0") or BCM number on SBCs. */
  code?: string;
}

/** How the code generator drives a part. */
export type CodeKind =
  | "dht"
  | "i2c"
  | "analog_in"
  | "digital_in"
  | "digital_out"
  | "pwm_out"
  | "servo"
  | "stepper"
  | "dc_driver"
  | "ultrasonic"
  | "uart"
  | "neopixel"
  | "onewire_temp"
  | "hx711"
  | "spi"
  | "none";

export type Shape = "board" | "module" | "chip" | "battery" | "motor" | "servo" | "resistor" | "capacitor" | "led" | "chassis" | "profile" | "wheel";

export interface ComponentDef {
  id: string;
  name: string;
  category: Category;
  family: string;
  manufacturer: string;
  description: string;
  tags: string[];
  pins: PinDef[];
  shape: Shape;
  /** Body colour (PCB, battery wrap, plastic). */
  color: string;
  accent?: string;
  /** Bench footprint in px (computed from pins when omitted). */
  size?: { w: number; h: number };
  /** Chassis mounting points, relative to the part origin. */
  mounts?: { x: number; y: number }[];
  code: { kind: CodeKind; i2cAddress?: number; library?: string };
  /** Searchable, lower-case, accent-free text. */
  search: string;
  /** Resistors: ohms (drives the colour bands). */
  ohms?: number;
}

export interface PlacedPart {
  uid: string;
  defId: string;
  x: number;
  y: number;
  damaged: boolean;
  /** Clockwise rotation in degrees (0, 90, 180, 270) around the part centre. */
  rot?: number;
}

export interface PinRef {
  uid: string;
  pinId: string;
}

export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
  color: string;
}

export type Severity = "moderate" | "severe";

export interface Hazard {
  /** Stable id (rule + involved pins) so the UI can tell new hazards from known ones. */
  id: string;
  severity: Severity;
  title: string;
  message: string;
  /** Parts on fire / to highlight. */
  parts: string[];
  /** Wires that close the faulty path (removed when burnt parts are replaced). */
  wires: string[];
}
