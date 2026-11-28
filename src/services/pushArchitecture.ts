import { BrowserPermissionState } from '../types';

export interface NotificationCapability {
  supported: boolean;
  permission: BrowserPermissionState;
  serviceWorkerSupported: boolean;
  pushManagerSupported: boolean;
  isSecureContext: boolean;
}

export function getNotificationCapability(): NotificationCapability {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const permission: BrowserPermissionState = supported
    ? (Notification.permission as BrowserPermissionState)
    : 'unsupported';

  return {
    supported,
    permission,
    serviceWorkerSupported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    pushManagerSupported: typeof window !== 'undefined' && 'PushManager' in window,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
  };
}

export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result as BrowserPermissionState;
  } catch {
    return (Notification.permission as BrowserPermissionState) || 'denied';
  }
}

export async function registerFocusServiceWorker(): Promise<{
  registered: boolean;
  scope?: string;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { registered: false, error: 'Service Workers are not supported in this browser.' };
  }
  try {
    const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/',
    });
    return { registered: true, scope: reg.scope };
  } catch (err) {
    return {
      registered: false,
      error: err instanceof Error ? err.message : 'Unable to register service worker.',
    };
  }
}

export function showBrowserDesktopNotification(params: {
  title: string;
  body: string;
  tag: string;
  onClick?: () => void;
}): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  try {
    const notif = new Notification(params.title, {
      body: params.body,
      tag: params.tag,
      requireInteraction: true,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
      params.onClick?.();
    };
    return true;
  } catch {
    return false;
  }
}
