import { type ThreeElements, useFrame, useThree } from '@react-three/fiber'
import { Interactable } from './interactBridge'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { type BufferGeometry, DoubleSide, type Group, type Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector2, Vector3 } from 'three'
import { playTone, pulse } from './sound'

/** 押せる場所 1 つ。geometry は PickArea の group から見た座標で、見えない（描かない）当たりの形になる */
export interface PickRegion {
  /** 場所の名前。onPick と onAim に渡る（PickArea の中で重ならない文字列） */
  key: string
  geometry: BufferGeometry
  /** 狙ったときに XRift が出す説明 */
  hint?: string
}

export interface PickAreaProps extends Omit<ThreeElements['group'], 'id'> {
  /** XRift のインタラクトの id のもと。場所ごとの id は `${id}:${key}`（ワールドの中で重ならない名前にする） */
  id: string
  regions: readonly PickRegion[]
  /**
   * 押されたとき。point は押した点（PickArea の group から見た座標）。
   * PC とスマホでは、XRift と同じ「画面の中央からのレイ」で求める。VR のコントローラーで押したときなど、求められないときは null
   */
  onPick: (key: string, point: Vector3 | null) => void
  /** 画面の中央（視線の先）が重なっている場所が変わったとき（null = どこにも重なっていない）。VR では呼ばれない */
  onAim?: (key: string | null, point: Vector3 | null) => void
  enabled?: boolean
  /** 押したときの音を鳴らすか */
  sound?: boolean
  /** 狙いを調べる距離（m）。XRift のインタラクトが届く距離に合わせる */
  reach?: number
}

/** 当たりの形を塗る材質。描かない（material.visible = false なら描画の回数にも入らない）が、レイは当たる（裏から狙っても当たる） */
const HIDDEN = new MeshBasicMaterial({ visible: false, side: DoubleSide })
const CENTRE = new Vector2(0, 0)
/** 続けて届いた「押した」を 1 回として扱う秒数 */
const DEBOUNCE = 0.14

/**
 * 形で区切った、押せる場所の集まり（地図の都道府県、絵の中の物、スライダーの溝など）。
 * 見た目は持たない。描くのは使う側で、ここは見えない当たりの形と、押したときの音と震えだけを受け持つ。
 *
 * XRift のインタラクトは「どの物が押されたか」しか教えてくれない（押した点は分からない）。そこで場所ごとに
 * Interactable を 1 つずつ置き、押された場所の名前を返す。PC とスマホでは、押した点も同じレイで求めて添える。
 *
 *   <PickArea id="map" regions={prefectures} onPick={(key, point) => choose(key, point)} onAim={setHover} />
 */
export const PickArea = ({ id, regions, onPick, onAim, enabled = true, sound = true, reach = 3.5, ...group }: PickAreaProps) => {
  const gl = useThree((three) => three.gl)
  const camera = useThree((three) => three.camera)
  const root = useRef<Group>(null)
  const meshes = useRef(new Map<string, Mesh>())
  const latest = useRef({ onPick, onAim, enabled, sound })
  latest.current = { onPick, onAim, enabled, sound }
  const tools = useMemo(() => ({ ray: new Raycaster(), point: new Vector3(), centre: new Vector3(), lastPress: -1, aimed: null as string | null }), [])

  /** 画面の中央からのレイが、どの場所のどこに当たるか（VR では求めない） */
  const cast = useCallback(
    (only?: string): { key: string; point: Vector3 } | null => {
      const area = root.current
      if (!area || gl.xr.isPresenting) return null
      tools.ray.setFromCamera(CENTRE, camera)
      tools.ray.far = reach
      tools.ray.layers.enableAll()
      let best: { key: string; distance: number; point: Vector3 } | null = null
      for (const [key, mesh] of meshes.current) {
        if (only !== undefined && key !== only) continue
        const hit = tools.ray.intersectObject(mesh, false)[0]
        if (hit && (!best || hit.distance < best.distance)) best = { key, distance: hit.distance, point: hit.point }
      }
      if (!best) return null
      area.updateWorldMatrix(true, false)
      return { key: best.key, point: area.worldToLocal(tools.point.copy(best.point)).clone() }
    },
    [gl, camera, reach, tools],
  )

  const press = useCallback(
    (key: string) => {
      const { enabled: on, sound: loud, onPick: pick } = latest.current
      const now = performance.now() / 1000
      if (!on || now - tools.lastPress < DEBOUNCE) return
      tools.lastPress = now
      // 押した場所にレイが当たっていれば、その点を添える（当たっていなければ VR のコントローラーなど）
      const hit = cast(key)
      if (loud) playTone('press')
      pulse(gl.xr.getSession())
      pick(key, hit ? hit.point : null)
    },
    [cast, gl, tools],
  )

  useFrame(() => {
    const { onAim: aim, enabled: on } = latest.current
    if (!aim) return
    let hit: { key: string; point: Vector3 } | null = null
    const area = root.current
    if (on && area) {
      area.getWorldPosition(tools.centre)
      // 遠いときは調べない（形の大きさのぶん、少しゆとりを持たせる）
      if (camera.getWorldPosition(tools.point).distanceTo(tools.centre) < reach * 2) hit = cast()
    }
    const key = hit ? hit.key : null
    if (key !== tools.aimed) {
      tools.aimed = key
      aim(key, hit ? hit.point : null)
    }
  })

  // 場所が減ったり無効になったりしたら、狙いを外す
  useEffect(() => {
    if (tools.aimed !== null && (!enabled || !regions.some((r) => r.key === tools.aimed))) {
      tools.aimed = null
      latest.current.onAim?.(null, null)
    }
  }, [regions, enabled, tools])

  return (
    <group ref={root} {...group}>
      {regions.map((region) => (
        <Interactable key={region.key} id={`${id}:${region.key}`} onInteract={() => press(region.key)} interactionText={region.hint} enabled={enabled}>
          <mesh
            geometry={region.geometry}
            material={HIDDEN}
            ref={(mesh: Mesh | null) => {
              if (mesh) meshes.current.set(region.key, mesh)
              else meshes.current.delete(region.key)
            }}
          />
        </Interactable>
      ))}
    </group>
  )
}

/**
 * 平らな長方形を、横 columns × 縦 rows のます目に分けた押せる場所（key は「列,行」、左下が 0,0）。
 * 絵や板の上の「好きなところ」を押させたいときに。中心の点は centreOf で求める。
 */
export function gridRegions(width: number, height: number, columns: number, rows: number, hint?: string): PickRegion[] {
  const out: PickRegion[] = []
  const w = width / columns
  const h = height / rows
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const geometry = new PlaneGeometry(w, h)
      geometry.translate(-width / 2 + w * (column + 0.5), -height / 2 + h * (row + 0.5), 0)
      out.push({ key: `${column},${row}`, geometry, hint })
    }
  }
  return out
}

/** gridRegions の key（「列,行」）から、そのますの中心（0〜1 の割合）を求める */
export function centreOf(key: string, columns: number, rows: number): [number, number] {
  const [column, row] = key.split(',').map(Number)
  return [(column + 0.5) / columns, (row + 0.5) / rows]
}
