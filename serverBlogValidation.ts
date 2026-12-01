import sanitizeHtml from 'sanitize-html';
import type { BlogLocale, BlogTranslation } from './src/types';
import {
  BLOG_DEFAULT_CATEGORY,
  BLOG_LOCALES,
  BLOG_SLUG_PATTERN,
  isRetiredBlogSlug,
} from './src/blog/constants';

export class BlogValidationError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface NormalizedBlogInput {
  slug: string;
  categoryKey: string;
  coverImageUrl: string;
  coverImagePath: string;
  author: string;
  translations: Record<BlogLocale, BlogTranslation>;
  expectedVersion: number | null;
}

const LIMITS = {
  title: 220,
  excerpt: 700,
  content: 200_000,
  categoryLabel: 120,
  seoTitle: 90,
  metaDescription: 220,
  coverAlt: 220,
  author: 120,
  slug: 160,
  coverUrl: 2_000,
  coverPath: 600,
  tag: 50,
  tags: 25,
};

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').trim().slice(0, max);
}

function plainText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const sanitized = sanitizeHtml(value, {
    allowedTags: [],
    allowedAttributes: {},
  });
  return text(sanitized, max);
}

export function sanitizeBlogContent(value: unknown): string {
  if (typeof value !== 'string') return '';
  if (value.length > LIMITS.content) {
    throw new BlogValidationError(413, 'content_too_large', 'Article content is too large.');
  }

  const sanitized = sanitizeHtml(value, {
    allowedTags: [
      'p', 'br', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's',
      'ul', 'ol', 'li', 'blockquote', 'a', 'code', 'pre', 'hr', 'figure',
      'figcaption', 'img',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: 'a',
        attribs: {
          ...attribs,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      img: (_tagName, attribs) => ({
        tagName: 'img',
        attribs: {
          ...attribs,
          loading: 'lazy',
        },
      }),
    },
  });

  return sanitized.trim().slice(0, LIMITS.content);
}

export function slugifyBlogTitle(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, LIMITS.slug)
    .replace(/-+$/g, '');
}

function cleanSlug(raw: unknown, enTitle: string): string {
  const candidate = text(raw, LIMITS.slug) || slugifyBlogTitle(enTitle);
  if (!candidate || !BLOG_SLUG_PATTERN.test(candidate)) {
    throw new BlogValidationError(400, 'invalid_slug', 'Slug must contain lowercase letters, numbers and single hyphens.');
  }
  if (isRetiredBlogSlug(candidate)) {
    throw new BlogValidationError(409, 'reserved_slug', 'This URL belongs to a retired article and cannot be reused.');
  }
  return candidate;
}

function cleanCoverUrl(raw: unknown): string {
  const value = text(raw, LIMITS.coverUrl);
  if (!value) return '';
  if (value.startsWith('/api/blog/uploads/') || value.startsWith('/images/')) {
    if (value.includes('..')) {
      throw new BlogValidationError(400, 'invalid_cover_url', 'Cover image URL is invalid.');
    }
    return value;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') {
      throw new BlogValidationError(400, 'invalid_cover_url', 'Cover image URL must use HTTPS.');
    }
    return url.toString();
  } catch (error) {
    if (error instanceof BlogValidationError) throw error;
    throw new BlogValidationError(400, 'invalid_cover_url', 'Cover image URL is invalid.');
  }
}

function cleanCoverPath(raw: unknown): string {
  const value = text(raw, LIMITS.coverPath);
  if (value.includes('..') || value.includes('\\')) {
    throw new BlogValidationError(400, 'invalid_cover_path', 'Cover image path is invalid.');
  }
  return value;
}

function cleanTags(raw: unknown): string[] {
  const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of values) {
    const tag = plainText(item, LIMITS.tag).replace(/^#+/, '').trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= LIMITS.tags) break;
  }
  return tags;
}

function normalizeTranslation(locale: BlogLocale, raw: unknown, categoryKey: string): BlogTranslation {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const title = plainText(source.title, LIMITS.title);
  const excerpt = plainText(source.excerpt, LIMITS.excerpt);
  const categoryLabel = plainText(source.categoryLabel, LIMITS.categoryLabel) || categoryKey;
  return {
    locale,
    title,
    excerpt,
    contentHtml: sanitizeBlogContent(source.contentHtml),
    categoryLabel,
    tags: cleanTags(source.tags),
    seoTitle: plainText(source.seoTitle, LIMITS.seoTitle),
    metaDescription: plainText(source.metaDescription, LIMITS.metaDescription),
    coverAlt: plainText(source.coverAlt, LIMITS.coverAlt) || title,
  };
}

export function normalizeBlogInput(body: unknown): NormalizedBlogInput {
  const source = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const translationsSource = source.translations && typeof source.translations === 'object'
    ? source.translations as Record<string, unknown>
    : {};

  const categoryKeyRaw = text(source.categoryKey, 80) || BLOG_DEFAULT_CATEGORY;
  if (!BLOG_SLUG_PATTERN.test(categoryKeyRaw)) {
    throw new BlogValidationError(400, 'invalid_category', 'Category key must contain lowercase letters, numbers and single hyphens.');
  }

  const translations = {} as Record<BlogLocale, BlogTranslation>;
  for (const locale of BLOG_LOCALES) {
    translations[locale] = normalizeTranslation(locale, translationsSource[locale], categoryKeyRaw);
  }

  if (!translations.en.title) {
    throw new BlogValidationError(400, 'missing_title', 'An English title is required.');
  }

  const expectedVersionRaw = source.expectedVersion;
  let expectedVersion: number | null = null;
  if (expectedVersionRaw !== undefined && expectedVersionRaw !== null && expectedVersionRaw !== '') {
    const parsed = Number(expectedVersionRaw);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BlogValidationError(400, 'invalid_version', 'Expected version is invalid.');
    }
    expectedVersion = parsed;
  }

  return {
    slug: cleanSlug(source.slug, translations.en.title),
    categoryKey: categoryKeyRaw,
    coverImageUrl: cleanCoverUrl(source.coverImageUrl),
    coverImagePath: cleanCoverPath(source.coverImagePath),
    author: plainText(source.author, LIMITS.author) || 'ccjaouhara Atelier',
    translations,
    expectedVersion,
  };
}

export function assertBlogPublishable(input: NormalizedBlogInput): void {
  const en = input.translations.en;
  if (!en.title || !en.excerpt || !en.contentHtml || !en.categoryLabel) {
    throw new BlogValidationError(
      400,
      'incomplete_english_article',
      'English title, excerpt, content and category are required before publishing.',
    );
  }
  if (!input.coverImageUrl) {
    throw new BlogValidationError(400, 'missing_cover', 'A cover image is required before publishing.');
  }
}
