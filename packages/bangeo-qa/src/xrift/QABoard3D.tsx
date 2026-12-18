import React, { useEffect, useMemo, useState } from 'react';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import {
  QA_CATEGORY_COLORS,
  QA_CATEGORY_LABELS,
  QA_STATUS_COLORS,
  QA_STATUS_LABELS,
  type QAStatus,
} from '../core/schema';
import { useVoiceInput } from '../core/voice';
import { useBangeoQA } from './BangeoQAProvider';
import {
  GlassButton,
  GlassField,
  GlassPlate,
  GlassStepper,
  GlassSwitch,
} from './glass-ui';
import { Interactable } from './glass-ui/interactBridge';
import { createRoundedRectGeometry } from './glassVisuals';
import { QA_ICONS } from './qaIcons';

export interface QABoard3DProps {
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  title?: string;
  /** ボード識別子（同一ワールド内に複数設置する場合に衝突を回避） */
  boardId?: string;
  /** 選択アイテムの3D丸印位置へテレポートするコールバック（XRift useTeleport と連携） */
  onTeleportToSpatial?: (position: [number, number, number]) => void;
  voiceLang?: string;
}

const STATUS_CYCLE: QAStatus[] = ['open', 'in_progress', 'resolved', 'wontfix'];
const PAGE_SIZE = 4;

/**
 * WebXR-JP/interact-uikit (GlassUI) ベースの 3D フィードバック一覧パネル
 *
 * すべての要素が GlassPlate の角丸セーフエリア内に綺麗に収まるよう設計し、
 * 既定では未対応のみ表示して過去の解決済みアイテムで画面が埋まらないようにしています。
 */
