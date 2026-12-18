import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { useBangeoQA, type QAToolMode } from './BangeoQAProvider';
import { playTone } from './glass-ui';
import {
  Grabbable,
  type BridgeGrabbableTransform,
  type BridgeGrabHoldEvent,
} from './glass-ui/interactBridge';

export interface QAOrb3DProps {
  /** 待機時に虫眼鏡が浮かんでいるワールド内の初期位置 */
  homePosition?: [number, number, number];
  /** 虫眼鏡レンズの半径（メートル、デフォルト: 0.085） */
  radius?: number;
  /** XRift Grabbable ID のプレフィックス */
  orbId?: string;
}

/**
 * XRift Grabbable 対応の「掴めるフィードバック虫眼鏡」
 *
 * - 入口に浮かぶ虫眼鏡を Grab（掴む）すると、手元のオブジェクトは隠れて
 *   プレイヤーの真ん前にリアルタイム拡大の虫眼鏡ファインダー＋操作バーが現れます。
 * - 掴んだまま「使う」(VRトリガー / クリック / スマホ使うボタン) で、
 *   選択中のモード（1: 3秒カウントダウン撮影 / 2: 音声入力 / 3: 一覧パネル）を実行します。
 * - 離す (onRelease) と初期位置へ戻り、すべてのUIが閉じます。
 */
