/**
 * pose-detector.js
 * MediaPipe Holistic を使ったポーズ・手のランドマーク検出。
 * 検出結果を PoseData イベントとして発行する。
 */

export class PoseDetector extends EventTarget {
  constructor(videoEl, canvasEl) {
    super();
    this._video = videoEl;
    this._canvas = canvasEl;
    this._ctx = canvasEl.getContext('2d');
    this._holistic = null;
    this._camera = null;
    this._running = false;
  }

  async init() {
    this._holistic = new Holistic({
      locateFile: (file) =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/holistic/${file}`,
    });

    this._holistic.setOptions({
      modelComplexity: 1,
      smoothLandmarks: true,
      enableSegmentation: false,
      refineFaceLandmarks: false,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    this._holistic.onResults((results) => this._onResults(results));

    this._camera = new Camera(this._video, {
      onFrame: async () => {
        if (this._running) {
          await this._holistic.send({ image: this._video });
        }
      },
      width: 640,
      height: 480,
    });
  }

  async start() {
    if (!this._holistic) await this.init();
    this._running = true;
    await this._camera.start();
    this.dispatchEvent(new CustomEvent('statusChange', { detail: 'running' }));
  }

  stop() {
    this._running = false;
    this._camera?.stop();
    this.dispatchEvent(new CustomEvent('statusChange', { detail: 'stopped' }));
  }

  _onResults(results) {
    const vw = this._video.videoWidth || 640;
    const vh = this._video.videoHeight || 480;
    const cw = this._canvas.clientWidth;
    const ch = this._canvas.clientHeight;

    // 表示キャンバスをCSSの表示サイズに合わせる
    if (this._canvas.width !== cw || this._canvas.height !== ch) {
      this._canvas.width = cw;
      this._canvas.height = ch;
    }

    // オフスクリーンキャンバスをビデオ解像度で用意
    // MediaPipeの描画ヘルパーはcanvas.width/heightを使うため、ビデオ解像度で描く必要がある
    if (!this._offscreen || this._offscreen.width !== vw || this._offscreen.height !== vh) {
      this._offscreen = new OffscreenCanvas(vw, vh);
    }
    const offCtx = this._offscreen.getContext('2d');
    offCtx.clearRect(0, 0, vw, vh);

    if (results.poseLandmarks) {
      drawConnectors(offCtx, results.poseLandmarks, POSE_CONNECTIONS, { color: '#00e5ff33', lineWidth: 2 });
      drawLandmarks(offCtx, results.poseLandmarks, { color: '#00e5ff', lineWidth: 1, radius: 3 });
    }
    if (results.rightHandLandmarks) {
      drawConnectors(offCtx, results.rightHandLandmarks, HAND_CONNECTIONS, { color: '#7c3aed99', lineWidth: 2 });
      drawLandmarks(offCtx, results.rightHandLandmarks, { color: '#7c3aed', lineWidth: 1, radius: 4 });
    }
    if (results.leftHandLandmarks) {
      drawConnectors(offCtx, results.leftHandLandmarks, HAND_CONNECTIONS, { color: '#06b6d499', lineWidth: 2 });
      drawLandmarks(offCtx, results.leftHandLandmarks, { color: '#06b6d4', lineWidth: 1, radius: 4 });
    }

    // object-fit:containのレターボックスオフセットを計算して映像と一致させる
    const videoAspect = vw / vh;
    const containerAspect = cw / ch;
    let ox, oy, dw, dh;
    if (videoAspect > containerAspect) {
      // 横長映像: 左右にフィット、上下にレターボックス
      dw = cw;
      dh = cw / videoAspect;
      ox = 0;
      oy = (ch - dh) / 2;
    } else {
      // 縦長映像: 上下にフィット、左右にレターボックス
      dw = ch * videoAspect;
      dh = ch;
      ox = (cw - dw) / 2;
      oy = 0;
    }

    // オフスクリーンの描画結果を映像と同じ位置・サイズに転写
    const ctx = this._ctx;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(this._offscreen, ox, oy, dw, dh);

    const poseData = this._extractPoseData(results);
    this.dispatchEvent(new CustomEvent('poseData', { detail: poseData }));
  }

  _extractPoseData(results) {
    let rightHandY = null;
    let rightHandX = null;
    let leftHandY = null;
    let handSpread = null;

    if (results.rightHandLandmarks) {
      // 手首 (0番ランドマーク) で位置を取得
      const wrist = results.rightHandLandmarks[0];
      rightHandX = wrist.x; // 0〜1 (映像左端が0)
      rightHandY = wrist.y; // 0〜1 (映像上端が0)

      // 手の開き = 親指先端(4)と小指先端(20)の距離
      const thumb = results.rightHandLandmarks[4];
      const pinky = results.rightHandLandmarks[20];
      handSpread = Math.hypot(thumb.x - pinky.x, thumb.y - pinky.y) * 3;
      handSpread = Math.min(1, handSpread);
    }

    if (results.leftHandLandmarks) {
      const wrist = results.leftHandLandmarks[0];
      leftHandY = wrist.y;
    }

    return { rightHandY, rightHandX, leftHandY, handSpread };
  }
}

window.PoseDetector = PoseDetector;
