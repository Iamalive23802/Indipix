import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  RefreshControl,
  Animated,
  Dimensions,
  useWindowDimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Bell,
  User,
  Home,
  Heart,
  TrendingUp,
  Download,
  Mail,
  MessageCircle,
  Camera,
  Play,
  Facebook,
  Phone,
  Edit3,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { UserProfile } from '@/types';
import { COLORS } from '@/constants/colors';
import { api } from '@/lib/api';
import { ContactSuggestionsScreen } from '@/components/ContactSuggestionsScreen';

interface Category {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  is_active: boolean;
  sort_order: number;
}

interface Template {
  id: string;
  name: string;
  category_slug: string;
  category_name?: string | null;
  category_icon?: string | null;
  category_color?: string | null;
  description: string | null;
  file_url: string;
  file_format: string;
  aspect_ratio: string;
  status: string;
  like_count?: number;
  download_count?: number;
  liked?: boolean;
  created_at?: string | null;
}

type TrendingSection = { category: Category; templates: Template[] };

const DOWNLOADED_TEMPLATES_KEY_PREFIX = 'chitrakala_downloaded_templates_v1_';

// WhatsApp Icon Component (speech bubble with phone)
const WhatsAppIcon = ({ size, color }: { size: number; color: string }) => (
  <View style={{ position: 'relative', width: size, height: size, justifyContent: 'center', alignItems: 'center' }}>
    <MessageCircle size={size} color={color} strokeWidth={2.5} fill="none" />
    <Phone 
      size={size * 0.35} 
      color={color} 
      strokeWidth={2.5} 
      style={{ position: 'absolute' }} 
    />
  </View>
);

const CREATE_OPTIONS = [
  { 
    name: 'WhatsApp\nStatus', 
    icon: 'whatsapp' as const, 
    color: '#25D366', 
    gradient: ['#25D366', '#128C7E'] 
  },
  { 
    name: 'Instagram\nReels', 
    icon: Camera, 
    color: '#E1306C', 
    gradient: ['#833AB4', '#E1306C', '#FCAF45'] 
  },
  { 
    name: 'YouTube\nShorts', 
    icon: Play, 
    color: '#FF0000', 
    gradient: ['#FF0000', '#CC0000'] 
  },
  { 
    name: 'Facebook\nPost', 
    icon: Facebook, 
    color: '#1877F2', 
    gradient: ['#1877F2', '#0C63D4'] 
  },
];


interface HomePageProps {
  user: UserProfile;
  onLogout: () => void;
  onNavigate?: (screen: string, params?: any) => void;
  /** When set (e.g. from push / in-app tap), switch to Home tab and open this category’s templates */
  initialOpenCategorySlug?: string;
  onClearOpenCategoryParam?: () => void;
}

interface SavedTemplate {
  templateId: string;
  templateName: string;
  lastSaved: number;
  textElements: any[];
  showLogo: boolean;
  profilePhoto: string | null;
  /** Persisted from editor so thumbnails work without loading that template’s category */
  templateFileUrl?: string | null;
  storageKey?: string;
}

// Skeleton Loading Component
const TemplateSkeleton = () => (
  <View style={styles.skeletonCard}>
    <View style={styles.skeletonImage} />
    <View style={styles.skeletonTitleCompact} />
  </View>
);

type HomeCarouselSlide = { id: string; image_url: string };

/** Max category rows on home (e.g. Festival, Birthday, …). */
const HOME_BROWSE_CATEGORY_ROWS = 5;
/** Template thumbnails per row before the “View more” tile. */
const HOME_BROWSE_TEMPLATES_PER_ROW = 5;
/** Sliding home rows: how many thumbs fit fully across the screen. */
const HOME_SLIDING_THUMBS_VISIBLE = 3;
/** Must match `styles.mainContent.paddingHorizontal`. */
const HOME_SCROLL_PAD_X = 8;
/** Must match `styles.homeTemplateThumb.marginRight`. */
const HOME_THUMB_SPACING = 12;
/** Templates per page when viewing a category’s full grid. */
const CATEGORY_TEMPLATES_PAGE_SIZE = 10;
/** Top N templates on the Trending tab (global, not category-wise). */
const TRENDING_LIMIT = 30;

type DownloadedTemplate = Template & { downloaded_at?: number };

