/** Image and file-attachment nodes. Attachment bytes live in IndexedDB / Firestore and are referenced by id. */
import React, { useEffect, useState } from 'react';
import { mergeAttributes, Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { Download, ExternalLink, FileAudio, FileText, ImageOff, Loader2, Paperclip, Trash2 } from 'lucide-react';
import { loadAttachmentUrl } from '../../lib/attachmentStorage';

export interface AttachmentNodeOptions {
  getUid: () => string | null;
}

function useAttachmentUrl(attachmentId: string | null, uid: string | null, mime?: string) {
  const [state, setState] = useState<{ url: string | null; loading: boolean; failed: boolean }>({
    url: null,
    loading: Boolean(attachmentId),
    failed: false,
  });
  useEffect(() => {
    if (!attachmentId) {
      setState({ url: null, loading: false, failed: false });
      return;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true, failed: false }));
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      loadAttachmentUrl({ uid, attachmentId, fallbackMimeType: mime })
        .then((res) => {
          if (!alive) return;
          if (res?.url) setState({ url: res.url, loading: false, failed: false });
          else if (tries++ < 3) timer = setTimeout(attempt, 2500 * tries);
          else setState({ url: null, loading: false, failed: true });
        })
        .catch(() => alive && setState({ url: null, loading: false, failed: true }));
    };
    attempt();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [attachmentId, uid, mime]);
  return state;
}

