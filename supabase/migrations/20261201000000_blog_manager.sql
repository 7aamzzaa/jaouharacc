-- Desktop-only Blog Manager.
-- This migration is additive. It intentionally does not import any legacy
-- article content and does not delete any existing rows.

create extension if not exists pgcrypto;

create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  status text not null default 'draft'
    check (status in ('draft', 'published')),
  category_key text not null default 'journal'
    check (category_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  cover_image_url text,
  cover_image_path text,
  author text not null default 'ccjaouhara Atelier',
  version integer not null default 1 check (version > 0),
  published_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint blog_posts_slug_format
    check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  constraint blog_posts_published_at_required
    check (status <> 'published' or published_at is not null)
);

create table if not exists public.blog_post_translations (
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  locale text not null check (locale in ('en', 'fr', 'ar')),
  title text not null default '',
  excerpt text not null default '',
  content_html text not null default '',
  category_label text not null default '',
  tags text[] not null default '{}',
  seo_title text,
  meta_description text,
  cover_alt text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, locale)
);

-- Legacy URLs must never be reused. Keeping these slugs reserved guarantees
-- that an old article URL can never silently start showing unrelated content.
create table if not exists public.blog_reserved_slugs (
  slug text primary key,
  reason text not null default 'Retired legacy blog URL',
  retired_at timestamptz not null default now()
);

insert into public.blog_reserved_slugs (slug, reason) values
  ('2026-jewelry-trends', 'Retired legacy blog URL'),
  ('sustainable-luxury-jewelry', 'Retired legacy blog URL'),
  ('how-to-layer-necklaces', 'Retired legacy blog URL'),
  ('jewelry-gift-guide', 'Retired legacy blog URL'),
  ('birthstone-jewelry-guide', 'Retired legacy blog URL'),
  ('clean-store-gold-jewelry', 'Retired legacy blog URL'),
  ('jewelry-care-mistakes', 'Retired legacy blog URL'),
  ('desk-to-dinner-jewelry', 'Retired legacy blog URL'),
  ('power-of-statement-earrings', 'Retired legacy blog URL'),
  ('sahara-collection-launch', 'Retired legacy blog URL'),
  ('behind-design-moroccan-heritage', 'Retired legacy blog URL'),
  ('top-trends-in-womens-accessories', 'Retired legacy blog URL'),
  ('mixing-metals-guide', 'Retired legacy blog URL')
on conflict (slug) do nothing;

create index if not exists blog_posts_public_idx
  on public.blog_posts (published_at desc)
  where status = 'published' and deleted_at is null;

create index if not exists blog_posts_admin_idx
  on public.blog_posts (updated_at desc)
  where deleted_at is null;

create index if not exists blog_post_translations_locale_idx
  on public.blog_post_translations (locale);

create or replace function public.set_blog_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists blog_posts_set_updated_at on public.blog_posts;
create trigger blog_posts_set_updated_at
before update on public.blog_posts
for each row execute function public.set_blog_updated_at();

drop trigger if exists blog_post_translations_set_updated_at on public.blog_post_translations;
create trigger blog_post_translations_set_updated_at
before update on public.blog_post_translations
for each row execute function public.set_blog_updated_at();

-- Atomic create/update with translations. The server calls this with the
-- service role. A failure while inserting translations rolls back the post row
-- and its version increment.
create or replace function public.save_blog_post(
  p_id uuid,
  p_slug text,
  p_status text,
  p_category_key text,
  p_cover_image_url text,
  p_cover_image_path text,
  p_author text,
  p_published_at timestamptz,
  p_translations jsonb,
  p_expected_version integer
)
returns public.blog_posts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_post public.blog_posts;
begin
  if p_status not in ('draft', 'published') then
    raise exception 'invalid_status';
  end if;
  if p_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'invalid_slug';
  end if;
  if exists (select 1 from public.blog_reserved_slugs where slug = p_slug) then
    raise exception 'reserved_slug';
  end if;

  if p_id is null then
    insert into public.blog_posts (
      slug, status, category_key, cover_image_url, cover_image_path,
      author, published_at
    ) values (
      p_slug, p_status, p_category_key, p_cover_image_url, p_cover_image_path,
      coalesce(nullif(p_author, ''), 'ccjaouhara Atelier'), p_published_at
    )
    returning * into v_post;
  else
    update public.blog_posts
      set slug = p_slug,
          status = p_status,
          category_key = p_category_key,
          cover_image_url = p_cover_image_url,
          cover_image_path = p_cover_image_path,
          author = coalesce(nullif(p_author, ''), 'ccjaouhara Atelier'),
          published_at = p_published_at,
          updated_at = now(),
          version = version + 1
      where id = p_id
        and version = p_expected_version
        and deleted_at is null
      returning * into v_post;

    if v_post.id is null then
      raise exception 'version_conflict';
    end if;
  end if;

  delete from public.blog_post_translations where post_id = v_post.id;

  insert into public.blog_post_translations (
    post_id, locale, title, excerpt, content_html, category_label,
    tags, seo_title, meta_description, cover_alt
  )
  select
    v_post.id,
    x.locale,
    coalesce(x.title, ''),
    coalesce(x.excerpt, ''),
    coalesce(x."contentHtml", ''),
    coalesce(x."categoryLabel", ''),
    coalesce(x.tags, '{}'::text[]),
    x."seoTitle",
    x."metaDescription",
    x."coverAlt"
  from jsonb_to_recordset(coalesce(p_translations, '[]'::jsonb)) as x(
    locale text,
    title text,
    excerpt text,
    "contentHtml" text,
    "categoryLabel" text,
    tags text[],
    "seoTitle" text,
    "metaDescription" text,
    "coverAlt" text
  )
  where x.locale in ('en', 'fr', 'ar');

  return v_post;
end;
$$;

alter table public.blog_posts enable row level security;
alter table public.blog_post_translations enable row level security;
alter table public.blog_reserved_slugs enable row level security;

revoke all on public.blog_posts from anon, authenticated;
revoke all on public.blog_post_translations from anon, authenticated;
revoke all on public.blog_reserved_slugs from anon, authenticated;

revoke all on function public.save_blog_post(
  uuid, text, text, text, text, text, text, timestamptz, jsonb, integer
) from public, anon, authenticated;
grant execute on function public.save_blog_post(
  uuid, text, text, text, text, text, text, timestamptz, jsonb, integer
) to service_role;

comment on table public.blog_posts is
  'Desktop Blog Manager posts. New blog starts empty; legacy content is intentionally not imported.';
comment on table public.blog_reserved_slugs is
  'Legacy slugs permanently retired; these URLs must return HTTP 404.';
