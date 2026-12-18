# @webxr-jp/bangeo-qa

XRift ワールドの中に置いて使える、空間フィードバック SDK。

WebXR セッションを終了せず、虫眼鏡ファインダーと音声入力でその場から報告できます。集まったフィードバックはワールド内に永続保存され、作者は Markdown としてそのままコピーできます。

## 導入

```bash
npm install @webxr-jp/bangeo-qa
```

```tsx
import { BangeoQAWorldWidget } from '@webxr-jp/bangeo-qa/xrift';

export function MyWorld() {
  return <BangeoQAWorldWidget position={[0, 1.3, -2.5]} worldVersion="1.0.0" />;
}
```

## 体験の流れ

1. **オーブを呼ぶ** — 入口に浮かぶオーブを押すと、プレイヤーのそばへついてきます。普段は UI もピンも非表示のため、ワールドの景観を邪魔しません。
2. **虫眼鏡で撮って話す** — 報告を開くとリアルタイム拡大レンズが現れます。対象を映してそのまま撮影し、音声入力でコメントを添えて連続投稿できます。
3. **Markdown で回収する** — 一覧パネルから座標・スクリーンショット・報告者名つきの Markdown をワンクリックでコピーできます。

## 設計

- **XRift ネイティブ**: `useWorldStorage`・`useSharedFile`・`useInstanceEvent`・`useUsers`・`useTeleport` に自動接続
- **スキーマバージョン管理**: すべての保存データにバージョンを付与し、段階的マイグレーションと未知バージョンからの書き込み保護を内蔵
- **GlassUI**: 3D UI は [WebXR-JP/interact-uikit](https://github.com/WebXR-JP/interact-uikit)（MIT）を使用

## 開発

```bash
npm install
npm run build
npm test
npm run dev:demo
```

## ライセンス

MIT
