"use client";

/**
 * Motor de áudio da bancada — 100% sintetizado com Web Audio API (sem arquivos de som):
 *  click()        encaixe mecânico (transiente de ruído filtrado + "tick" metálico)
 *  sizzle()       chiado elétrico + bip de erro (curto leve/moderado)
 *  startAlarm()   sirene oscilante + trilha tensa (drone grave + pulso) + faíscas aleatórias
 *  startSpray()   jato pressurizado do extintor ("pshhh", ruído branco filtrado)
 * O AudioContext só é criado após um gesto do usuário (política de autoplay dos navegadores).
 */

type Stoppable = { stop: () => void };

class BenchAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private alarm: Stoppable | null = null;
  private spray: Stoppable | null = null;
  muted = false;

  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      const length = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  private noiseSource(ctx: AudioContext, loop = false): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  private envelope(ctx: AudioContext, peak: number, attack: number, decay: number, at = ctx.currentTime): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    return g;
  }

  /** Mechanical snap. */
  click(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const src = this.noiseSource(ctx);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 3200;
    band.Q.value = 4;
    const env = this.envelope(ctx, 0.9, 0.001, 0.05, t);
    src.connect(band).connect(env).connect(this.master);
    src.start(t, Math.random(), 0.08);

    const tick = ctx.createOscillator();
    tick.type = "triangle";
    tick.frequency.setValueAtTime(1800, t);
    tick.frequency.exponentialRampToValueAtTime(900, t + 0.03);
    const tickEnv = this.envelope(ctx, 0.25, 0.001, 0.04, t);
    tick.connect(tickEnv).connect(this.master);
    tick.start(t);
    tick.stop(t + 0.06);
  }

  /** Soft electrical sizzle + error beep (moderate fault). */
  sizzle(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const src = this.noiseSource(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2500;
    const crackle = ctx.createGain();
    crackle.gain.setValueAtTime(0, t);
    for (let i = 0; i < 18; i++) crackle.gain.setValueAtTime(Math.random() < 0.55 ? Math.random() * 0.5 : 0, t + i * 0.022);
    crackle.gain.setValueAtTime(0, t + 0.42);
    src.connect(hp).connect(crackle).connect(this.master);
    src.start(t, Math.random(), 0.45);

    for (const [i, freq] of [880, 660].entries()) {
      const beep = ctx.createOscillator();
      beep.type = "square";
      beep.frequency.value = freq;
      const env = this.envelope(ctx, 0.12, 0.005, 0.1, t + 0.05 + i * 0.14);
      beep.connect(env).connect(this.master);
      beep.start(t + 0.05 + i * 0.14);
      beep.stop(t + 0.2 + i * 0.14);
    }
  }

  /** One high-voltage spark crack. */
  private spark(ctx: AudioContext, out: AudioNode): void {
    const t = ctx.currentTime;
    const src = this.noiseSource(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1500 + Math.random() * 4000;
    bp.Q.value = 1.5;
    const env = this.envelope(ctx, 0.35 + Math.random() * 0.4, 0.001, 0.04 + Math.random() * 0.08, t);
    src.connect(bp).connect(env).connect(out);
    src.start(t, Math.random(), 0.15);
  }

  /** Siren + tense soundtrack + random sparks, looping until stopAlarm(). */
  startAlarm(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master || this.alarm) return;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(1, t + 0.3);
    bus.connect(this.master);

    // Siren: sawtooth swept by a slow LFO, softened by a low-pass.
    const siren = ctx.createOscillator();
    siren.type = "sawtooth";
    siren.frequency.value = 850;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.9;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 350;
    lfo.connect(lfoDepth).connect(siren.frequency);
    const sirenLp = ctx.createBiquadFilter();
    sirenLp.type = "lowpass";
    sirenLp.frequency.value = 2400;
    const sirenGain = ctx.createGain();
    sirenGain.gain.value = 0.11;
    siren.connect(sirenLp).connect(sirenGain).connect(bus);

    // Tense drone: two detuned low saws through a breathing low-pass.
    const droneA = ctx.createOscillator();
    const droneB = ctx.createOscillator();
    droneA.type = "sawtooth";
    droneB.type = "sawtooth";
    droneA.frequency.value = 55;
    droneB.frequency.value = 58.27; // minor second above: dissonant, uneasy
    const droneLp = ctx.createBiquadFilter();
    droneLp.type = "lowpass";
    droneLp.frequency.value = 420;
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.25;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 260;
    breath.connect(breathDepth).connect(droneLp.frequency);
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.16;
    droneA.connect(droneLp);
    droneB.connect(droneLp);
    droneLp.connect(droneGain).connect(bus);

    const oscillators = [siren, lfo, droneA, droneB, breath];
    oscillators.forEach((o) => o.start(t));

    // Heartbeat pulse (pitch-dropping kick) and random sparks.
    const pulse = window.setInterval(() => {
      const now = ctx.currentTime;
      for (const offset of [0, 0.18]) {
        const kick = ctx.createOscillator();
        kick.frequency.setValueAtTime(120, now + offset);
        kick.frequency.exponentialRampToValueAtTime(40, now + offset + 0.15);
        const env = this.envelope(ctx, offset ? 0.35 : 0.55, 0.003, 0.18, now + offset);
        kick.connect(env).connect(bus);
        kick.start(now + offset);
        kick.stop(now + offset + 0.25);
      }
    }, 600);
    let sparkTimer = 0;
    const scheduleSpark = () => {
      sparkTimer = window.setTimeout(() => {
        this.spark(ctx, bus);
        scheduleSpark();
      }, 80 + Math.random() * 380);
    };
    scheduleSpark();

    this.alarm = {
      stop: () => {
        window.clearInterval(pulse);
        window.clearTimeout(sparkTimer);
        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(bus.gain.value, now);
        bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
        oscillators.forEach((o) => o.stop(now + 0.65));
        window.setTimeout(() => bus.disconnect(), 800);
      },
    };
  }

  stopAlarm(): void {
    this.alarm?.stop();
    this.alarm = null;
  }

  /** Burst of crackles when the circuit ignites. */
  ignite(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const src = this.noiseSource(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(6000, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 1.2);
    const env = this.envelope(ctx, 1, 0.01, 1.3, t);
    src.connect(lp).connect(env).connect(this.master);
    src.start(t, 0, 1.5);
    for (let i = 0; i < 8; i++) window.setTimeout(() => this.master && this.spark(ctx, this.master), i * 70);
  }

  /** Pressurised foam spray, looping while the extinguisher is held. */
  startSpray(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master || this.spray) return;
    const t = ctx.currentTime;
    const src = this.noiseSource(ctx, true);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const peak = ctx.createBiquadFilter();
    peak.type = "peaking";
    peak.frequency.value = 5200;
    peak.gain.value = 8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.06);
    src.connect(hp).connect(peak).connect(gain).connect(this.master);
    src.start(t);
    this.spray = {
      stop: () => {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
        src.stop(now + 0.3);
      },
    };
  }

  stopSpray(): void {
    this.spray?.stop();
    this.spray = null;
  }

  /** Short relief chime when the fire is out. */
  extinguished(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const env = this.envelope(ctx, 0.18, 0.01, 0.5, t + i * 0.12);
      o.connect(env).connect(this.master as GainNode);
      o.start(t + i * 0.12);
      o.stop(t + i * 0.12 + 0.6);
    });
  }

  private beepOsc: OscillatorNode | null = null;

  /** Multimeter continuity buzzer (2.7 kHz) while the probes are on the same net. */
  setContinuityBeep(on: boolean): void {
    if (!on) {
      this.beepOsc?.stop();
      this.beepOsc = null;
      return;
    }
    const ctx = this.ensure();
    if (!ctx || !this.master || this.beepOsc) return;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.value = 2700;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    osc.connect(gain).connect(this.master);
    osc.start();
    this.beepOsc = osc;
  }

  stopAll(): void {
    this.stopAlarm();
    this.stopSpray();
    this.setContinuityBeep(false);
  }
}

export const benchAudio = new BenchAudio();
