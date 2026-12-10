import 'dotenv/config';
import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'path';
import Stripe from 'stripe';
import {
  createAdminToken,
  verifyPassword,
  isAdminRequest,
  isLoginAllowed,
  recordLoginFailure,
  resetLoginFailures,
  requireAdmin,
  ADMIN_COOKIE_NAME,
  SESSION_TTL_MS_VALUE,
  assertAuthConfigured,
  getAuthConfigError
} from './serverAuth';
import { 
  getProducts, 
  getProductById, 
  upsertProduct, 
  deleteProduct, 
  getOrders, 
  getOrderById,
  getOrderByIdempotencyKey,
  createOrder, 
  createOrderWithStock,
  supabaseMode,
  updateOrderStatus,
  deleteOrder,
  getMessages,
  createMessage,
  updateMessageStatus,
  deleteMessage,
  getSubscribers,
  createSubscriber,
  deleteSubscriber,
  getReviews,
  createReview,
  updateReviewStatus,
  deleteReview,
  getSupabaseClient,
  withOrderLock,
  initializeSupabaseStartup,
  getProductStock,
  decrementProductStock,
  restoreProductStock,
  rotateOrderAccessTokenHash
} from './serverDB';
import { Product, ProductVariant, Review, PublicReview, Order, PublicOrder, PublicOrderItem, PublicBlogArticle } from './src/types';
import { getProductLocalizedFields } from './src/i18n/productTranslations';
import { normalizeStoredCompareAtPrice, parseCompareAtPriceInput } from './src/data/productPricing';
import { SITE_URL } from './src/config/site';
import { collectOriginalImageUrls } from './src/telegram/orderMessage';
import { redactedTelegramError } from './src/telegram/client';
import {
  enqueueTelegramNotification,
  processTelegramOutbox,
  requeueExistingOrderNotification,
  SupabaseLike
} from './src/telegram/outbox';
import { BlogValidationError, normalizeBlogInput } from './serverBlogValidation';
import {
  buildOrderPlacedEvent,
  readMetaCapiConfig,
  sanitizeAttributionCookie,
  sanitizeIp,
  sendMetaEvent,
} from './src/meta/capi';

import { staticBlogArticles } from './src/data/staticBlogArticles';
import {
  absoluteSiteUrl,
  blogCanonicalUrl,
  buildBlogPostingSchema,
  buildBlogSitemapUrls,
  escapeXml,
} from './src/blog/seo';
export const app = express();
const PORT = 3000;

// ------------------------------------------------------------------------
// ORDER CONFIGURATION (server-authoritative)
// ------------------------------------------------------------------------
// Promotional codes are disabled. Any client-supplied discount_code is ignored.

const idempotencyTtlMs = 24 * 60 * 60 * 1000;
// Best-effort in-memory dedupe registry keyed by X-Idempotency-Key.
// The stored order's idempotency_key is the durable source of truth.
const idempotencyRegistry = new Map<string, { orderId: string; expiresAt: number }>();

function rememberIdempotency(key: string, orderId: string): void {
  idempotencyRegistry.set(key, { orderId, expiresAt: Date.now() + idempotencyTtlMs });
}

function lookupIdempotency(key: string): string | null {
  const entry = idempotencyRegistry.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    idempotencyRegistry.delete(key);
    return null;
  }
  return entry.orderId;
}

// Meta requires a website source URL. Accept only a same-site referrer so a
// caller cannot inject arbitrary URLs into the Conversions API payload.
function resolveMetaEventSourceUrl(req: express.Request): string {
  const referer = req.get('referer') || '';
  if (referer) {
    try {
      const parsed = new URL(referer);
      const allowedHosts = new Set([
        'www.ccjaouhara.com',
        'ccjaouhara.com',
        'localhost',
        '127.0.0.1',
      ]);
      if (allowedHosts.has(parsed.hostname)) {
        return `${parsed.origin}${parsed.pathname}`.slice(0, 400);
      }
    } catch {
      // Ignore malformed referrers and fall back to the canonical store URL.
    }
  }
  return `${SITE_URL}/`;
}

// ------------------------------------------------------------------------
// CUSTOMER ORDER ACCESS CODES
// ------------------------------------------------------------------------
// A fresh 256-bit code is generated per new order. Only its SHA-256 digest is
// persisted; the plaintext is returned once to the browser that created the
// order and is never written to URLs, analytics, Telegram messages or logs.
const ORDER_ACCESS_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function generateOrderAccessToken(): string {
  return randomBytes(32).toString('base64url');
}

function hashOrderAccessToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function verifyOrderAccessToken(token: string, storedHash: string | undefined): boolean {
  const provided = Buffer.from(hashOrderAccessToken(token), 'hex');
  const hasValidStoredHash = Boolean(storedHash && /^[0-9a-f]{64}$/.test(storedHash));
  const expected = hasValidStoredHash
    ? Buffer.from(storedHash as string, 'hex')
    : Buffer.alloc(32);
  // Always run the constant-time comparison, even for missing legacy hashes,
  // so unknown orders cannot be distinguished from wrong codes by timing.
  const matches = timingSafeEqual(provided, expected);
  return hasValidStoredHash && matches;
}

function readOrderAccessToken(req: express.Request): string | null {
  const direct = req.get('x-order-access-token')?.trim();
  if (direct) return ORDER_ACCESS_TOKEN_PATTERN.test(direct) ? direct : null;
  const authorization = req.get('authorization')?.trim();
  const bearer = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  return bearer && ORDER_ACCESS_TOKEN_PATTERN.test(bearer) ? bearer : null;
}

function toPublicOrder(order: Order): PublicOrder {
  const items: PublicOrderItem[] = order.items.map((item) => {
    const safe: PublicOrderItem = {
      product_id: item.product_id,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      selected_size: item.selected_size,
      image: item.image
    };
    if (item.variant_id) safe.variant_id = item.variant_id;
    if (item.variant_sku) safe.variant_sku = item.variant_sku;
    if (item.variant_finish) safe.variant_finish = item.variant_finish;
    if (item.variant_color) safe.variant_color = item.variant_color;
    if (item.variant_label) safe.variant_label = item.variant_label;
    if (item.availability_to_confirm !== undefined) {
      safe.availability_to_confirm = item.availability_to_confirm;
    }
    return safe;
  });

  return {
    id: order.id,
    status: order.status,
    created_at: order.created_at,
    payment_method: order.payment_method,
    items,
    subtotal: order.subtotal,
    shipping_cost: order.shipping_cost,
    discount_amount: order.discount_amount,
    discount_code: order.discount_code ?? '',
    total: order.total
  };
}

function toAdminOrder(order: Order): Omit<Order, 'access_token_hash'> {
  const { access_token_hash: _accessTokenHash, ...safe } = order;
  return safe;
}

function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function stripBlogHeadTags(html: string): string {
  return html
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\b[^>]*\bname=["'](?:description|robots|twitter:[^"']+)["'][^>]*>/gi, '')
    .replace(/<meta\b[^>]*\bproperty=["']og:(?:title|description|url|type|image|image:alt)["'][^>]*>/gi, '')
    .replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi, '');
}

