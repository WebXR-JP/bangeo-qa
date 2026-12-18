import type { IconPainter } from './glass-ui';

const strokePath = (ctx: CanvasRenderingContext2D, d: string) => {
  ctx.stroke(new Path2D(d));
};

/**
 * bangeo-qa 用の GlassUI カスタムアイコン群 (24x24 Canvas2D パス)
 */
export const QA_ICONS: Record<
  'mic' | 'target' | 'send' | 'refresh' | 'teleport' | 'thumb' | 'close' | 'check',
  IconPainter
> = {
  /** マイク（音声文字起こし） */
  mic: (ctx) => {
    strokePath(ctx, 'M9 6 A3 3 0 0 1 15 6 V12 A3 3 0 0 1 9 12 Z');
    strokePath(ctx, 'M6 11.5 A6 6 0 0 0 18 11.5');
    strokePath(ctx, 'M12 17.5 V21 M8.5 21 H15.5');
  },
  /** 丸印ターゲット（3Dピン＆撮影） */
  target: (ctx) => {
    ctx.beginPath();
    ctx.arc(12, 12, 7.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 12, 2.2, 0, Math.PI * 2);
    ctx.fill();
    strokePath(ctx, 'M12 2.5 V5.2 M12 18.8 V21.5 M2.5 12 H5.2 M18.8 12 H21.5');
  },
  /** 送信（紙飛行機） */
  send: (ctx) => {
    strokePath(ctx, 'M3.5 11.5 L20.5 4.5 L15.5 20 L11.2 13.8 L3.5 11.5 Z');
    strokePath(ctx, 'M20.5 4.5 L11.2 13.8');
  },
  /** 更新（リロード矢印） */
  refresh: (ctx) => {
    ctx.beginPath();
    ctx.arc(12, 12, 6.8, -Math.PI * 0.35, Math.PI * 1.35);
    ctx.stroke();
    strokePath(ctx, 'M16.5 4.5 L18.5 8.5 L14.2 8.8');
  },
  /** テレポート（ピン位置へ移動） */
  teleport: (ctx) => {
    strokePath(ctx, 'M12 3.5 C8.4 3.5 5.8 6.2 5.8 9.6 C5.8 14.2 12 20.5 12 20.5 C12 20.5 18.2 14.2 18.2 9.6 C18.2 6.2 15.6 3.5 12 3.5 Z');
    ctx.beginPath();
    ctx.arc(12, 9.6, 2.2, 0, Math.PI * 2);
    ctx.fill();
  },
  /** いいね / 同感 (+1) */
  thumb: (ctx) => {
    strokePath(ctx, 'M7 11 V19 H4.2 V11 Z');
    strokePath(ctx, 'M7 11 L10.8 5.2 C11.5 4.2 13 4.6 13 5.9 V9.5 H17.8 C19.2 9.5 20.1 10.8 19.7 12.1 L18.2 17.4 C17.9 18.4 17 19 16 19 H7');
  },
  /** 閉じる (×) */
  close: (ctx) => {
    strokePath(ctx, 'M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5');
  },
  /** ステータスチェック */
  check: (ctx) => {
    strokePath(ctx, 'M5 12.5 L9.8 17.2 L19 7.2');
  },
};
