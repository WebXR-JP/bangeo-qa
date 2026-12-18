import React, { useCallback, useMemo, useState } from 'react';
import {
  Interactable,
  TextInput,
  useInstanceEvent,
  useSharedFile,
  useTeleport,
  useUsers,
  useWorldStorage,
} from '@xrift/world-components';
import { BangeoQAProvider } from './BangeoQAProvider';
import { createXRiftSharedFileAdapter, createXRiftWorldStorageAdapter } from './adapters';
import { GlassInteractProvider } from './glass-ui';
import { QABoard3D } from './QABoard3D';
import { QAMarkerList3D } from './QAMarker3D';
import { QACaptureTool } from './QACaptureTool';
import { QAToggleDock3D } from './QAToggleDock3D';
import { QAOrb3D } from './QAOrb3D';
import type { QAAuthor } from '../core/schema';

export interface XRiftBangeoQAProviderProps {
  children: React.ReactNode;
  /** World Storage のキー空間（デフォルト: 'bangeo-qa'） */
  namespace?: string;
  /** ワールド作者が任意で指定するワールドバージョン */
  worldVersion?: string;
  /** 初期状態で QA UI を開いておくか（デフォルト: false = 最初は閉じておく） */
  defaultEnabled?: boolean;
  /** アップロードしたスクショ・音声に削除保護ロックを自動付与するか（デフォルト: true） */
  lockUploadedFiles?: boolean;
}

/**
 * XRift プラットフォームの公式フック群
 * (useWorldStorage / useSharedFile / useUsers / useInstanceEvent)
 * へ自動接続するプロバイダ
 */
export function XRiftBangeoQAProvider({
  children,
  namespace = 'bangeo-qa',
  worldVersion,
  defaultEnabled = false,
  lockUploadedFiles = true,
}: XRiftBangeoQAProviderProps) {
  const worldStorage = useWorldStorage();
  const sharedFile = useSharedFile();
  const { localUser } = useUsers();
  const [syncTick, setSyncTick] = useState(0);

  const eventName = `${namespace}:updated`;
  const emitUpdated = useInstanceEvent<{ updatedAt: string }>(eventName, () => {
    setSyncTick((t) => t + 1);
  });

  const storageAdapter = useMemo(
    () => createXRiftWorldStorageAdapter(worldStorage.shared),
    [worldStorage.shared],
  );

  const fileUploaderAdapter = useMemo(
    () =>
      createXRiftSharedFileAdapter(sharedFile, {
        lockOnUpload: lockUploadedFiles,
      }),
    [sharedFile, lockUploadedFiles],
  );

  const currentUser = useMemo<QAAuthor>(() => {
    if (!localUser) {
      return { id: 'guest', displayName: 'ゲスト', isGuest: true };
    }
    return {
      id: localUser.id,
      displayName: localUser.displayName || localUser.id,
      iconUrl: (localUser as { userIconUrl?: string }).userIconUrl,
      isGuest: (localUser as { isGuest?: boolean }).isGuest,
    };
  }, [localUser]);

  const handleBroadcastChange = useCallback(
    (event: { type: 'updated'; updatedAt: string }) => {
      emitUpdated({ updatedAt: event.updatedAt });
    },
    [emitUpdated],
  );

  const xriftBridge = useMemo(() => ({ Interactable, TextInput }), []);

  return (
    <GlassInteractProvider bridge={xriftBridge}>
      <BangeoQAProvider
        storage={storageAdapter}
        fileUploader={fileUploaderAdapter}
        namespace={namespace}
        worldVersion={worldVersion}
        defaultEnabled={defaultEnabled}
        currentUser={currentUser}
        onBroadcastChange={handleBroadcastChange}
        externalSyncTick={syncTick}
      >
        {children}
      </BangeoQAProvider>
    </GlassInteractProvider>
  );
}

