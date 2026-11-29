import { SITE_URL } from '../config/site';
import { Order, Product, ProductVariant } from '../types';

export interface TelegramPhoto {
  url: string;
  caption?: string;
}

export interface TelegramMessagePlan {
  textChunks: string[];
  mediaBatches: TelegramPhoto[][];
}

type ResolvedProductForImages = {
  product: Product;
  variant?: ProductVariant;
};

const TELEGRAM_TEXT_LIMIT = 4096;
const TELEGRAM_CAPTION_LIMIT = 1024;
const TELEGRAM_MEDIA_GROUP_LIMIT = 10;

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inline(value: unknown): string {
  return escapeHtml(String(value ?? '').replace(/\r?\n/g, ' / ').replace(/[\u0000-\u001f\u007f]/g, ''));
}

function formatMad(value: unknown): string {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return `${safe.toFixed(2)} MAD`;
}

function safeImageUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, SITE_URL);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }

  const site = new URL(SITE_URL);
  if (parsed.origin !== site.origin || !parsed.pathname.startsWith('/images/')) {
    return null;
  }

  return parsed.toString();
}

export function sanitizeImageUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) return [];
  const result: string[] = [];
  for (const raw of urls) {
    const safe = safeImageUrl(String(raw));
    if (safe && !result.includes(safe)) result.push(safe);
  }
  return result;
}

export function collectOriginalImageUrls(resolved: ResolvedProductForImages[]): string[] {
  const urls: string[] = [];
  for (const item of resolved || []) {
    const candidates = [
      ...(item.variant?.images || []),
      ...(item.product?.images || [])
    ];
    for (const candidate of candidates) {
      const safe = safeImageUrl(candidate);
      if (safe && !urls.includes(safe)) urls.push(safe);
    }
  }
  return urls;
}

// Split long lines without breaking HTML tags or HTML entities.
function splitHtmlLine(line: string, maxLength: number): string[] {
  const atoms: string[] = [];
  for (let index = 0; index < line.length;) {
    const char = line[index];
    if (char === '&') {
      const end = line.indexOf(';', index + 1);
      if (end !== -1 && end - index <= 12) {
        atoms.push(line.slice(index, end + 1));
        index = end + 1;
        continue;
      }
    }
    if (char === '<') {
      const end = line.indexOf('>', index + 1);
      if (end !== -1 && end - index <= 12) {
        atoms.push(line.slice(index, end + 1));
        index = end + 1;
        continue;
      }
    }
    atoms.push(char);
    index += 1;
  }

  const pieces: string[] = [];
  let current = '';
  for (const atom of atoms) {
    if (current.length > 0 && current.length + atom.length > maxLength) {
      pieces.push(current);
      current = '';
    }
    current += atom;
  }
  if (current) pieces.push(current);
  return pieces;
}

function chunkHtmlLines(lines: string[], maxLength: number): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength = 0;

  for (const line of lines) {
    const pieces = line.length > maxLength ? splitHtmlLine(line, maxLength) : [line];
    for (const piece of pieces) {
      const nextLength = current.length ? currentLength + 1 + piece.length : piece.length;
      if (current.length && nextLength > maxLength) {
        chunks.push(current.join('\n'));
        current = [];
        currentLength = 0;
      }
      current.push(piece);
      currentLength = current.length ? currentLength + 1 + piece.length : piece.length;
    }
  }

  if (current.length) chunks.push(current.join('\n'));
  return chunks;
}

function chunkImageUrls(urls: string[]): string[][] {
  const batches: string[][] = [];
  for (let index = 0; index < urls.length; index += TELEGRAM_MEDIA_GROUP_LIMIT) {
    batches.push(urls.slice(index, index + TELEGRAM_MEDIA_GROUP_LIMIT));
  }
  return batches;
}

function mediaCaption(orderId: string, index: number, total: number): string {
  const caption = inline(`CCJAOUHARA order ${orderId} — original product image ${index + 1}/${total}`);
  return splitHtmlLine(caption, TELEGRAM_CAPTION_LIMIT)[0] || inline(orderId);
}

export function buildTelegramMessages(
  order: Order,
  imageUrls: unknown,
  statusSnapshot?: string
): TelegramMessagePlan {
  const safeUrls = sanitizeImageUrls(imageUrls);
  const status = statusSnapshot || order.status;

  const lines: string[] = [
    '<b>Status</b>',
    inline(status),
    '',
    '<b>Customer</b>',
    inline(order.customer_name),
    inline(order.customer_phone),
    '',
    '<b>Delivery address</b>',
    inline(order.customer_country),
    inline(order.customer_city),
    inline(order.customer_street),
    order.customer_apartment ? `Apartment: ${inline(order.customer_apartment)}` : 'Apartment: —',
    order.order_notes ? `Notes: ${inline(order.order_notes)}` : 'Notes: —',
    '',
    '<b>Items</b>'
  ];

  order.items.forEach((item, index) => {
    const variantParts = [
      item.variant_label,
      item.selected_size,
      item.variant_sku ? `SKU ${item.variant_sku}` : '',
      item.variant_finish,
      item.variant_color
    ].filter(Boolean).map(inline).join(' / ');

    lines.push(`${index + 1}. <b>${inline(item.name)}</b>${variantParts ? ` — ${variantParts}` : ''}`);
    lines.push(`   Qty: ${inline(item.quantity)} | Unit: ${formatMad(item.price)} | Line: ${formatMad(Number(item.price) * Number(item.quantity))}`);
  });

  lines.push('');
  lines.push(`Subtotal: ${formatMad(order.subtotal)}`);
  lines.push(`Shipping: ${formatMad(order.shipping_cost)}`);
  lines.push(`Discount: ${formatMad(order.discount_amount)}`);
  lines.push(`<b>Total: ${formatMad(order.total)}</b>`);

  if (safeUrls.length) {
    lines.push('');
    lines.push('<b>Original product image URLs</b>');
    safeUrls.forEach((url, index) => lines.push(`${index + 1}. ${inline(url)}`));
  }

  let textChunks: string[] | null = null;
  for (const maxContent of [4000, 3900, 3700, 3400]) {
    const rawChunks = chunkHtmlLines(lines, maxContent);
    const withPrefix = rawChunks.map((chunk, index) => {
      const prefix = `<b>New COD order</b> · ${inline(order.id)} · part ${index + 1}/${rawChunks.length}\n`;
      return `${prefix}${chunk}`;
    });
    if (withPrefix.every((chunk) => chunk.length <= TELEGRAM_TEXT_LIMIT)) {
      textChunks = withPrefix;
      break;
    }
  }

  if (!textChunks) {
    throw new Error('Telegram notification text exceeds the Bot API limit');
  }

  const mediaBatches: TelegramPhoto[][] = chunkImageUrls(safeUrls).map((batch, batchIndex) => {
    const firstGlobalIndex = batchIndex * TELEGRAM_MEDIA_GROUP_LIMIT;
    return batch.map((url, offset) => ({
      url,
      caption: mediaCaption(order.id, firstGlobalIndex + offset, safeUrls.length)
    }));
  });

  return { textChunks, mediaBatches };
}
