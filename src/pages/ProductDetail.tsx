import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense, type FormEvent } from 'react';
import { Minus, Plus, ShoppingBag, Heart, Scale, RefreshCw, ArrowLeft, ArrowRight, ExternalLink, Truck, CheckCircle } from 'lucide-react';
import { Product, ProductVariant, PublicReview } from '../types';
import ProductRating from '../components/ProductRating';
import ProductCard from '../components/ProductCard';
import { useTranslation } from '../i18n';
import { getLocalizedCategoryLabel, getProductLocalizedFields } from '../i18n/productTranslations';
import { ACCENT_LABEL_KEYS, FINISH_LABEL_KEYS, getVariantLabel } from '../i18n/variantLabels';
import { getDefaultVariant, getMaxQuantity, getVariantById, isAvailabilityToConfirm, resolveVariantOrDefault } from '../data/productOptions';
import { useCurrency } from '../CurrencyContext';
import { createCodOrderIdempotencyKey, hasRequiredCodFields, submitCodOrder } from '../utils/orderSubmission';
import { trackViewItem } from '../analytics/ga4';

const FAQAccordion = lazy(() => import('../components/FAQAccordion'));
const ShareModal = lazy(() => import('../components/ShareModal'));
const TrustBadges = lazy(() => import('../components/TrustBadges'));
const ReviewSummary = lazy(() => import('../components/reviews/ReviewSummary'));
const ReviewList = lazy(() => import('../components/reviews/ReviewList'));
const ReviewForm = lazy(() => import('../components/reviews/ReviewForm'));

