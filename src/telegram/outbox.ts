import { Order } from '../types';
import { callTelegramMethod, readTelegramConfig, redactedTelegramError, TelegramApiError } from './client';
import { buildTelegramMessages, sanitizeImageUrls } from './orderMessage';

export interface SupabaseResult<T = any> {
  data: T | null;
  error: { message?: string; code?: string } | null;
}

export interface SupabaseLike {
  from(table: string): any;
  rpc(name: string, params: Record<string, unknown>): Promise<SupabaseResult<any>> | SupabaseResult<any>;
}

export interface TelegramOutboxRow {
  order_id: string;
  chat_id: string;
  status: string;
  stage: string;
  attempts: number;
  order_status_snapshot: string;
  text_chunks_sent: number;
  media_batches_sent: number;
  text_message_ids: number[];
  media_message_ids: number[];
  image_urls: unknown;
  [key: string]: unknown;
}

export interface EnqueueResult {
  status: 'disabled' | 'no-supabase' | 'queued';
  orderId: string;
}

export interface ProcessResult {
  disabled: boolean;
  claimed: number;
  sent: number;
  failed: number;
  permanent: number;
  uncertain: number;
}

type Clock = () => Date;

function requireSupabase(supabase: SupabaseLike | null): SupabaseLike {
  if (!supabase) throw new Error('Supabase client is not configured');
  return supabase;
}

function updateRow(
  supabase: SupabaseLike,
  orderId: string,
  patch: Record<string, unknown>
): Promise<SupabaseResult<any>> {
  return supabase
    .from('telegram_order_notifications')
    .update(patch)
    .eq('order_id', orderId)
    .then((result: SupabaseResult<any>) => result);
}

function extractMessageIds(result: any): number[] {
  const messages = Array.isArray(result) ? result : [result];
  return messages
    .map((message: any) => message?.message_id)
    .filter((id: unknown): id is number => typeof id === 'number');
}

function backoffSeconds(attempts: number, retryAfter?: number | null): number {
  if (typeof retryAfter === 'number' && retryAfter > 0) return Math.min(retryAfter, 3600);
  const exponent = Math.min(Math.max(attempts - 1, 0), 6);
  return Math.min(30 * (2 ** exponent), 3600);
}

async function markRow(
  supabase: SupabaseLike,
  orderId: string,
  patch: Record<string, unknown>
): Promise<void> {
  const { error } = await updateRow(supabase, orderId, patch);
  if (error) throw new Error('Telegram outbox update failed');
}