function injectHeadBlock(html: string, block: string): string {
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${block}\n</head>`);
  }
  return `${block}\n${html}`;
}

function injectBlogSeo(html: string, article?: PublicBlogArticle): string {
  const cleaned = stripBlogHeadTags(html);
  if (!article) {
    return injectHeadBlock(
      cleaned,
      [
        '<title>Article Not Found | ccjaouhara</title>',
        '<meta name="robots" content="noindex, follow" />',
      ].join('\n'),
    );
  }

  const title = article.seoTitle || article.title;
  const description = article.metaDescription || article.excerpt || '';
  const ogTitle = article.ogTitle || article.title;
  const ogDescription = article.ogDescription || description;
  const canonical = blogCanonicalUrl(article.slug);
  const image = article.coverImageUrl ? absoluteSiteUrl(article.coverImageUrl) : '';
  const imageAlt = article.coverImageAlt || article.title;
  const schema = buildBlogPostingSchema(article);

  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    '<meta name="robots" content="index, follow" />',
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    '<meta property="og:type" content="article" />',
    `<meta property="og:title" content="${escapeHtml(ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(ogDescription)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    image ? `<meta property="og:image" content="${escapeHtml(image)}" />` : '',
    image ? `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />` : '',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(ogTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(ogDescription)}" />`,
    image ? `<meta name="twitter:image" content="${escapeHtml(image)}" />` : '',
    `<script type="application/ld+json">${serializeJsonLd(schema)}</script>`,
  ].filter(Boolean);

  return injectHeadBlock(cleaned, tags.join('\n'));
}

// HTTP error carrying an explicit status code so handlers can map it.
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Increase JSON size limits to support base64 uploading sequence
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));

// ------------------------------------------------------------------------
// RATE LIMITING (simple in-memory per-IP counter)
// ------------------------------------------------------------------------
const rateLimitBuckets = new Map<string, { count: number; windowStart: number }>();

function rateLimit(maxRequests: number, windowMs: number, label: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.set('Cache-Control', 'no-store');
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    // Buckets must be scoped per endpoint. Sharing one bucket across unrelated
    // routes would let checkout attempts exhaust the public lookup budget and
    // would make an admin recovery request inherit a customer's rate limit.
    const bucketKey = `${label}:${ip}`;
    const now = Date.now();
    const rec = rateLimitBuckets.get(bucketKey);
    if (!rec || now - rec.windowStart >= windowMs) {
      rateLimitBuckets.set(bucketKey, { count: 1, windowStart: now });
      return next();
    }
    rec.count += 1;
    if (rec.count > maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    next();
  };
}

// Prune stale entries every 5 minutes to prevent unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of rateLimitBuckets) {
    if (now - rec.windowStart >= 15 * 60 * 1000) {
      rateLimitBuckets.delete(ip);
    }
  }
}, 5 * 60 * 1000).unref();

// ------------------------------------------------------------------------
// BLOG PUBLIC POSTS (serverless-friendly: 503 when Supabase unavailable)
// ------------------------------------------------------------------------
app.get('/api/blog/posts', async (req, res) => {
  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    if (!supabaseUrl) {
      return res.status(503).json({ code: 'local_storage_unavailable' });
    }
    // Supabase is configured – in a full deployment the RPC would be invoked here.
    // For the static/blogless mode we simply return 503 so the frontend can gracefully
    // fall back to the pre-rendered /blog/:slug pages that are part of the Vite build.
    return res.status(503).json({ code: 'local_storage_unavailable' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve blog posts', details: err.message });
  }
});

// ------------------------------------------------------------------------
// ADMIN AUTHENTICATION
// ------------------------------------------------------------------------

// Login: verify the artisan password and issue an HMAC-signed session cookie
app.post('/api/admin/login', (req, res) => {
  const configError = getAuthConfigError();
  if (configError) {
    res.set('Cache-Control', 'no-store');
    return res.status(503).json({
      error: 'Admin authentication is not configured on this server.',
      details: configError
    });
  }

  const ip = req.ip || 'unknown';
  if (!isLoginAllowed(ip)) {
    res.set('Cache-Control', 'no-store');
    return res.status(429).json({ error: 'Too many login attempts. Please wait and retry.' });
  }

  const { password } = req.body || {};
  const diagMatches = typeof password === 'string' && verifyPassword(password);
  console.log('[LOGIN-DIAG]', JSON.stringify({
    t: new Date().toISOString(),
    ip,
    ua: (req.headers['user-agent'] || '').slice(0, 60),
    origin: req.headers['origin'] || '',
    referer: req.headers['referer'] || '',
    contentType: req.headers['content-type'] || '',
    pwType: typeof password,
    pwLen: typeof password === 'string' ? password.length : -1,
    matches: diagMatches
  }));
  if (typeof password !== 'string' || !verifyPassword(password)) {
    recordLoginFailure(ip);
    res.set('Cache-Control', 'no-store');
    return res.status(401).json({ error: 'Unauthorized' });
  }

  resetLoginFailures(ip);
  const { token, expiresAt } = createAdminToken();
  res.cookie(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS_VALUE,
    secure: process.env.NODE_ENV === 'production'
  });
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, expiresAt });
});

// Session check: reports whether the current cookie is a valid admin session
app.get('/api/admin/session', (req, res) => {
  const configError = getAuthConfigError();
  res.set('Cache-Control', 'no-store');
  if (configError) {
    return res.status(503).json({
      error: 'Admin authentication is not configured on this server.',
      details: configError
    });
  }
  res.json({ authenticated: isAdminRequest(req) });
});

// Logout: clears the session cookie
app.post('/api/admin/logout', (req, res) => {
  res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true });
});

// Lazy Stripe client initialization
let stripeClient: Stripe | null = null;
function getStripe(): Stripe {
  if (!stripeClient) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      throw new Error('STRIPE_SECRET_KEY environment variable is required to create a real Stripe Checkout Session.');
    }
    stripeClient = new Stripe(key, {
      apiVersion: '2023-10-16' as any
    });
    console.log('[Stripe] Stripe API client successfully initialized.');
  }
  return stripeClient;
}

// ------------------------------------------------------------------------
// API ENDPOINTS
// ------------------------------------------------------------------------

// Fetch all products
app.get('/api/products', async (req, res) => {
  try {
    const products = await getProducts();
    res.json(products.map(sanitizeProductForResponse));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve products', details: err.message });
  }
});

// Fetch single product
app.get('/api/products/:id', async (req, res) => {
  try {
    const product = await getProductById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Bracelet not found' });
    }
    res.json(sanitizeProductForResponse(product));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve product', details: err.message });
  }
});

// Upsert product (Add / Edit) - Admin Area
const VALID_PRODUCT_CATEGORIES = ['bracelets', 'rings', 'earrings', 'anklets', 'necklaces', 'jewelry_sets', 'packs'];

const CYGNE_PRODUCT_ID = 'CCJ-NEC-CYGNE';
const CYGNE_IMAGE_BASE = `/images/products/necklaces/${CYGNE_PRODUCT_ID}/`;
const CYGNE_IMAGE_FILES = ['01-white.webp', '02-detail.webp', '03-emerald.webp'] as const;
const CYGNE_VARIANTS = [
  { id: '00-GOLD-PURPLE', finish: 'GOLD', color: 'PURPLE' },
  { id: '01-GOLD-PINK', finish: 'GOLD', color: 'PINK' },
  { id: '02-GOLD-WHITE', finish: 'GOLD', color: 'WHITE' },
  { id: '03-GOLD-BLACK', finish: 'GOLD', color: 'BLACK' },
  { id: '04-SILVER-WHITE', finish: 'SILVER', color: 'WHITE' },
  { id: '05-SILVER-BLACK', finish: 'SILVER', color: 'BLACK' },
  { id: '06-SILVER-PURPLE', finish: 'SILVER', color: 'PURPLE' },
  { id: '07-SILVER-PINK', finish: 'SILVER', color: 'PINK' },
] as const;

// Normalize optional rating/review fields at the API boundary. Missing or
// invalid values become null so the UI can show an unrated state instead of
// inventing customer feedback or crashing on undefined.toFixed().
function sanitizeProductForResponse(product: Product): Record<string, unknown> {
  const rawRating = Number((product as any).rating);
  const rawReviews = Number((product as any).reviews);
  const rawCompareAtPrice = (product as any).compareAtPrice;

  return {
    ...product,
    rating: Number.isFinite(rawRating) && rawRating >= 0 && rawRating <= 5 ? rawRating : null,
    reviews: Number.isInteger(rawReviews) && rawReviews >= 0 ? rawReviews : null,
    compareAtPrice: normalizeStoredCompareAtPrice(rawCompareAtPrice)
  };
}

