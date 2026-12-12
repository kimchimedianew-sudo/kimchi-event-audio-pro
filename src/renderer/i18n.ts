import { useApp } from './store';
import type { Lang } from '../shared/types';

/** Bilingual strings are written inline: t('Tiếng Việt', 'English'). Vietnamese is the default. */
export function useT() {
  const lang = useApp((s) => s.settings?.language ?? 'vi');
  return (vi: string, en: string) => (lang === 'en' ? en : vi);
}
export function tr(lang: Lang | undefined, vi: string, en: string) {
  return lang === 'en' ? en : vi;
}
