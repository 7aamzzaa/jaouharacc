-- ============================================================================
-- CCJAOUHARA - three new jewelry sets (CCJ-SET-005..007)
--
-- PREPARATION ONLY. Review before running in the Supabase SQL Editor.
-- This script inserts exactly three NEW product rows. It does not update,
-- delete, or rename any existing product. It never changes prices or stock of
-- existing rows. All three are priced at 219.00 MAD, category "jewelry_sets",
-- stock 0, inventory_policy "availability_to_confirm", and have no variants.
--
-- Source of truth for the metadata in this file:
--   scripts/jewelry-sets-005-007.json
-- That companion file also contains the four image-specific alt texts per
-- product and the localized EN/AR product copy.
--
-- The image folders must already be published at:
--   public/images/products/jewelry_sets/CCJ-SET-005/01-white.webp ... etc.
-- The script fails safely before inserting anything if:
--   * the variants/inventory_policy columns are missing;
--   * any of the three IDs already exists;
--   * any of the three slugs already exists.
-- ============================================================================

begin;

do $preflight$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'products'
      and column_name = 'variants'
  ) then
    raise exception 'public.products.variants is missing; apply 20261127000000_product_variants_availability_to_confirm.sql first';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'products'
      and column_name = 'inventory_policy'
  ) then
    raise exception 'public.products.inventory_policy is missing; apply 20261127000000_product_variants_availability_to_confirm.sql first';
  end if;
end
$preflight$;

do $insert$
declare
  v_existing_ids text[];
  v_existing_slugs text[];
