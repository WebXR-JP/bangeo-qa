import * as THREE from 'three';

/**
 * GlassPlate の角丸にぴったり内接する角丸長方形ジオメトリを生成します
 * （四角い裏打ちメッシュが GlassPlate の角からはみ出すのを防止）
 */
export function createRoundedRectGeometry(
  width: number,
  height: number,
  radius?: number,
  segments = 16,
): THREE.ShapeGeometry {
  const r = Math.min(radius ?? Math.min(width, height) * 0.14, width * 0.45, height * 0.45);
  const hw = width / 2;
  const hh = height / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  return new THREE.ShapeGeometry(shape, segments);
}

/**
 * ホログラフィックな発光照準リングのカスタムシェーダーマテリアル
 * （ベタ塗りの赤いトーラスの代わりに、繊細な発光アーク・破線・内光グローを描画）
 */
export function createHoloRingMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float angle = atan(p.y, p.x);

        // メインの極細発光リング (r = 0.78)
        float mainRing = exp(-pow((r - 0.78) * 26.0, 2.0));

        // 回転する外周アークセグメント (r = 0.90)
        float seg = smoothstep(0.15, 0.45, sin(angle * 4.0 + uTime * 2.2));
        float outerArc = exp(-pow((r - 0.90) * 34.0, 2.0)) * seg * 0.85;

        // 逆回転する内周の破線リング (r = 0.64)
        float dash = smoothstep(0.0, 0.35, sin(angle * 12.0 - uTime * 1.8));
        float innerDash = exp(-pow((r - 0.64) * 38.0, 2.0)) * dash * 0.45;

        // 4方向の繊細な照準ティック
        float crossAxis = max(
          smoothstep(0.035, 0.008, abs(p.x)) * smoothstep(0.62, 0.72, r) * smoothstep(0.95, 0.85, r),
          smoothstep(0.035, 0.008, abs(p.y)) * smoothstep(0.62, 0.72, r) * smoothstep(0.95, 0.85, r)
        ) * 0.9;

        // 淡い内光グラデーション
        float softGlow = smoothstep(0.84, 0.55, r) * smoothstep(0.15, 0.78, r) * 0.14;

        // 中央の極小ターゲットドット
        float centerDot = smoothstep(0.055, 0.015, r) * 0.9;

        float alpha = clamp((mainRing + outerArc + innerDash + crossAxis + softGlow + centerDot) * uIntensity, 0.0, 1.0);
        if (alpha < 0.01) discard;

        // 中心リングの芯を少し白く飛ばしてホログラム発光感を出す
        vec3 col = mix(uColor, vec3(1.0), clamp(mainRing * 0.55 + centerDot * 0.7, 0.0, 0.8));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 螺旋丸（らせんがん）風の渦巻くエネルギー球体シェーダーマテリアル
 */
export function createRasenganShellMaterial(
  coreColor: string,
  swirlColor: string,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uSwirlColor: { value: new THREE.Color(swirlColor) },
      uEnergy: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uSwirlColor;
      uniform float uEnergy;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      // 軽量3Dハッシュノイズで渦のゆらぎを生成
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      void main() {
        float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.2);

        // 2方向の螺旋（スワール）流線
        float theta1 = atan(vLocalPos.z, vLocalPos.x);
        float phi1 = acos(clamp(vLocalPos.y, -1.0, 1.0));
        float swirl1 = sin(theta1 * 5.0 + phi1 * 9.0 - uTime * 5.5 + noise(vLocalPos * 4.0 + uTime) * 3.0);

        float theta2 = atan(vLocalPos.y, vLocalPos.z);
        float phi2 = acos(clamp(vLocalPos.x, -1.0, 1.0));
        float swirl2 = sin(theta2 * 4.0 - phi2 * 8.0 + uTime * 4.8 + noise(vLocalPos * 5.0 - uTime * 1.2) * 2.5);

        float streaks = pow(max(0.0, swirl1 * 0.5 + 0.5), 3.0) * 0.75
                      + pow(max(0.0, swirl2 * 0.5 + 0.5), 3.5) * 0.65;

        // 中心コアの白い輝き + 渦流線 + 縁のフレネル光
        float centerCore = pow(ndotv, 3.2) * 0.85;
        float glow = (centerCore + streaks * (0.45 + fresnel * 0.8) + fresnel * 0.9) * uEnergy;

        vec3 col = mix(uSwirlColor, uCoreColor, clamp(centerCore + streaks * 0.45, 0.0, 1.0));
        col = mix(col, vec3(1.0), clamp(pow(ndotv, 5.0) * 0.8 + streaks * 0.25, 0.0, 0.9));

        float alpha = clamp(glow * 0.78, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
