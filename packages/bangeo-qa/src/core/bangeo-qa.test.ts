import { describe, expect, it } from 'vitest';
import {
  BangeoQAClient,
  CURRENT_SCHEMA_VERSION,
  FutureSchemaError,
  MemoryStorageAdapter,
  QARepository,
  SchemaRegistry,
} from './index';

describe('SchemaRegistry & バージョン管理', () => {
  it('レガシーデータ(v0)をv1へ自動マイグレーションできる', () => {
    const registry = new SchemaRegistry<{ title: string; tags: string[] }>(1);
    registry.register({
      fromVersion: 0,
      toVersion: 1,
      description: 'Add default tags array',
      migrate: (raw) => ({
        title: String(raw.title ?? 'untitled'),
        tags: Array.isArray(raw.tags) ? raw.tags : [],
      }),
    });

    const result = registry.unwrapAndMigrate({ title: '旧データ' });
    expect(result.status).toBe('migrated');
    expect(result.originalVersion).toBe(0);
    expect(result.currentVersion).toBe(1);
    expect(result.data).toEqual({ title: '旧データ', tags: [] });
    expect(result.readOnlyRecommended).toBe(false);
  });

  it('v1 -> v2 -> v3 の複数ステップ連鎖マイグレーションが動作する', () => {
    const registry = new SchemaRegistry<{ text: string; priority: number }>(3);
    registry
      .register({
        fromVersion: 1,
        toVersion: 2,
        description: 'Rename body to text',
        migrate: (raw) => ({ text: String(raw.body ?? '') }),
      })
      .register({
        fromVersion: 2,
        toVersion: 3,
        description: 'Add default priority',
        migrate: (raw) => ({ ...raw, priority: 1 }),
      });

    const res = registry.unwrapAndMigrate({
      schemaVersion: 1,
      sdkVersion: '0.1.0',
      data: { body: '床の当たり判定が抜ける' },
    });

    expect(res.status).toBe('migrated');
    expect(res.appliedSteps).toHaveLength(2);
    expect(res.data).toEqual({ text: '床の当たり判定が抜ける', priority: 1 });
  });

  it('未来のスキーマバージョン(v99)を読み込んだ場合、閲覧専用でフォールバックし書き込みをブロックする', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.set('bangeo-qa:meta', {
      schemaVersion: 99,
      sdkVersion: '9.0.0',
      data: {
        bucketIds: ['0'],
        totalCount: 1,
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    });
    await storage.set('bangeo-qa:b:0', {
      schemaVersion: 99,
      sdkVersion: '9.0.0',
      data: {
        bucketId: '0',
        updatedAt: '2026-12-18T00:00:00.000Z',
        items: [
          {
            id: 'qa_future_1',
            schemaVersion: 99,
            title: '新バージョンで投稿された報告',
            body: '新フィールド付き',
            category: 'bug',
            status: 'open',
            author: { id: 'u1', displayName: '未来ユーザー' },
            futureAiScore: 0.98,
          },
        ],
      },
    });

    const repo = new QARepository(storage);
    const loaded = await repo.loadAll();

    expect(loaded.readOnlyDueToFutureSchema).toBe(true);
    expect(loaded.detectedMaxSchemaVersion).toBe(99);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].title).toBe('新バージョンで投稿された報告');
    expect(loaded.items[0]._unknownFields).toEqual({ futureAiScore: 0.98 });

    await expect(repo.saveAll(loaded.items)).rejects.toBeInstanceOf(FutureSchemaError);
  });
});

describe('QARepository バケット分割 (XRift 100KB / 256キー制限対応)', () => {
  it('1バケット上限を超えると自動で複数バケットに分割して保存・復元できる', async () => {
    const storage = new MemoryStorageAdapter();
    const client = new BangeoQAClient({
      storage,
      maxBucketBytes: 900, // 意図的に小さい上限でバケット分割を検証
    });

    for (let i = 0; i < 5; i++) {
      await client.createItem({
        title: `フィードバック #${i + 1}`,
        body: 'あ'.repeat(120),
        category: 'visual',
        author: { id: 'u1', displayName: 'テスター' },
      });
    }

    const entries = await storage.list();
    const bucketKeys = entries.map((e) => e.key).filter((k) => k.startsWith('bangeo-qa:b:'));
    expect(bucketKeys.length).toBeGreaterThan(1);

    const all = await client.listItems();
    expect(all).toHaveLength(5);
    expect(all[0].schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});

describe('BangeoQAClient フィードバック操作 & Markdown/JSON出力', () => {
  it('投稿・コメント返信・ステータス変更・投票・Markdown/JSON生成ができる', async () => {
    const storage = new MemoryStorageAdapter();
    const client = new BangeoQAClient({ storage, worldVersion: '1.2.3' });

    const created = await client.createItem({
      title: '壁のテクスチャがちらつく',
      body: '北側の壁がZファイティングしています',
      category: 'visual',
      source: 'vr',
      author: { id: 'user-a', displayName: 'アリス' },
      spatial: {
        position: [1.5, 2.0, -3.0],
        radius: 0.3,
        color: '#ef4444',
      },
      voiceTranscript: {
        transcript: '北側の壁がZファイティングしています',
        language: 'ja-JP',
      },
    });

    expect(created.worldVersion).toBe('1.2.3');

    await client.addComment(created.id, {
      author: { id: 'author-1', displayName: 'ワールド作者' },
      body: '確認しました！次のアップデートで修正します。',
    });
    await client.updateStatus(created.id, 'in_progress');
    await client.toggleUpvote(created.id, 'user-b');

    const item = await client.getItem(created.id);
    expect(item?.status).toBe('in_progress');
    expect(item?.comments).toHaveLength(1);
    expect(item?.upvotes).toEqual(['user-b']);

    const json = JSON.parse(await client.exportJson()) as {
      schemaVersion: number;
      totalCount: number;
    };
    expect(json.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json.totalCount).toBe(1);

    const md = await client.exportMarkdown({ title: 'テストワールド QA' });
    expect(md).toContain('# テストワールド QA');
    expect(md).toContain('### [ ] [見た目・表示崩れ] 壁のテクスチャがちらつく');
    expect(md).toContain('`(1.50, 2.00, -3.00)`');
    expect(md).toContain('確認しました！次のアップデートで修正します。');
  });
});
