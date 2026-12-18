import { type ThreeElements, useFrame } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Color, type ColorRepresentation, PlaneGeometry, ShaderMaterial, type Vector3 } from 'three'
import { GLASS_ORDER, GlassButton } from './GlassButton'
import { createCapGeometry, SHAPES } from './geometry'
import { createLabelTexture, labelKey, type LabelText } from './icons'
import { createGlassMaterials, createGlassState, createLabelMaterial } from './material'
import { PickArea, type PickRegion } from './PickArea'

export interface GlassSliderProps extends Omit<ThreeElements['group'], 'id' | 'onChange'> {
  /** XRift のインタラクトの id のもと。両端のボタンは `${id}-minus` と `${id}-plus`（ワールドの中で重ならない名前にする） */
  id: string
  /** いまの値（min〜max。min と max を省けば 0〜1） */
  value: number
  /** − ＋ や溝を押して値が変わったとき（値は step の刻みにそろえてある） */
  onChange: (value: number) => void
  /** いちばん小さい値（既定 0） */
  min?: number
  /** いちばん大きい値（既定 1） */
  max?: number
  /** 溝の長さ（m） */
  length?: number
  /** 溝の高さ（m）。− ＋ のボタンはその 1.75 倍 */
  size?: number
  label?: LabelText
  /** 下に出すラベルの横幅（m） */
  labelWidth?: number
  /** 溝にたまる光の色（値のところまで光る） */
  tint?: ColorRepresentation
  /** − ＋ で動く量（値の単位。既定は (max − min) の 10 分の 1） */
  step?: number
  /** 溝の下に打つ目盛りの間隔（値の単位。例: 0〜110 歳なら 10）。省けば打たない */
  ticks?: number
  /** 溝そのものを押して、その位置の値にできるか（既定 true）。細かい値は − ＋ で合わせる */
  pickable?: boolean
  /** 値を文字にする関数。渡すと、＋ の右に今の値を出す（例: (v) => `${v} 歳`） */
  valueLabel?: (value: number) => LabelText
  /** 値の文字の横幅（m） */
  valueWidth?: number
  /** − ＋ と溝を狙ったときに XRift が出す説明 */
  hints?: { minus?: string; plus?: string; track?: string }
  enabled?: boolean
  sound?: boolean
}

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)
/** 溝を押せる場所の数の上限（VR のコントローラーで押したときは、この粗さで値が決まる） */
const MAX_CELLS = 24

/** 溝の下の目盛り（点の列）。値のところまでの点は、溝の光の色で光る */
function createTickMaterial(tint: Color, length: number, height: number, interval: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTint: { value: tint },
      uValue: { value: 0 },
      uSize: { value: [length, height] },
      uInterval: { value: interval },
    },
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
      uniform float uValue;
      uniform vec2 uSize;
      uniform float uInterval;
      varying vec2 vUv;
      void main() {
        #include <logdepthbuf_fragment>
        // 目盛りの点: 値の割合 0〜1 の上に、uInterval ごと（両端を含む）
        float k = floor(vUv.x / uInterval + 0.5);
        float at = min(k * uInterval, 1.0);
        vec2 p = vec2((vUv.x - at) * uSize.x, (vUv.y - 0.5) * uSize.y);
        float r = uSize.y * 0.5;
        float d = length(p) - r;
        float aa = max(fwidth(d), 1e-4);
        float dot = 1.0 - smoothstep(-aa, aa, d);
        float lit = step(at, uValue + 1e-4);
        vec3 col = mix(vec3(0.75, 0.82, 0.92), uTint, lit);
        gl_FragColor = vec4(col * (0.55 + 0.45 * lit), dot * mix(0.45, 0.9, lit));
        #include <colorspace_fragment>
      }
    `,
  })
}

/** 溝の中の光（左の端から値のところまでの、丸い端の帯）。溝のガラスの裏と表のあいだに描く */
function createFillMaterial(tint: Color, length: number, height: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTint: { value: tint },
      uValue: { value: 0 },
      uSize: { value: [length, height] },
      uGlow: { value: 0 },
    },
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
      uniform float uValue;
      uniform vec2 uSize;
      uniform float uGlow;
      varying vec2 vUv;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = (vUv - 0.5) * uSize;
        float r = uSize.y * 0.5;
        float x0 = -uSize.x * 0.5 + r;
        float x1 = mix(x0, uSize.x * 0.5 - r, uValue);
        // 丸い端の帯（左の端から値のところまで）と、そのまわりのにじみ。値が 0 のときは何も光らない
        vec2 q = vec2(p.x - clamp(p.x, x0, x1), p.y);
        float d = length(q) - r * step(0.001, uValue);
        float aa = max(fwidth(d), 1e-4);
        float body = 1.0 - smoothstep(-aa, aa, d);
        float halo = exp(-max(d, 0.0) / (r * 0.9)) * (0.25 + 0.3 * uGlow) * step(0.001, uValue);
        // 帯の中は、先ほど明るい
        float lift = 0.75 + 0.25 * smoothstep(x0, x1 + 1e-4, p.x);
        vec3 col = uTint * (body * lift * (0.85 + 0.35 * uGlow) + halo);
        gl_FragColor = vec4(col, max(body * 0.82, halo * 0.7));
        #include <colorspace_fragment>
      }
    `,
  })
}

