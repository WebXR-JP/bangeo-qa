---
name: bangeo-qa
description: XRift ワールドへ空間フィードバックツール（ついてくるオーブ・虫眼鏡ファインダー・音声入力・Markdownコピー）を自動導入・カスタマイズするスキル。npm install を使わず GitHub Release の ZIP を取得・展開してプロジェクトへ組み込む際に使用します。
---

# bangeo-qa 導入スキル

XRift ワールドへ、WebXR セッションを中断せずに使える空間フィードバック機能（`BangeoQAWorldWidget`）を自動導入するための手順です。

## 前提条件

XRift ワールドテンプレート（`xrift create world`）標準のパッケージのみで動作します。`npm install` は不要です。

- `react` (>= 18), `three` (>= 0.170), `@react-three/fiber`, `@react-three/drei`, `@xrift/world-components` (>= 0.70)

## 自動導入手順

### 1. 最新リリース ZIP の取得と配置

1. `https://api.github.com/repos/WebXR-JP/bangeo-qa/releases/latest` を参照して最新の `bangeo-qa-v*.zip` の `browser_download_url` を取得する。
2. 一時フォルダへ ZIP をダウンロード・展開し、中の `bangeo-qa/` フォルダを対象ワールドの `src/components/bangeo-qa/` へコピーする。
3. 展開用の一時フォルダ・ZIP を削除する。
   - Release ZIP にアクセスできない環境の場合は、`git clone --depth 1 https://github.com/WebXR-JP/bangeo-qa.git` から `packages/bangeo-qa/src/` を `src/components/bangeo-qa/` へコピーする。

### 2. ワールドコンポーネントへの組み込み

ワールドのルートコンポーネント（例: `src/World.tsx`）に `<BangeoQAWorldWidget />` を 1 行追加する。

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

### 3. 検証

- `npx tsc --noEmit` を実行し、型エラーがないことを確認する。
- オーブの `position` はプレイヤーのスポーン地点から見えやすい入口付近に合わせる。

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
