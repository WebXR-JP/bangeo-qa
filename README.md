# bangeo-qa

XRift ワールドの中に置いて使える、空間フィードバックツール。

WebXR セッションを終了せず、虫眼鏡ファインダーと音声入力でその場から報告できます。集まったフィードバックはワールド内に永続保存され、作者は Markdown としてそのままコピーできます。

`npm install` は不要です。XRift ワールドテンプレート標準の依存パッケージだけで動作します。

## 導入（AI エージェントに貼り付けるだけ）

以下の Markdown をそのままお使いの AI コーディングエージェント（Antigravity / Claude Code / Cursor 等）に貼り付けてください。最新リリースの ZIP 取得・展開・配置・組み込み・型チェックまで自動で完了します。

````markdown
この XRift ワールドプロジェクトに `bangeo-qa` を導入してください。
`npm install` は行わず、以下の手順をすべて自動で実行してください。

### 1. 最新リリース ZIP の取得と展開
1. GitHub Releases API (`https://api.github.com/repos/WebXR-JP/bangeo-qa/releases/latest`) または `https://github.com/WebXR-JP/bangeo-qa/releases/latest` を確認し、最新の `bangeo-qa-v*.zip` のダウンロード URL を取得する。
2. その ZIP を一時ディレクトリにダウンロード・展開し、中にある `bangeo-qa/` フォルダをこのプロジェクトの `src/components/bangeo-qa/` へ配置する。
   - もし Release ZIP が取得できない環境であれば、`git clone --depth 1 https://github.com/WebXR-JP/bangeo-qa.git` して `packages/bangeo-qa/src/` の中身を `src/components/bangeo-qa/` へコピーする。
3. 一時ファイル・一時ディレクトリは削除する。

### 2. ワールドコンポーネントへの組み込み
1. このプロジェクトのワールド本体コンポーネント（例: `src/World.tsx` や `src/App.tsx` など `<Canvas>` 内）を特定する。
2. 以下をインポートし、スポーン地点から見えやすい入口付近に配置する。
   ```tsx
   import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';

   // ワールド内に配置（座標はワールドの入口に合わせて調整）
   <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />
   ```

### 3. 動作確認
1. `npx tsc --noEmit` を実行し、型エラーがないことを確認する。
2. 変更したファイルと配置した座標を簡潔に報告する。
````

## 手動で導入する場合

1. [GitHub Releases](https://github.com/WebXR-JP/bangeo-qa/releases) から最新の `bangeo-qa-v*.zip` をダウンロードして展開します。
2. 中の `bangeo-qa/` フォルダを、ワールドプロジェクトの `src/components/bangeo-qa/` へコピーします。
3. ワールド内に 1 行配置します。

```tsx
import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';

export function MyWorld() {
  return <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />;
}
```

## 使い方

1. **オーブを呼ぶ** — 入口に浮かぶオーブを押すと、プレイヤーのそばへついてきます。普段は UI もピンも非表示のため、ワールドの景観を邪魔しません。
2. **虫眼鏡で撮影＆音声入力** — 報告を開くとリアルタイム拡大レンズが現れます。ワールド本来の色味のまま対象を映して撮影し、音声入力でコメントを添えて連続投稿できます。
3. **Markdown でコピー** — 一覧パネルの `MDコピー` から、座標・スクリーンショット・報告者名つきの Markdown をそのままコピーできます。

## 設計

- **XRift ネイティブ**: `useWorldStorage`・`useSharedFile`・`useInstanceEvent`・`useUsers`・`useTeleport` に自動接続
- **スキーマバージョン管理**: すべての保存データにバージョンを付与し、段階的マイグレーションと未知バージョンからの書き込み保護を内蔵
- **GlassUI**: 3D UI は [WebXR-JP/interact-uikit](https://github.com/WebXR-JP/interact-uikit)（MIT）を使用

## ローカルデモ

```bash
git clone https://github.com/WebXR-JP/bangeo-qa.git
cd bangeo-qa
npm install
npm run dev:demo
```

## ライセンス

MIT
