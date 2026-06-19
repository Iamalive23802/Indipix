export interface TextElement {
  id: string;
  text: string;
  /** English you type when Devanagari script mode is on (stored separately from displayed script). */
  sourceText?: string;
  targetLang?: 'en' | 'hi' | 'mr';
  /**
   * Legacy: script mode is implied when `targetLang` is `hi` or `mr` (English in `sourceText`, Devanagari in `text`).
   * Kept for older saved drafts; editor logic does not read this flag.
   */
  autoTranslate?: boolean;
  /** Internal marker to avoid re-running script conversion for the same English input. */
  lastTranslatedSourceText?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  fontFamily: string;
  textAlign?: 'left' | 'center' | 'right';
  textShadow?: boolean | 'small' | 'medium' | 'large';
}

export type ProfilePhotoShape = 'circle' | 'square' | 'rounded';

export interface ShapeElement {
  id: string;
  type: 'rect' | 'circle' | 'line';
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  /** If true, keep width/height equal when resizing (e.g. square, circle). */
  lockAspectRatio?: boolean;
  /** 0..1 where 0=square corners, 0.5≈pill (clamped by min(w,h)/2) */
  radiusPct?: number;
  rotationDeg?: number;
}

export interface Template {
  id: string;
  name: string;
  category_slug: string;
  category_name?: string;
  description: string | null;
  file_url: string;
  file_format: string;
  aspect_ratio: string;
  status: string;
}

export interface TemplateEditorProps {
  template: Template;
  onBack: () => void;
  onSave: () => void;
  continueEditing?: boolean; // If true, load saved state; if false/undefined, start fresh
}

export type ActiveProperty = 'font' | 'color' | 'size' | 'shadow' | 'format' | null;
