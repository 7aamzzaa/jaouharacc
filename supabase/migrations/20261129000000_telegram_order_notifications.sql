-- ============================================================================
-- Telegram order notification outbox (Phase 1).
--
-- NOT APPLIED as part of this implementation. Apply only after explicit owner
-- approval and after TELEGRAM_NOTIFICATIONS_ENABLED is configured server-side.
--
-- This migration is additive:
--   * existing orders, products, inventory and admin records are untouched;
--   * one outbox row per order_id, enforced by the primary key;
--   * delivery stages, attempts, leases and retry timestamps are persisted so
--     Vercel function restarts cannot lose or duplicate notification work;
--   * anon/authenticated roles have no access; only service_role may use it.
-- ============================================================================

create table if not exists public.telegram_order_notifications (
  order_id                      text primary key
                                references public.orders(id) on delete cascade,
  chat_id                       text not null,
  status                        text not null default 'pending'
                                check (status in (
                                  'pending',
                                  'sending',
                                  'sent',
                                  'failed',
                                  'failed_permanent',
                                  'uncertain'
                                )),
  stage                         text not null default 'text'
                                check (stage in ('text', 'media', 'done')),
  attempts                      integer not null default 0 check (attempts >= 0),
  next_attempt_at               timestamptz not null default now(),
  lease_until                   timestamptz,
  order_status_snapshot         text not null,
  text_chunks_sent              integer not null default 0 check (text_chunks_sent >= 0),
  media_batches_sent            integer not null default 0 check (media_batches_sent >= 0),
  text_message_ids              bigint[] not null default '{}'::bigint[],
  media_message_ids             bigint[] not null default '{}'::bigint[],
  image_urls                    jsonb not null default '[]'::jsonb,
  last_error_code               text,
  last_error_message_redacted   text,
  last_error_at                 timestamptz,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  sent_at                       timestamptz
);

create index if not exists telegram_notifications_claim_idx
  on public.telegram_order_notifications (status, next_attempt_at, created_at);

create index if not exists telegram_notifications_lease_idx
  on public.telegram_order_notifications (lease_until)
  where lease_until is not null;

alter table public.telegram_order_notifications enable row level security;

revoke all on table public.telegram_order_notifications from public, anon, authenticated;
grant select, insert, update, delete on table public.telegram_order_notifications to service_role;

-- Atomically claim up to p_limit rows without blocking concurrent workers.
-- Only rows whose delivery is known not to have started are claimable. Telegram
-- has no idempotency key, so an expired "sending" lease is never auto-resent;
-- it is reconciled to "uncertain" by reconcile_expired_telegram_notifications().
create or replace function public.claim_telegram_notifications(
  p_limit integer default 5,
  p_lease_seconds integer default 120
)
returns setof public.telegram_order_notifications
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'p_limit must be between 1 and 50' using errcode = 'CC400';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 10 or p_lease_seconds > 600 then
    raise exception 'p_lease_seconds must be between 10 and 600' using errcode = 'CC400';
  end if;

  return query
    with picked as (
      select n.order_id
      from public.telegram_order_notifications n
      where n.status in ('pending', 'failed')
        and n.next_attempt_at <= now()
      order by n.created_at, n.order_id
      for update skip locked
      limit p_limit
    )
    update public.telegram_order_notifications n
    set status = 'sending',
        lease_until = now() + (p_lease_seconds || ' seconds')::interval,
        attempts = n.attempts + 1,
        updated_at = now()
    from picked
    where n.order_id = picked.order_id
    returning n.*;
end;
$$;

revoke all on function public.claim_telegram_notifications(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_telegram_notifications(integer, integer) to service_role;

-- Safe reconciliation for workers that died after taking a lease. An expired
-- lease means Telegram may already have accepted the message, so the row becomes
-- "uncertain" and must be reviewed manually. It is never retried automatically.
create or replace function public.reconcile_expired_telegram_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.telegram_order_notifications
  set status = 'uncertain',
      lease_until = null,
      next_attempt_at = now(),
      last_error_code = 'LEASE_EXPIRED',
      last_error_message_redacted = 'Delivery outcome unknown after expired lease; manual reconciliation required',
      last_error_at = now(),
      updated_at = now()
  where status = 'sending'
    and lease_until is not null
    and lease_until < now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.reconcile_expired_telegram_notifications() from public, anon, authenticated;
grant execute on function public.reconcile_expired_telegram_notifications() to service_role;

-- Enqueue helper: never duplicates an order and never overwrites delivery state.
create or replace function public.enqueue_telegram_notification(
  p_order_id text,
  p_chat_id text,
  p_order_status_snapshot text,
  p_image_urls jsonb
)
returns public.telegram_order_notifications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.telegram_order_notifications;
begin
  insert into public.telegram_order_notifications (
    order_id,
    chat_id,
    status,
    stage,
    order_status_snapshot,
    image_urls
  ) values (
    p_order_id,
    p_chat_id,
    'pending',
    'text',
    p_order_status_snapshot,
    coalesce(p_image_urls, '[]'::jsonb)
  )
  on conflict (order_id) do nothing;

  select * into v_row
  from public.telegram_order_notifications
  where order_id = p_order_id;

  return v_row;
end;
$$;

revoke all on function public.enqueue_telegram_notification(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_telegram_notification(text, text, text, jsonb) to service_role;
