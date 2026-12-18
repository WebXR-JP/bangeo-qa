import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { useBangeoQA, type QAToolMode } from './BangeoQAProvider';
import { GlassButton, playTone } from './glass-ui';
import {
  Grabbable,
  type BridgeGrabbableTransform,
  type BridgeGrabHoldEvent,
} from './glass-ui/interactBridge';
import { createRasenganShellMaterial } from './glassVisuals';
import { QA_ICONS } from './qaIcons';

const noRaycast = () => {};

export interface QAOrb3DProps {
  /** 待機時に玉が浮かんでいるワールド内の初期位置 */
  homePosition?: [number, number, number];
  /** 玉の半径（メートル、デフォルト: 0.068） */
  radius?: number;
  /** XRift Grabbable / Interactable ID のプレフィックス */
  orbId?: string;
}

/**
 * XRift Grabbable 対応の「掴めるフィードバックオーブ（螺旋丸風）」
 *
 * - 玉を掴む (onGrab): フィードバックモードが有効になり、手元に持って歩けます。
 * - 掴んだまま「使う」(onUseStart: VRトリガー / クリック / スマホ使うボタン):
 *   選択中のモード（1: 虫眼鏡撮影 / 2: 音声入力 / 3: 一覧パネル）を実行します。
 * - キーボード 1 / 2 / 3 または玉の下の 1 / 2 / 3 ボタンでモードを切り替えられます。
 * - 玉を離す (onRelease): 初期位置へ戻り、UIが閉じます。
 */
export function QAOrb3D({
  homePosition = [0, 1.25, -2.5],
  radius = 0.068,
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

  const outerShellRef = useRef<THREE.Mesh>(null);
  const innerShellRef = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const menuRef = useRef<THREE.Group>(null);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const camPos = useMemo(() => new THREE.Vector3(), []);
  const camQuat = useMemo(() => new THREE.Quaternion(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);
  const aimTarget = useMemo(() => new THREE.Vector3(), []);
  const lastReportedPosRef = useRef<THREE.Vector3>(new THREE.Vector3());

  // 螺旋丸の2層エネルギーシェーダー
  const outerMat = useMemo(() => createRasenganShellMaterial('#e0f2fe', '#38bdf8'), []);
  const innerMat = useMemo(() => createRasenganShellMaterial('#ffffff', '#7dd3fc'), []);

  // 周囲を舞う微細エネルギー粒子
  const particleGeo = useMemo(() => {
    const count = 48;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = radius * (1.05 + Math.random() * 0.45);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [radius]);

  useEffect(() => {
    return () => {
      outerMat.dispose();
      innerMat.dispose();
      particleGeo.dispose();
    };
  }, [outerMat, innerMat, particleGeo]);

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
      if (mode === 1) {
        setIsBoardOpen(false);
        setIsPinMode(true);
      } else if (mode === 2) {
        setIsBoardOpen(false);
        setIsPinMode(true);
      } else if (mode === 3) {
        setIsPinMode(false);
        handleToggleBoardInFront(true);
      }
    },
    [handleToggleBoardInFront, setActiveToolMode, setIsBoardOpen, setIsPinMode],
  );

  /** キーボード 1 / 2 / 3 でモード切替（玉を掴んで有効な間） */
  useEffect(() => {
    if (!isQAEnabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '1') {
        selectMode(1);
      } else if (e.key === '2') {
        selectMode(2);
      } else if (e.key === '3') {
        selectMode(3);
      }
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
        playTone('on');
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

    // 螺旋丸の高速回転とエネルギー脈動
    const speed = isQAEnabled ? 1.5 : 0.85;
    outerMat.uniforms.uTime.value = t * speed;
    innerMat.uniforms.uTime.value = -t * speed * 1.4;
    outerMat.uniforms.uEnergy.value = isQAEnabled ? 1.25 : 0.9;
    innerMat.uniforms.uEnergy.value = isQAEnabled ? 1.35 : 0.95;
    outerMat.uniforms.uSwirlColor.value.set('#38bdf8');

    if (outerShellRef.current) {
      outerShellRef.current.rotation.y = t * 2.2 * speed;
      outerShellRef.current.rotation.x = t * 1.3 * speed;
    }
    if (innerShellRef.current) {
      innerShellRef.current.rotation.y = -t * 3.1 * speed;
      innerShellRef.current.rotation.z = t * 2.4 * speed;
      innerShellRef.current.scale.setScalar(1 + Math.sin(t * 6.0) * 0.04);
    }
    if (particlesRef.current) {
      particlesRef.current.rotation.y = t * 1.8 * speed;
      particlesRef.current.rotation.z = -t * 1.1 * speed;
    }

    if (menuRef.current && isQAEnabled) {
      menuRef.current.lookAt(camPos);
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
        {/* 螺旋丸風エネルギーオーブ本体（ローカル原点基準） */}
        <group>
          <mesh ref={outerShellRef} material={outerMat}>
            <sphereGeometry args={[radius, 36, 36]} />
          </mesh>

          <mesh ref={innerShellRef} material={innerMat}>
            <sphereGeometry args={[radius * 0.68, 28, 28]} />
          </mesh>

          <mesh>
            <sphereGeometry args={[radius * 0.34, 20, 20]} />
            <meshBasicMaterial
              color="#e0f2fe"
              transparent
              opacity={0.55}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        </group>

        {/* 周囲を舞う微細エネルギー粒子（レイキャスト対象外） */}
        <points ref={particlesRef} geometry={particleGeo} raycast={noRaycast}>
          <pointsMaterial
            color="#bae6fd"
            size={0.0075}
            transparent
            opacity={0.75}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </points>

        {/* 待機時の浮遊ラベル */}
        {!isQAEnabled && (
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
        )}

        {/* 掴んでいる間、手元の玉の下に表示される 1 / 2 / 3 モード切替 */}
        {isQAEnabled && (
          <group ref={menuRef} position={[0, -(radius + 0.068), 0]} name="bangeo-qa-orb-menu">
            <GlassButton
              id={`${orbId}-mode-1`}
              position={[-0.088, 0, 0]}
              shape="round"
              size={0.048}
              icon={QA_ICONS.target}
              label="1 撮影"
              labelWidth={0.078}
              on={activeToolMode === 1}
              tint="#ff5c7a"
              hint="1: 虫眼鏡・撮影モード"
              onPress={() => selectMode(1)}
            />

            <GlassButton
              id={`${orbId}-mode-2`}
              position={[0, 0, 0]}
              shape="round"
              size={0.048}
              icon={QA_ICONS.mic}
              label="2 音声"
              labelWidth={0.078}
              on={activeToolMode === 2}
              tint="#38bdf8"
              hint="2: 音声入力モード"
              onPress={() => selectMode(2)}
            />

            <GlassButton
              id={`${orbId}-mode-3`}
              position={[0.088, 0, 0]}
              shape="round"
              size={0.048}
              icon={QA_ICONS.check}
              label="3 一覧"
              labelWidth={0.078}
              on={activeToolMode === 3}
              tint="#34d399"
              hint="3: 一覧パネル"
              onPress={() => selectMode(3)}
            />
          </group>
        )}
      </Grabbable>
    </group>
  );
}
