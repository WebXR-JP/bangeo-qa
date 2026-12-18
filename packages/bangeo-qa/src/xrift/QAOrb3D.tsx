import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { useBangeoQA } from './BangeoQAProvider';
import { GlassButton, playTone } from './glass-ui';
import { Interactable } from './glass-ui/interactBridge';
import { createRasenganShellMaterial } from './glassVisuals';
import { QA_ICONS } from './qaIcons';

const noRaycast = () => {};

export interface QAOrb3DProps {
  /** 待機時に「QAの玉」が浮かんでいるワールド内の初期位置（例: 入口付近） */
  homePosition?: [number, number, number];
  /** 追従時のカメラからのオフセット [右(+), 上(+), 前(+)]（デフォルト: [-0.42, -0.14, 1.12]） */
  followOffset?: [number, number, number];
  /** 玉の半径（メートル、デフォルト: 0.105） */
  radius?: number;
  /** XRift Interactable ID のプレフィックス */
  orbId?: string;
}

/**
 * ワールドの入口に浮かぶ「QAの玉（螺旋丸風エネルギーオーブ）」
 *
 * - 初期状態（OFF）: 蒼白い渦が回転する小さなエネルギー球として入口に静かに浮遊。
 * - 玉を押すと（ON）: プレイヤーのそばへ滑らかについてくる追従モードになり、
 *   ワールドのどこにいても玉の下の GlassUI ボタンから「報告」「一覧」「戻す」を操作できます。
 */
