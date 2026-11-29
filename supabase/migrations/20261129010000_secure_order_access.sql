-- ============================================================================
-- Secure customer order access codes.
--
-- NOT APPLIED as part of this implementation. Apply only with explicit owner
-- approval. Rollout order: apply this migration FIRST, then deploy the server
-- code that calls create_order_with_stock(..., p_access_token_hash). There is
-- deliberately no token-less fallback in application code.
--
-- Compatibility:
--   * existing (test) orders keep NULL access_token_hash and remain visible to
--     admins, but they cannot be looked up publicly until they are deleted or
--     a separate owner-approved recovery process assigns new codes;
--   * the legacy 18-argument RPC is left intact for rollback, while the app
--     uses the new 19-argument overload;
--   * after all legacy orders are removed, the column can be made NOT NULL in
--     a later reviewed migration.
-- ============================================================================

alter table public.orders
  add column if not exists access_token_hash text;

create unique index if not exists orders_access_token_hash_unique_idx
  on public.orders (access_token_hash)
  where access_token_hash is not null;

comment on column public.orders.access_token_hash is
  'SHA-256 digest of the one-time customer order access code; plaintext is never stored';

-- New overload: same atomic stock/order RPC plus a required token digest.
create or replace function public.create_order_with_stock(
  p_id text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_customer_country text,
  p_customer_city text,
  p_customer_street text,
  p_customer_apartment text,
  p_payment_method text,
  p_order_notes text,
  p_items jsonb,
  p_subtotal numeric(10,2),
  p_shipping_cost numeric(10,2),
  p_discount_amount numeric(10,2),
  p_discount_code text,
  p_total numeric(10,2),
  p_idempotency_key text,
  p_status text,
  p_access_token_hash text
)
returns public.orders
language plpgsql
as $$
declare
  item              jsonb;
  v_product_id      text;
  v_variant_id      text;
  v_qty             integer;
  v_stock           integer;
  v_inventory_policy text;
  v_variants        jsonb;
  v_price           numeric(10,2);
  v_order           public.orders;
begin
  if p_access_token_hash is null
     or p_access_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid order access token hash'
      using errcode = 'CC400';
  end if;

  begin
    -- Idempotency fast check: reuse the existing order, decrement nothing.
    if p_idempotency_key is not null then
      select * into v_order
      from public.orders
      where idempotency_key = p_idempotency_key;

      if found then
        return v_order;
      end if;
    end if;

    -- Serialize per product. Tracked products validate/decrement stock;
    -- availability-confirmation requests reserve nothing and are allowed at
    -- stock 0 because no availability has been promised yet.
    for item in
      select value
      from jsonb_array_elements(p_items)
    loop
      v_product_id := item->>'product_id';
      v_variant_id := item->>'variant_id';
      v_qty        := (item->>'quantity')::integer;

      -- Documented anti-abuse limit, not an inventory quantity.
      if v_product_id is null or v_qty is null or v_qty < 1 or v_qty > 99 then
        raise exception 'Invalid item payload'
          using errcode = 'CC400';
      end if;

      select stock, inventory_policy, variants, price
      into v_stock, v_inventory_policy, v_variants, v_price
      from public.products
      where id = v_product_id
      for update;

      if not found then
        raise exception 'Product not found: %', v_product_id
          using errcode = 'CC404';
      end if;

      if v_inventory_policy not in ('tracked', 'availability_to_confirm') then
        raise exception 'Invalid inventory policy for product %', v_product_id
          using errcode = 'CC400';
      end if;

      -- Price and policy are taken from the product row, never from the client.
      if (item->>'price')::numeric is distinct from v_price then
        raise exception 'Price mismatch for product %', v_product_id
          using errcode = 'CC400';
      end if;

      if coalesce((item->>'availability_to_confirm')::boolean, false)
         is distinct from (v_inventory_policy = 'availability_to_confirm') then
        raise exception 'Inventory policy mismatch for product %', v_product_id
          using errcode = 'CC400';
      end if;

      if v_product_id = 'CCJ-NEC-CYGNE'
         and (v_price is distinct from 79
              or v_inventory_policy is distinct from 'availability_to_confirm') then
        raise exception 'Invalid configuration for CCJ-NEC-CYGNE'
          using errcode = 'CC400';
      end if;

      if jsonb_array_length(coalesce(v_variants, '[]'::jsonb)) > 0 then
        if v_variant_id is null or not exists (
          select 1
          from jsonb_array_elements(v_variants) as elem
          where elem.value->>'id' = v_variant_id
        ) then
          raise exception 'Invalid variant for product %', v_product_id
            using errcode = 'CC400';
        end if;
      end if;

      if v_inventory_policy = 'tracked' then
        if v_stock < v_qty then
          raise exception 'Insufficient stock for product %', v_product_id
            using errcode = 'CC409';
        end if;

        update public.products
        set stock = stock - v_qty
        where id = v_product_id;
      end if;
    end loop;

    -- Insert the order only after every stock check/decrement succeeded.
    insert into public.orders (
      id,
      customer_name,
      customer_phone,
      customer_email,
      customer_country,
      customer_city,
      customer_street,
      customer_apartment,
      payment_method,
      order_notes,
      items,
      subtotal,
      shipping_cost,
      discount_amount,
      discount_code,
      total,
      idempotency_key,
      status,
      access_token_hash
    ) values (
      p_id,
      p_customer_name,
      p_customer_phone,
      p_customer_email,
      p_customer_country,
      p_customer_city,
      p_customer_street,
      p_customer_apartment,
      p_payment_method,
      p_order_notes,
      p_items,
      p_subtotal,
      p_shipping_cost,
      p_discount_amount,
      p_discount_code,
      p_total,
      p_idempotency_key,
      coalesce(p_status, 'pending'),
      p_access_token_hash
    );

    select * into v_order
    from public.orders
    where id = p_id;

    return v_order;

  exception when unique_violation then
    select * into v_order
    from public.orders
    where idempotency_key = p_idempotency_key;

    if found then
      return v_order;
    end if;

    raise;
  end;
end;
$$;

-- The client-facing role has no direct RPC access; only the server's service
-- role may call the token-aware overload.
revoke execute on function public.create_order_with_stock(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, numeric, numeric, numeric, text, numeric, text, text, text
) from public, anon, authenticated;

grant execute on function public.create_order_with_stock(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, numeric, numeric, numeric, text, numeric, text, text, text
) to service_role;
