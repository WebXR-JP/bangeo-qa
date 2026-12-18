import type { ThreeElements } from '@react-three/fiber'
import { TextInput } from './interactBridge'
import { useEffect, useMemo } from 'react'
import { Color, type ColorRepresentation, PlaneGeometry, ShaderMaterial, Vector4 } from 'three'
import { GLASS_ORDER } from './GlassButton'
import { useFeel } from './feel'
import { type CapShape, createCapGeometry } from './geometry'
import { createLabelTexture, labelKey, type LabelText } from './icons'
import { createGlassMaterials, createGlassState, createLabelMaterial, type GlassState } from './material'

export interface GlassFieldProps extends Omit<ThreeElements['group'], 'id' | 'onSubmit'> {
  /** XRift の TextInput の id（ワールドの中で重ならない名前にする） */
  id: string
  /** いまの文字（入れた値） */
  value: string
  /** 入力が終わったとき（XRift の入力の画面で決めた文字） */
  onSubmit: (value: string) => void
  /** まだ何も入れていないときに薄く出す例 */
  placeholder?: string
  maxLength?: number
  /** 欄の横幅と高さ（m） */
  width?: number
  height?: number
  /** 狙ったときと、入れたあとの下線の色 */
  tint?: ColorRepresentation
  /** 欄の中に文字を描くか（既定 true）。ワールド側で自前の文字を重ねるときは false */
  showText?: boolean
  label?: LabelText
  /** 下に出すラベルの横幅（m） */
  labelWidth?: number
  /** 狙ったときに XRift が出す説明 */
  hint?: string
  enabled?: boolean
  /** 狙ったときの音を鳴らすか */
  sound?: boolean
}

/** 欄の形: ほとんど平らな、角の丸いガラス（ボタンのようには膨らませない） */
const fieldShape = (width: number, height: number): CapShape => ({ width, height, radius: height * 0.32, edge: height * 0.05, bulge: height * 0.03, back: height * 0.02, roundness: 4 })

