import type { BlogLocale } from '../types';

export const BLOG_LOCALES: readonly BlogLocale[] = ['en', 'fr', 'ar'];

export const RETIRED_BLOG_SLUGS = [
  '2026-jewelry-trends',
  'sustainable-luxury-jewelry',
  'how-to-layer-necklaces',
  'mixing-metals-guide',
  'jewelry-gift-guide',
  'birthstone-jewelry-guide',
  'clean-store-gold-jewelry',
  'jewelry-care-mistakes',
  'desk-to-dinner-jewelry',
  'power-of-statement-earrings',
  'sahara-collection-launch',
  'behind-design-moroccan-heritage',
  'top-trends-in-womens-accessories',
] as const;

export const BLOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const BLOG_COVER_MAX_BYTES = 3 * 1024 * 1024;
export const BLOG_DEFAULT_CATEGORY = 'journal';

export function isRetiredBlogSlug(slug: string): boolean {
  return (RETIRED_BLOG_SLUGS as readonly string[]).includes(slug);
}
