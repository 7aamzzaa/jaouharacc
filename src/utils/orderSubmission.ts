// Shared COD order submission for Cart and ProductDetail.
// The server remains the only authority for prices, stock, totals and tokens.
// This helper deliberately sends customer details only in the POST body and
// never places them in a URL, analytics event or persistent browser storage.

import { rememberOrderAccessCode } from './orderAccess';
import { hasMarketingConsent } from '../analytics/consent';

export interface CodCustomerFields {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerCountry: string;
  customerCity: string;
  customerStreet: string;
  customerApartment: string;
  orderNotes: string;
}

export interface CodOrderLine {
  product_id: string;
  quantity: number;
  selected_size: string;
  variant_id?: string;
  variant_sku?: string;
  variant_finish?: string;
  variant_color?: string;
  variant_label?: string;
  availability_to_confirm?: boolean;
}

export interface CodSubmissionInput {
  customer: CodCustomerFields;
  items: CodOrderLine[];
  idempotencyKey: string;
}

export interface CodSubmissionMessages {
  requestFailed: string;
  invalidResponse: string;
}

export interface CodSubmissionItem {
  product_id: string;
  quantity: number;
  price: number;
}

export interface CodSubmissionResult {
  orderId: string;
  // Present only for a newly created order. Replays intentionally omit it.
  accessToken?: string;
  createdNewOrder: boolean;
  // Authoritative values returned by the server (never recomputed here).
  total: number;
  subtotal: number;
  currency: 'MAD';
  status: string;
  items: CodSubmissionItem[];
}

// Meta browser cookies. These are attribution identifiers, never personal
// data, and are only forwarded when the customer granted marketing consent.
function readCookie(name: string): string {
  if (typeof document === 'undefined' || !document.cookie) return '';
  for (const part of document.cookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return '';
}

export function createCodOrderIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'ck-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
}

export function hasRequiredCodFields(customer: CodCustomerFields): boolean {
  return Boolean(
    customer.customerName.trim() &&
    customer.customerPhone.trim() &&
    customer.customerCity.trim() &&
    customer.customerStreet.trim()
  );
}

export async function submitCodOrder(
  input: CodSubmissionInput,
  messages: CodSubmissionMessages
): Promise<CodSubmissionResult> {
  const { customer, items, idempotencyKey } = input;

  if (!idempotencyKey) {
    throw new Error(messages.requestFailed);
  }

  // Explicit marketing consent is required for the server-side Meta Conversions
  // API event. Attribution cookies are read and forwarded only when that
  // consent is present; legacy/denied choices send false with no Meta cookies.
  const marketingConsent = hasMarketingConsent();

  const response = await fetch('/api/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Idempotency-Key': idempotencyKey
    },
    body: JSON.stringify({
      customer_name: customer.customerName,
      customer_phone: customer.customerPhone,
      customer_email: customer.customerEmail,
      customer_country: customer.customerCountry,
      customer_city: customer.customerCity,
      customer_street: customer.customerStreet,
      customer_apartment: customer.customerApartment,
      payment_method: 'cod',
      order_notes: customer.orderNotes,
      items,
      marketing_consent: marketingConsent,
      fbp: marketingConsent ? readCookie('_fbp') : '',
      fbc: marketingConsent ? readCookie('_fbc') : ''
    })
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || messages.requestFailed);
  }

  const result = await response.json();
  if (!result?.id) {
    throw new Error(messages.invalidResponse);
  }

  // The plaintext code is returned once. Keep it in this browser session
  // only; navigation carries the non-sensitive order ID alone.
  if (result.accessToken) {
    rememberOrderAccessCode(result.id, result.accessToken);
  }

  const rawItems = Array.isArray(result.items) ? result.items : [];
  const authoritativeItems: CodSubmissionItem[] = rawItems
    .map((item: any) => ({
      product_id: typeof item?.product_id === 'string' ? item.product_id : '',
      quantity: Math.max(0, Math.floor(Number(item?.quantity) || 0)),
      price: Math.max(0, Number(item?.price) || 0),
    }))
    .filter((item: CodSubmissionItem) => Boolean(item.product_id) && item.quantity > 0);

  return {
    orderId: result.id,
    ...(result.accessToken ? { accessToken: result.accessToken } : {}),
    createdNewOrder: Boolean(result.accessToken),
    total: Math.max(0, Number(result.total) || 0),
    subtotal: Math.max(0, Number(result.subtotal) || 0),
    currency: 'MAD',
    status: typeof result.status === 'string' ? result.status : '',
    items: authoritativeItems
  };
}
