import React, { useCallback, useMemo, useState } from 'react';
import {
  Grabbable,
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
import { QAOrb3D } from './QAOrb3D';
import type { QAAuthor } from '../core/schema';

export interface XRiftBangeoQAProviderProps {
  children: React.ReactNode;
  namespace?: string;
  worldVersion?: string;
  defaultEnabled?: boolean;
  lockUploadedFiles?: boolean;
}

/**
 * XRift の公式フック群 (useWorldStorage / useSharedFile / useUsers / useInstanceEvent) へ自動接続するプロバイダ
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

  const xriftBridge = useMemo(() => ({ Interactable, TextInput, Grabbable }), []);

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
  /** 虫眼鏡の初期配置座標 */
  position?: [number, number, number];
  /** ワールドのバージョン文字列 */
  worldVersion?: string;
  /** World Storage のキー空間 */
  namespace?: string;
  /** Interactable / Grabbable 用の固有IDプレフィックス（複数設置時の衝突防止） */
  idPrefix?: string;
  /** 音声認識の言語（既定: 'ja-JP'） */
  voiceLang?: string;
  /** 文字起こしと同時に音声ファイルも保存するか */
  recordAudio?: boolean;
  /** 初期状態で展開しておくか（既定: false） */
  defaultEnabled?: boolean;
  /** アップロードしたファイルをロック保護するか */
  lockUploadedFiles?: boolean;
}

function XRiftBoardWithTeleport({
  position,
  boardId,
  voiceLang,
}: {
  position: [number, number, number];
  boardId: string;
  voiceLang?: string;
}) {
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
      boardId={boardId}
      voiceLang={voiceLang}
      onTeleportToSpatial={handleTeleport}
    />
  );
}

/**
 * XRift ワールドに 1 行で導入できる空間フィードバックコンポーネント
 */
export function BangeoQAWorldWidget({
  position = [0, 1.3, -2.5],
  worldVersion,
  namespace = 'bangeo-qa',
  idPrefix,
  voiceLang = 'ja-JP',
  recordAudio = true,
  defaultEnabled = false,
  lockUploadedFiles = true,
}: BangeoQAWorldWidgetProps) {
  const prefix = idPrefix ?? namespace;

  return (
    <XRiftBangeoQAProvider
      namespace={namespace}
      worldVersion={worldVersion}
      defaultEnabled={defaultEnabled}
      lockUploadedFiles={lockUploadedFiles}
    >
      <QAOrb3D homePosition={position} orbId={`${prefix}-orb`} />
      <XRiftBoardWithTeleport
        position={position}
        boardId={`${prefix}-board`}
        voiceLang={voiceLang}
      />
      <QAMarkerList3D />
      <QACaptureTool
        voiceLang={voiceLang}
        recordAudio={recordAudio}
        toolId={`${prefix}-capture`}
      />
    </XRiftBangeoQAProvider>
  );
}
