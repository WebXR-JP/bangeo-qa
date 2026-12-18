import * as THREE from 'three';
import type { CircleAnnotation2D, SpatialAnnotation } from '../core/schema';

export interface CaptureAnnotatedScreenshotOptions {
  /** キャプチャ画像の横幅（デフォルト: 960） */
  width?: number;
  /** キャプチャ画像の高さ（デフォルト: 540） */
  height?: number;
  /** キャプチャ時の視野角（虫眼鏡ズームと一致させる場合に指定） */
  fov?: number;
  /** 3D空間上の丸印情報 */
  spatial?: SpatialAnnotation;
  /** スクリーンショット画像に丸印・ラベルを焼き込むか（既定: false = ワールド本来の映像そのまま） */
  drawMarker?: boolean;
  /** 丸印の近くに焼き込むキャプション（任意） */
  caption?: string;
  /** ファイル名（デフォルト: qa-capture-<timestamp>.png） */
  fileName?: string;
}

export interface CaptureAnnotatedScreenshotResult {
  file: File;
  previewDataUrl: string;
  annotations2D: CircleAnnotation2D[];
  cameraPosition: [number, number, number];
  cameraLookAt: [number, number, number];
}

/**
 * Linear (0..255) -> sRGB (0..255) 変換用ルックアップテーブル
 * WebGLRenderTarget から readRenderTargetPixels で読み出したピクセルは Linear のため、
 * 2D Canvas (sRGB) へ転送する前に変換することでワールド本来の色味・明るさを再現します。
 */
const LINEAR_TO_SRGB_LUT = (() => {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const linear = i / 255;
    const srgb =
      linear <= 0.0031308
        ? linear * 12.92
        : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
    lut[i] = Math.max(0, Math.min(255, Math.round(srgb * 255)));
  }
  return lut;
})();

/**
 * WebXRセッション中・デスクトップ両対応のオフスクリーン・スクリーンショット撮影ユーティリティ
 *
 * WebXR中は gl.domElement の直接読み取りが空になる/ステレオ歪みになるケースがあるため、
 * 一時的に XR パイプラインを外した専用 WebGLRenderTarget へ仮想 PerspectiveCamera で
 * 1フレーム描画し、ピクセル読み出し＋3D丸印の2D投影合成を行うことで、
 * VRセッションを終了させずに鮮明なアノテーション付きスクリーンショット PNG File を生成します。
 */
