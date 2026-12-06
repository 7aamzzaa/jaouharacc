export const GA4_MEASUREMENT_ID = 'G-CDFRLYK1W3';

export const GA4_EVENTS = {
  pageView: 'page_view',
  viewItem: 'view_item',
  addToCart: 'add_to_cart',
} as const;

// Meta Pixel (browser). The public dataset ID is not a secret; it is only
// loaded after the customer grants the independent marketing consent.
const metaEnv = ((import.meta as any).env || {}) as Record<string, string | undefined>;
export const META_PIXEL_ID = String(metaEnv.VITE_META_PIXEL_ID || '').trim();
export const META_PIXEL_ENABLED = ['1', 'true'].includes(
  String(metaEnv.VITE_META_PIXEL_ENABLED || '').trim().toLowerCase()
);
export const META_SCRIPT_ID = 'ccjaouhara-meta-pixel';
export const META_EVENTS = {
  pageView: 'PageView',
  viewContent: 'ViewContent',
  addToCart: 'AddToCart',
  initiateCheckout: 'InitiateCheckout',
  orderPlaced: 'OrderPlaced',
} as const;

export const CONSENT_STORAGE_KEY = 'ccjaouhara_cookie_consent_v1';
export const CONSENT_CHANGED_EVENT = 'ccjaouhara:consent-changed';
export const OPEN_COOKIE_SETTINGS_EVENT = 'ccjaouhara:open-cookie-settings';
export const GA4_SCRIPT_ID = 'ccjaouhara-ga4-script';

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
    fbq?: (...args: any[]) => void;
    _fbq?: unknown;
  }
}

export function ensureGtagStub(): void {
  if (typeof window === 'undefined') return;
  if (!Array.isArray(window.dataLayer)) window.dataLayer = [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer.push(args);
    };
  }
}