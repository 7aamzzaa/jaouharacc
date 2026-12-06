// Direct browser-side Meta Pixel integration for CCJAOUHARA.
//
// Design goals:
// - Load exactly one pixel, and only after the independent marketing consent.
// - Never load on admin, order-confirmation, track-order or sensitive URLs.
// - Use Meta's documented consent API so withdrawal actually pauses the Pixel.
// - Survive React StrictMode/renders without sending duplicate logical events.
// - Fail silently when the script is blocked by an ad blocker.
//
// This module intentionally does not import the consent module (which imports
// this one for activation) to avoid a circular dependency. It reads the same
// localStorage record directly; legacy records without a `marketing` flag are
// treated as denied, which is the required default.

import {
  CONSENT_STORAGE_KEY,
  META_EVENTS,
  META_PIXEL_ENABLED,
  META_PIXEL_ID,
  META_SCRIPT_ID,
} from '../config/analytics';

export interface MetaContent {
  id: string;
  quantity: number;
  item_price: number;
}

let initRequested = false;
let pixelScriptLoaded = false;
let ownsPixel = false;

// Dedupe stable event IDs (InitiateCheckout / OrderPlaced) within this page
// session. Unique IDs for PageView/ViewContent/AddToCart are one-shot anyway.
const sentEventIds = new Set<string>();
const MAX_SENT_IDS = 200;

const EXCLUDED_PATH_PREFIXES = ['/order-confirmation', '/track-order'];
const SENSITIVE_QUERY_KEYS = [
  'email',
  'phone',
  'tel',
  'name',
  'token',
  'access_token',
  'accesstoken',
  'password',
  'orderid',
  'order_id',
  'order',
  'status',
  'code',
  'address',
];

export function isMetaPixelConfigured(): boolean {
  return META_PIXEL_ENABLED && /^\d{5,20}$/.test(META_PIXEL_ID);
}

function hasMarketingConsentLocal(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { marketing?: unknown };
    return parsed?.marketing === true;
  } catch {
    return false;
  }
}

function hasSensitiveQuery(search: string): boolean {
  try {
    for (const key of new URLSearchParams(search).keys()) {
      if (SENSITIVE_QUERY_KEYS.includes(key.toLowerCase())) return true;
    }
  } catch {
    return true;
  }
  return false;
}

