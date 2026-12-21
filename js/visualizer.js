// Gold Spectrum Visualizer (Bars / Wave / Aura Pulse)

export class GoldVisualizer {
  constructor(canvas, engine, glowEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.glowEl = glowEl;
    this.mode = 'bars';
    this.running = false;
    this.freqData = new Uint8Array(128);
    this.waveData = new Uint8Array(256);
    this.phase = 0;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setMode(mode) {
    this.mode = mode;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.floor(rect.width || 600));
    const h = Math.max(96, Math.floor(rect.height || 112));
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  draw() {
    const { ctx, w, h } = this;
    this.phase += 0.03;

    ctx.clearRect(0, 0, w, h);

    // Subtle baseline gold hairline
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const hasAudio = this.engine.getFrequencyData(this.freqData);
    const bassEnergy = hasAudio ? this.engine.getBassEnergy() : 0;

    if (this.glowEl) {
      const scale = 1 + bassEnergy * 0.34;
      const op = 0.45 + bassEnergy * 0.55;
      this.glowEl.style.transform = `scale(${scale.toFixed(3)})`;
      this.glowEl.style.opacity = op.toFixed(2);
    }

    if (this.mode === 'bars') {
      this.drawBars(ctx, w, h, hasAudio);
    } else if (this.mode === 'wave') {
      this.drawWave(ctx, w, h);
    } else {
      this.drawPulse(ctx, w, h, hasAudio, bassEnergy);
    }
  }

  drawBars(ctx, w, h, hasAudio) {
    const barCount = Math.min(48, Math.max(24, Math.floor(w / 12)));
    const gap = 4;
    const barW = (w - gap * (barCount - 1) - 16) / barCount;
    const startX = 8;

    const grad = ctx.createLinearGradient(0, h, 0, 8);
    grad.addColorStop(0, '#7a5a12');
    grad.addColorStop(0.45, '#d4af37');
    grad.addColorStop(0.85, '#f8e396');
    grad.addColorStop(1, '#fff6cf');

    ctx.fillStyle = grad;

    for (let i = 0; i < barCount; i++) {
      let val = 0;
      if (hasAudio) {
        const idx = Math.floor((i / barCount) * 68);
        val = this.freqData[idx] / 255;
      } else {
        val = 0.08 + 0.04 * Math.sin(this.phase + i * 0.35);
      }
      const bh = Math.max(4, val * (h - 20));
      const x = startX + i * (barW + gap);
      const y = h - bh - 8;

      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, barW, bh, [4, 4, 2, 2]);
      else ctx.rect(x, y, barW, bh);
      ctx.fill();

      // Tiny gold cap glint
      ctx.fillStyle = 'rgba(255, 246, 207, 0.85)';
      ctx.fillRect(x, Math.max(4, y - 3), barW, 2);
      ctx.fillStyle = grad;
    }
  }

  drawWave(ctx, w, h) {
    const hasWave = this.engine.getTimeDomainData(this.waveData);
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#8f6916');
    grad.addColorStop(0.3, '#f0d27a');
    grad.addColorStop(0.5, '#fff3bf');
    grad.addColorStop(0.7, '#d4af37');
    grad.addColorStop(1, '#8f6916');

    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.4;
    ctx.shadowColor = 'rgba(240, 210, 122, 0.65)';
    ctx.shadowBlur = 10;

    ctx.beginPath();
    const len = this.waveData.length;
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * w;
      const v = hasWave
        ? (this.waveData[i] - 128) / 128
        : 0.06 * Math.sin(this.phase * 2 + i * 0.14);
      const y = h / 2 + v * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  drawPulse(ctx, w, h, hasAudio, bassEnergy) {
    const cx = w / 2;
    const cy = h / 2;
    const rings = 4;

    for (let r = 0; r < rings; r++) {
      const energy = hasAudio ? bassEnergy : 0.08;
      const radius = 16 + r * 14 + energy * (24 + r * 12) + Math.sin(this.phase + r) * 3;
      const alpha = Math.max(0.08, 0.55 - r * 0.12);
      ctx.strokeStyle = `rgba(240, 210, 122, ${alpha})`;
      ctx.lineWidth = r === 0 ? 2.6 : 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius * 2.1, Math.min(h * 0.44, radius * 0.8), 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const core = ctx.createRadialGradient(cx, cy, 2, cx, cy, 28 + bassEnergy * 30);
    core.addColorStop(0, 'rgba(255, 244, 198, 0.95)');
    core.addColorStop(0.5, 'rgba(212, 175, 55, 0.45)');
    core.addColorStop(1, 'rgba(212, 175, 55, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, 28 + bassEnergy * 30, 0, Math.PI * 2);
    ctx.fill();
  }
}
