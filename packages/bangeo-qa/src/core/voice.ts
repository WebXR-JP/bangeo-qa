import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceTranscriptMeta } from './schema';

/**
 * Web Speech API の最小型定義（ブラウザ間の接頭辞差異を吸収）
 */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as
    | SpeechRecognitionConstructor
    | null;
}

export interface VoiceInputOptions {
  /** 音声認識言語（デフォルト: 'ja-JP'） */
  lang?: string;
  /** true の場合、文字起こしと同時に音声ファイル(File)も録音します */
  recordAudio?: boolean;
  /** 認識が確定または途中更新されたときのコールバック */
  onTranscriptChange?: (transcript: string, isFinal: boolean) => void;
}

export interface VoiceInputResult {
  transcript: string;
  interimTranscript: string;
  isListening: boolean;
  isSupported: boolean;
  isAudioRecordingSupported: boolean;
  error: string | null;
  confidence?: number;
  recordedAudioFile: File | null;
  durationSec: number;
  start: () => Promise<void>;
  stop: () => void;
  reset: () => void;
  toMeta: (audioAttachmentId?: string) => VoiceTranscriptMeta | undefined;
}

/**
 * WebXR / デスクトップ共通の音声文字起こし＆任意音声録音フック
 *
 * WebXRセッション中でもブラウザの Web Speech API + MediaRecorder で
 * VRセッションを終了させずに音声入力→文字起こしを行えます。
 */
export function useVoiceInput(options: VoiceInputOptions = {}): VoiceInputResult {
  const lang = options.lang ?? 'ja-JP';
  const recordAudio = options.recordAudio ?? false;

  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<number | undefined>(undefined);
  const [recordedAudioFile, setRecordedAudioFile] = useState<File | null>(null);
  const [durationSec, setDurationSec] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const finalTranscriptRef = useRef<string>('');
  const onTranscriptChangeRef = useRef(options.onTranscriptChange);
  onTranscriptChangeRef.current = options.onTranscriptChange;

  const isSupported = getSpeechRecognitionCtor() !== null;
  const isAudioRecordingSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const cleanupMedia = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    cleanupMedia();
    setIsListening(false);
    setInterimTranscript('');
    if (startedAtRef.current > 0) {
      setDurationSec(Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)));
      startedAtRef.current = 0;
    }
  }, [cleanupMedia]);

  const start = useCallback(async () => {
    setError(null);
    const Ctor = getSpeechRecognitionCtor();

    if (!Ctor && !recordAudio) {
      setError('このブラウザは Web Speech API（音声文字起こし）に対応していません。');
      return;
    }

    stop();
    startedAtRef.current = Date.now();
    chunksRef.current = [];
    setRecordedAudioFile(null);

    // 任意の音声録音（MediaRecorder）
    if (recordAudio && isAudioRecordingSupported) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        const recorder = new MediaRecorder(stream, { mimeType });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };
        recorder.onstop = () => {
          if (chunksRef.current.length > 0) {
            const blob = new Blob(chunksRef.current, { type: mimeType });
            const file = new File([blob], `qa-voice-${Date.now()}.webm`, { type: mimeType });
            setRecordedAudioFile(file);
          }
        };
        recorder.start();
      } catch (err) {
        setError(
          err instanceof Error
            ? `マイクの取得に失敗しました: ${err.message}`
            : 'マイクの取得に失敗しました。',
        );
      }
    }

    // Web Speech API リアルタイム文字起こし
    if (Ctor) {
      try {
        const recognition = new Ctor();
        recognition.lang = lang;
        recognition.continuous = true;
        recognition.interimResults = true;

        recognition.onresult = (event) => {
          let finalAddition = '';
          let interim = '';
          let lastConfidence: number | undefined;

          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            const alt = result[0];
            if (!alt) continue;
            if (result.isFinal) {
              finalAddition += alt.transcript;
              lastConfidence = alt.confidence;
            } else {
              interim += alt.transcript;
            }
          }

          if (finalAddition) {
            finalTranscriptRef.current = finalTranscriptRef.current
              ? `${finalTranscriptRef.current} ${finalAddition}`.trim()
              : finalAddition.trim();
            setTranscript(finalTranscriptRef.current);
            if (lastConfidence !== undefined) {
              setConfidence(lastConfidence);
            }
            onTranscriptChangeRef.current?.(finalTranscriptRef.current, true);
          }

          setInterimTranscript(interim);
          if (interim) {
            const combined = `${finalTranscriptRef.current} ${interim}`.trim();
            onTranscriptChangeRef.current?.(combined, false);
          }
        };

        recognition.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setError('マイクの使用が許可されていません。ブラウザの権限設定を確認してください。');
          } else if (ev.error === 'no-speech') {
            setError('音声が検出されませんでした。もう一度お話しください。');
          } else if (ev.error !== 'aborted') {
            setError(`音声認識エラー: ${ev.error}`);
          }
          setIsListening(false);
        };

        recognition.onend = () => {
          setIsListening(false);
          setInterimTranscript('');
        };

        recognitionRef.current = recognition;
        recognition.start();
        setIsListening(true);
      } catch (err) {
        setError(
          err instanceof Error ? `音声認識の開始に失敗しました: ${err.message}` : '音声認識エラー',
        );
        cleanupMedia();
      }
    } else if (recordAudio && mediaRecorderRef.current) {
      setIsListening(true);
    }
  }, [cleanupMedia, isAudioRecordingSupported, lang, recordAudio, stop]);

  const reset = useCallback(() => {
    stop();
    finalTranscriptRef.current = '';
    setTranscript('');
    setInterimTranscript('');
    setError(null);
    setConfidence(undefined);
    setRecordedAudioFile(null);
    setDurationSec(0);
  }, [stop]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  const toMeta = useCallback(
    (audioAttachmentId?: string): VoiceTranscriptMeta | undefined => {
      const full = `${transcript} ${interimTranscript}`.trim();
      if (!full) return undefined;
      return {
        transcript: full,
        language: lang,
        confidence,
        audioAttachmentId,
      };
    },
    [confidence, interimTranscript, lang, transcript],
  );

  return {
    transcript,
    interimTranscript,
    isListening,
    isSupported,
    isAudioRecordingSupported,
    error,
    confidence,
    recordedAudioFile,
    durationSec,
    start,
    stop,
    reset,
    toMeta,
  };
}
