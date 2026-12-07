import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Maximize2,
  Mic,
  Music,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  loadAttachmentUrl,
  removeAttachment,
  saveAttachment,
  type AttachmentKind,
} from '../lib/attachmentStorage';
import { type BlockItem } from '../types/workspace';

interface AttachmentBlockProps {
  uid: string | null;
  pageId: string;
  block: BlockItem;
  kind: AttachmentKind;
  onUpdate: (patch: Partial<BlockItem>) => void;
  onDelete: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AttachmentBlock: React.FC<AttachmentBlockProps> = ({
  uid,
  pageId,
  block,
  kind,
  onUpdate,
  onDelete,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPdfPreview, setShowPdfPreview] = useState(true);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!block.attachmentId) {
      setObjectUrl(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    void loadAttachmentUrl({
      uid,
      attachmentId: block.attachmentId,
      fallbackMimeType: block.mimeType,
    })
      .then((res) => {
        if (!cancelled) {
          setObjectUrl(res?.url || null);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load attachment');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [uid, block.attachmentId, block.mimeType]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const handleFile = async (file: File) => {
    setErrorMsg(null);
    setUploading(true);
    try {
      const saved = await saveAttachment({
        uid,
        pageId,
        kind,
        file,
        fileName: file.name,
      });
      setObjectUrl(saved.objectUrl);
      onUpdate({
        attachmentId: saved.attachmentId,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        fileSize: saved.fileSize,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to attach file.');
    } finally {
      setUploading(false);
    }
  };

  const startVoiceRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setRecording(false);
        setRecordSeconds(0);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          setUploading(true);
          try {
            const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
            const saved = await saveAttachment({
              uid,
              pageId,
              kind: 'audio',
              file: blob,
              fileName: `voice-note-${stamp}.webm`,
            });
            setObjectUrl(saved.objectUrl);
            onUpdate({
              attachmentId: saved.attachmentId,
              fileName: saved.fileName,
              mimeType: saved.mimeType,
              fileSize: saved.fileSize,
            });
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to save recording');
          } finally {
            setUploading(false);
          }
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('Microphone access was denied or unavailable.');
    }
  };

  const stopVoiceRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleDeleteAttachment = async () => {
    if (block.attachmentId) {
      await removeAttachment(uid, block.attachmentId);
    }
    onDelete();
  };

  const acceptAttr =
    kind === 'image'
      ? 'image/*'
      : kind === 'audio'
      ? 'audio/*'
      : 'application/pdf,.pdf';

  // Empty upload state
  if (!block.attachmentId) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
        className="my-2 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 bg-stone-50/80 dark:bg-[#222221] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={acceptAttr}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />

        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191919] flex items-center justify-center shrink-0 text-stone-500">
            {kind === 'image' ? (
              <ImageIcon className="w-5 h-5" />
            ) : kind === 'audio' ? (
              <Music className="w-5 h-5" />
            ) : (
              <FileText className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-stone-800 dark:text-stone-100">
              {uploading
                ? 'Saving to offline & cloud storage…'
                : kind === 'image'
                ? 'Add an image'
                : kind === 'audio'
                ? 'Attach audio or record voice note'
                : 'Attach a PDF document'}
            </div>
            <div className="text-xs text-stone-400 dark:text-stone-500">
              Stored securely in Firebase · works offline (up to 7 MB)
            </div>
            {errorMsg && (
              <div className="text-xs text-red-600 dark:text-red-400 mt-1">{errorMsg}</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {kind === 'audio' && (
            recording ? (
              <button
                type="button"
                onClick={stopVoiceRecording}
                className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="tabular-nums">Stop ({recordSeconds}s)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={uploading}
                onClick={() => void startVoiceRecording()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191919] text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Record</span>
              </button>
            )
          )}
          <button
            type="button"
            disabled={uploading || recording}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Saving…' : 'Upload'}</span>
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Remove attachment placeholder"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-stone-400 hover:text-red-600 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // Loaded attachment views
  if (kind === 'image') {
    return (
      <div className="my-2.5 group/att space-y-1.5">
        <div className="relative rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#222] overflow-hidden">
          {loading ? (
            <div className="h-48 flex items-center justify-center text-xs text-stone-400">
              Loading image…
            </div>
          ) : objectUrl ? (
            <img
              src={objectUrl}
              alt={block.content || block.fileName || 'Attached image'}
              referrerPolicy="no-referrer"
              onClick={() => setLightboxOpen(true)}
              className="max-h-[480px] w-auto mx-auto object-contain cursor-zoom-in"
            />
          ) : (
            <div className="h-32 flex items-center justify-center text-xs text-stone-400 px-4 text-center">
              {errorMsg || 'Attachment unavailable offline until synced once.'}
            </div>
          )}

          <div className="absolute top-2.5 right-2.5 flex items-center gap-1 opacity-100 lg:opacity-0 group-hover/att:opacity-100 transition-opacity">
            {objectUrl && (
              <>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  title="Expand image"
                  aria-label="Expand image"
                  className="p-1.5 rounded-lg bg-black/65 text-white hover:bg-black/80 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <a
                  href={objectUrl}
                  download={block.fileName || 'image'}
                  title="Download image"
                  aria-label="Download image"
                  className="p-1.5 rounded-lg bg-black/65 text-white hover:bg-black/80"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleDeleteAttachment()}
              title="Remove image"
              aria-label="Remove image"
              className="p-1.5 rounded-lg bg-black/65 text-white hover:bg-red-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <input
          type="text"
          value={block.content}
          placeholder="Write a caption..."
          onChange={(e) => onUpdate({ content: e.target.value })}
          className="w-full bg-transparent text-xs text-stone-500 dark:text-stone-400 placeholder:text-stone-300 dark:placeholder:text-stone-600 focus:outline-none px-1"
        />

        {lightboxOpen && objectUrl && (
          <div
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close lightbox"
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={objectUrl}
              alt={block.content || block.fileName || 'Preview'}
              referrerPolicy="no-referrer"
              className="max-h-[90vh] max-w-[92vw] object-contain rounded-lg"
            />
          </div>
        )}
      </div>
    );
  }

  if (kind === 'audio') {
    return (
      <div className="my-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/80 dark:bg-[#222221] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#191919] border border-stone-200 dark:border-stone-700 flex items-center justify-center shrink-0 text-stone-600 dark:text-stone-300">
              <Music className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-stone-800 dark:text-stone-100 truncate">
                {block.fileName || 'Audio clip'}
              </div>
              <div className="text-xs text-stone-400 tabular-nums">
                {formatBytes(block.fileSize)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {objectUrl && (
              <a
                href={objectUrl}
                download={block.fileName || 'audio'}
                aria-label="Download audio"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800"
              >
                <Download className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleDeleteAttachment()}
              aria-label="Delete audio"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-400 hover:text-red-600 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="text-xs text-stone-400">Loading audio…</div>
        ) : objectUrl ? (
          <audio controls src={objectUrl} className="w-full h-10" />
        ) : (
          <div className="text-xs text-stone-400">
            {errorMsg || 'Audio cached on another device; connect once to load.'}
          </div>
        )}
      </div>
    );
  }

  // PDF attachment
  return (
    <div className="my-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/80 dark:bg-[#222221] overflow-hidden">
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#191919] border border-stone-200 dark:border-stone-700 flex items-center justify-center shrink-0 text-red-600 dark:text-red-400">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-stone-800 dark:text-stone-100 truncate">
              {block.fileName || 'Document.pdf'}
            </div>
            <div className="text-xs text-stone-400 tabular-nums">
              PDF · {formatBytes(block.fileSize)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {objectUrl && (
            <>
              <button
                type="button"
                onClick={() => setShowPdfPreview((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showPdfPreview ? 'Hide' : 'Preview'}</span>
              </button>
              <a
                href={objectUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open PDF in new tab"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
              <a
                href={objectUrl}
                download={block.fileName || 'document.pdf'}
                aria-label="Download PDF"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800"
              >
                <Download className="w-4 h-4" />
              </a>
            </>
          )}
          <button
            type="button"
            onClick={() => void handleDeleteAttachment()}
            aria-label="Delete PDF"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-400 hover:text-red-600 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="px-4 py-6 text-xs text-stone-400 border-t border-stone-200/70 dark:border-stone-800">
          Loading PDF…
        </div>
      ) : objectUrl && showPdfPreview ? (
        <iframe
          title={block.fileName || 'PDF Document'}
          src={objectUrl}
          className="w-full h-[420px] border-t border-stone-200/70 dark:border-stone-800 bg-white"
        />
      ) : !objectUrl ? (
        <div className="px-4 py-4 text-xs text-stone-400 border-t border-stone-200/70 dark:border-stone-800">
          {errorMsg || 'PDF stored in another session; connect once to load.'}
        </div>
      ) : null}
    </div>
  );
};