export interface BangeoQAWorldWidgetProps {
  /** QA の起動UIスタイル: 'orb'（押すとついてくるQAの玉・既定）または 'dock'（固定ガラススイッチ盤） */
  launcher?: 'orb' | 'dock';
  /** QAの玉（または固定時の3D BBSボード）の配置座標 */
  position?: [number, number, number];
  /** 3D BBS ボードの回転（ラジアン） */
  rotation?: [number, number, number];
  /** 3D BBS ボードのスケール */
  scale?: number;
  /** QAの玉の初期待機位置（省略時は position を使用） */
  orbPosition?: [number, number, number];
  /** launcher="dock" 時のスイッチ盤座標（省略時はボード手前に自動配置） */
  togglePosition?: [number, number, number];
  /** ON/OFF スイッチ盤の回転（省略時は rotation を使用） */
  toggleRotation?: [number, number, number];
  /** 初期状態で QA UI を開いておくか（デフォルト: false = 最初は玉/スイッチのみ表示） */
  defaultEnabled?: boolean;
  /** ボードのタイトル */
  title?: string;
  /** launcher="dock" 時のラベル */
  toggleLabel?: string;
  /** World Storage のキー空間（複数設置時は別名を指定） */
  namespace?: string;
  /** ワールドのバージョン文字列（QA報告に自動記録） */
  worldVersion?: string;
  /** 音声文字起こしの言語（デフォルト: 'ja-JP'） */
  voiceLang?: string;
  /** 文字起こしと同時に音声ファイルも録音・アップロードするか */
  recordAudio?: boolean;
  /** アップロードしたスクショ・音声を自動ロックするか */
  lockUploadedFiles?: boolean;
}

function XRiftBoardWithTeleport({
  position,
  rotation,
  scale,
  title,
  voiceLang,
}: Pick<BangeoQAWorldWidgetProps, 'position' | 'rotation' | 'scale' | 'title' | 'voiceLang'>) {
  const { teleport } = useTeleport();

  const handleTeleport = useCallback(
    (dest: [number, number, number]) => {
      teleport({ position: dest });
    },
    [teleport],
  );

  return (
    <QABoard3D
      position={position}
      rotation={rotation}
      scale={scale}
      title={title}
      voiceLang={voiceLang}
      onTeleportToSpatial={handleTeleport}
    />
  );
}

/**
 * XRift ワールド作者が 1行で埋め込めるオールインワン QA SDK コンポーネント
 *
 * @example
 * ```tsx
 * import { BangeoQAWorldWidget } from '@webxr-jp/bangeo-qa/xrift';
 *
 * export function MyWorld() {
 *   return <BangeoQAWorldWidget position={[0, 1.8, -4]} worldVersion="1.0.0" />;
 * }
 * ```
 */
export function BangeoQAWorldWidget({
  launcher = 'orb',
  position = [0, 1.3, -2.5],
  rotation = [0, 0, 0],
  scale = 1,
  orbPosition,
  togglePosition,
  toggleRotation,
  defaultEnabled = false,
  title = 'フィードバック',
  toggleLabel = 'フィードバック',
  namespace = 'bangeo-qa',
  worldVersion,
  voiceLang = 'ja-JP',
  recordAudio = true,
  lockUploadedFiles = true,
}: BangeoQAWorldWidgetProps) {
  const resolvedOrbPosition: [number, number, number] = orbPosition ?? position;
  const resolvedTogglePosition: [number, number, number] = togglePosition ?? [
    position[0],
    Math.max(0.85, position[1] - 0.5),
    position[2] + 0.15,
  ];
  const resolvedToggleRotation = toggleRotation ?? rotation;

  return (
    <XRiftBangeoQAProvider
      namespace={namespace}
      worldVersion={worldVersion}
      defaultEnabled={defaultEnabled}
      lockUploadedFiles={lockUploadedFiles}
    >
      {launcher === 'orb' ? (
        <QAOrb3D homePosition={resolvedOrbPosition} orbId={`${namespace}-orb`} />
      ) : (
        <QAToggleDock3D
          position={resolvedTogglePosition}
          rotation={resolvedToggleRotation}
          dockId={`${namespace}-dock`}
          label={toggleLabel}
        />
      )}
      <XRiftBoardWithTeleport
        position={position}
        rotation={rotation}
        scale={scale}
        title={title}
        voiceLang={voiceLang}
      />
      <QAMarkerList3D />
      <QACaptureTool voiceLang={voiceLang} recordAudio={recordAudio} toolId={`${namespace}-capture`} />
    </XRiftBangeoQAProvider>
  );
}
