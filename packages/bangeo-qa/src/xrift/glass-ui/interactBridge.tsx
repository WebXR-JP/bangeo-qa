import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export interface BridgeInteractableProps {
  id: string;
  onInteract: (id: string) => void;
  interactionText?: string;
  enabled?: boolean;
  children: React.ReactNode;
}

export interface BridgeTextInputProps {
  id: string;
  value?: string;
  onSubmit: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  interactionText?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

export interface BridgeGrabbableTransform {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale?: number;
}

export interface BridgeGrabResultTransform {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
}

export interface BridgeGrabHoldEvent {
  isMine: boolean;
}

export interface BridgeGrabUseEvent {
  hand: 'left' | 'right';
  transform: BridgeGrabResultTransform;
}

export interface BridgeGrabbableProps {
  id: string;
  transform: BridgeGrabbableTransform;
  onMove?: (transform: BridgeGrabResultTransform) => void;
  sync?: boolean;
  onGrab?: (event: BridgeGrabHoldEvent) => void;
  onRelease?: (event: BridgeGrabHoldEvent) => void;
  onUseStart?: (event: BridgeGrabUseEvent) => void;
  onUseEnd?: (event: BridgeGrabUseEvent) => void;
  enabled?: boolean;
  children: React.ReactNode;
}

export interface GlassInteractBridge {
  Interactable: React.ComponentType<BridgeInteractableProps>;
  TextInput: React.ComponentType<BridgeTextInputProps>;
  Grabbable: React.ComponentType<BridgeGrabbableProps>;
}

/**
 * 非XRift環境（ローカルデモ・汎用R3Fアプリ）用のフォールバック Interactable
 */
function FallbackInteractable({
  id,
  onInteract,
  enabled = true,
  children,
}: BridgeInteractableProps) {
  return (
    <group
      onClick={(e) => {
        if (!enabled) return;
        e.stopPropagation();
        onInteract(id);
      }}
    >
      {children}
    </group>
  );
}

/**
 * 非XRift環境用のフォールバック TextInput（クリックで入力プロンプトを開く）
 */
function FallbackTextInput({
  value = '',
  onSubmit,
  placeholder,
  maxLength,
  disabled = false,
  children,
}: BridgeTextInputProps) {
  return (
    <group
      onClick={(e) => {
        if (disabled) return;
        e.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
          const entered = window.prompt(placeholder || 'テキストを入力してください', value);
          if (entered !== null) {
            const trimmed = maxLength ? entered.slice(0, maxLength) : entered;
            onSubmit(trimmed);
          }
        }
      }}
    >
      {children}
    </group>
  );
}

/**
 * 非XRift環境用のフォールバック Grabbable
 * - クリックで掴む（カメラの左手元へ追従）
 * - 掴んでいる間にスペースキー / Eキーで「使う (onUseStart)」を発火
 * - Esc / Gキーで離す (onRelease)
 */
function FallbackGrabbable({
  transform,
  onGrab,
  onRelease,
  onUseStart,
  onUseEnd,
  enabled = true,
  children,
}: BridgeGrabbableProps) {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const [held, setHeld] = useState(false);

  const camPos = useRef(new THREE.Vector3());
  const camQuat = useRef(new THREE.Quaternion());
  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const up = useRef(new THREE.Vector3());
  const target = useRef(new THREE.Vector3());

  const onUseStartRef = useRef(onUseStart);
  const onUseEndRef = useRef(onUseEnd);
  const onReleaseRef = useRef(onRelease);
  onUseStartRef.current = onUseStart;
  onUseEndRef.current = onUseEnd;
  onReleaseRef.current = onRelease;

  useEffect(() => {
    if (!held) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        const pos = groupRef.current?.position ?? new THREE.Vector3();
        const rot = groupRef.current?.rotation ?? new THREE.Euler();
        const payload: BridgeGrabUseEvent = {
          hand: 'right',
          transform: {
            position: { x: pos.x, y: pos.y, z: pos.z },
            rotation: { x: rot.x, y: rot.y, z: rot.z },
          },
        };
        onUseStartRef.current?.(payload);
        onUseEndRef.current?.(payload);
      } else if (e.key === 'Escape' || e.key === 'g' || e.key === 'G') {
        setHeld(false);
        onReleaseRef.current?.({ isMine: true });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [held]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const smooth = Math.min(1, delta * 10);
    if (held) {
      camera.getWorldPosition(camPos.current);
      camera.getWorldQuaternion(camQuat.current);
      forward.current.set(0, 0, -1).applyQuaternion(camQuat.current).normalize();
      right.current.set(1, 0, 0).applyQuaternion(camQuat.current).normalize();
      up.current.set(0, 1, 0).applyQuaternion(camQuat.current).normalize();
      target.current
        .copy(camPos.current)
        .addScaledVector(forward.current, 0.95)
        .addScaledVector(right.current, -0.38)
        .addScaledVector(up.current, -0.18);
      groupRef.current.position.lerp(target.current, smooth);
    } else {
      target.current.set(transform.position.x, transform.position.y, transform.position.z);
      groupRef.current.position.lerp(target.current, smooth);
    }
  });

  return (
    <group
      ref={groupRef}
      position={[transform.position.x, transform.position.y, transform.position.z]}
      rotation={[transform.rotation.x, transform.rotation.y, transform.rotation.z]}
      scale={transform.scale ?? 1}
      onClick={(e) => {
        if (!enabled) return;
        e.stopPropagation();
        if (!held) {
          setHeld(true);
          onGrab?.({ isMine: true });
        } else {
          const pos = groupRef.current?.position ?? new THREE.Vector3();
          const rot = groupRef.current?.rotation ?? new THREE.Euler();
          const payload: BridgeGrabUseEvent = {
            hand: 'right',
            transform: {
              position: { x: pos.x, y: pos.y, z: pos.z },
              rotation: { x: rot.x, y: rot.y, z: rot.z },
            },
          };
          onUseStart?.(payload);
          onUseEnd?.(payload);
        }
      }}
    >
      {children}
    </group>
  );
}

const DEFAULT_BRIDGE: GlassInteractBridge = {
  Interactable: FallbackInteractable,
  TextInput: FallbackTextInput,
  Grabbable: FallbackGrabbable,
};

const GlassInteractBridgeContext = createContext<GlassInteractBridge>(DEFAULT_BRIDGE);

/**
 * XRift 環境では @xrift/world-components の本物の Interactable / TextInput / Grabbable を注入するプロバイダ
 */
export function GlassInteractProvider({
  bridge,
  children,
}: {
  bridge: GlassInteractBridge;
  children: React.ReactNode;
}) {
  return (
    <GlassInteractBridgeContext.Provider value={bridge}>
      {children}
    </GlassInteractBridgeContext.Provider>
  );
}

export function Interactable(props: BridgeInteractableProps) {
  const { Interactable: Impl } = useContext(GlassInteractBridgeContext);
  return <Impl {...props} />;
}

export function TextInput(props: BridgeTextInputProps) {
  const { TextInput: Impl } = useContext(GlassInteractBridgeContext);
  return <Impl {...props} />;
}

export function Grabbable(props: BridgeGrabbableProps) {
  const { Grabbable: Impl } = useContext(GlassInteractBridgeContext);
  return <Impl {...props} />;
}
