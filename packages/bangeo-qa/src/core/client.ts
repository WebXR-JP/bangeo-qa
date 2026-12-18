import {
  CURRENT_SCHEMA_VERSION,
  QA_CATEGORY_LABELS,
  QA_STATUS_LABELS,
  SDK_VERSION,
  createDefaultQAItem,
  type QAAttachment,
  type QAAuthor,
  type QACategory,
  type QAComment,
  type QAItem,
  type QASource,
  type QAStatus,
  type SpatialAnnotation,
  type VoiceTranscriptMeta,
} from './schema';
import { QARepository, type QARepositoryOptions, type RepositoryLoadState } from './repository';
import type { QAFileUploadAdapter, QAStorageAdapter } from './storage';

export interface CreateQAItemInput {
  title: string;
  body?: string;
  category?: QACategory;
  tags?: string[];
  author: QAAuthor;
  source?: QASource;
  spatial?: SpatialAnnotation;
  attachments?: QAAttachment[];
  voiceTranscript?: VoiceTranscriptMeta;
  worldVersion?: string;
}

export interface AddCommentInput {
  author: QAAuthor;
  body: string;
  voiceTranscript?: VoiceTranscriptMeta;
  attachments?: QAAttachment[];
}

export interface QAFilter {
  status?: QAStatus | 'all';
  category?: QACategory | 'all';
  search?: string;
  hasSpatial?: boolean;
}

export interface BangeoQAClientOptions extends QARepositoryOptions {
  storage: QAStorageAdapter;
  fileUploader?: QAFileUploadAdapter;
  /** ワールド作者が指定するワールドのバージョン（例: "1.2.0"） */
  worldVersion?: string;
  /** 外部（XRift useInstanceEvent 等）へ変更をブロードキャストするコールバック */
  onBroadcastChange?: (event: { type: 'updated'; updatedAt: string }) => void;
}

type ChangeListener = (state: RepositoryLoadState) => void;

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * XRift 3D / デスクトップ 2D 共通の QA フィードバッククライアント
 */
export class BangeoQAClient {
  private readonly repository: QARepository;
  private readonly fileUploader?: QAFileUploadAdapter;
  private readonly worldVersion?: string;
  private readonly onBroadcastChange?: (event: { type: 'updated'; updatedAt: string }) => void;
  private readonly listeners = new Set<ChangeListener>();
  private cachedState: RepositoryLoadState | null = null;

  constructor(options: BangeoQAClientOptions) {
    this.repository = new QARepository(options.storage, options);
    this.fileUploader = options.fileUploader;
    this.worldVersion = options.worldVersion;
    this.onBroadcastChange = options.onBroadcastChange;
  }

  get hasFileUploader(): boolean {
    return Boolean(this.fileUploader);
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    if (this.cachedState) {
      listener(this.cachedState);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(state: RepositoryLoadState): void {
    this.cachedState = state;
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  async refresh(): Promise<RepositoryLoadState> {
    const state = await this.repository.loadAll();
    this.emit(state);
    return state;
  }

  async listItems(filter?: QAFilter): Promise<QAItem[]> {
    const state = await this.refresh();
    let items = state.items;

    if (filter?.status && filter.status !== 'all') {
      items = items.filter((item) => item.status === filter.status);
    }
    if (filter?.category && filter.category !== 'all') {
      items = items.filter((item) => item.category === filter.category);
    }
    if (filter?.hasSpatial !== undefined) {
      items = items.filter((item) => Boolean(item.spatial) === filter.hasSpatial);
    }
    if (filter?.search && filter.search.trim()) {
      const q = filter.search.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.body.toLowerCase().includes(q) ||
          item.author.displayName.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q)) ||
          item.comments.some((c) => c.body.toLowerCase().includes(q)),
      );
    }
    return items;
  }

  async getItem(id: string): Promise<QAItem | undefined> {
    const state = await this.refresh();
    return state.items.find((item) => item.id === id);
  }