function validateOneProduct(raw: any, index?: number): { status: 'ok'; product: Product } | { status: 'error'; error: string } {
  const prefix = index !== undefined ? `[Product ${index}] ` : '';

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return { status: 'error', error: `${prefix}Product name is required` };

  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  if (!description) return { status: 'error', error: `${prefix}Product description is required` };

  const price = Number(raw.price);
  if (!Number.isFinite(price) || price <= 0) return { status: 'error', error: `${prefix}Product price must be a positive number` };

  const compareAtPriceResult = parseCompareAtPriceInput(raw.compareAtPrice, price);
  if (compareAtPriceResult.status === 'invalid') {
    const message = compareAtPriceResult.reason === 'not-greater-than-price'
      ? 'Compare-at price must be greater than the selling price'
      : 'Compare-at price must be a positive number';
    return { status: 'error', error: `${prefix}${message}` };
  }
  const compareAtPrice = compareAtPriceResult.status === 'valid' ? compareAtPriceResult.value : null;

  const stock = Number(raw.stock);
  if (!Number.isFinite(stock) || stock < 0 || !Number.isInteger(stock)) return { status: 'error', error: `${prefix}Stock must be a non-negative integer` };

  const inventoryPolicy = raw.inventory_policy === undefined || raw.inventory_policy === null || raw.inventory_policy === ''
    ? 'tracked'
    : raw.inventory_policy;
  if (inventoryPolicy !== 'tracked' && inventoryPolicy !== 'availability_to_confirm') {
    return { status: 'error', error: `${prefix}Invalid inventory policy` };
  }

  let variants: ProductVariant[] | undefined;
  if (raw.variants !== undefined && raw.variants !== null) {
    if (!Array.isArray(raw.variants)) return { status: 'error', error: `${prefix}Variants must be an array` };
    if (raw.variants.length > 50) return { status: 'error', error: `${prefix}Maximum 50 variants allowed` };
    const seenVariantIds = new Set<string>();
    variants = [];
    for (const rawVariant of raw.variants) {
      const variantId = typeof rawVariant?.id === 'string' ? rawVariant.id.trim() : '';
      const finish = typeof rawVariant?.finish === 'string' ? rawVariant.finish.trim() : '';
      const color = typeof rawVariant?.color === 'string' ? rawVariant.color.trim() : '';
      if (!variantId || !finish || !color) {
        return { status: 'error', error: `${prefix}Each variant requires id, finish and color` };
      }
      if (seenVariantIds.has(variantId)) {
        return { status: 'error', error: `${prefix}Duplicate variant id "${variantId}"` };
      }
      seenVariantIds.add(variantId);
      const variantImages = Array.isArray(rawVariant.images)
        ? rawVariant.images.filter((u: any) => typeof u === 'string' && u.trim()).map((u: string) => u.trim())
        : [];
      if (variantImages.length === 0 || variantImages.length > 10) {
        return { status: 'error', error: `${prefix}Variant ${variantId} must have between 1 and 10 images` };
      }
      variants.push({
        id: variantId,
        sku: typeof rawVariant.sku === 'string' && rawVariant.sku.trim() ? rawVariant.sku.trim() : undefined,
        finish,
        color,
        images: variantImages,
      });
    }
  }

  if (raw.id === CYGNE_PRODUCT_ID) {
    if (price !== 79) return { status: 'error', error: `${prefix}CCJ-NEC-CYGNE price must be 79 MAD` };
    if (stock !== 0) return { status: 'error', error: `${prefix}CCJ-NEC-CYGNE stock must be 0 (availability confirmation)` };
    if ((variants || []).length !== 8) return { status: 'error', error: `${prefix}CCJ-NEC-CYGNE must have exactly 8 variants` };
    if (inventoryPolicy !== 'availability_to_confirm') return { status: 'error', error: `${prefix}CCJ-NEC-CYGNE must use availability confirmation` };
  }

  const category = typeof raw.category === 'string' ? raw.category.trim() : '';
  if (!VALID_PRODUCT_CATEGORIES.includes(category)) return { status: 'error', error: `${prefix}Invalid category. Allowed: ${VALID_PRODUCT_CATEGORIES.join(', ')}` };

  let images: string[] = [];
  if (Array.isArray(raw.images)) {
    images = raw.images
      .filter((u: any) => typeof u === 'string' && u.trim().length > 0)
      .map((u: string) => u.trim());
  } else if (typeof raw.images === 'string') {
    images = raw.images.split(',').map((u: string) => u.trim()).filter((u: string) => u.length > 0);
  }
  if (images.length === 0) return { status: 'error', error: `${prefix}At least one product image is required` };
  if (images.length > 10) return { status: 'error', error: `${prefix}Maximum 10 images allowed` };

  if (raw.id === CYGNE_PRODUCT_ID) {
    if (category !== 'necklaces') return { status: 'error', error: `${prefix}CCJ-NEC-CYGNE category must be necklaces` };
    const expectedIds = CYGNE_VARIANTS.map((variant) => variant.id).sort();
    const actualIds = (variants || []).map((variant) => variant.id).sort();
    if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) {
      return { status: 'error', error: `${prefix}CCJ-NEC-CYGNE has an unexpected variant set` };
    }
    for (const expected of CYGNE_VARIANTS) {
      const variant = variants?.find((candidate) => candidate.id === expected.id);
      if (!variant) return { status: 'error', error: `${prefix}Missing CCJ-NEC-CYGNE variant ${expected.id}` };
      if (variant.finish !== expected.finish || variant.color !== expected.color) {
        return { status: 'error', error: `${prefix}Invalid finish/colour for CCJ-NEC-CYGNE variant ${expected.id}` };
      }
      const expectedImages = CYGNE_IMAGE_FILES.map((file) => `${CYGNE_IMAGE_BASE}${expected.id}/${file}`);
      if (variant.images.length !== expectedImages.length || variant.images.some((image, i) => image !== expectedImages[i])) {
        return { status: 'error', error: `${prefix}Invalid image set for CCJ-NEC-CYGNE variant ${expected.id}` };
      }
    }
    const expectedBaseImages = CYGNE_IMAGE_FILES.map((file) => `${CYGNE_IMAGE_BASE}${CYGNE_VARIANTS[0].id}/${file}`);
    if (images.length !== expectedBaseImages.length || images.some((image, i) => image !== expectedBaseImages[i])) {
      return { status: 'error', error: `${prefix}Invalid base images for CCJ-NEC-CYGNE` };
    }
  }

  const materialNorm = typeof raw.material === 'string' ? raw.material.trim() : '';
  const colorNorm = typeof raw.color === 'string' ? raw.color.trim() : '';

  const slug = typeof raw.slug === 'string' && raw.slug.trim()
    ? raw.slug.trim()
    : name.toLowerCase().trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');

  const product: Product = {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : 'prod-' + Date.now() + (index !== undefined ? `-${index}` : ''),
    name,
    description,
    price,
    compareAtPrice,
    images,
    stock,
    category,
    material: materialNorm,
    color: colorNorm,
    rating: 0,
    reviews: 0,
    seoTitle: typeof raw.seoTitle === 'string' && raw.seoTitle.trim() ? raw.seoTitle.trim() : undefined,
    metaDescription: typeof raw.metaDescription === 'string' && raw.metaDescription.trim() ? raw.metaDescription.trim() : undefined,
    slug: slug || undefined,
    imageAltText: typeof raw.imageAltText === 'string' && raw.imageAltText.trim() ? raw.imageAltText.trim() : undefined,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: any) => typeof t === 'string' && t.trim()) : undefined,
    primaryKeyword: typeof raw.primaryKeyword === 'string' && raw.primaryKeyword.trim() ? raw.primaryKeyword.trim() : undefined,
    secondaryKeywords: Array.isArray(raw.secondaryKeywords) ? raw.secondaryKeywords.filter((k: any) => typeof k === 'string' && k.trim()) : undefined,
    variants,
    inventory_policy: raw.inventory_policy ? inventoryPolicy : undefined
  };

  return { status: 'ok', product };
}

