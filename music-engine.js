/**
 * music-engine.js — マルチトラック音楽エンジン
 * Melody / Bass / Drums / Pad の4トラックを Tone.js で管理する。
 */

const SCALES = {
  major:      [0, 2, 4, 5, 7, 9, 11],
  minor:      [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  blues:      [0, 3, 5, 6, 7, 10],
  chromatic:  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function buildScaleNotes(root, scaleName, octaveMin, octaveMax) {
  const rootIdx = NOTE_NAMES.indexOf(root);
  const intervals = SCALES[scaleName] ?? SCALES.pentatonic;
  const notes = [];
  for (let oct = octaveMin; oct <= octaveMax; oct++) {
    for (const interval of intervals) {
      const name = NOTE_NAMES[(rootIdx + interval) % 12] + oct;
      const midi = rootIdx + interval + (oct + 1) * 12;
      notes.push({ name, midi });
    }
  }
  return notes.sort((a, b) => a.midi - b.midi);
}

function yToNote(normalizedY, scaleNotes) {
  if (!scaleNotes.length) return null;
  const idx = Math.round((1 - normalizedY) * (scaleNotes.length - 1));
  return scaleNotes[Math.max(0, Math.min(scaleNotes.length - 1, idx))].name;
}

// ── MelodicTrack ──────────────────────────────────────────────────────────────
class MelodicTrack {
  constructor({ octaveMin, octaveMax, synthType = 'triangle', gainDb = 0 }) {
    this._octaveMin = octaveMin;
    this._octaveMax = octaveMax;
    this._scaleNotes = [];
    this._currentNote = null;
    this._lastNoteAt = 0;
    this._NOTE_INTERVAL = 80; // ms

    this._synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: synthType },
      envelope: { attack: 0.05, decay: 0.2, sustain: 0.6, release: 1.4 },
    });
    this._panner = new Tone.Panner(0);
    this._vol = new Tone.Volume(gainDb);
    this._synth.chain(this._panner, this._vol);
  }

  connect(node) { this._vol.connect(node); }

  updateScaleNotes(root, scaleName) {
    this._scaleNotes = buildScaleNotes(root, scaleName, this._octaveMin, this._octaveMax);
  }

  /** normalizedY (0〜1) から音程を決めてアタック。戻り値: ノート名 | null */
  playFromY(normalizedY) {
    const note = yToNote(normalizedY, this._scaleNotes);
    if (!note) return null;
    const now = Date.now();
    if (note !== this._currentNote && now - this._lastNoteAt > this._NOTE_INTERVAL) {
      this._synth.releaseAll();
      this._synth.triggerAttack(note);
      this._currentNote = note;
      this._lastNoteAt = now;
    }
    return note;
  }

  /** X 座標 (0〜1) → パン */
  setPan(x) { this._panner.pan.rampTo(x * 2 - 1, 0.05); }

  setVolume(db) { this._vol.volume.rampTo(db, 0.1); }
  setMute(muted) { this._vol.mute = muted; }
  release() { this._synth.releaseAll(); this._currentNote = null; }

  dispose() {
    this._synth.dispose();
    this._panner.dispose();
    this._vol.dispose();
  }
}