// Product-page-only DH display. The global CurrencyContext is intentionally
// untouched so Home and other pages keep their existing price formatting.
function formatDhAmount(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDhPrice(amount: number): string {
  return `${formatDhAmount(amount)} DH`;
}

interface ProductDetailProps {
  productParam: string;
  allProducts: Product[];
  onAddToCart: (product: Product, quantity: number, size: string, variant?: ProductVariant) => void;
  wishlist: string[];
  onToggleWishlist: (id: string) => void;
  onPageChange: (pageName: string, params?: any) => void;
}

export default function ProductDetail({ productParam, allProducts, onAddToCart, wishlist, onToggleWishlist, onPageChange }: ProductDetailProps) {
  const { formatPrice } = useCurrency();
  const [product, setProduct] = useState<Product | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);
  const [selectedSize, setSelectedSize] = useState<string>('Medium (7.0")');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const RECENTLY_VIEWED_KEY = 'ccjaouhara_recently_viewed';
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(RECENTLY_VIEWED_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const isFavorite = wishlist.includes(product?.id || '');
  const [addedMessage, setAddedMessage] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const { t, lang, dir } = useTranslation();
  const trackedViewRef = useRef<string | null>(null);

  // Inline COD checkout state. Nothing here is persisted outside the current
  // render/session; only the one-time access code is stored in sessionStorage.
  const [codCustomerName, setCodCustomerName] = useState('');
  const [codCustomerPhone, setCodCustomerPhone] = useState('');
  const [codCustomerEmail, setCodCustomerEmail] = useState('');
  const [codCustomerCountry, setCodCustomerCountry] = useState('Morocco 🇲🇦');
  const [codCustomerCity, setCodCustomerCity] = useState('');
  const [codCustomerStreet, setCodCustomerStreet] = useState('');
  const [codCustomerApartment, setCodCustomerApartment] = useState('');
  const [codOrderNotes, setCodOrderNotes] = useState('');
  const [codSubmitting, setCodSubmitting] = useState(false);
  const [codError, setCodError] = useState('');
  const codIdempotencyRef = useRef('');
  const codSubmittingRef = useRef(false);

  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  const fetchReviews = useCallback(async () => {
    if (!product) return;
    setLoadingReviews(true);
    try {
      const response = await fetch(`/api/reviews?product_id=${product.id}`);
      if (response.ok) {
        const data: PublicReview[] = await response.json();
        setReviews(data);
      }
    } catch {
      // silently fail
    } finally {
      setLoadingReviews(false);
    }
  }, [product?.id]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  const averageRating = useMemo(() => {
    if (reviews.length === 0) return 0;
    return reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  }, [reviews]);

  const totalReviews = reviews.length;

  const localizedProduct = useMemo(
    () => product
      ? getProductLocalizedFields(product, lang)
      : { name: '', description: '', material: '', color: '' },
    [product, lang]
  );
  const getDisplayName = useCallback(
    (p: Product) => getProductLocalizedFields(p, lang).name,
    [lang]
  );
  const localizedCategory = product ? getLocalizedCategoryLabel(t, product.category) : '';

  // Variant state is derived before any conditional return so hooks stay stable.
  const productVariants = product?.variants || [];
  const selectedVariant = getVariantById(product, selectedVariantId) || getDefaultVariant(product) || null;
  const galleryImages = selectedVariant?.images?.length ? selectedVariant.images : product?.images || [];
  const galleryImage = galleryImages[0] || '';
  const availabilityToConfirm = isAvailabilityToConfirm(product);
  const maxQuantity = getMaxQuantity(product);
  const isOutOfStock = product ? !availabilityToConfirm && product.stock === 0 : false;
  const selectedVariantLabel = getVariantLabel(selectedVariant, t);
  const selectedOrderLabel = selectedVariant ? (selectedVariantLabel || selectedVariant.id) : selectedSize;
  const orderSubtotalDh = product ? product.price * quantity : 0;
  const orderTotalDh = orderSubtotalDh; // Shipping is free by the existing business rule.

  // Load product: try slug first, then fall back to ID for backward compatibility
  useEffect(() => {
    const found = allProducts.find(p => p.slug && p.slug === productParam)
      || allProducts.find(p => p.id === productParam);
    if (found) {
      setProduct(found);
      setSelectedVariantId(found.variants?.[0]?.id || '');
      setActiveImageIndex(0);
      setQuantity(1);
    }
    // Scroll to top on load
    window.scrollTo(0, 0);
  }, [productParam, allProducts]);

  // Reset the gallery when the customer switches variants.
  useEffect(() => {
    setActiveImageIndex(0);
  }, [selectedVariantId]);

  // A changed selection is a new checkout attempt. Discard any stale
  // idempotency key so a retry cannot replay a different order.
  useEffect(() => {
    codIdempotencyRef.current = '';
    setCodError('');
  }, [productParam, selectedVariantId, quantity]);

  // Track a single view_item per product view. The wrapper suppresses this
  // until the customer has explicitly granted analytics consent.
  useEffect(() => {
    if (!product || trackedViewRef.current === product.id) return;
    trackedViewRef.current = product.id;
    trackViewItem({
      id: product.id,
      name: localizedProduct.name || product.name,
      category: product.category,
      price: product.price,
      variantId: selectedVariant?.id,
      variantLabel: selectedVariantLabel || undefined,
    });
  }, [product, localizedProduct.name, selectedVariant?.id, selectedVariantLabel]);

  // Dynamic SEO Meta tags injection
  useEffect(() => {
    if (!product) return;

    const prevTitle = document.title;
    const title = localizedProduct.seoTitle
      || (localizedProduct.name ? `${localizedProduct.name} | CCJAOUHARA` : product.seoTitle || `${product.name} | CCJAOUHARA`);
    document.title = title;
    // The language provider also writes a generic title on lang changes; defer
    // this product-specific title so it remains localized after that update.
    const titleTimeoutId = window.setTimeout(() => { document.title = title; }, 0);

    const metaDesc = localizedProduct.metaDescription
      || localizedProduct.description?.slice(0, 160)
      || product.metaDescription
      || product.description?.slice(0, 160)
      || '';
    // meta description
    let elDescription = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevDescription = elDescription?.getAttribute('content') || '';
    if (!elDescription) {
      elDescription = document.createElement('meta');
      elDescription.setAttribute('name', 'description');
      document.head.appendChild(elDescription);
    }
    elDescription.setAttribute('content', metaDesc);

    // Open Graph tags
    const ogTags: [string, string][] = [
      ['og:title', title],
      ['og:description', metaDesc],
      ['og:image', galleryImage],
      ['og:type', 'product'],
    ];
    const prevOg: [HTMLMetaElement, string][] = [];
    for (const [property, content] of ogTags) {
      let el = document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
      const prev = el?.getAttribute('content') || '';
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('property', property);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
      prevOg.push([el, prev]);
    }

    // Twitter Card tags
    const twitterTags: [string, string][] = [
      ['twitter:card', 'summary_large_image'],
      ['twitter:title', title],
      ['twitter:description', metaDesc],
      ['twitter:image', galleryImage],
    ];
    const prevTwitter: [HTMLMetaElement, string][] = [];
    for (const [name, content] of twitterTags) {
      let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      const prev = el?.getAttribute('content') || '';
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('name', name);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
      prevTwitter.push([el, prev]);
    }

    return () => {
      window.clearTimeout(titleTimeoutId);
      document.title = prevTitle;

      if (elDescription) {
        if (prevDescription) {
          elDescription.setAttribute('content', prevDescription);
        } else {
          elDescription.remove();
        }
      }
      for (const [el, prev] of prevOg) {
        if (prev) {
          el.setAttribute('content', prev);
        } else {
          el.remove();
        }
      }
      for (const [el, prev] of prevTwitter) {
        if (prev) {
          el.setAttribute('content', prev);
        } else {
          el.remove();
        }
      }
    };
  }, [product, localizedProduct, galleryImage]);

  // Save current product to recently viewed
  useEffect(() => {
    if (!product) return;
    setRecentlyViewedIds(prev => {
      const filtered = prev.filter(i => i !== product.id);
      const updated = [...filtered, product.id];
      const trimmed = updated.slice(-8);
      try {
        localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(trimmed));
      } catch {}
      return trimmed;
    });
  }, [product?.id]);

  // Complete The Look: complementary categories, up to 3 products across distinct categories
  const completeTheLook = useMemo(() => {
    if (!product) return [];
    const complements: Record<string, string[]> = {
      bracelets: ['necklaces', 'rings', 'earrings'],
      necklaces: ['bracelets', 'earrings', 'rings'],
      rings: ['bracelets', 'necklaces', 'earrings'],
      earrings: ['necklaces', 'bracelets', 'rings'],
      anklets: ['bracelets', 'necklaces', 'earrings'],
      jewelry_sets: ['necklaces', 'rings', 'earrings'],
    };
    const fallback = ['necklaces', 'rings', 'bracelets', 'earrings', 'anklets'];
    const order = complements[product.category] || fallback;
    const picked: Product[] = [];
    const usedCategories = new Set<string>([product.category]);
    for (const cat of order) {
      if (picked.length >= 3) break;
      const candidate = allProducts.find(p => p.category === cat && p.id !== product.id);
      if (candidate) {
        picked.push(candidate);
        usedCategories.add(cat);
      }
    }
    if (picked.length < 3) {
      for (const p of allProducts) {
        if (picked.length >= 3) break;
        if (p.id === product.id) continue;
        if (usedCategories.has(p.category)) continue;
        if (picked.includes(p)) continue;
        picked.push(p);
        usedCategories.add(p.category);
      }
    }
    if (picked.length < 3) {
      for (const p of allProducts) {
        if (picked.length >= 3) break;
        if (p.id === product.id || picked.includes(p)) continue;
        picked.push(p);
      }
    }
    return picked.slice(0, 3);
  }, [product, allProducts]);

  // Recommendations: Other products in same category, up to 4, randomized
  const recommendations = useMemo(() => {
    if (!product) return [];
    const related = allProducts.filter(p => p.category === product.category && p.id !== product.id);
    const shuffled = [...related];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, 4);
  }, [productParam, allProducts, product]);

  // Recently viewed products from localStorage
  const recentlyViewedProducts = useMemo(() => {
    if (!product) return [];
    return recentlyViewedIds
      .filter(id => id !== product.id)
      .map(id => allProducts.find(p => p.id === id))
      .filter((p): p is Product => p !== undefined)
      .reverse()
      .slice(0, 4);
  }, [recentlyViewedIds, allProducts, product?.id]);

  const handleQuickAdd = useCallback((p: Product, size: string) => {
    onAddToCart(p, 1, size, resolveVariantOrDefault(p) || undefined);
  }, [onAddToCart]);

  const handleViewRelated = useCallback((id: string) => {
    const related = allProducts.find(p => p.id === id);
    onPageChange('product', { slug: related?.slug, id });
  }, [onPageChange, allProducts]);

  const productSchema = useMemo(() => {
    if (!product) return null;
    const desc = localizedProduct.description || product.description || '';
    const availability = availabilityToConfirm
      ? 'https://schema.org/PreOrder'
      : (product.stock ?? 0) > 0
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock';
    return {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: localizedProduct.name || product.name,
      description: desc,
      image: galleryImage,
      brand: { '@type': 'Brand', name: 'CCJaouhara' },
      category: product.category,
      sku: product.id,
      offers: {
        '@type': 'Offer',
        price: product.price,
        priceCurrency: 'MAD',
        availability,
      },
    };
  }, [product, localizedProduct, galleryImage, availabilityToConfirm]);

  if (!product) {
    return (
      <div className="text-center py-24 space-y-4">
        <RefreshCw size={36} className="animate-spin text-champagne-500 mx-auto" />
        <p className="font-serif text-lg text-stone-700">{t('productDetail.loading')}</p>
      </div>
    );
  }

  const translatedName = localizedProduct.name || product.name;
  const translatedDescription = localizedProduct.description || product.description;
  const primaryImageAlt = localizedProduct.imageAltText || translatedName;

  // Sizes array details (legacy products without variants)
  const sizeOptions = [
    { label: t('productDetail.sizes.small'), desc: t('productDetail.sizes.smallDesc') },
    { label: t('productDetail.sizes.medium'), desc: t('productDetail.sizes.mediumDesc') },
    { label: t('productDetail.sizes.large'), desc: t('productDetail.sizes.largeDesc') },
  ];

  const finishOptions = Array.from(new Set(productVariants.map((variant) => variant.finish)));
  const accentOptions = Array.from(new Set(productVariants.map((variant) => variant.color)));

  const selectVariantByFinish = (finish: string) => {
    const variant = productVariants.find((item) => item.finish === finish && item.color === selectedVariant?.color)
      || productVariants.find((item) => item.finish === finish);
    if (variant) setSelectedVariantId(variant.id);
  };

  const selectVariantByColor = (color: string) => {
    const variant = productVariants.find((item) => item.color === color && item.finish === selectedVariant?.finish)
      || productVariants.find((item) => item.color === color);
    if (variant) setSelectedVariantId(variant.id);
  };

  // Handle add to bag action
  const handleAddToBag = () => {
    if (isOutOfStock) return;
    onAddToCart(product, quantity, selectedVariant ? '' : selectedSize, selectedVariant || undefined);
    setAddedMessage(true);
    setTimeout(() => {
      setAddedMessage(false);
    }, 3000);
  };

  // Direct COD submission from the product page. The shared helper reuses the
  // Cart contract, so prices, stock, idempotency, tokens and Telegram enqueue
  // remain server-authoritative. The global cart is deliberately untouched.
  const handleCodSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (codSubmittingRef.current || isOutOfStock) return;

    if (!hasRequiredCodFields({
      customerName: codCustomerName,
      customerPhone: codCustomerPhone,
      customerEmail: codCustomerEmail,
      customerCountry: codCustomerCountry,
      customerCity: codCustomerCity,
      customerStreet: codCustomerStreet,
      customerApartment: codCustomerApartment,
      orderNotes: codOrderNotes
    })) {
      setCodError(t('productDetail.checkout.requiredError'));
      return;
    }

    codSubmittingRef.current = true;
    setCodSubmitting(true);
    setCodError('');

    try {
      if (!codIdempotencyRef.current) {
        codIdempotencyRef.current = createCodOrderIdempotencyKey();
      }

      const result = await submitCodOrder({
        customer: {
          customerName: codCustomerName,
          customerPhone: codCustomerPhone,
          customerEmail: codCustomerEmail,
          customerCountry: codCustomerCountry,
          customerCity: codCustomerCity,
          customerStreet: codCustomerStreet,
          customerApartment: codCustomerApartment,
          orderNotes: codOrderNotes
        },
        items: [{
          product_id: product.id,
          quantity,
          selected_size: selectedVariant ? '' : selectedSize,
          ...(selectedVariant?.id ? { variant_id: selectedVariant.id } : {}),
          ...(selectedVariant?.sku ? { variant_sku: selectedVariant.sku } : {}),
          ...(selectedVariant?.finish ? { variant_finish: selectedVariant.finish } : {}),
          ...(selectedVariant?.color ? { variant_color: selectedVariant.color } : {}),
          ...(selectedVariantLabel ? { variant_label: selectedVariantLabel } : {}),
          ...(availabilityToConfirm ? { availability_to_confirm: true } : {})
        }],
        idempotencyKey: codIdempotencyRef.current
      }, {
        requestFailed: t('productDetail.checkout.requestFailed'),
        invalidResponse: t('productDetail.checkout.invalidResponse')
      });

      codIdempotencyRef.current = '';
      onPageChange('order-confirmation', { orderId: result.orderId });
    } catch (err: any) {
      setCodError(err?.message || t('productDetail.checkout.submitFailed'));
    } finally {
      codSubmittingRef.current = false;
      setCodSubmitting(false);
    }
  };

  const variantSelector = productVariants.length > 0 ? (
    <div className="space-y-3" data-testid="product-variant-selector">
      <div className="flex justify-between items-baseline">
        <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">{t('productDetail.variantHeading')}</h3>
      </div>

      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.finishHeading')}</p>
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          {finishOptions.map((finish) => {
            const active = selectedVariant?.finish === finish;
            return (
              <button
                key={finish}
                type="button"
                aria-pressed={active}
                onClick={() => selectVariantByFinish(finish)}
                className={`cursor-pointer p-2.5 sm:p-3 border rounded-md text-center transition-all focus:outline-hidden ${
                  active
                    ? 'border-champagne-500 bg-luxe-pink-50 text-champagne-600 font-semibold'
                    : 'border-stone-200 hover:border-stone-400 text-stone-700 bg-white'
                }`}
              >
                <span className="block text-[11px] sm:text-xs font-semibold">{t(FINISH_LABEL_KEYS[finish] || finish)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.accentHeading')}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {accentOptions.map((color) => {
            const active = selectedVariant?.color === color;
            return (
              <button
                key={color}
                type="button"
                aria-pressed={active}
                onClick={() => selectVariantByColor(color)}
                className={`cursor-pointer p-2.5 border rounded-md text-center transition-all focus:outline-hidden ${
                  active
                    ? 'border-champagne-500 bg-luxe-pink-50 text-champagne-600 font-semibold'
                    : 'border-stone-200 hover:border-stone-400 text-stone-700 bg-white'
                }`}
              >
                <span className="block text-[11px] font-semibold">{t(ACCENT_LABEL_KEYS[color] || color)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-[10px] text-stone-400 font-sans leading-relaxed">{t('productDetail.variantNote')}</p>
      <p className="text-[11px] text-champagne-700 font-semibold font-sans">
        {t('productDetail.variantSelected', { label: selectedVariantLabel })}
      </p>
    </div>
  ) : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20">
      
      {/* Editorial Backlink */}
      <button
        onClick={() => onPageChange('shop')}
        className="cursor-pointer group flex items-center gap-2 text-xs uppercase tracking-widest text-stone-500 hover:text-champagne-600 font-semibold transition-colors focus:outline-hidden"
      >
        {dir === 'ltr' ? <ArrowLeft size={14} className="group-hover:-translate-x-1 transition-transform" /> : <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />}
        {t('productDetail.back')}
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        
        {/* Left Aspect: Image Gallery Frame */}
        <div className="lg:col-span-7 lg:space-y-4 max-lg:contents">
          
          {/* Mobile Gallery (below 640px) — swipeable snap thumbnail strip */}
          <div className="sm:hidden space-y-3 max-lg:order-1">
            <div className="zoom-frame aspect-square bg-stone-50 border border-champagne-100 rounded-lg overflow-hidden relative">
              <img
                src={galleryImages[activeImageIndex] || galleryImages[0]}
                alt={primaryImageAlt}
                className="zoom-image object-cover w-full h-full"
              />
              {isOutOfStock && (
                <div className="absolute inset-0 bg-white/60 backdrop-blur-xs flex items-center justify-center">
                  <span className="bg-stone-950 text-white text-xs tracking-widest uppercase font-semibold py-2 px-6 shadow-xl">
                    {t('productDetail.soldOutOverlay')}
                  </span>
                </div>
              )}
            </div>

            {galleryImages.length > 1 && (
              <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-1">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveImageIndex(idx)}
                    className={`cursor-pointer shrink-0 w-20 aspect-square bg-stone-50 border rounded-xs overflow-hidden transition-all snap-center ${
                      activeImageIndex === idx
                        ? 'border-champagne-500 ring-1 ring-champagne-500'
                        : 'border-stone-200'
                    }`}
                  >
                    <img src={imgUrl} loading="lazy" alt={`${primaryImageAlt} view ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Desktop / Tablet Gallery (>=640px) — unchanged */}
          <div className="hidden sm:block space-y-4 max-lg:order-1">
            <div className="zoom-frame aspect-square bg-stone-50 border border-champagne-100 rounded-lg overflow-hidden relative">
              <img
                src={galleryImages[activeImageIndex] || galleryImages[0]}
                alt={primaryImageAlt}
                className="zoom-image object-cover w-full h-full"
              />
              {isOutOfStock && (
                <div className="absolute inset-0 bg-white/60 backdrop-blur-xs flex items-center justify-center">
                  <span className="bg-stone-950 text-white text-xs tracking-widest uppercase font-semibold py-2 px-6 shadow-xl">
                    {t('productDetail.soldOutOverlay')}
                  </span>
                </div>
              )}
            </div>

            {galleryImages.length > 1 && (
              <div className="flex gap-4">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveImageIndex(idx)}
                    className={`cursor-pointer w-24 aspect-square bg-stone-50 border rounded-xs overflow-hidden transition-all ${
                      activeImageIndex === idx
                        ? 'border-champagne-500 ring-1 ring-champagne-500'
                        : 'border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    <img src={imgUrl} loading="lazy" alt={`${primaryImageAlt} view ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Complete The Look */}
          <div className="border-t border-champagne-100 pt-6 space-y-4 max-lg:order-7">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
              {t('productDetail.sections.style.heading')}
            </h3>
            <p className="text-xs text-stone-500 font-sans">
              {t('productDetail.sections.style.subtitle')}
            </p>
            {completeTheLook.length > 0 && (
              <div className="rounded-lg border border-stone-200 bg-white p-6 space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                  {completeTheLook.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => handleViewRelated(rec.id)}
                      className="cursor-pointer text-left group bg-white border border-stone-100 rounded-sm overflow-hidden transition-colors hover:border-champagne-300 focus:outline-hidden focus-visible:outline-2 focus-visible:outline-champagne-500 flex flex-col"
                      aria-label={t('productDetail.viewLookItem', { name: getDisplayName(rec) })}
                    >
                      <div className="aspect-square bg-[#FFF9F8] overflow-hidden">
                        <img
                          src={rec.images[0]}
                          alt={getDisplayName(rec)}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        {rec.stock === 0 && !isAvailabilityToConfirm(rec) && (
                          <span className="text-[9px] bg-stone-900 text-white tracking-widest uppercase font-semibold px-2 py-0.5">
                            {t('productDetail.soldOut')}
                          </span>
                        )}
                      </div>
                      <div className="p-3 space-y-1.5 flex flex-col flex-1">
                        <span className="text-[9px] tracking-widest uppercase font-medium text-champagne-500">
                          {getLocalizedCategoryLabel(t, rec.category)}
                        </span>
                        <p className="font-serif text-sm text-stone-800 font-semibold line-clamp-1 group-hover:text-champagne-500 transition-colors">
                          {getDisplayName(rec)}
                        </p>
                        <div className="mt-auto pt-1">
                          <ProductRating rating={rec.rating} reviewsCount={rec.reviews} compact />
                        </div>
                        <p className="font-serif text-stone-950 font-extrabold text-sm">
                          {formatPrice(rec.price)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => onPageChange('shop')}
                    className="cursor-pointer flex items-center justify-center text-center w-full sm:w-auto px-5 py-3.5 text-xs uppercase tracking-widest font-semibold text-champagne-700 hover:text-champagne-600 bg-champagne-50 hover:bg-champagne-100 border border-champagne-100 rounded-sm transition-colors focus:outline-hidden focus-visible:outline-2 focus-visible:outline-champagne-500"
                  >
                    {t('productDetail.sections.style.button')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Recently Purchased */}
          <div className="border-t border-champagne-100 pt-6 space-y-4 max-lg:order-11">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
              {t('productDetail.sections.recently.heading')}
            </h3>
            <p className="text-xs text-stone-500 font-sans">
              {t('productDetail.sections.recently.subtitle')}
            </p>
            <div className="rounded-lg border border-stone-200 bg-[#FAF7F2]/40 p-6 space-y-4">
              <div className="rounded-md bg-white border border-stone-100 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-champagne-100 flex items-center justify-center shrink-0">
                      <span className="text-sm font-semibold text-champagne-700">{t('productDetail.sections.recently.saraInitial')}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-800">{t('productDetail.sections.recently.sara')}</p>
                      <p className="text-xs text-stone-500">{t('productDetail.sections.recently.purchasedItem')}</p>
                    </div>
                  </div>
                  <span className="text-xs text-stone-400 shrink-0">{t('productDetail.sections.recently.hoursAgo', { count: 2 })}</span>
                </div>
              </div>
              <div className="rounded-md bg-white border border-stone-100 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-champagne-100 flex items-center justify-center shrink-0">
                      <span className="text-sm font-semibold text-champagne-700">{t('productDetail.sections.recently.aminaInitial')}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-800 truncate">{t('productDetail.sections.recently.amina')}</p>
                      <p className="text-xs text-stone-500">{t('productDetail.sections.recently.purchasedItem')}</p>
                    </div>
                  </div>
                  <span className="text-xs text-stone-400 shrink-0">{t('productDetail.sections.recently.today')}</span>
                </div>
              </div>
              <div className="rounded-md bg-white border border-stone-100 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-champagne-100 flex items-center justify-center shrink-0">
                      <span className="text-sm font-semibold text-champagne-700">{t('productDetail.sections.recently.khadijaInitial')}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-800 truncate">{t('productDetail.sections.recently.khadija')}</p>
                      <p className="text-xs text-stone-500">{t('productDetail.sections.recently.purchasedItem')}</p>
                    </div>
                  </div>
                  <span className="text-xs text-stone-400 shrink-0">{t('productDetail.sections.recently.yesterday')}</span>
                </div>
              </div>
              <div className="rounded-md bg-white border border-stone-100 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-champagne-100 flex items-center justify-center shrink-0">
                      <span className="text-sm font-semibold text-champagne-700">{t('productDetail.sections.recently.nadiaInitial')}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-800 truncate">{t('productDetail.sections.recently.nadia')}</p>
                      <p className="text-xs text-stone-500">{t('productDetail.sections.recently.purchasedItem')}</p>
                    </div>
                  </div>
                  <span className="text-xs text-stone-400 shrink-0">{t('productDetail.sections.recently.daysAgo', { count: 3 })}</span>
                </div>
              </div>
              <p className="text-xs text-stone-500 text-center leading-relaxed pt-2">
                {t('productDetail.sections.recently.note')}
              </p>
            </div>
          </div>

        </div>

        {/* Right Aspect: Purchasing Controls Portal */}
        <div className="lg:col-span-5 lg:space-y-8 max-lg:contents">
          
          {/* Mobile Header Info (below 640px) — price immediately below the product name */}
          <div className="sm:hidden pb-6 border-b border-champagne-100 flex flex-col gap-2 max-lg:order-2">
            <span className="text-xs tracking-[0.25em] uppercase text-champagne-600 font-semibold font-sans">
              {localizedCategory}
            </span>
            <h1 className="font-serif text-3xl text-stone-950 font-medium leading-tight">
              {translatedName}
            </h1>
            <p
              data-testid="product-price-dh"
              className="font-serif text-4xl sm:text-5xl text-champagne-700 font-extrabold leading-none tracking-tight"
            >
              {formatDhPrice(product.price)}
            </p>
            <div className="flex items-center justify-between pt-1">
              <ProductRating rating={product.rating} reviewsCount={product.reviews} size={14} />
              <button
                onClick={() => setShowShareModal(true)}
                className="cursor-pointer flex items-center gap-1 text-xs tracking-wider text-stone-500 hover:text-champagne-600 transition-colors font-medium"
              >
                <ExternalLink size={12} />
                {t('productDetail.shareButton')}
              </button>
            </div>
            <div className="pt-0.5 space-y-1">
              {!availabilityToConfirm && (isOutOfStock ? (
                <span className="inline-flex items-center text-[10px] uppercase font-mono tracking-wider font-semibold text-stone-500 bg-stone-100 px-2 py-1 rounded-sm">
                  {t('productDetail.soldOut')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-mono tracking-wider font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {t('productDetail.inStock', { count: product.stock })}
                </span>
              ))}
            </div>
          </div>

          {/* Desktop / Tablet Header Info (>=640px) — price immediately below the product name */}
          <div className="hidden sm:block space-y-3 pb-6 border-b border-champagne-100 max-lg:order-2">
            <div className="flex justify-between items-center">
              <span className="text-xs tracking-[0.25em] uppercase text-champagne-600 font-semibold font-sans">
                {localizedCategory}
              </span>
              {!availabilityToConfirm && (isOutOfStock ? (
                <span className="text-[10px] uppercase font-mono tracking-wider font-semibold text-stone-500 bg-stone-100 px-2 py-1 rounded-sm">
                  {t('productDetail.soldOut')}
                </span>
              ) : (
                <span className="text-[10px] uppercase font-mono tracking-wider font-semibold text-stone-400 bg-stone-100 px-2 py-1 rounded-sm">
                  {t('productDetail.inStock', { count: product.stock })}
                </span>
              ))}
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl text-stone-950 font-medium leading-tight">
              {translatedName}
            </h1>

            <p
              data-testid="product-price-dh"
              className="font-serif text-4xl sm:text-5xl text-champagne-700 font-extrabold leading-none tracking-tight"
            >
              {formatDhPrice(product.price)}
            </p>

            <div className="flex items-center justify-between pt-1">
              <ProductRating rating={product.rating} reviewsCount={product.reviews} size={14} />
              <button
                onClick={() => setShowShareModal(true)}
                className="cursor-pointer flex items-center gap-1 text-xs tracking-wider text-stone-500 hover:text-champagne-600 transition-colors font-medium"
              >
                <ExternalLink size={12} />
                {t('productDetail.shareButton')}
              </button>
            </div>
          </div>

          {/* Curated Description */}
          <div className="space-y-2 max-lg:order-3">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">{t('productDetail.artisanStory')}</h3>
            <p className="text-stone-600 text-xs sm:text-sm leading-relaxed font-sans font-normal">
              {translatedDescription}
            </p>
          </div>

          {/* Unified selection + inline COD checkout */}
          <div className="space-y-6 border-t border-champagne-100 pt-6 max-lg:order-4">
            {/* Choose Size or Variant */}
            {variantSelector || (
              <div className="space-y-3">
                <div className="flex justify-between items-baseline">
                  <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">{t('productDetail.sizeHeading')}</h3>
                  <a href="#" className="text-[10px] text-champagne-600 hover:underline hover:text-champagne-700 font-semibold">
                    {t('productDetail.sizingGuide')}
                  </a>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {sizeOptions.map((opt) => (
                    <button
                      key={opt.label}
                      onClick={() => setSelectedSize(opt.label)}
                      className={`cursor-pointer p-3 border rounded-md text-center transition-all focus:outline-hidden ${
                        selectedSize === opt.label
                          ? 'border-champagne-500 bg-luxe-pink-50 text-champagne-600 font-semibold'
                          : 'border-stone-200 hover:border-stone-400 text-stone-700 bg-white'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{opt.label.split(' ')[0]}</span>
                      <span className="text-[9px] text-stone-400 mt-0.5 block">{opt.label.split(' ')[1]}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity + Wishlist */}
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center border border-stone-200 bg-white px-2 py-1 rounded-sm">
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  disabled={isOutOfStock}
                  className="p-2 text-stone-500 hover:text-stone-950 disabled:opacity-30 focus:outline-hidden"
                  aria-label={t('productDetail.decreaseQty')}
                >
                  <Minus size={14} />
                </button>
                <span className="w-8 text-center text-xs font-semibold font-mono">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                  disabled={isOutOfStock || quantity >= maxQuantity}
                  className="p-2 text-stone-500 hover:text-stone-950 disabled:opacity-30 focus:outline-hidden"
                  aria-label={t('productDetail.increaseQty')}
                >
                  <Plus size={14} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                className={`cursor-pointer p-3 border rounded-sm transition-all focus:outline-hidden ${
                  isFavorite ? 'border-champagne-500 text-champagne-500 bg-champagne-50' : 'border-stone-200 hover:border-stone-400 text-stone-400'
                }`}
                title={t('productDetail.addToWishlist')}
                aria-label={t('productDetail.addToWishlist')}
              >
                <Heart size={16} className={isFavorite ? 'fill-champagne-500' : ''} />
              </button>
            </div>

            {/* Secondary Add to Bag action — global cart is unchanged by direct orders */}
            <button
              type="button"
              onClick={handleAddToBag}
              disabled={isOutOfStock}
              className={`cursor-pointer w-full min-h-[52px] px-6 tracking-widest text-xs uppercase font-medium border transition-all duration-300 flex items-center justify-center gap-2 focus:outline-hidden active:scale-[0.99] ${
                isOutOfStock
                  ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed'
                  : 'bg-white text-stone-900 border-stone-300 hover:border-champagne-500 hover:text-champagne-700'
              }`}
            >
              <ShoppingBag size={16} />
              {isOutOfStock ? t('productDetail.soldOut') : t('productDetail.addToCart')}
            </button>

            {addedMessage && (
              <div className="text-center bg-emerald-50 text-emerald-800 text-xs py-2 rounded-sm border border-emerald-100 font-sans tracking-wide">
                {t('productDetail.added')}
              </div>
            )}

            {availabilityToConfirm && (
              <p className="text-[11px] leading-relaxed text-champagne-700 bg-champagne-50 border border-champagne-100 px-3 py-2 font-sans">
                {t('productDetail.checkout.availabilityNote')}
              </p>
            )}

            {/* Compact order summary */}
            <div data-testid="order-summary" className="rounded-lg border border-champagne-100 bg-white p-4 sm:p-5 space-y-4">
              <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
                {t('productDetail.checkout.summaryHeading')}
              </h3>

              <div className="flex gap-3">
                <img
                  src={galleryImages[activeImageIndex] || galleryImages[0]}
                  alt={primaryImageAlt}
                  loading="lazy"
                  className="w-16 h-16 rounded-sm border border-stone-100 object-cover shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-serif text-sm text-stone-900 font-semibold leading-snug">{translatedName}</p>
                  <p className="text-[11px] text-stone-500 font-sans">
                    {t('productDetail.checkout.selectedLabel')}: {selectedOrderLabel}
                  </p>
                  <p className="text-[11px] text-stone-500 font-sans">
                    {t('productDetail.checkout.quantityLabel')}: {quantity}
                  </p>
                  <p className="text-[11px] text-stone-500 font-sans">
                    {t('productDetail.checkout.unitPriceLabel')}:{' '}
                    <span data-testid="product-unit-price-dh" className="font-semibold text-stone-800">
                      {formatDhPrice(product.price)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="space-y-2 border-t border-stone-100 pt-3 text-xs font-sans">
                <div className="flex justify-between gap-3 text-stone-500">
                  <span>{t('productDetail.checkout.subtotalLabel')}</span>
                  <span className="font-semibold text-stone-800">{formatDhPrice(orderSubtotalDh)}</span>
                </div>
                <div className="flex justify-between gap-3 text-stone-500">
                  <span>{t('productDetail.checkout.shippingLabel')}</span>
                  <span className="font-semibold text-emerald-700">{t('productDetail.checkout.shippingFree')}</span>
                </div>
                <div className="flex justify-between items-baseline gap-3 border-t border-dashed border-champagne-100 pt-2">
                  <span className="text-xs uppercase tracking-widest text-stone-700 font-semibold">
                    {t('productDetail.checkout.totalLabel')}
                  </span>
                  <span data-testid="product-total-dh" className="font-serif text-2xl text-champagne-700 font-extrabold">
                    {formatDhPrice(orderTotalDh)}
                  </span>
                </div>
              </div>
            </div>

            {/* Inline Cash on Delivery form */}
            <form onSubmit={handleCodSubmit} data-testid="direct-cod-form" className="rounded-lg border border-champagne-200 bg-[#FFFDFB] p-4 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
                  {t('productDetail.checkout.heading')}
                </h3>
                <p className="text-[11px] leading-relaxed text-stone-500 font-sans">
                  {t('productDetail.checkout.codNote')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.nameLabel')}</span>
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={codCustomerName}
                    onChange={(e) => setCodCustomerName(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.phoneLabel')}</span>
                  <input
                    type="tel"
                    required
                    autoComplete="tel"
                    value={codCustomerPhone}
                    onChange={(e) => setCodCustomerPhone(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.emailLabel')}</span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={codCustomerEmail}
                    onChange={(e) => setCodCustomerEmail(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.countryLabel')}</span>
                  <input
                    type="text"
                    required
                    autoComplete="country-name"
                    value={codCustomerCountry}
                    onChange={(e) => setCodCustomerCountry(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.cityLabel')}</span>
                  <input
                    type="text"
                    required
                    autoComplete="address-level2"
                    value={codCustomerCity}
                    onChange={(e) => setCodCustomerCity(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.apartmentLabel')}</span>
                  <input
                    type="text"
                    autoComplete="address-line2"
                    value={codCustomerApartment}
                    onChange={(e) => setCodCustomerApartment(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5 sm:col-span-2">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.streetLabel')}</span>
                  <input
                    type="text"
                    required
                    autoComplete="address-line1"
                    value={codCustomerStreet}
                    onChange={(e) => setCodCustomerStreet(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
                  />
                </label>

                <label className="block space-y-1.5 sm:col-span-2">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">{t('productDetail.checkout.notesLabel')}</span>
                  <textarea
                    rows={3}
                    value={codOrderNotes}
                    onChange={(e) => setCodOrderNotes(e.target.value)}
                    className="w-full bg-white text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 resize-y"
                  />
                </label>
              </div>

              {codError && (
                <p role="alert" className="text-xs text-rose-600 font-semibold font-sans">
                  {codError}
                </p>
              )}

              <button
                type="submit"
                data-testid="commander-cta"
                disabled={codSubmitting || isOutOfStock}
                aria-busy={codSubmitting}
                className={`cursor-pointer w-full min-h-[60px] px-6 tracking-widest text-xs sm:text-sm uppercase font-bold shadow-lg transition-all duration-300 flex items-center justify-center gap-3 focus:outline-hidden active:scale-[0.99] ${
                  codSubmitting || isOutOfStock
                    ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                    : 'bg-champagne-500 hover:bg-champagne-600 text-white'
                }`}
              >
                {codSubmitting && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
                )}
                {t('productDetail.checkout.commandButton', { total: formatDhAmount(orderTotalDh) })}
              </button>

              <div className="h-20 sm:hidden" aria-hidden="true" />
            </form>
          </div>

          {/* Trust Badges */}
          <div className="max-lg:order-5">
            <Suspense fallback={<div className="border border-stone-200 rounded-lg p-4 h-[168px] animate-pulse bg-stone-50" />}>
              <TrustBadges />
            </Suspense>
          </div>

          {/* Technical Spec List */}
          <div className="border-t border-champagne-100 pt-6 space-y-4 max-lg:order-6">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">{t('productDetail.specs')}</h3>
            <div className="grid grid-cols-2 gap-y-3 gap-x-6 text-xs font-sans">
              <div className="flex justify-between border-b border-stone-50 pb-1.5">
                <span className="text-stone-400">{t('productDetail.material')}</span>
                <span className="text-stone-700 font-medium">{localizedProduct.material || t('productDetail.materialValue')}</span>
              </div>
              <div className="flex justify-between border-b border-stone-50 pb-1.5">
                <span className="text-stone-400">{t('productDetail.finish')}</span>
                <span className="text-stone-700 font-medium">{localizedProduct.color || t('productDetail.finishValue')}</span>
              </div>
              <div className="flex justify-between border-b border-stone-50 pb-1.5">
                <span className="text-stone-400">{t('productDetail.collection')}</span>
                <span className="text-stone-700 font-medium">{t('productDetail.collectionValue')}</span>
              </div>
              <div className="flex justify-between border-b border-stone-50 pb-1.5">
                <span className="text-stone-400">{t('productDetail.style')}</span>
                <span className="text-stone-700 font-medium">{t('productDetail.styleValue')}</span>
              </div>
            </div>
          </div>

          {/* Jewelry Care Guide */}
          <div className="border-t border-champagne-100 pt-6 space-y-4 max-lg:order-8">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
              {t('productDetail.sections.care.heading')}
            </h3>
            <p className="text-xs text-stone-500 font-sans">
              {t('productDetail.sections.care.subtitle')}
            </p>
            <div className="rounded-lg border border-stone-200 bg-[#FAF7F2]/40 p-6 space-y-5">
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.care.storeTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.care.storeDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.care.chemTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.care.chemDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.care.cleanTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.care.cleanDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.care.waterTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.care.waterDesc')}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Our Promise */}
          <div className="border-t border-champagne-100 pt-6 space-y-4 max-lg:order-9">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
              {t('productDetail.sections.promise.heading')}
            </h3>
            <p className="text-xs text-stone-500 font-sans">
              {t('productDetail.sections.promise.subtitle')}
            </p>
            <div className="rounded-lg border border-stone-200 bg-[#FAF7F2]/40 p-6 space-y-5">
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.promise.materialsTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.promise.materialsDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.promise.handTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.promise.handDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.promise.packagingTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.promise.packagingDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.promise.supportTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.promise.supportDesc')}</p>
                </div>
              </div>
              <p className="text-sm text-stone-500 leading-relaxed">
                {t('productDetail.sections.promise.closing')}
              </p>
            </div>
          </div>

          {/* Estimated Delivery */}
          <div className="border-t border-champagne-100 pt-6 space-y-4 max-lg:order-10">
            <h3 className="text-xs tracking-widest uppercase text-stone-800 font-semibold">
              {t('productDetail.sections.delivery.heading')}
            </h3>
            <p className="text-xs text-stone-500 font-sans">
              {t('productDetail.sections.delivery.subtitle')}
            </p>
            <div className="rounded-lg border border-stone-200 bg-white p-6 space-y-5">
              <div className="flex items-start gap-4">
                <Truck size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.delivery.casablancaTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.delivery.casablancaDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Truck size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.delivery.otherTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.delivery.otherDesc')}</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Truck size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-stone-900">{t('productDetail.sections.delivery.trackingTitle')}</p>
                  <p className="text-sm text-stone-500">{t('productDetail.sections.delivery.trackingDesc')}</p>
                </div>
              </div>
              <div className="rounded-md bg-champagne-50 border border-champagne-100 p-4">
                <div className="flex items-center gap-3">
                  <CheckCircle size={20} className="text-champagne-500 shrink-0" aria-hidden="true" />
                  <p className="text-sm text-stone-600">{t('productDetail.sections.delivery.note')}</p>
                </div>
              </div>
            </div>
          </div>

        </div>
      </div>

      {/* FAQ Accordion Section */}
      <section className="border-t border-champagne-100 pt-10 sm:pt-16 pb-4">
        <div className="text-center mb-6 sm:mb-10">
          <span className="text-[10px] tracking-[0.2em] uppercase text-champagne-500 font-medium font-sans">
            {t('productDetail.faq.title')}
          </span>
        </div>
        <div className="max-w-2xl mx-auto">
          <Suspense fallback={<div className="space-y-4"><div className="h-12 bg-stone-50 animate-pulse rounded" /><div className="h-12 bg-stone-50 animate-pulse rounded" /><div className="h-12 bg-stone-50 animate-pulse rounded" /></div>}>
            {/* Compact accordion headers below 640px; preserve >=44px touch targets */}
            <div className="[&_button]:py-3 sm:[&_button]:py-4 [&_button]:gap-2 sm:[&_button]:gap-4 [&_button>span]:min-w-0 [&_button>span]:break-words">
              <FAQAccordion />
            </div>
          </Suspense>
        </div>
      </section>

      {/* Customer Reviews Section */}
      <section className="border-t border-champagne-100 pt-10 sm:pt-16 pb-4 space-y-6 sm:space-y-8">
        <div className="text-center mb-1 sm:mb-2">
          <span className="text-[10px] tracking-[0.2em] uppercase text-champagne-500 font-medium font-sans">
            {t('reviewsPage.heading')}
          </span>
        </div>
        <div className="max-w-2xl mx-auto space-y-6 sm:space-y-8">
          <Suspense fallback={<div className="h-8 bg-stone-50 animate-pulse rounded w-48 mx-auto" />}>
            <ReviewSummary averageRating={averageRating} totalReviews={totalReviews} />
          </Suspense>
          <div className="min-w-0">
            <Suspense fallback={<div className="space-y-4"><div className="h-24 bg-stone-50 animate-pulse rounded" /><div className="h-24 bg-stone-50 animate-pulse rounded" /></div>}>
              <ReviewList reviews={reviews} />
            </Suspense>
          </div>
          <Suspense fallback={<div className="h-48 bg-stone-50 animate-pulse rounded" />}>
            <ReviewForm productId={product.id} onSuccess={fetchReviews} />
          </Suspense>
        </div>
      </section>

      {/* You May Also Like Section */}
      {recommendations.length > 0 && (
        <section className="space-y-8 border-t border-champagne-100 pt-16">
          <div className="text-center">
            <span className="text-[10px] tracking-[0.2em] uppercase text-champagne-500 font-medium font-sans">
              {t('productDetail.recommendations')}
            </span>
            <h2 className="font-serif text-2xl text-stone-950 mt-1 font-medium">{t('productDetail.youMayAlsoLike')}</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
            {recommendations.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                onViewDetails={handleViewRelated}
                onAddToCartDirect={handleQuickAdd}
                wishlist={wishlist}
                onToggleWishlist={onToggleWishlist}
              />
            ))}
          </div>
        </section>
      )}

      {/* Recently Viewed Section */}
      {recentlyViewedProducts.length > 0 && (
        <section className="space-y-8 border-t border-champagne-100 pt-16">
          <div className="text-center">
            <span className="text-[10px] tracking-[0.2em] uppercase text-champagne-500 font-medium font-sans">
              {t('productDetail.recentlyViewed')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
            {recentlyViewedProducts.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                onViewDetails={handleViewRelated}
                onAddToCartDirect={handleQuickAdd}
                wishlist={wishlist}
                onToggleWishlist={onToggleWishlist}
              />
            ))}
          </div>
        </section>
      )}

      <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"><div className="animate-spin h-8 w-8 border-2 border-champagne-500 border-t-transparent rounded-full" /></div>}>
        <ShareModal
          isOpen={showShareModal}
          onClose={() => setShowShareModal(false)}
          productName={translatedName}
          productUrl={typeof window !== 'undefined' ? window.location.href : ''}
        />
      </Suspense>

      {productSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema) }}
        />
      )}

    </div>
  );
}
