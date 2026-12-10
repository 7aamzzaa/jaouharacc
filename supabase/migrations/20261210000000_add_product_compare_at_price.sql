-- Optional, admin-editable reference price for the storefront.
-- NULL means "no verified former price": existing products are intentionally
-- left untouched and no price is inferred or backfilled.
alter table public.products
  add column if not exists "compareAtPrice" numeric(10,2);

alter table public.products
  drop constraint if exists products_compare_at_price_positive_check;

alter table public.products
  add constraint products_compare_at_price_positive_check
  check ("compareAtPrice" is null or "compareAtPrice" > 0);

comment on column public.products."compareAtPrice" is
  'Optional verified former/reference selling price in MAD. NULL means no crossed-out price. Display only when greater than price.';
