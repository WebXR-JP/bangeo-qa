import React from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';
import {
  BangeoQAProvider,
  QABoard3D,
  QACaptureTool,
  QAMarkerList3D,
  QAOrb3D,
} from '@webxr-jp/bangeo-qa';

function DemoWorldObjects() {
  return (
    <group>
      <mesh position={[-2.2, 0.75, -1.5]} castShadow>
        <boxGeometry args={[1.2, 1.5, 1.2]} />
        <meshStandardMaterial color="#3b82f6" />
      </mesh>
      <mesh position={[2.4, 0.9, -1.8]} castShadow>
        <sphereGeometry args={[0.9, 32, 32]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.5, -0.5]} castShadow>
        <cylinderGeometry args={[0.4, 0.4, 1, 24]} />
        <meshStandardMaterial color="#10b981" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
      <Grid args={[20, 20]} position={[0, 0.01, 0]} cellColor="#334155" sectionColor="#475569" />
    </group>
  );
}

export function App() {
  return (
    <BangeoQAProvider
      namespace="bangeo-qa-demo"
      worldVersion="0.1.0-demo"
      currentUser={{ id: 'demo-user', displayName: 'デモテスター' }}
    >
      <div style={{ width: '100vw', height: '100vh', overflow: 'hidden' }}>
        <Canvas camera={{ position: [0, 1.85, 3.8], fov: 55 }} shadows>
          <color attach="background" args={['#0b1120']} />
          <ambientLight intensity={0.65} />
          <directionalLight position={[5, 8, 5]} intensity={1.1} castShadow />
          <OrbitControls makeDefault target={[0, 1.3, -1.8]} />
          <DemoWorldObjects />
          <QAOrb3D homePosition={[0, 1.35, -1.8]} />
          <QABoard3D position={[0, 1.85, -3.4]} title="フィードバック" />
          <QAMarkerList3D />
          <QACaptureTool />
        </Canvas>
      </div>
    </BangeoQAProvider>
  );
}
