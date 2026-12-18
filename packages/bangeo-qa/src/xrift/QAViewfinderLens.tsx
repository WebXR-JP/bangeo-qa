import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { Interactable } from './glass-ui/interactBridge';

export const LOUPE_FOV = 38;

export interface QAViewfinderLensProps {
  id?: string;
  /** レンズの半径（メートル、デフォルト: 0.16） */
  radius?: number;
  /** 虫眼鏡のズーム視野角（小さいほど拡大、デフォルト: 38） */
  fov?: number;
  /** カウントダウン残り秒数（3, 2, 1 など。null なら待機中） */
  countdown?: number | null;
  /** 撮影直後のシャッターフラッシュ強度 (0..1) */
  flash?: number;
  /** レンズ自体を押したときに撮影（またはカウントダウン開始/キャンセル）を実行 */
  onCapture: () => void;
}

/**
 * 虫眼鏡（ルーペ）型のリアルタイム・ライブファインダー
 *
 * プレイヤーの真ん前に浮かび、今見ている先のワールド映像を本来の色味でリアルタイム拡大表示します。
 * カウントダウン撮影中は中央に残り秒数（3 → 2 → 1）を表示し、撮影の瞬間にシャッターフラッシュします。
 */
export function QAViewfinderLens({
  id = 'bangeo-qa-loupe-lens',
  radius = 0.16,
  fov = LOUPE_FOV,
  countdown = null,
  flash = 0,
  onCapture,
}: QAViewfinderLensProps) {
  const { gl, scene, camera } = useThree();
  const frameCountRef = useRef(0);

  const renderTarget = useMemo(
    () =>
      new THREE.WebGLRenderTarget(320, 320, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
      }),
    [],
  );

  const loupeCamera = useMemo(() => new THREE.PerspectiveCamera(fov, 1, 0.05, 500), [fov]);
  const camPos = useMemo(() => new THREE.Vector3(), []);
  const camQuat = useMemo(() => new THREE.Quaternion(), []);

  // 虫眼鏡レンズ用シェーダー（ライブ映像 + 凸レンズ拡大 + 中央照準 + シャッターフラッシュ + トーンマッピング/sRGB）
  const lensMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMap: { value: renderTarget.texture },
          uAccent: { value: new THREE.Color('#38bdf8') },
          uFlash: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform vec3 uAccent;
          uniform float uFlash;
          varying vec2 vUv;

          void main() {
            vec2 centered = (vUv - 0.5) * 2.0;
            float r = length(centered);
            if (r > 1.0) discard;

            // わずかな凸レンズ歪みで虫眼鏡らしさを演出
            float barrel = 1.0 - 0.12 * (1.0 - r * r);
            vec2 sampleUv = centered * barrel * 0.5 + 0.5;
            vec3 texCol = texture2D(uMap, clamp(sampleUv, 0.002, 0.998)).rgb;

            // 中央の極細照準リングと十字ティック
            float targetRing = exp(-pow((r - 0.16) * 48.0, 2.0)) * 0.8;
            float centerDot = smoothstep(0.028, 0.008, r) * 0.9;
            float crossH = smoothstep(0.012, 0.003, abs(centered.y)) * smoothstep(0.07, 0.11, abs(centered.x)) * smoothstep(0.24, 0.2, abs(centered.x));
            float crossV = smoothstep(0.012, 0.003, abs(centered.x)) * smoothstep(0.07, 0.11, abs(centered.y)) * smoothstep(0.24, 0.2, abs(centered.y));
            float reticle = clamp(targetRing + centerDot + max(crossH, crossV) * 0.75, 0.0, 1.0);

            // ガラスレンズの縁ハイライトとわずかな左上反射
            float rim = smoothstep(0.86, 0.99, r) * 0.45;
            float spec = smoothstep(0.55, 0.15, length(centered - vec2(-0.38, 0.42))) * 0.08;

            vec3 col = texCol + vec3(spec) + uAccent * rim;
            col = mix(col, mix(uAccent, vec3(1.0), 0.55), reticle);
            col = mix(col, vec3(1.0), clamp(uFlash, 0.0, 1.0));

            gl_FragColor = vec4(col, 0.98);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    [renderTarget],
  );

  useEffect(() => {
    lensMaterial.uniforms.uAccent.value.set(countdown !== null ? '#f59e0b' : '#38bdf8');
  }, [countdown, lensMaterial]);

  useEffect(() => {
    lensMaterial.uniforms.uFlash.value = flash;
  }, [flash, lensMaterial]);

  useEffect(() => {
    return () => {
      renderTarget.dispose();
      lensMaterial.dispose();
    };
  }, [renderTarget, lensMaterial]);

  // 2フレームに1回、虫眼鏡のライブ映像を更新（VRでも安全＆超軽量）
  useFrame(() => {
    frameCountRef.current += 1;
    if (frameCountRef.current % 2 !== 0) return;

    camera.getWorldPosition(camPos);
    camera.getWorldQuaternion(camQuat);

    loupeCamera.fov = fov;
    loupeCamera.position.copy(camPos);
    loupeCamera.quaternion.copy(camQuat);
    loupeCamera.updateMatrixWorld(true);
    loupeCamera.updateProjectionMatrix();

    // QA自身のUIや玉がレンズに映り込まないよう一時非表示
    const hidden: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if (obj.name.startsWith('bangeo-qa-') && obj.visible) {
        obj.visible = false;
        hidden.push(obj);
      }
    });

    const prevTarget = gl.getRenderTarget();
    const prevXrEnabled = gl.xr.enabled;
    try {
      gl.xr.enabled = false;
      gl.setRenderTarget(renderTarget);
      gl.render(scene, loupeCamera);
    } finally {
      for (const obj of hidden) {
        obj.visible = true;
      }
      gl.setRenderTarget(prevTarget);
      gl.xr.enabled = prevXrEnabled;
    }
  });

  const rimColor = countdown !== null ? '#fbbf24' : '#38bdf8';

  return (
    <group name="bangeo-qa-viewfinder-lens">
      {/* 押すと撮影（カウントダウン開始/キャンセル）できるライブ虫眼鏡レンズ */}
      <Interactable
        id={id}
        onInteract={onCapture}
        interactionText={countdown !== null ? 'カウントダウンをキャンセル' : '撮影する'}
      >
        <mesh material={lensMaterial}>
          <circleGeometry args={[radius, 48]} />
        </mesh>
      </Interactable>

      {/* カウントダウン数字オーバーレイ */}
      {countdown !== null && (
        <Text
          position={[0, 0, 0.012]}
          fontSize={radius * 0.78}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.008}
          outlineColor="#0f172a"
        >
          {String(countdown)}
        </Text>
      )}

      {/* 外周の洗練されたガラス・メタリックリム */}
      <mesh>
        <torusGeometry args={[radius + 0.006, 0.008, 16, 64]} />
        <meshStandardMaterial
          color={countdown !== null ? '#fde68a' : '#bae6fd'}
          emissive={rimColor}
          emissiveIntensity={countdown !== null ? 1.2 : 0.65}
          roughness={0.18}
          metalness={0.65}
        />
      </mesh>

      {/* 虫眼鏡の短いグリップ（斜め下右） */}
      <group position={[radius * 0.82, -radius * 0.82, -0.002]} rotation={[0, 0, Math.PI / 4]}>
        <mesh>
          <cylinderGeometry args={[0.011, 0.014, radius * 0.72, 16]} />
          <meshStandardMaterial
            color="#334155"
            emissive="#0ea5e9"
            emissiveIntensity={0.25}
            roughness={0.3}
            metalness={0.75}
          />
        </mesh>
      </group>
    </group>
  );
}
