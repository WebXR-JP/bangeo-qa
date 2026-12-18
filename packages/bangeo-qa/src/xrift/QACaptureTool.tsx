import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import {
  QA_CATEGORY_COLORS,
  QA_CATEGORY_LABELS,
  type QAAttachment,
  type QACategory,
  type SpatialAnnotation,
} from '../core/schema';
import { useVoiceInput } from '../core/voice';
import { useBangeoQA } from './BangeoQAProvider';
import { captureAnnotatedScreenshot } from './capture';
import { GlassButton, GlassField, GlassPlate, playTone } from './glass-ui';
import { createHoloRingMaterial, createRoundedRectGeometry } from './glassVisuals';
import { LOUPE_FOV, QAViewfinderLens } from './QAViewfinderLens';
import { QA_ICONS } from './qaIcons';

const QUICK_CATEGORIES: Array<{ key: QACategory; shortLabel: string }> = [
  { key: 'bug', shortLabel: '不具合' },
  { key: 'visual', shortLabel: '見た目' },
  { key: 'collision', shortLabel: '判定' },
  { key: 'performance', shortLabel: '重い' },
  { key: 'suggestion', shortLabel: '提案' },
];

export interface QACaptureToolProps {
  /** 音声認識の言語（デフォルト: 'ja-JP'） */
  voiceLang?: string;
  /** 文字起こしと同時に元音声ファイルも録音・アップロードするか（デフォルト: true） */
  recordAudio?: boolean;
  /** 丸印リングのデフォルト半径（メートル） */
  defaultRadius?: number;
  /** 撮影ボタンを押してからのカウントダウン秒数（VRの手ブレ防止・既定: 3秒） */
  countdownSeconds?: number;
  /** XRift Interactable ID のプレフィックス */
  toolId?: string;
}

/**
 * WebXR-JP/interact-uikit (GlassUI) ベースの
 * 「真ん前の虫眼鏡ファインダー → カウントダウン撮影 → 音声文字起こし → 連続投稿」ツール
 */
