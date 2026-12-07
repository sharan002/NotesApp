import React from 'react';
import { X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { PAGE_TEMPLATES, type PageTemplate } from '../lib/starterPages';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({ isOpen, onClose }) => {
  const { createPage } = useWorkspace();

  if (!isOpen) return null;

  const handleUseTemplate = async (tpl: PageTemplate) => {
    await createPage({ template: tpl });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Page templates"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#222222] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200/80 dark:border-stone-800">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Templates
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Start a structured page instantly, online or offline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-5 max-h-[70vh] overflow-y-auto">
          {PAGE_TEMPLATES.map((tpl) => {
            const previewBlocks = tpl.blocks().slice(0, 3);
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => void handleUseTemplate(tpl)}
                className="flex flex-col justify-between text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-[#1b1b1b] hover:border-stone-400 dark:hover:border-stone-600 p-4 transition-colors cursor-pointer"
              >
                <div>
                  <div className="flex items-center gap-2.5 mb-2">
                    <span className="text-2xl leading-none">{tpl.icon}</span>
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {tpl.name}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mb-3">
                    {tpl.description}
                  </p>
                </div>
                <div className="space-y-1 pt-2 border-t border-stone-200/70 dark:border-stone-800 text-[11px] text-stone-400 truncate">
                  {previewBlocks.map((b) => (
                    <div key={b.id} className="truncate">
                      {b.content || 'Empty paragraph'}
                    </div>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
