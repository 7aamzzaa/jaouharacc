// The one-time order access code lives only in the current browser session.
// It is never placed in a URL, localStorage, analytics event or server log.
const STORAGE_PREFIX = 'ccjaouhara_order_access:';

export function orderAccessStorageKey(orderId: string): string {
  return `${STORAGE_PREFIX}${orderId}`;
}

export function rememberOrderAccessCode(orderId: string, accessCode: string): void {
  try {
    sessionStorage.setItem(orderAccessStorageKey(orderId), accessCode);
  } catch {
    // Session storage can be disabled; confirmation will show a clear message.
  }
}

export function readOrderAccessCode(orderId: string): string {
  try {
    return sessionStorage.getItem(orderAccessStorageKey(orderId)) || '';
  } catch {
    return '';
  }
}
