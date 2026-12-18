# bangeo-qa

XRift ワールドの中に置いて使える、空間フィードバックツール。

WebXR セッションを終了せず、虫眼鏡ファインダーと音声入力でその場から報告できます。集まったフィードバックはワールド内に永続保存され、作者は Markdown としてそのままコピーできます。

![bangeo-qa 使い方手順](docs/how-to-use.jpg)

## 使い方

1. **オーブを呼ぶ** — 入口に浮かぶオーブを押すと、プレイヤーのそばへついてきます。普段は UI もピンも非表示のため、ワールドの景観を邪魔しません。
2. **虫眼鏡で撮影＆音声入力** — 報告を開くとリアルタイム拡大レンズが現れます。ワールド本来の色味のまま対象を映して撮影し、音声入力でコメントを添えて連続投稿できます。
3. **Markdown でコピー** — 一覧パネルの `MDコピー` から、座標・スクリーンショット・報告者名つきの Markdown をそのままコピーできます。

## 導入

`npm install` は不要です。XRift ワールドテンプレート標準の依存パッケージだけで動作します。

### 1. リリースからダウンロード

[GitHub Releases](https://github.com/WebXR-JP/bangeo-qa/releases) から最新の `bangeo-qa-v*.zip` をダウンロードし、中の `bangeo-qa` フォルダを自分のワールドの `src/components/bangeo-qa/` に配置します。

（`git clone` で取得する場合は `packages/bangeo-qa/src` を `src/components/bangeo-qa/` へコピーしてください）

### 2. ワールドへ 1 行配置

```tsx
import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';

export function MyWorld() {
  return <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />;
}
```

### AI エージェントに導入を任せる場合（コピペ用）

以下のプロンプトをそのまま AI コーディングエージェントに貼り付けて使えます（同梱の `SKILL.md` もそのまま読み込めます）。

```markdown
この XRift ワールドに bangeo-qa を導入してください。

1. https://github.com/WebXR-JP/bangeo-qa の最新リリース（または packages/bangeo-qa/src）を取得し、
   このプロジェクトの `src/components/bangeo-qa/` へ配置する（npm install は行わない）。
2. ワールドのルートコンポーネントに以下を追加する。
   ```tsx
   import { BangeoQAWorldWidget } from './components/bangeo-qa/xrift';
   <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />
   ```
3. `npx tsc --noEmit` で型エラーがないことを確認する。
```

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