// The Pixel captures the current URL and document.referrer automatically, so a
// sanitized GA path is not enough. Never track when either location can carry
// order identifiers, customer details or access tokens.
function isSafeTrackingUrl(href: string): boolean {
  if (!href) return false;
  try {
    const url = new URL(href, window.location.origin || undefined);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/admin' || path.startsWith('/admin')) return false;
    if (
      EXCLUDED_PATH_PREFIXES.some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`)
      )
    ) {
      return false;
    }
    return !hasSensitiveQuery(url.search);
  } catch {
    return false;
  }
}

function isSafeReferrer(): boolean {
  if (
    typeof document === 'undefined' ||
    typeof document.referrer !== 'string' ||
    !document.referrer
  ) {
    return true;
  }
  return isSafeTrackingUrl(document.referrer);
}

export function isMetaTrackingAllowed(): boolean {
  return (
    typeof window !== 'undefined' &&
    isMetaPixelConfigured() &&
    isSafeTrackingUrl(window.location.href) &&
    isSafeReferrer() &&
    hasMarketingConsentLocal()
  );
}

function markSent(eventId: string): boolean {
  if (!eventId) return true;
  if (sentEventIds.has(eventId)) return false;
  sentEventIds.add(eventId);
  if (sentEventIds.size > MAX_SENT_IDS) {
    const oldest = sentEventIds.values().next().value;
    if (oldest) sentEventIds.delete(oldest);
  }
  return true;
}

function deleteCookie(name: string): void {
  if (typeof document === 'undefined') return;
  const expires = 'Thu, 01 Jan 1970 00:00:00 GMT';
  document.cookie = `${name}=; path=/; expires=${expires}`;
  const host = window.location.hostname;
  if (host && host !== 'localhost' && host !== '127.0.0.1') {
    document.cookie = `${name}=; path=/; expires=${expires}; domain=${host}`;
    document.cookie = `${name}=; path=/; expires=${expires}; domain=.${host}`;
  }
}

function injectBaseCode(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const w = window as any;
  const fbq: any = function (...args: unknown[]) {
    if (typeof fbq.callMethod === 'function') fbq.callMethod.apply(fbq, args);
    else fbq.queue.push(args);
  };
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];
  w.fbq = fbq;
  if (!w._fbq) w._fbq = fbq;
  ownsPixel = true;

  if (!document.getElementById(META_SCRIPT_ID)) {
    const script = document.createElement('script');
    script.id = META_SCRIPT_ID;
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    script.onload = () => {
      pixelScriptLoaded = true;
    };
    // A blocked/offline script must never break the storefront. Queued calls
    // simply remain queued and are ignored.
    script.onerror = () => {
      /* best-effort only */
    };
    document.head.appendChild(script);
  }
}

function ensurePixel(): boolean {
  if (!isMetaTrackingAllowed()) return false;

  if (initRequested) {
    // Consent may have been withdrawn and granted again. Re-grant explicitly
    // so the existing Pixel resumes without a second script or init.
    try {
      window.fbq?.('consent', 'grant');
    } catch {
      // Never interfere with the page.
    }
    return typeof window.fbq === 'function';
  }

  initRequested = true;

  // Reuse an externally injected pixel instead of installing a second one.
  if (typeof window.fbq !== 'function') injectBaseCode();

  try {
    // Meta's documented consent API. Grant only here, after explicit consent,
    // and disable automatic event capture so only our explicit calls are sent.
    window.fbq?.('consent', 'grant');
    window.fbq?.('set', 'autoConfig', false, META_PIXEL_ID);
    window.fbq?.('init', META_PIXEL_ID);
  } catch {
    // Never interfere with the page.
  }
  return typeof window.fbq === 'function';
}

// Called by the consent module when marketing consent is granted.
export function initMetaPixel(): void {
  ensurePixel();
}

// Called by the consent module when marketing consent is withdrawn.
export function deactivateMetaPixel(): void {
  sentEventIds.clear();
  deleteCookie('_fbp');
  deleteCookie('_fbc');

  if (typeof window === 'undefined' || typeof window.fbq !== 'function') return;

  const fbq = window.fbq as any;
  try {
    if (ownsPixel && !pixelScriptLoaded && Array.isArray(fbq.queue)) {
      // The script has not executed yet. Drop queued grant/init/events so none
      // of them can be delivered, leaving only an explicit revocation. A later
      // grant will initialize the Pixel from scratch.
      fbq.queue.length = 0;
      fbq('consent', 'revoke');
      initRequested = false;
    } else {
      // Meta's documented consent API pauses the Pixel immediately.
      fbq('consent', 'revoke');
    }
  } catch {
    // Consent gating still blocks every explicit call.
  }
}

export function stableMetaEventId(prefix: string, parts: Array<string | number>): string {
  const input = `${prefix}|${parts.join('|')}`;
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return `${prefix}:${hash.toString(36)}`;
}

function uniqueEventId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to the deterministic-ish fallback.
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function send(
  kind: 'track' | 'trackCustom',
  event: string,
  params: Record<string, unknown>,
  eventId?: string
): void {
  if (!ensurePixel()) return;
  if (eventId && !markSent(eventId)) return;

  try {
    if (eventId) {
      window.fbq?.(kind, event, params, { eventID: eventId });
    } else {
      window.fbq?.(kind, event, params);
    }
  } catch {
    // Tracking must never affect website functionality.
  }
}

export function trackMetaPageView(): void {
  send('track', META_EVENTS.pageView, {}, uniqueEventId());
}

export function trackMetaViewContent(input: {
  id: string;
  value: number;
  variantId?: string;
}): void {
  send(
    'track',
    META_EVENTS.viewContent,
    {
      content_ids: [input.id],
      content_type: 'product',
      contents: [
        { id: input.variantId || input.id, quantity: 1, item_price: input.value },
      ],
      value: input.value,
      currency: 'MAD',
    },
    uniqueEventId()
  );
}

export function trackMetaAddToCart(input: {
  id: string;
  quantity: number;
  value: number;
  variantId?: string;
}): void {
  const quantity = Math.max(1, Math.floor(input.quantity));
  send(
    'track',
    META_EVENTS.addToCart,
    {
      content_ids: [input.id],
      content_type: 'product',
      contents: [
        {
          id: input.variantId || input.id,
          quantity,
          item_price: input.value / quantity,
        },
      ],
      value: input.value,
      currency: 'MAD',
      num_items: quantity,
    },
    uniqueEventId()
  );
}

export function trackMetaInitiateCheckout(input: {
  contents: MetaContent[];
  value: number;
  numItems: number;
  eventId?: string;
}): void {
  send(
    'track',
    META_EVENTS.initiateCheckout,
    {
      content_ids: input.contents.map((item) => item.id),
      content_type: 'product',
      contents: input.contents,
      value: input.value,
      currency: 'MAD',
      num_items: input.numItems,
    },
    input.eventId
  );
}

export function trackMetaOrderPlaced(input: {
  orderId: string;
  value: number;
  contents: MetaContent[];
  numItems: number;
  status?: string;
}): void {
  send(
    'trackCustom',
    META_EVENTS.orderPlaced,
    {
      order_id: input.orderId,
      ...(input.status ? { order_status: input.status } : {}),
      content_ids: input.contents.map((item) => item.id),
      content_type: 'product',
      contents: input.contents,
      value: input.value,
      currency: 'MAD',
      num_items: input.numItems,
    },
    // Deterministic, shared with the server-side Conversions API event.
    `orderplaced:${input.orderId}`
  );
}
