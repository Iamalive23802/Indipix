import { Platform, Alert } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import { cacheDirectory, documentDirectory, downloadAsync } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '@/lib/api';
import {
  ensureTemplateDownloadNotificationSupport,
  notifyTemplateDownloadFailed,
  notifyTemplateDownloadSaved,
  notifyTemplateDownloadShareFallback,
  notifyTemplateDownloadStarting,
  notifyTemplateSavingToPhotos,
} from '@/lib/templateDownloadNotifier';

const DOWNLOADED_TEMPLATES_KEY_PREFIX = 'chitrakala_downloaded_templates_v1_';

type DownloadedTemplateEntry = {
  id: string;
  name: string;
  file_url?: string | null;
  category_slug?: string | null;
  aspect_ratio?: string | null;
  downloaded_at: number;
};

export type TemplateDownloadInput = {
  id: string;
  name: string;
  file_url?: string | null;
  category_slug?: string | null;
  aspect_ratio?: string | null;
};

async function storeDownloadedTemplateLocally(
  userId: string | null | undefined,
  template: TemplateDownloadInput
): Promise<void> {
  try {
    const key = `${DOWNLOADED_TEMPLATES_KEY_PREFIX}${userId || 'anonymous'}`;
    const existingRaw = await AsyncStorage.getItem(key);
    const existing: DownloadedTemplateEntry[] = existingRaw ? JSON.parse(existingRaw) : [];
    const now = Date.now();
    const entry: DownloadedTemplateEntry = {
      id: String(template.id),
      name: template.name,
      file_url: template.file_url ?? null,
      category_slug: template.category_slug ?? null,
      aspect_ratio: template.aspect_ratio ?? null,
      downloaded_at: now,
    };
    const withoutDup = existing.filter((e) => String(e.id) !== String(entry.id));
    const next = [entry, ...withoutDup].slice(0, 100);
    await AsyncStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/** Local Downloads list + server record — same bookkeeping as Use Template after any successful export path. */
export async function persistTemplateDownloadLedger(
  userId: string | null | undefined,
  template: TemplateDownloadInput
): Promise<void> {
  await storeDownloadedTemplateLocally(userId, template);
  try {
    await api.recordTemplateDownload(String(template.id), userId ?? null);
  } catch {
    /* ignore */
  }
}

function guessMime(ext: string): string {
  const e = ext.toLowerCase();
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
  if (e === 'webp') return 'image/webp';
  return 'image/png';
}

/** Same Photos + notifications + ledger path as TemplateEditor Download (must run only on native). */
export type TemplateImageDownloadOutcome = 'saved' | 'share' | 'failed';

export async function finalizeTemplateImageDownloadNative(params: {
  localUri: string;
  mimeType: string;
  template: TemplateDownloadInput;
  userId?: string | null;
  shareDialogTitle?: string;
}): Promise<TemplateImageDownloadOutcome> {
  const { localUri, mimeType, template, userId } = params;
  const dialogTitle = params.shareDialogTitle ?? 'Save your template';

  await notifyTemplateSavingToPhotos();

  let writePerm = await MediaLibrary.getPermissionsAsync(true, ['photo']);
  if (writePerm.status !== 'granted') {
    writePerm = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
  }

  let savedDirectly = false;
  if (writePerm.status === 'granted') {
    try {
      await MediaLibrary.saveToLibraryAsync(localUri);
      savedDirectly = true;
    } catch (e) {
      console.error('saveToLibraryAsync failed:', e);
    }
  }

  const shareAvailable = await Sharing.isAvailableAsync();

  if (savedDirectly) {
    await notifyTemplateDownloadSaved();
    Alert.alert('Saved', 'Your image was saved to your photo library.');
    await persistTemplateDownloadLedger(userId, template);
    return 'saved';
  }

  if (shareAvailable) {
    await notifyTemplateDownloadShareFallback();
    await Sharing.shareAsync(localUri, {
      mimeType,
      dialogTitle,
    });
    Alert.alert(
      'Finish saving',
      'Photo access was unavailable or saving failed. Use “Save Image” (or Photos) from the share sheet to keep your picture.'
    );
    await persistTemplateDownloadLedger(userId, template);
    return 'share';
  }

  await notifyTemplateDownloadFailed('Sharing is unavailable and Photos access is required.');
  Alert.alert(
    'Error',
    'Allow Indipix to save photos, or enable sharing so you can export this template.'
  );
  return 'failed';
}

/**
 * Downloads the template’s source file (from `file_url`) and opens the system share / save sheet on native,
 * or triggers a browser file download on web. Records server download + local “Downloads” list.
 */
export async function downloadTemplateSourceFile(params: {
  template: TemplateDownloadInput;
  userId?: string | null;
  resolveFileUrl: (fileUrl: string) => string;
}): Promise<void> {
  const { template, userId, resolveFileUrl } = params;
  if (!template.file_url) {
    throw new Error('This template has no file to download.');
  }

  const url = resolveFileUrl(template.file_url);

  if (Platform.OS === 'web') {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    const safe = template.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 80) || 'template';
    a.download = `${safe}_${template.id}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objectUrl);
    await persistTemplateDownloadLedger(userId, template);
    Alert.alert('Downloaded', 'Your browser should save the template image.');
    return;
  }

  const safeBase = template.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 60) || 'template';
  const pathPart = template.file_url.split('?')[0] || '';
  const extFromPath = pathPart.includes('.') ? pathPart.split('.').pop() || 'png' : 'png';
  const ext = /^[a-zA-Z0-9]+$/.test(extFromPath) ? extFromPath : 'png';
  const baseDir = cacheDirectory || documentDirectory;
  if (!baseDir) {
    throw new Error('File storage is not available on this device.');
  }
  const dest = `${baseDir}${safeBase}_${template.id}.${ext}`;

  await ensureTemplateDownloadNotificationSupport();
  await notifyTemplateDownloadStarting();

  try {
    const result = await downloadAsync(url, dest);
    const mime = guessMime(ext);
    await finalizeTemplateImageDownloadNative({
      localUri: result.uri,
      mimeType: mime,
      template,
      userId,
      shareDialogTitle: 'Save your template',
    });
  } catch (e) {
    console.error('downloadTemplateSourceFile:', e);
    await notifyTemplateDownloadFailed(e instanceof Error ? e.message : 'Download failed');
    throw e;
  }
}
