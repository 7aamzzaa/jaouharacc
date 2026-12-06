// Server-side Meta Conversions API for CCJAOUHARA.
//
// Scope: a single best-effort `OrderPlaced` event sent only after the order has
// been persisted and only when the customer explicitly granted marketing
// consent. There is no database queue, cron or retry loop: if Meta is slow or
// unavailable the event is dropped and the order is still returned normally.
//
// This module is imported by the Express server only. It must never be imported
// by browser code, and the access token must never be logged or exposed.

import { createHash } from 'node:crypto';

import { SITE_URL } from '../config/site';
import type { Order } from '../types';

export interface MetaCapiConfig {
  enabled: boolean;
  pixelId: string;
  accessToken: string;
  graphVersion: string;
  testEventCode: string;
  reason?: string;
}

export interface MetaServerEvent {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: 'website';
  event_source_url: string;
  user_data: Record<string, unknown>;
  custom_data: Record<string, unknown>;
}

export interface MetaSendResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  error?: string;
}

const DEFAULT_GRAPH_VERSION = 'v23.0';
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 8000;
const DEFAULT_TIMEOUT_MS = 2500;

function readFlag(value: unknown): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

export function readMetaCapiConfig(
  env: Record<string, string | undefined> = process.env
): MetaCapiConfig {
  const pixelId = String(env.META_PIXEL_ID || env.VITE_META_PIXEL_ID || '').trim();
  const accessToken = String(env.META_ACCESS_TOKEN || '').trim();
  const graphVersion = String(env.META_GRAPH_API_VERSION || DEFAULT_GRAPH_VERSION).trim();
  const testEventCode = String(env.META_TEST_EVENT_CODE || '').trim();
  const enabled = readFlag(env.META_CAPI_ENABLED);

  if (!enabled) {
    return {
      enabled: false,
      pixelId,
      accessToken: '',
      graphVersion,
      testEventCode: '',
      reason: 'disabled',
    };
  }

  if (!/^\d{5,20}$/.test(pixelId)) {
    return {
      enabled: false,
      pixelId,
      accessToken: '',
      graphVersion,
      testEventCode: '',
      reason: 'META_PIXEL_ID missing or invalid',
    };
  }

  if (!accessToken) {
    return {
      enabled: false,
      pixelId,
      accessToken: '',
      graphVersion,
      testEventCode: '',
      reason: 'META_ACCESS_TOKEN missing',
    };
  }

  if (!/^v\d+\.\d+$/.test(graphVersion)) {
    return {
      enabled: false,
      pixelId,
      accessToken: '',
      graphVersion,
      testEventCode: '',
      reason: 'META_GRAPH_API_VERSION invalid',
    };
  }

  return {
    enabled: true,
    pixelId,
    accessToken,
    graphVersion,
    testEventCode,
  };
}

export function normalizeEmail(value?: string): string {
  return String(value || '').trim().toLowerCase();
}

export function normalizePhone(value?: string): string {
  return String(value || '').replace(/\D+/g, '');
}

export function normalizeText(value?: string): string {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hashIfPresent(
  value: string | undefined,
  normalize: (input?: string) => string = normalizeText
): string | undefined {
  const normalized = normalize(value);
  if (!normalized) return undefined;
  return sha256(normalized);
}

// fbp/fbc are Meta browser cookies. Accept only the documented shape and cap
// the length so arbitrary client input can never reach the Graph API.
export function sanitizeAttributionCookie(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.length > 200) return '';
  if (!/^fb\.\d\.\d{10,20}\.[A-Za-z0-9._-]{1,120}$/.test(trimmed)) return '';
  return trimmed;
}

export function sanitizeIp(value: unknown): string {
  if (typeof value !== 'string') return '';
  const first = value.split(',')[0].trim();
  if (first.length > 64) return '';
  if (!/^[0-9a-fA-F:.]+$/.test(first)) return '';
  return first;
}

export function buildOrderPlacedEvent(input: {
  order: Order;
  fbp?: string;
  fbc?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
  nowSeconds?: number;
}): MetaServerEvent {
  const { order } = input;
  const items = Array.isArray(order.items) ? order.items : [];
  const contents = items.map((item) => ({
    id: item.product_id,
    quantity: item.quantity,
    item_price: item.price,
  }));
  const numItems = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);

  const userData: Record<string, unknown> = {};
  const emailHash = hashIfPresent(order.customer_email, normalizeEmail);
  if (emailHash) userData.em = [emailHash];
  const phoneHash = hashIfPresent(order.customer_phone, normalizePhone);
  if (phoneHash) userData.ph = [phoneHash];
  const cityHash = hashIfPresent(order.customer_city);
  if (cityHash) userData.ct = [cityHash];
  const countryHash = hashIfPresent(order.customer_country);
  if (countryHash) userData.country = [countryHash];

  // Hashed order identifier improves matching without sending raw order data.
  userData.external_id = [sha256(`order:${order.id}`)];

  const fbp = sanitizeAttributionCookie(input.fbp);
  if (fbp) userData.fbp = fbp;
  const fbc = sanitizeAttributionCookie(input.fbc);
  if (fbc) userData.fbc = fbc;

  const ip = sanitizeIp(input.clientIpAddress);
  if (ip) userData.client_ip_address = ip;
  if (input.clientUserAgent) {
    userData.client_user_agent = String(input.clientUserAgent).slice(0, 500);
  }

  return {
    event_name: 'OrderPlaced',
    event_time: input.nowSeconds ?? Math.floor(Date.now() / 1000),
    event_id: `orderplaced:${order.id}`,
    action_source: 'website',
    event_source_url: input.eventSourceUrl || `${SITE_URL}/`,
    user_data: userData,
    custom_data: {
      currency: 'MAD',
      value: order.total,
      order_id: order.id,
      order_status: order.status,
      content_type: 'product',
      content_ids: contents.map((item) => item.id),
      contents,
      num_items: numItems,
    },
  };
}

function redactToken(value: string): string {
  return value.replace(/access_token=[^&\s"']+/gi, 'access_token=[redacted]');
}

export async function sendMetaEvent(
  config: MetaCapiConfig,
  event: MetaServerEvent,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<MetaSendResult> {
  if (!config.enabled) {
    return { ok: false, skipped: true, error: config.reason || 'disabled' };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { ok: false, error: 'fetch unavailable' };
  }

  const requested = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, requested));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // The token is part of the URL. Never log this URL on failure.
    const url =
      `https://graph.facebook.com/${encodeURIComponent(config.graphVersion)}/` +
      `${encodeURIComponent(config.pixelId)}/events` +
      `?access_token=${encodeURIComponent(config.accessToken)}`;

    const body: Record<string, unknown> = { data: [event] };
    if (config.testEventCode) body.test_event_code = config.testEventCode;

    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const safeText = redactToken(text).slice(0, 300);
      return {
        ok: false,
        status: response.status,
        error: `Meta CAPI HTTP ${response.status}${safeText ? `: ${safeText}` : ''}`,
      };
    }

    return { ok: true, status: response.status };
  } catch (error: any) {
    return {
      ok: false,
      error:
        error?.name === 'AbortError'
          ? 'timeout'
          : redactToken(String(error?.message || 'network error')),
    };
  } finally {
    clearTimeout(timer);
  }
}
