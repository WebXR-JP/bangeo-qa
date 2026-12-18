/**
 * プラットフォーム非依存の KV ストレージ / ファイルアップロード アダプタ定義
 *
 * - XRift 環境: useWorldStorage / useSharedFile へ接続
 * - デスクトップ Web 環境: localStorage / REST API / メモリへ接続
 */

export interface KVEntry {
  key: string;
  value: unknown;
}

export interface QAStorageAdapter {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list?(): Promise<KVEntry[]>;
}

export interface UploadedFileResult {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface QAFileUploadAdapter {
  uploadFile(
    file: File,
    options?: {
      description?: string;
      onProgress?: (progress: number) => void;
    },
  ): Promise<UploadedFileResult>;
  deleteFile?(fileId: string): Promise<void>;
}

/**
 * テスト・インメモリ検証用の KV アダプタ
 */
export class MemoryStorageAdapter implements QAStorageAdapter {
  private readonly store = new Map<string, unknown>();

  async get(key: string): Promise<unknown> {
    const val = this.store.get(key);
    return val === undefined ? undefined : structuredClone(val);
  }

  async set(key: string, value: unknown): Promise<void> {
    this.store.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(): Promise<KVEntry[]> {
    return Array.from(this.store.entries()).map(([key, value]) => ({
      key,
      value: structuredClone(value),
    }));
  }

  clear(): void {
    this.store.clear();
  }
}

/**
 * デスクトップWebサイト埋め込み・ローカル検証用の localStorage アダプタ
 */
export class LocalStorageAdapter implements QAStorageAdapter {
  private readonly prefix: string;

  constructor(prefix = 'bangeo-qa-store:') {
    this.prefix = prefix;
  }

  private fullKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  async get(key: string): Promise<unknown> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return undefined;
    }
    const raw = window.localStorage.getItem(this.fullKey(key));
    if (raw === null) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(this.fullKey(key), JSON.stringify(value));
  }

  async delete(key: string): Promise<void> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(this.fullKey(key));
  }

  async list(): Promise<KVEntry[]> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    const entries: KVEntry[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(this.prefix)) {
        const raw = window.localStorage.getItem(k);
        if (raw !== null) {
          try {
            entries.push({
              key: k.slice(this.prefix.length),
              value: JSON.parse(raw),
            });
          } catch {
            // ignore corrupted entry
          }
        }
      }
    }
    return entries;
  }
}

/**
 * ブラウザ DataURL ベースのフォールバックファイルアップローダー（ローカル検証・外部サーバー無し用）
 */
export class DataUrlFileUploadAdapter implements QAFileUploadAdapter {
  async uploadFile(
    file: File,
    options?: {
      description?: string;
      onProgress?: (progress: number) => void;
    },
  ): Promise<UploadedFileResult> {
    options?.onProgress?.(20);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
    options?.onProgress?.(100);
    return {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      url: dataUrl,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
    };
  }
}
