import { MessageCircle, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { useTranslation } from '../i18n';

export default function TrackOrder() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-[70vh] flex items-center justify-center bg-gradient-to-b from-stone-50/70 to-white px-4 py-14 sm:py-20">
      <div className="w-full max-w-xl space-y-9 text-center animate-fade-in">

        <div className="space-y-3">
          <span className="block font-sans text-[10px] font-medium uppercase tracking-[0.35em] text-champagne-600">
            {t('trackOrder.label')}
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-wide text-stone-900">
            {t('trackOrder.heading')}
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-stone-600 font-sans">
            {t('trackOrder.desc')}
          </p>
        </div>

        <div className="mx-auto max-w-md space-y-5 rounded-sm border border-champagne-150 bg-white/90 px-8 py-8 shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-champagne-150 bg-champagne-50 text-champagne-600">
            <ShieldCheck size={22} strokeWidth={1.5} aria-hidden="true" />
          </div>
          <p className="text-xs leading-relaxed text-stone-600 font-sans">
            {t('trackOrder.help')}
          </p>

          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <a
              href={`https://wa.me/212605091987?text=${encodeURIComponent(t('trackOrder.whatsappMessage'))}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('trackOrder.contactWhatsapp')}
              className="focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-sm bg-[#25D366] px-8 py-4 font-sans text-xs font-medium uppercase tracking-widest text-white transition-colors duration-300 hover:bg-[#128C7E]"
            >
              <MessageCircle size={16} aria-hidden="true" />
              {t('trackOrder.contactWhatsapp')}
            </a>

            <button
              type="button"
              onClick={() => navigate('/contact')}
              className="focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-champagne-400 focus-visible:ring-offset-2 cursor-pointer w-full sm:w-auto rounded-sm border border-champagne-200 bg-white px-8 py-4 font-sans text-xs font-medium uppercase tracking-widest text-stone-900 transition-colors duration-300 hover:border-champagne-400 hover:bg-champagne-50"
            >
              {t('trackOrder.contactSupport')}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