  /**
   * ファイル（スクリーンショットPNG・音声ファイル等）をアップロードして QAAttachment を生成
   */
  async uploadAttachment(
    file: File,
    kind: QAAttachment['kind'],
    options?: {
      description?: string;
      onProgress?: (progress: number) => void;
      annotations2D?: QAAttachment['annotations2D'];
      durationSec?: number;
    },
  ): Promise<QAAttachment> {
    if (!this.fileUploader) {
      throw new Error('ファイルアップローダーが設定されていません。');
    }
    const uploaded = await this.fileUploader.uploadFile(file, {
      description: options?.description,
      onProgress: options?.onProgress,
    });
    return {
      id: generateId('att'),
      kind,
      url: uploaded.url,
      sharedFileId: uploaded.id,
      fileName: uploaded.fileName,
      mimeType: uploaded.mimeType,
      size: uploaded.size,
      annotations2D: options?.annotations2D,
      durationSec: options?.durationSec,
    };
  }

  async createItem(input: CreateQAItemInput): Promise<QAItem> {
    const state = await this.repository.loadAll();
    const title =
      input.title.trim() ||
      (input.voiceTranscript?.transcript
        ? input.voiceTranscript.transcript.slice(0, 40)
        : '無題のフィードバック');

    const newItem = createDefaultQAItem({
      id: generateId('qa'),
      title,
      body: input.body?.trim() ?? input.voiceTranscript?.transcript ?? '',
      category: input.category ?? 'bug',
      tags: input.tags ?? [],
      author: input.author,
      source: input.source ?? 'desktop-3d',
      spatial: input.spatial,
      attachments: input.attachments ?? [],
      voiceTranscript: input.voiceTranscript,
      worldVersion: input.worldVersion ?? this.worldVersion,
    });

    const nextItems = [newItem, ...state.items];
    const meta = await this.repository.saveAll(nextItems);
    const nextState: RepositoryLoadState = {
      ...state,
      items: nextItems,
      meta,
    };
    this.emit(nextState);
    this.onBroadcastChange?.({ type: 'updated', updatedAt: meta.updatedAt });
    return newItem;
  }

  async addComment(itemId: string, input: AddCommentInput): Promise<QAComment> {
    const state = await this.repository.loadAll();
    const targetIndex = state.items.findIndex((i) => i.id === itemId);
    if (targetIndex < 0) {
      throw new Error(`QA item not found: ${itemId}`);
    }

    const now = new Date().toISOString();
    const comment: QAComment = {
      id: generateId('cmt'),
      author: input.author,
      body: input.body.trim(),
      voiceTranscript: input.voiceTranscript,
      attachments: input.attachments ?? [],
      createdAt: now,
    };

    const nextItems = [...state.items];
    const target = nextItems[targetIndex];
    nextItems[targetIndex] = {
      ...target,
      comments: [...target.comments, comment],
      updatedAt: now,
    };

    const meta = await this.repository.saveAll(nextItems);
    this.emit({ ...state, items: nextItems, meta });
    this.onBroadcastChange?.({ type: 'updated', updatedAt: meta.updatedAt });
    return comment;
  }

  async updateStatus(itemId: string, status: QAStatus): Promise<QAItem> {
    const state = await this.repository.loadAll();
    const targetIndex = state.items.findIndex((i) => i.id === itemId);
    if (targetIndex < 0) {
      throw new Error(`QA item not found: ${itemId}`);
    }
    const now = new Date().toISOString();
    const nextItems = [...state.items];
    nextItems[targetIndex] = {
      ...nextItems[targetIndex],
      status,
      updatedAt: now,
    };
    const meta = await this.repository.saveAll(nextItems);
    this.emit({ ...state, items: nextItems, meta });
    this.onBroadcastChange?.({ type: 'updated', updatedAt: meta.updatedAt });
    return nextItems[targetIndex];
  }

