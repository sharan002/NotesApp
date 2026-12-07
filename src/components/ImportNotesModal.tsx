import React, { useEffect, useState } from 'react';
import { FileArchive, FileText, FolderPlus, Upload, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { importNotesFromFiles } from '../lib/folderZipIO';

interface ImportNotesModalProps {
  isOpen: boolean;
  initialFolderId?: string;
  onClose: () => void;
}

export const ImportNotesModal: React.FC<ImportNotesModalProps> = ({
  isOpen,
  initialFolderId = '',
  onClose,
}) => {
  const { user, pages, folders, createFolder, importPagesToFolder } = useWorkspace();

  const [selectedFolderId, setSelectedFolderId] = useState(initialFolderId);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedFolderId(initialFolderId || '');
      setCreatingFolder(false);
      setNewFolderName('');
      setSelectedFiles([]);
      setErrorMsg(null);
      setIsImporting(false);
    }
  }, [isOpen, initialFolderId]);

  if (!isOpen) return null;

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    setSelectedFiles(files);
    setErrorMsg(null);
    e.target.value = '';
  };

  const handleImport = async () => {
    if (selectedFiles.length === 0) {
      setErrorMsg('Please select at least one .txt, .md, or .zip file.');
      return;
    }

    setIsImporting(true);
    setErrorMsg(null);
    try {
      let targetFolderId = selectedFolderId;
      if (creatingFolder && newFolderName.trim()) {
        targetFolderId = await createFolder(newFolderName.trim(), '📁');
      }

      const maxOrder = pages.reduce((m, p) => Math.max(m, p.order), -1);
      const ownerId = user ? user.uid : 'local_draft_user';
      const parsedPages = await importNotesFromFiles(
        selectedFiles,
        targetFolderId,
        ownerId,
        maxOrder + 1
      );

      if (parsedPages.length === 0) {
        setErrorMsg('No supported .txt or .md notes were found inside the selected files.');
        setIsImporting(false);
        return;
      }

      await importPagesToFolder(parsedPages, targetFolderId);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import notes.');
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import notes"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#222222] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Import Notes
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Import .txt, .md, or exported .zip folders and place them into any folder.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Destination Folder */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                Destination folder
              </label>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{creatingFolder ? 'Choose existing' : 'New folder'}</span>
              </button>
            </div>

            {creatingFolder ? (
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name (e.g. Old Diary 2024)"
                maxLength={120}
                className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191919] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:border-blue-500"
              />
            ) : (
              <select
                value={selectedFolderId}
                onChange={(e) => setSelectedFolderId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191919] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:border-blue-500"
              >
                <option value="">Private (No folder)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.icon} {f.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* File Selector */}
          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 bg-stone-50/70 dark:bg-[#1b1b1b] px-4 py-6 text-center cursor-pointer hover:border-stone-400 dark:hover:border-stone-500 transition-colors">
            <Upload className="w-6 h-6 text-stone-500" />
            <div className="text-sm font-medium text-stone-800 dark:text-stone-200">
              Choose .txt, .md, or .zip files
            </div>
            <div className="text-xs text-stone-400">
              Subfolders inside a .zip archive automatically become nested subpages
            </div>
            <input
              type="file"
              multiple
              accept=".txt,.md,.markdown,.text,.zip,text/plain,text/markdown,application/zip"
              onChange={handleFilesSelected}
              className="hidden"
            />
          </label>

          {selectedFiles.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-xl border border-stone-200 dark:border-stone-800 p-2.5">
              {selectedFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between gap-2 text-xs text-stone-700 dark:text-stone-300"
                >
                  <span className="flex items-center gap-2 truncate">
                    {file.name.toLowerCase().endsWith('.zip') ? (
                      <FileArchive className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                    )}
                    <span className="truncate">{file.name}</span>
                  </span>
                  <span className="text-stone-400 shrink-0">
                    {Math.max(1, Math.round(file.size / 1024))} KB
                  </span>
                </div>
              ))}
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-stone-100 dark:border-stone-800 bg-stone-50/70 dark:bg-[#1c1c1c]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isImporting || selectedFiles.length === 0}
            onClick={() => void handleImport()}
            className="px-4 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            {isImporting ? 'Importing…' : `Import ${selectedFiles.length || ''} File(s)`}
          </button>
        </div>
      </div>
    </div>
  );
};
