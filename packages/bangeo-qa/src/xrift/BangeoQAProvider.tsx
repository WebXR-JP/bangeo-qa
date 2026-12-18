import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  BangeoQAClient,
  type AddCommentInput,
  type CreateQAItemInput,
} from '../core/client';
import type { QAItem, QAStatus, QAAuthor, SpatialAnnotation } from '../core/schema';
import type { QAFileUploadAdapter, QAStorageAdapter } from '../core/storage';
import { DataUrlFileUploadAdapter, LocalStorageAdapter } from '../core/storage';
import type { CaptureAnnotatedScreenshotResult } from './capture';

export interface PendingPinDraft {
  spatial: SpatialAnnotation;
  capture?: CaptureAnnotatedScreenshotResult;
}

export interface QABoardPose {
  position: [number, number, number];
  rotation: [number, number, number];
}

/**
 * 掴んだ玉のトリガー / 1・2・3 キーで切り替える機能モード
 * - 1: 虫眼鏡＆撮影
 * - 2: 音声入力
 * - 3: 一覧パネル
 */
export type QAToolMode = 1 | 2 | 3;

export interface BangeoQAContextValue {
  client: BangeoQAClient;
  items: QAItem[];
  loading: boolean;
  error: string | null;
  readOnlyDueToFutureSchema: boolean;
  detectedMaxSchemaVersion: number;
  currentUser: QAAuthor;
  /** QA UI（玉を掴んでいる・ツール有効）の状態 */
  isQAEnabled: boolean;
  setIsQAEnabled: (enabled: boolean) => void;
  /** 現在選択中の機能モード (1: 撮影, 2: 音声, 3: 一覧) */
  activeToolMode: QAToolMode;
  setActiveToolMode: (mode: QAToolMode) => void;
  /** Grabbable の onUseStart 等から虫眼鏡撮影を発火するトリガー */
  captureTriggerTick: number;
  triggerCapture: () => void;
  /** Grabbable の onUseStart 等から音声入力をトグルするトリガー */
  voiceTriggerTick: number;
  triggerVoiceToggle: () => void;
  /** 3D 一覧パネルを展開中かどうか */
  isBoardOpen: boolean;
  setIsBoardOpen: (open: boolean) => void;
  /** 目の前に呼び出された 3D BBS ボードの配置姿勢（未指定時は QABoard3D の既定位置） */
  boardPose: QABoardPose | null;
  setBoardPose: (pose: QABoardPose | null) => void;
  selectedItemId: string | null;
  setSelectedItemId: (id: string | null) => void;
  showMarkers: boolean;
  setShowMarkers: (show: boolean) => void;
  isPinMode: boolean;
  setIsPinMode: (active: boolean) => void;
  pendingDraft: PendingPinDraft | null;
  setPendingDraft: (draft: PendingPinDraft | null) => void;
  refresh: () => Promise<void>;
  createItem: (input: Omit<CreateQAItemInput, 'author'> & { author?: QAAuthor }) => Promise<QAItem>;
  addComment: (
    itemId: string,
    input: Omit<AddCommentInput, 'author'> & { author?: QAAuthor },
  ) => Promise<void>;
  updateStatus: (itemId: string, status: QAStatus) => Promise<void>;
  toggleUpvote: (itemId: string) => Promise<void>;
  deleteItem: (itemId: string) => Promise<void>;
  /** 報告モード中に玉（照準）が現在指している3Dワールド座標 */
  orbAimPosition: [number, number, number] | null;
  setOrbAimPosition: (pos: [number, number, number] | null) => void;
  exportJson: () => Promise<string>;
  exportMarkdown: (options?: { title?: string }) => Promise<string>;
  formatItemMarkdown: (item: QAItem) => string;
}

const BangeoQAContext = createContext<BangeoQAContextValue | null>(null);

