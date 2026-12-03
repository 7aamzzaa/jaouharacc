import { SITE_URL } from '../config/site';

export type Lang = 'en' | 'fr' | 'ar';

export const SUPPORTED_LANGS: readonly Lang[] = ['ar', 'fr', 'en'];
export const DEFAULT_LANG: Lang = 'ar';

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'en' || value === 'fr' || value === 'ar';
}

export function readLangFromSearch(search: string): Lang | null {
  try {
    const value = new URLSearchParams(search).get('lang');
    if (!value) return null;
    const normalized = value.trim().toLowerCase();
    return isLang(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function withLangParam(pathname: string, search: string, hash: string, lang: Lang): string {
  const params = new URLSearchParams(search);
  params.delete('lang');
  if (lang !== DEFAULT_LANG) params.set('lang', lang);

  const query = params.toString();
  const normalizedHash = hash && hash !== '#' ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
  return `${pathname || '/'}${query ? `?${query}` : ''}${normalizedHash}`;
}

export function canonicalUrlForLang(
  pathname: string,
  lang: Lang,
  options: { clean?: boolean } = {},
): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  const url = new URL(path, SITE_URL);

  if (!options.clean && lang !== DEFAULT_LANG) {
    url.searchParams.set('lang', lang);
  }

  return url.href;
}

export interface LanguageAlternate {
  hreflang: Lang | 'x-default';
  href: string;
}

export function buildLanguageAlternates(
  pathname: string,
  options: { frenchOnly?: boolean } = {},
): LanguageAlternate[] {
  if (options.frenchOnly) {
    const href = canonicalUrlForLang(pathname, 'fr', { clean: true });
    return [
      { hreflang: 'fr', href },
      { hreflang: 'x-default', href },
    ];
  }

  return [
    ...SUPPORTED_LANGS.map((lang) => ({
      hreflang: lang,
      href: canonicalUrlForLang(pathname, lang),
    })),
    { hreflang: 'x-default', href: canonicalUrlForLang(pathname, DEFAULT_LANG) },
  ];
}
