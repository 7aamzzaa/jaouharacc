import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import type {
  BlogAdminListResponse,
  BlogAdminPost,
  BlogKpis,
  BlogLocale,
  BlogStatus,
  BlogTranslation,
  PublicBlogArticle,
  PublicBlogPost,
} from './src/types';
import { BLOG_LOCALES, BLOG_COVER_MAX_BYTES, isRetiredBlogSlug } from './src/blog/constants';
import { getSupabaseClient, supabaseMode } from './serverDB';
import {
  assertBlogPublishable,
  BlogValidationError,
  type NormalizedBlogInput,
} from './serverBlogValidation';

const isServerless = process.env.VERCEL === '1' || process.env.VERCEL_FUNCTION === '1' || !!process.env.VERCEL_ENV;
const DATA_DIR = path.join(process.cwd(), 'data');
const BLOG_FILE = path.join(DATA_DIR, 'blogPosts.json');
export const BLOG_LOCAL_UPLOAD_DIR = path.join(DATA_DIR, 'blog-uploads');

export class BlogDataError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface BlogTranslationRow {
  locale: string;
  title: string | null;
  excerpt: string | null;
  content_html: string | null;
  category_label: string | null;
  tags: string[] | null;
  seo_title: string | null;
  meta_description: string | null;
  cover_alt: string | null;
}

interface BlogPostRow {
  id: string;
  slug: string;
  status: BlogStatus;
  category_key: string;
  cover_image_url: string | null;
  cover_image_path: string | null;
  author: string | null;
  version: number;
  published_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  blog_post_translations?: BlogTranslationRow[];
}

export interface BlogSaveRequest extends NormalizedBlogInput {
  id?: string | null;
}

export interface BlogCoverUploadResult {
  url: string;
  path: string;
}

function blankTranslation(locale: BlogLocale): BlogTranslation {
  return {
    locale,
    title: '',
    excerpt: '',
    contentHtml: '',
    categoryLabel: '',
    tags: [],
    seoTitle: '',
    metaDescription: '',
    coverAlt: '',
  };
}

function emptyTranslations(): Record<BlogLocale, BlogTranslation> {
  return {
    en: blankTranslation('en'),
    fr: blankTranslation('fr'),
    ar: blankTranslation('ar'),
  };
}

function requireSupabase() {
  const client = getSupabaseClient();
  if (!client || !supabaseMode) {
    throw new BlogDataError(503, 'supabase_not_configured', 'The blog database is not configured.');
  }
  return client;
}

function ensureLocalFile(): void {
  if (isServerless) {
    throw new BlogDataError(503, 'local_storage_unavailable', 'Blog persistence requires Supabase in this runtime.');
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(BLOG_FILE)) fs.writeFileSync(BLOG_FILE, '[]\n', 'utf8');
}

