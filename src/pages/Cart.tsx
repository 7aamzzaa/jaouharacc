import React, { useState, useRef, useEffect } from 'react';
import { Trash2, ShoppingBag, ArrowLeft, ArrowRight, ShieldCheck, RefreshCw, Minus, Plus } from 'lucide-react';
import { CartItem } from '../types';
import { createCodOrderIdempotencyKey, hasRequiredCodFields, submitCodOrder } from '../utils/orderSubmission';
import { useTranslation } from '../i18n';
import { getVariantLabelFromFields } from '../i18n/variantLabels';
import { useCurrency } from '../CurrencyContext';
import { CONSENT_CHANGED_EVENT } from '../config/analytics';
import {
  stableMetaEventId,
  trackMetaInitiateCheckout,
  trackMetaOrderPlaced,
} from '../analytics/metaPixel';

interface CartProps {
  cart: CartItem[];
  onUpdateQuantity: (id: string, newQuantity: number) => void;
  onRemoveItem: (id: string) => void;
  onPageChange: (pageName: string, params?: any) => void;
  onClearCart: () => void;
}

export default function Cart({ cart, onUpdateQuantity, onRemoveItem, onPageChange, onClearCart }: CartProps) {
  const { formatPrice } = useCurrency();
  const { t, dir } = useTranslation();
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerEmail, setCustomerEmail] = useState<string>('');
  const [customerCountry, setCustomerCountry] = useState<string>('Morocco 🇲🇦');
  const [customerCity, setCustomerCity] = useState<string>('');
  const [customerStreet, setCustomerStreet] = useState<string>('');
  const [customerApartment, setCustomerApartment] = useState<string>('');
  const [orderNotes, setOrderNotes] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('cod');
  const [checkoutLoading, setCheckoutLoading] = useState<boolean>(false);
  const [formError, setFormError] = useState<string>('');
  // Idempotency key: generated once per checkout attempt and reused on retry,
  // so a duplicate/retried submission maps to the same order server-side.
  const idempotencyKeyRef = useRef<string>('');

  // Calculations
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shippingCharge = 0; // shipping is free by business rule
  const grandTotal = subtotal + shippingCharge;

  // The cart page is the checkout start. Emit one InitiateCheckout per cart
  // signature. A stable event ID suppresses duplicates from rerenders and
  // StrictMode; a consent-change listener covers a late marketing opt-in.
  useEffect(() => {
    const sendInitiateCheckout = () => {
      if (cart.length === 0) return;
      trackMetaInitiateCheckout({
        contents: cart.map((item) => ({
          id: item.variant_id || item.product_id,
          quantity: item.quantity,
          item_price: item.price,
        })),
        value: grandTotal,
        numItems: cart.reduce((sum, item) => sum + item.quantity, 0),
        eventId: stableMetaEventId('initiatecheckout', [
          'cart',
          ...cart.map((item) => `${item.id}x${item.quantity}`),
        ]),
      });
    };

    sendInitiateCheckout();
    window.addEventListener(CONSENT_CHANGED_EVENT, sendInitiateCheckout);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, sendInitiateCheckout);
    // Intentionally scoped to the mounted cart page; one event per checkout visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Submit order directly to database
  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (cart.length === 0) {
      setFormError(t('cart.errorEmpty'));
      return;
    }
    if (!hasRequiredCodFields({
      customerName,
      customerPhone,
      customerEmail,
      customerCountry,
      customerCity,
      customerStreet,
      customerApartment,
      orderNotes
    })) {
      setFormError(t('cart.errorNameEmail'));
      return;
    }

    setCheckoutLoading(true);

    try {
      // Reuse the same key for this checkout attempt so browser retries and
      // double-clicks cannot create duplicate orders. Reset after success.
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = createCodOrderIdempotencyKey();
      }

      const result = await submitCodOrder({
        customer: {
          customerName,
          customerPhone,
          customerEmail,
          customerCountry,
          customerCity,
          customerStreet,
          customerApartment,
          orderNotes
        },
        items: cart.map((item) => ({
          product_id: item.product_id,
          quantity: item.quantity,
          selected_size: item.selected_size,
          variant_id: item.variant_id,
          variant_sku: item.variant_sku,
          variant_finish: item.variant_finish,
          variant_color: item.variant_color,
          variant_label: item.variant_label,
          availability_to_confirm: item.availability_to_confirm
        })),
        idempotencyKey: idempotencyKeyRef.current
      }, {
        requestFailed: t('cart.errorInit'),
        invalidResponse: t('cart.invalidOrderResponse')
      });

      if (result.createdNewOrder) {
        trackMetaOrderPlaced({
          orderId: result.orderId,
          value: result.total,
          contents: result.items.map((item) => ({
            id: item.product_id,
            quantity: item.quantity,
            item_price: item.price,
          })),
          numItems: result.items.reduce((sum, item) => sum + item.quantity, 0),
          status: result.status,
        });
      }

      onClearCart();
      onPageChange('order-confirmation', { orderId: result.orderId });
      idempotencyKeyRef.current = '';
    } catch (err: any) {
      console.error('[Order Submit Error]', err);
      setFormError(err.message || t('cart.errorPayment'));
      setCheckoutLoading(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="max-w-md mx-auto text-center py-20 bg-white border border-champagne-100 rounded-lg p-8 space-y-6">
        <div className="w-16 h-16 bg-champagne-50 border border-champagne-150 rounded-full flex items-center justify-center text-champagne-500 mx-auto">
          <ShoppingBag size={24} strokeWidth={1.5} />
        </div>
        <h1 className="font-serif text-2xl text-stone-900 font-medium">{t('cart.empty.title')}</h1>
        <p className="text-stone-500 text-xs sm:text-sm leading-relaxed">
          {t('cart.empty.desc')}
        </p>
        <button
          onClick={() => onPageChange('shop')}
          className="cursor-pointer bg-stone-900 hover:bg-champagne-500 text-white text-xs uppercase tracking-widest px-8 py-3.5 font-semibold transition-colors font-medium mt-2"
        >
          {t('cart.empty.cta')}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12 pb-32 sm:pb-0">
      
      {/* Editorial Title */}
      <div className="border-b border-champagne-100 pb-5">
        <h1 className="font-serif text-3xl sm:text-4xl text-stone-950 font-medium">
          {t('cart.heading')}
        </h1>
        <p className="text-stone-500 text-xs mt-1">
          {t('cart.desc')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        
        {/* Left Aspect: Selected Item Nodes list */}
        <div className="lg:col-span-7 space-y-6">
          {cart.map((item) => (
            <div
              key={item.id}
              className="flex bg-white rounded-lg border border-champagne-100/50 p-4 sm:p-5 gap-4 sm:gap-6 hover:shadow-md transition-shadow"
            >
              {/* Image Frame */}
              <div className="w-20 sm:w-28 aspect-square bg-stone-50 border border-stone-100 rounded-md overflow-hidden shrink-0">
                <img src={item.image} alt={item.name} loading="lazy" className="w-full h-full object-cover" />
              </div>

              {/* Item Details */}
              <div className="flex-1 flex flex-col justify-between">
                <div className="space-y-1">
                  
                  <div className="flex justify-between items-start gap-2">
                    <h3 className="font-serif text-sm sm:text-base text-stone-900 font-medium leading-tight">
                      {item.name}
                    </h3>
                    <button
                      onClick={() => onRemoveItem(item.id)}
                      className="flex items-center justify-center text-stone-400 hover:text-rose-500 transition-colors cursor-pointer p-3.5 -m-3.5 sm:p-1 sm:-m-0"
                      title={t('cart.remove')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-stone-450">
                    {getVariantLabelFromFields(item, t) ? (
                      <span>{t('cart.variant')} <strong className="text-stone-700">{getVariantLabelFromFields(item, t)}</strong></span>
                    ) : (
                      <span>{t('cart.size')} <strong className="text-stone-700">{item.selected_size}</strong></span>
                    )}
                    <span>{t('cart.itemPrice')} <strong className="text-stone-700">{formatPrice(item.price)}</strong></span>
                  </div>

                </div>

                {/* Subtotal & Quantity modifiers */}
                <div className="flex flex-wrap items-center justify-between mt-4 gap-x-4 gap-y-2">
                  <div className="flex items-center border border-stone-200 bg-white px-2 py-1 rounded-sm">
                    <button
                      onClick={() => onUpdateQuantity(item.id, Math.max(1, item.quantity - 1))}
                      className="flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 text-stone-500 hover:text-stone-950 disabled:opacity-30 focus:outline-hidden"
                      aria-label={t('cart.reduceQty')}
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-8 text-center text-xs font-semibold font-mono">{item.quantity}</span>
                    <button
                      onClick={() => onUpdateQuantity(item.id, Math.min(item.max_stock, item.quantity + 1))}
                      disabled={item.quantity >= item.max_stock}
                      className="flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 text-stone-500 hover:text-stone-950 disabled:opacity-30 focus:outline-hidden"
                      aria-label={t('cart.increaseQty')}
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <span className="font-serif text-sm sm:text-base text-stone-900 font-semibold">
                    {formatPrice(item.price * item.quantity)}
                  </span>
                </div>

              </div>
            </div>
          ))}

          {/* Continue Shopping */}
          <button
            onClick={() => onPageChange('shop')}
            className="cursor-pointer flex items-center justify-center sm:justify-start gap-2 w-full sm:w-auto px-5 py-3.5 text-xs uppercase tracking-widest font-semibold text-champagne-700 hover:text-champagne-600 bg-champagne-50 hover:bg-champagne-100 border border-champagne-100 rounded-sm transition-colors focus:outline-hidden focus-visible:outline-2 focus-visible:outline-champagne-500"
            aria-label={t('orderConfirmation.continueShopping')}
          >
            {dir === 'ltr' ? <ArrowLeft size={14} /> : <ArrowRight size={14} />}
            <span>{t('orderConfirmation.continueShopping')}</span>
          </button>
        </div>

        {/* Right Aspect: Purchase Calculations Billing Board */}
        <div className="lg:col-span-5 space-y-8">
          
          {/* Billing Breakdown Card */}
          <div className="bg-white border border-champagne-100 rounded-lg p-6 space-y-6">
            <h2 className="font-serif text-xl font-medium text-stone-900 pb-4 border-b border-stone-100">
              {t('cart.billing')}
            </h2>

            {/* Calculations rows */}
            <div className="space-y-3.5 text-xs font-sans">
              <div className="flex items-baseline justify-between gap-3 text-stone-500">
                <span>{t('cart.subtotal')}</span>
                <span aria-hidden="true" className="mx-3 flex-1 self-end border-b border-dotted border-champagne-200/70 mb-1" />
                <span className="text-stone-850 font-semibold whitespace-nowrap">{formatPrice(subtotal)}</span>
              </div>

              <div className="flex items-baseline justify-between gap-3 text-stone-500">
                <span>{t('cart.shippingLabel')}</span>
                <span aria-hidden="true" className="mx-3 flex-1 self-end border-b border-dotted border-champagne-200/70 mb-1" />
                <span className="text-emerald-600 font-medium whitespace-nowrap">{t('cart.shippingFree')}</span>
              </div>
            </div>

            <div className="border-t border-champagne-200/70 pt-5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-serif text-lg text-stone-900 font-semibold">{t('cart.grandTotal')}</span>
                <span aria-hidden="true" className="mx-3 flex-1 self-end border-b border-dotted border-champagne-200/70 mb-1.5" />
                <span className="font-serif text-2xl text-stone-900 font-bold tracking-tight whitespace-nowrap">
                  {formatPrice(grandTotal)}
                </span>
              </div>
              <p className="mt-3 text-[11px] font-sans tracking-wide text-stone-400 text-center sm:text-start">
                {t('cart.codAvailableNote')}
              </p>
            </div>

          </div>

          {/* Secure Identity & Gateway Dispatch Form */}
          <div className="bg-white border border-champagne-100 rounded-lg p-6 space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 pb-2 border-b border-light-pink-100">
              {t('cart.dispatchHeading')}
            </h2>
            <p className="text-[10px] text-stone-400 tracking-widest font-mono select-none">
              ━━━━━━━━━━━━━━━━━━━━━━
            </p>

            <form onSubmit={handleCheckoutSubmit} className="space-y-4">

              {/* Contact Information */}
              <div className="space-y-3">
                <h3 className="text-[10px] uppercase tracking-widest text-stone-500 font-semibold">
                  {t('cart.contactInfo')}
                </h3>
                <p className="text-[10px] text-stone-400 tracking-widest font-mono select-none">
                  ━━━━━━━━━━━━━━━━━━━━━━
                </p>

                <div className="space-y-1">
                  <label htmlFor="dispatch-name" className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                    {t('cart.billingName')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="dispatch-name"
                    type="text"
                    required
                    placeholder={t('cart.billingPlaceholder')}
                    className="w-full bg-stone-50 text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 placeholder-stone-450"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dispatch-phone" className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                    {t('cart.phoneLabel')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="dispatch-phone"
                    type="tel"
                    required
                    placeholder={t('cart.phonePlaceholder')}
                    className="w-full bg-stone-50 text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 placeholder-stone-450"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dispatch-email" className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                    {t('cart.emailLabel')}
                  </label>
                  <input
                    id="dispatch-email"
                    type="email"
                    placeholder={t('cart.emailPlaceholder')}
                    className="w-full bg-stone-50 text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 placeholder-stone-450"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>
              </div>

              {/* Shipping Address */}
              <div className="space-y-3">
                <h3 className="text-[10px] uppercase tracking-widest text-stone-500 font-semibold">
                  {t('cart.shippingAddress')}
                </h3>
                <p className="text-[10px] text-stone-400 tracking-widest font-mono select-none">
                  ━━━━━━━━━━━━━━━━━━━━━━
                </p>

                <div className="space-y-1">
                  <label htmlFor="dispatch-country" className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                    {t('cart.countryLabel')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="dispatch-country"
                    type="text"
                    required
                    placeholder={t('cart.countryDefault')}
                    className="w-full bg-stone-50 text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 placeholder-stone-450"
                    value={customerCountry}
                    onChange={(e) => setCustomerCountry(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dispatch-city" className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                    {t('cart.cityLabel')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="dispatch-city"
                    type="text"
                    required
                    placeholder={t('cart.cityPlaceholder')}
                    className="w-full bg-stone-50 text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 placeholder-stone-450"
                    value={customerCity}
                    onChange={(e) => setCustomerCity(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dispatch-street" className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                    {t('cart.streetLabel')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="dispatch-street"
                    type="text"
                    required
                    placeholder={t('cart.streetPlaceholder')}
                    className="w-full bg-stone-50 text-xs px-3 py-3 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400 placeholder-stone-450"
                    value={customerStreet}
                    onChange={(e) => setCustomerStreet(e.target.value)}
                  />
                </div>
              </div>

              {/* Payment Method */}
              <div className="space-y-3">
                <h3 className="text-[10px] uppercase tracking-widest text-stone-500 font-semibold">
                  {t('cart.paymentMethod')}
                </h3>
                <p className="text-[10px] text-stone-400 tracking-widest font-mono select-none">
                  ━━━━━━━━━━━━━━━━━━━━━━
                </p>

                <label className="flex items-center gap-3 p-3 bg-stone-50 rounded-sm border border-stone-200 cursor-pointer">
                  <input
                    type="radio"
                    name="payment-method"
                    value="cod"
                    checked={paymentMethod === 'cod'}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="accent-champagne-500"
                  />
                  <span className="text-xs text-stone-700 font-medium">
                    {t('cart.cashOnDelivery')}
                  </span>
                </label>
              </div>

              <p className="text-[11px] leading-relaxed text-stone-500 font-sans">
                {t('cart.accessCodeNotice')}
              </p>

              {formError && (
                <p className="text-xs text-rose-500 font-semibold">{formError}</p>
              )}

              <button
                type="submit"
                disabled={checkoutLoading}
                className="cursor-pointer w-full bg-stone-900 hover:bg-champagne-600 disabled:bg-stone-200 text-white font-sans font-medium tracking-widest text-xs uppercase py-4 transition-all duration-300 shadow-lg flex items-center justify-center gap-2 group focus:outline-hidden"
              >
                {checkoutLoading ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    {t('cart.processing')}
                  </>
                ) : (
                  <>
                    {t('cart.checkout')}
                    <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-center gap-1.5 text-[10px] text-stone-400 pt-2 border-t border-stone-50">
                <ShieldCheck size={12} className="text-champagne-500" />
                <span>{t('cart.security')}</span>
              </div>

            </form>
          </div>

        </div>
      </div>

    </div>
  );
}
