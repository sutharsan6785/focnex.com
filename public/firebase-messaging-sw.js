/*
 * FocusAI Background Push & Notification Service Worker Blueprint
 *
 * Prepared for Firebase Cloud Messaging (FCM) + Scheduled Cloud Functions / Cloud Tasks.
 * When FCM Web Push (VAPID key) is configured in Firebase Console and a scheduled backend
 * job dispatches push messages for due Firestore reminders, this worker receives background
 * push events even when all FocusAI browser tabs are closed.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'FocusAI Reminder',
    body: 'You have a scheduled reminder.',
    reminderId: '',
    category: 'General',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      const notif = parsed.notification || parsed.data || parsed;
      payload = {
        title: notif.title || payload.title,
        body: notif.body || payload.body,
        reminderId: (parsed.data && parsed.data.reminderId) || notif.reminderId || '',
        category: (parsed.data && parsed.data.category) || notif.category || 'General',
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    tag: payload.reminderId ? `focusai-reminder-${payload.reminderId}` : 'focusai-reminder',
    renotify: false,
    requireInteraction: true,
    data: {
      reminderId: payload.reminderId,
      url: '/',
    },
    actions: [
      { action: 'complete', title: 'Mark Completed' },
      { action: 'snooze', title: 'Snooze 15m' },
    ],
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const action = event.action || 'open';
  const reminderId = (event.notification.data && event.notification.data.reminderId) || '';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'FOCUSAI_NOTIFICATION_ACTION',
            action,
            reminderId,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        const targetUrl = reminderId
          ? `/?reminderId=${encodeURIComponent(reminderId)}&action=${encodeURIComponent(action)}`
          : '/';
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
