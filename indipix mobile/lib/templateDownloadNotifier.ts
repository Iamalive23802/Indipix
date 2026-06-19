import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

export const TEMPLATE_DOWNLOAD_CHANNEL_ID = 'template-download';

const APP_TITLE = 'Indipix';

function immediateTrigger(): Notifications.NotificationTriggerInput {
  if (Platform.OS === 'android') {
    return { channelId: TEMPLATE_DOWNLOAD_CHANNEL_ID };
  }
  return null;
}

/** Android channel + ask alert permission once; failures are silent so downloads still run. */
export async function ensureTemplateDownloadNotificationSupport(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(TEMPLATE_DOWNLOAD_CHANNEL_ID, {
        name: 'Downloads',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    await Notifications.requestPermissionsAsync();
  } catch {
    /* non-fatal */
  }
}

export async function notifyTemplateDownloadStarting(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: APP_TITLE,
        subtitle: 'Download',
        body: 'Preparing your template image…',
        sound: false,
      },
      trigger: immediateTrigger(),
    });
  } catch {
    /* ignore */
  }
}

export async function notifyTemplateSavingToPhotos(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: APP_TITLE,
        subtitle: 'Download',
        body: 'Saving to your photo library…',
        sound: false,
      },
      trigger: immediateTrigger(),
    });
  } catch {
    /* ignore */
  }
}

export async function notifyTemplateDownloadSaved(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: APP_TITLE,
        subtitle: 'Download complete',
        body: 'Your image was saved — open Photos (or Gallery) to view it.',
        sound: true,
      },
      trigger: immediateTrigger(),
    });
  } catch {
    /* ignore */
  }
}

/** When we fall back to the system share sheet (no photo permission). */
export async function notifyTemplateDownloadShareFallback(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: APP_TITLE,
        subtitle: 'Save your image',
        body: 'Use “Save Image” or your preferred app from the share sheet to keep this picture.',
        sound: true,
      },
      trigger: immediateTrigger(),
    });
  } catch {
    /* ignore */
  }
}

export async function notifyTemplateDownloadFailed(message?: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: APP_TITLE,
        subtitle: 'Download failed',
        body: message?.trim()
          ? message
          : 'Something went wrong. Try again after allowing Photos access.',
        sound: true,
      },
      trigger: immediateTrigger(),
    });
  } catch {
    /* ignore */
  }
}
