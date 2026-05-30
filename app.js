/**
 * app.js — UI と PoseDetector / MusicEngine を繋ぐエントリポイント
 */

const engine   = new MusicEngine();
let detector   = null;
let mode       = 'camera';
let mouseHeld  = false;

// --- DOM refs ---
const video       = document.getElementById('video');
const poseCanvas  = document.getElementById('pose-canvas');
const mouseCanvas = document.getElementById('mouse-canvas');
const statusEl    = document.getElementById('pose-status');
const cameraArea  = document.getElementById('camera-container');
const mousePad    = document.getElementById('mouse-pad');

const btnStart  = document.getElementById('btn-start');
const btnStop   = document.getElementById('btn-stop');
const btnCamera = document.getElementById('btn-camera');
const btnMouse  = document.getElementById('btn-mouse');

const scaleSelect   = document.getElementById('scale-select');
const rootSelect    = document.getElementById('root-select');
const bpmSlider     = document.getElementById('bpm-slider');
const bpmVal        = document.getElementById('bpm-val');
const drumPattern   = document.getElementById('drum-pattern');
const reverbSlider  = document.getElementById('reverb-amount');
const delaySlider   = document.getElementById('delay-amount');
const chordInput    = document.getElementById('chord-input');
const btnPlayChord  = document.getElementById('btn-play-chord');

// --- 開始 / 停止 ---
btnStart.addEventListener('click', async () => {
  await engine.start();
  btnStart.disabled = true;
  btnStop.disabled  = false;

  if (mode === 'camera') {
    await startCamera();
  } else {
    setupMousePad();
  }
});

btnStop.addEventListener('click', () => {
  engine.stop();
  detector?.stop();
  btnStart.disabled = false;
  btnStop.disabled  = true;
  statusEl.textContent = '停止中';
  document.getElementById('note-melody').textContent = '—';
  document.getElementById('note-bass').textContent   = '—';
});

// --- モード切替 ---
btnCamera.addEventListener('click', () => {
  mode = 'camera';
  btnCamera.classList.add('active');
  btnMouse.classList.remove('active');
  cameraArea.classList.remove('hidden');
  mousePad.classList.add('hidden');
});

btnMouse.addEventListener('click', () => {
  mode = 'mouse';
  btnMouse.classList.add('active');
  btnCamera.classList.remove('active');
  cameraArea.classList.add('hidden');
  mousePad.classList.remove('hidden');
  setupMousePad();
});

// --- カメラ起動 ---
async function startCamera() {
  detector = new PoseDetector(video, poseCanvas);

  detector.addEventListener('statusChange', (e) => {
    statusEl.textContent = e.detail === 'running' ? '検出中...' : '停止';
  });

  detector.addEventListener('poseData', (e) => {
    const data   = e.detail;
    const result = engine.updateFromPose(data);
    updateMappingInfo(data, result);
  });

  try {
    statusEl.textContent = 'カメラ起動中...';
    await detector.start();
  } catch {
    statusEl.textContent = 'カメラエラー — マウスモードをお試しください';
  }
}

