// Aurum Audio — Real-Time Web Audio Bass Boost, Vibing Spatializer & 7-Band EQ Engine

export const EQ_FREQUENCIES = [60, 170, 310, 600, 1000, 3000, 12000];
export const EQ_LABELS = ['60', '170', '310', '600', '1k', '3k', '12k'];

export const SOUND_PRESETS = {
  flat: {
    name: 'Flat',
    bassEnabled: false,
    bass: 0,
    sub: 0,
    clarity: 0,
    vibeEnabled: false,
    vibeDepth: 0,
    vibeWidth: 0,
    eq: [0, 0, 0, 0, 0, 0, 0]
  },
  bassKing: {
    name: 'Bass King',
    bassEnabled: true,
    bass: 10.5,
    sub: 7.5,
    clarity: 2.5,
    vibeEnabled: false,
    vibeDepth: 12,
    vibeWidth: 10,
    eq: [7, 5, 1.5, -1, 0, 2.5, 4]
  },
  velvetVibe: {
    name: 'Velvet Vibe',
    bassEnabled: true,
    bass: 6.5,
    sub: 4.5,
    clarity: 3,
    vibeEnabled: true,
    vibeDepth: 58,
    vibeWidth: 42,
    eq: [4, 2.5, 0.5, -0.5, 1, 2, 3.5]
  },
  goldHall: {
    name: 'Gold Hall',
    bassEnabled: true,
    bass: 4,
    sub: 2,
    clarity: 4.5,
    vibeEnabled: true,
    vibeDepth: 76,
    vibeWidth: 64,
    eq: [2.5, 1, 0, 0.5, 1.5, 3, 5]
  },
  lateNight: {
    name: 'Late Night',
    bassEnabled: true,
    bass: 8,
    sub: 6,
    clarity: -1,
    vibeEnabled: true,
    vibeDepth: 48,
    vibeWidth: 36,
    eq: [5, 3.5, 1.5, 0, -1, -0.5, 1]
  },
  vocalShine: {
    name: 'Vocal Shine',
    bassEnabled: false,
    bass: 1.5,
    sub: 0,
    clarity: 4,
    vibeEnabled: true,
    vibeDepth: 22,
    vibeWidth: 18,
    eq: [-1, 0, 1.5, 3, 4, 3.5, 2.5]
  },
  clubPulse: {
    name: 'Club Pulse',
    bassEnabled: true,
    bass: 12.5,
    sub: 9,
    clarity: 5,
    vibeEnabled: true,
    vibeDepth: 34,
    vibeWidth: 52,
    eq: [8, 5.5, 0, -1.5, 1, 4, 6]
  }
};

export function defaultSoundState() {
  return {
    preset: 'velvetVibe',
    bassEnabled: true,
    bass: 6.5,
    sub: 4.5,
    clarity: 3,
    vibeEnabled: true,
    vibeDepth: 58,
    vibeWidth: 42,
    speed: 1,
    eq: [...SOUND_PRESETS.velvetVibe.eq]
  };
}

function createHallImpulse(ctx, seconds = 2.6, decay = 2.7) {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const impulse = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay);
      // Warm velvet tail with gentle stereo variation
      data[i] = (Math.random() * 2 - 1) * env * 0.72;
    }
  }
  return impulse;
}

export class AurumAudioEngine {
  constructor(audioElement) {
    this.audio = audioElement;
    this.ctx = null;
    this.initialized = false;
    this.state = defaultSoundState();
  }