  async toggleUpvote(itemId: string, userId: string): Promise<QAItem> {
    const state = await this.repository.loadAll();
    const targetIndex = state.items.findIndex((i) => i.id === itemId);
    if (targetIndex < 0) {
      throw new Error(`QA item not found: ${itemId}`);
    }
    const target = state.items[targetIndex];
    const exists = target.upvotes.includes(userId);
    const nextUpvotes = exists
      ? target.upvotes.filter((id) => id !== userId)
      : [...target.upvotes, userId];

    const nextItems = [...state.items];
    nextItems[targetIndex] = {
      ...target,
      upvotes: nextUpvotes,
      updatedAt: new Date().toISOString(),
    };
    const meta = await this.repository.saveAll(nextItems);
    this.emit({ ...state, items: nextItems, meta });
    this.onBroadcastChange?.({ type: 'updated', updatedAt: meta.updatedAt });
    return nextItems[targetIndex];
  }

  async deleteItem(itemId: string): Promise<void> {
    const state = await this.repository.loadAll();
    const nextItems = state.items.filter((i) => i.id !== itemId);
    const meta = await this.repository.saveAll(nextItems);
    this.emit({ ...state, items: nextItems, meta });
    this.onBroadcastChange?.({ type: 'updated', updatedAt: meta.updatedAt });
  }

  /**
   * スキーマバージョン付きJSONエクスポート
   */
  async exportJson(): Promise<string> {
    const state = await this.refresh();
    return JSON.stringify(
      {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        sdkVersion: SDK_VERSION,
        exportedAt: new Date().toISOString(),
        totalCount: state.items.length,
        items: state.items,
      },
      null,
      2,
    );
  }

  /**
   * 1件のフィードバックを Markdown 形式に整形します
   */
  formatItemMarkdown(item: QAItem): string {
    const check = item.status === 'resolved' || item.status === 'wontfix' ? 'x' : ' ';
    const lines: string[] = [
      `### [${check}] [${QA_CATEGORY_LABELS[item.category]}] ${item.title}`,
      '',
      `- **ステータス**: ${QA_STATUS_LABELS[item.status]}`,
      `- **投稿者**: ${item.author.displayName} (${item.source})`,
      `- **日時**: ${item.createdAt}`,
    ];

    if (item.worldVersion) {
      lines.push(`- **ワールドバージョン**: ${item.worldVersion}`);
    }
    if (item.spatial) {
      const pos = item.spatial.position.map((v) => v.toFixed(2)).join(', ');
      lines.push(`- **3D座標**: \`(${pos})\``);
      if (item.spatial.cameraPosition) {
        const cam = item.spatial.cameraPosition.map((v) => v.toFixed(2)).join(', ');
        lines.push(`- **カメラ位置**: \`(${cam})\``);
      }
    }
    if (item.upvotes.length > 0) {
      lines.push(`- **同感**: ${item.upvotes.length}`);
    }

    if (item.body) {
      lines.push('', item.body);
    }

    if (item.attachments.length > 0) {
      lines.push('');
      for (const att of item.attachments) {
        if (att.kind === 'screenshot' || att.kind === 'image') {
          lines.push(`![${att.fileName}](${att.url})`);
        } else {
          lines.push(`- 添付 (${att.kind}): [${att.fileName}](${att.url})`);
        }
      }
    }

    if (item.comments.length > 0) {
      lines.push('', '**コメント:**');
      for (const c of item.comments) {
        lines.push(`- **${c.author.displayName}** (${c.createdAt}): ${c.body}`);
      }
    }

    return lines.join('\n');
  }

  /**
   * 作者向けにフィードバック一覧を Markdown 形式で出力します（GitHub Issue / AIエージェント等へそのまま貼付可能）
   */
  async exportMarkdown(options?: { title?: string; filter?: QAFilter }): Promise<string> {
    const items = await this.listItems(options?.filter);
    const openCount = items.filter((i) => i.status === 'open').length;
    const header = [
      `# ${options?.title ?? 'QA フィードバック一覧'}`,
      '',
      `- 出力日時: ${new Date().toISOString()}`,
      `- 件数: 全 ${items.length} 件（未対応: ${openCount} 件）`,
      ...(this.worldVersion ? [`- ワールドバージョン: ${this.worldVersion}`] : []),
      '',
      '---',
      '',
    ];

    if (items.length === 0) {
      return [...header, '_フィードバックはまだありません。_'].join('\n');
    }

    const body = items.map((item) => this.formatItemMarkdown(item)).join('\n\n---\n\n');
    return [...header, body].join('\n');
  }
}
