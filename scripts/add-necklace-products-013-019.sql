-- ============================================================================
-- CCJAOUHARA - seven new necklace sets (CCJ-NEC-013..019)
--
-- PREPARATION ONLY. Review before running in the Supabase SQL Editor.
-- This script inserts exactly seven NEW product rows. It does not update,
-- delete, or rename any existing product. It never changes prices or stock of
-- existing rows. All seven are priced at 149.00 MAD, category "necklaces",
-- stock 0, inventory_policy "availability_to_confirm", and have no variants.
--
-- Source of truth for the metadata in this file:
--   scripts/necklace-products-013-019.json
-- That companion file also contains the four image-specific alt texts per
-- product, the localized EN/AR product copy, and the SEO validation data.
--
-- The image folders must already be published at:
--   public/images/products/necklaces/CCJ-NEC-013/01-white.webp ... etc.
-- The script fails safely before inserting anything if:
--   * the variants/inventory_policy columns are missing;
--   * any of the seven IDs already exists;
--   * any of the seven slugs already exists.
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
  where id = any (ARRAY['CCJ-NEC-013', 'CCJ-NEC-014', 'CCJ-NEC-015', 'CCJ-NEC-016', 'CCJ-NEC-017', 'CCJ-NEC-018', 'CCJ-NEC-019']::text[]);

  if v_existing_ids is not null then
    raise exception 'Refusing to insert: product ID(s) already exist: %',
      array_to_string(v_existing_ids, ', ');
  end if;

  select array_agg(slug order by slug)
  into v_existing_slugs
  from public.products
  where slug = any (ARRAY['parure-doree-femme-infini-pave-boucles-assorties', 'parure-doree-maillon-ovale-pave-boucles-assorties', 'parure-doree-pendentif-ovale-pave-creoles-assorties', 'parure-doree-pendentif-carre-baguette-boucles-assorties', 'parure-doree-fleur-gravee-boucles-assorties', 'parure-doree-main-de-fatma-khamsa-ajouree-boucles', 'parure-doree-pendentif-cercle-perle-boucles-assorties']::text[]);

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
    'CCJ-NEC-013',
    'Parure Dorée Femme Pendentif Infini Pavé et Boucles Assorties',
    'Cette parure femme associe un collier à chaîne fine et un pendentif en forme d''infini, entièrement serti de petits éclats transparents, à une paire de boucles d''oreilles assorties reprenant le même motif. La finition d''inspiration dorée illumine l''ensemble et souligne la délicatesse du dessin. La parure est réalisée en acier inoxydable et résiste à l''eau au quotidien. Elle se porte facilement avec une tenue simple comme avec une toilette de soirée. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-013/01-white.webp', '/images/products/necklaces/CCJ-NEC-013/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-013/03-detail.webp', '/images/products/necklaces/CCJ-NEC-013/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Infini Pavé et Boucles | CCJAOUHARA',
    'Découvrez la parure infini dorée femme : collier à pendentif pavé et boucles assorties en acier inoxydable résistant à l''eau. Livraison gratuite au Maroc.',
    'parure-doree-femme-infini-pave-boucles-assorties',
    'Parure infini dorée femme avec collier à pendentif pavé et boucles assorties sur fond blanc',
    ARRAY['CCJ-NEC-013', 'parure femme', 'collier infini', 'boucles assorties', 'acier inoxydable', 'finition dorée']::text[],
    'parure infini dorée femme',
    ARRAY['parure femme infini', 'collier infini pavé', 'boucles d''oreilles assorties', 'parure acier inoxydable', 'bijou doré femme', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-NEC-014',
    'Parure Dorée Femme Maillon Ovale Pavé et Boucles Assorties',
    'Cette parure femme réunit un collier à chaîne fine et un pendentif en forme de maillon ovale, animé de barres verticales polies et de courbes serties de petits éclats transparents. Les boucles d''oreilles assorties reprennent le même dessin pour une allure coordonnée. Le collier et les boucles peuvent se porter ensemble ou séparément. La finition d''inspiration dorée apporte un éclat chaleureux, tandis que l''acier inoxydable et sa résistance à l''eau accompagnent le bijou au quotidien. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-014/01-white.webp', '/images/products/necklaces/CCJ-NEC-014/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-014/03-detail.webp', '/images/products/necklaces/CCJ-NEC-014/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Maillon Ovale Pavé | CCJAOUHARA',
    'Découvrez la parure maillon ovale dorée femme : collier à pendentif pavé et boucles assorties en acier inoxydable. Livraison gratuite au Maroc.',
    'parure-doree-maillon-ovale-pave-boucles-assorties',
    'Parure maillon ovale dorée femme avec collier à pendentif pavé et boucles assorties sur fond blanc',
    ARRAY['CCJ-NEC-014', 'parure femme', 'collier maillon ovale', 'boucles assorties', 'acier inoxydable', 'finition dorée']::text[],
    'parure maillon ovale dorée',
    ARRAY['parure femme maillon ovale', 'collier maillon ovale pavé', 'boucles assorties femme', 'parure acier inoxydable', 'bijou femme doré', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-NEC-015',
    'Parure Dorée Femme Pendentif Ovale Pavé et Créoles Assorties',
    'Cette parure femme se distingue par un pendentif ovale allongé, densément couvert de petits éclats transparents qui captent la lumière. Le collier à chaîne fine est accompagné d''une paire de créoles assorties, également ornées de détails scintillants. Le collier et les créoles peuvent se porter ensemble ou séparément. La finition d''inspiration dorée sublime la forme généreuse du pendentif, tandis que l''acier inoxydable et sa résistance à l''eau en font un bijou facile à porter. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-015/01-white.webp', '/images/products/necklaces/CCJ-NEC-015/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-015/03-detail.webp', '/images/products/necklaces/CCJ-NEC-015/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Pendentif Ovale & Créoles | CCJAOUHARA',
    'Découvrez la parure dorée pendentif ovale avec créoles assorties en acier inoxydable résistant à l''eau. Livraison gratuite au Maroc.',
    'parure-doree-pendentif-ovale-pave-creoles-assorties',
    'Parure dorée pendentif ovale avec collier à pendentif pavé et créoles assorties sur fond blanc',
    ARRAY['CCJ-NEC-015', 'parure femme', 'collier pendentif ovale', 'créoles assorties', 'acier inoxydable', 'finition dorée']::text[],
    'parure dorée pendentif ovale',
    ARRAY['parure pendentif ovale', 'collier ovale pavé', 'créoles assorties femme', 'parure acier inoxydable', 'bijou femme doré', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-NEC-016',
    'Parure Dorée Femme Pendentif Carré Baguette et Boucles Assorties',
    'Cette parure femme associe un collier à chaîne fine et un pendentif carré aux angles adoucis, orné au centre de pierres de style baguette et entouré de petits éclats ronds. Les boucles d''oreilles assorties reprennent la même forme carrée pour un ensemble parfaitement coordonné. Le collier et les boucles peuvent se porter ensemble ou séparément. La finition d''inspiration dorée met en valeur le dessin géométrique, et l''acier inoxydable résiste à l''eau au quotidien. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-016/01-white.webp', '/images/products/necklaces/CCJ-NEC-016/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-016/03-detail.webp', '/images/products/necklaces/CCJ-NEC-016/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Carrée Baguette | CCJAOUHARA',
    'Découvrez la parure dorée pendentif carré baguette avec boucles assorties en acier inoxydable. Livraison gratuite au Maroc.',
    'parure-doree-pendentif-carre-baguette-boucles-assorties',
    'Parure dorée pendentif carré baguette avec boucles assorties sur fond blanc',
    ARRAY['CCJ-NEC-016', 'parure femme', 'collier pendentif carré', 'boucles assorties', 'acier inoxydable', 'finition dorée']::text[],
    'parure dorée pendentif carré',
    ARRAY['parure pendentif carré', 'collier carré baguette', 'boucles carrées assorties', 'parure acier inoxydable', 'bijou femme doré', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-NEC-017',
    'Parure Dorée Femme Fleur Gravée et Boucles Assorties',
    'Cette parure femme met en scène un pendentif en forme de fleur à quatre pétales, rehaussé de motifs gravés et d''un petit groupe d''éclats transparents au centre. Le collier à chaîne fine est accompagné de boucles d''oreilles florales assorties, pour un ensemble harmonieux et féminin. La finition d''inspiration dorée souligne les détails gravés, tandis que l''acier inoxydable et sa résistance à l''eau rendent le bijou agréable à porter tous les jours. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-017/01-white.webp', '/images/products/necklaces/CCJ-NEC-017/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-017/03-detail.webp', '/images/products/necklaces/CCJ-NEC-017/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Fleur Gravée | CCJAOUHARA',
    'Découvrez la parure dorée fleur femme avec collier floral et boucles assorties en acier inoxydable résistant à l''eau. Livraison gratuite au Maroc.',
    'parure-doree-fleur-gravee-boucles-assorties',
    'Parure dorée fleur femme avec collier à pendentif fleur gravée et boucles assorties sur fond blanc',
    ARRAY['CCJ-NEC-017', 'parure femme', 'collier fleur', 'boucles florales assorties', 'acier inoxydable', 'finition dorée']::text[],
    'parure dorée fleur femme',
    ARRAY['parure fleur gravée', 'collier fleur femme', 'boucles florales assorties', 'parure acier inoxydable', 'bijou femme doré', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-NEC-018',
    'Parure Dorée Femme Main de Fatma Ajourée et Boucles Assorties',
    'Cette parure femme est centrée sur un pendentif en forme de main de Fatma, travaillé en ajouré avec des motifs d''inspiration arabesque. Le collier à chaîne fine est accompagné de boucles d''oreilles assorties qui reprennent le même esprit décoratif. Le collier et les boucles peuvent se porter ensemble ou séparément. La finition d''inspiration dorée accentue les lignes du motif, tandis que l''acier inoxydable et sa résistance à l''eau permettent de porter le bijou au quotidien. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-018/01-white.webp', '/images/products/necklaces/CCJ-NEC-018/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-018/03-detail.webp', '/images/products/necklaces/CCJ-NEC-018/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Main de Fatma Khamsa | CCJAOUHARA',
    'Découvrez le collier main de fatma femme avec boucles assorties, en acier inoxydable et finition d''inspiration dorée. Livraison gratuite au Maroc.',
    'parure-doree-main-de-fatma-khamsa-ajouree-boucles',
    'Collier main de fatma femme avec pendentif khamsa ajouré et boucles assorties sur fond blanc',
    ARRAY['CCJ-NEC-018', 'parure femme', 'collier main de fatma', 'boucles assorties', 'acier inoxydable', 'finition dorée']::text[],
    'collier main de fatma femme',
    ARRAY['parure main de fatma', 'collier khamsa femme', 'boucles assorties main de fatma', 'parure acier inoxydable', 'bijou femme doré', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  ),
  (
    'CCJ-NEC-019',
    'Parure Dorée Femme Pendentif Cercle Perlé et Boucles Assorties',
    'Cette parure femme présente un pendentif circulaire ouvert, formé de petites perles à la finition d''inspiration dorée alternant avec des éclats transparents pour un effet lumineux et graphique. Le collier à chaîne fine est accompagné d''une paire de boucles d''oreilles pendantes assorties, au dessin vertical et élégant. Cette finition met en valeur le relief du cercle, tandis que l''acier inoxydable et sa résistance à l''eau facilitent le port quotidien. Livraison gratuite partout au Maroc.',
    149.00,
    ARRAY['/images/products/necklaces/CCJ-NEC-019/01-white.webp', '/images/products/necklaces/CCJ-NEC-019/02-luxury.webp', '/images/products/necklaces/CCJ-NEC-019/03-detail.webp', '/images/products/necklaces/CCJ-NEC-019/04-emerald.webp']::text[],
    0,
    'necklaces',
    'Acier inoxydable',
    'Doré',
    0,
    0,
    'Parure Dorée Cercle Perlé & Boucles | CCJAOUHARA',
    'Découvrez la parure dorée cercle perlé avec collier à pendentif rond et boucles assorties en acier inoxydable. Livraison gratuite au Maroc.',
    'parure-doree-pendentif-cercle-perle-boucles-assorties',
    'Parure dorée cercle perlé avec collier à pendentif rond et boucles assorties sur fond blanc',
    ARRAY['CCJ-NEC-019', 'parure femme', 'collier cercle perlé', 'boucles assorties', 'acier inoxydable', 'finition dorée']::text[],
    'parure dorée cercle perlé',
    ARRAY['parure cercle perlé', 'collier cercle femme', 'boucles pendantes assorties', 'parure acier inoxydable', 'bijou femme doré', 'parure livraison gratuite maroc']::text[],
    '[]'::jsonb,
    'availability_to_confirm'
  );

  if (select count(*) from public.products where id = any (ARRAY['CCJ-NEC-013', 'CCJ-NEC-014', 'CCJ-NEC-015', 'CCJ-NEC-016', 'CCJ-NEC-017', 'CCJ-NEC-018', 'CCJ-NEC-019']::text[])) <> 7 then
    raise exception 'Expected exactly 7 inserted product rows, found %',
      (select count(*) from public.products where id = any (ARRAY['CCJ-NEC-013', 'CCJ-NEC-014', 'CCJ-NEC-015', 'CCJ-NEC-016', 'CCJ-NEC-017', 'CCJ-NEC-018', 'CCJ-NEC-019']::text[]));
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
where id = any (ARRAY['CCJ-NEC-013', 'CCJ-NEC-014', 'CCJ-NEC-015', 'CCJ-NEC-016', 'CCJ-NEC-017', 'CCJ-NEC-018', 'CCJ-NEC-019']::text[])
order by id;
