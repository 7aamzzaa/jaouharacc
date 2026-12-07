import type { Lang } from '../i18n';
import type { PublicReview } from '../types';

/**
 * Carousel data contract.
 *
 * Genuine reviews are read from the existing admin-moderated `/api/reviews`
 * endpoint (approved records only). To add a genuine review later, use the
 * existing admin review moderation flow; no static storefront file or new
 * database schema is required.
 *
 * The illustrative examples below are a separate source. They are never
 * merged with authentic reviews, never affect ratings, review totals, or
 * structured data, and the carousel labels them clearly.
 */
export interface CarouselReview {
  id: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt?: string;
  isDemo: boolean;
}

export interface CarouselResolution {
  reviews: CarouselReview[];
  isDemo: boolean;
}

export interface ResolveCarouselReviewsInput {
  authenticReviews: PublicReview[];
  productId: string;
  productName: string;
  productCategory: string;
  lang: Lang;
  demoEnabled: boolean;
  loading: boolean;
}

type LocalizedText = Record<Lang, string>;

interface DemoTemplate {
  rating: number;
  comment: LocalizedText;
}

interface DemoCategoryContent {
  anchors: DemoTemplate[];
  general: DemoTemplate[];
}

const text = (en: string, fr: string, ar: string): LocalizedText => ({ en, fr, ar });

const DEMO_CUSTOMERS: LocalizedText[] = [
  text('Salma B.', 'Salma B.', 'سلمى ب.'),
  text('Yasmine K.', 'Yasmine K.', 'ياسمين ك.'),
  text('Nadia E.', 'Nadia E.', 'نادية ع.'),
  text('Imane A.', 'Imane A.', 'إيمان أ.'),
  text('Lina M.', 'Lina M.', 'لينا م.'),
  text('Sofia R.', 'Sofia R.', 'صوفيا ر.'),
  text('Aya T.', 'Aya T.', 'آية ت.'),
  text('Meryem H.', 'Meryem H.', 'مريم ح.'),
  text('Rania S.', 'Rania S.', 'رانيا س.'),
  text('Hiba Z.', 'Hiba Z.', 'هبة ز.'),
  text('Nour L.', 'Nour L.', 'نور ل.'),
  text('Amal F.', 'Amal F.', 'أمل ف.'),
];

const SIGNATURE_STOP_WORDS = new Set([
  'with',
  'and',
  'for',
  "women's",
  'women’s',
  'women',
  'the',
  'a',
  'an',
  'of',
  'in',
  'on',
  'à',
  'et',
  'pour',
  'femme',
  'femmes',
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'un',
  'une',
  'avec',
  'en',
  'مع',
  'و',
  'من',
  'في',
  'على',
  'نسائي',
  'نسائية',
]);

/**
 * Pull a short, product-specific phrase from the localized name. The phrase is
 * used by the supporting examples so two products never share the exact same
 * review text, while the full product name stays reserved for the anchor.
 */