export async function enqueueTelegramNotification(options: {
  order: Order;
  imageUrls: unknown;
  supabase: SupabaseLike | null;
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<EnqueueResult> {
  const { order, imageUrls, supabase, env } = options;
  const config = readTelegramConfig(env);

  if (!config.enabled) return { status: 'disabled', orderId: order.id };
  if (!supabase) return { status: 'no-supabase', orderId: order.id };

  const { error } = await supabase.rpc('enqueue_telegram_notification', {
    p_order_id: order.id,
    p_chat_id: config.chatId,
    p_order_status_snapshot: order.status,
    p_image_urls: sanitizeImageUrls(imageUrls)
  });

  if (error) throw new Error('Telegram outbox enqueue failed');
  return { status: 'queued', orderId: order.id };
}

export async function requeueExistingOrderNotification(options: {
  order: Order;
  supabase: SupabaseLike | null;
  env: Record<string, string | undefined>;
}): Promise<EnqueueResult> {
  const imageUrls = options.order.items
    .map((item) => item.image)
    .filter((image): image is string => typeof image === 'string');

  return enqueueTelegramNotification({
    order: options.order,
    imageUrls,
    supabase: options.supabase,
    env: options.env
  });
}

async function processRow(options: {
  row: TelegramOutboxRow;
  supabase: SupabaseLike;
  config: ReturnType<typeof readTelegramConfig>;
  fetchImpl: typeof fetch;
  clock: Clock;
}): Promise<'sent' | 'failed' | 'permanent' | 'uncertain'> {
  const { row, supabase, config, fetchImpl, clock } = options;
  const nowIso = () => clock().toISOString();
  // Telegram has no idempotency key. Once any call has been accepted, a later
  // failure cannot be safely retried because the accepted message may not have
  // been recorded yet.
  let deliveryAccepted = false;

  try {
    if (row.chat_id !== config.chatId) {
      await markRow(supabase, row.order_id, {
        status: 'failed_permanent',
        lease_until: null,
        last_error_code: 'CHAT_ID_MISMATCH',
        last_error_message_redacted: 'Configured Telegram chat ID mismatch',
        last_error_at: nowIso(),
        updated_at: nowIso()
      });
      return 'permanent';
    }

    const { data: order, error } = await supabase
      .from('orders')
      .select('*')
      .eq('id', row.order_id)
      .maybeSingle();

    if (error || !order) throw new Error('Persisted order is unavailable');

    const plan = buildTelegramMessages(
      order as Order,
      row.image_urls,
      row.order_status_snapshot
    );

    let textIds = Array.isArray(row.text_message_ids) ? [...row.text_message_ids] : [];
    for (let index = Number(row.text_chunks_sent) || 0; index < plan.textChunks.length; index += 1) {
      const result = await callTelegramMethod('sendMessage', {
        chat_id: config.chatId,
        text: plan.textChunks[index],
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        disable_notification: false,
        protect_content: true
      }, config, fetchImpl);
      deliveryAccepted = true;

      const ids = extractMessageIds(result);
      if (ids[0] !== undefined) textIds.push(ids[0]);
      await markRow(supabase, row.order_id, {
        text_chunks_sent: index + 1,
        text_message_ids: textIds,
        lease_until: null,
        updated_at: nowIso()
      });
    }

    let mediaIds = Array.isArray(row.media_message_ids) ? [...row.media_message_ids] : [];
    for (let index = Number(row.media_batches_sent) || 0; index < plan.mediaBatches.length; index += 1) {
      const batch = plan.mediaBatches[index];
      let result: any;

      if (batch.length === 1) {
        result = await callTelegramMethod('sendPhoto', {
          chat_id: config.chatId,
          photo: batch[0].url,
          caption: batch[0].caption,
          parse_mode: 'HTML',
          disable_notification: true,
          protect_content: true
        }, config, fetchImpl);
      } else {
        result = await callTelegramMethod('sendMediaGroup', {
          chat_id: config.chatId,
          media: batch.map((photo) => ({
            type: 'photo',
            media: photo.url,
            ...(photo.caption ? { caption: photo.caption } : {})
          })),
          parse_mode: 'HTML',
          disable_notification: true,
          protect_content: true
        }, config, fetchImpl);
      }
      deliveryAccepted = true;

      mediaIds.push(...extractMessageIds(result));
      await markRow(supabase, row.order_id, {
        media_batches_sent: index + 1,
        media_message_ids: mediaIds,
        lease_until: null,
        updated_at: nowIso()
      });
    }

    await markRow(supabase, row.order_id, {
      status: 'sent',
      stage: 'done',
      lease_until: null,
      next_attempt_at: nowIso(),
      sent_at: nowIso(),
      updated_at: nowIso()
    });
    return 'sent';
  } catch (error) {
    const telegramError = error instanceof TelegramApiError ? error : null;
    const isUncertain = !!telegramError?.ambiguous || deliveryAccepted;
    const isPermanent = !isUncertain
      && !!telegramError
      && telegramError.status >= 400
      && telegramError.status < 500
      && telegramError.status !== 429;
    const errorCode = isUncertain
      ? 'DELIVERY_OUTCOME_UNKNOWN'
      : telegramError ? `HTTP_${telegramError.status}` : 'PROCESSING_ERROR';

    // Uncertain and failed_permanent rows are excluded from the claim RPC and
    // require manual reconciliation. Only pre-delivery failures are retried.
    const status = isUncertain ? 'uncertain' : isPermanent ? 'failed_permanent' : 'failed';
    const retryAt = new Date(clock().getTime() + backoffSeconds(Number(row.attempts) || 1, telegramError?.retryAfter) * 1000);

    try {
      await markRow(supabase, row.order_id, {
        status,
        lease_until: null,
        next_attempt_at: retryAt.toISOString(),
        last_error_code: errorCode,
        last_error_message_redacted: redactedTelegramError(error),
        last_error_at: nowIso(),
        updated_at: nowIso()
      });
    } catch {
      // If even this update fails, the lease expires and reconciliation marks
      // the row uncertain. Expired leases are never reclaimed for automatic send.
    }

    if (isUncertain) return 'uncertain';
    return isPermanent ? 'permanent' : 'failed';
  }
}

export async function processTelegramOutbox(options: {
  supabase: SupabaseLike | null;
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  clock?: Clock;
  limit?: number;
  leaseSeconds?: number;
}): Promise<ProcessResult> {
  const config = readTelegramConfig(options.env);
  const result: ProcessResult = {
    disabled: !config.enabled,
    claimed: 0,
    sent: 0,
    failed: 0,
    permanent: 0,
    uncertain: 0
  };

  if (!config.enabled) return result;

  const supabase = requireSupabase(options.supabase);
  const fetchImpl = options.fetchImpl || fetch;
  const clock = options.clock || (() => new Date());

  // Expired leases may mean Telegram already accepted a message. Reconcile them
  // to "uncertain" instead of allowing the claim RPC to retry them.
  const { error: reconcileError } = await supabase.rpc('reconcile_expired_telegram_notifications', {});
  if (reconcileError) throw new Error('Telegram outbox reconciliation failed');

  const { data, error } = await supabase.rpc('claim_telegram_notifications', {
    p_limit: options.limit ?? 5,
    p_lease_seconds: options.leaseSeconds ?? 120
  });

  if (error) throw new Error('Telegram outbox claim failed');

  const rows = Array.isArray(data) ? data as TelegramOutboxRow[] : [];
  result.claimed = rows.length;

  for (const row of rows) {
    const outcome = await processRow({ row, supabase, config, fetchImpl, clock });
    if (outcome === 'sent') result.sent += 1;
    else if (outcome === 'uncertain') result.uncertain += 1;
    else if (outcome === 'permanent') result.permanent += 1;
    else result.failed += 1;
  }

  return result;
}