/** 欄の中: ごく薄い曇りと、下の線（狙われると明るく、入れたあとは色がつく） */
function createWellMaterial(state: GlassState, width: number, height: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...state, uSize: { value: [width, height] } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uTint;
      uniform vec4 uState;
      uniform vec2 uSize;
      varying vec2 vUv;
      void main() {
        #include <logdepthbuf_fragment>
        float filled = uState.x;
        float aimed = uState.y;
        vec2 p = (vUv - 0.5) * uSize;
        // 角の丸い四角の中
        float r = uSize.y * 0.3;
        vec2 q = abs(p) - (uSize * 0.5 - r);
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        float aa = max(fwidth(d), 1e-4);
        float inside = 1.0 - smoothstep(-aa, aa, d);
        // 下の線: 欄の下から 2 割の高さに、端を少しあけて
        float lineY = -uSize.y * 0.5 + uSize.y * 0.2;
        float half = uSize.x * 0.5 - uSize.y * 0.35;
        float across = abs(p.y - lineY);
        float w = uSize.y * (0.012 + 0.01 * aimed);
        float line = (1.0 - smoothstep(w, w + aa * 1.5, across)) * (1.0 - smoothstep(half - aa, half + aa, abs(p.x)));
        vec3 lineCol = mix(vec3(0.82, 0.88, 0.96), uTint, clamp(filled + aimed, 0.0, 1.0));
        vec3 col = vec3(0.9, 0.94, 1.0) * (0.05 + 0.05 * aimed) * inside + lineCol * line * (0.45 + 0.45 * aimed + 0.2 * filled);
        gl_FragColor = vec4(col, max(inside * (0.06 + 0.05 * aimed), line * (0.5 + 0.4 * aimed)));
        #include <colorspace_fragment>
      }
    `,
  })
}

/**
 * ガラスの入力の欄。押すと XRift の文字入力の画面が開く（XRift の TextInput を包んだもの）。
 * 狙うと縁と下の線が明るくなり、入れたあとは下の線に色がつく。
 * 欄の中の文字（入れた値か、薄い例）は、この部品が描く。ワールドの書体で描きたいときは showText={false} にして、上に重ねる。
 *
 *   const [name, setName] = useState('')
 *   <GlassField id="name" value={name} onSubmit={setName} placeholder="なまえ" hint="名前を入れる" />
 */
export const GlassField = ({
  id,
  value,
  onSubmit,
  placeholder,
  maxLength,
  width = 0.32,
  height = 0.07,
  tint = '#7fc4ff',
  showText = true,
  label,
  labelWidth = 0.17,
  hint,
  enabled = true,
  sound = true,
  ...group
}: GlassFieldProps) => {
  const shape = useMemo(() => fieldShape(width, height), [width, height])
  // 押す処理は TextInput が持つので、ここでは狙いと見た目だけを使う（press は呼ばない）
  const { state, moving } = useFeel({ on: value !== '', tint, halfWidth: width / 2, halfHeight: height / 2, travel: 0, enabled, sound })
  const labelId = labelKey(label)

  const parts = useMemo(() => {
    const glass = createGlassMaterials(state)
    const caption = label ? createLabelTexture(label) : null
    return {
      geometry: createCapGeometry(shape),
      glass,
      well: createWellMaterial(state, width, height),
      wellPlane: new PlaneGeometry(width, height),
      caption: caption && {
        texture: caption.texture,
        material: createLabelMaterial(caption.texture),
        plane: new PlaneGeometry(labelWidth, labelWidth / caption.aspect),
        y: -(height / 2 + 0.014 + labelWidth / caption.aspect / 2),
      },
    }
    // label は、中身を表す labelId で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, state, width, height, labelId, labelWidth])

  // 欄の中の文字。入れた値は明るく、例は薄く
  const shownText = showText ? value || placeholder || '' : ''
  const text = useMemo(() => {
    if (!shownText) return null
    const made = createLabelTexture(shownText, 'left')
    const h = height * 0.62
    const dim = createGlassState(new Color('#ffffff'), 1, 1)
    dim.uState.value = new Vector4(value ? 1 : 0, 0, 0, 9)
    return { texture: made.texture, material: createLabelMaterial(made.texture, dim), plane: new PlaneGeometry(h * made.aspect, h), w: h * made.aspect }
  }, [shownText, value, height])

  useEffect(
    () => () => {
      parts.geometry.dispose()
      parts.glass.front.dispose()
      parts.glass.back.dispose()
      parts.well.dispose()
      parts.wellPlane.dispose()
      parts.caption?.texture.dispose()
      parts.caption?.material.dispose()
      parts.caption?.plane.dispose()
    },
    [parts],
  )
  useEffect(
    () => () => {
      text?.texture.dispose()
      text?.material.dispose()
      text?.plane.dispose()
    },
    [text],
  )

  return (
    <group {...group}>
      <group ref={moving}>
        <mesh geometry={parts.geometry} material={parts.glass.back} renderOrder={GLASS_ORDER} />
        <mesh geometry={parts.wellPlane} material={parts.well} position-z={shape.edge / 2} renderOrder={GLASS_ORDER + 1} />
        {text && (
          <mesh geometry={text.plane} material={text.material} position={[-width / 2 + height * 0.3 + text.w / 2 - text.w * (20 / 512), height * 0.06, shape.edge / 2 + 0.001]} renderOrder={GLASS_ORDER + 1} />
        )}
        <TextInput id={id} value={value} onSubmit={onSubmit} placeholder={placeholder} maxLength={maxLength} interactionText={hint} disabled={!enabled}>
          <mesh geometry={parts.geometry} material={parts.glass.front} renderOrder={GLASS_ORDER + 2} />
        </TextInput>
      </group>
      {parts.caption && <mesh geometry={parts.caption.plane} material={parts.caption.material} position={[0, parts.caption.y, 0]} renderOrder={GLASS_ORDER + 1} />}
    </group>
  )
}
