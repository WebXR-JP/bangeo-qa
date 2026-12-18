# `@webxr-jp/bangeo-qa`

**XRift (WebXR) ワールド内 & デスクトップWebサイト両対応のオープンQA・フィードバックBBS SDK**

ワールドに訪れたユーザーが気づいた不具合・改善点を、**WebXRセッションを終了せずに「3D空間の丸印ピン + 自動スクリーンショット合成 + 音声文字起こし」** でその場から報告でき、オープンなBBS / フォーラムとして共有・返信・管理できるSDKです。

## 主な特徴

- **3D UI に [WebXR-JP/interact-uikit](https://github.com/WebXR-JP/interact-uikit)（GlassUI, MIT）を採用**
  - `GlassPlate`, `GlassButton`, `GlassSwitch`, `GlassStepper`, `GlassField` により、透明感のあるガラス製パネルと押し込みアニメーション・波紋・効果音・ハプティクス振動付きの高品質な操作感を実現
  - XRift 本番環境では公式 `Interactable` / `TextInput` に自動接続し、非XRiftローカルデモ環境でもフォールバック動作に対応
- **XRift 公式フックへ1行で自動連携** (`@xrift/world-components`)
  - **`useWorldStorage().shared`**: ワールド単位のKV永続化（100KB/エントリ・256キー上限に収まるよう自動でバケット分割）
  - **`useSharedFile()`**: 自動撮影した丸印付きスクリーンショットや録音音声をそのままアップロード＆ロック保護
  - **`useInstanceEvent()`**: 同じインスタンス内の参加者全員へ新規投稿・返信をリアルタイム同期
  - **`useUsers()` / `useTeleport()`**: 投稿者情報の自動取得＆報告された3D丸印の位置へワンクリック移動
- **WebXRセッション中でも快適な報告UX（VRを切らない）**
  - **3D空間丸印ピン**: 視線/レイの先に丸印リングを設置
  - **オフスクリーン自動スクショ合成**: 専用 `WebGLRenderTarget` でVRセッションを切らずに撮影し、3D丸印を2D投影して赤い丸印付きPNGを自動生成＆アップロード
  - **音声文字起こし（Web Speech API）＋任意音声録音（MediaRecorder）**: 文字入力が難しいVR内でも声だけで報告・返信
- **スキーマバージョン管理 & 前方互換保護**
  - すべての保存データに `schemaVersion` と `sdkVersion` を付与
  - 旧バージョンからの段階的マイグレーションパイプライン (`SchemaRegistry`)
  - 未知の新スキーマバージョンを検出した場合は閲覧専用モードへ自動フォールバックし、データ破壊を防止 (`FutureSchemaError`)
- **作者向け Markdown コピー & JSON 出力**
  - 3D一覧ボードからワンクリックでフィードバック一覧を Markdown としてクリップボードへコピー（GitHub Issue や AIエージェントへそのまま貼付可能）
  - スキーマバージョン付き JSON エクスポート機能

---

## XRift ワールドへの導入方法（最短1行）

```bash
npm install @webxr-jp/bangeo-qa
```

XRift ワールドコンポーネント内に `<BangeoQAWorldWidget />` を配置するだけで導入完了です。

```tsx
import { BangeoQAWorldWidget } from '@webxr-jp/bangeo-qa/xrift';

export function MyWorld() {
  return (
    <>
      {/* 自分のワールドの3Dコンテンツ */}
      {/* ワールド入口に光るガラスの「QAの玉」が浮かび、押すとプレイヤーについてきます */}
      <BangeoQAWorldWidget
        position={[0, 1.3, -2.5]}
        worldVersion="1.0.0"
        voiceLang="ja-JP"
        recordAudio={true}
      />
    </>
  );
}
```

## デスクトップWebサイトへの埋め込み

```tsx
import { BangeoQAProvider, QABoard2D } from '@webxr-jp/bangeo-qa';

export function FeedbackPage() {
  return (
    <BangeoQAProvider namespace="my-world-qa" worldVersion="1.0.0">
      <QABoard2D title="ワールド フィードバック BBS" feedLink="https://example.com/world" />
    </BangeoQAProvider>
  );
}
```

## スキーマバージョン管理（将来のスキーマ変更への備え）

`packages/bangeo-qa/src/core/migration.ts` の `SchemaRegistry` により、将来のスキーマ拡張時も既存ワールドの永続データを壊さず移行できます。

```ts
import { SchemaRegistry } from '@webxr-jp/bangeo-qa/core';

const registry = new SchemaRegistry(2);
registry.register({
  fromVersion: 1,
  toVersion: 2,
  description: 'priority フィールドを追加',
  migrate: (data) => ({ ...data, priority: 'normal' }),
});
```

## ローカル開発・デモの起動

```bash
# 依存関係のインストール
npm install

# SDK のビルド
npm run build

# ユニットテストの実行
npm test

# ローカルデモ（3D ワールドビュー & デスクトップ 2D BBS 切替）を起動
npm run dev:demo
```

## ディレクトリ構成

- `packages/bangeo-qa/src/core/` — スキーマ定義・マイグレーション・バケット分割リポジトリ・クライアント・音声文字起こしフック
- `packages/bangeo-qa/src/xrift/` — XRift アダプタ・WebXRオフスクリーン撮影・3D丸印マーカー・3D BBSボード・`<BangeoQAWorldWidget />`
- `packages/bangeo-qa/src/desktop/` — デスクトップ2D BBS UI・画像上丸印アノテーションエディタ
- `examples/demo/` — Vite + React Three Fiber ローカル検証用デモ