/** Same card as the home “category templates” grid (2-column, square thumb, Use row). */
function HomeCategoryTemplateGridCard({
  template,
  getFileUrl,
  onPressTemplate,
  onToggleLike,
  showUseButton = false,
}: {
  template: Template;
  getFileUrl: (u: string) => string;
  onPressTemplate: (t: Template) => void;
  onToggleLike: (t: Template) => void;
  showUseButton?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.templateCard, !showUseButton && styles.templateCardThumbOnly]}
      onPress={() => onPressTemplate(template)}
      activeOpacity={0.8}
    >
      <View
        style={[
          styles.templateImageContainer,
          !showUseButton && styles.templateImageContainerThumbOnly,
        ]}
      >
        {template.file_url ? (
          <Image
            source={{ uri: getFileUrl(template.file_url) }}
            style={styles.templateImage}
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.templateImage, styles.placeholderImage]}>
            <Text style={styles.placeholderText}>No Image</Text>
          </View>
        )}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.8)']}
          style={styles.templateCardOverlayGradient}
        >
          <View style={styles.homeOverlayStatsRow}>
            <Text style={styles.homeOverlayStatsText}>
              ❤️ {template.like_count ?? 0}
            </Text>
            <Text style={styles.homeOverlayStatsText}>
              ⬇️ {template.download_count ?? 0}
            </Text>
          </View>
          <Text numberOfLines={2} style={styles.templateCardOverlayTitle}>
            {template.name}
          </Text>
        </LinearGradient>
        <TouchableOpacity
          style={styles.templateGridHeartBtn}
          onPress={(e) => {
            e.stopPropagation();
            onToggleLike(template);
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.85}
        >
          <Heart
            size={18}
            color={template.liked ? '#F87171' : COLORS.white}
            fill={template.liked ? '#EF4444' : 'transparent'}
          />
        </TouchableOpacity>
      </View>
      {showUseButton ? (
        <View style={styles.templateFooter}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={(e) => {
              e.stopPropagation();
              onPressTemplate(template);
            }}
          >
            <Text style={styles.actionButtonText}>Use</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function TrendingCategoryRow({
  section,
  getFileUrl,
  onPressTemplate,
  onToggleLike,
}: {
  section: TrendingSection;
  getFileUrl: (u: string) => string;
  onPressTemplate: (t: Template) => void;
  onToggleLike: (t: Template) => void;
}) {
  return (
    <View style={styles.trendingCategorySection}>
      <Text style={styles.trendingCategoryTitle}>{section.category.name}</Text>
      <View style={styles.templatesGrid}>
        {section.templates.map((template) => (
          <HomeCategoryTemplateGridCard
            key={template.id}
            template={template}
            getFileUrl={getFileUrl}
            onPressTemplate={onPressTemplate}
            onToggleLike={onToggleLike}
          />
        ))}
      </View>
    </View>
  );
}

function templatesListFromApiResponse(response: unknown): Template[] {
  const r = response as {
    success?: boolean;
    data?: unknown;
  };
  if (r.success && r.data) {
    return Array.isArray(r.data) ? (r.data as Template[]) : [];
  }
  if (Array.isArray(response)) {
    return response as Template[];
  }
  if (r.data && Array.isArray(r.data)) {
    return r.data as Template[];
  }
  return [];
}

function computeHomeSlidingThumbWidth(windowWidth: number): number {
  const inner = windowWidth - 2 * HOME_SCROLL_PAD_X;
  const gaps = (HOME_SLIDING_THUMBS_VISIBLE - 1) * HOME_THUMB_SPACING;
  return Math.max(88, (inner - gaps) / HOME_SLIDING_THUMBS_VISIBLE);
}

function CategoryBrowseRow({
  category,
  templates,
  loading,
  getFileUrl,
  onTemplatePress,
  onViewMore,
}: {
  category: Category;
  templates: Template[];
  loading: boolean;
  getFileUrl: (url: string) => string;
  onTemplatePress: (t: Template) => void;
  onViewMore: () => void;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const thumbW = useMemo(
    () => computeHomeSlidingThumbWidth(windowWidth),
    [windowWidth],
  );

  return (
    <View style={styles.categoryBrowseSection}>
      <Text style={styles.categoryBrowseTitle}>{category.name}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryBrowseScrollContent}
        nestedScrollEnabled
      >
        {loading ? (
          [1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={[styles.homeTemplateThumb, { width: thumbW }]}>
              <View style={styles.homeTemplateThumbImagePlaceholder} />
            </View>
          ))
        ) : (
          <>
            {templates.map((template) => (
              <TouchableOpacity
                key={template.id}
                style={[styles.homeTemplateThumb, { width: thumbW }]}
                onPress={() => onTemplatePress(template)}
                activeOpacity={0.85}
              >
                <View style={styles.homeTemplateThumbImageWrap}>
                  {template.file_url ? (
                    <Image
                      source={{ uri: getFileUrl(template.file_url) }}
                      style={styles.homeTemplateThumbImage}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={[styles.homeTemplateThumbImage, styles.placeholderImage]}>
                      <Text style={styles.placeholderText}>No Image</Text>
                    </View>
                  )}
                  <LinearGradient
                    colors={['transparent', 'rgba(0,0,0,0.8)']}
                    style={styles.homeTemplateThumbGradient}
                  >
                    <View style={styles.homeOverlayStatsRow}>
                      <Text style={styles.homeOverlayStatsText}>
                        ❤️ {template.like_count ?? 0}
                      </Text>
                      <Text style={styles.homeOverlayStatsText}>
                        ⬇️ {template.download_count ?? 0}
                      </Text>
                    </View>
                    <Text numberOfLines={2} style={styles.homeOverlayTitleSmall}>
                      {template.name}
                    </Text>
                  </LinearGradient>
                </View>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[
                styles.homeTemplateThumb,
                styles.homeViewMoreTile,
                { width: thumbW, height: thumbW },
              ]}
              onPress={onViewMore}
              activeOpacity={0.85}
            >
              <Text style={styles.homeViewMoreText}>View more</Text>
              <Text numberOfLines={2} style={styles.homeViewMoreSubtext}>
                {category.name}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function HomeCarouselBanner({
  getFileUrl,
  fixed = false,
}: {
  getFileUrl: (url: string) => string;
  /** When true, wrap in pinned (non–vertically-scrolling) chrome under the header */
  fixed?: boolean;
}) {
  const [slides, setSlides] = useState<HomeCarouselSlide[]>([]);
  const scrollRef = useRef<ScrollView>(null);
  const indexRef = useRef(0);
  const winPad = Dimensions.get('window').width - 32;
  const [slideWidth, setSlideWidth] = useState(() => Math.max(200, winPad));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getHomeCarouselSlides();
        if (!cancelled && res && (res as { success?: boolean }).success && Array.isArray((res as { data?: unknown }).data)) {
          setSlides((res as { data: HomeCarouselSlide[] }).data);
        }
      } catch {
        /* keep empty */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    indexRef.current = 0;
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [slides]);

  useEffect(() => {
    if (slideWidth <= 0 || slides.length <= 1) return;
    const timer = setInterval(() => {
      const next = (indexRef.current + 1) % slides.length;
      indexRef.current = next;
      scrollRef.current?.scrollTo({ x: next * slideWidth, animated: true });
    }, 2000);
    return () => clearInterval(timer);
  }, [slideWidth, slides.length]);

  const onScrollEnd = (ev: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = ev.nativeEvent.contentOffset.x;
    if (slideWidth > 0) {
      indexRef.current = Math.round(x / slideWidth);
    }
  };

  if (slides.length === 0) {
    return null;
  }

  const carousel = (
    <View
      style={styles.homeCarouselWrap}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0) setSlideWidth(w);
      }}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.homeCarouselScroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        nestedScrollEnabled
        decelerationRate="fast"
        onMomentumScrollEnd={onScrollEnd}
      >
        {slides.map((s) => (
          <View key={s.id} style={[styles.homeCarouselSlide, { width: slideWidth }]}>
            <Image
              source={{ uri: getFileUrl(s.image_url) }}
              style={styles.homeCarouselImage}
              resizeMode="cover"
            />
          </View>
        ))}
      </ScrollView>
    </View>
  );

  if (fixed) {
    return <View style={styles.homeCarouselFixed}>{carousel}</View>;
  }
  return carousel;
}

export function HomePage({ user, onLogout, onNavigate, initialOpenCategorySlug, onClearOpenCategoryParam }: HomePageProps) {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'home' | 'liked' | 'trending' | 'downloads' | 'contact'>('home');
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [isLoadingMoreTemplates, setIsLoadingMoreTemplates] = useState(false);
  const [templatesHasMore, setTemplatesHasMore] = useState(false);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const templatesRef = useRef<Template[]>([]);
  const [trendingTemplates, setTrendingTemplates] = useState<Template[]>([]);
  const trendingTemplatesRef = useRef<Template[]>([]);
  const [isLoadingTrending, setIsLoadingTrending] = useState(false);
  const [trendingError, setTrendingError] = useState<string | null>(null);
  const [likedTemplates, setLikedTemplates] = useState<Template[]>([]);
  const [isLoadingLiked, setIsLoadingLiked] = useState(false);
  const [likedError, setLikedError] = useState<string | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>([]);
  const [downloadedTemplates, setDownloadedTemplates] = useState<DownloadedTemplate[]>([]);
  const [downloadsError, setDownloadsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [fadeAnim] = useState(new Animated.Value(0));
  const [homePreviewBySlug, setHomePreviewBySlug] = useState<Record<string, Template[]>>({});
  const [homePreviewLoading, setHomePreviewLoading] = useState(false);
  const [showFullCategoryGrid, setShowFullCategoryGrid] = useState(false);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [spotlightSlug, setSpotlightSlug] = useState<string | null>(null);

  const fetchUnreadNotificationCount = useCallback(async () => {
    if (!user?.id) {
      setUnreadNotificationCount(0);
      return;
    }
    try {
      const res = (await api.getUnreadNotificationCount(user.id)) as {
        success?: boolean;
        count?: number;
      };
      if (res?.success && typeof res.count === 'number') {
        setUnreadNotificationCount(res.count);
      }
    } catch {
      /* ignore */
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      fetchUnreadNotificationCount();
    }, [fetchUnreadNotificationCount])
  );

  const categoryIcon: { [key: string]: string } = {
    'public-figure': '🌍',
    'politicians': '👔',
    'individual': '👤',
    'business-owner': '🏪',
    'brand': '✨',
    'creative': '🎨',
    'artists': '🎨',
    'celebrity': '⭐',
  };

  const categoryName: { [key: string]: string } = {
    'public-figure': 'Public figure',
    'politicians': 'Politicians',
    'individual': 'Individual',
    'business-owner': 'Business owner',
    'brand': 'Brand',
    'creative': 'Creative',
    'artists': 'Artists',
    'celebrity': 'Celebrity',
  };

  const icon = categoryIcon[user.category || 'individual'] || '👤';
  const categoryDisplay = categoryName[user.category || 'individual'] || 'Individual';
  const userName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'User';

  const homeCategoryPills = useMemo(() => categories.slice(0, 20), [categories]);
  const activeHomeCategorySlug = selectedCategory || spotlightSlug || homeCategoryPills[0]?.slug || null;
  const activeHomeCategory = useMemo(
    () => (activeHomeCategorySlug ? categories.find((c) => c.slug === activeHomeCategorySlug) ?? null : null),
    [activeHomeCategorySlug, categories]
  );
  const spotlightTemplates = useMemo(() => {
    if (!activeHomeCategorySlug) return [];
    const list = homePreviewBySlug[activeHomeCategorySlug] ?? [];
    return list.slice(0, 3);
  }, [activeHomeCategorySlug, homePreviewBySlug]);

  useEffect(() => {
    if (spotlightSlug) return;
    if (homeCategoryPills.length > 0) {
      setSpotlightSlug(homeCategoryPills[0]!.slug);
    }
  }, [homeCategoryPills, spotlightSlug]);

  useEffect(() => {
    if (activeTab !== 'home') return;
    if (selectedCategory) return;
    if (showFullCategoryGrid) return;
    if (homeCategoryPills.length <= 1) return;
    if (!spotlightSlug) return;

    const timer = setInterval(() => {
      setSpotlightSlug((prev) => {
        const cur = prev ?? homeCategoryPills[0]!.slug;
        const idx = homeCategoryPills.findIndex((c) => c.slug === cur);
        const next = homeCategoryPills[(idx >= 0 ? idx + 1 : 1) % homeCategoryPills.length]!;
        return next.slug;
      });
    }, 10_000);

    return () => clearInterval(timer);
  }, [activeTab, homeCategoryPills, selectedCategory, showFullCategoryGrid, spotlightSlug]);

  useEffect(() => {
    templatesRef.current = templates;
  }, [templates]);

  useEffect(() => {
    trendingTemplatesRef.current = trendingTemplates;
  }, [trendingTemplates]);

  useEffect(() => {
    fetchCategories();
    loadSavedTemplates();
    loadDownloadedTemplates();
    // Fade in animation
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, []);

  // Fetch templates when a category is selected
  useEffect(() => {
    if (activeTab !== 'home') return;
    if (selectedCategory) {
      fetchTemplatesFirstPage(selectedCategory);
    } else {
      setTemplates([]);
      setTemplatesHasMore(false);
    }
  }, [selectedCategory, activeTab]);

  useEffect(() => {
    const slug = initialOpenCategorySlug?.trim();
    if (!slug) return;
    setActiveTab('home');
    setSelectedCategory(slug);
    setShowFullCategoryGrid(false);
    onClearOpenCategoryParam?.();
  }, [initialOpenCategorySlug, onClearOpenCategoryParam]);

  useEffect(() => {
    if (categories.length === 0) {
      setHomePreviewBySlug({});
      setHomePreviewLoading(false);
      return;
    }
    const topSlugs = categories.slice(0, HOME_BROWSE_CATEGORY_ROWS).map((c) => c.slug);
    let cancelled = false;
    setHomePreviewLoading(true);
    (async () => {
      try {
        const results = await Promise.all(
          topSlugs.map(async (slug) => {
            try {
              const response = await api.getTemplatesWithLikes({
                category: slug,
                userId: user.id,
                limit: HOME_BROWSE_TEMPLATES_PER_ROW,
              });
              let list: Template[] = [];
              if (response.success && response.data) {
                list = Array.isArray(response.data) ? response.data : [];
              } else if (Array.isArray(response)) {
                list = response;
              } else if (response.data && Array.isArray(response.data)) {
                list = response.data;
              }
              return [slug, list.slice(0, HOME_BROWSE_TEMPLATES_PER_ROW)] as const;
            } catch {
              return [slug, []] as const;
            }
          })
        );
        if (!cancelled) {
          setHomePreviewBySlug(Object.fromEntries(results));
        }
      } finally {
        if (!cancelled) setHomePreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [categories, user.id]);

  useEffect(() => {
    if (activeTab === 'liked') {
      fetchLikedTemplates();
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'trending') {
      fetchTrendingTemplates();
    }
    if (activeTab === 'downloads') {
      loadDownloadedTemplates();
    }
  }, [activeTab]);

  const onRefresh = async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await Promise.all([
      fetchCategories(),
      selectedCategory && activeTab === 'home' ? fetchTemplatesFirstPage(selectedCategory) : Promise.resolve(),
      activeTab === 'liked' ? fetchLikedTemplates() : Promise.resolve(),
      activeTab === 'trending' ? fetchTrendingTemplates() : Promise.resolve(),
      activeTab === 'downloads' ? loadDownloadedTemplates() : Promise.resolve(),
      loadSavedTemplates(),
      fetchUnreadNotificationCount(),
    ]);
    setRefreshing(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  // Refresh saved templates when component comes into focus
  useEffect(() => {
    const interval = setInterval(() => {
      loadSavedTemplates();
    }, 2000); // Refresh every 2 seconds

    return () => clearInterval(interval);
  }, []);

  const loadSavedTemplates = async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      console.log('All AsyncStorage keys:', keys);
      // Filter by current user's ID to only show their saved templates
      const userPrefix = `template_editor_${user.id}_`;
      const templateKeys = keys.filter(key => key.startsWith(userPrefix));
      console.log('Template keys found for user', user.id, ':', templateKeys);
      
      const savedData = await Promise.all(
        templateKeys.map(async (key) => {
          const data = await AsyncStorage.getItem(key);
          if (data) {
            try {
              const parsed = JSON.parse(data);
              console.log('Parsed template data for', key, ':', parsed);
              return {
                ...parsed,
                storageKey: key,
              };
            } catch (parseError) {
              console.error('Error parsing data for', key, ':', parseError);
              return null;
            }
          }
          return null;
        })
      );
      
      // Show templates that have any changes (text elements, logo, or profile photo)
      const validTemplates = savedData
        .filter((t): t is SavedTemplate & { storageKey: string } => {
          if (!t || !t.templateId) return false;
          // Show if there are text elements, logo is shown, or profile photo exists
          const hasTextElements = t.textElements && t.textElements.length > 0;
          const hasLogo = t.showLogo === true;
          const hasProfilePhoto = t.profilePhoto !== null && t.profilePhoto !== undefined;
          return hasTextElements || hasLogo || hasProfilePhoto;
        })
        .sort((a, b) => (b.lastSaved || 0) - (a.lastSaved || 0))
        .slice(0, 5); // Show only the 5 most recent
      
      console.log('Loaded saved templates:', validTemplates.length, validTemplates);
      setSavedTemplates(validTemplates);
    } catch (error) {
      console.error('Error loading saved templates:', error);
    }
  };

  const loadDownloadedTemplates = async () => {
    try {
      setDownloadsError(null);
      const key = `${DOWNLOADED_TEMPLATES_KEY_PREFIX}${user.id || 'anonymous'}`;
      const raw = await AsyncStorage.getItem(key);
      const list = raw ? (JSON.parse(raw) as DownloadedTemplate[]) : [];
      setDownloadedTemplates(Array.isArray(list) ? list : []);
    } catch (e) {
      setDownloadsError(e instanceof Error ? e.message : 'Unable to load downloads');
      setDownloadedTemplates([]);
    }
  };

  const fetchCategories = async () => {
    try {
      setIsLoadingCategories(true);
      setCategoriesError(null);
      const response = await api.getCategories();
      
      if (response.success && response.data) {
        setCategories(Array.isArray(response.data) ? response.data : []);
      } else if (Array.isArray(response)) {
        setCategories(response);
      } else if (response.data && Array.isArray(response.data)) {
        setCategories(response.data);
      } else {
        setCategories([]);
      }
    } catch (error) {
      console.error('Error fetching categories:', error);
      const errorMessage = error instanceof Error 
        ? error.message 
        : 'Unable to load categories. Please check your connection and try again.';
      setCategoriesError(errorMessage);
      setCategories([]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoadingCategories(false);
    }
  };

  const fetchTemplatesFirstPage = async (categorySlug: string) => {
    try {
      setIsLoadingTemplates(true);
      setIsLoadingMoreTemplates(false);
      setTemplatesError(null);
      setTemplatesHasMore(false);
      const response = await api.getTemplatesWithLikes({
        category: categorySlug,
        userId: user.id,
        limit: CATEGORY_TEMPLATES_PAGE_SIZE,
      });
      const batch = templatesListFromApiResponse(response);
      setTemplates(batch);
      setTemplatesHasMore(batch.length === CATEGORY_TEMPLATES_PAGE_SIZE);
    } catch (error) {
      console.error('Error fetching templates:', error);
      const errorMessage = error instanceof Error
        ? error.message
        : 'Unable to load templates. Please check your connection and try again.';
      setTemplatesError(errorMessage);
      setTemplates([]);
      setTemplatesHasMore(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoadingTemplates(false);
    }
  };

  const loadMoreTemplates = async () => {
    if (!selectedCategory || isLoadingMoreTemplates || isLoadingTemplates) return;
    try {
      setIsLoadingMoreTemplates(true);
      setTemplatesError(null);
      const offset = templatesRef.current.length;
      const response = await api.getTemplatesWithLikes({
        category: selectedCategory,
        userId: user.id,
        limit: CATEGORY_TEMPLATES_PAGE_SIZE,
        offset,
      });
      const batch = templatesListFromApiResponse(response);
      setTemplates((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const merged = [...prev];
        for (const t of batch) {
          if (!seen.has(t.id)) {
            seen.add(t.id);
            merged.push(t);
          }
        }
        return merged;
      });
      setTemplatesHasMore(batch.length === CATEGORY_TEMPLATES_PAGE_SIZE);
    } catch (error) {
      console.error('Error loading more templates:', error);
      const errorMessage = error instanceof Error
        ? error.message
        : 'Unable to load more templates.';
      setTemplatesError(errorMessage);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoadingMoreTemplates(false);
    }
  };

  const fetchTrendingTemplates = async () => {
    try {
      setIsLoadingTrending(true);
      setTrendingError(null);
      setTrendingTemplates([]);

      const response = await api.getTemplatesWithLikes({
        userId: user.id,
        sort: 'trending',
        limit: TRENDING_LIMIT,
      });
      const batch = templatesListFromApiResponse(response);
      // Ensure deterministic order if backend doesn't sort
      batch.sort((a, b) => (b.like_count ?? 0) - (a.like_count ?? 0));
      setTrendingTemplates(batch);
    } catch (error) {
      console.error('Error fetching trending templates:', error);
      const errorMessage = error instanceof Error
        ? error.message
        : 'Unable to load trending templates. Please check your connection and try again.';
      setTrendingError(errorMessage);
      setTrendingTemplates([]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoadingTrending(false);
    }
  };

  const fetchLikedTemplates = async () => {
    try {
      setIsLoadingLiked(true);
      setLikedError(null);
      const response = await api.getLikedTemplates(user.id);
      if (response.success && response.data) {
        setLikedTemplates(Array.isArray(response.data) ? response.data : []);
      } else if (Array.isArray(response)) {
        setLikedTemplates(response);
      } else if (response.data && Array.isArray(response.data)) {
        setLikedTemplates(response.data);
      } else {
        setLikedTemplates([]);
      }
    } catch (error) {
      console.error('Error fetching liked templates:', error);
      const errorMessage = error instanceof Error
        ? error.message
        : 'Unable to load liked templates. Please check your connection and try again.';
      setLikedError(errorMessage);
      setLikedTemplates([]);
    } finally {
      setIsLoadingLiked(false);
    }
  };

  const updateTemplateLikeState = (templateId: string, nextLiked: boolean, nextCount?: number) => {
    setTemplates(prev =>
      prev.map(t =>
        t.id === templateId
          ? { ...t, liked: nextLiked, like_count: typeof nextCount === 'number' ? nextCount : t.like_count }
          : t
      )
    );
    setTrendingTemplates((prev) =>
      prev.map((t) =>
        t.id === templateId
          ? { ...t, liked: nextLiked, like_count: typeof nextCount === 'number' ? nextCount : t.like_count }
          : t
      )
    );
    setLikedTemplates(prev => {
      const exists = prev.some(t => t.id === templateId);
      if (nextLiked) {
        if (exists) {
          return prev.map(t =>
            t.id === templateId
              ? { ...t, liked: true, like_count: typeof nextCount === 'number' ? nextCount : t.like_count }
              : t
          );
        }
        const fromTrending = trendingTemplatesRef.current.find((t) => t.id === templateId);
        const fromGrid = templatesRef.current.find((t) => t.id === templateId) || fromTrending;
        if (fromGrid) {
          return [{ ...fromGrid, liked: true, like_count: typeof nextCount === 'number' ? nextCount : fromGrid.like_count }, ...prev];
        }
        return prev;
      }
      // unliked
      return prev.filter(t => t.id !== templateId);
    });
  };

  const handleToggleLike = async (template: Template) => {
    const currentlyLiked = !!template.liked;
    const optimisticCount = Math.max(0, (template.like_count ?? 0) + (currentlyLiked ? -1 : 1));
    updateTemplateLikeState(template.id, !currentlyLiked, optimisticCount);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const res = currentlyLiked
        ? await api.unlikeTemplate(template.id, user.id)
        : await api.likeTemplate(template.id, user.id);
      if (res && res.success) {
        updateTemplateLikeState(template.id, !!res.liked, typeof res.like_count === 'number' ? res.like_count : optimisticCount);
      } else {
        // revert if backend rejected
        updateTemplateLikeState(template.id, currentlyLiked, template.like_count ?? 0);
      }
    } catch (e) {
      updateTemplateLikeState(template.id, currentlyLiked, template.like_count ?? 0);
    }
  };

  const getFileUrl = (fileUrl: string) => {
    // If file_url already starts with http, return as is
    if (fileUrl.startsWith('http')) {
      return fileUrl;
    }
    // Extract base URL without /api suffix for static files (uploads)
    const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api';
    const baseUrl = API_BASE_URL.replace(/\/api$/, ''); // Remove /api suffix if present
    return `${baseUrl}${fileUrl}`;
  };

  /** Thumbnail for continue cards: saved URL first, then any loaded template list (category grid is often empty on home). */
  const resolveContinueTemplateThumbnail = useCallback(
    (saved: SavedTemplate): string | null => {
      if (saved.templateFileUrl) return saved.templateFileUrl;
      const id = String(saved.templateId);
      const pools: Template[][] = [templates, trendingTemplates, likedTemplates, ...Object.values(homePreviewBySlug)];
      for (const pool of pools) {
        const found = pool.find((t) => String(t.id) === id);
        if (found?.file_url) return found.file_url;
      }
      return null;
    },
    [templates, trendingTemplates, likedTemplates, homePreviewBySlug]
  );

  const handleTemplatePress = (templateOrId: string | Template) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const templateId = typeof templateOrId === 'string' ? templateOrId : templateOrId.id;
    const meta = typeof templateOrId === 'string' ? null : templateOrId;
    const categorySlug =
      activeTab === 'home'
        ? selectedCategory || meta?.category_slug || undefined
        : activeTab === 'trending'
          ? meta?.category_slug || undefined
          : undefined;
    onNavigate?.('template', {
      id: templateId,
      ...(categorySlug ? { category: categorySlug } : {}),
      ...(activeTab === 'trending' ? { sort: 'trending' as const } : {}),
      ...(activeTab === 'liked' ? { source: 'liked' as const } : {}),
    });
  };

  const handleContinuePress = (templateId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onNavigate?.('template', { id: templateId, edit: true, continue: 'true' });
  };

  const handleRetry = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (activeTab === 'trending') {
      fetchTrendingTemplates();
      return;
    }
    if (selectedCategory) {
      fetchTemplatesFirstPage(selectedCategory);
    } else {
      fetchCategories();
    }
  };

  const handleCategorySelect = (categorySlug: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedCategory(categorySlug);
  };

  const handleBackToCategories = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedCategory(null);
    setTemplates([]);
    setShowFullCategoryGrid(false);
  };

  const HomeTopBar = (
    <View style={styles.homeHeader}>
      <View style={styles.homeHeaderInner}>
        <Text style={styles.homeHeaderTitle}>Indipix</Text>

        <View style={styles.homeHeaderRight}>
          <TouchableOpacity
            style={styles.iconButton}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onNavigate?.('notifications');
            }}
            activeOpacity={0.85}
          >
            <Bell size={22} color={HOME_COLORS.secondary} />
            {unreadNotificationCount > 0 ? <View style={styles.notificationDot} /> : null}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.profileButton}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onNavigate?.('profile');
            }}
            activeOpacity={0.85}
          >
            {user.profile_photo_url ? (
              <Image
                source={{ uri: getFileUrl(user.profile_photo_url) }}
                style={styles.profilePhoto}
                resizeMode="cover"
              />
            ) : (
              <User size={17} color="#9ca3af" />
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  return (
    <Animated.View style={[styles.container, { opacity: fadeAnim }]}>
      {activeTab === 'contact' || activeTab === 'downloads' ? (
        <View style={styles.tabFullScreen}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={styles.userName}>{userName}</Text>
              <Text style={styles.userCategory}>{categoryDisplay}</Text>
            </View>
            <View style={styles.headerRight}>
              <TouchableOpacity
                style={styles.iconButton}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onNavigate?.('notifications');
                }}
              >
                <Bell size={22} color={HOME_COLORS.secondary} />
                {unreadNotificationCount > 0 ? <View style={styles.notificationDot} /> : null}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.profileButton}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onNavigate?.('profile');
                }}
              >
                {user.profile_photo_url ? (
                  <Image
                    source={{ uri: getFileUrl(user.profile_photo_url) }}
                    style={styles.profilePhoto}
                    resizeMode="cover"
                  />
                ) : (
                  <User size={17} color="#9ca3af" />
                )}
              </TouchableOpacity>
            </View>
          </View>
          {activeTab === 'contact' ? (
            <ContactSuggestionsScreen user={user} />
          ) : (
            <View style={styles.downloadsTabBody}>
              <Text style={styles.sectionTitle}>Downloads</Text>
              {downloadsError ? (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>{downloadsError}</Text>
                  <TouchableOpacity onPress={loadDownloadedTemplates} style={styles.retryButton}>
                    <Text style={styles.retryButtonText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : downloadedTemplates.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>No downloads yet</Text>
                  <Text style={[styles.emptyText, { fontSize: 12, marginTop: 8 }]}>
                    Download a template to see it here
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.scrollView}
                  contentContainerStyle={[styles.scrollContent, { paddingTop: 14 }]}
                  showsVerticalScrollIndicator={false}
                >
                  <View style={styles.templatesGrid}>
                    {downloadedTemplates.map((template) => (
                      <HomeCategoryTemplateGridCard
                        key={template.id}
                        template={template}
                        getFileUrl={getFileUrl}
                        onPressTemplate={handleTemplatePress}
                        onToggleLike={handleToggleLike}
                      />
                    ))}
                  </View>
                </ScrollView>
              )}
            </View>
          )}
        </View>
      ) : (
      <View style={styles.mainWithFixedHeader}>
        {activeTab === 'home' ? (
          HomeTopBar
        ) : (
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={styles.userName}>{userName}</Text>
              <Text style={styles.userCategory}>{categoryDisplay}</Text>
            </View>
            <View style={styles.headerRight}>
              <TouchableOpacity
                style={styles.iconButton}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onNavigate?.('notifications');
                }}
              >
                <Bell size={22} color={HOME_COLORS.secondary} />
                {unreadNotificationCount > 0 ? <View style={styles.notificationDot} /> : null}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.profileButton}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onNavigate?.('profile');
                }}
              >
                {user.profile_photo_url ? (
                  <Image
                    source={{ uri: getFileUrl(user.profile_photo_url) }}
                    style={styles.profilePhoto}
                    resizeMode="cover"
                  />
                ) : (
                  <User size={17} color="#9ca3af" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {activeTab === 'home' ? <HomeCarouselBanner getFileUrl={getFileUrl} fixed /> : null}

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            {
              // Ensure content never sits behind the floating bottom bar
              paddingBottom: Math.max(120, insets.bottom + 120),
            },
          ]}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={HOME_COLORS.primary}
              colors={[HOME_COLORS.primary]}
            />
          }
        >
        <View style={[styles.mainContent, activeTab === 'home' && styles.mainContentHome]}>
          {activeTab === 'liked' ? (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Liked Templates</Text>
                <Text style={styles.sectionSubtitle}>Your saved favourites</Text>
              </View>
              <View style={styles.templatesGrid}>
                {isLoadingLiked && !refreshing ? (
                  <>
                    <TemplateSkeleton />
                    <TemplateSkeleton />
                    <TemplateSkeleton />
                    <TemplateSkeleton />
                  </>
                ) : likedError ? (
                  <View style={styles.errorContainer}>
                    <Text style={styles.errorText}>{likedError}</Text>
                    <TouchableOpacity onPress={fetchLikedTemplates} style={styles.retryButton}>
                      <Text style={styles.retryButtonText}>Retry</Text>
                    </TouchableOpacity>
                  </View>
                ) : likedTemplates.length === 0 ? (
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>No liked templates yet</Text>
                    <Text style={[styles.emptyText, { fontSize: 12, marginTop: 8 }]}>
                      Tap the heart on any template to save it here
                    </Text>
                  </View>
                ) : (
                  likedTemplates.map((template) => (
                    <HomeCategoryTemplateGridCard
                      key={template.id}
                      template={template}
                      getFileUrl={getFileUrl}
                      onPressTemplate={handleTemplatePress}
                      onToggleLike={handleToggleLike}
                    />
                  ))
                )}
              </View>
            </>
          ) : activeTab === 'trending' ? (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Trending</Text>
              </View>
              {isLoadingTrending && !refreshing ? (
                <View style={styles.trendingLoadingSections}>
                  {[1, 2, 3].map((i) => (
                    <View key={i} style={styles.trendingCategorySection}>
                      <View style={styles.trendingSkeletonTitle} />
                      <View style={styles.trendingSkeletonSubtitle} />
                      <View style={styles.templatesGrid}>
                        <TemplateSkeleton />
                        <TemplateSkeleton />
                        <TemplateSkeleton />
                        <TemplateSkeleton />
                      </View>
                    </View>
                  ))}
                </View>
              ) : trendingError ? (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>{trendingError}</Text>
                  <TouchableOpacity onPress={fetchTrendingTemplates} style={styles.retryButton}>
                    <Text style={styles.retryButtonText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : trendingTemplates.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>No trending templates yet</Text>
                  <Text style={[styles.emptyText, { fontSize: 12, marginTop: 8 }]}>
                    Like templates to help them show up here
                  </Text>
                </View>
              ) : (
                <View style={styles.templatesGrid}>
                  {trendingTemplates.map((template) => (
                    <HomeCategoryTemplateGridCard
                      key={template.id}
                      template={template}
                      getFileUrl={getFileUrl}
                      onPressTemplate={handleTemplatePress}
                      onToggleLike={handleToggleLike}
                    />
                  ))}
                </View>
              )}
            </>
          ) : (
            <>
          {activeTab === 'home' && !selectedCategory && !showFullCategoryGrid ? (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pillsRowContent}
                style={styles.pillsRow}
              >
                {isLoadingCategories ? (
                  <View style={styles.pillsLoading}>
                    <ActivityIndicator color={THEME.primary} />
                  </View>
                ) : (
                  homeCategoryPills.map((c, idx) => {
                    const active = (activeHomeCategorySlug ? c.slug === activeHomeCategorySlug : idx === 0);
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.pill, active ? styles.pillActive : styles.pillInactive]}
                        onPress={() => handleCategorySelect(c.slug)}
                        activeOpacity={0.85}
                      >
                        <Text style={[styles.pillText, active ? styles.pillTextActive : styles.pillTextInactive]}>
                          {c.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>

              <View style={styles.sectionRowHeader}>
                <Text style={styles.sectionRowTitle}>Festival Spotlight</Text>
                <TouchableOpacity
                  onPress={() => {
                    if (activeHomeCategorySlug) handleCategorySelect(activeHomeCategorySlug);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.sectionRowAction}>SEE ALL</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.spotlightGrid}>
                <TouchableOpacity
                  style={styles.spotlightBig}
                  onPress={() => spotlightTemplates[0] && handleTemplatePress(spotlightTemplates[0])}
                  activeOpacity={0.88}
                >
                  <Image
                    source={{
                      uri:
                        (spotlightTemplates[0]?.file_url ? getFileUrl(spotlightTemplates[0].file_url) : null) ??
                        'https://lh3.googleusercontent.com/aida-public/AB6AXuAE7MYWkHPuXBDFWjQIMLBvQ6dISsFi1L-U4TrpI4-rfHiI0i9tBWLEpnvFjoZL8STgmCXDCemzkOkDiGJIZUJftophDG7OOqOMaB1oakV2pGWAagsMhJEK6p3pCoeP0h43AebC7SJPcegYUmkA2KO3vfh6aMDxw0zBJjxyaTiR10JgVcKgt5CJUxXZN5XK7-xNuXxE5jLiEE06ZnDPaNelsLq_q0D01JoMUAgWC-iDHeGTMIO63idj_ZfOjyaFxfjXTvC65cG02T3g',
                    }}
                    style={styles.spotlightImage}
                    resizeMode="cover"
                  />
                  <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.65)']} style={styles.spotlightOverlay}>
                    <Text style={styles.spotlightBigTitle} numberOfLines={1}>
                      {spotlightTemplates[0]?.name ?? activeHomeCategory?.name ?? 'Spotlight'}
                    </Text>
                    <View style={styles.spotlightStatsRow}>
                      <View style={styles.spotlightStatPill}>
                        <Text style={styles.spotlightStatText}>❤️ {spotlightTemplates[0]?.like_count ?? 0}</Text>
                      </View>
                      <View style={styles.spotlightStatPill}>
                        <Text style={styles.spotlightStatText}>⬇️ {spotlightTemplates[0]?.download_count ?? 0}</Text>
                      </View>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>

                <View style={styles.spotlightSmallCol}>
                  {[spotlightTemplates[1], spotlightTemplates[2]].map((t, i) => (
                    <TouchableOpacity
                      key={t?.id ?? `spot-${i}`}
                      style={styles.spotlightSmall}
                      onPress={() => t && handleTemplatePress(t)}
                      activeOpacity={0.88}
                      disabled={!t}
                    >
                      <Image
                        source={{
                          uri:
                            (t?.file_url ? getFileUrl(t.file_url) : null) ??
                            (i === 0
                              ? 'https://lh3.googleusercontent.com/aida-public/AB6AXuBMxOhmwIaHmHRsDcPsREmP4rbXd99I5e8QbjDCKrLEou3uzMzQD9e8bboL9qL7tmOM6k7ny2FpAEwZqtIGm3sdMlJC3xxSrPfAoILHYnc_rXi3tedmx-NUt-hQhUV-y2BuTpmq2_KvnnWoPSD7aB_EKgtOwMvYXtKpiWPZhJVOs5XWEHR4dPZyTgou3fClIxRPznKN6jHyggw3C3wRR86ImMY2Vk4ZfNADGlwPnAq8Vg7SdXRVPUds9wQSEvIYGNLU2GigHubnpKfe'
                              : 'https://lh3.googleusercontent.com/aida-public/AB6AXuBIIISAcL2_uP4srpBgcU72obb-4vYZte9ounuXbNQrazVn6lqY4u--ZgDSYjfSxhVCjN3j-2vRYFVyh6U6l5w-b3RFj9GlwYLO5LHDrILTH9ihP3LsF5GrvJiArRbbU2Q3CqnhQWWE8ZPVXSSIN3btx-aI5H3t6usUel-WCbmEsNl5doWmPP5kZz3nujav1Nm6R-ojFcfSb0eKVFAB3rJmsPWHYxWWWFEeyP0iMvAV22tn2Rlw9sHR-MjxM5EVuWiZ49yDbdJsUS2H'),
                        }}
                        style={styles.spotlightImage}
                        resizeMode="cover"
                      />
                      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} style={styles.spotlightOverlay}>
                        <Text style={styles.spotlightSmallLabel} numberOfLines={1}>
                          {(t?.name ?? 'SPECIAL').toUpperCase()}
                        </Text>
                      </LinearGradient>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.premiumWrap}>
                <LinearGradient
                  colors={[THEME.primary, THEME.primaryContainer, THEME.tertiaryContainer]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.premiumHero}
                >
                  <View style={styles.premiumHeroLeft}>
                    <Text style={styles.premiumHeroTitle}>Unlock Infinite Creativity</Text>
                    <Text style={styles.premiumHeroSubtitle}>
                      Get access to premium templates, HD downloads, and branding tools.
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.premiumHeroCta}
                    onPress={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)}
                    activeOpacity={0.9}
                  >
                    <Text style={styles.premiumHeroCtaText}>Go Premium</Text>
                  </TouchableOpacity>
                </LinearGradient>
              </View>
            </>
          ) : null}

          {/* Back Button - Show when category is selected */}
          {selectedCategory && (
            <TouchableOpacity
              style={styles.backButton}
              onPress={handleBackToCategories}
            >
              <Text style={styles.backButtonText}>← Back to Categories</Text>
            </TouchableOpacity>
          )}

          {/* Categories: home rows (5 categories × horizontal templates + View more) or full grid */}
          {!selectedCategory && (
            <>
              {!showFullCategoryGrid ? (
                <>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>Browse Categories</Text>
                  </View>
                  {isLoadingCategories && !refreshing ? (
                    <ActivityIndicator size="large" color={HOME_COLORS.primary} style={{ marginVertical: 20 }} />
                  ) : categoriesError ? (
                    <View style={styles.errorContainer}>
                      <Text style={styles.errorText}>{categoriesError}</Text>
                      <TouchableOpacity onPress={handleRetry} style={styles.retryButton}>
                        <Text style={styles.retryButtonText}>Retry</Text>
                      </TouchableOpacity>
                    </View>
                  ) : categories.length === 0 ? (
                    <View style={styles.emptyContainer}>
                      <Text style={styles.emptyText}>No categories available</Text>
                      <TouchableOpacity onPress={handleRetry} style={styles.retryButton}>
                        <Text style={styles.retryButtonText}>Refresh</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <>
                      {categories.slice(0, HOME_BROWSE_CATEGORY_ROWS).map((category) => (
                        <CategoryBrowseRow
                          key={category.id}
                          category={category}
                          templates={homePreviewBySlug[category.slug] ?? []}
                          loading={homePreviewLoading}
                          getFileUrl={getFileUrl}
                          onTemplatePress={handleTemplatePress}
                          onViewMore={() => handleCategorySelect(category.slug)}
                        />
                      ))}
                      {categories.length > HOME_BROWSE_CATEGORY_ROWS && (
                        <TouchableOpacity
                          style={styles.allCategoriesButton}
                          onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                            setShowFullCategoryGrid(true);
                          }}
                          activeOpacity={0.9}
                        >
                          <Text style={styles.allCategoriesButtonText}>
                            All categories ({categories.length})
                          </Text>
                          <Text style={styles.allCategoriesButtonHint}>See every category</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setShowFullCategoryGrid(false);
                    }}
                  >
                    <Text style={styles.backButtonText}>← Back to home</Text>
                  </TouchableOpacity>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>All categories</Text>
                    <Text style={styles.sectionSubtitle}>Select a category to view templates</Text>
                  </View>
                  <View style={styles.categoriesGrid}>
                    {categories.map((category) => {
                      const gradientColors: [string, string, ...string[]] = category.color
                        ? [category.color, `${category.color}CC`, `${category.color}99`]
                        : [HOME_COLORS.primary, HOME_COLORS.purple];

                      return (
                        <TouchableOpacity
                          key={category.id}
                          style={styles.categoryCardWrapper}
                          onPress={() => handleCategorySelect(category.slug)}
                          activeOpacity={0.9}
                        >
                          <LinearGradient
                            colors={gradientColors}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={styles.categoryCard}
                          >
                            <View style={styles.categoryCardContent}>
                              {category.icon && (
                                <View style={styles.categoryIconContainer}>
                                  <Text style={styles.categoryIcon}>{category.icon}</Text>
                                </View>
                              )}
                              <Text style={styles.categoryCardTitle}>{category.name}</Text>
                              {category.description && (
                                <Text style={styles.categoryCardDescription} numberOfLines={2}>
                                  {category.description}
                                </Text>
                              )}
                            </View>
                          </LinearGradient>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}
            </>
          )}

          {/* Templates Grid - Show when category is selected */}
          {selectedCategory && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  {categories.find(c => c.slug === selectedCategory)?.name || 'Templates'}
                </Text>
                <Text style={styles.sectionSubtitle}>Select a template to get started</Text>
              </View>
              <View style={styles.templatesGrid}>
            {isLoadingTemplates && !refreshing ? (
              <>
                <TemplateSkeleton />
                <TemplateSkeleton />
                <TemplateSkeleton />
                <TemplateSkeleton />
              </>
            ) : templatesError ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{templatesError}</Text>
                <TouchableOpacity onPress={handleRetry} style={styles.retryButton}>
                  <Text style={styles.retryButtonText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : templates.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyText}>
                  No templates available in this category yet
                </Text>
                <Text style={[styles.emptyText, { fontSize: 12, marginTop: 8 }]}>
                  Check back later or try another category
                </Text>
                <TouchableOpacity onPress={handleRetry} style={styles.retryButton}>
                  <Text style={styles.retryButtonText}>Refresh</Text>
                </TouchableOpacity>
              </View>
            ) : (
              templates.map((template) => (
                <HomeCategoryTemplateGridCard
                  key={template.id}
                  template={template}
                  getFileUrl={getFileUrl}
                  onPressTemplate={handleTemplatePress}
                  onToggleLike={handleToggleLike}
                />
              ))
            )}
              </View>
              {templates.length > 0 && templatesHasMore && !isLoadingTemplates && (
                <View style={styles.viewMoreRow}>
                  <TouchableOpacity
                    style={styles.viewMoreButton}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      loadMoreTemplates();
                    }}
                    disabled={isLoadingMoreTemplates}
                    activeOpacity={0.8}
                  >
                    {isLoadingMoreTemplates ? (
                      <ActivityIndicator color={COLORS.white} size="small" />
                    ) : (
                      <Text style={styles.viewMoreButtonText}>View more</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}

          {/* Continue Your Masterpiece Section */}
          {savedTemplates.length > 0 && (
            <View style={styles.continueSection}>
              <View style={styles.continueHeader}>
                <Edit3 size={20} color={HOME_COLORS.primary} />
                <Text style={styles.continueTitle}>Continue Your Masterpiece</Text>
              </View>
              <ScrollView 
                horizontal 
                showsHorizontalScrollIndicator={false}
                style={styles.continueScroll}
                contentContainerStyle={styles.continueScrollContent}
              >
                {savedTemplates.map((saved, index) => {
                  const thumbPath = resolveContinueTemplateThumbnail(saved);
                  return (
                    <TouchableOpacity
                      key={saved.storageKey || index}
                      style={styles.continueCard}
                      onPress={() => handleContinuePress(saved.templateId)}
                      activeOpacity={0.8}
                    >
                      {thumbPath ? (
                        <Image
                          source={{ uri: getFileUrl(thumbPath) }}
                          style={styles.continueImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.continuePlaceholder}>
                          <Text style={styles.continuePlaceholderText}>📝</Text>
                        </View>
                      )}
                      <View style={styles.continueCardContent}>
                        <Text style={styles.continueCardTitle} numberOfLines={1}>
                          {saved.templateName || 'Untitled'}
                        </Text>
                        <Text style={styles.continueCardSubtitle}>
                          {saved.textElements?.length || 0} text elements
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}
            </>
          )}
        </View>
        </ScrollView>
      </View>
      )}

      {/* Bottom Navigation */}
      <View
        style={[
          styles.bottomNav,
          {
            bottom: Math.max(12, insets.bottom + 8),
          },
        ]}
      >
        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'home' ? styles.navItemActive : null]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setActiveTab('home');
          }}
        >
          <Home size={22} color={activeTab === 'home' ? THEME.onPrimary : THEME.muted} />
          <Text style={[styles.navLabel, activeTab === 'home' ? styles.navLabelActivePill : null]}>Home</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'liked' ? styles.navItemActive : null]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setActiveTab('liked');
            setSelectedCategory(null);
          }}
        >
          <Heart
            size={22}
            color={activeTab === 'liked' ? THEME.onPrimary : THEME.muted}
            fill={activeTab === 'liked' ? THEME.onPrimary : 'transparent'}
          />
          <Text style={[styles.navLabel, activeTab === 'liked' ? styles.navLabelActivePill : null]}>Liked</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.navItem, activeTab === 'trending' ? styles.navItemActive : null]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setActiveTab('trending');
            setSelectedCategory(null);
          }}
        >
          <TrendingUp
            size={22}
            color={activeTab === 'trending' ? THEME.onPrimary : THEME.muted}
          />
          <Text style={[styles.navLabel, activeTab === 'trending' ? styles.navLabelActivePill : null]}>Trending</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'downloads' ? styles.navItemActive : null]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setActiveTab('downloads');
            setSelectedCategory(null);
          }}
        >
          <Download size={22} color={activeTab === 'downloads' ? THEME.onPrimary : THEME.muted} />
          <Text style={[styles.navLabel, activeTab === 'downloads' ? styles.navLabelActivePill : null]}>Downloads</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.navItem, activeTab === 'contact' ? styles.navItemActive : null]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setActiveTab('contact');
            setSelectedCategory(null);
          }}
        >
          <Mail size={22} color={activeTab === 'contact' ? THEME.onPrimary : THEME.muted} />
          <Text style={[styles.navLabel, activeTab === 'contact' ? styles.navLabelActivePill : null]}>Contact</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const HOME_COLORS = {
  primary: '#8B1A3D', // Maroon
  secondary: '#EAB308', // Gold/Yellow
  purple: '#7C3AED', // Purple for gradients
  background: '#FFFFFF', // White background
  cardBeige: '#FAF8F3', // Light beige for cards
  textDark: '#1F2937', // Dark grey text
  textLight: '#6B7280', // Light grey text
  gold: '#FBBF24', // Gold accent
};