app.post('/api/products', requireAdmin, async (req, res) => {
  try {
    const raw = req.body || {};
    const isEdit = typeof raw.id === 'string' && raw.id.trim().length > 0;

    const result = validateOneProduct(raw);
    if (result.status === 'error') {
      return res.status(400).json({ error: result.error });
    }

    const productData = result.product;

    // For edits, overwrite the id with the original and preserve existing rating/reviews
    if (isEdit) {
      productData.id = raw.id.trim();
      const existing = await getProductById(productData.id);
      if (existing) {
        productData.rating = typeof existing.rating === 'number' ? existing.rating : 0;
        productData.reviews = typeof existing.reviews === 'number' ? existing.reviews : 0;
        if (!productData.variants && existing.variants) productData.variants = existing.variants;
        if (!productData.inventory_policy && existing.inventory_policy) productData.inventory_policy = existing.inventory_policy;
        // Old clients omit the optional field entirely. Only an explicit null
        // or empty string clears the stored reference price.
        if (raw.compareAtPrice === undefined) {
          productData.compareAtPrice = normalizeStoredCompareAtPrice(existing.compareAtPrice);
        }
      }
    }

    const saved = await upsertProduct(productData);
    res.json(sanitizeProductForResponse(saved));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save product', details: err.message });
  }
});

// Bulk import products - Admin Area
app.post('/api/products/bulk', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const incoming = Array.isArray(body.products) ? body.products : null;

    if (!incoming) {
      return res.status(400).json({ error: 'Request body must contain a "products" array' });
    }
    if (incoming.length === 0) {
      return res.status(400).json({ error: 'Products array must not be empty' });
    }
    if (incoming.length > 100) {
      return res.status(400).json({ error: 'Maximum 100 products per request' });
    }

    // Validate every product and collect results
    const validated: Product[] = [];
    for (let i = 0; i < incoming.length; i++) {
      const result = validateOneProduct(incoming[i], i);
      if (result.status === 'error') {
        return res.status(400).json({ error: result.error });
      }
      validated.push(result.product);
    }

    // Duplicate ID check within the batch
    const seenIds = new Set<string>();
    for (let i = 0; i < validated.length; i++) {
      if (seenIds.has(validated[i].id)) {
        return res.status(400).json({ error: `Duplicate product ID "${validated[i].id}" at index ${i}` });
      }
      seenIds.add(validated[i].id);
    }

    // Duplicate slug check within the batch
    const seenSlugs = new Set<string>();
    for (let i = 0; i < validated.length; i++) {
      const slug = validated[i].slug;
      if (slug && seenSlugs.has(slug)) {
        return res.status(400).json({ error: `Duplicate slug "${slug}" at index ${i}` });
      }
      if (slug) seenSlugs.add(slug);
    }

    // Check existing products so new batch cannot collide with existing IDs or slugs
    const existingProducts = await getProducts();
    const existingIds = new Set(existingProducts.map(p => p.id));
    const existingSlugs = new Set(existingProducts.filter(p => p.slug).map(p => p.slug!));

    for (let i = 0; i < validated.length; i++) {
      if (existingIds.has(validated[i].id)) {
        return res.status(409).json({ error: `Product ID "${validated[i].id}" already exists (index ${i})` });
      }
      if (validated[i].slug && existingSlugs.has(validated[i].slug!)) {
        return res.status(409).json({ error: `Slug "${validated[i].slug}" already exists (index ${i})` });
      }
    }

    // All validation passed — persist each product
    const saved: Product[] = [];
    for (const p of validated) {
      const result = await upsertProduct(p);
      saved.push(result);
    }

    res.status(201).json({ success: true, count: saved.length, products: saved.map(sanitizeProductForResponse) });
  } catch (err: any) {
    res.status(500).json({ error: 'Bulk product import failed', details: err.message });
  }
});

