import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

import { SITE_URL } from './config/site';
import { useTranslation } from './i18n';
import {
  buildLanguageAlternates,
  canonicalUrlForLang,
  type LanguageAlternate,
} from './i18n/languageUrl';

const INDEXABLE_EXACT_PATHS = new Set([
  '/',
  '/shop',
  '/blog',
  '/faq',
  '/size-guide',
  '/shipping',
  '/about',
  '/press',
  '/contact',
  '/privacy',
]);

const NOINDEX_FOLLOW_PATHS = new Set(['/track-order']);

const NOINDEX_NOFOLLOW_PATHS = new Set([
  '/cart',
  '/checkout',
  '/order-confirmation',
  '/wishlist',
  '/admin',
]);

function normalizePath(pathname: string): string {
  const path = new URL(pathname, SITE_URL).pathname.replace(/\/+$/, '');
  return path || '/';
}

function ensureSingleMeta(attribute: 'name' | 'property', key: string, content: string): void {
  const selector = `meta[${attribute}="${key}"]`;
  const elements = Array.from(document.querySelectorAll<HTMLMetaElement>(selector));

  if (elements.length === 0) {
    const element = document.createElement('meta');
    element.setAttribute(attribute, key);
    element.setAttribute('content', content);
    document.head.appendChild(element);
    return;
  }

  elements[0].setAttribute('content', content);
  for (const extra of elements.slice(1)) extra.remove();
}

function ensureSingleCanonical(href: string): void {
  const elements = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]'));

  if (elements.length === 0) {
    const element = document.createElement('link');
    element.setAttribute('rel', 'canonical');
    element.setAttribute('href', href);
    document.head.appendChild(element);
    return;
  }

  elements[0].setAttribute('href', href);
  for (const extra of elements.slice(1)) extra.remove();
}

function replaceAlternateLinks(alternates: LanguageAlternate[]): void {
  for (const element of Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'))) {
    element.remove();
  }

  for (const alternate of alternates) {
    const element = document.createElement('link');
    element.setAttribute('rel', 'alternate');
    element.setAttribute('hreflang', alternate.hreflang);
    element.setAttribute('href', alternate.href);
    document.head.appendChild(element);
  }
}

function robotsDirective(path: string): string {
  if (NOINDEX_NOFOLLOW_PATHS.has(path)) return 'noindex, nofollow';
  if (NOINDEX_FOLLOW_PATHS.has(path)) return 'noindex, follow';
  if (INDEXABLE_EXACT_PATHS.has(path) || path.startsWith('/blog/') || path.startsWith('/product/')) {
    return 'index, follow';
  }
  return 'noindex, follow';
}

function isFrenchOnlyBlogArticle(path: string): boolean {
  return path.startsWith('/blog/');
}

/**
 * Client-side SPA route SEO. This manages canonical/og:url/robots and
 * hreflang after hydration; it does not add server-rendered SEO to the
 * initial HTML response for the SPA routes.
 */
export function useRouteSeo(): void {
  const { pathname } = useLocation();
  const { lang } = useTranslation();

  useEffect(() => {
    const path = normalizePath(pathname);
    const frenchOnly = isFrenchOnlyBlogArticle(path);
    const canonical = canonicalUrlForLang(path, frenchOnly ? 'fr' : lang, { clean: frenchOnly });
    const robots = robotsDirective(path);

    ensureSingleCanonical(canonical);
    ensureSingleMeta('property', 'og:url', canonical);
    ensureSingleMeta('name', 'robots', robots);

    replaceAlternateLinks(
      robots.startsWith('index')
        ? buildLanguageAlternates(path, { frenchOnly })
        : [],
    );
  }, [pathname, lang]);
}
