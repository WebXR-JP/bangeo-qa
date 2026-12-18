import type { ThreeElements } from '@react-three/fiber'
import { useCallback, useEffect, useMemo } from 'react'
import { Color, PlaneGeometry } from 'three'
import { GLASS_ORDER, GlassButton } from './GlassButton'
import { createCapGeometry, SHAPES } from './geometry'
import { createLabelTexture, labelKey, type LabelText } from './icons'
import { createGlassMaterials, createGlassState, createLabelMaterial } from './material'

export interface GlassStepperProps extends Omit<ThreeElements['group'], 'id' | 'onChange'> {
  /** XRift のインタラクトの id のもと。両端のボタンは `${id}-minus` と `${id}-plus`（ワールドの中で重ならない名前にする） */
  id: string
  /** いまの値 */
  value: number
  /** − ＋ を押して値が変わったとき（値は step の刻みにそろえてある） */
  onChange: (value: number) => void
  /** いちばん小さい値（既定 0） */
  min?: number
  /** いちばん大きい値（既定 99） */
  max?: number
  /** − ＋ で動く量（既定 1） */
  step?: number
  /** 値を文字にする関数。省くと数をそのまま出す（例: (v) => `${v} 人`）。文字を出さないなら null */
  format?: ((value: number) => LabelText) | null
  /** − ＋ のボタンの差し渡し（m） */
  size?: number
  /** 値の窓の横幅（m） */
  width?: number
  label?: LabelText
  /** 下に出すラベルの横幅（m） */
  labelWidth?: number
  /** − ＋ を狙ったときに XRift が出す説明 */
  hints?: { minus?: string; plus?: string }
  enabled?: boolean
  sound?: boolean
}

/**
 * ガラスの数の入れ物: − [値] ＋。人数、回数、年齢など、整数を 1 つずつ動かす値に。
 * 端の値（min・max）では、その側のボタンが押せなくなる。値は使う側で持つ。
 *
 *   <GlassStepper id="players" min={1} max={8} value={players} onChange={setPlayers} format={(v) => `${v} 人`} />
 */
export const GlassStepper = ({
  id,
  value,
  onChange,
  min = 0,
  max = 99,
  step = 1,
  format,
  size = 0.05,
  width = size * 1.9,
  label,
  labelWidth = 0.15,
  hints,
  enabled = true,
  sound = true,
  ...group
}: GlassStepperProps) => {
  const snap = useCallback((v: number) => Math.min(max, Math.max(min, Number((min + Math.round((v - min) / step) * step).toFixed(10)))), [min, max, step])
  const current = snap(value)
  const text = format === null ? undefined : format ? format(current) : String(current)
  const textId = labelKey(text)
  const labelId = labelKey(label)
  const box = useMemo(() => SHAPES.pill(size * 0.86, width), [size, width])

  const parts = useMemo(() => {
    const state = createGlassState(new Color('#ffffff'), box.width / 2, box.height / 2)
    state.uGloss.value = 0.45
    const caption = label ? createLabelTexture(label) : null
    return {
      geometry: createCapGeometry(box),
      glass: createGlassMaterials(state),
      caption: caption && {
        texture: caption.texture,
        material: createLabelMaterial(caption.texture),
        plane: new PlaneGeometry(labelWidth, labelWidth / caption.aspect),
        y: -(size / 2 + 0.014 + labelWidth / caption.aspect / 2),
      },
    }
    // label は、中身を表す labelId で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box, size, labelId, labelWidth])

  const shown = useMemo(() => {
    if (!text) return null
    const made = createLabelTexture(text)
    // 窓の中に収まる大きさ（横は窓の 9 割、縦は窓の高さの 8 割まで）
    const w = Math.min(box.width * 0.9, box.height * 0.8 * made.aspect)
    return { texture: made.texture, material: createLabelMaterial(made.texture), plane: new PlaneGeometry(w, w / made.aspect) }
    // text は、中身を表す textId で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textId, box])

  useEffect(
    () => () => {
      parts.geometry.dispose()
      parts.glass.front.dispose()
      parts.glass.back.dispose()
      parts.caption?.texture.dispose()
      parts.caption?.material.dispose()
      parts.caption?.plane.dispose()
    },
    [parts],
  )
  useEffect(
    () => () => {
      shown?.texture.dispose()
      shown?.material.dispose()
      shown?.plane.dispose()
    },
    [shown],
  )

  const reach = width / 2 + size * 0.62
  return (
    <group {...group}>
      <mesh geometry={parts.geometry} material={parts.glass.back} renderOrder={GLASS_ORDER} />
      {shown && <mesh geometry={shown.plane} material={shown.material} position-z={box.edge / 2} renderOrder={GLASS_ORDER + 1} />}
      <mesh geometry={parts.geometry} material={parts.glass.front} renderOrder={GLASS_ORDER + 2} />
      <GlassButton
        id={`${id}-minus`}
        position={[-reach, 0, 0.004]}
        size={size}
        icon="minus"
        onPress={() => onChange(snap(current - step))}
        hint={hints?.minus}
        enabled={enabled && current > min}
        sound={sound}
      />
      <GlassButton
        id={`${id}-plus`}
        position={[reach, 0, 0.004]}
        size={size}
        icon="plus"
        onPress={() => onChange(snap(current + step))}
        hint={hints?.plus}
        enabled={enabled && current < max}
        sound={sound}
      />
      {parts.caption && <mesh geometry={parts.caption.plane} material={parts.caption.material} position={[0, parts.caption.y, 0]} renderOrder={GLASS_ORDER + 1} />}
    </group>
  )
}
