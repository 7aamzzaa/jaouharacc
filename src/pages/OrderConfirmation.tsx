import { useEffect, useState } from 'react';
import { Check, CheckCircle, Copy, Loader2, MessageCircle } from 'lucide-react';
import { useTranslation } from '../i18n';
import type { PublicOrder } from '../types';
import { readOrderAccessCode } from '../utils/orderAccess';

interface OrderConfirmationProps {
  onPageChange: (pageName: string, params?: any) => void;
}

export default function OrderConfirmation({ onPageChange }: OrderConfirmationProps) {
  const { t } = useTranslation();
  const urlParams = new URLSearchParams(window.location.search);
  const orderId = urlParams.get('orderId') || '';
  // The access code is read from session storage, never from the URL.
  const accessCode = readOrderAccessCode(orderId);

  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const estimatedDelivery = t('orderConfirmation.estimatedDelivery');

  useEffect(() => {
    document.title = t('orderConfirmation.seoTitle');
    if (!orderId) {
      setError(t('orderConfirmation.missingId'));
      setLoading(false);
      return;
    }
    if (!accessCode) {
      setError(t('orderConfirmation.missingAccessCode'));
      setLoading(false);
      return;
    }
    fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
      headers: { 'X-Order-Access-Token': accessCode },
      cache: 'no-store'
    })
      .then(res => {
        if (!res.ok) throw new Error(t('orderConfirmation.notFound'));
        return res.json();
      })
      .then((data: PublicOrder) => {
        setOrder(data);
        setLoading(false);
      })
      .catch(err => {
        setError(err.message);
        setLoading(false);
      });
  }, [orderId, accessCode]);

  const copyAccessCode = async () => {
    try {
      await navigator.clipboard.writeText(accessCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="text-center space-y-4">
          <Loader2 size={40} className="animate-spin text-champagne-500 mx-auto" />
          <p className="text-stone-400 text-sm">{t('orderConfirmation.loading')}</p>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="text-center space-y-6 max-w-md">
          <div className="w-16 h-16 bg-rose-50 border border-rose-100 rounded-full flex items-center justify-center text-rose-500 mx-auto">
            <span className="text-2xl font-serif">!</span>
          </div>
          <p className="text-stone-500 text-sm">{error || t('orderConfirmation.error')}</p>
          <button onClick={() => onPageChange('shop')} className="bg-stone-900 hover:bg-champagne-600 text-white text-xs uppercase tracking-widest px-8 py-4 font-semibold transition-colors cursor-pointer">
            {t('orderConfirmation.continueShopping')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-lg w-full mx-auto text-center space-y-8 animate-fade-in">

        {/* Success Icon */}
        <div className="w-20 h-20 bg-emerald-50 border-2 border-emerald-200 rounded-full flex items-center justify-center text-emerald-600 mx-auto">
          <CheckCircle size={44} strokeWidth={1.5} />
        </div>

        {/* Title */}
        <h1 className="font-serif text-3xl sm:text-4xl text-stone-900 font-semibold tracking-wide">
          {t('orderConfirmation.heading')}
        </h1>

        {/* Message */}
        <p className="text-stone-600 text-sm leading-relaxed max-w-sm mx-auto">
          {t('orderConfirmation.message')}
        </p>

        {/* Order ID */}
        <div className="bg-white border border-champagne-100 rounded-lg p-6 space-y-1">
          <span className="text-[10px] uppercase tracking-widest text-stone-400 font-semibold block">
            {t('orderConfirmation.orderId')}
          </span>
          <span className="font-mono text-sm font-bold text-stone-900 tracking-wide">
            {order.id}
          </span>
        </div>

        {/* One-time access code */}
        <div className="bg-champagne-50/50 border border-champagne-100 rounded-lg p-6 space-y-3">
          <span className="text-[10px] uppercase tracking-widest text-stone-400 font-semibold block">
            {t('orderConfirmation.accessCodeLabel')}
          </span>
          <div className="flex items-center justify-center gap-2">
            <code className="font-mono text-xs sm:text-sm font-bold text-stone-900 break-all select-all">
              {accessCode}
            </code>
            <button
              type="button"
              onClick={copyAccessCode}
              className="inline-flex items-center gap-1 rounded-sm border border-champagne-200 bg-white px-3 py-2 text-[10px] uppercase tracking-widest text-stone-600 hover:border-champagne-400 hover:text-stone-900 transition-colors cursor-pointer"
              aria-label={t('orderConfirmation.copyAccessCode')}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? t('orderConfirmation.copied') : t('orderConfirmation.copyAccessCode')}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-stone-500">
            {t('orderConfirmation.accessCodeHelp')}
          </p>
        </div>

        {/* Estimated Delivery */}
        <div className="bg-champagne-50/50 border border-champagne-100 rounded-lg p-5 space-y-1">
          <span className="text-[10px] uppercase tracking-widest text-stone-400 font-semibold block">
            {t('orderConfirmation.estimatedDeliveryLabel')}
          </span>
          <p className="text-stone-700 text-sm font-medium">
            {estimatedDelivery}
          </p>
        </div>

        {/* Continue Shopping Button */}
        <button
          onClick={() => onPageChange('shop')}
          className="cursor-pointer w-full sm:w-auto bg-stone-900 hover:bg-champagne-600 text-white font-sans tracking-widest text-xs uppercase font-medium px-12 py-4 transition-colors duration-300"
        >
          {t('orderConfirmation.continueShopping')}
        </button>

        {/* Contact on WhatsApp Button */}
        <a
          href={`https://wa.me/212605091987?text=${encodeURIComponent(
            `السلام عليكم،\n\nلقد أكملت طلبي بنجاح.\n\nرقم الطلب: ${order.id}\n\nأنتظر تأكيد طلبي، شكراً لكم.`
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="cursor-pointer inline-flex items-center justify-center gap-2 w-full sm:w-auto bg-[#25D366] hover:bg-[#128C7E] text-white font-sans tracking-widest text-xs uppercase font-medium px-12 py-4 transition-colors duration-300 rounded-sm"
        >
          <MessageCircle size={16} />
          {t('orderConfirmation.contactWhatsapp')}
        </a>

      </div>
    </div>
  );
}
