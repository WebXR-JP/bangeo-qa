/**
 * @webxr-jp/bangeo-qa コアスキーマ定義
 *
 * ワールド内永続ストレージ（XRift useWorldStorage 等）に保存されるデータ構造と
 * スキーマバージョン定数を定義します。
 */

export const CURRENT_SCHEMA_VERSION = 1;
export const SDK_VERSION = '0.1.0';

export type QAStatus = 'open' | 'in_progress' | 'resolved' | 'wontfix';

export type QACategory =
  | 'bug'
  | 'visual'
  | 'collision'
  | 'performance'
  | 'suggestion'
  | 'other';

export type QASource = 'vr' | 'desktop-3d' | 'desktop-2d' | 'mobile';

export interface QAAuthor {
  id: string;
  displayName: string;
  iconUrl?: string;
  isGuest?: boolean;
}

/**
 * 3D空間上の丸印ピン（アノテーション）情報
 */
export interface SpatialAnnotation {
  /** 丸印を配置したワールド座標 [x, y, z] */
  position: [number, number, number];
  /** 配置面の法線ベクトル（存在する場合） */
  normal?: [number, number, number];
  /** 丸印リングの半径（メートル） */
  radius: number;
  /** 丸印の色（CSSカラー） */
  color: string;
  /** 報告時のカメラ位置（再現・テレポート用） */
  cameraPosition?: [number, number, number];
  /** 報告時の視線ターゲット座標 */
  cameraLookAt?: [number, number, number];
}

/**
 * 2Dスクリーンショット・画像上の丸印アノテーション（0..1 正規化座標）
 */
export interface CircleAnnotation2D {
  x: number;
  y: number;
  radius: number;
  color: string;
  label?: string;
}

/**
 * 添付ファイル（スクリーンショット・画像・音声など）
 */
export interface QAAttachment {
  id: string;
  kind: 'screenshot' | 'image' | 'audio' | 'file';
  /** XRift SharedFileInfo.publicUrl または汎用URL / DataURL */
  url: string;
  /** XRift useSharedFile で管理されるファイルID */
  sharedFileId?: string;
  fileName: string;
  mimeType: string;
  size?: number;
  /** スクリーンショット・画像上の丸印情報 */
  annotations2D?: CircleAnnotation2D[];
  /** 音声添付の再生時間（秒） */
  durationSec?: number;
}

/**
 * 音声入力の文字起こしメタデータ
 */
export interface VoiceTranscriptMeta {
  transcript: string;
  language: string;
  confidence?: number;
  /** 元の録音音声を添付した場合の QAAttachment.id */
  audioAttachmentId?: string;
}

/**
 * BBSスレッドへの返信コメント
 */
export interface QAComment {
  id: string;
  author: QAAuthor;
  body: string;
  voiceTranscript?: VoiceTranscriptMeta;
  attachments: QAAttachment[];
  createdAt: string;
  updatedAt?: string;
}

/**
 * QA報告 / BBSスレッド本体（Schema v1）
 */
export interface QAItem {
  id: string;
  schemaVersion: number;
  title: string;
  body: string;
  category: QACategory;
  status: QAStatus;
  tags: string[];
  author: QAAuthor;
  source: QASource;
  spatial?: SpatialAnnotation;
  attachments: QAAttachment[];
  voiceTranscript?: VoiceTranscriptMeta;
  comments: QAComment[];
  upvotes: string[];
  createdAt: string;
  updatedAt: string;
  /** ワールド作者が任意で指定するワールドのバージョン文字列 */
  worldVersion?: string;
  /** 前方互換用：より新しいスキーマバージョンの未知フィールドを保持 */
  _unknownFields?: Record<string, unknown>;
}

/**
 * ストレージに保存されるメタデータ（インデックス）
 */
export interface QAMetaDocument {
  bucketIds: string[];
  totalCount: number;
  updatedAt: string;
}

/**
 * ストレージに保存されるバケット（複数QAItemをまとめて1キーに格納）
 */
export interface QABucketDocument {
  bucketId: string;
  items: QAItem[];
  updatedAt: string;
}

/**
 * スキーマバージョンを包むエンベロープ
 */
export interface SchemaEnvelope<T> {
  schemaVersion: number;
  sdkVersion: string;
  migratedAt?: string;
  data: T;
}

export const QA_CATEGORY_LABELS: Record<QACategory, string> = {
  bug: '不具合',
  visual: '見た目・表示崩れ',
  collision: '当たり判定',
  performance: '重い・FPS低下',
  suggestion: '改善提案',
  other: 'その他',
};

export const QA_STATUS_LABELS: Record<QAStatus, string> = {
  open: '未対応',
  in_progress: '対応中',
  resolved: '解決済み',
  wontfix: '対応見送り',
};

export const QA_CATEGORY_COLORS: Record<QACategory, string> = {
  bug: '#ef4444',
  visual: '#f59e0b',
  collision: '#a855f7',
  performance: '#ec4899',
  suggestion: '#3b82f6',
  other: '#64748b',
};

export const QA_STATUS_COLORS: Record<QAStatus, string> = {
  open: '#ef4444',
  in_progress: '#f59e0b',
  resolved: '#22c55e',
  wontfix: '#94a3b8',
};

export function createDefaultQAItem(
  partial: Partial<QAItem> & { id: string; title: string; author: QAAuthor },
): QAItem {
  const now = new Date().toISOString();
  return {
    id: partial.id,
    schemaVersion: partial.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    title: partial.title,
    body: partial.body ?? '',
    category: partial.category ?? 'other',
    status: partial.status ?? 'open',
    tags: partial.tags ?? [],
    author: partial.author,
    source: partial.source ?? 'desktop-3d',
    spatial: partial.spatial,
    attachments: partial.attachments ?? [],
    voiceTranscript: partial.voiceTranscript,
    comments: partial.comments ?? [],
    upvotes: partial.upvotes ?? [],
    createdAt: partial.createdAt ?? now,
    updatedAt: partial.updatedAt ?? now,
    worldVersion: partial.worldVersion,
    _unknownFields: partial._unknownFields,
  };
}