  ensureContext() {
    if (this.initialized) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.source = this.ctx.createMediaElementSource(this.audio);

    // Pre-gain to avoid clipping with heavy bass boost
    this.preGain = this.ctx.createGain();
    this.preGain.gain.value = 0.88;

    // Low-end sculpting: Sub-Bass (48Hz) + Bass Punch (80Hz) + Treble Shine (10kHz)
    this.subFilter = this.ctx.createBiquadFilter();
    this.subFilter.type = 'lowshelf';
    this.subFilter.frequency.value = 48;

    this.bassFilter = this.ctx.createBiquadFilter();
    this.bassFilter.type = 'peaking';
    this.bassFilter.frequency.value = 80;
    this.bassFilter.Q.value = 0.9;

    this.clarityFilter = this.ctx.createBiquadFilter();
    this.clarityFilter.type = 'highshelf';
    this.clarityFilter.frequency.value = 10000;

    // 7-band graphic EQ
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = this.ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.15;
      f.gain.value = 0;
      return f;
    });

    // Vibing Spatializer: parallel warm reverb + stereo echo groove
    this.dryGain = this.ctx.createGain();
    this.wetReverbGain = this.ctx.createGain();
    this.wetEchoGain = this.ctx.createGain();

    this.convolver = this.ctx.createConvolver();
    this.convolver.buffer = createHallImpulse(this.ctx, 2.5, 2.6);

    this.reverbTone = this.ctx.createBiquadFilter();
    this.reverbTone.type = 'lowpass';
    this.reverbTone.frequency.value = 4200;

    this.echoDelayL = this.ctx.createDelay(0.6);
    this.echoDelayL.delayTime.value = 0.14;
    this.echoDelayR = this.ctx.createDelay(0.6);
    this.echoDelayR.delayTime.value = 0.21;
    this.echoFeedback = this.ctx.createGain();
    this.echoFeedback.gain.value = 0.26;
    this.echoMerger = this.ctx.createChannelMerger(2);

    // Master dynamics compressor for warm, punchy loudness without distortion
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3.2;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.18;

    // Analyser for gold visualizer
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.82;

    // Wire serial chain: source -> preGain -> sub -> bass -> clarity -> EQ[0..6]
    this.source.connect(this.preGain);
    this.preGain.connect(this.subFilter);
    this.subFilter.connect(this.bassFilter);
    this.bassFilter.connect(this.clarityFilter);

    let lastNode = this.clarityFilter;
    for (const f of this.eqFilters) {
      lastNode.connect(f);
      lastNode = f;
    }

    // Dry path
    lastNode.connect(this.dryGain);
    this.dryGain.connect(this.compressor);

    // Reverb Vibe path
    lastNode.connect(this.reverbTone);
    this.reverbTone.connect(this.convolver);
    this.convolver.connect(this.wetReverbGain);
    this.wetReverbGain.connect(this.compressor);

    // Stereo Echo Air path
    lastNode.connect(this.echoDelayL);
    lastNode.connect(this.echoDelayR);
    this.echoDelayL.connect(this.echoMerger, 0, 0);
    this.echoDelayR.connect(this.echoMerger, 0, 1);
    this.echoMerger.connect(this.wetEchoGain);
    this.echoMerger.connect(this.echoFeedback);
    this.echoFeedback.connect(this.echoDelayL);
    this.wetEchoGain.connect(this.compressor);

    // Final output
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.initialized = true;
    this.applyState(this.state);
  }

  applyState(nextState) {
    this.state = { ...this.state, ...nextState, eq: [...(nextState.eq || this.state.eq)] };

    // Apply playback tempo/speed immediately even before AudioContext starts
    this.audio.playbackRate = Math.max(0.75, Math.min(1.35, Number(this.state.speed) || 1));

    if (!this.initialized) return;
    const now = this.ctx.currentTime;

    const bassOn = Boolean(this.state.bassEnabled);
    const vibeOn = Boolean(this.state.vibeEnabled);

    const bassGain = bassOn ? this.state.bass : 0;
    const subGain = bassOn ? this.state.sub : 0;

    this.bassFilter.gain.setTargetAtTime(bassGain, now, 0.04);
    this.subFilter.gain.setTargetAtTime(subGain, now, 0.04);
    this.clarityFilter.gain.setTargetAtTime(this.state.clarity || 0, now, 0.04);

    // Compensate headroom when bass is pushed high
    const headroom = Math.max(0.55, 0.9 - (bassGain + subGain) * 0.012);
    this.preGain.gain.setTargetAtTime(headroom, now, 0.06);

    this.eqFilters.forEach((f, i) => {
      f.gain.setTargetAtTime(this.state.eq[i] || 0, now, 0.04);
    });

    const reverbWet = vibeOn ? (this.state.vibeDepth / 100) * 0.62 : 0;
    const echoWet = vibeOn ? (this.state.vibeWidth / 100) * 0.34 : 0;

    this.wetReverbGain.gain.setTargetAtTime(reverbWet, now, 0.06);
    this.wetEchoGain.gain.setTargetAtTime(echoWet, now, 0.06);
    this.dryGain.gain.setTargetAtTime(Math.max(0.62, 1 - reverbWet * 0.32), now, 0.06);
  }

  getFrequencyData(target) {
    if (!this.initialized || !this.analyser) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  getTimeDomainData(target) {
    if (!this.initialized || !this.analyser) return false;
    this.analyser.getByteTimeDomainData(target);
    return true;
  }

  getBassEnergy() {
    if (!this.initialized || !this.analyser) return 0;
    const bins = new Uint8Array(16);
    this.analyser.getByteFrequencyData(bins);
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += bins[i];
    return sum / (10 * 255);
  }
}
