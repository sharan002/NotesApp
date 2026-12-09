import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/** True when `el` is the most recently opened dialog (so Escape closes only the top one). */
export function isTopDialog(el: HTMLElement | null): boolean {
  if (!el) return false;
  const all = document.querySelectorAll('[role="dialog"],[role="alertdialog"]');
  return all[all.length - 1] === el;
}

/** Shared modal shell: Escape closes, click outside closes, full-screen sheet on phones. */
export const Modal: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}> = ({ title, onClose, children, footer, wide }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTopDialog(boxRef.current)) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={onClose}>
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={`w-full ${
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md'
        } max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-2xl pb-safe`}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-stone-100 dark:border-stone-800">
          <h2 className="text-base font-semibold truncate">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-stone-100 dark:border-stone-800 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
};

export const primaryBtn =
  'px-3.5 py-2 rounded-lg text-sm font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:opacity-90 disabled:opacity-40 cursor-pointer';
export const secondaryBtn =
  'px-3.5 py-2 rounded-lg text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer';
export const inputCls =
  'w-full h-10 px-3 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sm outline-none focus:border-blue-500';

/** One-field prompt (rename, link URL, date…). */
export const PromptDialog: React.FC<{
  title: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  type?: string;
  confirmLabel?: string;
  extra?: React.ReactNode;
  onSubmit: (value: string) => void;
  onClose: () => void;
  allowEmpty?: boolean;
}> = ({ title, label, initialValue = '', placeholder, type = 'text', confirmLabel = 'Save', extra, onSubmit, onClose, allowEmpty }) => {
  const [value, setValue] = useState(initialValue);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      ref.current?.focus();
      if (type === 'text' || type === 'url') ref.current?.select();
    }, 30);
    return () => clearTimeout(t);
  }, [type]);
  const canSubmit = allowEmpty || value.trim().length > 0;
  const submit = () => {
    if (!canSubmit) return;
    onSubmit(value);
  };
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryBtn} disabled={!canSubmit} onClick={submit}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <label className="block">
        {label && <span className="block text-xs font-medium text-stone-500 mb-1.5">{label}</span>}
        <input
          ref={ref}
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
          className={inputCls}
        />
      </label>
      {extra}
    </Modal>
  );
};