export function QACaptureTool({
  voiceLang = 'ja-JP',
  recordAudio = true,
  defaultRadius = 0.17,
  countdownSeconds = 3,
  toolId = 'bangeo-qa-capture',
}: QACaptureToolProps) {
  const { gl, scene, camera } = useThree();
  const {
    client,
    isQAEnabled,
    isPinMode,
    setIsPinMode,
    setIsBoardOpen,
    setBoardPose,
    setActiveToolMode,
    pendingDraft,
    setPendingDraft,
    orbAimPosition,
    captureTriggerTick,
    voiceTriggerTick,
    createItem,
    setSelectedItemId,
  } = useBangeoQA();

  const [category, setCategory] = useState<QACategory>('bug');
  const [noteText, setNoteText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [previewTexture, setPreviewTexture] = useState<THREE.Texture | null>(null);
  const [timerSec, setTimerSec] = useState<number>(countdownSeconds);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [flash, setFlash] = useState<number>(0);

  const hudRef = useRef<THREE.Group>(null);
  const aimPointRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 1.5, -2.5));
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // GlassPlate に内接する角丸ダーク裏打ち & 統一シアン色のホログラフィックリング
  const slimBarBackGeo = useMemo(() => createRoundedRectGeometry(1.04, 0.135, 0.04), []);
  const panelBackGeo = useMemo(() => createRoundedRectGeometry(0.94, 0.72, 0.11), []);
  const reticleMat = useMemo(() => createHoloRingMaterial('#38bdf8'), []);

  useEffect(() => {
    return () => {
      slimBarBackGeo.dispose();
      panelBackGeo.dispose();
    };
  }, [slimBarBackGeo, panelBackGeo]);

  useEffect(() => {
    return () => {
      reticleMat.dispose();
    };
  }, [reticleMat]);

  const voice = useVoiceInput({
    lang: voiceLang,
    recordAudio,
    onTranscriptChange: (text) => {
      setNoteText(text);
    },
  });

  // スクショプレビュー用テクスチャの生成と破棄
  useEffect(() => {
    const dataUrl = pendingDraft?.capture?.previewDataUrl;
    if (!dataUrl) {
      setPreviewTexture(null);
      return;
    }
    const loader = new THREE.TextureLoader();
    let disposed = false;
    let loadedTex: THREE.Texture | null = null;
    loader.load(dataUrl, (tex) => {
      if (disposed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      loadedTex = tex;
      setPreviewTexture(tex);
    });
    return () => {
      disposed = true;
      loadedTex?.dispose();
    };
  }, [pendingDraft?.capture?.previewDataUrl]);

  // ピンモード中は玉の位置を照準点として同期し、フローティングUIを滑らかに追従させる
  useFrame((state) => {
    if (!isPinMode) return;
    reticleMat.uniforms.uTime.value = state.clock.elapsedTime;

    const camPos = new THREE.Vector3();
    const camQuat = new THREE.Quaternion();
    camera.getWorldPosition(camPos);
    camera.getWorldQuaternion(camQuat);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat).normalize();

    if (!pendingDraft) {
      if (orbAimPosition) {
        aimPointRef.current.set(...orbAimPosition);
      } else {
        aimPointRef.current.copy(camPos).add(forward.clone().multiplyScalar(2.6));
      }
    }

    // 虫眼鏡ファインダーも撮影後カードもプレイヤーの真ん前（視界正面）へ滑らかに追従
    if (hudRef.current) {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQuat);
      const targetPos = pendingDraft
        ? camPos
            .clone()
            .add(forward.clone().multiplyScalar(1.12))
            .add(up.multiplyScalar(-0.06))
        : camPos
            .clone()
            .add(forward.clone().multiplyScalar(1.05))
            .add(up.multiplyScalar(-0.02));
      hudRef.current.position.lerp(targetPos, 0.18);
      hudRef.current.lookAt(camPos);
    }
  });

  const clearCountdown = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
  }, []);

  useEffect(() => () => clearCountdown(), [clearCountdown]);

  // ① 玉が見えているその位置で自動スクリーンショット撮影（即時実行）
  const executeCaptureNow = useCallback(async () => {
    clearCountdown();
    setFlash(1);
    playTone('on');
    setTimeout(() => setFlash(0), 180);

    setStatusMessage('撮影中...');
    const p = aimPointRef.current;
    const spatial: SpatialAnnotation = {
      position: [p.x, p.y, p.z],
      radius: defaultRadius,
      color: '#38bdf8',
    };

    try {
      if (hudRef.current) hudRef.current.visible = false;
      const capture = await captureAnnotatedScreenshot(gl, scene, camera, {
        fov: LOUPE_FOV,
        spatial,
        caption: QA_CATEGORY_LABELS[category],
      });
      if (hudRef.current) hudRef.current.visible = true;

      spatial.cameraPosition = capture.cameraPosition;
      spatial.cameraLookAt = capture.cameraLookAt;

      setPendingDraft({ spatial, capture });
      setStatusMessage('撮影完了！音声またはコメントで補足してください');
    } catch (err) {
      if (hudRef.current) hudRef.current.visible = true;
      setPendingDraft({ spatial });
      setStatusMessage(
        err instanceof Error ? `撮影スキップ: ${err.message}` : '丸印のみ設置しました',
      );
    }
  }, [camera, category, clearCountdown, defaultRadius, gl, scene, setPendingDraft]);

  // タイマー設定に応じてカウントダウン（3 → 2 → 1 → 撮影）または即時撮影を実行
  const handlePlacePinAndCapture = useCallback(() => {
    // カウントダウン中にもう一度押した場合はキャンセル
    if (countdownTimerRef.current) {
      clearCountdown();
      playTone('off');
      setStatusMessage('カウントダウンをキャンセルしました');
      return;
    }

    if (timerSec <= 0) {
      void executeCaptureNow();
      return;
    }

    let remaining = timerSec;
    setCountdown(remaining);
    setStatusMessage(`${remaining} 秒後に撮影します...`);
    playTone('on');

    countdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        void executeCaptureNow();
      } else {
        setCountdown(remaining);
        setStatusMessage(`${remaining} 秒後に撮影します...`);
        playTone('on');
      }
    }, 1000);
  }, [clearCountdown, executeCaptureNow, timerSec]);

  // ③ スクリーンショット＋音声（文字起こし＋録音ファイル）をアップロードしてBBSに投稿
  const handleSubmitReport = useCallback(async () => {
    if (!pendingDraft || submitting) return;
    setSubmitting(true);
    setStatusMessage('アップロード＆保存中...');

    try {
      if (voice.isListening) {
        voice.stop();
      }

      const attachments: QAAttachment[] = [];

      if (pendingDraft.capture && client.hasFileUploader) {
        const shotAttachment = await client.uploadAttachment(
          pendingDraft.capture.file,
          'screenshot',
          {
            description: `bangeo-qa screenshot (${QA_CATEGORY_LABELS[category]})`,
            annotations2D: pendingDraft.capture.annotations2D,
          },
        );
        attachments.push(shotAttachment);
      }

      let audioAttachmentId: string | undefined;
      if (voice.recordedAudioFile && client.hasFileUploader) {
        const audioAtt = await client.uploadAttachment(voice.recordedAudioFile, 'audio', {
          description: 'bangeo-qa voice report',
          durationSec: voice.durationSec,
        });
        audioAttachmentId = audioAtt.id;
        attachments.push(audioAtt);
      }

      const finalNote = noteText.trim() || `${voice.transcript} ${voice.interimTranscript}`.trim();
      const title =
        finalNote.length > 0
          ? finalNote.slice(0, 36)
          : `${QA_CATEGORY_LABELS[category]}の報告`;
      const body =
        finalNote.length > 0
          ? finalNote
          : `3D空間 (${pendingDraft.spatial.position.map((v) => v.toFixed(1)).join(', ')}) に丸印ピンを設置しました。`;

      const created = await createItem({
        title,
        body,
        category,
        source: gl.xr.isPresenting ? 'vr' : 'desktop-3d',
        spatial: pendingDraft.spatial,
        attachments,
        voiceTranscript: voice.toMeta(audioAttachmentId),
      });

      setSelectedItemId(created.id);
      setPendingDraft(null);
      setNoteText('');
      voice.reset();
      // 報告モードを閉じずそのまま次の照準へ戻り、次々とQA報告できるようにする
      setStatusMessage('投稿しました（続けて次を撮影できます）');
    } catch (err) {
      setStatusMessage(err instanceof Error ? `投稿失敗: ${err.message}` : '投稿に失敗しました');
    } finally {
      setSubmitting(false);
    }
  }, [
    category,
    client,
    createItem,
    gl.xr.isPresenting,
    noteText,
    pendingDraft,
    setIsPinMode,
    setPendingDraft,
    setSelectedItemId,
    submitting,
    voice,
  ]);

  const handleOpenListInFront = useCallback(() => {
    clearCountdown();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    camera.getWorldPosition(p);
    camera.getWorldQuaternion(q);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    fwd.y = 0;
    if (fwd.lengthSq() < 0.001) fwd.set(0, 0, -1);
    else fwd.normalize();
    setBoardPose({
      position: [p.x + fwd.x * 2.15, Math.max(1.25, p.y), p.z + fwd.z * 2.15],
      rotation: [0, Math.atan2(-fwd.x, -fwd.z), 0],
    });
    setActiveToolMode(3);
    setIsPinMode(false);
    setIsBoardOpen(true);
  }, [camera, clearCountdown, setActiveToolMode, setBoardPose, setIsBoardOpen, setIsPinMode]);

  const handleCancel = useCallback(() => {
    clearCountdown();
    voice.reset();
    setNoteText('');
    setPendingDraft(null);
    setIsPinMode(false);
    setStatusMessage('');
  }, [clearCountdown, setIsPinMode, setPendingDraft, voice]);

  // Grabbable の onUseStart（モード1: 撮影）からトリガーされたら即撮影
  const prevCaptureTickRef = useRef(captureTriggerTick);
  useEffect(() => {
    if (captureTriggerTick !== prevCaptureTickRef.current) {
      prevCaptureTickRef.current = captureTriggerTick;
      if (isQAEnabled && isPinMode) {
        void handlePlacePinAndCapture();
      }
    }
  }, [captureTriggerTick, handlePlacePinAndCapture, isPinMode, isQAEnabled]);

  // Grabbable の onUseStart（モード2: 音声）からトリガーされたら音声入力をトグル
  const prevVoiceTickRef = useRef(voiceTriggerTick);
  useEffect(() => {
    if (voiceTriggerTick !== prevVoiceTickRef.current) {
      prevVoiceTickRef.current = voiceTriggerTick;
      if (isQAEnabled) {
        if (voice.isListening) voice.stop();
        else void voice.start();
      }
    }
  }, [isQAEnabled, voice, voiceTriggerTick]);

  if (!isQAEnabled || !isPinMode) return null;

  return (
    <group name="bangeo-qa-capture-tool">
      {/* 撮影確定済みの仮ホログラフィックリング（常にカメラ向きで壁にめり込まない） */}
      {pendingDraft && (
        <Billboard position={pendingDraft.spatial.position} name="bangeo-qa-draft-pin">
          <mesh material={reticleMat}>
            <planeGeometry
              args={[pendingDraft.spatial.radius * 2.2, pendingDraft.spatial.radius * 2.2]}
            />
          </mesh>
        </Billboard>
      )}

      {/* GlassUI 操作UI: 照準中は虫眼鏡ライブファインダー、撮影後だけコンパクト送信カード */}
      <group ref={hudRef} name="bangeo-qa-hud">
        {!pendingDraft ? (
          <group>
            {/* 虫眼鏡ライブファインダー（真ん前に表示・カウントダウン＆シャッターフラッシュ対応） */}
            <QAViewfinderLens
              id={`${toolId}-loupe`}
              radius={0.16}
              fov={LOUPE_FOV}
              countdown={countdown}
              flash={flash}
              onCapture={handlePlacePinAndCapture}
            />

            {/* レンズすぐ下の極薄1行操作バー（全操作を真ん前に集約） */}
            <group position={[0, -0.255, 0.005]} scale={0.68}>
              <GlassPlate width={1.08} height={0.165}>
                <mesh position={[0, 0, -0.01]} geometry={slimBarBackGeo}>
                  <meshBasicMaterial color="#09101d" transparent opacity={0.76} />
                </mesh>
                <GlassButton
                  id={`${toolId}-quick-shot`}
                  position={[-0.38, 0, 0.014]}
                  shape="pill"
                  size={0.078}
                  width={0.22}
                  icon={QA_ICONS.target}
                  label={countdown !== null ? '中止' : '撮影'}
                  on={countdown !== null}
                  tint={countdown !== null ? '#f59e0b' : '#ff5c7a'}
                  hint={countdown !== null ? 'カウントダウン中止' : '撮影'}
                  onPress={handlePlacePinAndCapture}
                />
                <GlassButton
                  id={`${toolId}-timer-toggle`}
                  position={[-0.16, 0, 0.014]}
                  shape="pill"
                  size={0.072}
                  width={0.16}
                  label={timerSec > 0 ? `${timerSec}秒` : '即時'}
                  on={timerSec > 0}
                  tint="#38bdf8"
                  hint="撮影タイマー切替 (3秒 / 即時)"
                  onPress={() => setTimerSec((s) => (s > 0 ? 0 : countdownSeconds))}
                />
                <GlassButton
                  id={`${toolId}-cycle-cat`}
                  position={[0.04, 0, 0.014]}
                  shape="pill"
                  size={0.072}
                  width={0.18}
                  label={
                    QUICK_CATEGORIES.find((c) => c.key === category)?.shortLabel ?? '不具合'
                  }
                  on
                  tint={QA_CATEGORY_COLORS[category]}
                  hint="カテゴリ切替"
                  onPress={() => {
                    const idx = QUICK_CATEGORIES.findIndex((c) => c.key === category);
                    const next = QUICK_CATEGORIES[(idx + 1) % QUICK_CATEGORIES.length];
                    setCategory(next.key);
                  }}
                />
                <GlassButton
                  id={`${toolId}-open-list`}
                  position={[0.25, 0, 0.014]}
                  shape="pill"
                  size={0.072}
                  width={0.18}
                  icon={QA_ICONS.check}
                  label="一覧"
                  tint="#34d399"
                  hint="フィードバック一覧を開く"
                  onPress={handleOpenListInFront}
                />
                <GlassButton
                  id={`${toolId}-slim-close`}
                  position={[0.44, 0, 0.014]}
                  shape="round"
                  size={0.064}
                  icon={QA_ICONS.close}
                  tint="#94a3b8"
                  hint="終了"
                  onPress={handleCancel}
                />
              </GlassPlate>
              {statusMessage && (
                <Text
                  position={[0, -0.115, 0.01]}
                  fontSize={0.026}
                  color="#7dd3fc"
                  anchorX="center"
                  anchorY="middle"
                >
                  {statusMessage}
                </Text>
              )}
            </group>
          </group>
        ) : (
          <group scale={0.64}>
            <GlassPlate width={0.98} height={0.76}>
              <mesh position={[0, 0, -0.012]} geometry={panelBackGeo}>
                <meshBasicMaterial color="#09101d" transparent opacity={0.84} />
              </mesh>

              {/* 閉じるボタン */}
              <GlassButton
                id={`${toolId}-close`}
                position={[0.39, 0.29, 0.016]}
                shape="round"
                size={0.06}
                icon={QA_ICONS.close}
                tint="#94a3b8"
                hint="キャンセル"
                onPress={() => {
                  voice.reset();
                  setNoteText('');
                  setPendingDraft(null);
                  setStatusMessage('');
                }}
              />

              {/* カテゴリ選択ピルボタン行 */}
              <group position={[-0.04, 0.28, 0.016]}>
                {QUICK_CATEGORIES.map(({ key, shortLabel }, idx) => (
                  <GlassButton
                    key={key}
                    id={`${toolId}-cat-${key}`}
                    position={[-0.32 + idx * 0.16, 0, 0]}
                    shape="pill"
                    size={0.056}
                    width={0.145}
                    label={shortLabel}
                    on={category === key}
                    tint={QA_CATEGORY_COLORS[key]}
                    hint={QA_CATEGORY_LABELS[key]}
                    onPress={() => setCategory(key)}
                  />
                ))}
              </group>

              {/* スクリーンショットプレビュー */}
              {previewTexture && (
                <mesh position={[0, 0.08, 0.014]}>
                  <planeGeometry args={[0.46, 0.25]} />
                  <meshBasicMaterial map={previewTexture} />
                </mesh>
              )}

              {/* GlassField: 音声文字起こし結果 & 手修正 */}
              <GlassField
                id={`${toolId}-note`}
                position={[0, -0.11, 0.016]}
                width={0.82}
                height={0.08}
                value={noteText}
                placeholder={voice.isListening ? '聴き取り中...' : 'コメント / 音声入力'}
                hint="入力"
                tint={voice.isListening ? '#f59e0b' : '#38bdf8'}
                onSubmit={setNoteText}
              />

              {/* 3連ガラスアクションボタン */}
              <group position={[0, -0.235, 0.016]}>
                <GlassButton
                  id={`${toolId}-capture`}
                  position={[-0.275, 0, 0]}
                  shape="pill"
                  size={0.078}
                  width={0.25}
                  icon={QA_ICONS.target}
                  label="再撮影"
                  tint="#ff5c7a"
                  hint="撮り直す"
                  onPress={() => void handlePlacePinAndCapture()}
                />

                <GlassButton
                  id={`${toolId}-voice`}
                  position={[0, 0, 0]}
                  shape="pill"
                  size={0.078}
                  width={0.25}
                  icon={QA_ICONS.mic}
                  label={voice.isListening ? '停止' : '音声'}
                  on={voice.isListening}
                  tint="#38bdf8"
                  hint="音声入力"
                  onPress={() => {
                    if (voice.isListening) voice.stop();
                    else void voice.start();
                  }}
                />

                <GlassButton
                  id={`${toolId}-submit`}
                  position={[0.275, 0, 0]}
                  shape="pill"
                  size={0.078}
                  width={0.26}
                  icon={QA_ICONS.send}
                  label={submitting ? '...' : '投稿→次へ'}
                  tint="#34d399"
                  enabled={!submitting}
                  hint="投稿して次のQAへ"
                  onPress={() => void handleSubmitReport()}
                />
              </group>

              {(voice.error || statusMessage) && (
                <Text
                  position={[0, -0.325, 0.014]}
                  fontSize={0.023}
                  color={voice.error ? '#fca5a5' : '#94a3b8'}
                  anchorX="center"
                  anchorY="middle"
                  maxWidth={0.82}
                >
                  {voice.error || statusMessage}
                </Text>
              )}
            </GlassPlate>
          </group>
        )}
      </group>
    </group>
  );
}
