import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, Quote, Star } from 'lucide-react';
import { useTranslation } from '../../i18n';
import {
  getReviewInitials,
  hasCarouselNavigation,
  shouldShowCarousel,
  type CarouselReview,
} from '../../data/reviewCarousel';

interface ReviewCarouselProps {
  reviews: CarouselReview[];
  isDemo?: boolean;
  className?: string;
}

const STAR_COUNT = 5;

function formatReviewDate(value: string | undefined, locale: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short' }).format(date);
}

export default function ReviewCarousel({ reviews, isDemo = false, className = '' }: ReviewCarouselProps) {
  const { t, lang, dir } = useTranslation();
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const slideId = useId();
  const reviewSignature = reviews.map((review) => review.id).join('|');

  useEffect(() => {
    setIndex(0);
    setDirection('next');
  }, [reviewSignature]);

  if (!shouldShowCarousel(reviews.length)) return null;

  const activeIndex = Math.min(index, reviews.length - 1);
  const activeReview = reviews[activeIndex];
  const reviewDate = formatReviewDate(activeReview.createdAt, lang);
  const hasNavigation = hasCarouselNavigation(reviews.length);
  const PreviousIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;

  const goTo = (targetIndex: number, nextDirection: 'next' | 'prev') => {
    setDirection(nextDirection);
    setIndex((targetIndex + reviews.length) % reviews.length);
  };

  const showPrevious = () => goTo(activeIndex - 1, 'prev');
  const showNext = () => goTo(activeIndex + 1, 'next');

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!hasNavigation) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (dir === 'rtl') showNext();
      else showPrevious();
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (dir === 'rtl') showPrevious();
      else showNext();
    }
  };

  return (
    <section
      className={`relative rounded-2xl focus:outline-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-champagne-500 ${className}`}
      aria-label={t('reviewsPage.heading')}
      aria-roledescription="carousel"
      data-testid="product-review-carousel"
      data-review-demo={isDemo ? 'true' : 'false'}
      onKeyDown={handleKeyDown}
      tabIndex={hasNavigation ? 0 : undefined}
    >
      <div className="relative overflow-hidden rounded-2xl border border-champagne-200/80 bg-white p-4 shadow-[0_18px_44px_-34px_rgba(197,160,89,0.85)]">
        <Quote
          className="absolute end-4 top-4 text-champagne-400/20"
          size={42}
          strokeWidth={1.25}
          aria-hidden="true"
        />

        <div id={slideId} className="relative" aria-live="polite" aria-atomic="true">
          <div
            key={`${activeReview.id}-${activeIndex}`}
            className="review-carousel-slide"
            data-direction={direction}
            role="group"
            aria-roledescription="slide"
            aria-label={t('reviewsPage.carousel.reviewOf', {
              index: activeIndex + 1,
              total: reviews.length,
            })}
          >
            <div className="flex items-start gap-3">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-700 to-emerald-900 font-serif text-sm font-semibold tracking-wide text-champagne-50 ring-1 ring-champagne-300/70"
                aria-hidden="true"
              >
                {getReviewInitials(activeReview.customerName)}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate font-sans text-xs font-semibold text-stone-800">
                  {activeReview.customerName}
                </p>
                <div
                  className="mt-1 flex items-center gap-0.5"
                  role="img"
                  aria-label={t('reviewsPage.carousel.ratingLabel', { rating: activeReview.rating })}
                >
                  {Array.from({ length: STAR_COUNT }).map((_, starIndex) => (
                    <Star
                      key={starIndex}
                      size={11}
                      className={
                        starIndex < activeReview.rating
                          ? 'fill-champagne-500 text-champagne-500'
                          : 'text-stone-300'
                      }
                      aria-hidden="true"
                    />
                  ))}
                </div>
              </div>
            </div>

            <blockquote className="mt-2.5 font-sans text-[13px] leading-relaxed text-stone-600">
              “{activeReview.comment}”
            </blockquote>

            {isDemo ? (
              <div className="mt-2.5">
                <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium leading-relaxed text-champagne-700">
                  <span className="h-1 w-1 rounded-full bg-champagne-500" aria-hidden="true" />
                  {t('reviewsPage.carousel.exampleLabel')}
                </span>
              </div>
            ) : reviewDate ? (
              <div className="mt-2.5 text-end font-sans text-[10px] tracking-[0.08em] text-stone-500">
                <time dateTime={activeReview.createdAt}>{reviewDate}</time>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {hasNavigation && (
        <div className="mt-2.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={showPrevious}
            aria-label={t('reviewsPage.carousel.previous')}
            aria-controls={slideId}
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-champagne-200 text-champagne-700 transition-colors hover:border-champagne-400 hover:bg-champagne-50 focus:outline-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-champagne-500"
          >
            <PreviousIcon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>

          <div className="flex items-center justify-center gap-0.5">
            {reviews.map((review, dotIndex) => (
              <button
                key={review.id}
                type="button"
                onClick={() => goTo(dotIndex, dotIndex >= activeIndex ? 'next' : 'prev')}
                aria-label={t('reviewsPage.carousel.goToReview', {
                  index: dotIndex + 1,
                  total: reviews.length,
                })}
                aria-controls={slideId}
                aria-current={dotIndex === activeIndex ? 'true' : undefined}
                className="group flex h-6 w-6 cursor-pointer items-center justify-center rounded-full focus:outline-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-champagne-500"
              >
                <span
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    dotIndex === activeIndex
                      ? 'w-5 bg-champagne-500'
                      : 'w-1.5 bg-stone-300 group-hover:bg-champagne-300'
                  }`}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={showNext}
            aria-label={t('reviewsPage.carousel.next')}
            aria-controls={slideId}
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-champagne-200 text-champagne-700 transition-colors hover:border-champagne-400 hover:bg-champagne-50 focus:outline-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-champagne-500"
          >
            <NextIcon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