function readLocalPosts(): BlogAdminPost[] {
  ensureLocalFile();
  try {
    const parsed = JSON.parse(fs.readFileSync(BLOG_FILE, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) throw new Error('Invalid local blog store.');
    return parsed
      .filter((item): item is BlogAdminPost => Boolean(item && typeof item === 'object' && typeof (item as BlogAdminPost).id === 'string'))
      .map(normalizeLocalPost);
  } catch (error) {
    if (error instanceof BlogDataError) throw error;
    throw new BlogDataError(500, 'local_blog_read_failed', 'The local blog store could not be read.');
  }
}

function writeLocalPosts(posts: BlogAdminPost[]): void {
  if (isServerless) {
    throw new BlogDataError(503, 'local_storage_unavailable', 'Blog persistence requires Supabase in this runtime.');
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = `${BLOG_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(posts, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, BLOG_FILE);
}

function normalizeLocalPost(input: BlogAdminPost): BlogAdminPost {
  const translations = emptyTranslations();
  for (const locale of BLOG_LOCALES) {
    const existing = input.translations?.[locale];
    if (existing) {
      translations[locale] = {
        ...blankTranslation(locale),
        ...existing,
        locale,
        tags: Array.isArray(existing.tags) ? existing.tags : [],
      };
    }
  }
  return {
    ...input,
    status: input.status === 'published' ? 'published' : 'draft',
    translations,
  };
}

function mapTranslation(row: BlogTranslationRow, locale: BlogLocale): BlogTranslation {
  return {
    locale,
    title: row.title ?? '',
    excerpt: row.excerpt ?? '',
    contentHtml: row.content_html ?? '',
    categoryLabel: row.category_label ?? '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    seoTitle: row.seo_title ?? '',
    metaDescription: row.meta_description ?? '',
    coverAlt: row.cover_alt ?? '',
  };
}

function mapAdminRow(row: BlogPostRow): BlogAdminPost {
  const translations = emptyTranslations();
  for (const translation of row.blog_post_translations ?? []) {
    if (translation.locale === 'en' || translation.locale === 'fr' || translation.locale === 'ar') {
      translations[translation.locale] = mapTranslation(translation, translation.locale);
    }
  }
  return {
    id: row.id,
    slug: row.slug,
    status: row.status,
    categoryKey: row.category_key,
    coverImageUrl: row.cover_image_url ?? '',
    coverImagePath: row.cover_image_path ?? '',
    author: row.author ?? 'ccjaouhara Atelier',
    version: row.version,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    translations,
  };
}

function hasUsableTranslation(translation: BlogTranslation): boolean {
  return Boolean(translation.title && translation.contentHtml);
}

function mapPublicPost(row: BlogAdminPost, locale: BlogLocale): PublicBlogPost {
  const selected = row.translations[locale];
  const english = row.translations.en;
  const chosen = hasUsableTranslation(selected) ? selected : english;
  const availableLocales = BLOG_LOCALES.filter((candidate) =>
    hasUsableTranslation(row.translations[candidate]),
  );
  return {
    id: row.id,
    slug: row.slug,
    title: chosen.title,
    excerpt: chosen.excerpt,
    categoryKey: row.categoryKey,
    categoryLabel: chosen.categoryLabel || row.categoryKey,
    coverImageUrl: row.coverImageUrl,
    coverImageAlt: chosen.coverAlt || chosen.title,
    author: row.author,
    publishedAt: row.publishedAt ?? row.updatedAt,
    updatedAt: row.updatedAt,
    tags: chosen.tags,
    availableLocales,
  };
}

function toPublicArticle(row: BlogAdminPost, locale: BlogLocale): PublicBlogArticle {
  const selected = row.translations[locale];
  const english = row.translations.en;
  const chosen = hasUsableTranslation(selected) ? selected : english;
  return {
    ...mapPublicPost(row, locale),
    contentHtml: chosen.contentHtml,
  };
}

function sortByUpdatedDesc(posts: BlogAdminPost[]): BlogAdminPost[] {
  return [...posts].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

function computeKpis(posts: BlogAdminPost[]): BlogKpis {
  return {
    total: posts.length,
    published: posts.filter((post) => post.status === 'published').length,
    drafts: posts.filter((post) => post.status === 'draft').length,
  };
}

function buildCategories(posts: BlogAdminPost[]) {
  const map = new Map<string, string>();
  for (const post of posts) {
    if (!map.has(post.categoryKey)) {
      map.set(post.categoryKey, post.translations.en.categoryLabel || post.translations.en.categoryLabel || post.categoryKey);
    }
  }
  return Array.from(map.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

async function fetchSupabaseRows(options?: { publishedOnly?: boolean; slug?: string; id?: string }): Promise<BlogPostRow[]> {
  const client = requireSupabase();
  let query = client
    .from('blog_posts')
    .select('*, blog_post_translations(*)')
    .is('deleted_at', null);

  if (options?.publishedOnly) query = query.eq('status', 'published');
  if (options?.slug) query = query.eq('slug', options.slug);
  if (options?.id) query = query.eq('id', options.id);

  const { data, error } = await query;
  if (error) {
    throw new BlogDataError(
      503,
      'blog_database_unavailable',
      `The blog database could not be reached: ${error.message}`,
    );
  }
  return (data ?? []) as BlogPostRow[];
}

export async function listAdminBlogPosts(): Promise<BlogAdminListResponse> {
  let posts: BlogAdminPost[];
  if (supabaseMode) {
    posts = (await fetchSupabaseRows()).map(mapAdminRow);
  } else {
    posts = readLocalPosts();
  }
  posts = sortByUpdatedDesc(posts);
  return {
    posts,
    kpis: computeKpis(posts),
    categories: buildCategories(posts),
  };
}

export async function getAdminBlogPostById(id: string): Promise<BlogAdminPost | null> {
  if (supabaseMode) {
    const rows = await fetchSupabaseRows({ id });
    return rows.length ? mapAdminRow(rows[0]) : null;
  }
  return readLocalPosts().find((post) => post.id === id) ?? null;
}

export async function listPublicBlogPosts(
  locale: BlogLocale,
  options?: { search?: string; category?: string },
): Promise<{ posts: PublicBlogPost[]; categories: { key: string; label: string }[] }> {
  let rows: BlogAdminPost[];
  if (supabaseMode) {
    rows = (await fetchSupabaseRows({ publishedOnly: true })).map(mapAdminRow);
  } else {
    rows = readLocalPosts().filter((post) => post.status === 'published');
  }

  rows = rows
    .filter((post) => !isRetiredBlogSlug(post.slug))
    .filter((post) => Boolean(post.publishedAt))
    .sort((a, b) => Date.parse(b.publishedAt ?? '') - Date.parse(a.publishedAt ?? ''));

  const categories = new Map<string, string>();
  for (const post of rows) {
    if (!categories.has(post.categoryKey)) {
      categories.set(post.categoryKey, mapPublicPost(post, locale).categoryLabel);
    }
  }

  let posts = rows.map((post) => mapPublicPost(post, locale));
  if (options?.category && options.category !== 'all') {
    posts = posts.filter((post) => post.categoryKey === options.category);
  }
  if (options?.search?.trim()) {
    const term = options.search.trim().toLowerCase();
    posts = posts.filter((post) =>
      [post.title, post.excerpt, post.categoryLabel, ...post.tags]
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }

  return {
    posts,
    categories: Array.from(categories.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}

export async function getPublicBlogPostBySlug(
  slug: string,
  locale: BlogLocale,
): Promise<PublicBlogArticle | null> {
  if (!slug || isRetiredBlogSlug(slug)) return null;
  let row: BlogAdminPost | undefined;
  if (supabaseMode) {
    const rows = await fetchSupabaseRows({ publishedOnly: true, slug });
    row = rows.length ? mapAdminRow(rows[0]) : undefined;
  } else {
    row = readLocalPosts().find((post) => post.slug === slug && post.status === 'published');
  }
  if (!row || !row.publishedAt || row.status !== 'published') return null;
  return toPublicArticle(row, locale);
}

export async function getPublishedBlogSitemapEntries(): Promise<{ slug: string; updatedAt: string }[]> {
  let rows: BlogAdminPost[];
  if (supabaseMode) {
    rows = (await fetchSupabaseRows({ publishedOnly: true })).map(mapAdminRow);
  } else {
    rows = readLocalPosts().filter((post) => post.status === 'published');
  }
  return rows
    .filter((post) => post.publishedAt && !isRetiredBlogSlug(post.slug))
    .map((post) => ({ slug: post.slug, updatedAt: post.updatedAt }))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

function toSaveInput(post: BlogAdminPost): NormalizedBlogInput {
  return {
    slug: post.slug,
    categoryKey: post.categoryKey,
    coverImageUrl: post.coverImageUrl,
    coverImagePath: post.coverImagePath,
    author: post.author,
    translations: post.translations,
    expectedVersion: post.version,
  };
}

function mapSaveError(error: any): never {
  const message = String(error?.message || error || '');
  if (message.includes('reserved_slug')) {
    throw new BlogValidationError(409, 'reserved_slug', 'This URL belongs to a retired article and cannot be reused.');
  }
  if (message.includes('version_conflict')) {
    throw new BlogDataError(409, 'version_conflict', 'This article was changed elsewhere. Reload and try again.');
  }
  if (message.includes('duplicate') || message.includes('23505')) {
    throw new BlogValidationError(409, 'duplicate_slug', 'That slug is already in use.');
  }
  if (message.includes('does not exist') || message.includes('Could not find the function')) {
    throw new BlogDataError(503, 'blog_schema_missing', 'The blog database schema has not been applied yet.');
  }
  throw new BlogDataError(500, 'blog_save_failed', 'The article could not be saved.');
}

async function saveSupabasePost(
  input: BlogSaveRequest,
  status: BlogStatus,
  publishedAt: string | null,
): Promise<BlogAdminPost> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('save_blog_post', {
    p_id: input.id ?? null,
    p_slug: input.slug,
    p_status: status,
    p_category_key: input.categoryKey,
    p_cover_image_url: input.coverImageUrl || null,
    p_cover_image_path: input.coverImagePath || null,
    p_author: input.author,
    p_published_at: publishedAt,
    p_translations: Object.values(input.translations),
    p_expected_version: input.expectedVersion,
  });

  if (error) mapSaveError(error);
  const id = data?.id ?? input.id;
  if (!id) throw new BlogDataError(500, 'blog_save_failed', 'The saved article could not be identified.');
  const saved = await getAdminBlogPostById(id);
  if (!saved) throw new BlogDataError(500, 'blog_save_failed', 'The saved article could not be loaded.');
  return saved;
}

function saveLocalPost(
  input: BlogSaveRequest,
  status: BlogStatus,
  publishedAt: string | null,
): BlogAdminPost {
  const posts = readLocalPosts();
  const now = new Date().toISOString();

  if (input.id) {
    const index = posts.findIndex((post) => post.id === input.id);
    if (index < 0) throw new BlogDataError(404, 'not_found', 'Article not found.');
    if (posts[index].version !== input.expectedVersion) {
      throw new BlogDataError(409, 'version_conflict', 'This article was changed elsewhere. Reload and try again.');
    }
    if (posts.some((post, postIndex) => postIndex !== index && post.slug === input.slug)) {
      throw new BlogValidationError(409, 'duplicate_slug', 'That slug is already in use.');
    }
    const updated: BlogAdminPost = {
      ...posts[index],
      slug: input.slug,
      categoryKey: input.categoryKey,
      coverImageUrl: input.coverImageUrl,
      coverImagePath: input.coverImagePath,
      author: input.author,
      status,
      publishedAt,
      updatedAt: now,
      version: posts[index].version + 1,
      translations: input.translations,
    };
    posts[index] = updated;
    writeLocalPosts(posts);
    return updated;
  }

  if (posts.some((post) => post.slug === input.slug)) {
    throw new BlogValidationError(409, 'duplicate_slug', 'That slug is already in use.');
  }
  const created: BlogAdminPost = {
    id: randomUUID(),
    slug: input.slug,
    categoryKey: input.categoryKey,
    coverImageUrl: input.coverImageUrl,
    coverImagePath: input.coverImagePath,
    author: input.author,
    status,
    publishedAt,
    createdAt: now,
    updatedAt: now,
    version: 1,
    translations: input.translations,
  };
  posts.push(created);
  writeLocalPosts(posts);
  return created;
}

async function saveBlogPost(
  input: BlogSaveRequest,
  status: BlogStatus,
  publishedAt: string | null,
): Promise<BlogAdminPost> {
  if (supabaseMode) return saveSupabasePost(input, status, publishedAt);
  return saveLocalPost(input, status, publishedAt);
}

export async function createOrUpdateBlogPost(input: NormalizedBlogInput & { id?: string | null }): Promise<BlogAdminPost> {
  if (!input.id) {
    return saveBlogPost(input, 'draft', null);
  }

  const existing = await getAdminBlogPostById(input.id);
  if (!existing) throw new BlogDataError(404, 'not_found', 'Article not found.');
  if (existing.status === 'published' && existing.slug !== input.slug) {
    throw new BlogValidationError(409, 'slug_locked', 'The slug cannot be changed after an article has been published.');
  }
  return saveBlogPost({ ...input, id: existing.id }, existing.status, existing.publishedAt);
}

export async function publishBlogPost(id: string, expectedVersion: number): Promise<BlogAdminPost> {
  const existing = await getAdminBlogPostById(id);
  if (!existing) throw new BlogDataError(404, 'not_found', 'Article not found.');
  if (existing.version !== expectedVersion) {
    throw new BlogDataError(409, 'version_conflict', 'This article was changed elsewhere. Reload and try again.');
  }
  const input = toSaveInput(existing);
  assertBlogPublishable(input);
  const publishedAt = existing.status === 'published' && existing.publishedAt
    ? existing.publishedAt
    : new Date().toISOString();
  return saveBlogPost({ ...input, id }, 'published', publishedAt);
}

export async function unpublishBlogPost(id: string, expectedVersion: number): Promise<BlogAdminPost> {
  const existing = await getAdminBlogPostById(id);
  if (!existing) throw new BlogDataError(404, 'not_found', 'Article not found.');
  if (existing.version !== expectedVersion) {
    throw new BlogDataError(409, 'version_conflict', 'This article was changed elsewhere. Reload and try again.');
  }
  return saveBlogPost({ ...toSaveInput(existing), id }, 'draft', null);
}

export async function deleteBlogPost(id: string): Promise<boolean> {
  if (supabaseMode) {
    const client = requireSupabase();
    const { data, error } = await client
      .from('blog_posts')
      .update({
        status: 'draft',
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .is('deleted_at', null)
      .select('id');
    if (error) mapSaveError(error);
    return Boolean(data?.length);
  }

  const posts = readLocalPosts();
  const index = posts.findIndex((post) => post.id === id);
  if (index < 0) return false;
  posts[index] = {
    ...posts[index],
    status: 'draft',
    publishedAt: null,
    updatedAt: new Date().toISOString(),
  };
  writeLocalPosts(posts);
  return true;
}

function detectImageType(buffer: Buffer): { mime: string; extension: string } | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', extension: 'webp' };
  }
  return null;
}

export async function uploadBlogCover(body: {
  name?: unknown;
  type?: unknown;
  base64?: unknown;
}): Promise<BlogCoverUploadResult> {
  if (typeof body.base64 !== 'string' || !body.base64) {
    throw new BlogValidationError(400, 'missing_file', 'No image file was received.');
  }
  const encoded = body.base64.replace(/^data:[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)) {
    throw new BlogValidationError(400, 'invalid_file', 'The image data is invalid.');
  }
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length === 0) {
    throw new BlogValidationError(400, 'invalid_file', 'The image file is empty.');
  }
  if (buffer.length > BLOG_COVER_MAX_BYTES) {
    throw new BlogValidationError(413, 'cover_too_large', 'Cover images must be 3 MB or smaller.');
  }
  const detected = detectImageType(buffer);
  if (!detected) {
    throw new BlogValidationError(415, 'unsupported_image', 'Only JPEG, PNG and WebP cover images are allowed.');
  }

  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const filename = `${randomUUID()}.${detected.extension}`;

  if (supabaseMode) {
    const client = requireSupabase();
    const bucketName = 'ccjaouhara-images';
    const storagePath = `blog/${year}/${month}/${filename}`;
    const { error } = await client.storage
      .from(bucketName)
      .upload(storagePath, buffer, { contentType: detected.mime, upsert: false });
    if (error) {
      throw new BlogDataError(502, 'upload_failed', `The cover image could not be uploaded: ${error.message}`);
    }
    const { data } = client.storage.from(bucketName).getPublicUrl(storagePath);
    return { url: data.publicUrl, path: storagePath };
  }

  if (isServerless) {
    throw new BlogDataError(503, 'supabase_not_configured', 'Image uploads require Supabase in this runtime.');
  }
  if (!fs.existsSync(BLOG_LOCAL_UPLOAD_DIR)) {
    fs.mkdirSync(BLOG_LOCAL_UPLOAD_DIR, { recursive: true });
  }
  fs.writeFileSync(path.join(BLOG_LOCAL_UPLOAD_DIR, filename), buffer);
  return {
    url: `/api/blog/uploads/${filename}`,
    path: `local/${filename}`,
  };
}

export function resolveLocalBlogUpload(filename: string): string | null {
  if (!/^[a-f0-9-]+\.(?:jpg|jpeg|png|webp)$/i.test(filename)) return null;
  const fullPath = path.join(BLOG_LOCAL_UPLOAD_DIR, filename);
  return fullPath.startsWith(BLOG_LOCAL_UPLOAD_DIR) ? fullPath : null;
}