// Delete product - Admin Area
app.delete('/api/products/:id', requireAdmin, async (req, res) => {
  try {
    const success = await deleteProduct(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json({ message: 'Product deleted successfully', id: req.params.id });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete product', details: err.message });
  }
});

// Fetch all orders - Admin Area
app.get('/api/orders', requireAdmin, async (req, res) => {
  try {
    const orders = await getOrders();
    res.set('Cache-Control', 'no-store');
    // Admin keeps fulfillment fields, but the token digest is never sent to any client.
    res.json(orders.map(toAdminOrder));
  } catch (err: any) {
    console.error('[Orders API] Failed to load authoritative order list:', err);
    res.status(500).json({
      error: 'Failed to retrieve orders',
      details: err.message || 'The order database could not be reached.'
    });
  }
});

// Create a new order from checkout
// The server is the sole authority for prices, shipping and totals.
// Trusted client input is limited to customer/order info, product ids, quantities
// and the selected size. Idempotency is enforced with X-Idempotency-Key.
app.post('/api/orders', rateLimit(20, 15 * 60 * 1000, 'orders-create'), async (req, res) => {
  try {
    const idempotencyKey = (req.headers['x-idempotency-key'] as string | undefined || '').trim();
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'X-Idempotency-Key header is required' });
    }

    const {
      customer_name,
      customer_phone,
      customer_email,
      customer_country,
      customer_city,
      customer_street,
      customer_apartment,
      payment_method,
      order_notes,
      items
    } = req.body || {};

    // --- Customer field validation -----------------------------------------
    const str = (v: any, maxLen: number) => (typeof v === 'string' ? v.trim().slice(0, maxLen) : '');
    const nameField = str(customer_name, 200);
    const phoneField = str(customer_phone, 50);
    const cityField = str(customer_city, 120);
    const streetField = str(customer_street, 300);
    const countryField = str(customer_country, 120) || 'Morocco 🇲🇦';
    const apartmentField = str(customer_apartment, 120);
    const notesField = str(order_notes, 2000);
    const emailField = str(customer_email, 200);

    if (!nameField || !phoneField || !cityField || !streetField) {
      return res.status(400).json({ error: 'Missing mandatory order fields' });
    }
    if (emailField && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailField)) {
      return res.status(400).json({ error: 'Invalid customer email format' });
    }

    const method = str(payment_method, 20) || 'cod';
    if (!['cod'].includes(method)) {
      return res.status(400).json({ error: 'Invalid payment method' });
    }

    // Generated before the commit so both Supabase and local-mode orders store
    // the same digest. The plaintext is discarded on idempotency replays.
    const accessToken = generateOrderAccessToken();
    const accessTokenHash = hashOrderAccessToken(accessToken);

    // --- Idempotency check ---------------------------------------------------
    const existingOrderId = lookupIdempotency(idempotencyKey);
    if (existingOrderId) {
      const existing = await getOrderById(existingOrderId);
      if (existing) {
        return res.json(toPublicOrder(existing));
      }
    }
    const persistedDup = await getOrderByIdempotencyKey(idempotencyKey);
    if (persistedDup) {
      rememberIdempotency(idempotencyKey, persistedDup.id);
      return res.json(toPublicOrder(persistedDup));
    }

    // --- Item validation ------------------------------------------------------
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required and cannot be empty' });
    }

    interface TrustedItem {
      product_id: string;
      quantity: number;
      selected_size: string;
      variant_id: string;
      variant_sku: string;
      variant_finish: string;
      variant_color: string;
      variant_label: string;
    }
    const trustItems: TrustedItem[] = [];
    for (const raw of items) {
      const productId = str(raw?.product_id, 200);
      const selectedSize = str(raw?.selected_size, 120);
      if (!productId) {
        return res.status(400).json({ error: 'Each item requires a product_id' });
      }
      if (typeof raw?.quantity !== 'number' || !Number.isInteger(raw.quantity) || raw.quantity < 1) {
        return res.status(400).json({ error: `Invalid quantity for product ${productId}` });
      }
      // Documented anti-abuse cap. Availability requests reserve no stock, but
      // this still prevents one request from creating an unlimited order line.
      if (raw.quantity > 99) {
        return res.status(400).json({ error: `Quantity exceeds the maximum of 99 for product ${productId}` });
      }
      trustItems.push({
        product_id: productId,
        quantity: raw.quantity,
        selected_size: selectedSize,
        variant_id: str(raw?.variant_id, 120),
        variant_sku: str(raw?.variant_sku, 120),
        variant_finish: str(raw?.variant_finish, 40),
        variant_color: str(raw?.variant_color, 40),
        variant_label: str(raw?.variant_label, 120),
      });
    }

    // --- Authoritative product resolution --------------------------------------
    const resolved: {
      product: Product;
      quantity: number;
      selected_size: string;
      variant?: ProductVariant;
      variant_label: string;
      availabilityToConfirm: boolean;
    }[] = [];
    for (const item of trustItems) {
      const product = await getProductById(item.product_id);
      if (!product || typeof product.price !== 'number' || product.price <= 0) {
        return res.status(404).json({ error: `Product not found: ${item.product_id}` });
      }
      if (product.id === 'CCJ-NEC-CYGNE' && product.price !== 79) {
        return res.status(500).json({ error: 'Product pricing configuration is invalid' });
      }

      let variant: ProductVariant | undefined;
      if (product.variants?.length) {
        if (!item.variant_id) {
          return res.status(400).json({ error: `Variant is required for ${product.id}` });
        }
        variant = product.variants.find((candidate) => candidate.id === item.variant_id);
        if (!variant) {
          return res.status(400).json({ error: `Invalid variant "${item.variant_id}" for ${product.id}` });
        }
      } else if (item.variant_id) {
        return res.status(400).json({ error: `Variant is not valid for ${product.id}` });
      }

      resolved.push({
        product,
        quantity: item.quantity,
        selected_size: item.selected_size,
        variant,
        variant_label: item.variant_label,
        availabilityToConfirm: product.inventory_policy === 'availability_to_confirm',
      });
    }

    // --- Server-side pricing (shipping, total) ------------------------------
    const subtotal = resolved.reduce((sum, r) => sum + r.product.price * r.quantity, 0);

    // Promotional codes are disabled for all new orders. Client input is ignored.
    const discountAmount = 0;
    const normalizedDiscountCode = '';

    const shippingCost = 0; // shipping is free by business rule
    const total = Math.max(0, subtotal + shippingCost);

    const orderId = 'ORD-' + Math.random().toString(36).substr(2, 9).toUpperCase();
    const requiresAvailabilityReview = resolved.some((r) => r.availabilityToConfirm);
    const initialStatus: Order['status'] = requiresAvailabilityReview ? 'awaiting_availability' : 'pending';

    const orderItems: Order['items'] = resolved.map(r => ({
      product_id: r.product.id,
      name: r.product.name,
      price: r.product.price,
      quantity: r.quantity,
      selected_size: r.selected_size,
      image: (r.variant?.images && r.variant.images[0]) || (r.product.images && r.product.images[0]) || '',
      variant_id: r.variant?.id,
      variant_sku: r.variant?.sku,
      variant_finish: r.variant?.finish,
      variant_color: r.variant?.color,
      variant_label: r.variant_label || undefined,
      availability_to_confirm: r.availabilityToConfirm || undefined
    }));

    // --- Serialized commit: lock -> stock check -> decrement -> create ----------
    let createdNewOrder = false;
    const created = await withOrderLock(async () => {
      // Re-check idempotency under the lock (guards simultaneous duplicate posts).
      const lockExistingOrderId = lookupIdempotency(idempotencyKey);
      if (lockExistingOrderId) {
        const prior = await getOrderById(lockExistingOrderId);
        if (prior) return prior;
      }
      const lockDup = await getOrderByIdempotencyKey(idempotencyKey);
      if (lockDup) {
        rememberIdempotency(idempotencyKey, lockDup.id);
        return lockDup;
      }

      // Supabase mode: one atomic RPC validates stock, decrements it and inserts
      // the order inside a single PostgreSQL transaction. Idempotency is still
      // re-checked inside the RPC, so correctness no longer depends on this lock
      // or on the local read-stock -> decrement -> create -> restore sequence.
      if (supabaseMode) {
        try {
          const saved = await createOrderWithStock({
            id: orderId,
            customer_name: nameField,
            customer_phone: phoneField,
            customer_email: emailField,
            customer_country: countryField,
            customer_city: cityField,
            customer_street: streetField,
            customer_apartment: apartmentField,
            payment_method: method,
            order_notes: notesField,
            items: orderItems,
            subtotal,
            shipping_cost: shippingCost,
            discount_amount: discountAmount,
            discount_code: normalizedDiscountCode,
            total,
            idempotency_key: idempotencyKey,
            access_token_hash: accessTokenHash,
            status: initialStatus
          });
          // The RPC may return an existing row on an idempotency replay. Only
          // the server-generated ID identifies a genuinely new order.
          createdNewOrder = saved.id === orderId;
          rememberIdempotency(idempotencyKey, saved.id);
          return saved;
        } catch (err: any) {
          if (err && err.isInsufficientStock) {
            throw new HttpError(409, 'Insufficient stock for one or more items');
          }
          throw err;
        }
      }

      // Availability-confirmation requests do not consume ready stock. Aggregate
      // quantities for tracked products so two variants of one product cannot
      // oversell it. Stock 0 is only permitted for the explicit policy above.
      const trackedQuantities = new Map<string, number>();
      for (const r of resolved) {
        if (r.availabilityToConfirm) continue;
        trackedQuantities.set(r.product.id, (trackedQuantities.get(r.product.id) || 0) + r.quantity);
      }
      const trackedItems = Array.from(trackedQuantities, ([product_id, quantity]) => ({ product_id, quantity }));

      // Fresh authoritative stock read under the lock.
      for (const { product_id, quantity } of trackedItems) {
        const available = await getProductStock(product_id);
        if (available < quantity) {
          const prod = await getProductById(product_id);
          throw new HttpError(409, `Insufficient stock for ${prod?.name || product_id}`);
        }
      }

      // Decrement tracked stock, tracking what we changed for rollback on failure.
      const decremented: { product_id: string; quantity: number }[] = [];
      try {
        for (const { product_id, quantity } of trackedItems) {
          await decrementProductStock(product_id, quantity);
          decremented.push({ product_id, quantity });
        }
      } catch (err) {
        console.error('[Order Rollback] Stock decrement failed, restoring:', err);
        for (const d of decremented) {
          await restoreProductStock(d.product_id, d.quantity);
        }
        throw new HttpError(500, 'Failed to reserve stock for the order');
      }

      let saved: Order;
      try {
        saved = await createOrder({
          id: orderId,
          customer_name: nameField,
          customer_phone: phoneField,
          customer_email: emailField,
          customer_country: countryField,
          customer_city: cityField,
          customer_street: streetField,
          customer_apartment: apartmentField,
          payment_method: method,
          order_notes: notesField,
          items: orderItems,
          subtotal,
          shipping_cost: shippingCost,
          discount_amount: discountAmount,
          discount_code: normalizedDiscountCode,
          total,
          idempotency_key: idempotencyKey,
          access_token_hash: accessTokenHash,
          status: initialStatus
        });
        // Local-mode lock already returned the existing order on idempotency replay.
        createdNewOrder = saved.id === orderId;
      } catch (err) {
        console.error('[Order Rollback] Order creation failed, restoring stock:', err);
        for (const d of decremented) {
          await restoreProductStock(d.product_id, d.quantity);
        }
        throw new HttpError(500, 'Failed to register order');
      }

      rememberIdempotency(idempotencyKey, saved.id);
      return saved;
    });

    if (createdNewOrder) {
      try {
        await enqueueTelegramNotification({
          order: created,
          imageUrls: collectOriginalImageUrls(resolved),
          supabase: getSupabaseClient() as SupabaseLike | null,
          env: process.env
        });
      } catch (err) {
        // Notification enqueue is never allowed to affect a committed order.
        console.warn(`[Telegram] Failed to enqueue notification for ${created.id}:`, redactedTelegramError(err));
      }
    }

    // Best-effort Meta Conversions API event. It runs only for a genuinely new,
    // already-persisted order, requires explicit marketing consent, and is
    // awaited with a short timeout because serverless work cannot be relied on
    // after the response. Any failure is logged and ignored.
    if (createdNewOrder) {
      try {
        const marketingConsent = req.body?.marketing_consent === true;
        const metaConfig = readMetaCapiConfig(process.env);
        if (marketingConsent && metaConfig.enabled) {
          const event = buildOrderPlacedEvent({
            order: created,
            fbp: sanitizeAttributionCookie(req.body?.fbp),
            fbc: sanitizeAttributionCookie(req.body?.fbc),
            clientIpAddress: sanitizeIp(req.get('x-forwarded-for') || req.ip || ''),
            clientUserAgent: req.get('user-agent') || '',
            eventSourceUrl: resolveMetaEventSourceUrl(req),
          });
          const result = await sendMetaEvent(metaConfig, event, { timeoutMs: 2500 });
          if (!result.ok && !result.skipped) {
            console.warn(
              `[Meta CAPI] OrderPlaced delivery failed for ${created.id}: ${result.error || 'unknown error'}`
            );
          }
        }
      } catch (err: any) {
        console.warn(
          `[Meta CAPI] OrderPlaced integration error for ${created.id}: ${err?.message || 'unknown error'}`
        );
      }
    }

    // The plaintext code is returned exactly once, only for a genuinely new
    // order. Idempotency replays receive the same safe DTO without the code.
    return res.json({
      ...toPublicOrder(created),
      ...(createdNewOrder ? { accessToken } : {})
    });
  } catch (err: any) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    res.status(500).json({ error: 'Failed to register order', details: err.message });
  }
});

