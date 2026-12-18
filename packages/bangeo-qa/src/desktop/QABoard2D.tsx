import React, { useMemo, useState } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  QA_CATEGORY_COLORS,
  QA_CATEGORY_LABELS,
  QA_STATUS_COLORS,
  QA_STATUS_LABELS,
  type CircleAnnotation2D,
  type QAAttachment,
  type QACategory,
  type QAStatus,
} from '../core/schema';
import { useVoiceInput } from '../core/voice';
import { useBangeoQA } from '../xrift/BangeoQAProvider';
import { QAAnnotationCanvas, renderAnnotatedImageFile } from './QAAnnotationCanvas';

export interface QABoard2DProps {
  title?: string;
  voiceLang?: string;
  recordAudio?: boolean;
}

const CATEGORIES: QACategory[] = [
  'bug',
  'visual',
  'collision',
  'performance',
  'suggestion',
  'other',
];

const STATUSES: QAStatus[] = ['open', 'in_progress', 'resolved', 'wontfix'];

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * デスクトップWebサイト埋め込み用の 2D オープンBBS / QA フィードバックUI
 *
 * 3Dワールドと同一のストレージ（World Storage / localStorage / API）を参照でき、
 * 音声文字起こし・画像丸印アノテーション・RSS 2.0 / JSON エクスポートに対応します。
 */
