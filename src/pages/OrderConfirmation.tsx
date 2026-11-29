import { useEffect } from 'react';
import { Check, MessageCircle } from 'lucide-react';

import { useTranslation } from '../i18n';

interface OrderConfirmationProps {
  onPageChange: (pageName: string, params?: any) => void;
}

export default function OrderConfirmation({ onPageChange }: OrderConfirmationProps) {
  const { t } = useTranslation();
  const orderId = new URLSearchParams(window.location.search).get('orderId') || '';

  useEffect(() => {
    document.title = t('orderConfirmation.seoTitle');
  }, [t]);

  return (
    <div className="min-h-[80vh] flex items-center justify-center bg-gradient-to-b from-stone-50/70 to-white px-4 py-14 sm:py-20">
      <div className="w-full max-w-xl text-center space-y-9 animate-fade-in">

        <div role="status" aria-live="polite" className="flex justify-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600 shadow-[0_0_0_8px_rgba(16,185,129,0.06)]">
            <Check size={40} strokeWidth={1.5} aria-hidden="true" />
          </div>
        </div>

        <div className="space-y-3">
          <span className="block font-sans text-[10px] font-medium uppercase tracking-[0.35em] text-champagne-600">
            CCJAOUHARA
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-wide text-stone-900">
            {t('orderConfirmation.heading')}
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-stone-600 font-sans">
            {t('orderConfirmation.message')}
          </p>
        </div>

        {orderId ? (
          <div className="mx-auto max-w-md rounded-sm border border-champagne-150 bg-white/90 px-8 py-6 shadow-xs">
            <span className="block font-sans text-[10px] font-semibold uppercase tracking-[0.28em] text-stone-400">
              {t('orderConfirmation.orderId')}
            </span>
            <p className="mt-2 break-all font-serif text-lg tracking-wide text-stone-900">
              {orderId}
            </p>
          </div>
        ) : (
          <p className="text-xs text-stone-500 font-sans">{t('orderConfirmation.missingId')}</p>
        )}

        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => onPageChange('shop')}
            className="focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-champagne-400 focus-visible:ring-offset-2 cursor-pointer w-full sm:w-auto rounded-sm bg-stone-900 px-10 py-4 font-sans text-xs font-medium uppercase tracking-widest text-white transition-colors duration-300 hover:bg-champagne-600"
          >
            {t('orderConfirmation.continueShopping')}
          </button>

          <a
            href={orderId
              ? `https://wa.me/212605091987?text=${encodeURIComponent(t('orderConfirmation.whatsappMessage', { orderId }))}`
              : `https://wa.me/212605091987?text=${encodeURIComponent(t('trackOrder.whatsappMessage'))}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('orderConfirmation.contactWhatsapp')}
            className="focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-sm bg-[#25D366] px-10 py-4 font-sans text-xs font-medium uppercase tracking-widest text-white transition-colors duration-300 hover:bg-[#128C7E]"
          >
            <MessageCircle size={16} aria-hidden="true" />
            {t('orderConfirmation.contactWhatsapp')}
          </a>
        </div>

      </div>
    </div>
  );
}