// --- マウスパッド ---
function setupMousePad() {
  const ctx = mouseCanvas.getContext('2d');

  const resize = () => {
    mouseCanvas.width  = mousePad.clientWidth;
    mouseCanvas.height = mousePad.clientHeight;
    drawMouseGrid(ctx);
  };
  resize();
  new ResizeObserver(resize).observe(mousePad);

  mouseCanvas.addEventListener('mousemove', (e) => {
    if (!mouseHeld) return;
    const x = e.offsetX / mouseCanvas.width;
    const y = e.offsetY / mouseCanvas.height;
    engine.updateFromMouse(x, y);
    drawMouseCursor(ctx, e.offsetX, e.offsetY);
    document.getElementById('info-pitch').textContent = Math.round(y * 100) + '%';
    document.getElementById('info-pan').textContent   = Math.round(x * 100) + '%';
    document.getElementById('info-bass').textContent  = Math.round(Math.min(1, y * 1.5) * 100) + '%';
  });

  mouseCanvas.addEventListener('mousedown', (e) => {
    mouseHeld = true;
    const x = e.offsetX / mouseCanvas.width;
    const y = e.offsetY / mouseCanvas.height;
    engine.updateFromMouse(x, y);
  });

  mouseCanvas.addEventListener('mouseup',    () => { mouseHeld = false; });
  mouseCanvas.addEventListener('mouseleave', () => { mouseHeld = false; });

  mouseCanvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const rect  = mouseCanvas.getBoundingClientRect();
    const touch = e.touches[0];
    const x = (touch.clientX - rect.left) / mouseCanvas.width;
    const y = (touch.clientY - rect.top)  / mouseCanvas.height;
    engine.updateFromMouse(x, y);
    drawMouseCursor(ctx, x * mouseCanvas.width, y * mouseCanvas.height);
  }, { passive: false });
}

function drawMouseGrid(ctx) {
  const w = mouseCanvas.width;
  const h = mouseCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#2d2d3a';
  ctx.lineWidth = 1;

  for (let i = 0; i <= 8; i++) {
    const x = (w / 8) * i;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let i = 0; i <= 6; i++) {
    const y = (h / 6) * i;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px system-ui';
  ctx.fillText('← 低音　　高音 →', 8, h - 10);
}

function drawMouseCursor(ctx, x, y) {
  drawMouseGrid(ctx);
  ctx.strokeStyle = '#7c3aed';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mouseCanvas.height); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(mouseCanvas.width, y); ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#7c3aed99';
  ctx.fill();
}

// --- スケール変更 ---
const updateScale = () => engine.setScale(rootSelect.value, scaleSelect.value);
scaleSelect.addEventListener('change', updateScale);
rootSelect.addEventListener('change',  updateScale);

// --- BPM ---
bpmSlider.addEventListener('input', () => {
  engine.setBPM(parseInt(bpmSlider.value, 10));
  bpmVal.textContent = bpmSlider.value;
});

// --- ドラムパターン ---
drumPattern.addEventListener('change', () => engine.setDrumPattern(drumPattern.value));

// --- ミキサー: ミュートボタン ---
document.querySelectorAll('.mute-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const trackId = btn.dataset.track;
    const muted   = btn.classList.toggle('muted');
    btn.classList.toggle('active', !muted);
    engine.setTrackMute(trackId, muted);
  });
});

// --- ミキサー: 音量スライダー ---
document.querySelectorAll('.track-vol').forEach((slider) => {
  slider.addEventListener('input', () => {
    engine.setTrackVolume(slider.dataset.track, parseInt(slider.value, 10));
  });
});

// --- エフェクト ---
reverbSlider.addEventListener('input', () => {
  engine.setReverb(parseFloat(reverbSlider.value));
  document.getElementById('reverb-val').textContent = Math.round(reverbSlider.value * 100) + '%';
});
delaySlider.addEventListener('input', () => {
  engine.setDelay(parseFloat(delaySlider.value));
  document.getElementById('delay-val').textContent = Math.round(delaySlider.value * 100) + '%';
});

// --- コード入力 → パッドトラック ---
btnPlayChord.addEventListener('click', () => {
  if (chordInput.value.trim()) engine.playChordSequence(chordInput.value);
});
chordInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnPlayChord.click();
});

// --- マッピング情報表示 ---
function updateMappingInfo({ rightHandY, rightHandX, leftHandY }, { melodyNote, bassNote } = {}) {
  const pct = (v) => v != null ? Math.round(v * 100) + '%' : '—';
  document.getElementById('info-pitch').textContent = pct(rightHandY);
  document.getElementById('info-pan').textContent   = pct(rightHandX);
  document.getElementById('info-bass').textContent  = pct(leftHandY);

  if (melodyNote) document.getElementById('note-melody').textContent = melodyNote;
  if (bassNote)   document.getElementById('note-bass').textContent   = bassNote;
}