// ── DrumTrack ─────────────────────────────────────────────────────────────────
const DRUM_PATTERNS = {
  basic: {
    kick:  [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
    snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
    hihat: [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
  },
  offbeat: {
    kick:  [1,0,0,1, 0,0,1,0, 0,1,0,0, 1,0,0,0],
    snare: [0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0],
    hihat: [1,1,1,1, 1,1,1,1, 1,1,1,1, 1,1,1,1],
  },
  halftime: {
    kick:  [1,0,0,0, 0,0,0,0, 1,0,1,0, 0,0,0,0],
    snare: [0,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    hihat: [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
  },
  off: {
    kick: [], snare: [], hihat: [],
  },
};

class DrumTrack {
  constructor() {
    this._kick = new Tone.MembraneSynth({
      pitchDecay: 0.08, octaves: 8,
      envelope: { attack: 0.001, decay: 0.32, sustain: 0, release: 0.1 },
    });
    this._snare = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.18, sustain: 0, release: 0.05 },
    });
    this._hihat = new Tone.MetalSynth({
      frequency: 400, harmonicity: 5.1, modulationIndex: 32,
      resonance: 4000, octaves: 1.5,
      envelope: { attack: 0.001, decay: 0.07, release: 0.01 },
    });

    this._kickVol  = new Tone.Volume(0);
    this._snareVol = new Tone.Volume(-3);
    this._hihatVol = new Tone.Volume(-9);
    this._vol = new Tone.Volume(0);

    this._kick.connect(this._kickVol);
    this._snare.connect(this._snareVol);
    this._hihat.connect(this._hihatVol);
    [this._kickVol, this._snareVol, this._hihatVol].forEach(v => v.connect(this._vol));

    this._seqs = [];
    this._muted = false;
  }

  connect(node) { this._vol.connect(node); }

  start(patternName = 'basic') {
    this._clearSeqs();
    const p = DRUM_PATTERNS[patternName];
    if (!p || patternName === 'off') return;

    this._seqs.push(
      new Tone.Sequence((t, v) => { if (v && !this._muted) this._kick.triggerAttackRelease('C1', '8n', t); }, p.kick, '16n').start(0),
      new Tone.Sequence((t, v) => { if (v && !this._muted) this._snare.triggerAttackRelease('8n', t); },     p.snare, '16n').start(0),
      new Tone.Sequence((t, v) => { if (v && !this._muted) this._hihat.triggerAttackRelease('F#1', '32n', t); }, p.hihat, '16n').start(0),
    );
  }

  changePattern(name) { this.start(name); }

  _clearSeqs() {
    this._seqs.forEach(s => { s.stop(); s.dispose(); });
    this._seqs = [];
  }

  setMute(muted) { this._muted = muted; }
  setVolume(db) { this._vol.volume.rampTo(db, 0.1); }

  dispose() {
    this._clearSeqs();
    [this._kick, this._snare, this._hihat, this._kickVol, this._snareVol, this._hihatVol, this._vol]
      .forEach(n => n.dispose());
  }
}

// ── PadTrack ──────────────────────────────────────────────────────────────────
class PadTrack {
  constructor() {
    this._synth = new Tone.PolySynth(Tone.AMSynth, {
      harmonicity: 1.5,
      envelope: { attack: 0.5, decay: 0.5, sustain: 0.8, release: 2.5 },
    });
    this._vol = new Tone.Volume(-5);
    this._synth.connect(this._vol);
  }

  connect(node) { this._vol.connect(node); }

  playChord(notes) {
    this._synth.releaseAll();
    this._synth.triggerAttack(Array.isArray(notes) ? notes : [notes]);
  }

  release() { this._synth.releaseAll(); }
  setVolume(db) { this._vol.volume.rampTo(db, 0.1); }
  setMute(muted) { this._vol.mute = muted; }
  dispose() { this._synth.dispose(); this._vol.dispose(); }
}

// ── MusicEngine ───────────────────────────────────────────────────────────────
const CHORD_VOICINGS = {
  C:  ['C4','E4','G4'],  D:  ['D4','F#4','A4'], E:  ['E4','G#4','B4'],
  F:  ['F4','A4','C5'],  G:  ['G4','B4','D5'],  A:  ['A4','C#5','E5'],
  B:  ['B4','D#5','F#5'],
  Am: ['A4','C5','E5'],  Dm: ['D4','F4','A4'],  Em: ['E4','G4','B4'],
  Cm: ['C4','Eb4','G4'], Fm: ['F4','Ab4','C5'], Gm: ['G4','Bb4','D5'],
};

export class MusicEngine {
  constructor() {
    this._root = 'C';
    this._scaleName = 'pentatonic';
    this._isRunning = false;

    // マスターチェーン: 各トラック → reverb/delay → limiter → destination
    this._reverb = new Tone.Reverb({ decay: 3, wet: 0.3 });
    this._delay  = new Tone.FeedbackDelay('8n', 0.3);
    this._delay.wet.value = 0.2;
    this._limiter = new Tone.Limiter(-3);
    this._delay.connect(this._reverb);
    this._reverb.connect(this._limiter);
    this._limiter.toDestination();

    // トラック生成
    this.tracks = {
      melody: new MelodicTrack({ octaveMin: 4, octaveMax: 6, synthType: 'triangle', gainDb: 0 }),
      bass:   new MelodicTrack({ octaveMin: 2, octaveMax: 3, synthType: 'sine',     gainDb: -2 }),
      drums:  new DrumTrack(),
      pad:    new PadTrack(),
    };

    // 接続: melody/bass → delay → reverb; drums → limiter直接; pad → reverb
    this.tracks.melody.connect(this._delay);
    this.tracks.bass.connect(this._reverb);
    this.tracks.drums.connect(this._limiter);
    this.tracks.pad.connect(this._reverb);

    this._syncScales();
  }

  _syncScales() {
    this.tracks.melody.updateScaleNotes(this._root, this._scaleName);
    this.tracks.bass.updateScaleNotes(this._root, this._scaleName);
  }

  // ── 外部API ──────────────────────────────────────────────

  setScale(root, scaleName) {
    this._root = root;
    this._scaleName = scaleName;
    this._syncScales();
  }

  setBPM(bpm) { Tone.Transport.bpm.value = bpm; }

  setDrumPattern(name) {
    if (this._isRunning) this.tracks.drums.changePattern(name);
  }

  /**
   * ポーズデータを各トラックにルーティングする。
   * 右手Y → melody音程, 右手X → pan, 左手Y → bass音程
   */
  updateFromPose({ rightHandY, rightHandX, leftHandY }) {
    if (!this._isRunning) return {};
    const result = {};

    if (rightHandY != null) {
      result.melodyNote = this.tracks.melody.playFromY(rightHandY);
    }
    if (rightHandX != null) {
      this.tracks.melody.setPan(rightHandX);
    }
    if (leftHandY != null) {
      result.bassNote = this.tracks.bass.playFromY(leftHandY);
    }
    return result;
  }

  /** マウスモード: X → メロディ音程+パン, Y下半分 → ベース音程 */
  updateFromMouse(x, y) {
    if (!this._isRunning) return;
    this.tracks.melody.playFromY(y);
    this.tracks.melody.setPan(x);
    this.tracks.bass.playFromY(Math.min(1, y * 1.5));
  }

  /** パッドにコードを演奏させる (例: "Am G F E") */
  playChordSequence(text) {
    const tokens = text.trim().split(/\s+/);
    let time = Tone.now();
    for (const token of tokens) {
      const notes = CHORD_VOICINGS[token];
      if (!notes) continue;
      this.tracks.pad.playChord(notes);
      time += Tone.Time('2n').toSeconds() + 0.05;
    }
  }

  // ── トラック個別コントロール ──────────────────────────────

  setTrackVolume(trackId, db) { this.tracks[trackId]?.setVolume(db); }
  setTrackMute(trackId, muted) { this.tracks[trackId]?.setMute(muted); }

  // ── マスターエフェクト ────────────────────────────────────

  setReverb(wet) { this._reverb.wet.rampTo(wet, 0.1); }
  setDelay(wet)  { this._delay.wet.rampTo(wet, 0.1); }

  // ── ライフサイクル ────────────────────────────────────────

  async start() {
    await Tone.start();
    Tone.Transport.start();
    this.tracks.drums.start('basic');
    this._isRunning = true;
  }

  stop() {
    this._isRunning = false;
    Tone.Transport.stop();
    this.tracks.melody.release();
    this.tracks.bass.release();
    this.tracks.pad.release();
  }

  dispose() {
    this.stop();
    Object.values(this.tracks).forEach(t => t.dispose());
    [this._reverb, this._delay, this._limiter].forEach(n => n.dispose());
  }
}

window.MusicEngine = MusicEngine;