begin
  select array_agg(id order by id)
  into v_existing_ids
  from public.products
  where id = any (ARRAY['CCJ-SET-005', 'CCJ-SET-006', 'CCJ-SET-007']::text[]);

  if v_existing_ids is not null then
    raise exception 'Refusing to insert: product ID(s) already exist: %',
      array_to_string(v_existing_ids, ', ');
  end if;

  select array_agg(slug order by slug)
  into v_existing_slugs
  from public.products
  where slug = any (ARRAY['parure-doree-femme-maille-cubaine-collier-bracelet-bague-boucles', 'parure-doree-femme-motif-grec-collier-cercle-bracelet-bague-boucles', 'parure-doree-femme-filigrane-floral-collier-goutte-bracelet-bague-boucles']::text[]);

  if v_existing_slugs is not null then
    raise exception 'Refusing to insert: slug(s) already exist: %',
      array_to_string(v_existing_slugs, ', ');
  end if;

  insert into public.products (
    id,
    name,
    description,
    price,
    images,
    stock,
    category,
    material,
    color,
    rating,
    reviews,
    "seoTitle",
    "metaDescription",
    slug,
    "imageAltText",
    tags,
    "primaryKeyword",
    "secondaryKeywords",
    variants,
    inventory_policy
  ) values
  (
    'CCJ-SET-005',
    'Parure Dorée Femme Maille Cubaine — Collier, Bracelet, Bague et Boucles',
    'Cette parure femme en acier inoxydable réunit un collier à maille cubaine épaisse, un bracelet coordonné, une bague et une paire de boucles d''oreilles assorties. Les maillons plats et polis de la maille cubaine donnent à l''ensemble une présence graphique et lumineuse. La finition d''inspiration dorée souligne chaque contour. Les quatre pièces peuvent se porter ensemble pour une allure coordonnée ou séparément au quotidien. Résistante à l''eau, la parure accompagne facilement une routine active. Livraison gratuite partout au Maroc.',
    219.00,
    ARRAY['/images/products/jewelry_sets/CCJ-SET-005/01-white.webp', '/images/products/jewelry_sets/CCJ-SET-005/02-luxury.webp', '/images/products/jewelry_sets/CCJ-SET-005/03-detail.webp', '/images/products/jewelry_sets/CCJ-SET-005/04-emerald.webp']::text[],
    0,
    'jewelry_sets',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Maille Cubaine Femme | CCJAOUHARA',
    'Découvrez la parure maille cubaine dorée femme : collier, bracelet, bague et boucles en acier inoxydable résistant à l''eau. Livraison gratuite au Maroc.',
    'parure-doree-femme-maille-cubaine-collier-bracelet-bague-boucles',
    'Parure maille cubaine dorée femme avec collier, bracelet, bague et boucles assorties sur fond blanc',
    ARRAY['CCJ-SET-005', 'parure femme', 'maille cubaine', 'collier bracelet bague boucles', 'acier inoxydable', 'finition dorée']::text[],
    'parure maille cubaine femme',
    ARRAY['collier maille cubaine femme', 'bracelet maille cubaine', 'bague maille cubaine', 'boucles assorties maille cubaine', 'parure cubaine acier inoxydable']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-SET-006',
    'Parure Dorée Femme Motif Grec — Collier Cercle, Bracelet, Bague et Boucles',
    'Cette parure femme en acier inoxydable s''inspire des motifs grecs pour créer un ensemble graphique et raffiné. Elle comprend un collier à chaîne torsadée avec un pendentif circulaire ajouré, entouré de petits éclats transparents, un bracelet large au décor géométrique, une bague et une paire de boucles assorties. Les lignes répétées du motif grec structurent chaque pièce avec élégance. La finition d''inspiration dorée accentue les reliefs et les ouvertures. La parure résiste à l''eau et peut se porter en ensemble ou séparément. Livraison gratuite partout au Maroc.',
    219.00,
    ARRAY['/images/products/jewelry_sets/CCJ-SET-006/01-white.webp', '/images/products/jewelry_sets/CCJ-SET-006/02-luxury.webp', '/images/products/jewelry_sets/CCJ-SET-006/03-detail.webp', '/images/products/jewelry_sets/CCJ-SET-006/04-emerald.webp']::text[],
    0,
    'jewelry_sets',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Motif Grec Femme | CCJAOUHARA',
    'Découvrez la parure motif grec dorée femme : collier cercle ajouré, bracelet, bague et boucles en acier inoxydable. Livraison gratuite au Maroc.',
    'parure-doree-femme-motif-grec-collier-cercle-bracelet-bague-boucles',
    'Parure motif grec dorée femme avec collier cercle ajouré, bracelet, bague et boucles sur fond blanc',
    ARRAY['CCJ-SET-006', 'parure femme', 'motif grec', 'collier cercle ajouré', 'acier inoxydable', 'finition dorée']::text[],
    'parure motif grec femme',
    ARRAY['collier cercle motif grec', 'bracelet grec ajouré', 'bague motif grec femme', 'boucles grecques assorties', 'parure géométrique acier inoxydable']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-SET-007',
    'Parure Dorée Femme Filigrane Floral — Collier Goutte, Bracelet, Bague et Boucles',
    'Cette parure femme en acier inoxydable célèbre le filigrane floral à travers quatre pièces coordonnées. Le collier à chaîne torsadée porte un grand pendentif en forme de goutte, travaillé en ajouré avec des volutes fleuries. Un bracelet jonc large, une bague et une paire de boucles goutte reprennent le même esprit décoratif. Les motifs ouverts laissent passer la lumière et créent un jeu de reliefs délicat. La finition d''inspiration dorée met en valeur le dessin. La parure résiste à l''eau et se porte en ensemble ou séparément. Livraison gratuite partout au Maroc.',
    219.00,
    ARRAY['/images/products/jewelry_sets/CCJ-SET-007/01-white.webp', '/images/products/jewelry_sets/CCJ-SET-007/02-luxury.webp', '/images/products/jewelry_sets/CCJ-SET-007/03-detail.webp', '/images/products/jewelry_sets/CCJ-SET-007/04-emerald.webp']::text[],
    0,
    'jewelry_sets',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Filigrane Floral Femme | CCJAOUHARA',
    'Découvrez la parure filigrane floral dorée femme : collier goutte ajouré, bracelet, bague et boucles en acier inoxydable. Livraison gratuite au Maroc.',
    'parure-doree-femme-filigrane-floral-collier-goutte-bracelet-bague-boucles',
    'Parure filigrane floral dorée femme avec collier goutte, bracelet, bague et boucles sur fond blanc',
    ARRAY['CCJ-SET-007', 'parure femme', 'filigrane floral', 'collier goutte', 'acier inoxydable', 'finition dorée']::text[],
    'parure filigrane floral femme',
    ARRAY['collier goutte filigrane', 'bracelet jonc floral', 'bague filigrane femme', 'boucles goutte assorties', 'parure florale acier inoxydable']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  );

  if (select count(*) from public.products where id = any (ARRAY['CCJ-SET-005', 'CCJ-SET-006', 'CCJ-SET-007']::text[])) <> 3 then
    raise exception 'Expected exactly 3 inserted product rows, found %',
      (select count(*) from public.products where id = any (ARRAY['CCJ-SET-005', 'CCJ-SET-006', 'CCJ-SET-007']::text[]));
  end if;
end
$insert$;

commit;

select
  id,
  name,
  slug,
  price,
  stock,
  category,
  inventory_policy
from public.products
where id = any (ARRAY['CCJ-SET-005', 'CCJ-SET-006', 'CCJ-SET-007']::text[])
order by id;