/**
 * ガラスのスライダー: 細い溝の両端に − ＋ のボタン。押すと step ずつ値が動き、溝が値のところまで光る（つまみはない）。
 * 溝そのものも押せる（押した位置の値になる。pickable）。目盛り（ticks）と、今の値の文字（valueLabel）も出せる。
 * 押すしくみは、両端のボタン（GlassButton）と溝（PickArea）の XRift の Interactable。
 * 値は使う側で持つ（自分だけの音量なら useState、全員で共有したければ useInstanceState に）。
 *
 *   const [volume, setVolume] = useState(0.6)
 *   <GlassSlider id="bgm-volume" value={volume} onChange={setVolume} label={{ ja: 'BGM の大きさ', en: 'Music volume' }} />
 *
 *   // 0〜110 の整数。10 ごとに目盛り、＋ の右に「30 歳」
 *   <GlassSlider id="age" min={0} max={110} step={1} ticks={10} value={age} onChange={setAge} length={0.5} valueLabel={(v) => `${v} 歳`} />
 */
export const GlassSlider = ({
  id,
  value,
  onChange,
  min = 0,
  max = 1,
  length = 0.2,
  size = 0.022,
  label,
  labelWidth = 0.15,
  tint = '#ffc46b',
  step: stepProp,
  ticks,
  pickable = true,
  valueLabel,
  valueWidth = 0.12,
  hints,
  enabled = true,
  sound = true,
  ...group
}: GlassSliderProps) => {
  const span = max - min || 1
  const step = stepProp ?? span / 10
  /** 値を、範囲の中の step の刻みにそろえる */
  const snap = useCallback((v: number) => {
    const n = Math.round((Math.min(Math.max(v, min), max) - min) / step)
    // 刻みの数をそろえてから戻す（0.1 × 3 が 0.30000000000000004 にならないよう、小数の桁も丸める）
    return Math.min(max, Math.max(min, Number((min + n * step).toFixed(10))))
  }, [min, max, step])
  const toUnit = (v: number) => clamp01((v - min) / span)
  const track = useMemo(() => ({ ...SHAPES.track(size), width: length }), [size, length])
  // ラベルと色は、渡された物そのものではなく中身で比べる（その場に書いた { ja, en, zh } や色でも、同じなら作り直さない）
  const labelId = labelKey(label)
  const tintId = new Color(tint).getHexString()
  const parts = useMemo(() => {
    const trackState = createGlassState(new Color('#ffffff'), track.width / 2, track.height / 2)
    trackState.uGloss.value = 0.5
    const caption = label ? createLabelTexture(label) : null
    return {
      trackGeometry: createCapGeometry(track),
      trackGlass: createGlassMaterials(trackState),
      fillPlane: new PlaneGeometry(track.width * 0.94, track.height * 0.62),
      fill: createFillMaterial(new Color(tint), track.width * 0.94, track.height * 0.62),
      ticks:
        ticks && ticks > 0 && ticks < span
          ? {
              plane: new PlaneGeometry(track.width * 0.94 - track.height * 0.62 + size * 0.24, size * 0.24),
              material: createTickMaterial(new Color(tint), track.width * 0.94 - track.height * 0.62 + size * 0.24, size * 0.24, ticks / span),
              y: -(size * 0.5 + size * 0.42),
            }
          : null,
      caption: caption && {
        texture: caption.texture,
        material: createLabelMaterial(caption.texture),
        plane: new PlaneGeometry(labelWidth, labelWidth / caption.aspect),
        y: -(size * 0.9 + (ticks ? size * 0.5 : 0) + 0.01 + labelWidth / caption.aspect / 2),
      },
    }
    // label と tint は、中身を表す labelId と tintId で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, size, tintId, labelId, labelWidth, ticks, span])

  useEffect(
    () => () => {
      parts.trackGeometry.dispose()
      parts.trackGlass.front.dispose()
      parts.trackGlass.back.dispose()
      parts.fillPlane.dispose()
      parts.fill.dispose()
      parts.ticks?.plane.dispose()
      parts.ticks?.material.dispose()
      parts.caption?.texture.dispose()
      parts.caption?.material.dispose()
      parts.caption?.plane.dispose()
    },
    [parts],
  )

  const latest = useRef({ value, onChange, toUnit })
  latest.current = { value, onChange, toUnit }
  const shown = useRef(toUnit(value))
  /** 値が変わった直後に、溝の光を少し強める */
  const flash = useRef(0)
  const last = useRef(toUnit(value))

  useFrame((_, delta) => {
    const target = latest.current.toUnit(latest.current.value)
    if (target !== last.current) {
      last.current = target
      flash.current = 1
    }
    shown.current += (target - shown.current) * (1 - Math.exp(-delta / 0.06))
    flash.current = Math.max(0, flash.current - delta / 0.5)
    parts.fill.uniforms.uValue.value = shown.current
    parts.fill.uniforms.uGlow.value = flash.current
    if (parts.ticks) parts.ticks.material.uniforms.uValue.value = shown.current
  })

  const nudge = useCallback((direction: number) => () => latest.current.onChange(snap(latest.current.value + direction * step)), [step, snap])

  // 溝を押せる場所: 光の帯の左の端（値 min）から右の端（値 max）までを、いくつかのますに分ける
  const reach = useMemo(() => {
    const fillLength = track.width * 0.94
    const r = (track.height * 0.62) / 2
    return { from: -fillLength / 2 + r, to: fillLength / 2 - r }
  }, [track])
  const cells = Math.max(2, Math.min(MAX_CELLS, Math.round(span / step) + 1))
  const regions = useMemo<PickRegion[]>(() => {
    if (!pickable) return []
    const out: PickRegion[] = []
    const w = length / cells
    for (let i = 0; i < cells; i++) {
      const geometry = new PlaneGeometry(w, size * 2.4)
      geometry.translate(-length / 2 + w * (i + 0.5), 0, 0)
      out.push({ key: String(i), geometry, hint: hints?.track })
    }
    return out
  }, [pickable, cells, length, size, hints?.track])
  useEffect(() => () => regions.forEach((r) => r.geometry.dispose()), [regions])
  const pickTrack = useCallback(
    (key: string, point: Vector3 | null) => {
      // 押した点が分かればその位置、分からなければ（VR など）ますの中ほど
      const x = point ? point.x : -length / 2 + (length / cells) * (Number(key) + 0.5)
      const unit = clamp01((x - reach.from) / (reach.to - reach.from))
      latest.current.onChange(snap(min + unit * span))
    },
    [length, cells, reach, snap, min, span],
  )

  // 今の値の文字（値が変わって、文字が変わったときだけ描き直す）
  const valueText = valueLabel ? valueLabel(snap(value)) : undefined
  const valueId = labelKey(valueText)
  const valueParts = useMemo(() => {
    if (!valueText) return null
    const made = createLabelTexture(valueText, 'left')
    return { texture: made.texture, material: createLabelMaterial(made.texture), plane: new PlaneGeometry(valueWidth, valueWidth / made.aspect) }
    // valueText は、中身を表す valueId で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueId, valueWidth])
  useEffect(
    () => () => {
      valueParts?.texture.dispose()
      valueParts?.material.dispose()
      valueParts?.plane.dispose()
    },
    [valueParts],
  )

  return (
    <group {...group}>
      <mesh geometry={parts.trackGeometry} material={parts.trackGlass.back} renderOrder={GLASS_ORDER} />
      <mesh geometry={parts.fillPlane} material={parts.fill} position-z={track.edge / 2} renderOrder={GLASS_ORDER + 1} />
      <mesh geometry={parts.trackGeometry} material={parts.trackGlass.front} renderOrder={GLASS_ORDER + 2} />
      {parts.ticks && <mesh geometry={parts.ticks.plane} material={parts.ticks.material} position={[0, parts.ticks.y, 0]} renderOrder={GLASS_ORDER + 1} />}
      {pickable && <PickArea id={`${id}-track`} regions={regions} onPick={pickTrack} enabled={enabled} sound={sound} position-z={track.edge / 2 + 0.002} />}
      <GlassButton
        id={`${id}-minus`}
        position={[-(length / 2 + size * 1.55), 0, 0.004]}
        size={size * 1.75}
        icon="minus"
        onPress={nudge(-1)}
        hint={hints?.minus}
        enabled={enabled}
        sound={sound}
      />
      <GlassButton
        id={`${id}-plus`}
        position={[length / 2 + size * 1.55, 0, 0.004]}
        size={size * 1.75}
        icon="plus"
        onPress={nudge(1)}
        hint={hints?.plus}
        enabled={enabled}
        sound={sound}
      />
      {parts.caption && <mesh geometry={parts.caption.plane} material={parts.caption.material} position={[0, parts.caption.y, 0]} renderOrder={GLASS_ORDER + 1} />}
      {valueParts && (
        <mesh geometry={valueParts.plane} material={valueParts.material} position={[length / 2 + size * 3.0 + valueWidth / 2, 0, 0]} renderOrder={GLASS_ORDER + 1} />
      )}
    </group>
  )
}
