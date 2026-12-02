import type { PublicBlogArticle } from '../types';

export const BLOG_SITE_URL = 'https://www.ccjaouhara.com';

export function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function blogCanonicalUrl(slug: string): string {
  return `${BLOG_SITE_URL}/blog/${encodeURIComponent(slug)}`;
}

export function absoluteSiteUrl(value: string): string {
  if (/^https?:\/\//i.test(value)) return value;
  return `${BLOG_SITE_URL}${value.startsWith('/') ? '' : '/'}${value}`;
}

/**
 * The six published article URLs, in source order. Retired slugs live in
 * `src/blog/constants.ts` and are never part of this list.
 */
export function buildBlogSitemapUrls(
  articles: Record<string, Pick<PublicBlogArticle, 'slug'>>,
): string[] {
  return Object.values(articles).map((article) => blogCanonicalUrl(article.slug));
}

/**
 * BlogPosting structured data built only from fields supplied by the owner's
 * archive. The source does not provide publication dates, so no invented
 * datePublished/dateModified values are emitted.
 */
export function buildBlogPostingSchema(article: PublicBlogArticle): Record<string, unknown> {
  const canonical = blogCanonicalUrl(article.slug);
  const description = article.metaDescription || article.excerpt || '';
  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: article.title,
    description,
    inLanguage: 'fr',
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    url: canonical,
    image: article.coverImageUrl ? [absoluteSiteUrl(article.coverImageUrl)] : [],
    author: { '@type': 'Organization', name: article.author || 'CCJAOUHARA' },
    publisher: { '@type': 'Organization', name: 'CCJAOUHARA' },
  };
  if (article.focusKeyword) schema.keywords = article.focusKeyword;
  if (article.publishedAt) schema.datePublished = article.publishedAt;
  if (article.updatedAt) schema.dateModified = article.updatedAt;
  return schema;
}
