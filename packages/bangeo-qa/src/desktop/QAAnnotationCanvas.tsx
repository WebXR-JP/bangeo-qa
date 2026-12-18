import React, { useEffect, useRef, useState } from 'react';
import type { CircleAnnotation2D } from '../core/schema';

export interface QAAnnotationCanvasProps {
  imageFile: File;
  annotations: CircleAnnotation2D[];
  onChange: (annotations: CircleAnnotation2D[]) => void;
  color?: string;
  radius?: number;
}

/**
 * デスクトップ2D用：画像をクリックして丸印アノテーションを追加・確認できるキャンバス
 */
export function QAAnnotationCanvas({
  imageFile,
  annotations,
  onChange,
  color = '#ef4444',
  radius = 0.08,
}: QAAnnotationCanvasProps) {
  const [imageUrl, setImageUrl] = useState<string>('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(imageFile);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onChange([...annotations, { x, y, radius, color }]);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        ref={containerRef}
        onClick={handleClick}
        style={{
          position: 'relative',
          width: '100%',
          maxHeight: 280,
          overflow: 'hidden',
          borderRadius: 8,
          border: '1px solid #334155',
          cursor: 'crosshair',
          background: '#020617',
          userSelect: 'none',
        }}
        title="画像上をクリックして丸印を追加"
      >
        {imageUrl && (
          <img
            src={imageUrl}
            alt="アノテーション対象"
            style={{ width: '100%', height: 'auto', display: 'block' }}
          />
        )}
        {annotations.map((ann, idx) => (
          <div
            key={`${ann.x}-${ann.y}-${idx}`}
            style={{
              position: 'absolute',
              left: `${ann.x * 100}%`,
              top: `${ann.y * 100}%`,
              width: `${ann.radius * 200}%`,
              aspectRatio: '1 / 1',
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              border: `3px solid ${ann.color}`,
              boxShadow: '0 0 0 2px rgba(0,0,0,0.6)',
              pointerEvents: 'none',
            }}
          />
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#94a3b8' }}>
        <span>画像をクリックすると赤い丸印を追加できます（現在 {annotations.length} 個）</span>
        {annotations.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            style={{
              background: 'transparent',
              color: '#f87171',
              border: 'none',
              cursor: 'pointer',
              padding: 0,
              fontSize: 12,
            }}
          >
            丸印をクリア
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * 2D画像 File と CircleAnnotation2D[] を合成して新しい PNG File を生成します
 */
export async function renderAnnotatedImageFile(
  imageFile: File,
  annotations: CircleAnnotation2D[],
): Promise<File> {
  if (annotations.length === 0) return imageFile;

  const url = URL.createObjectURL(imageFile);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 960;
    canvas.height = img.naturalHeight || 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return imageFile;

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const minDim = Math.min(canvas.width, canvas.height);
    for (const ann of annotations) {
      const cx = ann.x * canvas.width;
      const cy = ann.y * canvas.height;
      const r = Math.max(16, ann.radius * minDim);

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = Math.max(6, minDim * 0.012);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = ann.color || '#ef4444';
      ctx.lineWidth = Math.max(4, minDim * 0.008);
      ctx.stroke();
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error('PNG生成に失敗しました'));
      }, 'image/png');
    });
    return new File([blob], `annotated-${imageFile.name.replace(/\.[^.]+$/, '')}.png`, {
      type: 'image/png',
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
