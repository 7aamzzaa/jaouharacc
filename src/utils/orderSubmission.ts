// Shared COD order submission for Cart and ProductDetail.
// The server remains the only authority for prices, stock, totals and tokens.
// This helper deliberately sends customer details only in the POST body and
// never places them in a URL, analytics event or persistent browser storage.

import { rememberOrderAccessCode } from './orderAccess';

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

export interface CodSubmissionResult {
  orderId: string;
  // Present only for a newly created order. Replays intentionally omit it.
  accessToken?: string;
  createdNewOrder: boolean;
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
      items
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

  return {
    orderId: result.id,
    ...(result.accessToken ? { accessToken: result.accessToken } : {}),
    createdNewOrder: Boolean(result.accessToken)
  };
}
