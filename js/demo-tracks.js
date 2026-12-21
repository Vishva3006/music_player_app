// Built-in offline studio tracks synthesized cleanly as stereo WAV Blobs
// Allows immediate playback & testing of Bass Boost and Vibing Controls offline

function encodeWav(left, right, sampleRate) {
  const numFrames = left.length;
  const buffer = new ArrayBuffer(44 + numFrames * 4);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numFrames * 4, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // Stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numFrames * 4, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l * 32767, true);
    view.setInt16(offset + 2, r * 32767, true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function synthTrack({ duration = 20, bpm = 92, chords, bassRoots, melody, shimmer = 0.08 }) {
  const sr = 22050;
  const n = Math.floor(sr * duration);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const beatDur = 60 / bpm;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const fadeIn = Math.min(1, t / 0.8);
    const fadeOut = Math.min(1, (duration - t) / 1.4);
    const masterEnv = fadeIn * fadeOut;

    const barIndex = Math.floor(t / (beatDur * 4)) % chords.length;
    const beatPos = (t % beatDur) / beatDur;
    const barBeat = Math.floor(t / beatDur) % 4;
    const chord = chords[barIndex];
    const root = bassRoots[barIndex];

    // Warm Rhodes-like stereo pad chords
    let padL = 0;
    let padR = 0;
    for (let c = 0; c < chord.length; c++) {
      const f = chord[c];
      const wobble = 1 + 0.0022 * Math.sin(2 * Math.PI * (0.4 + c * 0.15) * t);
      const tone = Math.sin(2 * Math.PI * f * wobble * t) + 0.25 * Math.sin(4 * Math.PI * f * t);
      padL += tone * (c % 2 === 0 ? 0.13 : 0.08);
      padR += tone * (c % 2 === 0 ? 0.08 : 0.13);
    }

    // Deep sub-bass groove
    const subPulse = Math.exp(-beatPos * 3.1) * (barBeat === 0 || barBeat === 2 ? 1 : 0.65);
    const bass =
      (Math.sin(2 * Math.PI * root * t) * 0.34 +
        Math.sin(2 * Math.PI * root * 2 * t) * 0.11) *
      (0.45 + 0.55 * subPulse);

    // Soft classic kick on beats 1 and 3
    let kick = 0;
    if (barBeat === 0 || barBeat === 2) {
      const kt = t % beatDur;
      const freq = 48 + 85 * Math.exp(-kt * 28);
      kick = Math.sin(2 * Math.PI * freq * kt) * Math.exp(-kt * 9.5) * 0.42;
    }

    // Delicate gold-bell melody pluck
    const melStep = Math.floor(t / (beatDur * 0.5)) % melody.length;
    const mt = t % (beatDur * 0.5);
    const mf = melody[melStep];
    const bell = mf
      ? (Math.sin(2 * Math.PI * mf * t) + 0.35 * Math.sin(2 * Math.PI * mf * 2 * t)) *
        Math.exp(-mt * 5.2) *
        shimmer
      : 0;

    // Gentle vinyl hi-hat pulse
    const hatT = t % (beatDur * 0.5);
    const hat = Math.random() * 2 - 1;
    const hatEnv = Math.exp(-hatT * 48) * 0.028;

    left[i] = (padL + bass + kick + bell * 1.08 + hat * hatEnv) * masterEnv * 0.85;
    right[i] = (padR + bass + kick + bell * 0.82 + hat * hatEnv * 0.9) * masterEnv * 0.85;
  }

  return { blob: encodeWav(left, right, sr), duration };
}

export function createBuiltInTracks() {
  const specs = [
    {
      id: 'demo-obsidian-nocturne',
      title: 'Obsidian Nocturne',
      artist: 'Lumina Studio Ensemble',
      album: 'Black & Gold Sessions',
      params: {
        duration: 24,
        bpm: 84,
        chords: [
          [220, 261.63, 329.63, 392.0],
          [174.61, 220, 261.63, 329.63],
          [196, 246.94, 293.66, 392.0],
          [164.81, 196, 246.94, 329.63]
        ],
        bassRoots: [55, 43.65, 49, 41.2],
        melody: [440, 0, 523.25, 493.88, 392, 0, 329.63, 392, 440, 0, 659.25, 523.25, 493.88, 0, 392, 0],
        shimmer: 0.085
      }
    },
    {
      id: 'demo-gilded-bass',
      title: 'Gilded Velvet Bass',
      artist: 'Lumina Studio Ensemble',
      album: 'Black & Gold Sessions',
      params: {
        duration: 22,
        bpm: 102,
        chords: [
          [196, 233.08, 293.66, 349.23],
          [155.56, 196, 233.08, 293.66],
          [174.61, 207.65, 261.63, 311.13],
          [146.83, 174.61, 220, 261.63]
        ],
        bassRoots: [49, 38.89, 43.65, 36.71],
        melody: [392, 466.16, 0, 587.33, 523.25, 0, 466.16, 392, 349.23, 0, 466.16, 523.25, 587.33, 0, 392, 0],
        shimmer: 0.075
      }
    },
    {
      id: 'demo-midnight-gold',
      title: 'Midnight Gold Horizon',
      artist: 'Lumina Studio Ensemble',
      album: 'Black & Gold Sessions',
      params: {
        duration: 24,
        bpm: 76,
        chords: [
          [261.63, 329.63, 392.0, 493.88],
          [220, 261.63, 329.63, 392.0],
          [174.61, 220, 261.63, 349.23],
          [196, 246.94, 293.66, 392.0]
        ],
        bassRoots: [65.41, 55, 43.65, 49],
        melody: [523.25, 0, 493.88, 0, 440, 392, 329.63, 0, 349.23, 0, 440, 493.88, 523.25, 0, 392, 0],
        shimmer: 0.09
      }
    }
  ];

  return specs.map((s) => {
    const { blob, duration } = synthTrack(s.params);
    return {
      id: s.id,
      title: s.title,
      artist: s.artist,
      album: s.album,
      duration,
      source: 'demo',
      favorite: s.id === 'demo-obsidian-nocturne',
      addedAt: Date.now(),
      blob,
      coverDataUrl: null
    };
  });
}
