import { useRef, useState, useEffect, useMemo } from 'react';
import { Alert, Platform, Dimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import ViewShot from 'react-native-view-shot';
import { ProfilePhotoShape, ShapeElement, TextElement, Template } from './types';
import {
  getContainedImageRect,
  getFileUrl,
  normalizeShapeElementToBounds,
  parseAspectRatio,
  profileCategoryShowsPartyLogo,
  clampTextFrameToContent,
  maxOuterTextWidthForAnchor,
} from './utils';
import { api } from '@/lib/api';
import { finalizeTemplateImageDownloadNative } from '@/lib/downloadTemplate';
import {
  ensureTemplateDownloadNotificationSupport,
  notifyTemplateDownloadFailed,
  notifyTemplateDownloadStarting,
} from '@/lib/templateDownloadNotifier';
import { useFirebaseAuth } from '@/context/FirebaseAuthContext';

const { width } = Dimensions.get('window');

const DOWNLOADED_TEMPLATES_KEY_PREFIX = 'chitrakala_downloaded_templates_v1_';
type DownloadedTemplateEntry = {
  id: string;
  name: string;
  file_url?: string | null;
  category_slug?: string | null;
  aspect_ratio?: string | null;
  downloaded_at: number;
};

interface UseTemplateEditorProps {
  template: Template;
  continueEditing: boolean;
  canvasWidth: number;
  canvasHeight: number;
  imageDimensions: { width: number; height: number } | null;
  canvasRef: React.RefObject<ViewShot | null>;
}

export function useTemplateEditor({
  template,
  continueEditing,
  canvasWidth,
  canvasHeight,
  imageDimensions,
  canvasRef,
}: UseTemplateEditorProps) {
  const { state } = useFirebaseAuth();
  const [textElements, setTextElements] = useState<TextElement[]>([]);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [showTextProperties, setShowTextProperties] = useState(false);
  const [activeProperty, setActiveProperty] = useState<'font' | 'color' | 'size' | 'shadow' | 'format' | null>(null);
  const [history, setHistory] = useState<TextElement[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [partyLogo, setPartyLogo] = useState<string | null>(null);
  const [showLogo, setShowLogo] = useState(false);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [profilePhotoSize, setProfilePhotoSize] = useState<number>(120);
  const [profilePhotoPosition, setProfilePhotoPosition] = useState<{ x: number; y: number } | null>(null);
  const [profilePhotoShape, setProfilePhotoShape] = useState<ProfilePhotoShape>('circle');
  const [selectedProfilePhoto, setSelectedProfilePhoto] = useState<boolean>(false);
  const [shapeElements, setShapeElements] = useState<ShapeElement[]>([]);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [exportWatermarkVisible, setExportWatermarkVisible] = useState(false);
  const translateTimersRef = useRef<Record<string, any>>({});

  /** Visible bitmap area when the template uses `contain` (excludes letterboxing). Shapes/overlays clamp here. */
  const contentBounds = useMemo(
    () =>
      !imageDimensions
        ? { x: 0, y: 0, width: canvasWidth, height: canvasHeight }
        : getContainedImageRect(
            canvasWidth,
            canvasHeight,
            imageDimensions.width,
            imageDimensions.height
          ),
    [canvasWidth, canvasHeight, imageDimensions]
  );

  // Storage key for auto-save (include user ID to isolate per user)
  const storageKey = `template_editor_${state.user?.id || 'anonymous'}_${template.id}`;

  useEffect(() => {
    setShapeElements((prev) => {
      let changed = false;
      const next = prev.map((s) => {
        const n = normalizeShapeElementToBounds(s, contentBounds);
        if (n.x !== s.x || n.y !== s.y || n.width !== s.width || n.height !== s.height) {
          changed = true;
        }
        return n;
      });
      return changed ? next : prev;
    });
  }, [contentBounds]);

  useEffect(() => {
    setTextElements((prev) => {
      let changed = false;
      const next = prev.map((el) => {
        const c = clampTextFrameToContent(el.x, el.y, el.width, el.height, contentBounds);
        if (c.x !== el.x || c.y !== el.y || c.width !== el.width || c.height !== el.height) {
          changed = true;
        }
        return { ...el, x: c.x, y: c.y, width: c.width, height: c.height };
      });
      return changed ? next : prev;
    });
  }, [contentBounds]);

  // Initialize profile photo position when canvas dimensions are available or when profile photo is loaded
  useEffect(() => {
    if (profilePhoto && profilePhotoPosition === null && canvasWidth > 0 && canvasHeight > 0) {
      const inset = 20;
      const defaultSz = 120;
      setProfilePhotoPosition({
        x: contentBounds.x + contentBounds.width - defaultSz - inset,
        y: contentBounds.y + contentBounds.height - defaultSz - inset,
      });
    }
  }, [canvasWidth, canvasHeight, profilePhotoPosition, profilePhoto, contentBounds]);

  // Load saved state on mount only if continueEditing is true
  useEffect(() => {
    if (continueEditing) {
      loadSavedState();
    }
    fetchPartyLogo();
    fetchProfilePhoto();
  }, [continueEditing, state.user?.id, state.user?.category, state.user?.political_party]);

  // Auto-save whenever textElements change (debounced)
  useEffect(() => {
    const saveTimer = setTimeout(() => {
      saveState();
    }, 1000);

    return () => clearTimeout(saveTimer);
  }, [textElements, shapeElements, showLogo, profilePhoto, profilePhotoPosition, profilePhotoSize, profilePhotoShape]);

  /**
   * Writes English in Devanagari script (same words / order), not idiomatic Marathi/Hindi.
   * e.g. "My name is Vedant" → माय नाम इस वेदांत — not "माझं नाव वेदांत आहे".
   */
  const transliterateEnglishToDevanagari = async (
    text: string,
    target: 'hi' | 'mr'
  ): Promise<string> => {
    const itc = target === 'mr' ? 'mr-t-i0-und' : 'hi-t-i0-und';
    const u = new URL('https://inputtools.google.com/request');
    u.searchParams.set('text', text);
    u.searchParams.set('itc', itc);
    u.searchParams.set('num', '1');
    u.searchParams.set('cp', '0');
    u.searchParams.set('cs', '1');
    u.searchParams.set('ie', 'utf-8');
    u.searchParams.set('oe', 'utf-8');
    const res = await fetch(u.toString());
    if (!res.ok) {
      throw new Error(`Transliteration failed (${res.status})`);
    }
    const json: unknown = await res.json();
    if (!Array.isArray(json) || json[0] !== 'SUCCESS') {
      throw new Error('Transliteration service rejected request');
    }
    const body = json[1];
    if (!Array.isArray(body) || body.length < 1 || !Array.isArray(body[0])) {
      throw new Error('Bad transliteration response');
    }
    const candidates = body[0][1];
    if (!Array.isArray(candidates) || typeof candidates[0] !== 'string' || !candidates[0].trim()) {
      throw new Error('No transliteration candidate');
    }
    return String(candidates[0]).trim();
  };

  // Debounced English → Devanagari script (not semantic translation)
  useEffect(() => {
    for (const el of textElements) {
      const targetLang = el.targetLang || 'en';
      const scriptMode = targetLang !== 'en';
      if (!scriptMode) continue;

      const stored = (el.sourceText ?? '').trim();
      /** English typed before turning script mode on may live only on `text`. */
      const sourceText = stored || (el.text ?? '').trim();
      if (!sourceText) continue;
      if (el.lastTranslatedSourceText === sourceText) continue;

      const id = el.id;
      if (translateTimersRef.current[id]) {
        clearTimeout(translateTimersRef.current[id]);
      }

      translateTimersRef.current[id] = setTimeout(async () => {
        try {
          const inScript = await transliterateEnglishToDevanagari(
            sourceText,
            targetLang as 'hi' | 'mr'
          );
          setTextElements((prev) =>
            prev.map((p) =>
              p.id === id
                ? {
                    ...p,
                    sourceText: stored || sourceText,
                    text: inScript,
                    lastTranslatedSourceText: sourceText,
                  }
                : p
            )
          );
        } catch (e) {
          if (__DEV__) {
            console.warn('[transliterate] Failed for element', id, e);
          }
          setTextElements((prev) =>
            prev.map((p) =>
              p.id === id
                ? { ...p, text: sourceText, sourceText: stored || sourceText || p.sourceText }
                : p
            )
          );
        }
      }, 500);
    }

    return () => {
      for (const key of Object.keys(translateTimersRef.current)) {
        clearTimeout(translateTimersRef.current[key]);
      }
      translateTimersRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textElements]);

  // When a text box becomes selected, make sure translation settings can take effect immediately
  // (not only after the user edits the text again).
  useEffect(() => {
    if (!selectedTextId) return;

    setTextElements((prev) =>
      prev.map((el) => {
        if (el.id !== selectedTextId) return el;

        const targetLang = el.targetLang || 'en';
        const scriptMode = targetLang !== 'en';
        if (!scriptMode) return el;

        const display = (el.text ?? '').trim();
        const source = (el.sourceText ?? '').trim();

        // If we don't have a dedicated source string yet, treat current visible text as English input.
        const nextSource = source || display;
        if (!nextSource) return el;

        return {
          ...el,
          sourceText: nextSource,
          // Force the transliteration effect to run even if the source text didn't change.
          lastTranslatedSourceText: '',
        };
      })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTextId]);

  const loadSavedState = async () => {
    try {
      const savedData = await AsyncStorage.getItem(storageKey);
      if (savedData) {
        const parsed = JSON.parse(savedData);
        if (parsed.textElements && parsed.textElements.length > 0) {
          setTextElements(parsed.textElements);
          setHistory([parsed.textElements]);
          setHistoryIndex(0);
        }
        if (parsed.showLogo !== undefined && profileCategoryShowsPartyLogo(state.user?.category)) {
          setShowLogo(parsed.showLogo);
        }
        if (parsed.profilePhoto) {
          setProfilePhoto(parsed.profilePhoto);
        }
        if (parsed.profilePhotoPosition) {
          setProfilePhotoPosition(parsed.profilePhotoPosition);
        }
        if (parsed.profilePhotoSize !== undefined) {
          setProfilePhotoSize(parsed.profilePhotoSize);
        }
        if (parsed.profilePhotoShape) {
          setProfilePhotoShape(parsed.profilePhotoShape as ProfilePhotoShape);
        }
        if (Array.isArray(parsed.shapeElements)) {
          setShapeElements(parsed.shapeElements as ShapeElement[]);
        }
      }
    } catch (error) {
      console.error('Error loading saved state:', error);
    }
  };

  const saveState = async () => {
    try {
      const stateToSave = {
        textElements,
        shapeElements,
        showLogo,
        profilePhoto,
        profilePhotoPosition,
        profilePhotoSize,
        profilePhotoShape,
        templateId: template.id,
        templateName: template.name,
        /** Base image URL for home “Continue your masterpiece” (not dependent on loaded category lists) */
        templateFileUrl: template.file_url ?? null,
        lastSaved: Date.now(),
      };
      await AsyncStorage.setItem(storageKey, JSON.stringify(stateToSave));
      console.log('Saved template state:', storageKey, stateToSave);
    } catch (error) {
      console.error('Error saving state:', error);
    }
  };

  const storeDownloadedTemplateLocally = async () => {
    try {
      const key = `${DOWNLOADED_TEMPLATES_KEY_PREFIX}${state.user?.id || 'anonymous'}`;
      const existingRaw = await AsyncStorage.getItem(key);
      const existing: DownloadedTemplateEntry[] = existingRaw ? JSON.parse(existingRaw) : [];
      const now = Date.now();
      const entry: DownloadedTemplateEntry = {
        id: String(template.id),
        name: template.name,
        file_url: template.file_url ?? null,
        category_slug: (template as any).category_slug ?? null,
        aspect_ratio: template.aspect_ratio ?? null,
        downloaded_at: now,
      };
      const withoutDup = existing.filter((e) => String(e.id) !== String(entry.id));
      const next = [entry, ...withoutDup].slice(0, 100);
      await AsyncStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const handleDownload = async () => {
    try {
      setIsDownloading(true);
      setExportWatermarkVisible(true);
      // Allow watermark to render before capture (kept extremely short).
      await new Promise((r) => setTimeout(r, 32));

      if (Platform.OS === 'web') {
        await downloadWebImage();
        await storeDownloadedTemplateLocally();
        try {
          await api.recordTemplateDownload(String(template.id), state.user?.id ?? null);
        } catch {}
      } else {
        await ensureTemplateDownloadNotificationSupport();
        await notifyTemplateDownloadStarting();

        if (!canvasRef.current || !canvasRef.current.capture) {
          await notifyTemplateDownloadFailed('Canvas was not ready. Try again.');
          Alert.alert('Error', 'Canvas not ready. Please try again.');
          return;
        }

        const uri = await canvasRef.current.capture();

        if (!uri) {
          await notifyTemplateDownloadFailed('Could not capture the canvas.');
          Alert.alert('Error', 'Failed to capture image. Please try again.');
          return;
        }

        await finalizeTemplateImageDownloadNative({
          localUri: uri,
          mimeType: 'image/png',
          template: {
            id: String(template.id),
            name: template.name,
            file_url: template.file_url,
            category_slug: template.category_slug,
            aspect_ratio: template.aspect_ratio,
          },
          userId: state.user?.id ?? null,
          shareDialogTitle: 'Save your template',
        });
      }
    } catch (error) {
      console.error('Error downloading:', error);
      if (Platform.OS !== 'web') {
        await notifyTemplateDownloadFailed();
      }
      Alert.alert('Error', 'Failed to download image. Please try again.');
    } finally {
      setIsDownloading(false);
      setExportWatermarkVisible(false);
    }
  };

  const downloadWebImage = async () => {
    try {
      // @ts-ignore - html2canvas types may not be available
      const html2canvas = (await import('html2canvas')).default;
      
      const canvasElement = canvasRef.current;
      if (!canvasElement) {
        throw new Error('Canvas element not found');
      }

      // @ts-ignore - React Native Web ref structure
      const domElement = canvasElement._nativeNode || canvasElement;
      
      const canvas = await html2canvas(domElement, {
        width: canvasWidth,
        height: canvasHeight,
        useCORS: true,
        scale: 2,
        backgroundColor: null,
      });

      canvas.toBlob((blob) => {
        if (blob) {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `chitrakal_${template.name}_${Date.now()}.png`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
          Alert.alert('Success', 'Image downloaded successfully!');
        } else {
          Alert.alert('Error', 'Failed to create image file.');
        }
      }, 'image/png');
    } catch (error) {
      console.error('Error capturing image:', error);
      Alert.alert('Error', 'Failed to capture image. Please try again.');
      throw error;
    }
  };

  const fetchPartyLogo = async () => {
    try {
      const userProfile = state.user;
      if (!profileCategoryShowsPartyLogo(userProfile?.category)) {
        setPartyLogo(null);
        setShowLogo(false);
        return;
      }

      console.log('User profile:', userProfile);
      console.log('Political party:', userProfile?.political_party);
      
      if (userProfile?.political_party) {
        const response = await api.lookupPoliticalPartyByName(userProfile.political_party);
        console.log('Political party lookup response:', response);

        if (response.success && response.data) {
          const userParty = response.data as {
            logo_url?: string | null;
            short_name?: string | null;
            color?: string | null;
            name?: string;
          };

          console.log('Found party:', userParty);
          console.log('Party logo URL:', userParty?.logo_url);

          if (userParty.logo_url) {
            setPartyLogo(userParty.logo_url);
            setShowLogo(true);
            console.log('Logo set successfully from database');
          } else if (userParty.short_name) {
            const color = userParty.color?.replace('#', '') || 'FF9933';
            const svgContent = `<svg width="200" height="200" xmlns="http://www.w3.org/2000/svg">
                <rect width="200" height="200" fill="#${color}"/>
                <text x="50%" y="50%" font-family="Arial, sans-serif" font-size="72" font-weight="bold" 
                      fill="white" text-anchor="middle" dominant-baseline="middle">${userParty.short_name}</text>
              </svg>`;
            const encodedSvg = encodeURIComponent(svgContent);
            const svgLogo = `data:image/svg+xml;charset=utf-8,${encodedSvg}`;
            setPartyLogo(svgLogo);
            setShowLogo(true);
            console.log('Using SVG placeholder logo for:', userParty.short_name);
          } else {
            console.log('No logo URL or short_name found for party:', userParty?.name);
          }
        } else {
          console.log('Party not found. User party:', userProfile.political_party);
        }
      } else {
        console.log('No political party in user profile');
      }
    } catch (error) {
      console.error('Error fetching party logo:', error);
    }
  };

  const fetchProfilePhoto = async () => {
    try {
      const userProfile = state.user;
      if (userProfile?.profile_photo_url) {
        const photoUrl = userProfile.profile_photo_url.startsWith('http') 
          ? userProfile.profile_photo_url 
          : getFileUrl(userProfile.profile_photo_url);
        
        try {
          const response = await fetch(photoUrl, { method: 'HEAD' });
          if (response.ok) {
            setProfilePhoto(photoUrl);
            console.log('Profile photo set:', photoUrl);
          } else {
            console.warn('Profile photo not found (status:', response.status, '):', photoUrl);
            setProfilePhoto(null);
          }
        } catch (fetchError) {
          console.warn('Profile photo URL not accessible:', photoUrl);
          setProfilePhoto(null);
        }
      } else {
        console.log('No profile photo URL in user profile');
      }
    } catch (error) {
      console.error('Error fetching profile photo:', error);
    }
  };

  const handleProfilePhotoError = () => {
    if (__DEV__) {
      console.warn('Profile photo failed to load:', profilePhoto);
    }
    setProfilePhoto(null);
  };

  const pickProfilePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Required', 'We need access to your photos to add a profile picture.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: Platform.OS === 'web' ? false : true,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        let photoUri = asset.uri;
        
        if (Platform.OS !== 'web' && asset.base64) {
          photoUri = `data:image/jpeg;base64,${asset.base64}`;
        }
        
        setProfilePhoto(photoUri);
        
        if (!profilePhotoPosition && canvasWidth > 0 && canvasHeight > 0) {
          const inset = 20;
          const sz = 120;
          setProfilePhotoPosition({
            x: contentBounds.x + contentBounds.width - sz - inset,
            y: contentBounds.y + contentBounds.height - sz - inset,
          });
        }
      }
    } catch (error) {
      console.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to pick image. Please try again.');
    }
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      setHistoryIndex(historyIndex - 1);
      setTextElements(history[historyIndex - 1]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      setHistoryIndex(historyIndex + 1);
      setTextElements(history[historyIndex + 1]);
    }
  };

  const handleAddText = () => {
    const b = contentBounds;
    const anchorX = b.x + b.width * 0.15;
    const starterW = Math.max(96, Math.min(Math.floor(b.width * 0.42), maxOuterTextWidthForAnchor(anchorX, b)));
    const newText: TextElement = {
      id: Date.now().toString(),
      text: '',
      sourceText: '',
      targetLang: 'en',
      autoTranslate: false,
      lastTranslatedSourceText: '',
      x: anchorX,
      y: b.y + b.height * 0.35,
      width: starterW,
      height: Math.max(28, Math.ceil(24 * 1.25)),
      fontSize: 24,
      color: '#FFFFFF',
      fontFamily: 'System',
      textAlign: 'center',
      textShadow: false,
    };
    const newElements = [...textElements, newText];
    setTextElements(newElements);
    setSelectedTextId(newText.id);
    setShowTextProperties(true);
    setActiveProperty(null);
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newElements);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  };

  const handleDeleteText = (id: string) => {
    const newElements = textElements.filter(el => el.id !== id);
    setTextElements(newElements);
    if (selectedTextId === id) {
      setSelectedTextId(null);
    }
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newElements);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  };

  const updateTextElement = (id: string, updates: Partial<TextElement>) => {
    setTextElements(prevElements => {
      const newElements = prevElements.map(el => {
        if (el.id === id) {
          const mergedUpdates = { ...el, ...updates };

          const targetLang = mergedUpdates.targetLang || 'en';
          const scriptMode = targetLang !== 'en';
          const existingSource = (mergedUpdates.sourceText ?? el.sourceText ?? '').trim();
          const existingDisplay = (mergedUpdates.text ?? el.text ?? '').trim();
          /** English may exist only on `text` before first script hydration. */
          if (scriptMode && !existingSource && existingDisplay) {
            mergedUpdates.sourceText = existingDisplay;
          }

          // Hindi/Marathi: incoming `text` from the canvas is English source; transliteration fills Devanagari on `text`.
          if (scriptMode && typeof updates.text === 'string') {
            mergedUpdates.sourceText = updates.text;
            mergedUpdates.text = updates.text;
          }

          if (updates.text === undefined) {
            mergedUpdates.text = el.text || '';
          } else if (updates.text === '' && el.text && el.text.trim().length > 0) {
            mergedUpdates.text = el.text;
          }

          /** Hindi/Marathi + Devanagari script stores English in `sourceText`; bring it back onto `text` for Latin display. */
          if (updates.targetLang === 'en' && (el.targetLang ?? 'en') !== 'en') {
            const english = (mergedUpdates.sourceText ?? el.sourceText ?? '').trim();
            if (english.length > 0) {
              mergedUpdates.text = english;
              mergedUpdates.sourceText = english;
            }
            mergedUpdates.lastTranslatedSourceText = '';
          }

          return mergedUpdates;
        }
        return el;
      });
      const newHistory = history.slice(0, historyIndex + 1);
      newHistory.push(newElements);
      setHistory(newHistory);
      setHistoryIndex(newHistory.length - 1);
      return newElements;
    });
  };

  const handleAddShape = (variant: 'rectangle' | 'square' | 'circle' | 'line' = 'rectangle') => {
    const b = contentBounds;
    const base = Math.min(b.width, b.height);
    const w =
      variant === 'square' || variant === 'circle'
        ? base * 0.24
        : variant === 'line'
          ? base * 0.5
          : base * 0.4;
    const hRaw =
      variant === 'square' || variant === 'circle'
        ? w
        : variant === 'line'
          ? Math.max(10, base * 0.04)
          : base * 0.2;
    const draft: ShapeElement = {
      id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
      type: variant === 'circle' ? 'circle' : variant === 'line' ? 'line' : 'rect',
      x: b.x + b.width * 0.1,
      y: b.y + b.height * 0.2,
      width:
        variant === 'line'
          ? Math.max(48, w)
          : Math.max(48, w),
      height:
        variant === 'square' || variant === 'circle'
          ? Math.max(48, w)
          : variant === 'line'
            ? Math.max(10, hRaw)
            : Math.max(48, hRaw),
      fill: '#FFFFFF',
      lockAspectRatio: variant === 'square' || variant === 'circle',
      radiusPct: variant === 'circle' ? 0.5 : 0.08,
      rotationDeg: 0,
    };
    const next = normalizeShapeElementToBounds(draft, b);
    setShapeElements((prev) => [...prev, next]);
    setSelectedShapeId(next.id);
    setSelectedTextId(null);
    setSelectedProfilePhoto(false);
    setShowTextProperties(false);
    setActiveProperty(null);
  };

  const updateShapeElement = (id: string, updates: Partial<ShapeElement>) => {
    setShapeElements((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
  };

  const deleteShapeElement = (id: string) => {
    setShapeElements((prev) => prev.filter((s) => s.id !== id));
    setSelectedShapeId((prev) => (prev === id ? null : prev));
  };

  const moveShapeLayer = (id: string, dir: 'forward' | 'backward') => {
    setShapeElements((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx < 0) return prev;
      const nextIdx = dir === 'forward' ? idx + 1 : idx - 1;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(nextIdx, 0, item);
      return next;
    });
  };

  const partyLogoEligible = profileCategoryShowsPartyLogo(state.user?.category);

  return {
    // State
    textElements,
    shapeElements,
    selectedShapeId,
    selectedTextId,
    editingTextId,
    showTextProperties,
    activeProperty,
    history,
    historyIndex,
    historyLength: history.length,
    partyLogo,
    showLogo,
    partyLogoEligible,
    profilePhoto,
    profilePhotoSize,
    profilePhotoPosition,
    profilePhotoShape,
    selectedProfilePhoto,
    isDownloading,
    exportWatermarkVisible,
    // Setters
    setSelectedTextId,
    setEditingTextId,
    setShowTextProperties,
    setActiveProperty,
    setShowLogo,
    setProfilePhotoPosition,
    setProfilePhotoSize,
    setProfilePhotoShape,
    setSelectedProfilePhoto,
    setSelectedShapeId,
    // Handlers
    handleDownload,
    handleUndo,
    handleRedo,
    handleAddText,
    handleDeleteText,
    updateTextElement,
    handleAddShape,
    updateShapeElement,
    deleteShapeElement,
    moveShapeLayer,
    pickProfilePhoto,
    handleProfilePhotoError,
    /** Visible template bitmap rect (contain); use for overlays. */
    contentBounds,
  };
}
