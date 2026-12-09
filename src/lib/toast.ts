/** Tiny app-wide notification bus (no React dependency). */
export type ToastKind = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  action?: { label: string; run: () => void };
}

type Listener = (toasts: ToastItem[]) => void;

let toasts: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const recent = new Map<string, number>();

function emit() {
  for (const l of listeners) l(toasts);
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  listener(toasts);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function push(kind: ToastKind, message: string, action?: ToastItem['action'], durationMs?: number) {
  const key = `${kind}:${message}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last && now - last < 4000) return;
  recent.set(key, now);
  const item: ToastItem = { id: nextId++, kind, message, action };
  toasts = [...toasts.slice(-3), item];
  emit();
  const ms = durationMs ?? (kind === 'error' ? 7000 : 3500);
  setTimeout(() => dismissToast(item.id), ms);
}

export const toast = {
  info: (message: string, action?: ToastItem['action']) => push('info', message, action),
  success: (message: string, action?: ToastItem['action']) => push('success', message, action),
  error: (message: string, action?: ToastItem['action']) => push('error', message, action),
};

/** Converts any thrown value into a short, human readable message. */
export function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code = (error as { code?: string } | null)?.code || '';
  if (code.includes('permission-denied') || raw.includes('permission')) {
    return 'The server refused this change (permission denied).';
  }
  if (code.includes('resource-exhausted') || raw.includes('quota')) {
    return 'Storage quota reached. Try again later or free up space.';
  }
  if (code.includes('invalid-argument') && raw.toLowerCase().includes('size')) {
    return 'This note is too large to sync. Split it into smaller notes.';
  }
  if (code.includes('unavailable') || raw.includes('offline')) {
    return 'You are offline. Changes are saved on this device and will sync later.';
  }
  return raw ? raw.slice(0, 180) : 'Something went wrong.';
}
