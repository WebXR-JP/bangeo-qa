# bangeo-qa

XRift ワールドの中に置いて使える、空間フィードバックツールです。

WebXR セッションを終了せず、虫眼鏡ファインダーと音声入力でその場から報告できます。集まったフィードバックはワールド内に永続保存され、作者は Markdown としてそのままコピーできます。

XRift ワールドテンプレート標準の依存パッケージのみで動作します。

## 導入

お使いのコーディングエージェントに以下の手順を渡すと、そのまま導入できます。

````markdown
この XRift ワールドプロジェクトに `bangeo-qa` を導入してください。

### 1. 最新リリース ZIP の取得と配置
1. `https://api.github.com/repos/WebXR-JP/bangeo-qa/releases/latest` から最新の `bangeo-qa-v*.zip` をダウンロードします。
2. 一時ディレクトリに展開し、中の `bangeo-qa/` フォルダを `src/components/bangeo-qa/` へ配置します。
   - Release ZIP を取得できない場合は、`git clone --depth 1 https://github.com/WebXR-JP/bangeo-qa.git` で取得し、`packages/bangeo-qa/src/` を `src/components/bangeo-qa/` へコピーします。
3. 展開に使った一時ファイルは削除します。

### 2. ワールドへの組み込み
ワールド本体コンポーネント（`<Canvas>` 内）に以下を追加し、スポーン地点から見えやすい入口付近へ配置してください。

```tsx
import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';

<BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />
```
````

### 手動で導入する場合

1. [Releases](https://github.com/WebXR-JP/bangeo-qa/releases/latest) から最新の `bangeo-qa-v*.zip` をダウンロードし、中の `bangeo-qa/` フォルダを `src/components/bangeo-qa/` へ配置します。
2. ワールドのコンポーネントに 1 行追加します。

```tsx
import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';

export function MyWorld() {
  return <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />;
}
```

## 使い方

1. **オーブを掴む（Grab）** — 入口に浮かぶオーブを XRift の Grab で掴むと手元で持ち歩け、フィードバックツールが有効になります。離すと元の場所へ戻ります。
2. **`1` / `2` / `3` でモード切替 & 使う（トリガー / クリック）**
   - **`1` 撮影**: 虫眼鏡のリアルタイム拡大レンズで対象を確認しながら、トリガー／クリックで撮影します。
   - **`2` 音声**: トリガー／クリックで音声文字起こしを開始・停止し、そのまま投稿できます。
   - **`3` 一覧**: 目の前に一覧パネルを開閉し、`MDコピー` から座標・スクリーンショット・報告者名つきの Markdown をコピーできます。

## 設計

- **XRift ネイティブ**: `useWorldStorage`・`useSharedFile`・`useInstanceEvent`・`useUsers`・`useTeleport` に自動接続します。
- **スキーマバージョン管理**: すべての保存データにバージョンを付与し、段階的なマイグレーションと未知バージョンからの書き込み保護を備えています。
- **GlassUI**: 3D UI には [WebXR-JP/interact-uikit](https://github.com/WebXR-JP/interact-uikit)（MIT）を使用しています。

## ローカルデモ

```bash
git clone https://github.com/WebXR-JP/bangeo-qa.git
cd bangeo-qa
npm install
npm run dev:demo
```

## ライセンス

MIT
