import React, { useEffect, useMemo } from 'react';
import { Text } from '@react-three/drei';
import { useBangeoQA } from './BangeoQAProvider';
import { GlassPlate, GlassSwitch } from './glass-ui';
import { createRoundedRectGeometry } from './glassVisuals';

export interface QAToggleDock3DProps {
  /** ワールドの入口・手すり・台座などに置くコンパクトスイッチの座標 */
  position?: [number, number, number];
  /** 回転（ラジアン） */
  rotation?: [number, number, number];
  /** スケール */
  scale?: number;
  /** XRift Interactable ID のプレフィックス */
  dockId?: string;
  /** パネル見出し */
  label?: string;
}

/**
 * ワールドの入口などに常設するコンパクトな QA モード ON/OFF ガラススイッチ盤
 *
 * 初期状態では QA ボードや 3D丸印ピンは閉じており（非表示）、
 * このスイッチを ON にしたときだけ QA ボード・ピン・報告ツールが表示されます。
 */
export function QAToggleDock3D({
  position = [0, 1.15, -2.6],
  rotation = [0, 0, 0],
  scale = 1,
  dockId = 'bangeo-qa-dock',
  label = 'フィードバック',
}: QAToggleDock3DProps) {
  const { isQAEnabled, setIsQAEnabled, setIsBoardOpen } = useBangeoQA();
  const dockBackGeo = useMemo(() => createRoundedRectGeometry(0.31, 0.19, 0.03), []);
  useEffect(() => () => dockBackGeo.dispose(), [dockBackGeo]);

  return (
    <group
      name="bangeo-qa-toggle-dock"
      position={position}
      rotation={rotation}
      scale={scale}
    >
      <GlassPlate width={0.34} height={0.22}>
        <mesh position={[0, 0, -0.012]} geometry={dockBackGeo}>
          <meshBasicMaterial color="#09101d" transparent opacity={0.8} />
        </mesh>

        <Text
          position={[0, 0.06, 0.012]}
          fontSize={0.03}
          color="#e2e8f0"
          anchorX="center"
          anchorY="middle"
        >
          {label}
        </Text>

        <GlassSwitch
          id={`${dockId}-switch`}
          position={[0, -0.02, 0.016]}
          size={0.064}
          on={isQAEnabled}
          tint="#38bdf8"
          hint="QA"
          onPress={() => {
            const next = !isQAEnabled;
            setIsQAEnabled(next);
            setIsBoardOpen(next);
          }}
        />
      </GlassPlate>
    </group>
  );
}
