import type { Product } from '../types';

export type CompareAtPriceInputResult =
  | { status: 'missing' }
  | { status: 'clear' }
  | { status: 'valid'; value: number }
  | { status: 'invalid'; reason: 'not-a-number' | 'not-positive' | 'not-greater-than-price' };

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Centralizes the optional compare-at price input rules for the API and admin
 * forms. A missing value is distinct from an explicit clear so edits can keep
 * the existing reference price when an old client omits the field.
 */
export function parseCompareAtPriceInput(raw: unknown, sellingPrice: number): CompareAtPriceInputResult {
  if (raw === undefined) return { status: 'missing' };
  if (raw === null) return { status: 'clear' };
  if (typeof raw === 'string' && raw.trim() === '') return { status: 'clear' };

  const parsed = toFiniteNumber(raw);
  if (parsed === null) return { status: 'invalid', reason: 'not-a-number' };
  if (parsed <= 0) return { status: 'invalid', reason: 'not-positive' };
  if (!Number.isFinite(sellingPrice) || parsed <= sellingPrice) {
    return { status: 'invalid', reason: 'not-greater-than-price' };
  }

  return { status: 'valid', value: parsed };
}

/**
 * Normalizes a stored value for API responses. This intentionally does not
 * require the value to be greater than the current price: the admin must still
 * be able to see and correct a value that became stale after a price change.
 */
export function normalizeStoredCompareAtPrice(raw: unknown): number | null {
  const parsed = toFiniteNumber(raw);
  return parsed !== null && parsed > 0 ? parsed : null;
}

/**
 * Storefront display rule: only a finite, positive reference price strictly
 * greater than the current selling price may be rendered as crossed out.
 */
export function getDisplayCompareAtPrice(
  product: Pick<Product, 'price' | 'compareAtPrice'> | null | undefined,
): number | null {
  if (!product) return null;

  const compareAtPrice = normalizeStoredCompareAtPrice(product.compareAtPrice);
  const sellingPrice = Number(product.price);
  if (compareAtPrice === null || !Number.isFinite(sellingPrice) || compareAtPrice <= sellingPrice) {
    return null;
  }

  return compareAtPrice;
}
