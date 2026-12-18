import {
  CURRENT_SCHEMA_VERSION,
  SDK_VERSION,
  type QAItem,
  type QABucketDocument,
  type QAMetaDocument,
  type SchemaEnvelope,
} from './schema';

export interface SchemaMigration<TInput = Record<string, unknown>, TOutput = Record<string, unknown>> {
  /** 変換元のスキーマバージョン */
  fromVersion: number;
  /** 変換先のスキーマバージョン */
  toVersion: number;
  /** マイグレーションの説明 */
  description: string;
  /** 純粋関数によるデータ変換 */
  migrate: (data: TInput) => TOutput;
}

export type MigrationStatus = 'current' | 'migrated' | 'future_version' | 'invalid';

export interface MigrationResult<T> {
  status: MigrationStatus;
  originalVersion: number;
  currentVersion: number;
  appliedSteps: string[];
  data: T | null;
  /** 未知の新バージョンを検出した場合、書き込み保護を促すフラグ */
  readOnlyRecommended: boolean;
  error?: string;
}

/**
 * 書き込み時に、より新しいスキーマバージョンのデータを誤って上書きしないためのエラー
 */
export class FutureSchemaError extends Error {
  readonly code = 'FUTURE_SCHEMA_VERSION';
  readonly storedVersion: number;
  readonly supportedVersion: number;

  constructor(storedVersion: number, supportedVersion: number) {
    super(
      `ストレージには新しいスキーマバージョン (v${storedVersion}) のデータが保存されています。` +
        `現在のSDK (v${supportedVersion}) からの上書きはデータ損失防止のためブロックされました。` +
        `@webxr-jp/bangeo-qa をアップデートしてください。`,
    );
    this.name = 'FutureSchemaError';
    this.storedVersion = storedVersion;
    this.supportedVersion = supportedVersion;
  }
}

const KNOWN_QA_ITEM_KEYS = new Set<string>([
  'id',
  'schemaVersion',
  'title',
  'body',
  'category',
  'status',
  'tags',
  'author',
  'source',
  'spatial',
  'attachments',
  'voiceTranscript',
  'comments',
  'upvotes',
  'createdAt',
  'updatedAt',
  'worldVersion',
  '_unknownFields',
]);

/**
 * 未知フィールドを _unknownFields に退避して前方互換性を保つヘルパー
 */
export function preserveUnknownFields(raw: Record<string, unknown>): QAItem {
  const unknownFields: Record<string, unknown> = {
    ...((raw._unknownFields as Record<string, unknown> | undefined) ?? {}),
  };

  for (const [key, value] of Object.entries(raw)) {
    if (!KNOWN_QA_ITEM_KEYS.has(key)) {
      unknownFields[key] = value;
    }
  }

  const now = new Date().toISOString();
  const authorRaw = (raw.author as Record<string, unknown> | undefined) ?? {};

  const item: QAItem = {
    id: typeof raw.id === 'string' ? raw.id : `qa_${Date.now()}`,
    schemaVersion:
      typeof raw.schemaVersion === 'number' ? raw.schemaVersion : CURRENT_SCHEMA_VERSION,
    title: typeof raw.title === 'string' ? raw.title : '(無題)',
    body: typeof raw.body === 'string' ? raw.body : '',
    category: (raw.category as QAItem['category']) ?? 'other',
    status: (raw.status as QAItem['status']) ?? 'open',
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    author: {
      id: typeof authorRaw.id === 'string' ? authorRaw.id : 'anonymous',
      displayName:
        typeof authorRaw.displayName === 'string' ? authorRaw.displayName : '匿名ユーザー',
      iconUrl: typeof authorRaw.iconUrl === 'string' ? authorRaw.iconUrl : undefined,
      isGuest: typeof authorRaw.isGuest === 'boolean' ? authorRaw.isGuest : undefined,
    },
    source: (raw.source as QAItem['source']) ?? 'desktop-3d',
    spatial: raw.spatial as QAItem['spatial'],
    attachments: Array.isArray(raw.attachments) ? (raw.attachments as QAItem['attachments']) : [],
    voiceTranscript: raw.voiceTranscript as QAItem['voiceTranscript'],
    comments: Array.isArray(raw.comments) ? (raw.comments as QAItem['comments']) : [],
    upvotes: Array.isArray(raw.upvotes) ? raw.upvotes.map(String) : [],
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
    worldVersion: typeof raw.worldVersion === 'string' ? raw.worldVersion : undefined,
  };

  if (Object.keys(unknownFields).length > 0) {
    item._unknownFields = unknownFields;
  }

  return item;
}

/**
 * スキーマのバージョン管理と自動マイグレーションを担うレジストリ
 */