export function QABoard2D({
  title = 'bangeo-qa フィードバック',
  voiceLang = 'ja-JP',
  recordAudio = true,
}: QABoard2DProps) {
  const {
    client,
    items,
    loading,
    error,
    readOnlyDueToFutureSchema,
    detectedMaxSchemaVersion,
    selectedItemId,
    setSelectedItemId,
    refresh,
    createItem,
    addComment,
    updateStatus,
    toggleUpvote,
    deleteItem,
    exportJson,
    exportMarkdown,
    formatItemMarkdown,
  } = useBangeoQA();

  const [statusFilter, setStatusFilter] = useState<QAStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [showComposer, setShowComposer] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  // 新規投稿フォーム状態
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategory, setNewCategory] = useState<QACategory>('bug');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [annotations2D, setAnnotations2D] = useState<CircleAnnotation2D[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // コメント返信フォーム状態
  const [replyText, setReplyText] = useState('');

  const postVoice = useVoiceInput({
    lang: voiceLang,
    recordAudio,
    onTranscriptChange: (text) => {
      setNewBody(text);
    },
  });

  const replyVoice = useVoiceInput({
    lang: voiceLang,
    recordAudio: false,
    onTranscriptChange: (text) => {
      setReplyText(text);
    },
  });

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hit =
          item.title.toLowerCase().includes(q) ||
          item.body.toLowerCase().includes(q) ||
          item.author.displayName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [items, statusFilter, search]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? filteredItems[0] ?? null,
    [items, selectedItemId, filteredItems],
  );

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || readOnlyDueToFutureSchema) return;
    setSubmitting(true);
    try {
      if (postVoice.isListening) postVoice.stop();

      const attachments: QAAttachment[] = [];
      if (imageFile && client.hasFileUploader) {
        const finalImage = await renderAnnotatedImageFile(imageFile, annotations2D);
        const att = await client.uploadAttachment(finalImage, 'image', {
          description: newTitle || 'QA attachment',
          annotations2D,
        });
        attachments.push(att);
      }

      let audioAttachmentId: string | undefined;
      if (postVoice.recordedAudioFile && client.hasFileUploader) {
        const audioAtt = await client.uploadAttachment(postVoice.recordedAudioFile, 'audio', {
          description: 'QA voice note',
          durationSec: postVoice.durationSec,
        });
        audioAttachmentId = audioAtt.id;
        attachments.push(audioAtt);
      }

      const created = await createItem({
        title: newTitle.trim() || newBody.trim().slice(0, 36) || `${QA_CATEGORY_LABELS[newCategory]}の報告`,
        body: newBody.trim(),
        category: newCategory,
        source: 'desktop-2d',
        attachments,
        voiceTranscript: postVoice.toMeta(audioAttachmentId),
      });

      setSelectedItemId(created.id);
      setNewTitle('');
      setNewBody('');
      setImageFile(null);
      setAnnotations2D([]);
      postVoice.reset();
      setShowComposer(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !replyText.trim() || readOnlyDueToFutureSchema) return;
    if (replyVoice.isListening) replyVoice.stop();
    await addComment(selectedItem.id, {
      body: replyText.trim(),
      voiceTranscript: replyVoice.toMeta(),
    });
    setReplyText('');
    replyVoice.reset();
  };

  const handleExportJson = async () => {
    const json = await exportJson();
    downloadTextFile('bangeo-qa-export.json', json, 'application/json;charset=utf-8');
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 2000);
    } catch {
      downloadTextFile('bangeo-qa-feedback.md', text, 'text/markdown;charset=utf-8');
    }
  };

  const handleCopyAllMarkdown = async () => {
    const md = await exportMarkdown({ title });
    await copyToClipboard(md, 'all');
  };

  const handleCopyItemMarkdown = async () => {
    if (!selectedItem) return;
    await copyToClipboard(formatItemMarkdown(selectedItem), 'item');
  };

  return (
    <div
      style={{
        background: '#0f172a',
        color: '#f8fafc',
        border: '1px solid #1e293b',
        borderRadius: 12,
        padding: 16,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        maxWidth: 1080,
        margin: '0 auto',
      }}
    >
      {/* ヘッダー */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          borderBottom: '1px solid #1e293b',
          paddingBottom: 12,
          marginBottom: 14,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>
            Schema v{CURRENT_SCHEMA_VERSION} / 全 {items.length} 件 {loading ? '・同期中...' : ''}
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            disabled={readOnlyDueToFutureSchema}
            onClick={() => setShowComposer((s) => !s)}
            style={{
              background: '#ef4444',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              padding: '8px 14px',
              fontWeight: 600,
              cursor: readOnlyDueToFutureSchema ? 'not-allowed' : 'pointer',
              opacity: readOnlyDueToFutureSchema ? 0.5 : 1,
            }}
          >
            {showComposer ? 'フォームを閉じる' : '+ 新規フィードバック'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyAllMarkdown()}
            style={{
              background: copiedLabel === 'all' ? '#16a34a' : '#0284c7',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              padding: '8px 12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {copiedLabel === 'all' ? '✓ Markdownコピー済み' : 'Markdownコピー'}
          </button>
          <button
            type="button"
            onClick={() => void handleExportJson()}
            style={{
              background: '#1e293b',
              color: '#e2e8f0',
              border: '1px solid #334155',
              borderRadius: 8,
              padding: '8px 12px',
              cursor: 'pointer',
            }}
          >
            JSON出力
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            style={{
              background: '#1e293b',
              color: '#e2e8f0',
              border: '1px solid #334155',
              borderRadius: 8,
              padding: '8px 12px',
              cursor: 'pointer',
            }}
          >
            更新
          </button>
        </div>
      </div>

      {/* 警告バナー */}
      {(readOnlyDueToFutureSchema || error) && (
        <div
          style={{
            background: '#7f1d1d',
            color: '#fecaca',
            padding: '10px 14px',
            borderRadius: 8,
            marginBottom: 14,
            fontSize: 13,
          }}
        >
          {readOnlyDueToFutureSchema
            ? `新しいスキーマバージョン (v${detectedMaxSchemaVersion}) のデータが検出されたため、データ保護のため閲覧専用モードになっています。SDKをアップデートしてください。`
            : error}
        </div>
      )}

      {/* 新規投稿フォーム */}
      {showComposer && (
        <form
          onSubmit={(e) => void handleSubmitNew(e)}
          style={{
            background: '#111827',
            border: '1px solid #334155',
            borderRadius: 10,
            padding: 14,
            marginBottom: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setNewCategory(cat)}
                style={{
                  background: newCategory === cat ? QA_CATEGORY_COLORS[cat] : '#1e293b',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '5px 10px',
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                {QA_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <input
            type="text"
            placeholder="タイトル（省略時は本文・音声文字起こしから自動生成）"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            style={{
              background: '#0f172a',
              color: '#f8fafc',
              border: '1px solid #334155',
              borderRadius: 8,
              padding: '8px 12px',
              fontSize: 14,
            }}
          />

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => {
                if (postVoice.isListening) postVoice.stop();
                else void postVoice.start();
              }}
              style={{
                background: postVoice.isListening ? '#f59e0b' : '#2563eb',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                padding: '7px 12px',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              {postVoice.isListening ? '■ 音声入力を停止' : '🎤 音声で文字起こし入力'}
            </button>
            {postVoice.error && (
              <span style={{ fontSize: 12, color: '#fca5a5' }}>{postVoice.error}</span>
            )}
            {postVoice.isListening && (
              <span style={{ fontSize: 12, color: '#38bdf8' }}>
                聴き取り中... {postVoice.interimTranscript}
              </span>
            )}
          </div>

          <textarea
            rows={3}
            placeholder="気づいたこと・修正してほしい点（音声入力の内容が自動で入ります）"
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            style={{
              background: '#0f172a',
              color: '#f8fafc',
              border: '1px solid #334155',
              borderRadius: 8,
              padding: '8px 12px',
              fontSize: 14,
              resize: 'vertical',
            }}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ fontSize: 12, color: '#cbd5e1' }}>
              スクリーンショット・画像を添付（添付後に画像クリックで赤い丸印を描画できます）:
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setImageFile(file);
                  setAnnotations2D([]);
                }}
                style={{ display: 'block', marginTop: 6 }}
              />
            </label>
            {imageFile && (
              <QAAnnotationCanvas
                imageFile={imageFile}
                annotations={annotations2D}
                onChange={setAnnotations2D}
                color={QA_CATEGORY_COLORS[newCategory]}
              />
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="submit"
              disabled={submitting}
              style={{
                background: '#22c55e',
                color: '#052e16',
                fontWeight: 700,
                border: 'none',
                borderRadius: 8,
                padding: '8px 18px',
                cursor: 'pointer',
              }}
            >
              {submitting ? '送信中...' : 'BBSへ投稿する'}
            </button>
          </div>
        </form>
      )}

      {/* フィルター行 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        <input
          type="search"
          placeholder="キーワード検索..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            flex: '1 1 200px',
            background: '#1e293b',
            color: '#f8fafc',
            border: '1px solid #334155',
            borderRadius: 8,
            padding: '7px 12px',
            fontSize: 13,
          }}
        />
        {(['all', ...STATUSES] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            style={{
              background: statusFilter === st ? '#0284c7' : '#1e293b',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              padding: '7px 12px',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {st === 'all' ? 'すべて' : QA_STATUS_LABELS[st]}
          </button>
        ))}
      </div>

      {/* メイン2カラム */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(260px, 1fr) minmax(320px, 1.4fr)',
          gap: 16,
        }}
      >
        {/* 一覧 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 540, overflowY: 'auto' }}>
          {filteredItems.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
              該当するフィードバックがありません
            </div>
          ) : (
            filteredItems.map((item) => {
              const active = selectedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedItemId(item.id)}
                  style={{
                    textAlign: 'left',
                    background: active ? '#1e3a5f' : '#1e293b',
                    color: '#f8fafc',
                    border: `1px solid ${active ? '#38bdf8' : '#334155'}`,
                    borderLeft: `4px solid ${QA_CATEGORY_COLORS[item.category]}`,
                    borderRadius: 8,
                    padding: '10px 12px',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
                    {item.spatial ? '📍 ' : ''}
                    {item.title}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11, color: '#94a3b8' }}>
                    <span style={{ color: QA_STATUS_COLORS[item.status], fontWeight: 600 }}>
                      {QA_STATUS_LABELS[item.status]}
                    </span>
                    <span>{item.author.displayName}</span>
                    <span>👍 {item.upvotes.length}</span>
                    <span>💬 {item.comments.length}</span>
                    {item.voiceTranscript && <span>🎤 音声あり</span>}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* 詳細 */}
        <div
          style={{
            background: '#111827',
            border: '1px solid #1e293b',
            borderRadius: 10,
            padding: 16,
            minHeight: 360,
          }}
        >
          {!selectedItem ? (
            <div style={{ color: '#64748b', textAlign: 'center', paddingTop: 60 }}>
              左の一覧からフィードバックを選択してください
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <span
                    style={{
                      display: 'inline-block',
                      background: QA_CATEGORY_COLORS[selectedItem.category],
                      color: '#fff',
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 999,
                      marginBottom: 6,
                    }}
                  >
                    {QA_CATEGORY_LABELS[selectedItem.category]}
                  </span>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{selectedItem.title}</h3>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>
                    投稿者: {selectedItem.author.displayName} ・ 環境: {selectedItem.source} ・{' '}
                    {new Date(selectedItem.createdAt).toLocaleString('ja-JP')}
                    {selectedItem.worldVersion ? ` ・ World v${selectedItem.worldVersion}` : ''}
                  </div>
                </div>
                <select
                  value={selectedItem.status}
                  disabled={readOnlyDueToFutureSchema}
                  onChange={(e) => void updateStatus(selectedItem.id, e.target.value as QAStatus)}
                  style={{
                    background: '#1e293b',
                    color: '#f8fafc',
                    border: '1px solid #334155',
                    borderRadius: 6,
                    padding: '5px 8px',
                    fontSize: 12,
                  }}
                >
                  {STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {QA_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              {selectedItem.spatial && (
                <div
                  style={{
                    background: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: 8,
                    padding: '6px 10px',
                    fontSize: 12,
                    color: '#38bdf8',
                  }}
                >
                  📍 3D丸印座標: ({selectedItem.spatial.position.map((n) => n.toFixed(2)).join(', ')})
                </div>
              )}

              <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: 14 }}>
                {selectedItem.body}
              </p>

              {/* 添付ファイル（スクショ・画像・音声） */}
              {selectedItem.attachments.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {selectedItem.attachments.map((att) =>
                    att.kind === 'screenshot' || att.kind === 'image' ? (
                      <img
                        key={att.id}
                        src={att.url}
                        alt={att.fileName}
                        style={{
                          width: '100%',
                          maxHeight: 280,
                          objectFit: 'contain',
                          borderRadius: 8,
                          border: '1px solid #334155',
                          background: '#020617',
                        }}
                      />
                    ) : att.kind === 'audio' ? (
                      <audio key={att.id} controls src={att.url} style={{ width: '100%' }} />
                    ) : (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#38bdf8', fontSize: 13 }}
                      >
                        📎 {att.fileName}
                      </a>
                    ),
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={readOnlyDueToFutureSchema}
                  onClick={() => void toggleUpvote(selectedItem.id)}
                  style={{
                    background: '#1e293b',
                    color: '#f8fafc',
                    border: '1px solid #334155',
                    borderRadius: 8,
                    padding: '6px 12px',
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  👍 同感 ({selectedItem.upvotes.length})
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyItemMarkdown()}
                  style={{
                    background: copiedLabel === 'item' ? '#16a34a' : '#1e293b',
                    color: '#f8fafc',
                    border: '1px solid #334155',
                    borderRadius: 8,
                    padding: '6px 12px',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  {copiedLabel === 'item' ? '✓ コピー済み' : 'MDコピー'}
                </button>
                <button
                  type="button"
                  disabled={readOnlyDueToFutureSchema}
                  onClick={() => void deleteItem(selectedItem.id)}
                  style={{
                    background: 'transparent',
                    color: '#f87171',
                    border: '1px solid #7f1d1d',
                    borderRadius: 8,
                    padding: '6px 12px',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  削除
                </button>
              </div>

              {/* コメントスレッド */}
              <div style={{ borderTop: '1px solid #1e293b', paddingTop: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                  コメント ({selectedItem.comments.length}件)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                  {selectedItem.comments.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        background: '#0f172a',
                        borderRadius: 8,
                        padding: '8px 10px',
                        fontSize: 13,
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>
                        {c.author.displayName} ・ {new Date(c.createdAt).toLocaleString('ja-JP')}
                      </div>
                      <div>{c.body}</div>
                    </div>
                  ))}
                </div>

                <form onSubmit={(e) => void handleSubmitReply(e)} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    placeholder="返信を入力（音声ボタンでも入力可能）..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    disabled={readOnlyDueToFutureSchema}
                    style={{
                      flex: 1,
                      background: '#0f172a',
                      color: '#f8fafc',
                      border: '1px solid #334155',
                      borderRadius: 8,
                      padding: '7px 10px',
                      fontSize: 13,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (replyVoice.isListening) replyVoice.stop();
                      else void replyVoice.start();
                    }}
                    style={{
                      background: replyVoice.isListening ? '#f59e0b' : '#1e293b',
                      color: '#fff',
                      border: '1px solid #334155',
                      borderRadius: 8,
                      padding: '7px 10px',
                      cursor: 'pointer',
                    }}
                    title="音声で返信"
                  >
                    🎤
                  </button>
                  <button
                    type="submit"
                    disabled={readOnlyDueToFutureSchema || !replyText.trim()}
                    style={{
                      background: '#0284c7',
                      color: '#fff',
                      border: 'none',
                      borderRadius: 8,
                      padding: '7px 14px',
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    返信
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
