import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import {
  QA_CATEGORY_COLORS,
  QA_STATUS_COLORS,
  type QAItem,
} from '../core/schema';
import { useBangeoQA } from './BangeoQAProvider';
import { Interactable } from './glass-ui/interactBridge';
import { createHoloRingMaterial } from './glassVisuals';

export interface QAMarker3DProps {
  item: QAItem;
  index: number;
  selected: boolean;
  onSelect: (id: string) => void;
}

/**
 * 3D空間上に設置されたホログラフィック発光照準リングマーカー
 */
export function QAMarker3D({ item, index, selected, onSelect }: QAMarker3DProps) {
  const ringRef = useRef<THREE.Mesh>(null);
  const spatial = item.spatial;

  const ringColor = '#38bdf8';
  const holoMat = useMemo(() => createHoloRingMaterial(ringColor), [ringColor]);

  useEffect(() => {
    return () => holoMat.dispose();
  }, [holoMat]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    holoMat.uniforms.uTime.value = t;
    holoMat.uniforms.uIntensity.value = selected ? 1.35 : 0.95;
    if (ringRef.current) {
      const pulse = selected ? 1 + Math.sin(t * 4.5) * 0.08 : 1 + Math.sin(t * 2) * 0.03;
      ringRef.current.scale.setScalar(pulse);
    }
  });

  if (!spatial) return null;

  const statusColor = QA_STATUS_COLORS[item.status];
  const radius = Math.max(0.08, spatial.radius || 0.17);

  return (
    <group position={spatial.position} name={`bangeo-qa-marker-${item.id}`}>
      {/* 常にカメラを向くホログラフィック照準リング（XRift Interactable 対応） */}
      <Billboard>
        <Interactable
          id={`bangeo-qa-marker-ring-${item.id}`}
          onInteract={() => onSelect(item.id)}
          interactionText={`${item.author.displayName}: ${item.title.slice(0, 16)}`}
        >
          <mesh ref={ringRef} material={holoMat}>
            <planeGeometry args={[radius * 2.2, radius * 2.2]} />
          </mesh>
        </Interactable>
      </Billboard>

      {/* 常にカメラを向く番号＆報告者バッジ（XRift Interactable 対応） */}
      <Billboard position={[0, radius + 0.12, 0]}>
        <Interactable
          id={`bangeo-qa-marker-badge-${item.id}`}
          onInteract={() => onSelect(item.id)}
          interactionText={`${item.author.displayName}: ${item.title.slice(0, 16)}`}
        >
          <group>
            <mesh>
              <planeGeometry args={[selected ? 1.0 : 0.42, 0.14]} />
              <meshBasicMaterial
                color={selected ? '#0f172a' : '#1e293b'}
                transparent
                opacity={0.86}
              />
            </mesh>
            <mesh position={[selected ? -0.45 : -0.165, 0, 0.005]}>
              <circleGeometry args={[0.026, 16]} />
              <meshBasicMaterial color={statusColor} />
            </mesh>
            <Text
              position={[selected ? 0.03 : 0.025, 0, 0.01]}
              fontSize={0.044}
              color="#f8fafc"
              anchorX="center"
              anchorY="middle"
              maxWidth={selected ? 0.84 : 0.32}
            >
              {selected
                ? `${item.author.displayName}: ${item.title.slice(0, 14)}`
                : `#${index + 1} ${item.author.displayName.slice(0, 6)}`}
            </Text>
          </group>
        </Interactable>
      </Billboard>
    </group>
  );
}

/**
 * ワールド内の全 QA 空間丸印マーカーを一括描画するコンテナ
 */
export function QAMarkerList3D() {
  const { items, isQAEnabled, showMarkers, selectedItemId, setSelectedItemId } = useBangeoQA();

  if (!isQAEnabled) return null;

  const visibleItems = showMarkers
    ? items
    : items.filter((item) => item.id === selectedItemId);

  if (visibleItems.length === 0) return null;

  return (
    <group name="bangeo-qa-markers">
      {visibleItems.map((item, idx) =>
        item.spatial ? (
          <QAMarker3D
            key={item.id}
            item={item}
            index={idx}
            selected={selectedItemId === item.id}
            onSelect={setSelectedItemId}
          />
        ) : null,
      )}
    </group>
  );
}