// Public order lookup. Customer email and other personal data are never
// accepted in URLs; a 256-bit access code is required in a request header.
// Missing, malformed, invalid and unknown credentials all return the same 404.
app.get('/api/orders/:id', rateLimit(50, 15 * 60 * 1000, 'orders-lookup'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const token = readOrderAccessToken(req);
    if (!token) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = await getOrderById(req.params.id);
    const valid = verifyOrderAccessToken(token, order?.access_token_hash);
    if (!order || !valid) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json(toPublicOrder(order));
  } catch {
    // Do not return database details on a public endpoint.
    res.status(500).json({ error: 'Failed to retrieve order' });
  }
});

// Patch order status - Admin Area
app.patch('/api/orders/:id', requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    if (!status) {
      return res.status(400).json({ error: 'Status is key required' });
    }
    const validStatuses = ['pending', 'awaiting_availability', 'confirmed', 'shipped', 'delivered', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status value' });
    }
    const updated = await updateOrderStatus(req.params.id, status);
    if (!updated) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(toAdminOrder(updated));
  } catch (err: any) {
    console.error('[Orders API] Failed to update order status:', err);
    res.status(500).json({
      error: 'Failed to update order status',
      details: err.message || 'The order database could not be reached.'
    });
  }
});

// Delete order - Admin Area. Stock is intentionally untouched: restoring
// inventory after a deletion is a separate, explicitly approved operation.
app.delete('/api/orders/:id', requireAdmin, async (req, res) => {
  try {
    const id = (req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'Order ID is required' });
    }
    const success = await deleteOrder(id);
    if (!success) {
      res.set('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'Order not found', id });
    }
    res.set('Cache-Control', 'no-store');
    res.json({ message: 'Order deleted successfully', id });
  } catch (err: any) {
    console.error('[Orders API] Failed to delete order:', err);
    res.status(500).json({
      error: 'Failed to delete order',
      details: err.message || 'The order database could not be reached.'
    });
  }
});

// ------------------------------------------------------------------------
// Messages API Endpoints
// ------------------------------------------------------------------------

// Fetch all messages - Admin Area
app.get('/api/messages', requireAdmin, async (req, res) => {
  try {
    const messages = await getMessages();
    res.json(messages);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve messages', details: err.message });
  }
});

// Submit a contact message from the public form
app.post('/api/messages', rateLimit(10, 15 * 60 * 1000, 'messages'), async (req, res) => {
  try {
    const { fullName, email, phone, subject, message } = req.body;
    if (!fullName || !email || !message) {
      return res.status(400).json({ error: 'fullName, email, and message are required' });
    }
    const truncate = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const created = await createMessage({
      fullName: truncate(fullName, 200),
      email: truncate(email, 200),
      phone: truncate(phone, 50),
      subject: truncate(subject, 200),
      message: truncate(message, 5000)
    });
    res.json(created);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save message', details: err.message });
  }
});

// Mark message as read - Admin Area
app.patch('/api/messages/:id', requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    if (!status || !['new', 'read'].includes(status)) {
      return res.status(400).json({ error: 'Status must be "new" or "read"' });
    }
    const updated = await updateMessageStatus(req.params.id, status);
    if (!updated) {
      return res.status(404).json({ error: 'Message not found' });
    }
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update message status', details: err.message });
  }
});

// Delete a message - Admin Area
app.delete('/api/messages/:id', requireAdmin, async (req, res) => {
  try {
    const success = await deleteMessage(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Message not found' });
    }
    res.json({ message: 'Message deleted successfully', id: req.params.id });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete message', details: err.message });
  }
});

// ------------------------------------------------------------------------
// Newsletter Subscribers API Endpoints
// ------------------------------------------------------------------------

// Fetch all subscribers - Admin Area
app.get('/api/newsletter', requireAdmin, async (req, res) => {
  try {
    const subscribers = await getSubscribers();
    res.json(subscribers);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve subscribers', details: err.message });
  }
});

// Subscribe a new email (public form)
app.post('/api/newsletter', rateLimit(5, 15 * 60 * 1000, 'newsletter'), async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }
    const safeEmail = (typeof email === 'string' ? email.trim().slice(0, 200) : '').trim();
    const created = await createSubscriber(safeEmail);
    if (!created) {
      return res.status(409).json({ error: 'This email is already subscribed' });
    }
    res.json(created);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to subscribe', details: err.message });
  }
});

// Delete a subscriber - Admin Area
app.delete('/api/newsletter/:id', requireAdmin, async (req, res) => {
  try {
    const success = await deleteSubscriber(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Subscriber not found' });
    }
    res.json({ message: 'Subscriber deleted successfully', id: req.params.id });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete subscriber', details: err.message });
  }
});

// ------------------------------------------------------------------------
// Reviews API Endpoints
// ------------------------------------------------------------------------

// Explicit allowlist for public responses. Never spread stored review data here:
// future private fields must not become public by accident.
function toPublicReview(review: Review): PublicReview {
  return {
    id: review.id,
    product_id: review.product_id,
    customerName: review.customerName,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt
  };
}

// Get reviews — public: ?product_id=xxx returns approved only; admin: no param returns all
app.get('/api/reviews', async (req, res) => {
  try {
    const reviews = await getReviews();
    const { product_id } = req.query;
    if (product_id && typeof product_id === 'string') {
      return res.json(reviews
        .filter(r => r.product_id === product_id && r.status === 'approved')
        .map(toPublicReview));
    }
    // No product_id filter: full review list (including pending + customer emails) is admin-only
    if (!isAdminRequest(req)) {
      res.set('Cache-Control', 'no-store');
      return res.status(401).json({ error: 'Unauthorized' });
    }
    res.json(reviews);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve reviews', details: err.message });
  }
});

