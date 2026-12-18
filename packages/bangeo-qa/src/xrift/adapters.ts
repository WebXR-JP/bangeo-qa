import type { QAFileUploadAdapter, QAStorageAdapter, UploadedFileResult } from '../core/storage';

/**
 * XRift @xrift/world-components の useWorldStorage().shared の最小互換インターフェース
 */
export interface XRiftSharedWorldStorageLike {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list?: () => Promise<Array<{ key: string; value: unknown }>>;
}

/**
 * XRift @xrift/world-components の useSharedFile() の最小互換インターフェース
 */
export interface XRiftSharedFileHookLike {
  uploadSharedFile: (
    file: File,
    onProgress?: (progress: number) => void,
    options?: { description?: string; metadata?: Record<string, string> },
  ) => Promise<{
    id: string;
    publicUrl: string;
    fileName?: string;
    contentType?: string;
    mimeType?: string;
    fileSize?: number;
    size?: number;
  }>;
  deleteSharedFile?: (fileId: string) => Promise<void>;
  setSharedFileLock?: (fileId: string, locked: boolean) => Promise<unknown>;
}

/**
 * XRift useWorldStorage().shared を bangeo-qa の QAStorageAdapter へ接続します
 */
export function createXRiftWorldStorageAdapter(
  sharedStorage: XRiftSharedWorldStorageLike,
): QAStorageAdapter {
  return {
    get: (key) => sharedStorage.get(key),
    set: (key, value) => sharedStorage.set(key, value),
    delete: (key) => sharedStorage.delete(key),
    list: sharedStorage.list ? () => sharedStorage.list!() : undefined,
  };
}

/**
 * XRift useSharedFile() を bangeo-qa の QAFileUploadAdapter へ接続します。
 * アップロード後に lockOnUpload=true の場合は誤削除防止ロックを自動で付与できます。
 */
export function createXRiftSharedFileAdapter(
  sharedFile: XRiftSharedFileHookLike,
  options: { lockOnUpload?: boolean } = {},
): QAFileUploadAdapter {
  return {
    async uploadFile(file, uploadOptions): Promise<UploadedFileResult> {
      const info = await sharedFile.uploadSharedFile(
        file,
        uploadOptions?.onProgress,
        uploadOptions?.description ? { description: uploadOptions.description } : undefined,
      );

      if (options.lockOnUpload && sharedFile.setSharedFileLock) {
        try {
          await sharedFile.setSharedFileLock(info.id, true);
        } catch {
          // ロック非対応または権限不足時はアップロード自体は成功として扱う
        }
      }

      return {
        id: info.id,
        url: info.publicUrl,
        fileName: info.fileName ?? file.name,
        mimeType: info.contentType ?? info.mimeType ?? file.type ?? 'application/octet-stream',
        size: info.fileSize ?? info.size ?? file.size,
      };
    },
    async deleteFile(fileId: string): Promise<void> {
      if (!sharedFile.deleteSharedFile) return;
      if (sharedFile.setSharedFileLock) {
        try {
          await sharedFile.setSharedFileLock(fileId, false);
        } catch {
          // ignore
        }
      }
      await sharedFile.deleteSharedFile(fileId);
    },
  };
}
