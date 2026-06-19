import { useFonts } from 'expo-font';
import {
  TiroDevanagariMarathi_400Regular,
  TiroDevanagariMarathi_400Regular_Italic,
} from '@expo-google-fonts/tiro-devanagari-marathi';
import { Amita_400Regular, Amita_700Bold } from '@expo-google-fonts/amita';

/** Font file map for `useFonts`; `fontFamily` on `Text` must match these keys. */
export const templateEditorLoadedFonts = {
  TiroDevanagariMarathi_400Regular,
  TiroDevanagariMarathi_400Regular_Italic,
  Amita_400Regular,
  Amita_700Bold,
};

export type TemplateFontOption = { value: string; label: string };

/** System / named web fonts stay as strings; Devanagari + calligraphy use loaded keys above. */
export const TEMPLATE_FONT_OPTIONS: TemplateFontOption[] = [
  { value: 'System', label: 'System' },
  { value: 'Poppins', label: 'Poppins' },
  { value: 'Inter', label: 'Inter' },
  { value: 'Roboto', label: 'Roboto' },
  { value: 'Arial', label: 'Arial' },
  { value: 'Times New Roman', label: 'Times New Roman' },
  { value: 'TiroDevanagariMarathi_400Regular', label: 'Marathi (Tiro)' },
  { value: 'TiroDevanagariMarathi_400Regular_Italic', label: 'Marathi (italic)' },
  { value: 'Amita_400Regular', label: 'Calligraphy' },
  { value: 'Amita_700Bold', label: 'Calligraphy bold' },
];

export function useTemplateEditorFonts() {
  return useFonts(templateEditorLoadedFonts);
}
