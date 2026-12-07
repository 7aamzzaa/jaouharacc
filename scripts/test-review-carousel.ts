import assert from 'node:assert/strict';

import { defaultProducts } from '../src/data/defaultProducts';
import {
  hasCarouselNavigation,
  isReviewDemoEnabled,
  resolveCarouselReviews,
  shouldShowCarousel,
} from '../src/data/reviewCarousel';
import type { Lang } from '../src/i18n';
import { ar } from '../src/i18n/ar';
import { en } from '../src/i18n/en';
import { fr } from '../src/i18n/fr';
import { getProductLocalizedFields } from '../src/i18n/productTranslations';
import type { PublicReview } from '../src/types';

const LANGS: Lang[] = ['en', 'fr', 'ar'];

const CATEGORY_TOKENS: Record<string, Record<Lang, string[]>> = {
  bracelets: {
    en: ['bracelet', 'wrist', 'band', 'clasp'],
    fr: ['bracelet', 'poignet', 'fermoir', 'jonc'],
    ar: ['سوار', 'أساور', 'معصم', 'قفل'],
  },
  necklaces: {
    en: ['necklace', 'pendant', 'chain', 'collarbone'],
    fr: ['collier', 'pendentif', 'chaîne', 'clavicule'],
    ar: ['قلادة', 'عقد', 'تعليقة', 'سلسلة', 'ترقوة'],
  },
  rings: {
    en: ['ring', 'band', 'fingers'],
    fr: ['bague', 'anneau', 'doigts'],
    ar: ['خاتم', 'حلقة', 'أصابع'],
  },
  earrings: {
    en: ['earring', 'earrings', 'pair'],
    fr: ['boucles', 'paire', 'oreilles'],
    ar: ['أقراط', 'زوج', 'أذن'],
  },
  anklets: {
    en: ['anklet', 'ankle', 'chain'],
    fr: ['cheville', 'chaîne', 'maillons'],
    ar: ['خلخال', 'كاحل', 'سلسلة'],
  },
  jewelry_sets: {
    en: ['set', 'pieces'],
    fr: ['parure', 'pièces', 'ensemble'],
    ar: ['طقم', 'قطع', 'معاً'],
  },
};

function resolveFor(product: (typeof defaultProducts)[number], lang: Lang, demoEnabled = true, loading = false) {
  const localizedName = getProductLocalizedFields(product, lang).name || product.name;
  return {
    localizedName,
    resolution: resolveCarouselReviews({
      authenticReviews: [],
      productId: product.id,
      productName: localizedName,
      productCategory: product.category,
      lang,
      demoEnabled,
      loading,
    }),
  };
}

const countsByProduct = new Map<string, number>();
const productsByCount = new Map<number, string[]>();
const signaturesByLang = new Map<Lang, Map<string, string>>(LANGS.map((lang) => [lang, new Map()]));
const commentOwners = new Map<string, Set<string>>();

for (const product of defaultProducts) {
  const counts = new Set<number>();

  for (const lang of LANGS) {
    const { localizedName, resolution } = resolveFor(product, lang);
    const count = resolution.reviews.length;
    counts.add(count);

    assert.equal(
      resolution.isDemo,
      count > 0,
      `${product.id}/${lang}: demo marker must match whether examples are present`,
    );

    if (count === 0) continue;

    assert.ok(
      resolution.reviews.every((review) => review.isDemo),
      `${product.id}/${lang}: every demo review must be marked as an example`,
    );
    assert.ok(
      resolution.reviews.some((review) => review.comment.includes(localizedName)),
      `${product.id}/${lang}: at least one example must reference the product`,
    );

    const combined = resolution.reviews.map((review) => review.comment.toLowerCase()).join(' ');
    const tokens = CATEGORY_TOKENS[product.category]?.[lang] ?? [];
    assert.ok(
      tokens.some((token) => combined.includes(token.toLowerCase())),
      `${product.id}/${lang}: examples must match the product category`,
    );

    const setSignature = resolution.reviews
      .map((review) => review.comment)
      .sort()
      .join('\n');
    const previousOwner = signaturesByLang.get(lang)?.get(setSignature);
    assert.equal(
      previousOwner,
      undefined,
      `${product.id}/${lang}: example set must not duplicate ${previousOwner}`,
    );
    signaturesByLang.get(lang)?.set(setSignature, product.id);

    for (const review of resolution.reviews) {
      assert.ok(review.comment.trim().length > 0, `${product.id}/${lang}: review text is empty`);
      assert.equal(
        review.comment.includes('{product}') || review.comment.includes('{signature}'),
        false,
        `${product.id}/${lang}: unresolved template placeholder`,
      );
      assert.equal(Number.isInteger(review.rating), true, `${product.id}/${lang}: rating must be an integer`);
      assert.ok(review.rating >= 1 && review.rating <= 5, `${product.id}/${lang}: rating out of range`);
      assert.ok(review.customerName.trim().length > 0, `${product.id}/${lang}: reviewer name is empty`);
      assert.equal(
        /verified purchase|purchase verified|achat vérifié|شراء موثق/i.test(review.comment),
        false,
        `${product.id}/${lang}: examples must not claim a verified purchase`,
      );

      const commentKey = `${lang}::${review.comment}`;
      const owners = commentOwners.get(commentKey) ?? new Set<string>();
      owners.add(product.id);
      commentOwners.set(commentKey, owners);
    }
  }

  assert.equal(counts.size, 1, `${product.id}: review count must stay stable across languages`);
  const count = [...counts][0];
  countsByProduct.set(product.id, count);
  productsByCount.set(count, [...(productsByCount.get(count) ?? []), product.id]);
}

