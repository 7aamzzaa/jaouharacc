import { Product } from '../../types';
import { useCurrency } from '../../CurrencyContext';
import { useTranslation } from '../../i18n';
import { getDisplayCompareAtPrice } from '../../data/productPricing';
import { getLocalizedCategoryLabel, getProductLocalizedFields } from '../../i18n/productTranslations';

interface SearchResultCardProps {
  product: Product;
  onClick: () => void;
}

export default function SearchResultCard({ product, onClick }: SearchResultCardProps) {
  const { formatPrice } = useCurrency();
  const { t, lang } = useTranslation();
  const localized = getProductLocalizedFields(product, lang);
  const categoryLabel = getLocalizedCategoryLabel(t, product.category);
  const compareAtPrice = getDisplayCompareAtPrice(product);

  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-champagne-50/60 transition-colors text-start cursor-pointer border-b border-champagne-100/50 last:border-b-0"
    >
      <div className="w-12 h-12 rounded-lg bg-[#FFF9F8] flex-shrink-0 overflow-hidden border border-champagne-100">
        <img
          src={product.images[0]}
          alt={localized.name}
          loading="lazy"
          className="w-full h-full object-cover"
        />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-serif text-sm text-stone-800 truncate font-semibold">{localized.name}</p>
        <p className="text-[10px] tracking-widest uppercase text-champagne-500 font-medium truncate">{categoryLabel}</p>
      </div>
      <div className="flex max-w-[45%] flex-shrink-0 flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
        <span className="font-serif text-sm text-stone-950 font-bold">
          {formatPrice(product.price)}
        </span>
        {compareAtPrice !== null && (
          <del
            className="text-[10px] text-stone-500 line-through decoration-stone-400"
            aria-label={`${t('common.compareAtPrice')} ${formatPrice(compareAtPrice)}`}
          >
            <span className="sr-only">{t('common.compareAtPrice')} </span>
            {formatPrice(compareAtPrice)}
          </del>
        )}
      </div>
    </button>
  );
}
