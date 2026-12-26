export class GameAudio {
  private ctx: AudioContext | null = null;
  muted = false;

  private ac(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  toggle(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  play(name: "clack" | "stack" | "dice" | "discard" | "claim"): void {
    if (this.muted) return;
    const ctx = this.ac();
    if (ctx.state === "suspended") void ctx.resume();
    if (name === "clack") this.noise(0.05, 1800, 0.08);
    else if (name === "stack") this.tone(420, 0.06, 0.05);
    else if (name === "dice") this.noise(0.12, 900, 0.12);
    else if (name === "discard") this.tone(260, 0.08, 0.09);
    else this.tone(520, 0.1, 0.08);
  }

  private tone(freq: number, dur: number, gain: number): void {
    const ctx = this.ac();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    o.type = "triangle";
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  }

  private noise(dur: number, freq: number, gain: number): void {
    const ctx = this.ac();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start();
  }
}
