export function canUseWebNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!canUseWebNotifications()) return 'unsupported';
  return Notification.permission;
}

interface CapacitorLocalNotificationsPlugin {
  requestPermissions?: () => Promise<{ display?: string }>;
  schedule?: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      schedule?: { at: Date; allowWhileIdle?: boolean };
      smallIcon?: string;
    }>;
  }) => Promise<unknown>;
  cancel?: (options: { notifications: Array<{ id: number }> }) => Promise<unknown>;
}

function getCapacitorLocalNotifications(): CapacitorLocalNotificationsPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        LocalNotifications?: CapacitorLocalNotificationsPlugin;
      };
    };
  }).Capacitor;
  return cap?.Plugins?.LocalNotifications || null;
}

export function stableNotificationNumericId(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 2147483000 || 1;
}

export async function requestReminderNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  const nativePlugin = getCapacitorLocalNotifications();
  if (nativePlugin?.requestPermissions) {
    try {
      await nativePlugin.requestPermissions();
    } catch {
      // Ignore native plugin error and continue to web permission check
    }
  }

  if (!canUseWebNotifications()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function scheduleNativeApkNotification(
  blockId: string,
  title: string,
  body: string,
  triggerAtMs: number
): Promise<void> {
  const nativePlugin = getCapacitorLocalNotifications();
  if (!nativePlugin?.schedule) return;
  if (triggerAtMs <= Date.now()) return;

  try {
    await nativePlugin.schedule({
      notifications: [
        {
          id: stableNotificationNumericId(blockId),
          title,
          body,
          schedule: {
            at: new Date(triggerAtMs),
            allowWhileIdle: true,
          },
        },
      ],
    });
  } catch {
    // Native notification bridge optional outside Capacitor APK shell
  }
}

export async function cancelNativeApkNotification(blockId: string): Promise<void> {
  const nativePlugin = getCapacitorLocalNotifications();
  if (!nativePlugin?.cancel) return;
  try {
    await nativePlugin.cancel({
      notifications: [{ id: stableNotificationNumericId(blockId) }],
    });
  } catch {
    // Ignore
  }
}

export function playReminderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now); // D5
    osc1.frequency.setValueAtTime(880, now + 0.12); // A5
    gain1.gain.setValueAtTime(0.08, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.46);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore autoplay restriction or missing Web Audio API
  }
}

export async function triggerReminderNotification(
  title: string,
  body: string,
  tag: string
): Promise<void> {
  playReminderChime();

  if (canUseWebNotifications() && Notification.permission === 'granted') {
    const opts: NotificationOptions = {
      body: body || 'Daily diary block reminder',
      tag,
      icon: './pwa-192x192.png',
      badge: './pwa-192x192.png',
    };

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, opts);
          return;
        }
      }
      new Notification(title, opts);
    } catch {
      // Fallback handled by in-app foreground banner
    }
  }
}

export function formatReminderDateTime(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${time}`;

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow =
    date.getFullYear() === tomorrow.getFullYear() &&
    date.getMonth() === tomorrow.getMonth() &&
    date.getDate() === tomorrow.getDate();
  if (isTomorrow) return `Tomorrow, ${time}`;

  const dayStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dayStr}, ${time}`;
}

function toIcsUtc(ms: number): string {
  const d = new Date(ms);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function downloadReminderIcs(title: string, description: string, triggerAtMs: number): void {
  const uid = `folio-${triggerAtMs}-${Math.random().toString(36).slice(2, 8)}@folio.app`;
  const start = toIcsUtc(triggerAtMs);
  const end = toIcsUtc(triggerAtMs + 15 * 60 * 1000);
  const escapeIcs = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Folio//Daily Diary Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toIcsUtc(Date.now())}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${escapeIcs(title || 'Folio Note Reminder')}`,
    `DESCRIPTION:${escapeIcs(description || 'Diary reminder from Folio')}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT0M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcs(title || 'Folio Note Reminder')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(title || 'folio-reminder').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
