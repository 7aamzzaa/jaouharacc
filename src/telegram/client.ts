export interface TelegramConfig {
  enabled: boolean;
  token: string;
  chatId: string;
  apiBase: string;
}

export function readTelegramConfig(env: Record<string, string | undefined> = process.env): TelegramConfig {
  const enabled = ['1', 'true'].includes(String(env.TELEGRAM_NOTIFICATIONS_ENABLED || '').trim().toLowerCase());
  const rawApiBase = String(env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/+$/, '');

  if (!enabled) {
    return { enabled: false, token: '', chatId: '', apiBase: rawApiBase };
  }

  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env.TELEGRAM_NOTIFICATION_CHAT_ID || '').trim();

  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is required when Telegram notifications are enabled');
  if (!/^\d+$/.test(chatId)) throw new Error('TELEGRAM_NOTIFICATION_CHAT_ID must be a numeric private chat ID');
  if (!rawApiBase) throw new Error('TELEGRAM_API_BASE_URL must not be empty');

  let parsedBase: URL;
  try {
    parsedBase = new URL(rawApiBase);
  } catch {
    throw new Error('TELEGRAM_API_BASE_URL is invalid');
  }

  const isLocalTestHost = env.NODE_ENV === 'test' && ['127.0.0.1', 'localhost'].includes(parsedBase.hostname);
  const isOfficialHost = parsedBase.protocol === 'https:'
    && parsedBase.hostname === 'api.telegram.org'
    && (!parsedBase.port || parsedBase.port === '443');

  if (!isOfficialHost && !isLocalTestHost) {
    throw new Error('TELEGRAM_API_BASE_URL must be https://api.telegram.org outside local tests');
  }
  if (parsedBase.pathname !== '/') {
    throw new Error('TELEGRAM_API_BASE_URL must be https://api.telegram.org without a path');
  }
  if (parsedBase.username || parsedBase.password || parsedBase.search || parsedBase.hash) {
    throw new Error('TELEGRAM_API_BASE_URL must be https://api.telegram.org without credentials, query or fragment');
  }

  return { enabled: true, token, chatId, apiBase: rawApiBase };
}

export class TelegramApiError extends Error {
  readonly method: string;
  readonly status: number;
  readonly code: number | null;
  readonly retryAfter: number | null;
  readonly ambiguous: boolean;

  constructor(options: {
    method: string;
    status: number;
    code?: number | null;
    retryAfter?: number | null;
    ambiguous?: boolean;
    message?: string;
  }) {
    super(options.message || `Telegram ${options.method} request failed`);
    this.name = 'TelegramApiError';
    this.method = options.method;
    this.status = options.status;
    this.code = options.code ?? null;
    this.retryAfter = options.retryAfter ?? null;
    this.ambiguous = options.ambiguous ?? false;
  }
}

const DEFAULT_TIMEOUT_MS = 10_000;

export async function callTelegramMethod(
  method: 'sendMessage' | 'sendPhoto' | 'sendMediaGroup' | 'getMe',
  body: Record<string, unknown>,
  config: TelegramConfig,
  fetchImpl: typeof fetch = fetch
): Promise<any> {
  const url = `${config.apiBase}/bot${config.token}/${method}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch {
    // A timed-out or dropped request may still have been accepted by Telegram.
    throw new TelegramApiError({ method, status: 0, ambiguous: true });
  } finally {
    clearTimeout(timer);
  }

  let payload: any;
  try {
    payload = await response.json();
  } catch {
    throw new TelegramApiError({ method, status: response.status, ambiguous: true });
  }

  const retryAfter = typeof payload?.parameters?.retry_after === 'number'
    ? payload.parameters.retry_after
    : null;
  const code = typeof payload?.error_code === 'number' ? payload.error_code : null;

  if (response.status === 429) {
    throw new TelegramApiError({ method, status: 429, code, retryAfter: retryAfter ?? 1 });
  }

  if (!response.ok || payload?.ok !== true) {
    throw new TelegramApiError({
      method,
      status: response.status,
      code,
      retryAfter,
      ambiguous: false
    });
  }

  return payload.result;
}

export function redactedTelegramError(error: unknown): string {
  if (error instanceof TelegramApiError) {
    const code = error.code === null ? '' : ` code=${error.code}`;
    return `Telegram ${error.method} failed status=${error.status}${code} ambiguous=${error.ambiguous}`;
  }
  return 'Telegram notification failed';
}