export interface BangeoQAProviderProps {
  children: React.ReactNode;
  storage?: QAStorageAdapter;
  fileUploader?: QAFileUploadAdapter;
  namespace?: string;
  worldVersion?: string;
  currentUser?: QAAuthor;
  /** 初期状態で QA UI を開いておくか（デフォルト: false = 最初は閉じておく） */
  defaultEnabled?: boolean;
  onBroadcastChange?: (event: { type: 'updated'; updatedAt: string }) => void;
  /** 外部（XRift useInstanceEvent等）からの更新トリガーカウンタ */
  externalSyncTick?: number;
}

const DEFAULT_USER: QAAuthor = {
  id: 'local-user',
  displayName: 'テスター',
};

/**
 * XRift / デスクトップ共通の QA 状態プロバイダ
 */
export function BangeoQAProvider({
  children,
  storage,
  fileUploader,
  namespace = 'bangeo-qa',
  worldVersion,
  currentUser = DEFAULT_USER,
  defaultEnabled = false,
  onBroadcastChange,
  externalSyncTick = 0,
}: BangeoQAProviderProps) {
  const resolvedStorage = useMemo(
    () => storage ?? new LocalStorageAdapter(`${namespace}:`),
    [storage, namespace],
  );
  const resolvedUploader = useMemo(
    () => fileUploader ?? new DataUrlFileUploadAdapter(),
    [fileUploader],
  );

  const client = useMemo(
    () =>
      new BangeoQAClient({
        storage: resolvedStorage,
        fileUploader: resolvedUploader,
        namespace,
        worldVersion,
        onBroadcastChange,
      }),
    [resolvedStorage, resolvedUploader, namespace, worldVersion, onBroadcastChange],
  );

  const [items, setItems] = useState<QAItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readOnlyDueToFutureSchema, setReadOnlyDueToFutureSchema] = useState(false);
  const [detectedMaxSchemaVersion, setDetectedMaxSchemaVersion] = useState(1);
  const [isQAEnabled, setIsQAEnabledState] = useState(defaultEnabled);
  const [activeToolMode, setActiveToolMode] = useState<QAToolMode>(1);
  const [captureTriggerTick, setCaptureTriggerTick] = useState(0);
  const [voiceTriggerTick, setVoiceTriggerTick] = useState(0);
  const [isBoardOpen, setIsBoardOpen] = useState(defaultEnabled);
  const [boardPose, setBoardPose] = useState<QABoardPose | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  // 過去や他人のピンはデフォルト非表示（必要な時だけON、または選択中の1件のみ表示）
  const [showMarkers, setShowMarkers] = useState(false);
  const [isPinMode, setIsPinMode] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<PendingPinDraft | null>(null);
  const [orbAimPosition, setOrbAimPosition] = useState<[number, number, number] | null>(null);

  const triggerCapture = useCallback(() => {
    setCaptureTriggerTick((t) => t + 1);
  }, []);

  const triggerVoiceToggle = useCallback(() => {
    setVoiceTriggerTick((t) => t + 1);
  }, []);

  const setIsQAEnabled = useCallback((enabled: boolean) => {
    setIsQAEnabledState(enabled);
    if (!enabled) {
      setIsPinMode(false);
      setPendingDraft(null);
      setIsBoardOpen(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const state = await client.refresh();
      setItems(state.items);
      setReadOnlyDueToFutureSchema(state.readOnlyDueToFutureSchema);
      setDetectedMaxSchemaVersion(state.detectedMaxSchemaVersion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QAデータの読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    const unsub = client.subscribe((state) => {
      setItems(state.items);
      setReadOnlyDueToFutureSchema(state.readOnlyDueToFutureSchema);
      setDetectedMaxSchemaVersion(state.detectedMaxSchemaVersion);
    });
    void refresh();
    return unsub;
  }, [client, refresh]);

  useEffect(() => {
    if (externalSyncTick > 0) {
      void refresh();
    }
  }, [externalSyncTick, refresh]);

  const createItem = useCallback(
    async (input: Omit<CreateQAItemInput, 'author'> & { author?: QAAuthor }) => {
      setError(null);
      try {
        return await client.createItem({
          ...input,
          author: input.author ?? currentUser,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '投稿の保存に失敗しました';
        setError(msg);
        throw err;
      }
    },
    [client, currentUser],
  );

  const addComment = useCallback(
    async (itemId: string, input: Omit<AddCommentInput, 'author'> & { author?: QAAuthor }) => {
      setError(null);
      try {
        await client.addComment(itemId, {
          ...input,
          author: input.author ?? currentUser,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'コメントの保存に失敗しました';
        setError(msg);
        throw err;
      }
    },
    [client, currentUser],
  );

  const updateStatus = useCallback(
    async (itemId: string, status: QAStatus) => {
      setError(null);
      try {
        await client.updateStatus(itemId, status);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ステータスの更新に失敗しました';
        setError(msg);
        throw err;
      }
    },
    [client],
  );

  const toggleUpvote = useCallback(
    async (itemId: string) => {
      setError(null);
      try {
        await client.toggleUpvote(itemId, currentUser.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '投票の更新に失敗しました';
        setError(msg);
        throw err;
      }
    },
    [client, currentUser.id],
  );

  const deleteItem = useCallback(
    async (itemId: string) => {
      setError(null);
      try {
        await client.deleteItem(itemId);
        if (selectedItemId === itemId) {
          setSelectedItemId(null);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '削除に失敗しました';
        setError(msg);
        throw err;
      }
    },
    [client, selectedItemId],
  );

  const exportJson = useCallback(() => client.exportJson(), [client]);
  const exportMarkdown = useCallback(
    (options?: { title?: string }) => client.exportMarkdown(options),
    [client],
  );
  const formatItemMarkdown = useCallback(
    (item: QAItem) => client.formatItemMarkdown(item),
    [client],
  );

  const value = useMemo<BangeoQAContextValue>(
    () => ({
      client,
      items,
      loading,
      error,
      readOnlyDueToFutureSchema,
      detectedMaxSchemaVersion,
      currentUser,
      isQAEnabled,
      setIsQAEnabled,
      activeToolMode,
      setActiveToolMode,
      captureTriggerTick,
      triggerCapture,
      voiceTriggerTick,
      triggerVoiceToggle,
      isBoardOpen,
      setIsBoardOpen,
      boardPose,
      setBoardPose,
      selectedItemId,
      setSelectedItemId,
      showMarkers,
      setShowMarkers,
      isPinMode,
      setIsPinMode,
      pendingDraft,
      setPendingDraft,
      orbAimPosition,
      setOrbAimPosition,
      refresh,
      createItem,
      addComment,
      updateStatus,
      toggleUpvote,
      deleteItem,
      exportJson,
      exportMarkdown,
      formatItemMarkdown,
    }),
    [
      client,
      items,
      loading,
      error,
      readOnlyDueToFutureSchema,
      detectedMaxSchemaVersion,
      currentUser,
      isQAEnabled,
      setIsQAEnabled,
      activeToolMode,
      setActiveToolMode,
      captureTriggerTick,
      triggerCapture,
      voiceTriggerTick,
      triggerVoiceToggle,
      isBoardOpen,
      setIsBoardOpen,
      boardPose,
      setBoardPose,
      selectedItemId,
      showMarkers,
      isPinMode,
      pendingDraft,
      orbAimPosition,
      refresh,
      createItem,
      addComment,
      updateStatus,
      toggleUpvote,
      deleteItem,
      exportJson,
      exportMarkdown,
      formatItemMarkdown,
    ],
  );

  return <BangeoQAContext.Provider value={value}>{children}</BangeoQAContext.Provider>;
}

export function useBangeoQA(): BangeoQAContextValue {
  const ctx = useContext(BangeoQAContext);
  if (!ctx) {
    throw new Error('useBangeoQA must be used inside <BangeoQAProvider> or <BangeoQAWorldWidget>');
  }
  return ctx;
}