function formatSize(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Image
// ---------------------------------------------------------------------------

const WIDTHS = [
  { label: 'S', value: '33%' },
  { label: 'M', value: '50%' },
  { label: 'L', value: '75%' },
  { label: 'Full', value: '100%' },
];

const ImageView: React.FC<ReactNodeViewProps> = ({ node, selected, updateAttributes, deleteNode, extension, editor }) => {
  const { attachmentId, src, alt, width } = node.attrs as {
    attachmentId: string | null;
    src: string | null;
    alt: string;
    width: string | null;
  };
  const uid = (extension.options as AttachmentNodeOptions).getUid();
  const { url, loading, failed } = useAttachmentUrl(attachmentId, uid);
  const finalUrl = attachmentId ? url : src;
  const editable = editor.isEditable;

  return (
    <NodeViewWrapper className="folio-image my-3" data-drag-handle="">
      <div className="relative inline-block max-w-full" style={{ width: width || undefined }}>
        {finalUrl ? (
          <img
            src={finalUrl}
            alt={alt || ''}
            draggable={false}
            loading="lazy"
            className={`block max-w-full h-auto rounded-lg ${selected ? 'ring-2 ring-blue-500' : ''}`}
            style={{ width: width ? '100%' : undefined }}
          />
        ) : (
          <div
            className={`flex items-center gap-2 px-4 py-6 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 text-sm text-stone-500 ${
              selected ? 'ring-2 ring-blue-500' : ''
            }`}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageOff className="w-4 h-4" />}
            {loading ? 'Loading image…' : failed ? 'Image not available on this device yet' : 'Image'}
          </div>
        )}
        {selected && editable && (
          <div
            contentEditable={false}
            className="absolute top-2 right-2 flex items-center gap-0.5 rounded-lg bg-white/95 dark:bg-stone-900/95 shadow border border-stone-200 dark:border-stone-700 p-0.5 text-xs"
          >
            {WIDTHS.map((w) => (
              <button
                key={w.value}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => updateAttributes({ width: w.value })}
                className={`px-2 py-1 rounded ${
                  (width || '100%') === w.value ? 'bg-stone-200 dark:bg-stone-700' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                {w.label}
              </button>
            ))}
            {finalUrl && (
              <a
                href={finalUrl}
                download={alt || 'image'}
                title="Download"
                className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <Download className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              title="Remove image"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => deleteNode()}
              className="p-1 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const FolioImage = Node.create<AttachmentNodeOptions>({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { getUid: () => null };
  },

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (el) => {
          const src = el.getAttribute('src');
          return src && /^(https?:)?\/\//i.test(src) ? src : null;
        },
      },
      alt: { default: '' },
      title: { default: null },
      attachmentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-attachment-id'),
        renderHTML: (attrs) => (attrs.attachmentId ? { 'data-attachment-id': attrs.attachmentId } : {}),
      },
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-width') || null,
        renderHTML: (attrs) => (attrs.width ? { 'data-width': attrs.width, style: `width:${attrs.width}` } : {}),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'img',
        getAttrs: (el) => {
          const node = el as HTMLElement;
          const id = node.getAttribute('data-attachment-id');
          const src = node.getAttribute('src') || '';
          // Inline base64 images would bloat the note; they are uploaded as attachments by the paste handler.
          if (!id && !/^(https?:)?\/\//i.test(src)) return false;
          return null;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});

// ---------------------------------------------------------------------------
// File attachment (PDF, audio, any file)
// ---------------------------------------------------------------------------

const FileView: React.FC<ReactNodeViewProps> = ({ node, selected, deleteNode, extension, editor }) => {
  const { attachmentId, kind, fileName, mimeType, fileSize } = node.attrs as {
    attachmentId: string | null;
    kind: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
  };
  const uid = (extension.options as AttachmentNodeOptions).getUid();
  const { url, loading, failed } = useAttachmentUrl(attachmentId, uid, mimeType);
  const Icon = kind === 'audio' ? FileAudio : kind === 'pdf' ? FileText : Paperclip;

  return (
    <NodeViewWrapper className="my-3" data-drag-handle="">
      <div
        contentEditable={false}
        className={`rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/60 p-3 ${
          selected ? 'ring-2 ring-blue-500' : ''
        }`}
      >
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-stone-500" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium truncate">{fileName || 'Attachment'}</div>
            <div className="text-xs text-stone-500">
              {loading ? 'Loading…' : failed ? 'Not available on this device yet' : formatSize(fileSize) || mimeType}
            </div>
          </div>
          {url && (
            <>
              {kind !== 'audio' && (
                <button
                  type="button"
                  title="Open"
                  onClick={() => window.open(url, '_blank', 'noopener')}
                  className="p-2 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-800"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
              )}
              <a
                href={url}
                download={fileName || 'attachment'}
                title="Download"
                className="p-2 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-800"
              >
                <Download className="w-4 h-4" />
              </a>
            </>
          )}
          {editor.isEditable && (
            <button
              type="button"
              title="Remove attachment"
              onClick={() => deleteNode()}
              className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
        {kind === 'audio' && url && <audio controls preload="metadata" src={url} className="mt-3 w-full" />}
      </div>
    </NodeViewWrapper>
  );
};

export const FileAttachment = Node.create<AttachmentNodeOptions>({
  name: 'fileAttachment',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { getUid: () => null };
  },

  addAttributes() {
    return {
      attachmentId: { default: null, parseHTML: (el) => el.getAttribute('data-attachment-id'), renderHTML: (a) => ({ 'data-attachment-id': a.attachmentId }) },
      kind: { default: 'file', parseHTML: (el) => el.getAttribute('data-kind') || 'file', renderHTML: (a) => ({ 'data-kind': a.kind }) },
      fileName: { default: '', parseHTML: (el) => el.getAttribute('data-file-name') || '', renderHTML: (a) => ({ 'data-file-name': a.fileName }) },
      mimeType: { default: '', parseHTML: (el) => el.getAttribute('data-mime-type') || '', renderHTML: (a) => ({ 'data-mime-type': a.mimeType }) },
      fileSize: {
        default: 0,
        parseHTML: (el) => Number(el.getAttribute('data-file-size')) || 0,
        renderHTML: (a) => ({ 'data-file-size': String(a.fileSize || 0) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="file-attachment"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const name = String(HTMLAttributes['data-file-name'] || 'Attachment');
    return ['div', mergeAttributes({ 'data-type': 'file-attachment' }, HTMLAttributes), `📎 ${name}`];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FileView);
  },
});
