import {
  CURRENT_SCHEMA_VERSION,
  type QABucketDocument,
  type QAItem,
  type QAMetaDocument,
} from './schema';
import {
  FutureSchemaError,
  createBucketSchemaRegistry,
  createMetaSchemaRegistry,
  preserveUnknownFields,
  type SchemaRegistry,
} from './migration';
import type { QAStorageAdapter } from './storage';

/**
 * XRift World Storage の 1エントリ上限 (100KB) に対して安全マージンを取ったバケット上限
 */
export const DEFAULT_MAX_BUCKET_BYTES = 75_000;
/**
 * XRift World Storage の共有KV上限 (256キー) に対してメタデータ分を除いた最大バケット数
 */
export const DEFAULT_MAX_BUCKETS = 200;

export interface QARepositoryOptions {
  /** KVキーのプレフィックス。XRiftのキー規約 /^[A-Za-z0-9_.\-:]{1,128}$/ に準拠 */
  namespace?: string;
  /** 1バケットあたりの最大JSONバイト数（デフォルト: 75,000） */
  maxBucketBytes?: number;
  /** 最大バケット数（デフォルト: 200） */
  maxBuckets?: number;
  /** カスタムメタデータスキーマレジストリ */
  metaRegistry?: SchemaRegistry<QAMetaDocument>;
  /** カスタムバケットスキーマレジストリ */
  bucketRegistry?: SchemaRegistry<QABucketDocument>;
}

export interface RepositoryLoadState {
  items: QAItem[];
  meta: QAMetaDocument;
  /** ストレージ内に未知の新スキーマバージョンが存在する場合 true */
  readOnlyDueToFutureSchema: boolean;
  detectedMaxSchemaVersion: number;
  appliedMigrations: string[];
}

const KEY_PATTERN = /^[A-Za-z0-9_.\-:]{1,128}$/;

function estimateByteLength(value: unknown): number {
  const json = JSON.stringify(value);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).byteLength;
  }
  return json.length * 2;
}

/**
 * バケット分割 + スキーマバージョン管理付き QA リポジトリ
 */
export class QARepository {
  private readonly storage: QAStorageAdapter;
  private readonly namespace: string;
  private readonly maxBucketBytes: number;
  private readonly maxBuckets: number;
  private readonly metaRegistry: SchemaRegistry<QAMetaDocument>;
  private readonly bucketRegistry: SchemaRegistry<QABucketDocument>;

  constructor(storage: QAStorageAdapter, options: QARepositoryOptions = {}) {
    const ns = options.namespace ?? 'bangeo-qa';
    if (!KEY_PATTERN.test(`${ns}:meta`)) {
      throw new Error(
        `Invalid namespace "${ns}". Keys must match ${KEY_PATTERN.toString()}`,
      );
    }
    this.storage = storage;
    this.namespace = ns;
    this.maxBucketBytes = options.maxBucketBytes ?? DEFAULT_MAX_BUCKET_BYTES;
    this.maxBuckets = options.maxBuckets ?? DEFAULT_MAX_BUCKETS;
    this.metaRegistry = options.metaRegistry ?? createMetaSchemaRegistry();
    this.bucketRegistry = options.bucketRegistry ?? createBucketSchemaRegistry();
  }

  private get metaKey(): string {
    return `${this.namespace}:meta`;
  }

  private bucketKey(bucketId: string): string {
    return `${this.namespace}:b:${bucketId}`;
  }