export function QAOrb3D({
  homePosition = [0, 1.25, -2.5],
  radius = 0.085,
  orbId = 'bangeo-qa-orb',
}: QAOrb3DProps) {
  const { camera, scene } = useThree();
  const {
    isQAEnabled,
    setIsQAEnabled,
    activeToolMode,
    setActiveToolMode,
    triggerCapture,
    triggerVoiceToggle,
    isBoardOpen,
    setIsBoardOpen,
    setBoardPose,
    isPinMode,
    setIsPinMode,
    pendingDraft,
    setOrbAimPosition,
  } = useBangeoQA();

  const [orbTransform, setOrbTransform] = useState<BridgeGrabbableTransform>(() => ({
    position: { x: homePosition[0], y: homePosition[1], z: homePosition[2] },
    rotation: { x: 0, y: 0, z: 0 },
    scale: 1,
  }));

  const loupeModelRef = useRef<THREE.Group>(null);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const camPos = useMemo(() => new THREE.Vector3(), []);
  const camQuat = useMemo(() => new THREE.Quaternion(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);
  const aimTarget = useMemo(() => new THREE.Vector3(), []);
  const lastReportedPosRef = useRef<THREE.Vector3>(new THREE.Vector3());

  /** プレイヤーの目の前に 3D 一覧パネルを呼び出す / しまう */
  const handleToggleBoardInFront = useCallback(
    (forceOpen?: boolean) => {
      const nextOpen = forceOpen ?? !isBoardOpen;
      if (!nextOpen) {
        setIsBoardOpen(false);
        return;
      }
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      camera.getWorldPosition(p);
      camera.getWorldQuaternion(q);

      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      fwd.y = 0;
      if (fwd.lengthSq() < 0.001) {
        fwd.set(0, 0, -1);
      } else {
        fwd.normalize();
      }

      const boardPos: [number, number, number] = [
        p.x + fwd.x * 2.15,
        Math.max(1.25, p.y),
        p.z + fwd.z * 2.15,
      ];
      const yaw = Math.atan2(-fwd.x, -fwd.z);
      setBoardPose({
        position: boardPos,
        rotation: [0, yaw, 0],
      });
      setIsBoardOpen(true);
    },
    [camera, isBoardOpen, setBoardPose, setIsBoardOpen],
  );

  /** 1 / 2 / 3 モード切替 */
  const selectMode = useCallback(
    (mode: QAToolMode) => {
      setActiveToolMode(mode);
      playTone('on');
      if (mode === 1 || mode === 2) {
        setIsBoardOpen(false);
        setIsPinMode(true);
      } else if (mode === 3) {
        setIsPinMode(false);
        handleToggleBoardInFront(true);
      }
    },
    [handleToggleBoardInFront, setActiveToolMode, setIsBoardOpen, setIsPinMode],
  );

  /** キーボード 1 / 2 / 3 でモード切替（掴んで有効な間） */
  useEffect(() => {
    if (!isQAEnabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '1') selectMode(1);
      else if (e.key === '2') selectMode(2);
      else if (e.key === '3') selectMode(3);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isQAEnabled, selectMode]);

  /** XRift Grabbable: 掴んだとき */
  const handleGrab = useCallback(
    (event: BridgeGrabHoldEvent) => {
      if (!event.isMine) return;
      playTone('on');
      setIsQAEnabled(true);
      setActiveToolMode(1);
      setIsBoardOpen(false);
      setIsPinMode(true);
    },
    [setActiveToolMode, setIsBoardOpen, setIsPinMode, setIsQAEnabled],
  );

  /** XRift Grabbable: 離したとき（初期位置へ戻して閉じる） */
  const handleRelease = useCallback(
    (event: BridgeGrabHoldEvent) => {
      if (!event.isMine) return;
      playTone('off');
      setIsQAEnabled(false);
      setOrbTransform({
        position: { x: homePosition[0], y: homePosition[1], z: homePosition[2] },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
      });
    },
    [homePosition, setIsQAEnabled],
  );

  /** XRift Grabbable: 掴んだまま「使う」（トリガー / クリック / スマホ使うボタン） */
  const handleUseStart = useCallback(() => {
    if (!isQAEnabled) return;
    if (activeToolMode === 1) {
      if (!isPinMode) {
        setIsPinMode(true);
      } else {
        triggerCapture();
      }
    } else if (activeToolMode === 2) {
      if (!isPinMode) setIsPinMode(true);
      playTone('on');
      triggerVoiceToggle();
    } else if (activeToolMode === 3) {
      playTone('on');
      handleToggleBoardInFront();
    }
  }, [
    activeToolMode,
    handleToggleBoardInFront,
    isPinMode,
    isQAEnabled,
    setIsPinMode,
    triggerCapture,
    triggerVoiceToggle,
  ]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    camera.getWorldPosition(camPos);
    camera.getWorldQuaternion(camQuat);

    // 待機中の虫眼鏡を穏やかに浮遊・微揺れさせる
    if (loupeModelRef.current && !isQAEnabled) {
      loupeModelRef.current.position.y = Math.sin(t * 2.0) * 0.025;
      loupeModelRef.current.rotation.y = Math.sin(t * 0.9) * 0.25;
    }

    // 虫眼鏡モード中は視線の先のヒット座標を更新して撮影ポイントとして共有
    if (isQAEnabled && isPinMode && !pendingDraft) {
      forward.set(0, 0, -1).applyQuaternion(camQuat).normalize();
      raycaster.set(camPos, forward);
      raycaster.far = 25;
      const hits = raycaster.intersectObjects(scene.children, true).filter((h) => {
        let obj: THREE.Object3D | null = h.object;
        while (obj) {
          if (obj.name.startsWith('bangeo-qa-')) return false;
          obj = obj.parent;
        }
        return h.object.visible;
      });

      if (hits.length > 0) {
        aimTarget.copy(hits[0].point).addScaledVector(forward, -0.06);
      } else {
        aimTarget.copy(camPos).addScaledVector(forward, 2.6);
      }

      if (lastReportedPosRef.current.distanceToSquared(aimTarget) > 0.0004) {
        lastReportedPosRef.current.copy(aimTarget);
        setOrbAimPosition([aimTarget.x, aimTarget.y, aimTarget.z]);
      }
    }
  });

  return (
    <group name="bangeo-qa-orb">
      <Grabbable
        id={`${orbId}-grabbable`}
        transform={orbTransform}
        sync={false}
        onGrab={handleGrab}
        onRelease={handleRelease}
        onUseStart={handleUseStart}
      >
        {/* 待機時のみ入口に虫眼鏡オブジェクトを表示（掴んでいる間はサイドを完全に消して真ん前のUIに集約） */}
        <group ref={loupeModelRef} visible={!isQAEnabled}>
          {/* XRift GrabSystem のレイキャストで掴みやすくするための透明ヒットボリューム */}
          <mesh>
            <sphereGeometry args={[radius * 1.4, 16, 16]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>

          {/* ガラスレンズ本体 */}
          <mesh>
            <circleGeometry args={[radius, 40]} />
            <meshPhysicalMaterial
              color="#bae6fd"
              transparent
              opacity={0.34}
              roughness={0.08}
              metalness={0.1}
              clearcoat={1}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* レンズ外周のメタリック・シアン発光リム */}
          <mesh>
            <torusGeometry args={[radius + 0.005, 0.0085, 16, 48]} />
            <meshStandardMaterial
              color="#e0f2fe"
              emissive="#38bdf8"
              emissiveIntensity={0.65}
              roughness={0.2}
              metalness={0.7}
            />
          </mesh>

          {/* 虫眼鏡の持ち手（斜め下右） */}
          <group
            position={[radius * 0.88, -radius * 0.88, 0]}
            rotation={[0, 0, Math.PI / 4]}
          >
            <mesh>
              <cylinderGeometry args={[0.01, 0.013, radius * 1.15, 16]} />
              <meshStandardMaterial
                color="#334155"
                emissive="#0ea5e9"
                emissiveIntensity={0.25}
                roughness={0.3}
                metalness={0.75}
              />
            </mesh>
          </group>

          {/* 待機時の浮遊ラベル */}
          <Billboard position={[0, radius + 0.055, 0]}>
            <Text
              fontSize={0.024}
              color="#e0f2fe"
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.003}
              outlineColor="#020617"
            >
              フィードバック
            </Text>
          </Billboard>
        </group>
      </Grabbable>
    </group>
  );
}