export class SchemaRegistry<TDoc = Record<string, unknown>> {
  private readonly targetVersion: number;
  private readonly migrations = new Map<number, SchemaMigration>();

  constructor(targetVersion: number = CURRENT_SCHEMA_VERSION) {
    this.targetVersion = targetVersion;
  }

  /**
   * マイグレーションステップを登録します
   */
  register(migration: SchemaMigration): this {
    if (migration.toVersion <= migration.fromVersion) {
      throw new Error(
        `Invalid migration: toVersion (${migration.toVersion}) must be greater than fromVersion (${migration.fromVersion})`,
      );
    }
    this.migrations.set(migration.fromVersion, migration);
    return this;
  }

  /**
   * データを最新バージョンのエンベロープでラップします
   */
  wrap(data: TDoc, migratedAt?: string): SchemaEnvelope<TDoc> {
    return {
      schemaVersion: this.targetVersion,
      sdkVersion: SDK_VERSION,
      ...(migratedAt ? { migratedAt } : {}),
      data,
    };
  }

  /**
   * ストレージから読み込んだ生データを検証し、必要に応じて最新バージョンへマイグレーションします
   */
  unwrapAndMigrate(raw: unknown): MigrationResult<TDoc> {
    if (raw === null || raw === undefined || typeof raw !== 'object') {
      return {
        status: 'invalid',
        originalVersion: 0,
        currentVersion: this.targetVersion,
        appliedSteps: [],
        data: null,
        readOnlyRecommended: false,
        error: 'Invalid stored payload: expected object',
      };
    }

    const record = raw as Record<string, unknown>;
    const isEnvelope =
      typeof record.schemaVersion === 'number' &&
      'data' in record &&
      record.data !== null &&
      typeof record.data === 'object';

    const originalVersion = isEnvelope ? (record.schemaVersion as number) : 0;
    let workingData: Record<string, unknown> = isEnvelope
      ? ({ ...(record.data as Record<string, unknown>) })
      : { ...record };

    // 未来のバージョン（より新しいSDKで書かれたデータ）
    if (originalVersion > this.targetVersion) {
      return {
        status: 'future_version',
        originalVersion,
        currentVersion: this.targetVersion,
        appliedSteps: [],
        data: workingData as TDoc,
        readOnlyRecommended: true,
      };
    }

    if (originalVersion === this.targetVersion) {
      return {
        status: 'current',
        originalVersion,
        currentVersion: this.targetVersion,
        appliedSteps: [],
        data: workingData as TDoc,
        readOnlyRecommended: false,
      };
    }

    // 古いバージョンから段階的にマイグレーションを実行
    let version = originalVersion;
    const appliedSteps: string[] = [];

    while (version < this.targetVersion) {
      const step = this.migrations.get(version);
      if (!step) {
        return {
          status: 'invalid',
          originalVersion,
          currentVersion: this.targetVersion,
          appliedSteps,
          data: null,
          readOnlyRecommended: true,
          error: `Missing migration path from v${version} to v${this.targetVersion}`,
        };
      }
      workingData = step.migrate(workingData);
      appliedSteps.push(`v${step.fromVersion}->v${step.toVersion}: ${step.description}`);
      version = step.toVersion;
    }

    return {
      status: 'migrated',
      originalVersion,
      currentVersion: this.targetVersion,
      appliedSteps,
      data: workingData as TDoc,
      readOnlyRecommended: false,
    };
  }
}

/**
 * メタデータドキュメント用のデフォルトレジストリ
 */
export function createMetaSchemaRegistry(): SchemaRegistry<QAMetaDocument> {
  const registry = new SchemaRegistry<QAMetaDocument>(CURRENT_SCHEMA_VERSION);
  registry.register({
    fromVersion: 0,
    toVersion: 1,
    description: 'Normalize legacy meta document into v1',
    migrate: (raw) => ({
      bucketIds: Array.isArray(raw.bucketIds) ? raw.bucketIds.map(String) : [],
      totalCount: typeof raw.totalCount === 'number' ? raw.totalCount : 0,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    }),
  });
  return registry;
}

/**
 * バケットドキュメント用のデフォルトレジストリ
 */
export function createBucketSchemaRegistry(): SchemaRegistry<QABucketDocument> {
  const registry = new SchemaRegistry<QABucketDocument>(CURRENT_SCHEMA_VERSION);
  registry.register({
    fromVersion: 0,
    toVersion: 1,
    description: 'Normalize legacy bucket items into v1 with unknown field preservation',
    migrate: (raw) => {
      const rawItems = Array.isArray(raw.items) ? raw.items : [];
      return {
        bucketId: typeof raw.bucketId === 'string' ? raw.bucketId : '0',
        items: rawItems
          .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
          .map((item) => preserveUnknownFields(item)),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      };
    },
  });
  return registry;
}
