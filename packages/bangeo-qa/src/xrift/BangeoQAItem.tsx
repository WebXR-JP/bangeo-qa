import React, { useId } from 'react';
import type { ItemComponentProps } from '@xrift/world-components';
import { BangeoQAWorldWidget, type BangeoQAWorldWidgetProps } from './BangeoQAWorldWidget';

export interface BangeoQAItemProps
  extends ItemComponentProps,
    Omit<BangeoQAWorldWidgetProps, 'position'> {
  /** アイテム基準点からの虫眼鏡のローカル高さ（メートル、既定: 1.0） */
  loupeHeight?: number;
}

/**
 * XRift ワールドアイテム（Module Federation `./Item`）として配置・公開できるコンポーネント
 *
 * - 配置ごとに一意な ID プレフィックスを自動付与するため、同一ワールド内に複数設置しても競合しません。
 * - World Storage の namespace は既定でワールド共通 (`bangeo-qa`) のため、
 *   任意のワールドへ設置するだけでそのワールドのフィードバックを共有保存できます。
 */
export function BangeoQAItem({
  position = [0, 0, 0],
  scale = 1,
  loupeHeight = 1.0,
  namespace = 'bangeo-qa',
  worldVersion,
  voiceLang = 'ja-JP',
  recordAudio = true,
  defaultEnabled = false,
  lockUploadedFiles = true,
}: BangeoQAItemProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <group position={position} scale={scale} name={`bangeo-qa-item-${reactId}`}>
      <BangeoQAWorldWidget
        position={[0, loupeHeight, 0]}
        namespace={namespace}
        idPrefix={`bangeo-qa-${reactId}`}
        worldVersion={worldVersion}
        voiceLang={voiceLang}
        recordAudio={recordAudio}
        defaultEnabled={defaultEnabled}
        lockUploadedFiles={lockUploadedFiles}
      />
    </group>
  );
}
