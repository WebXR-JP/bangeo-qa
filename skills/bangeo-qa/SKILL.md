---
name: bangeo-qa
description: XRift ワールドへ空間フィードバックツール（ついてくるオーブ・虫眼鏡ファインダー・音声入力・Markdownコピー）を導入・カスタマイズするスキル。npm install を使わずソースをワールドプロジェクトへ直接コピーして組み込む際に使用します。
---

# bangeo-qa 導入スキル

XRift ワールドへ、WebXR セッションを中断せずに使える空間フィードバック機能（`BangeoQAWorldWidget`）を導入するための手順です。

## 前提条件

XRift ワールドテンプレート（`xrift create world`）に標準で含まれているパッケージのみで動作します。追加の npm パッケージインストールは不要です。

- `react` (>= 18)
- `three` (>= 0.170)
- `@react-three/fiber`
- `@react-three/drei`
- `@xrift/world-components` (>= 0.70)

## 導入手順

### 1. ソースコードをワールドプロジェクトへコピー

このリポジトリ（`https://github.com/WebXR-JP/bangeo-qa`）の `packages/bangeo-qa/src` フォルダを、対象ワールドプロジェクトの `src/components/bangeo-qa/` へコピーします。

```bash
git clone --depth 1 https://github.com/WebXR-JP/bangeo-qa.git /tmp/bangeo-qa
cp -r /tmp/bangeo-qa/packages/bangeo-qa/src ./src/components/bangeo-qa
```

Windows (PowerShell) の場合:

```powershell
git clone --depth 1 https://github.com/WebXR-JP/bangeo-qa.git "$env:TEMP\bangeo-qa"
Copy-Item -Recurse -Force "$env:TEMP\bangeo-qa\packages\bangeo-qa\src" ".\src\components\bangeo-qa"
```

### 2. ワールドコンポーネントへ 1 行配置

ワールドのルートコンポーネント（例: `src/World.tsx`）に `<BangeoQAWorldWidget />` を追加します。

```tsx
import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';

export function World() {
  return (
    <>
      {/* 既存のワールドコンテンツ */}
      <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />
    </>
  );
}
```

### 3. 確認事項

- `position` はプレイヤーのスポーン地点から見えやすい入口付近に配置する（オーブを押すとプレイヤーへ追従するため、1箇所で十分）。
- 同一ワールド内で複数のフィードバック領域を分けたい場合は、`namespace` に別の文字列を指定する（例: `namespace="bangeo-qa-area2"`）。
- `worldVersion` にワールドのバージョンを入れておくと、どのバージョンへの報告か Markdown 出力時に自動記録される。
- `npx tsc --noEmit` で型エラーがないことを確認する。

## 主要 Props

| Prop | 型 | 既定値 | 説明 |
| --- | --- | --- | --- |
| `position` | `[number, number, number]` | `[0, 1.3, -2.5]` | オーブの初期配置座標 |
| `worldVersion` | `string` | `undefined` | 報告に付与するワールドバージョン |
| `namespace` | `string` | `'bangeo-qa'` | XRift World Storage のキー空間 |
| `voiceLang` | `string` | `'ja-JP'` | 音声文字起こしの言語 |
| `recordAudio` | `boolean` | `true` | 文字起こしと同時に音声ファイルも保存 |
| `defaultEnabled` | `boolean` | `false` | 初期状態で展開しておくか |
| `lockUploadedFiles` | `boolean` | `true` | アップロードした画像を削除保護ロックするか |

## スキーマバージョン管理

データ構造を拡張したい場合は `src/components/bangeo-qa/core/schema.ts` の `CURRENT_SCHEMA_VERSION` を上げ、`core/migration.ts` の `SchemaRegistry` にマイグレーション関数を登録します。未知の新バージョンがストレージに存在する場合は自動で閲覧専用モードになり、データ破壊を防ぎます。