// Submit a new review (public) — stored as pending
app.post('/api/reviews', rateLimit(10, 15 * 60 * 1000, 'reviews'), async (req, res) => {
  try {
    const { product_id, customerName, customerEmail, rating, comment } = req.body;
    if (!product_id || !customerName || rating == null || !comment) {
      return res.status(400).json({ error: 'product_id, customerName, rating, and comment are required' });
    }
    const ratingNum = Number(rating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return res.status(400).json({ error: 'rating must be an integer between 1 and 5' });
    }
    if (customerEmail && typeof customerEmail === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }
    const truncate = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const created = await createReview({
      product_id: truncate(product_id, 50),
      customerName: truncate(customerName, 200),
      customerEmail: customerEmail ? truncate(customerEmail, 200) : undefined,
      rating: ratingNum,
      comment: truncate(comment, 2000)
    });
    res.json(toPublicReview(created));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save review', details: err.message });
  }
});

// Approve or reject a review (admin)
app.patch('/api/reviews/:id', requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    if (!status || !['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Status must be "approved" or "rejected"' });
    }
    const updated = await updateReviewStatus(req.params.id, status);
    if (!updated) {
      return res.status(404).json({ error: 'Review not found' });
    }
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update review status', details: err.message });
  }
});

// Delete a review (admin)
app.delete('/api/reviews/:id', requireAdmin, async (req, res) => {
  try {
    const success = await deleteReview(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Review not found' });
    }
    res.json({ message: 'Review deleted successfully', id: req.params.id });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete review', details: err.message });
  }
});

// ------------------------------------------------------------------------
// BASE64 IMAGE UPLOAD TO SUPABASE STORAGE
// ------------------------------------------------------------------------
app.post('/api/upload', requireAdmin, async (req, res) => {
  try {
    const { name, type, base64 } = req.body;
    if (!base64) {
      return res.status(400).json({ error: 'No raw file data received' });
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      return res.status(500).json({ error: 'Database client is not initialized or connected to Supabase.' });
    }

    // Strip base64 header if present
    const base64Data = base64.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    
    // Create random or clean filename
    const fileExt = name ? name.split('.').pop() || 'jpg' : 'jpg';
    const fileName = `ccjaouhara-${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${fileExt}`;

    const bucketName = 'ccjaouhara-images';
    
    // Attempt upload with upsert option
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from(bucketName)
      .upload(fileName, buffer, {
        contentType: type || 'image/jpeg',
        upsert: true
      });

    if (uploadError) {
      // Bucket check and auto create
      if (uploadError.message.includes('not found') || uploadError.message.includes('bucket')) {
        console.log(`[Storage] Bucket "${bucketName}" not found. Creating bucket...`);
        const { error: createBucketError } = await supabase.storage.createBucket(bucketName, {
          public: true,
          allowedMimeTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
        });
        if (createBucketError) {
          throw new Error('Could not create storage bucket inside Supabase: ' + createBucketError.message);
        }
        
        // Retry upload
        const { data: retryData, error: retryError } = await supabase.storage
          .from(bucketName)
          .upload(fileName, buffer, { contentType: type || 'image/jpeg' });
        
        if (retryError) throw retryError;
      } else {
        throw uploadError;
      }
    }

    // Retrieve public link URL
    const { data: { publicUrl } } = supabase.storage
      .from(bucketName)
      .getPublicUrl(fileName);

    res.json({ url: publicUrl });
  } catch (err: any) {
    console.error('[Storage Upload Error]', err);
    res.status(500).json({ error: 'Failed to upload custom asset to storage:', details: err.message });
  }
});

// Telegram notification outbox worker. Registration/scheduling is intentionally
// left unconfigured in vercel.json until the owner confirms the Vercel plan and
// desired cadence. The route is protected by CRON_SECRET and never takes a
// recipient, customer data, or order data from the request.
app.post('/api/telegram/process-outbox', async (_req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || _req.headers.authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const result = await processTelegramOutbox({
      supabase: getSupabaseClient() as SupabaseLike | null,
      env: process.env
    });
    return res.json(result);
  } catch (err) {
    console.warn('[Telegram] Outbox worker failed:', redactedTelegramError(err));
    return res.status(500).json({ error: 'Telegram outbox worker failed' });
  }
});

// Admin-only recovery for an order whose outbox enqueue failed. This only
// creates an outbox row; it never changes the order, stock, status or cart.
app.post('/api/admin/telegram/requeue/:orderId', requireAdmin, async (req, res) => {
  try {
    const order = await getOrderById(req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const result = await requeueExistingOrderNotification({
      order,
      supabase: getSupabaseClient() as SupabaseLike | null,
      env: process.env
    });
    return res.json(result);
  } catch (err) {
    console.warn('[Telegram] Admin requeue failed:', redactedTelegramError(err));
    return res.status(500).json({ error: 'Telegram outbox requeue failed' });
  }
});

// Admin-only access-code recovery. Customer identity MUST be verified by phone
// before the plaintext code is shared. This writes only access_token_hash: it
// never reads or changes customer fields, items, status, stock or the Telegram
// outbox, and it never creates another order.
app.post(
  '/api/admin/orders/:id/access-token/rotate',
  rateLimit(10, 15 * 60 * 1000, 'orders-rotate-access'),
  requireAdmin,
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const id = (req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'Order ID is required' });

      const accessToken = generateOrderAccessToken();
      const accessTokenHash = hashOrderAccessToken(accessToken);
      const rotated = await rotateOrderAccessTokenHash(id, accessTokenHash);
      if (!rotated) return res.status(404).json({ error: 'Order not found' });

      // Returned once. Never logged, stored in a URL or sent to Telegram.
      return res.json({
        orderId: id,
        accessToken,
        guidance: 'Verify the customer by phone before sharing this code. It will not be shown again.'
      });
    } catch {
      return res.status(500).json({ error: 'Failed to regenerate order access code' });
    }
  }
);

// Stripe / online card payments are not offered by CCJAOUHARA (COD only).
app.post('/api/checkout/create-session', (_req, res) => {
  res.status(404).json({ error: 'Stripe checkout is not available' });
});

const GOOGLE_MERCHANT_CATEGORY_BY_PRODUCT_CATEGORY: Record<string, string> = {
  anklets: '189',
  bracelets: '191',
  earrings: '194',
  jewelry_sets: '6463',
  necklaces: '196',
  rings: '200',
};