const THEME = {
  background: '#F9F9FB',
  surface: '#FFFFFF',
  surfaceLow: '#F3F3F5',
  surfaceHigh: '#EEEFF2',
  primary: '#570013',
  primaryContainer: '#800020',
  tertiaryContainer: '#71202B',
  secondaryContainer: '#FED65B',
  onSecondaryContainer: '#745C00',
  onPrimary: '#FFFFFF',
  outlineVariant: '#E0BFBF',
  outline: '#8C7071',
  text: '#1A1C1D',
  muted: 'rgba(26,28,29,0.50)',
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.background,
  },
  tabFullScreen: {
    flex: 1,
  },
  mainWithFixedHeader: {
    flex: 1,
  },
  downloadsTabBody: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 20,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 80,
  },
  homeHeader: {
    backgroundColor: HOME_COLORS.primary,
    paddingTop: 36,
    paddingBottom: 12,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 6,
  },
  homeHeaderInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  homeHeaderTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.white,
    letterSpacing: 0.2,
  },
  homeHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  header: {
    backgroundColor: HOME_COLORS.primary,
    paddingTop: 36,
    paddingBottom: 12,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 6,
  },
  headerLeft: {
    marginBottom: 4,
    paddingRight: 120,
  },
  userName: {
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.white,
    letterSpacing: 0.3,
  },
  userCategory: {
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    position: 'absolute',
    top: 44,
    right: 20,
  },
  iconButton: {
    position: 'relative',
    padding: 4,
  },
  notificationDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: HOME_COLORS.secondary,
  },
  profileButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  profilePhoto: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  mainContent: {
    paddingHorizontal: 8,
    marginTop: 14,
    position: 'relative',
    zIndex: 10,
  },
  /** Tighter top gap when carousel is fixed above the scroll area */
  mainContentBelowFixedCarousel: {
    marginTop: 6,
  },
  mainContentHome: {
    paddingHorizontal: 16,
    marginTop: 10,
  },
  /** Pinned under header on Home tab; does not scroll with categories/templates */
  homeCarouselFixed: {
    backgroundColor: THEME.background,
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(224,191,191,0.20)',
  },
  homeCarouselWrap: {
    width: '100%',
    aspectRatio: 2.25 / 1,
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 0,
    backgroundColor: '#f3f4f6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  homeCarouselScroll: {
    flex: 1,
  },
  homeCarouselSlide: {
    aspectRatio: 2.25 / 1,
    overflow: 'hidden',
  },
  homeCarouselImage: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  tabsContainer: {
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 9999,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: HOME_COLORS.primary,
    borderColor: HOME_COLORS.primary,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 4,
  },
  tabText: {
    fontSize: 14,
    fontWeight: '500',
    color: HOME_COLORS.textLight,
  },
  tabTextActive: {
    color: COLORS.white,
    fontWeight: '600',
  },
  templatesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  viewMoreRow: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 14,
    marginTop: -4,
  },
  viewMoreButton: {
    backgroundColor: HOME_COLORS.primary,
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 10,
    minWidth: 160,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewMoreButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '600',
  },
  templateCard: {
    width: '47%',
    backgroundColor: HOME_COLORS.cardBeige,
    borderRadius: 12,
    padding: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  /** No Use row: remove light outline that framed the card + old action area. */
  templateCardThumbOnly: {
    borderWidth: 0,
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: HOME_COLORS.gold,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderBottomLeftRadius: 8,
    zIndex: 1,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
  },
  templateNameHint: {
    fontSize: 9,
    fontWeight: '400',
    color: HOME_COLORS.textLight,
    opacity: 0.38,
    marginBottom: 6,
    marginTop: 2,
  },
  templateCardOverlayGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 22,
    paddingBottom: 8,
    paddingHorizontal: 8,
  },
  templateCardOverlayTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.white,
    lineHeight: 18,
  },
  templateGridHeartBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  templateImageContainer: {
    position: 'relative',
    width: '100%',
    borderRadius: 10,
    marginBottom: 4,
    aspectRatio: 1,
    overflow: 'hidden',
    backgroundColor: '#f3f4f6',
  },
  templateImageContainerThumbOnly: {
    marginBottom: 0,
  },
  templateImage: {
    width: '100%',
    height: '100%',
  },
  templateFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  originalPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: HOME_COLORS.textLight,
    textDecorationLine: 'line-through',
    marginRight: 4,
  },
  price: {
    fontSize: 12,
    fontWeight: '700',
    color: HOME_COLORS.gold,
  },
  actionButton: {
    backgroundColor: HOME_COLORS.cardBeige,
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
  },
  likeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: COLORS.white,
  },
  likeCount: {
    fontSize: 12,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
  },
  premiumBanner: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  premiumTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.white,
    marginBottom: 4,
  },
  premiumSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  upgradeButton: {
    backgroundColor: HOME_COLORS.gold,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  upgradeText: {
    fontSize: 14,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
  },
  bottomNav: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    paddingTop: 10,
    paddingBottom: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(224,191,191,0.20)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 8,
    borderRadius: 24,
  },
  navItem: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
    paddingTop: 4,
    paddingBottom: 6,
  },
  navItemActive: {
    backgroundColor: THEME.primary,
    borderRadius: 16,
    marginHorizontal: 8,
    paddingVertical: 8,
  },
  navLabel: {
    fontSize: 10,
    fontWeight: '500',
    color: HOME_COLORS.textLight,
  },
  navLabelActive: {
    color: HOME_COLORS.primary,
  },
  navLabelActivePill: {
    color: THEME.onPrimary,
    fontWeight: '800',
  },
  trendingCategorySection: {
    marginBottom: 18,
  },
  trendingCategoryTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
    marginBottom: 4,
  },
  trendingCategorySubtitle: {
    fontSize: 12,
    color: HOME_COLORS.textLight,
    marginBottom: 8,
  },
  trendingLoadingSections: {
    marginTop: 4,
  },
  trendingSkeletonTitle: {
    height: 18,
    width: '45%',
    backgroundColor: '#E5E7EB',
    borderRadius: 6,
    marginBottom: 10,
  },
  trendingSkeletonSubtitle: {
    height: 12,
    width: '70%',
    backgroundColor: '#F3F4F6',
    borderRadius: 4,
    marginBottom: 14,
  },
  loadingContainer: {
    width: '100%',
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: HOME_COLORS.textLight,
  },
  errorContainer: {
    width: '100%',
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontSize: 14,
    color: '#EF4444',
    marginBottom: 12,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: HOME_COLORS.primary,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  retryButtonText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '600',
  },
  emptyContainer: {
    width: '100%',
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: HOME_COLORS.textLight,
  },
  placeholderImage: {
    width: '100%',
    height: '100%',
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
  },
  placeholderText: {
    fontSize: 12,
    color: HOME_COLORS.textLight,
  },
  continueSection: {
    marginBottom: 14,
    marginTop: 10,
    paddingHorizontal: 0,
  },
  continueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  continueTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
  },
  continueScroll: {
    marginHorizontal: -8,
  },
  continueScrollContent: {
    paddingHorizontal: 8,
    gap: 12,
  },
  continueCard: {
    width: 140,
    backgroundColor: HOME_COLORS.cardBeige,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  continueImage: {
    width: '100%',
    height: 180,
    backgroundColor: '#E5E7EB',
  },
  continuePlaceholder: {
    width: '100%',
    height: 180,
    backgroundColor: '#E5E7EB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  continuePlaceholderText: {
    fontSize: 48,
  },
  continueCardContent: {
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  continueCardTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: HOME_COLORS.textDark,
    marginBottom: 4,
  },
  continueCardSubtitle: {
    fontSize: 11,
    color: HOME_COLORS.textLight,
  },
  // Skeleton loading styles
  skeletonCard: {
    width: '47%',
    backgroundColor: HOME_COLORS.cardBeige,
    borderRadius: 12,
    padding: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  skeletonImage: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#E5E7EB',
    borderRadius: 10,
    marginBottom: 4,
  },
  skeletonTitleCompact: {
    width: '55%',
    height: 10,
    backgroundColor: '#E5E7EB',
    borderRadius: 3,
    marginBottom: 4,
    opacity: 0.6,
  },
  // Category styles
  backButton: {
    marginBottom: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignSelf: 'flex-start',
  },
  backButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: HOME_COLORS.primary,
  },
  sectionHeader: {
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
    marginBottom: 2,
  },
  sectionSubtitle: {
    fontSize: 14,
    color: HOME_COLORS.textLight,
  },
  heroWrap: {
    marginBottom: 14,
  },
  heroCard: {
    width: '100%',
    aspectRatio: 21 / 9,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: THEME.surfaceHigh,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    padding: 18,
    justifyContent: 'flex-end',
  },
  heroKicker: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.6,
    marginBottom: 6,
  },
  heroTitle: {
    color: THEME.onPrimary,
    fontSize: 26,
    fontWeight: '800',
    lineHeight: 30,
    marginBottom: 8,
  },
  heroSubtitle: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    fontWeight: '600',
    maxWidth: 320,
    marginBottom: 12,
  },
  heroCta: {
    alignSelf: 'flex-start',
    backgroundColor: THEME.secondaryContainer,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  heroCtaText: {
    color: THEME.onSecondaryContainer,
    fontSize: 13,
    fontWeight: '800',
  },
  pillsRow: {
    marginBottom: 18,
    marginHorizontal: -16,
  },
  pillsRowContent: {
    paddingHorizontal: 16,
    paddingRight: 16,
    gap: 10,
    paddingVertical: 2,
  },
  pillsLoading: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  pill: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillActive: {
    backgroundColor: THEME.primary,
    borderColor: THEME.primary,
  },
  pillInactive: {
    backgroundColor: THEME.surfaceLow,
    borderColor: 'rgba(224,191,191,0.18)',
  },
  pillText: {
    fontSize: 13,
    fontWeight: '800',
  },
  pillTextActive: {
    color: THEME.onPrimary,
  },
  pillTextInactive: {
    color: 'rgba(88,65,65,0.95)',
  },
  sectionRowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 12,
    marginTop: 6,
  },
  sectionRowTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: THEME.text,
    letterSpacing: 0.1,
  },
  sectionRowAction: {
    fontSize: 12,
    fontWeight: '900',
    color: THEME.primary,
    letterSpacing: 0.8,
  },
  spotlightGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 18,
  },
  spotlightBig: {
    flex: 2,
    aspectRatio: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: THEME.surfaceHigh,
  },
  spotlightSmallCol: {
    flex: 1,
    gap: 12,
  },
  spotlightSmall: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: THEME.surfaceHigh,
  },
  spotlightImage: {
    width: '100%',
    height: '100%',
  },
  spotlightOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 24,
  },
  spotlightBigTitle: {
    color: THEME.onPrimary,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 8,
  },
  spotlightSmallLabel: {
    color: THEME.onPrimary,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  spotlightStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  spotlightStatPill: {
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  spotlightStatText: {
    color: 'rgba(255,255,255,0.90)',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  premiumWrap: {
    marginBottom: 18,
  },
  premiumHero: {
    borderRadius: 24,
    paddingVertical: 18,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    overflow: 'hidden',
    shadowColor: THEME.primary,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 10,
  },
  premiumHeroLeft: {
    flex: 1,
    paddingRight: 8,
  },
  premiumHeroTitle: {
    color: THEME.onPrimary,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 6,
  },
  premiumHeroSubtitle: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  premiumHeroCta: {
    backgroundColor: THEME.secondaryContainer,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
  },
  premiumHeroCtaText: {
    color: THEME.onSecondaryContainer,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.0,
    textTransform: 'uppercase',
  },
  birthdaysRow: {
    paddingBottom: 6,
    paddingRight: 16,
    gap: 14,
  },
  birthdayCard: {
    width: 160,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: THEME.surfaceLow,
    borderWidth: 1,
    borderColor: 'rgba(224,191,191,0.18)',
  },
  birthdayThumb: {
    width: '100%',
    aspectRatio: 4 / 5,
    backgroundColor: THEME.surfaceHigh,
  },
  birthdayThumbImg: {
    width: '100%',
    height: '100%',
  },
  birthdayThumbSkel: {
    flex: 1,
    backgroundColor: '#E5E7EB',
  },
  birthdayMeta: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  birthdayTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.text,
    marginBottom: 2,
  },
  birthdayTag: {
    fontSize: 10,
    fontWeight: '900',
    color: 'rgba(88,65,65,0.75)',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  birthdayViewMore: {
    width: 170,
    borderRadius: 24,
    backgroundColor: 'rgba(226,226,228,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(224,191,191,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 18,
  },
  birthdayViewMoreIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(87,0,19,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  birthdayViewMoreArrow: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.primary,
  },
  birthdayViewMoreText: {
    fontSize: 13,
    fontWeight: '900',
    color: THEME.text,
    textAlign: 'center',
  },
  categoryBrowseSection: {
    marginBottom: 14,
  },
  categoryBrowseTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  categoryBrowseScrollContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingRight: 8,
  },
  homeTemplateThumb: {
    marginRight: 12,
  },
  homeTemplateThumbImageWrap: {
    position: 'relative',
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#f3f4f6',
  },
  homeTemplateThumbImage: {
    width: '100%',
    height: '100%',
  },
  homeTemplateThumbGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 22,
    paddingBottom: 8,
    paddingHorizontal: 8,
  },
  homeOverlayStatsRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    marginBottom: 4,
  },
  homeOverlayStatsText: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.85)',
    fontWeight: '600',
  },
  homeOverlayTitleSmall: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
    lineHeight: 15,
  },
  homeTemplateThumbImagePlaceholder: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    backgroundColor: '#E5E7EB',
  },
  homeViewMoreTile: {
    borderRadius: 12,
    borderWidth: 2,
    borderColor: HOME_COLORS.primary,
    backgroundColor: HOME_COLORS.cardBeige,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
    alignSelf: 'flex-start',
  },
  homeViewMoreText: {
    fontSize: 14,
    fontWeight: '800',
    color: HOME_COLORS.primary,
    textAlign: 'center',
  },
  homeViewMoreSubtext: {
    fontSize: 11,
    fontWeight: '500',
    color: HOME_COLORS.textLight,
    textAlign: 'center',
    marginTop: 4,
  },
  allCategoriesButton: {
    marginTop: 4,
    marginBottom: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: HOME_COLORS.cardBeige,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
  },
  allCategoriesButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: HOME_COLORS.textDark,
  },
  allCategoriesButtonHint: {
    fontSize: 12,
    color: HOME_COLORS.textLight,
    marginTop: 4,
  },
  categoriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 14,
    justifyContent: 'space-between',
  },
  categoryCardWrapper: {
    width: '47%',
    marginBottom: 12,
  },
  categoryCard: {
    borderRadius: 16,
    padding: 20,
    minHeight: 160,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  categoryCardContent: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  categoryIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  categoryIcon: {
    fontSize: 32,
  },
  categoryCardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.white,
    marginBottom: 6,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.2)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  categoryCardDescription: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.9)',
    textAlign: 'center',
    lineHeight: 16,
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1,
  },
});