export function QABoard3D({
  position = [0, 1.65, -3.0],
  rotation = [0, 0, 0],
  scale = 0.78,
  title = 'フィードバック',
  boardId = 'bangeo-qa-board',
  onTeleportToSpatial,
  voiceLang = 'ja-JP',
}: QABoard3DProps) {
  const {
    items,
    error,
    readOnlyDueToFutureSchema,
    detectedMaxSchemaVersion,
    isQAEnabled,
    isBoardOpen,
    setIsBoardOpen,
    boardPose,
    selectedItemId,
    setSelectedItemId,
    showMarkers,
    setShowMarkers,
    isPinMode,
    setIsPinMode,
    setActiveToolMode,
    refresh,
    addComment,
    updateStatus,
    toggleUpvote,
    deleteItem,
    exportMarkdown,
  } = useBangeoQA();

  // 過去の解決済みが最初に溜まらないよう、既定は「未対応」を表示
  const [statusFilter, setStatusFilter] = useState<QAStatus | 'all'>('open');
  const [page, setPage] = useState(1);
  const [detailTexture, setDetailTexture] = useState<THREE.Texture | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const replyVoice = useVoiceInput({
    lang: voiceLang,
    recordAudio: false,
    onTranscriptChange: (text) => {
      setReplyDraft(text);
    },
  });

  const filteredItems = useMemo(() => {
    if (statusFilter === 'all') return items;
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId],
  );

  // 角丸内接ジオメトリ（本体裏打ち・右ペイン・リスト行）
  const boardBackGeo = useMemo(() => createRoundedRectGeometry(2.74, 1.74, 0.22), []);
  const detailPaneGeo = useMemo(() => createRoundedRectGeometry(1.18, 1.24, 0.08), []);
  const rowCardGeo = useMemo(() => createRoundedRectGeometry(1.16, 0.19, 0.03), []);

  useEffect(() => {
    return () => {
      boardBackGeo.dispose();
      detailPaneGeo.dispose();
      rowCardGeo.dispose();
    };
  }, [boardBackGeo, detailPaneGeo, rowCardGeo]);

  // 詳細画面の添付スクリーンショットを3Dテクスチャとして読み込み
  const primaryImageUrl = useMemo(() => {
    if (!selectedItem) return null;
    const img = selectedItem.attachments.find(
      (a) => a.kind === 'screenshot' || a.kind === 'image',
    );
    return img?.url ?? null;
  }, [selectedItem]);

  useEffect(() => {
    if (!primaryImageUrl) {
      setDetailTexture(null);
      return;
    }
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    let disposed = false;
    let loaded: THREE.Texture | null = null;
    loader.load(
      primaryImageUrl,
      (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        loaded = tex;
        setDetailTexture(tex);
      },
      undefined,
      () => {
        if (!disposed) setDetailTexture(null);
      },
    );
    return () => {
      disposed = true;
      loaded?.dispose();
    };
  }, [primaryImageUrl]);

  const submitReplyText = async (text: string) => {
    if (!selectedItem || !text.trim() || replyBusy || readOnlyDueToFutureSchema) return;
    setReplyBusy(true);
    try {
      await addComment(selectedItem.id, {
        body: text.trim(),
        voiceTranscript: replyVoice.toMeta(),
      });
      setReplyDraft('');
      replyVoice.reset();
    } finally {
      setReplyBusy(false);
    }
  };

  const handleVoiceReplyToggle = async () => {
    if (!selectedItem || replyBusy || readOnlyDueToFutureSchema) return;
    if (replyVoice.isListening) {
      replyVoice.stop();
      const text = `${replyVoice.transcript} ${replyVoice.interimTranscript}`.trim() || replyDraft;
      if (text) {
        await submitReplyText(text);
      }
    } else {
      replyVoice.reset();
      await replyVoice.start();
    }
  };

  if (!isQAEnabled || !isBoardOpen) return null;

  const resolvedPosition = boardPose?.position ?? position;
  const resolvedRotation = boardPose?.rotation ?? rotation;

  return (
    <group
      name="bangeo-qa-board-3d"
      position={resolvedPosition}
      rotation={resolvedRotation}
      scale={scale}
    >
      {/* GlassUI ベースプレート */}
      <GlassPlate width={2.85} height={1.85}>
        {/* GlassPlate に完全内接する角丸ダーク裏打ち */}
        <mesh position={[0, 0, -0.014]} geometry={boardBackGeo}>
          <meshBasicMaterial color="#09101d" transparent opacity={0.86} />
        </mesh>

        {/* ヘッダー領域（角丸セーフエリア内 X: -1.18 .. +1.18） */}
        <group position={[0, 0.69, 0.025]}>
          <Text
            position={[-1.18, 0, 0]}
            fontSize={0.076}
            color="#f8fafc"
            anchorX="left"
            anchorY="middle"
          >
            {`${title} (${filteredItems.length})`}
          </Text>

          {/* 新規フィードバック撮影へ戻るボタン */}
          <GlassButton
            id={`${boardId}-pin-mode`}
            position={[-0.14, 0, 0.01]}
            shape="pill"
            size={0.09}
            width={0.32}
            icon={QA_ICONS.target}
            label="撮影"
            on={isPinMode}
            tint="#ff5c7a"
            hint="撮影画面へ戻る"
            enabled={!readOnlyDueToFutureSchema}
            onPress={() => {
              setIsBoardOpen(false);
              setActiveToolMode(1);
              setIsPinMode(true);
            }}
          />

          {/* 作者向け Markdown コピーボタン */}
          <GlassButton
            id={`${boardId}-copy-md`}
            position={[0.26, 0, 0.01]}
            shape="pill"
            size={0.09}
            width={0.38}
            icon={QA_ICONS.send}
            label={copiedMd ? 'コピー済' : 'MDコピー'}
            on={copiedMd}
            tint="#34d399"
            hint="Markdown形式でコピー"
            onPress={() => {
              void exportMarkdown({ title }).then(async (md) => {
                if (typeof navigator !== 'undefined' && navigator.clipboard) {
                  await navigator.clipboard.writeText(md);
                  setCopiedMd(true);
                  setTimeout(() => setCopiedMd(false), 2000);
                }
              });
            }}
          />

          {/* 全ピン表示 ON/OFF スイッチ（既定OFF） */}
          <GlassSwitch
            id={`${boardId}-markers-switch`}
            position={[0.66, 0.02, 0.01]}
            size={0.058}
            on={showMarkers}
            tint="#38bdf8"
            label="全ピン"
            labelWidth={0.13}
            hint="過去のピンをすべて表示"
            onPress={() => setShowMarkers(!showMarkers)}
          />

          {/* 更新ボタン */}
          <GlassButton
            id={`${boardId}-refresh`}
            position={[0.93, 0, 0.01]}
            shape="round"
            size={0.08}
            icon={QA_ICONS.refresh}
            tint="#7fc4ff"
            hint="更新"
            onPress={() => void refresh()}
          />

          {/* モーダルを閉じるボタン（Interactable） */}
          <GlassButton
            id={`${boardId}-close-modal`}
            position={[1.12, 0, 0.01]}
            shape="round"
            size={0.08}
            icon={QA_ICONS.close}
            tint="#94a3b8"
            hint="モーダルを閉じる"
            onPress={() => {
              setIsBoardOpen(false);
              setActiveToolMode(1);
              setIsPinMode(true);
            }}
          />
        </group>

        {/* 新スキーマ警告またはエラーバナー */}
        {(readOnlyDueToFutureSchema || error) && (
          <group position={[0, 0.54, 0.02]}>
            <mesh>
              <planeGeometry args={[2.34, 0.08]} />
              <meshBasicMaterial color="#7f1d1d" transparent opacity={0.9} />
            </mesh>
            <Text
              position={[0, 0, 0.006]}
              fontSize={0.032}
              color="#fecaca"
              anchorX="center"
              anchorY="middle"
              maxWidth={2.2}
            >
              {readOnlyDueToFutureSchema
                ? `新スキーマ (v${detectedMaxSchemaVersion}) 検出: 閲覧専用`
                : error}
            </Text>
          </group>
        )}

        {/* 左ペイン: フィルター + スレッド一覧 + ページング */}
        <group position={[-0.62, -0.06, 0.022]}>
          {/* フィルターピルボタン行 */}
          <group position={[0, 0.52, 0.008]}>
            {(
              [
                { key: 'open', ja: '未対応', tint: '#ef4444' },
                { key: 'in_progress', ja: '対応中', tint: '#f59e0b' },
                { key: 'resolved', ja: '解決済', tint: '#22c55e' },
                { key: 'all', ja: 'すべて', tint: '#38bdf8' },
              ] as const
            ).map((f, idx) => (
              <GlassButton
                key={f.key}
                id={`${boardId}-filter-${f.key}`}
                position={[-0.435 + idx * 0.29, 0, 0]}
                shape="pill"
                size={0.072}
                width={0.265}
                label={f.ja}
                on={statusFilter === f.key}
                tint={f.tint}
                hint={`${f.ja}を表示`}
                onPress={() => {
                  setStatusFilter(f.key);
                  setPage(1);
                }}
              />
            ))}
          </group>

          {/* スレッド一覧 */}
          {pageItems.length === 0 ? (
            <Text
              position={[0, 0.04, 0.01]}
              fontSize={0.044}
              color="#94a3b8"
              anchorX="center"
              anchorY="middle"
              maxWidth={1.0}
            >
              該当するフィードバックはありません
            </Text>
          ) : (
            pageItems.map((item, idx) => {
              const y = 0.3 - idx * 0.225;
              const selected = item.id === selectedItemId;
              return (
                <group key={item.id} position={[0, y, 0.006]}>
                  <Interactable
                    id={`${boardId}-item-${item.id}`}
                    onInteract={() => setSelectedItemId(item.id)}
                    interactionText={item.title.slice(0, 18)}
                  >
                    <mesh geometry={rowCardGeo}>
                      <meshBasicMaterial
                        color={selected ? '#1e3a5f' : '#131f33'}
                        transparent
                        opacity={selected ? 0.96 : 0.86}
                      />
                    </mesh>
                  </Interactable>
                  {/* カテゴリ色バー */}
                  <mesh position={[-0.555, 0, 0.004]}>
                    <planeGeometry args={[0.024, 0.14]} />
                    <meshBasicMaterial color={QA_CATEGORY_COLORS[item.category]} />
                  </mesh>
                  <Text
                    position={[-0.51, 0.036, 0.008]}
                    fontSize={0.044}
                    color="#f8fafc"
                    anchorX="left"
                    anchorY="middle"
                    maxWidth={1.0}
                  >
                    {item.title.slice(0, 20)}
                  </Text>
                  <Text
                    position={[-0.51, -0.042, 0.008]}
                    fontSize={0.031}
                    color="#cbd5e1"
                    anchorX="left"
                    anchorY="middle"
                    maxWidth={1.0}
                  >
                    {`報告者: ${item.author.displayName}  |  ${QA_CATEGORY_LABELS[item.category]}  |  コメント ${item.comments.length}`}
                  </Text>
                </group>
              );
            })
          )}

          {/* GlassStepper によるページネーション */}
          <GlassStepper
            id={`${boardId}-pager`}
            position={[0, -0.58, 0.01]}
            value={safePage}
            min={1}
            max={totalPages}
            step={1}
            size={0.068}
            width={0.24}
            format={(v) => `${v} / ${totalPages}`}
            hints={{ minus: '前へ', plus: '次へ' }}
            onChange={(next) => setPage(next)}
          />
        </group>

        {/* 右ペイン: 選択アイテム詳細・報告者・スクショ・返信・削除 */}
        <group position={[0.62, -0.06, 0.022]}>
          <mesh position={[0, -0.02, 0]} geometry={detailPaneGeo}>
            <meshBasicMaterial color="#0f172a" transparent opacity={0.88} />
          </mesh>

          {!selectedItem ? (
            <Text
              position={[0, 0, 0.01]}
              fontSize={0.044}
              color="#94a3b8"
              anchorX="center"
              anchorY="middle"
              maxWidth={0.96}
              textAlign="center"
            >
              左の一覧から選択してください
            </Text>
          ) : (
            <group position={[0, 0, 0.01]}>
              {/* タイトル */}
              <Text
                position={[-0.53, 0.5, 0]}
                fontSize={0.048}
                color="#f8fafc"
                anchorX="left"
                anchorY="middle"
                maxWidth={1.05}
              >
                {selectedItem.title.slice(0, 22)}
              </Text>
              {/* 報告者名・カテゴリ */}
              <Text
                position={[-0.53, 0.42, 0]}
                fontSize={0.032}
                color="#7dd3fc"
                anchorX="left"
                anchorY="middle"
                maxWidth={1.05}
              >
                {`報告者: ${selectedItem.author.displayName}  |  ${QA_CATEGORY_LABELS[selectedItem.category]}`}
              </Text>

              {/* 添付スクリーンショットプレビュー */}
              {detailTexture && (
                <mesh position={[0, 0.16, 0]}>
                  <planeGeometry args={[0.7, 0.39]} />
                  <meshBasicMaterial map={detailTexture} />
                </mesh>
              )}

              {/* 本文 */}
              <Text
                position={[-0.53, detailTexture ? -0.08 : 0.28, 0]}
                fontSize={0.035}
                color="#e2e8f0"
                anchorX="left"
                anchorY="top"
                maxWidth={1.05}
              >
                {selectedItem.body.slice(0, 100)}
              </Text>

              {/* 最新コメント（最大2件） */}
              <group position={[-0.53, -0.24, 0]}>
                {selectedItem.comments.slice(-2).map((c, idx) => (
                  <Text
                    key={c.id}
                    position={[0, -idx * 0.068, 0]}
                    fontSize={0.029}
                    color="#cbd5e1"
                    anchorX="left"
                    anchorY="top"
                    maxWidth={1.05}
                  >
                    {`${c.author.displayName}: ${c.body.slice(0, 32)}`}
                  </Text>
                ))}
              </group>

              {/* GlassField (文字返信) + 音声返信ボタン */}
              <group position={[0, -0.43, 0.008]}>
                <GlassField
                  id={`${boardId}-reply-field`}
                  position={[-0.14, 0, 0]}
                  width={0.76}
                  height={0.078}
                  value={replyDraft}
                  placeholder="返信を入力..."
                  hint="返信を入力"
                  tint="#38bdf8"
                  enabled={!readOnlyDueToFutureSchema && !replyBusy}
                  onSubmit={(val) => {
                    setReplyDraft(val);
                    void submitReplyText(val);
                  }}
                />
                <GlassButton
                  id={`${boardId}-voice-reply`}
                  position={[0.39, 0, 0]}
                  shape="pill"
                  size={0.078}
                  width={0.24}
                  icon={QA_ICONS.mic}
                  label={replyVoice.isListening ? '送信' : '音声'}
                  on={replyVoice.isListening}
                  tint="#f59e0b"
                  hint="音声で返信"
                  enabled={!readOnlyDueToFutureSchema && !replyBusy}
                  onPress={() => void handleVoiceReplyToggle()}
                />
              </group>

              {/* ステータス・同感・現地へ・削除のアクション行 */}
              <group position={[0, -0.555, 0.008]}>
                <GlassButton
                  id={`${boardId}-status`}
                  position={[-0.38, 0, 0]}
                  shape="pill"
                  size={0.074}
                  width={0.3}
                  icon={QA_ICONS.check}
                  label={QA_STATUS_LABELS[selectedItem.status]}
                  on={selectedItem.status === 'resolved'}
                  tint={QA_STATUS_COLORS[selectedItem.status]}
                  hint="ステータス切替"
                  enabled={!readOnlyDueToFutureSchema}
                  onPress={() => {
                    const idx = STATUS_CYCLE.indexOf(selectedItem.status);
                    const next = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
                    void updateStatus(selectedItem.id, next);
                  }}
                />
                <GlassButton
                  id={`${boardId}-upvote`}
                  position={[-0.08, 0, 0]}
                  shape="pill"
                  size={0.074}
                  width={0.24}
                  icon={QA_ICONS.thumb}
                  label={`${selectedItem.upvotes.length}`}
                  tint="#7fc4ff"
                  hint="同感"
                  enabled={!readOnlyDueToFutureSchema}
                  onPress={() => void toggleUpvote(selectedItem.id)}
                />
                {selectedItem.spatial && onTeleportToSpatial && (
                  <GlassButton
                    id={`${boardId}-teleport`}
                    position={[0.21, 0, 0]}
                    shape="pill"
                    size={0.074}
                    width={0.26}
                    icon={QA_ICONS.teleport}
                    label="移動"
                    tint="#34d399"
                    hint="場所へ移動"
                    onPress={() => {
                      const dest =
                        selectedItem.spatial!.cameraPosition ?? selectedItem.spatial!.position;
                      onTeleportToSpatial(dest);
                    }}
                  />
                )}
                <GlassButton
                  id={`${boardId}-delete`}
                  position={[0.45, 0, 0]}
                  shape="round"
                  size={0.07}
                  icon={QA_ICONS.close}
                  tint="#ef4444"
                  hint="削除"
                  enabled={!readOnlyDueToFutureSchema}
                  onPress={() => void deleteItem(selectedItem.id)}
                />
              </group>
            </group>
          )}
        </group>
      </GlassPlate>
    </group>
  );
}
