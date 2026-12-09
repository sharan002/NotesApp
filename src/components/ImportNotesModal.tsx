import React, { useCallback, useMemo, useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { buildFolderChildrenMap, sortFolders } from '../lib/folderTree';
import { importNotesFromFiles, readBackupZip } from '../lib/folderZipIO';
import { describeError, toast } from '../lib/toast';
import { LOCAL_OWNER } from '../lib/localDraftStorage';
import { Modal, primaryBtn, secondaryBtn } from './Dialog';

const ACCEPT = '.txt,.md,.markdown,.html,.htm,.docx,.zip,text/plain,text/markdown,text/html';

/** Imports files (txt / md / html / docx / zip / Folio backup) into a folder. */
export function useImporter() {
  const { user, pages, importContent, restoreBackup } = useWorkspace();
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  return useCallback(
    async (files: File[], folderId: string): Promise<number> => {
      const ownerId = user?.uid || LOCAL_OWNER;
      const startOrder = pagesRef.current.reduce((m, p) => Math.max(m, p.order), -1) + 1;
      let imported = 0;
      const regular: File[] = [];
      for (const file of files) {
        if (/\.zip$/i.test(file.name)) {
          const buf = await file.arrayBuffer();
          const plan = await readBackupZip(buf, ownerId, folderId, startOrder).catch(() => null);
          if (plan) {
            await restoreBackup(plan);
            imported += plan.pages.length;
            toast.success(`Restored ${plan.pages.length} page(s) from backup`);
            continue;
          }
        }
        regular.push(file);
      }
      if (regular.length) {
        const result = await importNotesFromFiles(regular, folderId, ownerId, startOrder + imported);
        importContent(result, folderId);
        imported += result.pages.length;
        if (result.pages.length) toast.success(`Imported ${result.pages.length} page(s)`);
        if (result.skipped.length) {
          toast.info(`Skipped ${result.skipped.length} unsupported file(s): ${result.skipped.slice(0, 3).join(', ')}${result.skipped.length > 3 ? '…' : ''}`);
        }
      }
      if (!imported && !regular.length) toast.info('Nothing to import.');
      return imported;
    },
    [user, importContent, restoreBackup]
  );
}

export function useFolderOptions() {
  const { folders } = useWorkspace();
  return useMemo(() => {
    const map = buildFolderChildrenMap(folders);
    const out: { id: string; label: string }[] = [];
    const seen = new Set<string>();
    const visit = (parent: string, depth: number) => {
      for (const f of sortFolders(map.get(parent) || [], 'manual')) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        out.push({ id: f.id, label: `${'   '.repeat(depth)}${f.name}` });
        visit(f.id, depth + 1);
      }
    };
    visit('', 0);
    return out;
  }, [folders]);
}

export const ImportNotesModal: React.FC<{ initialFolderId: string; onClose: () => void }> = ({ initialFolderId, onClose }) => {
  const runImport = useImporter();
  const folderOptions = useFolderOptions();
  const [folderId, setFolderId] = useState(initialFolderId);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const start = async () => {
    if (!files.length) return;
    setBusy(true);
    try {
      await runImport(files, folderId);
      onClose();
    } catch (error) {
      toast.error(`Import failed: ${describeError(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Import notes"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className={secondaryBtn} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryBtn} disabled={busy || !files.length} onClick={() => void start()}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin inline" /> : `Import ${files.length || ''}`}
          </button>
        </>
      }
    >
      <p className="text-sm text-stone-500 mb-3">
        Text (.txt), Markdown (.md), web pages (.html), Word (.docx), or a .zip of them — folders inside a zip become folders.
        A Folio backup zip is restored with all its pages and attachments.
      </p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="w-full rounded-xl border-2 border-dashed border-stone-200 dark:border-stone-700 p-6 text-center hover:bg-stone-50 dark:hover:bg-stone-800/50"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setFiles(Array.from(e.dataTransfer.files || []));
        }}
      >
        <FileUp className="w-6 h-6 mx-auto text-stone-400" />
        <div className="mt-2 text-sm font-medium">{files.length ? `${files.length} file(s) selected` : 'Choose files or drop them here'}</div>
        {files.length > 0 && <div className="mt-1 text-xs text-stone-500 truncate">{files.map((f) => f.name).join(', ')}</div>}
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          setFiles(Array.from(e.target.files || []));
          e.target.value = '';
        }}
      />
      <label className="block mt-4">
        <span className="block text-xs font-medium text-stone-500 mb-1.5">Put them in</span>
        <select
          value={folderId}
          onChange={(e) => setFolderId(e.target.value)}
          className="w-full h-10 px-2 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sm"
        >
          <option value="">No folder (Pages)</option>
          {folderOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </Modal>
  );
};