export async function captureAnnotatedScreenshot(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  sourceCamera: THREE.Camera,
  options: CaptureAnnotatedScreenshotOptions = {},
): Promise<CaptureAnnotatedScreenshotResult> {
  const width = options.width ?? 640;
  const height = options.height ?? 360;

  // ソースカメラのワールド位置・向きを取得
  const camPos = new THREE.Vector3();
  const camQuat = new THREE.Quaternion();
  sourceCamera.getWorldPosition(camPos);
  sourceCamera.getWorldQuaternion(camQuat);

  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat).normalize();
  const lookAtPoint = options.spatial
    ? new THREE.Vector3(...options.spatial.position)
    : camPos.clone().add(forward.multiplyScalar(3));

  // キャプチャ専用のモノラル PerspectiveCamera を構築
  const fov =
    options.fov ?? (sourceCamera instanceof THREE.PerspectiveCamera ? sourceCamera.fov : 60);
  const captureCamera = new THREE.PerspectiveCamera(fov, width / height, 0.05, 1000);
  captureCamera.position.copy(camPos);
  captureCamera.quaternion.copy(camQuat);
  captureCamera.updateMatrixWorld(true);
  captureCamera.updateProjectionMatrix();

  const renderTarget = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
  });

  // スクリーンショットに bangeo-qa 自身のUIや玉が写り込まないよう一時非表示
  const hiddenObjects: THREE.Object3D[] = [];
  scene.traverse((obj) => {
    if (obj.name.startsWith('bangeo-qa-') && obj.visible) {
      obj.visible = false;
      hiddenObjects.push(obj);
    }
  });

  const prevTarget = gl.getRenderTarget();
  const prevXrEnabled = gl.xr.enabled;
  const pixelBuffer = new Uint8Array(width * height * 4);

  try {
    gl.xr.enabled = false;
    gl.setRenderTarget(renderTarget);
    gl.render(scene, captureCamera);
    gl.readRenderTargetPixels(renderTarget, 0, 0, width, height, pixelBuffer);
  } finally {
    for (const obj of hiddenObjects) {
      obj.visible = true;
    }
    gl.setRenderTarget(prevTarget);
    gl.xr.enabled = prevXrEnabled;
    renderTarget.dispose();
  }

  // 2D Canvas へ上下反転しながら転送
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context を取得できませんでした。');
  }

  const imageData = ctx.createImageData(width, height);
  const dstData = imageData.data;
  const rowStride = width * 4;
  for (let y = 0; y < height; y++) {
    const srcOffset = (height - 1 - y) * rowStride;
    const dstOffset = y * rowStride;
    for (let x = 0; x < rowStride; x += 4) {
      dstData[dstOffset + x] = LINEAR_TO_SRGB_LUT[pixelBuffer[srcOffset + x]];
      dstData[dstOffset + x + 1] = LINEAR_TO_SRGB_LUT[pixelBuffer[srcOffset + x + 1]];
      dstData[dstOffset + x + 2] = LINEAR_TO_SRGB_LUT[pixelBuffer[srcOffset + x + 2]];
      dstData[dstOffset + x + 3] = pixelBuffer[srcOffset + x + 3];
    }
  }
  ctx.putImageData(imageData, 0, 0);

  // drawMarker=true のときのみ3D丸印を2Dスクリーン座標へ投影して合成描画
  const annotations2D: CircleAnnotation2D[] = [];
  if (options.drawMarker && options.spatial) {
    const projected = new THREE.Vector3(...options.spatial.position).project(captureCamera);
    if (projected.z >= -1 && projected.z <= 1) {
      const nx = (projected.x + 1) * 0.5;
      const ny = (1 - projected.y) * 0.5;

      if (nx >= -0.1 && nx <= 1.1 && ny >= -0.1 && ny <= 1.1) {
        const cx = nx * width;
        const cy = ny * height;
        const dist = Math.max(0.5, camPos.distanceTo(new THREE.Vector3(...options.spatial.position)));
        const radiusPx = Math.max(24, Math.min(110, (options.spatial.radius / dist) * height * 0.9));
        const color = options.spatial.color || '#ff3b5c';

        // 外枠の影
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 8;
        ctx.stroke();

        // メインの丸印リング
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.stroke();

        // 中心ドット
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        // ラベルバッジ
        const label = options.caption || 'QA ポイント';
        ctx.font = 'bold 16px sans-serif';
        const textWidth = ctx.measureText(label).width;
        const badgeX = Math.max(12, Math.min(width - textWidth - 28, cx - textWidth / 2 - 8));
        const badgeY = Math.max(32, cy - radiusPx - 14);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(badgeX, badgeY - 22, textWidth + 16, 28);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(badgeX, badgeY - 22, textWidth + 16, 28);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, badgeX + 8, badgeY - 3);
        ctx.restore();

        annotations2D.push({
          x: Math.max(0, Math.min(1, nx)),
          y: Math.max(0, Math.min(1, ny)),
          radius: Math.max(0.03, Math.min(0.25, radiusPx / Math.min(width, height))),
          color,
          label,
        });
      }
    }
  }

  // 右下にタイムスタンプと透かしを付与
  ctx.save();
  ctx.font = '12px monospace';
  const stamp = `bangeo-qa | ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`;
  const stampW = ctx.measureText(stamp).width;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
  ctx.fillRect(width - stampW - 18, height - 26, stampW + 12, 20);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(stamp, width - stampW - 12, height - 12);
  ctx.restore();

  const previewDataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('スクリーンショットの Blob 生成に失敗しました。'));
    }, 'image/png');
  });

  const fileName = options.fileName ?? `bangeo-qa-${Date.now()}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  return {
    file,
    previewDataUrl,
    annotations2D,
    cameraPosition: [camPos.x, camPos.y, camPos.z],
    cameraLookAt: [lookAtPoint.x, lookAtPoint.y, lookAtPoint.z],
  };
}