export function QAOrb3D({
  homePosition = [0, 1.25, -2.5],
  followOffset = [-0.48, -0.22, 1.05],
  radius = 0.062,
  orbId = 'bangeo-qa-orb',
}: QAOrb3DProps) {
  const { camera, scene } = useThree();
  const {
    isQAEnabled,
    setIsQAEnabled,
    isBoardOpen,
    setIsBoardOpen,
    setBoardPose,
    isPinMode,
    setIsPinMode,
    pendingDraft,
    setOrbAimPosition,
  } = useBangeoQA();

  const rootRef = useRef<THREE.Group>(null);
  const outerShellRef = useRef<THREE.Mesh>(null);
  const innerShellRef = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const menuRef = useRef<THREE.Group>(null);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const homeVec = useMemo(() => new THREE.Vector3(...homePosition), [homePosition]);
  const camPos = useMemo(() => new THREE.Vector3(), []);
  const camQuat = useMemo(() => new THREE.Quaternion(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const targetPos = useMemo(() => new THREE.Vector3(), []);
  const lastReportedPosRef = useRef<THREE.Vector3>(new THREE.Vector3());

  // 螺旋丸の2層エネルギーシェーダー（外層スワール + 内層高輝度コア）
  const outerMat = useMemo(() => createRasenganShellMaterial('#e0f2fe', '#38bdf8'), []);
  const innerMat = useMemo(() => createRasenganShellMaterial('#ffffff', '#7dd3fc'), []);

  // 球体の周囲を高速周回する微細エネルギー粒子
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

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const smooth = Math.min(1, delta * 6);

    camera.getWorldPosition(camPos);
    camera.getWorldQuaternion(camQuat);

    if (rootRef.current) {
      if (isQAEnabled && isPinMode && !pendingDraft) {
        // 報告モード中は、玉自体がカメラ正面のオブジェクト表面（手前にオフセット）へ移動して照準になる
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
          // 表面にめり込まないようカメラ側へ少し手前に浮かせる
          targetPos.copy(hits[0].point).addScaledVector(forward, -(radius + 0.04));
        } else {
          targetPos.copy(camPos).addScaledVector(forward, 2.6);
        }
        rootRef.current.position.lerp(targetPos, Math.min(1, delta * 12));

        // 位置が動いたらコンテキストへ共有（撮影時にこの玉の位置をそのまま使う）
        if (lastReportedPosRef.current.distanceToSquared(rootRef.current.position) > 0.0004) {
          lastReportedPosRef.current.copy(rootRef.current.position);
          setOrbAimPosition([
            rootRef.current.position.x,
            rootRef.current.position.y,
            rootRef.current.position.z,
          ]);
        }
      } else if (isQAEnabled && pendingDraft) {
        // 撮影直後は撮影ポイントに留まって場所を示す
        targetPos.set(...pendingDraft.spatial.position);
        rootRef.current.position.lerp(targetPos, smooth);
      } else if (isQAEnabled) {
        forward.set(0, 0, -1).applyQuaternion(camQuat).normalize();
        right.set(1, 0, 0).applyQuaternion(camQuat).normalize();
        up.set(0, 1, 0).applyQuaternion(camQuat).normalize();

        targetPos
          .copy(camPos)
          .addScaledVector(forward, followOffset[2])
          .addScaledVector(right, followOffset[0])
          .addScaledVector(up, followOffset[1] + Math.sin(t * 2.4) * 0.015);

        rootRef.current.position.lerp(targetPos, smooth);
      } else {
        targetPos.set(homeVec.x, homeVec.y + Math.sin(t * 2.0) * 0.035, homeVec.z);
        rootRef.current.position.lerp(targetPos, smooth);
      }
    }

    // 螺旋丸の高速回転とエネルギー脈動（色味は常に統一された蒼白いシアン）
    const speed = isPinMode ? 1.6 : isQAEnabled ? 1.25 : 0.85;
    outerMat.uniforms.uTime.value = t * speed;
    innerMat.uniforms.uTime.value = -t * speed * 1.4;
    outerMat.uniforms.uEnergy.value = isPinMode ? 1.3 : isQAEnabled ? 1.15 : 0.9;
    innerMat.uniforms.uEnergy.value = isPinMode ? 1.4 : isQAEnabled ? 1.2 : 0.95;
    outerMat.uniforms.uSwirlColor.value.set('#38bdf8');

    if (outerShellRef.current) {
      outerShellRef.current.rotation.y = t * 2.2 * speed;
      outerShellRef.current.rotation.x = t * 1.3 * speed;
    }
    if (innerShellRef.current) {
      innerShellRef.current.rotation.y = -t * 3.1 * speed;
      innerShellRef.current.rotation.z = t * 2.4 * speed;
      const pulse = 1 + Math.sin(t * 6.0) * 0.04;
      innerShellRef.current.scale.setScalar(pulse);
    }
    if (particlesRef.current) {
      particlesRef.current.rotation.y = t * 1.8 * speed;
      particlesRef.current.rotation.z = -t * 1.1 * speed;
    }

    if (menuRef.current && isQAEnabled) {
      menuRef.current.lookAt(camPos);
    }
  });

  /** プレイヤーの目の前に 3D フィードバック一覧パネルを呼び出す / しまう */
  const handleToggleBoardInFront = () => {
    if (isBoardOpen) {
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
  };

  /** 玉本体を押したときの動作 */
  const handleOrbInteract = () => {
    if (!isQAEnabled) {
      playTone('on');
      setIsQAEnabled(true);
    } else {
      playTone(isPinMode ? 'off' : 'on');
      setIsPinMode(!isPinMode);
    }
  };

  return (
    <group ref={rootRef} position={homePosition} name="bangeo-qa-orb" visible={!isPinMode}>
      {/* 押せる螺旋丸風エネルギーオーブ */}
      <Interactable
        id={`${orbId}-sphere`}
        onInteract={handleOrbInteract}
        interactionText={isQAEnabled ? '報告' : 'フィードバック'}
      >
        <group>
          {/* 外層の渦巻くエネルギーシェル */}
          <mesh ref={outerShellRef} material={outerMat}>
            <sphereGeometry args={[radius, 36, 36]} />
          </mesh>

          {/* 内層の高輝度コア渦 */}
          <mesh ref={innerShellRef} material={innerMat}>
            <sphereGeometry args={[radius * 0.68, 28, 28]} />
          </mesh>

          {/* 中心の柔らかい発光芯（AdditiveBlendingで透過感を統一） */}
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
      </Interactable>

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

      {/* 待機時のさりげない浮遊ラベル */}
      {!isQAEnabled && (
        <Billboard position={[0, radius + 0.052, 0]}>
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

      {/* 追従中（報告モード以外のとき）に玉のすぐ下に現れるミニマル GlassUI コントロール */}
      {isQAEnabled && !isPinMode && (
        <group ref={menuRef} position={[0, -(radius + 0.068), 0]} name="bangeo-qa-orb-menu">
          <GlassButton
            id={`${orbId}-pin`}
            position={[-0.088, 0, 0]}
            shape="round"
            size={0.052}
            icon={QA_ICONS.target}
            label="報告"
            labelWidth={0.078}
            on={isPinMode}
            tint="#ff5c7a"
            hint="フィードバックを報告"
            onPress={() => setIsPinMode(!isPinMode)}
          />

          <GlassButton
            id={`${orbId}-list`}
            position={[0, 0, 0]}
            shape="round"
            size={0.052}
            icon={QA_ICONS.check}
            label="一覧"
            labelWidth={0.078}
            on={isBoardOpen}
            tint="#38bdf8"
            hint="フィードバック一覧"
            onPress={handleToggleBoardInFront}
          />

          <GlassButton
            id={`${orbId}-return`}
            position={[0.088, 0, 0]}
            shape="round"
            size={0.052}
            icon={QA_ICONS.close}
            label="戻す"
            labelWidth={0.078}
            tint="#94a3b8"
            hint="戻す"
            onPress={() => {
              playTone('off');
              setIsQAEnabled(false);
            }}
          />
        </group>
      )}
    </group>
  );
}