const MERCHANT_FEED_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function toHttpsUrl(value: string, baseUrl: string): string | null {
  try {
    const url = new URL(value, baseUrl);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function isUnspecifiedMaterial(material: string): boolean {
  return !material.trim() || /^\s*mati[eè]re\s+non\s+sp[eé]cifi[eé]e\s*$/i.test(material);
}

export function buildGoogleMerchantFeed(products: Product[]): { xml: string; itemCount: number; skippedCount: number } {
  const items: string[] = [];

  for (const product of products) {
    // Only products with confirmed, tracked inventory may be offered as in stock.
    if (product.inventory_policy === 'availability_to_confirm') continue;
    if (!Number.isFinite(product.stock) || product.stock <= 0) continue;
    if (!Number.isFinite(product.price) || product.price <= 0) continue;
    if (typeof product.id !== 'string' || !product.id.trim()) continue;
    if (typeof product.slug !== 'string' || !MERCHANT_FEED_SLUG_PATTERN.test(product.slug)) continue;

    // Packs are excluded from the staged Google Merchant feed until eligibility is reviewed.
    if (product.category === 'packs') continue;

    const googleCategory = GOOGLE_MERCHANT_CATEGORY_BY_PRODUCT_CATEGORY[product.category];
    if (!googleCategory) continue;

    const imageLink = Array.isArray(product.images) && product.images[0]
      ? toHttpsUrl(product.images[0], SITE_URL)
      : null;
    if (!imageLink) continue;

    const productLink = toHttpsUrl(`/product/${product.slug}?lang=fr`, SITE_URL);
    if (!productLink) continue;

    const localized = getProductLocalizedFields(product, 'fr');
    const title = localized.name.trim();
    const description = localized.description.trim();
    if (!title || !description) continue;

    const fields = [
      `<g:id>${escapeXml(product.id.trim())}</g:id>`,
      `<title>${escapeXml(title)}</title>`,
      `<description>${escapeXml(description)}</description>`,
      `<link>${escapeXml(productLink)}</link>`,
      `<g:image_link>${escapeXml(imageLink)}</g:image_link>`,
      `<g:price>${escapeXml(product.price.toFixed(2))} MAD</g:price>`,
      '<g:availability>in_stock</g:availability>',
      '<g:brand>CCJAOUHARA</g:brand>',
      '<g:condition>new</g:condition>',
      `<g:google_product_category>${escapeXml(googleCategory)}</g:google_product_category>`,
      '<g:identifier_exists>no</g:identifier_exists>',
    ];

    const material = localized.material.trim();
    if (!isUnspecifiedMaterial(material)) {
      fields.push(`<g:material>${escapeXml(material)}</g:material>`);
    }

    items.push(`    <item>\n      ${fields.join('\n      ')}\n    </item>`);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>CCJAOUHARA - Produits</title>\n    <link>${escapeXml(SITE_URL)}</link>\n    <description>Flux produit CCJAOUHARA</description>\n${items.join('\n')}\n  </channel>\n</rss>\n`;

  return { xml, itemCount: items.length, skippedCount: products.length - items.length };
}

app.get(['/google-merchant-feed.xml', '/api/google-merchant-feed'], async (_req, res) => {
  try {
    // Strict mode prevents an outage or missing configuration from turning
    // into a stale feed served from data/products.json or defaultProducts.
    const products = await getProducts({ requireSupabase: true });
    const { xml, itemCount, skippedCount } = buildGoogleMerchantFeed(products);

    if (skippedCount > 0) {
      console.info(`[GMC Feed] Emitted ${itemCount} items and skipped ${skippedCount} ineligible products.`);
    }

    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.send(xml);
  } catch (error) {
    console.error('[GMC Feed] Live product database unavailable:', error);
    res.status(503).set('Cache-Control', 'no-store').type('text/plain').send('Product feed temporarily unavailable');
  }
});

app.get(['/sitemap.xml', '/api/sitemap'], async (_req, res) => {
  try {
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    const baseUrl = 'https://www.ccjaouhara.com';
    const staticPaths = ['/', '/shop', '/blog', '/faq', '/size-guide', '/shipping', '/about', '/press', '/contact', '/privacy'];
    const products = await getProducts();
    const productUrls = products
      .filter((p: any) => typeof p.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug))
      .map((p: any) => `${baseUrl}/product/${p.slug}`);
    const blogUrls = buildBlogSitemapUrls(staticBlogArticles);
    const urls = [...staticPaths.map((p) => p === '/' ? baseUrl : `${baseUrl}${p}`), ...blogUrls, ...productUrls];
    const now = new Date().toISOString();
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((loc) => `  <url><loc>${escapeXml(loc)}</loc><lastmod>${escapeXml(now)}</lastmod></url>`).join('\n')}\n</urlset>\n`;
    res.send(xml);
  } catch (error) {
    res.status(500).set('Content-Type', 'application/xml; charset=utf-8').send('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
  }
});

// ------------------------------------------------------------------------
// VITE CLIENT SYSTEM INTEGRATION
// ------------------------------------------------------------------------

const isVercelRuntime = process.env.VERCEL === '1' || process.env.VERCEL_FUNCTION === '1' || !!process.env.VERCEL_ENV;

async function renderBlogSlugPage(req: express.Request, res: express.Response, html: string, transform?: (html: string) => Promise<string>): Promise<void> {
  try {
    const slug = req.params.slug || (req.query.slug as string) || '';
    const post = staticBlogArticles[slug] || undefined;
    const rawHtml = transform ? await transform(html) : html;
    const injected = injectBlogSeo(rawHtml, post);
    res.status(post ? 200 : 404);
    res.set('Cache-Control', post ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store');
    res.type('html').send(injected);
  } catch (error) {
    res.status(503).type('html').send(html);
  }
}

app.get('/api/blog-page', async (req, res) => {
  try {
    const slug = typeof req.query.slug === 'string' ? req.query.slug : '';
    const post = staticBlogArticles[slug];
    if (!post) return res.status(404).send('Blog post not found');
    const distPath = path.join(process.cwd(), 'dist');
    const indexFile = path.join(distPath, 'index.html');
    if (!fsSync.existsSync(indexFile)) {
      return res.status(404).send('Not found');
    }
    const html = await readFile(indexFile, 'utf8');
    (req as any).params = { ...(req as any).params, slug };
    await renderBlogSlugPage(req, res, html);
  } catch (error) {
    res.status(500).send('Server error');
  }
});

// Vercel's top-level rewrite selects the API function but preserves the
// original /blog/:slug path for the function runtime. Register the static
// article handler at module scope so serverless requests do not fall through
// to Express's default 404 (the routes in start() are local-only).
if (isVercelRuntime) {
  app.get('/blog/:slug', async (req, res) => {
    try {
      const html = await readFile(path.join(process.cwd(), 'dist', 'index.html'), 'utf8');
      await renderBlogSlugPage(req, res, html);
    } catch {
      res.status(404).send('Blog post not found');
    }
  });
}

async function start() {
  if (process.env.NODE_ENV === 'production') {
    assertAuthConfigured();
  }
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get('/admin', async (req, res, next) => {
      try {
        const template = await readFile(path.join(process.cwd(), 'admin.html'), 'utf8');
        res.type('html').send(await vite.transformIndexHtml(req.originalUrl, template));
      } catch (error) {
        next(error);
      }
    });
    app.get('/blog/:slug', async (req, res, next) => {
      try {
        const html = await readFile(path.join(process.cwd(), 'index.html'), 'utf8');
        await renderBlogSlugPage(req, res, html, (t) => vite.transformIndexHtml(req.originalUrl, t));
      } catch (error) {
        next(error);
      }
    });
    app.use(vite.middlewares);
    console.log('[Vite] Middleware injected. Direct browser compilation running.');
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Block access to source maps (prevent server code leakage)
    app.use((req, res, next) => {
      if (req.path.endsWith('.map')) {
        return res.status(404).json({ error: 'Not found' });
      }
      next();
    });
    app.get('/admin', (req, res) => {
      res.sendFile(path.join(distPath, 'admin.html'));
    });
    app.get('/blog/:slug', async (req, res) => {
      try {
        const slug = req.params.slug || '';
        const post = staticBlogArticles[slug];
        const html = await readFile(path.join(distPath, 'index.html'), 'utf8');
        if (post) {
          await renderBlogSlugPage(req, res, html);
        } else {
          res.status(404).send('Blog post not found');
        }
      } catch {
        res.status(404).send('Blog post not found');
      }
    });
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
    console.log('[Production] Static dist content serving active.');
  }

  initializeSupabaseStartup().catch(err => {
    console.warn('[DB] Startup seed/mirror failed:', err?.message || err);
  });

  app.listen(PORT, () => {
    console.log(`[ccjaouhara Server] Live on network interface http://localhost:${PORT}`);
  });
}

export default app;

// Local development / standalone production server only. Vercel Functions
// import the exported app directly and must not open a listening socket.
if (!isVercelRuntime) {
  start().catch(err => {
    console.error('[ccjaouhara Server] Initialization sequence failure:', err);
  });
}