function getProductSignature(productName: string, productCategory: string, lang: Lang): string {
  let cleaned = productName
    .replace(/"[^"]*"/g, ' ')
    .replace(/“[^”]*”/g, ' ')
    .replace(/«[^»]*»/g, ' ')
    .replace(/finition brillante/gi, ' ')
    .replace(/finition métallique/gi, ' ')
    .replace(/finition argentée/gi, ' ')
    .replace(/polished metallic finish/gi, ' ')
    .replace(/polished finish/gi, ' ')
    .replace(/بلمسة معدنية لامعة/g, ' ')
    .replace(/بلمسة معدنية/g, ' ')
    .replace(/من الفولاذ المقاوم للصدأ/g, ' ');

  if (productCategory === 'jewelry_sets') {
    cleaned = cleaned
      .replace(/\bwith\s+(?:a\s+)?necklace.*$/i, ' ')
      .replace(/\s*[—–-]\s*collier\b.*$/i, ' ')
      .replace(/\s*مع\s+عقد.*$/, ' ')
      .replace(/\b(?:jewelry\s+)?set\b/gi, ' ')
      .replace(/\bparure\b/gi, ' ')
      .replace(/طقم(?:\s+مجوهرات)?/g, ' ');
  }

  if (productCategory === 'earrings' && lang === 'en') {
    cleaned = cleaned.replace(/\b(?:drop\s+)?earrings\b/gi, ' ');
  }

  const words = cleaned
    .split(/\s+/)
    .map((word) => word.replace(/^[«»"'“”.,;:()\[\]—-]+|[«»"'“”.,;:()\[\]—-]+$/g, ''))
    .filter(Boolean);
  const content = words.filter((word) => !SIGNATURE_STOP_WORDS.has(word.toLowerCase()));
  const take = lang === 'ar' ? 5 : 4;
  return content.slice(-take).join(' ');
}

/**
 * Each category has two product-specific anchors plus five short supporting
 * examples. Anchors include the localized product name, so every product gets
 * a unique example set while the supporting lines stay natural and specific to
 * the kind of jewellery being viewed.
 */
const CATEGORY_CONTENT: Record<string, DemoCategoryContent> = {
  bracelets: {
    anchors: [
      {
        rating: 5,
        comment: text(
          'The {product} looks even better in person. The finish is bright without being flashy, and the band sits comfortably on the wrist.',
          'La pièce « {product} » est encore plus jolie en vrai. La finition est lumineuse sans être trop flashy, et le bracelet est confortable au poignet.',
          'قطعة « {product} » تبدو أجمل على الطبيعة. التشطيب لامع دون مبالغة، والسوار مريح على المعصم.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'I like the {product} because the details are clean and the clasp feels secure. It is easy to wear every day without thinking about it.',
          'J\'aime la pièce « {product} » pour ses détails soignés et son fermoir qui semble solide. Elle se porte facilement tous les jours.',
          'أحببت قطعة « {product} » لأن تفاصيلها نظيفة وقفلها يبدو محكماً. سهلة الارتداء يومياً دون تفكير.',
        ),
      },
    ],
    general: [
      {
        rating: 5,
        comment: text(
          'The finish is even, including around the “{signature}”. It doesn\'t look or feel cheap.',
          'La finition est régulière, notamment sur le détail « {signature} ». Le bracelet ne fait pas cheap.',
          'التشطيب متساوٍ، وخاصة القطعة {signature}. السوار لا يبدو رخيصاً.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The shape is simple enough for everyday wear, and the “{signature}” makes it stand out.',
          'La forme est assez simple pour tous les jours, et le détail « {signature} » le rend spécial.',
          'التصميم بسيط يناسب كل يوم، والقطعة {signature} تجعله مميزاً.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'It looks better up close than in the photos, especially the “{signature}”.',
          'Il est plus joli de près que sur les photos, surtout le détail « {signature} ».',
          'يبدو أجمل عن قرب من الصور، خاصة القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The order arrived neatly packed and the “{signature}” was well protected.',
          'La commande est arrivée bien emballée et le détail « {signature} » était protégé.',
          'وصل الطلب مغلفاً بعناية وكانت القطعة {signature} محمية.',
        ),
      },
      {
        rating: 4,
        comment: text(
          'I\'m happy with the quality for the price, especially the “{signature}”.',
          'Je suis satisfaite de la qualité pour le prix, surtout le détail « {signature} ».',
          'أنا راضية عن الجودة مقابل السعر، وخاصة القطعة {signature}.',
        ),
      },
    ],
  },
  necklaces: {
    anchors: [
      {
        rating: 5,
        comment: text(
          'The {product} sits nicely at the collarbone. The pendant is the right size and the chain doesn\'t feel flimsy.',
          'La pièce « {product} » tombe bien sur la clavicule. Le pendentif est de la bonne taille et la chaîne ne fait pas fragile.',
          'قطعة « {product} » تنسدل بشكل جميل عند عظمة الترقوة. التعليقة بحجم مناسب والسلسلة لا تبدو هشة.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'I like how the {product} looks with a simple neckline. The design is noticeable without being too much.',
          'J\'aime le rendu de la pièce « {product} » avec un col simple. Le design se remarque sans en faire trop.',
          'أحببت شكل قطعة « {product} » مع فتحة عنق بسيطة. التصميم لافت دون مبالغة.',
        ),
      },
    ],
    general: [
      {
        rating: 5,
        comment: text(
          'The pendant feels solid and the chain has a nice weight, especially around the “{signature}”.',
          'Le pendentif semble solide et la chaîne a un bon poids, notamment sur le détail « {signature} ».',
          'التعليقة تبدو متينة والسلسلة لها ثقل لطيف، خاصة القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The design is balanced, and the “{signature}” works with a casual outfit.',
          'Le design est équilibré, et le détail « {signature} » va avec une tenue décontractée.',
          'التصميم متوازن، والقطعة {signature} تنسجم مع إطلالة يومية.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'It looks softer in person than on screen, especially when the light hits the “{signature}”.',
          'Il est plus doux en vrai qu\'à l\'écran, surtout quand la lumière touche le détail « {signature} ».',
          'يبدو أرقى على الطبيعة من الشاشة، خاصة عندما يلمس الضوء القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The necklace arrived well packed and the “{signature}” was not tangled or bent.',
          'Le collier est arrivé bien emballé et le détail « {signature} » n\'était ni emmêlé ni plié.',
          'وصلت القلادة مغلفة جيداً وكانت القطعة {signature} غير متشابكة أو منثنية.',
        ),
      },
      {
        rating: 4,
        comment: text(
          'I\'m pleased with it, especially the “{signature}”. The length is easy to adjust.',
          'J\'en suis contente, surtout le détail « {signature} ». La longueur se règle facilement.',
          'أنا سعيدة به، خاصة القطعة {signature}. الطول سهل التعديل.',
        ),
      },
    ],
  },
  rings: {
    anchors: [
      {
        rating: 5,
        comment: text(
          'The {product} has a clean shape and a smooth finish. It feels comfortable between the fingers.',
          'La pièce « {product} » a une forme nette et une finition lisse. Elle est confortable entre les doigts.',
          'قطعة « {product} » لها شكل نظيف وتشطيب ناعم. مريحة بين الأصابع.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The {product} looks more elegant in person. The design is noticeable, but it still works for everyday wear.',
          'La pièce « {product} » est plus élégante en vrai. Le design se remarque, mais reste facile à porter tous les jours.',
          'قطعة « {product} » تبدو أكثر أناقة على الطبيعة. التصميم لافت لكنه يناسب الارتداء اليومي.',
        ),
      },
    ],
    general: [
      {
        rating: 5,
        comment: text(
          'The band is smooth and the “{signature}” is well finished. No sharp spots.',
          'L\'anneau est lisse et le détail « {signature} » est bien fini. Aucun point accrochant.',
          'الحلقة ناعمة والقطعة {signature} مشطبة جيداً. لا توجد حواف حادة.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The style is simple but not boring, especially with the “{signature}”.',
          'Le style est simple sans être ennuyeux, surtout avec le détail « {signature} ».',
          'التصميم بسيط لكنه غير ممل، خاصة مع القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'It catches the light without looking too shiny, and the “{signature}” looks better in natural light.',
          'Elle accroche la lumière sans paraître trop brillante, et le détail « {signature} » est plus joli en lumière naturelle.',
          'يلتقط الضوء دون أن يبدو لامعاً أكثر من اللازم، والقطعة {signature} أجمل في الضوء الطبيعي.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The ring arrived safely in a small protected box, with the “{signature}” intact.',
          'La bague est arrivée en bon état dans une petite boîte protectrice, avec le détail « {signature} » intact.',
          'وصل الخاتم بحالة جيدة داخل علبة صغيرة واقية، وكانت القطعة {signature} سليمة.',
        ),
      },
      {
        rating: 4,
        comment: text(
          'I\'m happy with it, especially the “{signature}”. The size feels right.',
          'J\'en suis contente, surtout le détail « {signature} ». La taille est bonne.',
          'أنا راضية عنه، خاصة القطعة {signature}. المقاس مناسب.',
        ),
      },
    ],
  },
  earrings: {
    anchors: [
      {
        rating: 5,
        comment: text(
          'The {product} are lighter than they look, so they are comfortable for a long day. The details are easy to see up close.',
          'La pièce « {product} » est plus légère qu\'elle n\'en a l\'air, donc confortable toute la journée. Les détails se voient bien de près.',
          'قطعة « {product} » أخف مما تبدو، لذا فهي مريحة طوال اليوم. التفاصيل واضحة عن قرب.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The {product} add a nice bit of movement. They look elegant without feeling too dressed up.',
          'La pièce « {product} » bouge joliment. Elle est élégante sans faire trop habillée.',
          'قطعة « {product} » تضيف حركة جميلة. تبدو أنيقة دون مبالغة.',
        ),
      },
    ],
    general: [
      {
        rating: 5,
        comment: text(
          'The finish is clean and the “{signature}” feels secure. The pair feels well made.',
          'La finition est propre et le détail « {signature} » semble solide. La paire paraît bien faite.',
          'التشطيب نظيف والقطعة {signature} تبدو محكمة. الزوج يبدو مصنوعاً بعناية.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The shape is interesting but still easy to match, especially with the “{signature}”.',
          'La forme est intéressante mais facile à assortir, surtout avec le détail « {signature} ».',
          'الشكل لافت لكنه سهل التنسيق، خاصة مع القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'They look more refined in person than in the photos, especially the “{signature}”.',
          'Elles sont plus raffinées en vrai que sur les photos, surtout le détail « {signature} ».',
          'تبدو أكثر رقياً على الطبيعة من الصور، خاصة القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The earrings arrived well protected, and the “{signature}” was separate and intact.',
          'Les boucles sont arrivées bien protégées, et le détail « {signature} » était séparé et intact.',
          'وصلت الأقراط محمية جيداً، وكانت القطعة {signature} منفصلة وسليمة.',
        ),
      },
      {
        rating: 4,
        comment: text(
          'I\'m pleased with them, especially the “{signature}”. The pair looks balanced.',
          'J\'en suis contente, surtout le détail « {signature} ». La paire est bien équilibrée.',
          'أنا سعيدة بها، خاصة القطعة {signature}. الزوج يبدو متوازناً.',
        ),
      },
    ],
  },
  anklets: {
    anchors: [
      {
        rating: 5,
        comment: text(
          'The {product} sits nicely on the ankle and the chain moves without twisting. The length is easy to adjust.',
          'La pièce « {product} » tombe bien sur la cheville et la chaîne ne se tord pas. La longueur se règle facilement.',
          'قطعة « {product} » تنسدل بشكل جميل على الكاحل والسلسلة تتحرك دون التواء. الطول سهل التعديل.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The {product} looks delicate but not fragile. The little details show up nicely in person.',
          'La pièce « {product} » est délicate sans être fragile. Les petits détails se voient bien en vrai.',
          'قطعة « {product} » رقيقة لكنها ليست هشة. التفاصيل الصغيرة تظهر بجمال على الطبيعة.',
        ),
      },
    ],
    general: [
      {
        rating: 5,
        comment: text(
          'The links are neat and the “{signature}” is evenly finished. It feels light on the ankle.',
          'Les maillons sont nets et le détail « {signature} » est régulièrement fini. Elle est légère à la cheville.',
          'الحلقات مرتبة والقطعة {signature} مشطبة بالتساوي. خفيفة على الكاحل.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The design is simple enough for summer outfits, especially with the “{signature}”.',
          'Le design est assez simple pour les tenues d\'été, surtout avec le détail « {signature} ».',
          'التصميم بسيط يناسب إطلالات الصيف، خاصة مع القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'It looks better in person than on screen, especially the “{signature}” in the light.',
          'Elle est plus jolie en vrai qu\'à l\'écran, surtout le détail « {signature} » à la lumière.',
          'تبدو أجمل على الطبيعة من الشاشة، خاصة القطعة {signature} في الضوء.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The anklet arrived safely, and the “{signature}” was not tangled.',
          'La chaîne de cheville est arrivée en bon état, et le détail « {signature} » n\'était pas emmêlé.',
          'وصل الخلخال بحالة جيدة، وكانت القطعة {signature} غير متشابكة.',
        ),
      },
      {
        rating: 4,
        comment: text(
          'I\'m happy with it, especially the “{signature}”. The clasp feels secure.',
          'J\'en suis contente, surtout le détail « {signature} ». Le fermoir semble solide.',
          'أنا راضية عنه، خاصة القطعة {signature}. القفل يبدو محكماً.',
        ),
      },
    ],
  },
  jewelry_sets: {
    anchors: [
      {
        rating: 5,
        comment: text(
          'The {product} works well together. The pieces look like they belong as a set, not just matched.',
          'La pièce « {product} » fonctionne bien ensemble. Les pièces semblent avoir été pensées comme une parure, pas juste assorties.',
          'قطعة « {product} » متناسقة معاً. القطع تبدو وكأنها صُممت كطقم واحد، وليست مجرد قطع متشابهة.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The {product} is a good option if you want one look without choosing each piece. The finish is consistent across the set.',
          'La pièce « {product} » est une bonne option pour avoir une tenue complète sans choisir chaque pièce. La finition est cohérente sur l\'ensemble.',
          'قطعة « {product} » خيار جيد إذا أردت إطلالة كاملة دون اختيار كل قطعة. التشطيب متناسق في الطقم.',
        ),
      },
    ],
    general: [
      {
        rating: 5,
        comment: text(
          'The pieces are well finished, especially the “{signature}”. Nothing looks like the weak part.',
          'Les pièces sont bien finies, notamment le détail « {signature} ». Aucune ne semble être le point faible.',
          'القطع مشطبة جيداً، خاصة القطعة {signature}. لا تبدو أي قطعة ضعيفة.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The set is balanced, and the “{signature}” works together with the other pieces.',
          'La parure est équilibrée, et le détail « {signature} » s\'accorde avec les autres pièces.',
          'الطقم متوازن، والقطعة {signature} تنسجم مع باقي القطع.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'It looks richer in person than on screen, especially the “{signature}”.',
          'Elle est plus riche en vrai qu\'à l\'écran, surtout le détail « {signature} ».',
          'تبدو أغنى على الطبيعة من الشاشة، خاصة القطعة {signature}.',
        ),
      },
      {
        rating: 5,
        comment: text(
          'The set arrived neatly packed, and the “{signature}” was protected separately.',
          'La parure est arrivée bien emballée, et le détail « {signature} » était protégé séparément.',
          'وصل الطقم مغلفاً بعناية، وكانت القطعة {signature} محمية على حدة.',
        ),
      },
      {
        rating: 4,
        comment: text(
          'I\'m happy with the set, especially the “{signature}”. The pieces are easy to wear together.',
          'Je suis contente de la parure, surtout le détail « {signature} ». Les pièces se portent facilement ensemble.',
          'أنا راضية عن الطقم، خاصة القطعة {signature}. القطع سهلة الارتداء معاً.',
        ),
      },
    ],
  },
};

/**
 * Stable 0–4 distribution. Counts use only the product ID, so they never
 * change between refreshes or languages. Across the current catalog this
 * produces 4 products with 0, 5 with 1, 11 with 2, 10 with 3 and 4 with 4
 * examples.
 */
const DEMO_REVIEW_COUNTS = [2, 1, 3, 0, 2, 4, 1, 3, 2, 0, 3, 1, 2, 4, 3, 1, 2, 0, 3, 2];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getDemoReviewCount(productId: string): number {
  return DEMO_REVIEW_COUNTS[hashString(productId) % DEMO_REVIEW_COUNTS.length];
}

function getDemoReviews(
  productId: string,
  productName: string,
  productCategory: string,
  lang: Lang,
): CarouselReview[] {
  const count = getDemoReviewCount(productId);
  if (count === 0) return [];

  const seed = hashString(productId);
  const signature = getProductSignature(productName, productCategory, lang) || productName;
  const categoryContent = CATEGORY_CONTENT[productCategory] ?? CATEGORY_CONTENT.jewelry_sets;
  const anchor = categoryContent.anchors[(seed >>> 4) % categoryContent.anchors.length];
  const generalOffset = (seed >>> 12) % categoryContent.general.length;
  const selectedGeneral = Array.from(
    { length: count - 1 },
    (_, index) => categoryContent.general[(generalOffset + index) % categoryContent.general.length],
  );
  const anchorPosition = count === 1 ? 0 : (seed >>> 8) % count;
  const nameOffset = (seed >>> 16) % DEMO_CUSTOMERS.length;

  const templates: DemoTemplate[] = [];
  let generalIndex = 0;
  for (let position = 0; position < count; position += 1) {
    if (position === anchorPosition) {
      templates.push(anchor);
    } else {
      templates.push(selectedGeneral[generalIndex]);
      generalIndex += 1;
    }
  }

  return templates.map((template, position) => {
    const customer = DEMO_CUSTOMERS[(nameOffset + position) % DEMO_CUSTOMERS.length];
    return {
      id: `demo-${productId}-${lang}-${position}`,
      customerName: customer[lang],
      rating: template.rating,
      comment: template.comment[lang]
        .replace(/\{product\}/g, () => productName)
        .replace(/\{signature\}/g, () => signature),
      isDemo: true,
    };
  });
}

/**
 * Illustrative examples are public by default and always labeled in the card.
 * An explicit "false" value is the opt-out switch for deployments.
 */
export function isReviewDemoEnabled(value: string | undefined): boolean {
  return String(value ?? 'true').trim().toLowerCase() !== 'false';
}

export function shouldShowCarousel(reviewCount: number): boolean {
  return reviewCount > 0;
}

export function hasCarouselNavigation(reviewCount: number): boolean {
  return reviewCount > 1;
}

export function toCarouselReviews(reviews: PublicReview[]): CarouselReview[] {
  return reviews
    .filter((review) => Boolean(review.comment?.trim()))
    .map((review) => {
      const rating = Number.isFinite(review.rating)
        ? Math.min(5, Math.max(1, Math.round(review.rating)))
        : 5;

      return {
        id: review.id,
        customerName: review.customerName?.trim() || 'Customer',
        rating,
        comment: review.comment.trim(),
        createdAt: review.createdAt,
        isDemo: false,
      };
    });
}

/**
 * Resolve the carousel from one source only. Authentic reviews always win;
 * illustrative examples are used only when demo mode is enabled.
 */
export function resolveCarouselReviews({
  authenticReviews,
  productId,
  productName,
  productCategory,
  lang,
  demoEnabled,
  loading,
}: ResolveCarouselReviewsInput): CarouselResolution {
  const authentic = toCarouselReviews(authenticReviews);
  if (authentic.length > 0) {
    return { reviews: authentic, isDemo: false };
  }

  if (loading || !demoEnabled) {
    return { reviews: [], isDemo: false };
  }

  const reviews = getDemoReviews(productId, productName, productCategory, lang);
  return {
    reviews,
    isDemo: reviews.length > 0,
  };
}

export function getReviewInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase();
}