const distribution = Object.fromEntries([...productsByCount.entries()].sort(([a], [b]) => a - b));
assert.deepEqual(
  Object.keys(distribution).map(Number).sort((a, b) => a - b),
  [0, 1, 2, 3, 4],
  'catalog must include products with 0, 1, 2, 3 and 4 examples',
);
assert.ok(Object.keys(distribution).length > 1, 'review counts must vary across products');

for (const [count, ids] of Object.entries(distribution)) {
  assert.ok(ids.length > 0, `review count ${count} must be represented`);
  if (Number(count) === 0) {
    assert.equal(shouldShowCarousel(0), false);
    assert.equal(hasCarouselNavigation(0), false);
  }
  if (Number(count) === 1) {
    assert.equal(shouldShowCarousel(1), true);
    assert.equal(hasCarouselNavigation(1), false);
  }
}
assert.equal(hasCarouselNavigation(2), true, 'multiple reviews must expose navigation controls');
assert.equal(isReviewDemoEnabled(undefined), true, 'examples must be enabled by default in production');
assert.equal(isReviewDemoEnabled(''), true);
assert.equal(isReviewDemoEnabled('true'), true);
assert.equal(isReviewDemoEnabled('TRUE'), true);
assert.equal(isReviewDemoEnabled('false'), false, 'explicit false must hide examples');
assert.equal(isReviewDemoEnabled(' FALSE '), false);

const stableProduct = defaultProducts.find((product) => (countsByProduct.get(product.id) ?? 0) > 0);
assert.ok(stableProduct, 'catalog must contain at least one product with examples');
const stableLang: Lang = 'en';
const stableName = getProductLocalizedFields(stableProduct, stableLang).name || stableProduct.name;
const stableInput = {
  authenticReviews: [] as PublicReview[],
  productId: stableProduct.id,
  productName: stableName,
  productCategory: stableProduct.category,
  lang: stableLang,
  demoEnabled: true,
  loading: false,
};
assert.deepEqual(
  resolveCarouselReviews(stableInput),
  resolveCarouselReviews(stableInput),
  'example generation must be stable across refreshes',
);

const authenticProduct = defaultProducts[0];
const authenticReview: PublicReview = {
  id: 'authentic-review-1',
  product_id: authenticProduct.id,
  customerName: 'Approved Customer',
  rating: 5,
  comment: 'Approved genuine review text.',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const authenticResolution = resolveCarouselReviews({
  authenticReviews: [authenticReview],
  productId: authenticProduct.id,
  productName: authenticProduct.name,
  productCategory: authenticProduct.category,
  lang: 'en',
  demoEnabled: true,
  loading: false,
});
assert.equal(authenticResolution.reviews.length, 1);
assert.equal(authenticResolution.isDemo, false);
assert.equal(authenticResolution.reviews[0].id, authenticReview.id);
assert.equal(authenticResolution.reviews[0].isDemo, false);
assert.equal(authenticResolution.reviews[0].comment, authenticReview.comment);

const disabledExamplesResolution = resolveCarouselReviews({
  authenticReviews: [],
  productId: authenticProduct.id,
  productName: authenticProduct.name,
  productCategory: authenticProduct.category,
  lang: 'en',
  demoEnabled: false,
  loading: false,
});
assert.equal(disabledExamplesResolution.reviews.length, 0);
assert.equal(disabledExamplesResolution.isDemo, false);
assert.equal(shouldShowCarousel(disabledExamplesResolution.reviews.length), false);

const loadingResolution = resolveCarouselReviews({
  authenticReviews: [],
  productId: authenticProduct.id,
  productName: authenticProduct.name,
  productCategory: authenticProduct.category,
  lang: 'en',
  demoEnabled: true,
  loading: true,
});
assert.equal(loadingResolution.reviews.length, 0, 'demo examples must not flash during loading');

const expectedExampleLabels: Record<Lang, string> = {
  en: 'Illustrative example — not a customer review',
  fr: 'Exemple fictif — pas un avis client',
  ar: 'مثال توضيحي، ليس تقييماً حقيقياً',
};
for (const lang of LANGS) {
  const dict = lang === 'en' ? en : lang === 'fr' ? fr : ar;
  assert.equal(dict.reviewsPage.carousel.exampleLabel, expectedExampleLabels[lang]);
}

const reusedComments = [...commentOwners.entries()]
  .filter(([, owners]) => owners.size > 1)
  .map(([comment, owners]) => ({ comment, owners: [...owners] }));
assert.deepEqual(reusedComments, [], 'individual example text must not be reused across products');

console.log(`[review-carousel] products: ${defaultProducts.length}`);
console.log(
  `[review-carousel] distribution: ${Object.entries(distribution)
    .map(([count, ids]) => `${count}=${ids.length}`)
    .join(', ')}`,
);
for (const [count, ids] of Object.entries(distribution)) {
  console.log(`[review-carousel] ${count} review(s): ${ids.join(', ')}`);
}
console.log(
  `[review-carousel] unique sets per language: ${LANGS.map(
    (lang) => `${lang}=${signaturesByLang.get(lang)?.size ?? 0}`,
  ).join(', ')}`,
);
console.log('[review-carousel] mocked tests passed: varied stable counts, unique localized examples, authentic precedence, explicit demo opt-out');