  /**
   * すべてのバケットを読み込み、必要ならマイグレーションを適用して全 QAItem を返します
   */
  async loadAll(): Promise<RepositoryLoadState> {
    const rawMeta = await this.storage.get(this.metaKey);
    const appliedMigrations: string[] = [];
    let readOnlyDueToFutureSchema = false;
    let detectedMaxSchemaVersion = CURRENT_SCHEMA_VERSION;

    let meta: QAMetaDocument = {
      bucketIds: [],
      totalCount: 0,
      updatedAt: new Date().toISOString(),
    };

    if (rawMeta !== undefined) {
      const metaRes = this.metaRegistry.unwrapAndMigrate(rawMeta);
      detectedMaxSchemaVersion = Math.max(detectedMaxSchemaVersion, metaRes.originalVersion);
      if (metaRes.status === 'future_version') {
        readOnlyDueToFutureSchema = true;
      }
      if (metaRes.appliedSteps.length > 0) {
        appliedMigrations.push(...metaRes.appliedSteps);
      }
      if (metaRes.data) {
        meta = metaRes.data;
      }
    }

    const items: QAItem[] = [];
    for (const bucketId of meta.bucketIds) {
      const rawBucket = await this.storage.get(this.bucketKey(bucketId));
      if (rawBucket === undefined) continue;
      const bucketRes = this.bucketRegistry.unwrapAndMigrate(rawBucket);
      detectedMaxSchemaVersion = Math.max(detectedMaxSchemaVersion, bucketRes.originalVersion);
      if (bucketRes.status === 'future_version') {
        readOnlyDueToFutureSchema = true;
      }
      if (bucketRes.appliedSteps.length > 0) {
        appliedMigrations.push(...bucketRes.appliedSteps);
      }
      if (bucketRes.data && Array.isArray(bucketRes.data.items)) {
        for (const item of bucketRes.data.items) {
          if (bucketRes.status === 'future_version') {
            items.push(preserveUnknownFields(item as unknown as Record<string, unknown>));
          } else {
            items.push(item);
          }
        }
      }
    }

    // 作成日時の降順（新しいものが先頭）でソート
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      items,
      meta,
      readOnlyDueToFutureSchema,
      detectedMaxSchemaVersion,
      appliedMigrations,
    };
  }

  /**
   * QAItem 配列を 100KB 上限に収まるよう自動でバケット分割して保存します。
   * 未知の新しいスキーマバージョンが保存されている場合は FutureSchemaError を投げて保護します。
   */
  async saveAll(items: QAItem[]): Promise<QAMetaDocument> {
    const existing = await this.loadAll();
    if (existing.readOnlyDueToFutureSchema) {
      throw new FutureSchemaError(existing.detectedMaxSchemaVersion, CURRENT_SCHEMA_VERSION);
    }

    const now = new Date().toISOString();
    const buckets: QABucketDocument[] = [];
    let currentItems: QAItem[] = [];
    let currentBucketIndex = 0;

    const flushBucket = () => {
      if (currentItems.length === 0) return;
      buckets.push({
        bucketId: String(currentBucketIndex),
        items: currentItems,
        updatedAt: now,
      });
      currentBucketIndex += 1;
      currentItems = [];
    };

    for (const item of items) {
      const normalizedItem: QAItem = {
        ...item,
        schemaVersion: CURRENT_SCHEMA_VERSION,
      };
      const candidateDoc: QABucketDocument = {
        bucketId: String(currentBucketIndex),
        items: [...currentItems, normalizedItem],
        updatedAt: now,
      };
      const candidateEnvelope = this.bucketRegistry.wrap(candidateDoc);
      const size = estimateByteLength(candidateEnvelope);

      if (size > this.maxBucketBytes && currentItems.length > 0) {
        flushBucket();
        currentItems = [normalizedItem];
      } else {
        currentItems.push(normalizedItem);
      }
    }
    flushBucket();

    if (buckets.length > this.maxBuckets) {
      throw new Error(
        `QAデータ量がバケット上限 (${this.maxBuckets}) を超過しました。古い解決済みアイテムを削除してください。`,
      );
    }

    // 新しいバケットを書き込み
    const nextBucketIds: string[] = [];
    for (const bucket of buckets) {
      nextBucketIds.push(bucket.bucketId);
      const envelope = this.bucketRegistry.wrap(bucket);
      await this.storage.set(this.bucketKey(bucket.bucketId), envelope);
    }

    // 使われなくなった旧バケットを削除
    const nextSet = new Set(nextBucketIds);
    for (const oldId of existing.meta.bucketIds) {
      if (!nextSet.has(oldId)) {
        await this.storage.delete(this.bucketKey(oldId));
      }
    }

    const nextMeta: QAMetaDocument = {
      bucketIds: nextBucketIds,
      totalCount: items.length,
      updatedAt: now,
    };
    await this.storage.set(this.metaKey, this.metaRegistry.wrap(nextMeta));
    return nextMeta;
  }
}
