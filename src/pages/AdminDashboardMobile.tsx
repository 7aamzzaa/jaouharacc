import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ImagePlus,
  LockKeyhole,
  Mail,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';

import AdminMobileConfirmSheet from '../components/AdminMobileConfirmSheet';
import AdminMobileTabBar, { AdminTab } from '../components/AdminMobileTabBar';
import { showToast } from '../components/ToastContainer';
import { useCurrency } from '../CurrencyContext';
import { isAvailabilityToConfirm } from '../data/productOptions';
import { getDisplayCompareAtPrice } from '../data/productPricing';
import { useTranslation } from '../i18n';
import { getVariantLabelFromFields } from '../i18n/variantLabels';
import {
  ContactMessage,
  Order,
  Product,
  Review,
  Subscriber,
} from '../types';

const STATUSES = ['pending', 'awaiting_availability', 'confirmed', 'shipped', 'delivered', 'cancelled'] as const;
const CATEGORIES = ['bracelets', 'rings', 'earrings', 'anklets', 'necklaces', 'jewelry_sets', 'packs'] as const;
const DEFAULT_IMAGE =
  'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&q=80&w=600';

class SessionExpiredError extends Error {}

async function adminFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
  });
  if (response.status === 401) throw new SessionExpiredError();
  return response;
}

async function readResponseError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => ({}));
  return body?.details || body?.error || fallback;
}

function formatDate(value: string, lang: string): string {
  try {
    return new Date(value).toLocaleString(lang === 'ar' ? 'ar-MA' : lang === 'fr' ? 'fr-FR' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return value;
  }
}

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}

interface ProductFormState {
  name: string;
  description: string;
  price: string;
  compareAtPrice: string;
  stock: string;
  category: string;
  material: string;
  color: string;
  images: string;
  seoTitle: string;
  metaDescription: string;
  slug: string;
  imageAltText: string;
  tags: string[];
  tagInput: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  secondaryKeywordInput: string;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  description: '',
  price: '100',
  compareAtPrice: '',
  stock: '10',
  category: 'bracelets',
  material: '',
  color: '',
  images: DEFAULT_IMAGE,
  seoTitle: '',
  metaDescription: '',
  slug: '',
  imageAltText: '',
  tags: [],
  tagInput: '',
  primaryKeyword: '',
  secondaryKeywords: [],
  secondaryKeywordInput: '',
};

interface Props {
  products: Product[];
  isLoadingProducts: boolean;
  onRefreshProducts: () => void | Promise<void>;
}

export default function AdminDashboardMobile({ products, isLoadingProducts, onRefreshProducts }: Props) {
  const { t, lang, dir } = useTranslation();
  const { formatPrice } = useCurrency();
  const refreshProductsRef = useRef(onRefreshProducts);

  const [authLoading, setAuthLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [offline, setOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingSubscribers, setLoadingSubscribers] = useState(false);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [messagesError, setMessagesError] = useState('');
  const [subscribersError, setSubscribersError] = useState('');
  const [reviewsError, setReviewsError] = useState('');

  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [productSearch, setProductSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [subscriberSearch, setSubscriberSearch] = useState('');
  const [reviewSearch, setReviewSearch] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [rotatedAccess, setRotatedAccess] = useState<{ id: string; code: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    refreshProductsRef.current = onRefreshProducts;
  }, [onRefreshProducts]);

  const clearPrivateState = useCallback(() => {
    setOrders([]);
    setMessages([]);
    setSubscribers([]);
    setReviews([]);
    setRotatedAccess(null);
    setExpandedOrderId(null);
    setConfirmState(null);
  }, []);

  const handleSessionExpired = useCallback(() => {
    clearPrivateState();
    setIsAuthenticated(false);
    showToast(t('admin.ordersTable.sessionExpired'), true);
  }, [clearPrivateState, t]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await adminFetch('/api/admin/session');
        const body = await response.json().catch(() => ({}));
        if (alive) setIsAuthenticated(Boolean(body?.authenticated));
      } catch {
        if (alive) setIsAuthenticated(false);
      } finally {
        if (alive) setAuthLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    setOrdersError('');
    try {
      const response = await adminFetch('/api/orders');
      if (!response.ok) throw new Error(await readResponseError(response, t('admin.ordersTable.loadError', { details: '' })));
      setOrders((await response.json()) as Order[]);
    } catch (error) {
      if (error instanceof SessionExpiredError) return handleSessionExpired();
      setOrders([]);
      setOrdersError(error instanceof Error ? error.message : t('admin.ordersTable.loadError', { details: '' }));
    } finally {
      setLoadingOrders(false);
    }
  }, [handleSessionExpired, t]);

  const loadMessages = useCallback(async () => {
    setLoadingMessages(true);
    setMessagesError('');
    try {
      const response = await adminFetch('/api/messages');
      if (!response.ok) throw new Error(await readResponseError(response, 'Failed to load messages'));
      setMessages((await response.json()) as ContactMessage[]);
    } catch (error) {
      if (error instanceof SessionExpiredError) return handleSessionExpired();
      setMessages([]);
      setMessagesError(error instanceof Error ? error.message : 'Failed to load messages');
    } finally {
      setLoadingMessages(false);
    }
  }, [handleSessionExpired]);

  const loadSubscribers = useCallback(async () => {
    setLoadingSubscribers(true);
    setSubscribersError('');
    try {
      const response = await adminFetch('/api/newsletter');
      if (!response.ok) throw new Error(await readResponseError(response, 'Failed to load subscribers'));
      setSubscribers((await response.json()) as Subscriber[]);
    } catch (error) {
      if (error instanceof SessionExpiredError) return handleSessionExpired();
      setSubscribers([]);
      setSubscribersError(error instanceof Error ? error.message : 'Failed to load subscribers');
    } finally {
      setLoadingSubscribers(false);
    }
  }, [handleSessionExpired]);

  const loadReviews = useCallback(async () => {
    setLoadingReviews(true);
    setReviewsError('');
    try {
      const response = await adminFetch('/api/reviews');
      if (!response.ok) throw new Error(await readResponseError(response, 'Failed to load reviews'));
      setReviews((await response.json()) as Review[]);
    } catch (error) {
      if (error instanceof SessionExpiredError) return handleSessionExpired();
      setReviews([]);
      setReviewsError(error instanceof Error ? error.message : 'Failed to load reviews');
    } finally {
      setLoadingReviews(false);
    }
  }, [handleSessionExpired]);

  const reloadAll = useCallback(async () => {
    await Promise.all([
      loadOrders(),
      loadMessages(),
      loadSubscribers(),
      loadReviews(),
      Promise.resolve(refreshProductsRef.current()),
    ]);
  }, [loadOrders, loadMessages, loadSubscribers, loadReviews]);

  useEffect(() => {
    if (isAuthenticated) void reloadAll();
  }, [isAuthenticated, reloadAll]);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => {
      setOffline(false);
      if (isAuthenticated) void reloadAll();
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, [isAuthenticated, reloadAll]);

  const handleLogin = async () => {
    setLoginBusy(true);
    setLoginError('');
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (response.status === 429) {
        setLoginError(t('admin.login.rateLimited'));
        return;
      }
      if (!response.ok) {
        setLoginError(t('admin.login.error'));
        showToast(t('admin.login.errorToast'), true);
        return;
      }
      setPassword('');
      setIsAuthenticated(true);
      showToast(t('admin.login.successToast'));
    } catch {
      setLoginError(t('admin.login.error'));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
    } catch {
      // Clear the client regardless; the signed cookie expires server-side.
    }
    clearPrivateState();
    setPassword('');
    setIsAuthenticated(false);
    showToast(t('admin.dashboard.logoutToast'));
  };

  const requireOnline = (): boolean => {
    if (!offline) return true;
    showToast(t('admin.mobile.offline'), true);
    return false;
  };

  const handleStatusChange = async (order: Order, status: string) => {
    if (!requireOnline()) return;
    setBusyId(order.id);
    try {
      const response = await adminFetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error(await readResponseError(response, t('admin.form.orderStatusError')));
      showToast(t('admin.form.orderStatusUpdate', { status: status.toUpperCase() }));
      await loadOrders();
    } catch (error) {
      if (error instanceof SessionExpiredError) handleSessionExpired();
      else showToast(error instanceof Error ? error.message : t('admin.form.orderStatusError'), true);
    } finally {
      setBusyId(null);
    }
  };

  const confirmDeleteOrder = (order: Order) => {
    if (!requireOnline()) return;
    setConfirmState({
      title: t('admin.ordersTable.delete'),
      message: t('admin.ordersTable.deleteConfirmWithId', { id: order.id }),
      confirmLabel: t('admin.ordersTable.delete'),
      onConfirm: async () => {
        setBusyId(order.id);
        try {
          const response = await adminFetch(`/api/orders/${encodeURIComponent(order.id)}`, { method: 'DELETE' });
          if (response.status === 404) {
            showToast(t('admin.ordersTable.deleteNotFound', { id: order.id }), true);
          } else if (!response.ok) {
            throw new Error(await readResponseError(response, t('admin.ordersTable.deleteFailed')));
          } else {
            showToast(t('admin.ordersTable.deleteSuccessWithId', { id: order.id }));
            setExpandedOrderId((current) => (current === order.id ? null : current));
          }
          await loadOrders();
        } catch (error) {
          if (error instanceof SessionExpiredError) handleSessionExpired();
          else showToast(error instanceof Error ? error.message : t('admin.ordersTable.deleteFailed'), true);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const confirmRotateAccess = (order: Order) => {
    if (!requireOnline()) return;
    setConfirmState({
      title: t('admin.ordersTable.rotateAccess'),
      message: t('admin.ordersTable.rotateAccessConfirm', { id: order.id }),
      confirmLabel: t('admin.ordersTable.rotateAccess'),
      onConfirm: async () => {
        setBusyId(order.id);
        try {
          const response = await adminFetch(
            `/api/admin/orders/${encodeURIComponent(order.id)}/access-token/rotate`,
            { method: 'POST' },
          );
          if (!response.ok) throw new Error(await readResponseError(response, t('admin.ordersTable.rotateAccessFailed', { id: order.id, details: '' })));
          const body = await response.json();
          setRotatedAccess({ id: body.orderId, code: body.accessToken });
          showToast(t('admin.ordersTable.rotateAccessSuccess', { id: body.orderId }));
        } catch (error) {
          if (error instanceof SessionExpiredError) handleSessionExpired();
          else showToast(error instanceof Error ? error.message : t('admin.ordersTable.rotateAccessFailed', { id: order.id, details: '' }), true);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const copyAccessCode = async () => {
    if (!rotatedAccess) return;
    try {
      await navigator.clipboard.writeText(rotatedAccess.code);
      showToast(t('admin.ordersTable.copied'));
    } catch {
      showToast(t('admin.ordersTable.copyAccessCode'), true);
    }
  };

  const markMessageRead = async (message: ContactMessage) => {
    if (!requireOnline()) return;
    setBusyId(message.id);
    try {
      const response = await adminFetch(`/api/messages/${encodeURIComponent(message.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'read' }),
      });
      if (!response.ok) throw new Error(await readResponseError(response, 'Failed to update message'));
      showToast(t('admin.messagesTable.markReadSuccess'));
      await loadMessages();
    } catch (error) {
      if (error instanceof SessionExpiredError) handleSessionExpired();
      else showToast(error instanceof Error ? error.message : 'Failed to update message', true);
    } finally {
      setBusyId(null);
    }
  };

  const deleteMessage = (message: ContactMessage) => {
    if (!requireOnline()) return;
    setConfirmState({
      title: t('admin.messagesTable.delete'),
      message: t('admin.messagesTable.deleteConfirm'),
      confirmLabel: t('admin.messagesTable.delete'),
      onConfirm: async () => {
        setBusyId(message.id);
        try {
          const response = await adminFetch(`/api/messages/${encodeURIComponent(message.id)}`, { method: 'DELETE' });
          if (!response.ok) throw new Error(await readResponseError(response, 'Failed to delete message'));
          showToast(t('admin.messagesTable.deleteSuccess'));
          await loadMessages();
        } catch (error) {
          if (error instanceof SessionExpiredError) handleSessionExpired();
          else showToast(error instanceof Error ? error.message : 'Failed to delete message', true);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const deleteSubscriber = (subscriber: Subscriber) => {
    if (!requireOnline()) return;
    setConfirmState({
      title: t('admin.subscribersTable.delete'),
      message: t('admin.subscribersTable.deleteConfirm'),
      confirmLabel: t('admin.subscribersTable.delete'),
      onConfirm: async () => {
        setBusyId(subscriber.id);
        try {
          const response = await adminFetch(`/api/newsletter/${encodeURIComponent(subscriber.id)}`, { method: 'DELETE' });
          if (!response.ok) throw new Error(await readResponseError(response, 'Failed to delete subscriber'));
          showToast(t('admin.subscribersTable.deleteSuccess'));
          await loadSubscribers();
        } catch (error) {
          if (error instanceof SessionExpiredError) handleSessionExpired();
          else showToast(error instanceof Error ? error.message : 'Failed to delete subscriber', true);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const moderateReview = async (review: Review, status: 'approved' | 'rejected') => {
    if (!requireOnline()) return;
    setBusyId(review.id);
    try {
      const response = await adminFetch(`/api/reviews/${encodeURIComponent(review.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error(await readResponseError(response, 'Failed to update review'));
      showToast(t(status === 'approved' ? 'admin.reviewsTable.approveSuccess' : 'admin.reviewsTable.rejectSuccess'));
      await loadReviews();
    } catch (error) {
      if (error instanceof SessionExpiredError) handleSessionExpired();
      else showToast(error instanceof Error ? error.message : 'Failed to update review', true);
    } finally {
      setBusyId(null);
    }
  };

  const deleteReview = (review: Review) => {
    if (!requireOnline()) return;
    setConfirmState({
      title: t('admin.reviewsTable.delete'),
      message: t('admin.reviewsTable.deleteConfirm'),
      confirmLabel: t('admin.reviewsTable.delete'),
      onConfirm: async () => {
        setBusyId(review.id);
        try {
          const response = await adminFetch(`/api/reviews/${encodeURIComponent(review.id)}`, { method: 'DELETE' });
          if (!response.ok) throw new Error(await readResponseError(response, 'Failed to delete review'));
          showToast(t('admin.reviewsTable.deleteSuccess'));
          await loadReviews();
        } catch (error) {
          if (error instanceof SessionExpiredError) handleSessionExpired();
          else showToast(error instanceof Error ? error.message : 'Failed to delete review', true);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const openAddProduct = () => {
    setEditingProduct(null);
    setForm({ ...EMPTY_FORM });
    setSlugManuallyEdited(false);
    setFormError('');
    setFormOpen(true);
  };

  const openEditProduct = (product: Product) => {
    setEditingProduct(product);
    setForm({
      name: product.name,
      description: product.description,
      price: String(product.price),
      compareAtPrice: product.compareAtPrice == null ? '' : String(product.compareAtPrice),
      stock: String(product.stock),
      category: product.category,
      material: product.material,
      color: product.color,
      images: product.images.join(', '),
      seoTitle: product.seoTitle || '',
      metaDescription: product.metaDescription || '',
      slug: product.slug || '',
      imageAltText: product.imageAltText || '',
      tags: [...(product.tags || [])],
      tagInput: '',
      primaryKeyword: product.primaryKeyword || '',
      secondaryKeywords: [...(product.secondaryKeywords || [])],
      secondaryKeywordInput: '',
    });
    setSlugManuallyEdited(false);
    setFormError('');
    setFormOpen(true);
  };

  const updateForm = (patch: Partial<ProductFormState>) => {
    setForm((current) => {
      const next = { ...current, ...patch };
      if ('name' in patch && !slugManuallyEdited) {
        next.slug = String(patch.name || '')
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
          .replace(/^-+|-+$/g, '');
      }
      return next;
    });
  };

  const addListItem = (field: 'tags' | 'secondaryKeywords', inputField: 'tagInput' | 'secondaryKeywordInput') => {
    const value = form[inputField].trim();
    if (!value) return;
    updateForm({
      [field]: [...form[field], value],
      [inputField]: '',
    } as Partial<ProductFormState>);
  };

  const removeListItem = (field: 'tags' | 'secondaryKeywords', index: number) => {
    updateForm({ [field]: form[field].filter((_, i) => i !== index) } as Partial<ProductFormState>);
  };

  const handleImageUpload = async (file: File | undefined) => {
    if (!file || !requireOnline()) return;
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read image'));
        reader.readAsDataURL(file);
      });
      const response = await adminFetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, type: file.type, base64 }),
      });
      if (!response.ok) throw new Error(await readResponseError(response, t('admin.form.uploadError')));
      const body = await response.json();
      updateForm({ images: [form.images, body.url].filter(Boolean).join(', ') });
      showToast(t('admin.form.uploadSuccess'));
    } catch (error) {
      if (error instanceof SessionExpiredError) handleSessionExpired();
      else showToast(error instanceof Error ? error.message : t('admin.form.uploadError'), true);
    } finally {
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  const submitProduct = async () => {
    if (!requireOnline()) return;
    setSavingProduct(true);
    setFormError('');
    try {
      const compareAtPriceInput = form.compareAtPrice.trim();
      let compareAtPrice: number | null = null;
      if (compareAtPriceInput) {
        const parsed = Number(compareAtPriceInput);
        if (!Number.isFinite(parsed) || parsed <= 0 || parsed <= Number(form.price)) {
          setFormError(t('admin.form.compareAtPriceInvalid'));
          return;
        }
        compareAtPrice = parsed;
      }

      const payload: Product = {
        id: editingProduct?.id || `prod-${Date.now()}`,
        name: form.name.trim(),
        description: form.description.trim(),
        price: Number(form.price),
        compareAtPrice,
        stock: Number(form.stock),
        category: form.category,
        material: form.material.trim(),
        color: form.color.trim(),
        images: form.images.split(',').map((s) => s.trim()).filter(Boolean),
        seoTitle: form.seoTitle.trim(),
        metaDescription: form.metaDescription.trim(),
        slug: form.slug.trim(),
        imageAltText: form.imageAltText.trim(),
        tags: form.tags,
        primaryKeyword: form.primaryKeyword.trim(),
        secondaryKeywords: form.secondaryKeywords,
        variants: editingProduct?.variants,
        inventory_policy: editingProduct?.inventory_policy,
      };
      const response = await adminFetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await readResponseError(response, t('admin.form.saveError')));
      showToast(t('admin.form.saveSuccess'));
      setFormOpen(false);
      await Promise.resolve(refreshProductsRef.current());
    } catch (error) {
      if (error instanceof SessionExpiredError) handleSessionExpired();
      else {
        const message = error instanceof Error ? error.message : t('admin.form.saveError');
        setFormError(message);
        showToast(message, true);
      }
    } finally {
      setSavingProduct(false);
    }
  };

  const confirmDeleteProduct = (product: Product) => {
    if (!requireOnline()) return;
    setConfirmState({
      title: t('admin.form.delete'),
      message: t('admin.form.deleteConfirm'),
      confirmLabel: t('admin.form.delete'),
      onConfirm: async () => {
        setBusyId(product.id);
        try {
          const response = await adminFetch(`/api/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' });
          if (!response.ok) throw new Error(await readResponseError(response, t('admin.form.saveError')));
          showToast(t('admin.form.deleteSuccess'));
          await Promise.resolve(refreshProductsRef.current());
        } catch (error) {
          if (error instanceof SessionExpiredError) handleSessionExpired();
          else showToast(error instanceof Error ? error.message : t('admin.form.saveError'), true);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const filteredOrders = useMemo(() => {
    const query = orderSearch.trim().toLowerCase();
    return orders.filter((order) => {
      const matchesStatus = orderStatus === 'all' || order.status === orderStatus;
      const matchesQuery =
        !query ||
        [order.id, order.customer_name, order.customer_phone, order.customer_email]
          .some((value) => String(value || '').toLowerCase().includes(query));
      return matchesStatus && matchesQuery;
    });
  }, [orders, orderSearch, orderStatus]);

  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return products;
    return products.filter((product) =>
      [product.id, product.name, product.category, product.material]
        .some((value) => String(value || '').toLowerCase().includes(query)),
    );
  }, [products, productSearch]);

  const filteredMessages = useMemo(() => {
    const query = messageSearch.trim().toLowerCase();
    if (!query) return messages;
    return messages.filter((message) =>
      [message.fullName, message.email, message.phone, message.subject]
        .some((value) => String(value || '').toLowerCase().includes(query)),
    );
  }, [messages, messageSearch]);

  const filteredSubscribers = useMemo(() => {
    const query = subscriberSearch.trim().toLowerCase();
    return query
      ? subscribers.filter((subscriber) => subscriber.email.toLowerCase().includes(query))
      : subscribers;
  }, [subscribers, subscriberSearch]);

  const filteredReviews = useMemo(() => {
    const query = reviewSearch.trim().toLowerCase();
    if (!query) return reviews;
    return reviews.filter((review) =>
      [review.customerName, review.comment, review.product_id]
        .some((value) => String(value || '').toLowerCase().includes(query)),
    );
  }, [reviews, reviewSearch]);

  const stats = useMemo(() => {
    const revenue = orders
      .filter((order) => order.status !== 'cancelled' && order.status !== 'awaiting_availability')
      .reduce((sum, order) => sum + Number(order.total || 0), 0);
    const inventory = products.reduce((sum, product) => sum + Number(product.stock || 0), 0);
    return { revenue, orders: orders.length, designs: products.length, inventory };
  }, [orders, products]);

  const tabCounts: Record<AdminTab, number> = {
    products: products.length,
    orders: orders.length,
    messages: messages.length,
    subscribers: subscribers.length,
    reviews: reviews.length,
  };

  if (authLoading) {
    return (
      <div className="admin-mobile-shell flex min-h-[70vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#C5A35C] border-t-transparent" aria-label="Loading" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="admin-mobile-shell flex min-h-[70vh] items-center px-5 py-10">
        <div className="w-full max-w-md rounded-2xl border border-[#E8DFD1] bg-white p-7 shadow-[0_20px_60px_-35px_rgba(31,26,23,0.55)]">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1F1A17] text-[#C5A35C]">
            <LockKeyhole size={24} />
          </div>
          <p className="mt-6 text-[10px] font-bold uppercase tracking-[0.3em] text-[#A88645]">
            {t('admin.login.label')}
          </p>
          <h1 className="mt-2 font-serif text-2xl font-semibold text-[#1F1A17]">{t('admin.login.heading')}</h1>
          <p className="mt-3 text-sm leading-relaxed text-stone-500">{t('admin.login.desc')}</p>

          <label className="mt-7 block text-xs font-semibold text-stone-700" htmlFor="admin-mobile-passcode">
            {t('admin.login.passcodeLabel')}
          </label>
          <input
            id="admin-mobile-passcode"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void handleLogin();
            }}
            className="admin-mobile-input mt-2"
            placeholder={t('admin.login.passcodePlaceholder')}
            disabled={loginBusy}
          />
          {loginError && (
            <p className="mt-3 flex items-start gap-2 text-sm text-rose-600" role="alert">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              {loginError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleLogin()}
            disabled={loginBusy || !password.trim()}
            className="admin-mobile-btn-primary mt-5 w-full disabled:opacity-60"
          >
            {loginBusy ? t('admin.mobile.saving') : t('admin.login.button')}
          </button>
          <p className="mt-5 text-center text-[10px] leading-relaxed text-stone-400">{t('admin.login.footnote')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-mobile-shell" dir={dir}>
      <header className="admin-mobile-header">
        <div className="flex items-center gap-3">
          <img src="/images/diamond-logo.png" alt="" className="h-8 w-10 object-contain" />
          <div className="min-w-0">
            <p className="truncate font-serif text-base font-semibold text-white">{t('admin.mobile.title')}</p>
            <p className="text-[10px] tracking-wide text-white/55">{t('admin.mobile.subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void reloadAll().then(() => showToast(t('admin.mobile.refreshDone')))}
            className="admin-mobile-icon-btn"
            aria-label={t('admin.dashboard.refresh')}
          >
            <RefreshCw size={18} />
          </button>
          <button type="button" onClick={() => void handleLogout()} className="admin-mobile-icon-btn" aria-label={t('admin.dashboard.logout')}>
            <X size={18} />
          </button>
        </div>
      </header>

      {offline && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800" role="status">
          <WifiOff size={15} />
          {t('admin.mobile.offline')}
        </div>
      )}

      <main className="admin-mobile-content">
        {activeTab === 'products' && (
          <section className="space-y-4">
            <div className="admin-mobile-section-title">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#1F1A17]">{t('admin.tabs.products', { count: products.length })}</h2>
                <p className="mt-1 text-xs text-stone-500">{t('admin.dashboard.desc')}</p>
              </div>
              <button type="button" onClick={openAddProduct} className="admin-mobile-btn-primary px-4 py-3 text-xs">
                {t('admin.dashboard.addProduct')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="admin-mobile-kpi">
                <p className="text-[10px] uppercase tracking-widest text-stone-400">{t('admin.kpi.revenue')}</p>
                <p className="mt-2 font-serif text-lg font-bold text-[#1F1A17]">{formatPrice(stats.revenue)}</p>
              </div>
              <div className="admin-mobile-kpi">
                <p className="text-[10px] uppercase tracking-widest text-stone-400">{t('admin.kpi.orders')}</p>
                <p className="mt-2 font-serif text-lg font-bold text-[#1F1A17]">{stats.orders}</p>
              </div>
              <div className="admin-mobile-kpi">
                <p className="text-[10px] uppercase tracking-widest text-stone-400">{t('admin.kpi.designs')}</p>
                <p className="mt-2 font-serif text-lg font-bold text-[#1F1A17]">{stats.designs}</p>
              </div>
              <div className="admin-mobile-kpi">
                <p className="text-[10px] uppercase tracking-widest text-stone-400">{t('admin.kpi.inventory')}</p>
                <p className="mt-2 font-serif text-lg font-bold text-[#1F1A17]">{stats.inventory}</p>
              </div>
            </div>

            <AdminMobileSearch
              value={productSearch}
              onChange={setProductSearch}
              placeholder={t('admin.mobile.searchProducts')}
            />

            {isLoadingProducts ? (
              <AdminMobileLoading label={t('admin.productsTable.loading')} />
            ) : filteredProducts.length === 0 ? (
              <AdminMobileEmpty label={t('admin.mobile.noResults')} />
            ) : (
              <div className="space-y-3">
                {filteredProducts.map((product) => {
                  const availability = isAvailabilityToConfirm(product);
                  const compareAtPrice = getDisplayCompareAtPrice(product);
                  return (
                    <article key={product.id} className="admin-mobile-card">
                      <div className="flex gap-3">
                        <img
                          src={product.images?.[0] || DEFAULT_IMAGE}
                          alt=""
                          loading="lazy"
                          className="h-16 w-16 shrink-0 rounded-xl border border-stone-100 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="truncate font-serif text-sm font-semibold text-[#1F1A17]">{product.name}</h3>
                            <div className="flex max-w-[55%] shrink-0 flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5">
                              <span className="font-serif text-sm font-bold text-[#A88645]">{formatPrice(product.price)}</span>
                              {compareAtPrice !== null && (
                                <del
                                  className="text-[10px] text-stone-500 line-through decoration-stone-400"
                                  aria-label={`${t('common.compareAtPrice')} ${formatPrice(compareAtPrice)}`}
                                >
                                  {formatPrice(compareAtPrice)}
                                </del>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 truncate text-[11px] text-stone-400">{product.id} · {product.category}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {availability ? (
                              <span className="admin-mobile-badge-gold">{t('admin.mobile.availabilityPolicy')}</span>
                            ) : (
                              <span className="admin-mobile-badge-stone">
                                {t('admin.mobile.stockUnits', { count: product.stock })}
                              </span>
                            )}
                            {product.variants?.length ? (
                              <span className="admin-mobile-badge-stone">{product.variants.length} variants</span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="mt-4 grid grid-cols-2 gap-3">
                        <button type="button" onClick={() => openEditProduct(product)} className="admin-mobile-btn-secondary">
                          {t('admin.form.edit')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === product.id}
                          onClick={() => confirmDeleteProduct(product)}
                          className="admin-mobile-btn-danger disabled:opacity-60"
                        >
                          <Trash2 size={15} />
                          {t('admin.form.delete')}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === 'orders' && (
          <section className="space-y-4">
            <div className="admin-mobile-section-title">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#1F1A17]">{t('admin.tabs.orders', { count: orders.length })}</h2>
                <p className="mt-1 text-xs text-stone-500">{t('admin.ordersTable.desc') || ''}</p>
              </div>
            </div>

            <AdminMobileSearch value={orderSearch} onChange={setOrderSearch} placeholder={t('admin.ordersTable.searchPlaceholder')} />
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {['all', ...STATUSES].map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setOrderStatus(status)}
                  className={`shrink-0 rounded-full border px-4 py-2 text-[10px] font-bold uppercase tracking-wider ${
                    orderStatus === status
                      ? 'border-[#1F1A17] bg-[#1F1A17] text-white'
                      : 'border-stone-200 bg-white text-stone-500'
                  }`}
                >
                  {status === 'all' ? t('admin.ordersTable.all') : t(`admin.ordersTable.${status}`)}
                </button>
              ))}
            </div>

            {rotatedAccess && (
              <div className="rounded-2xl border border-[#D8C28F] bg-[#FFFBF1] p-4" role="status">
                <p className="text-xs font-semibold text-[#7A622B]">{t('admin.ordersTable.rotateAccessHelp', { id: rotatedAccess.id })}</p>
                <div className="mt-3 flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#1F1A17]">{rotatedAccess.code}</code>
                  <button type="button" onClick={() => void copyAccessCode()} className="admin-mobile-icon-btn !bg-[#1F1A17]" aria-label={t('admin.ordersTable.copyAccessCode')}>
                    <Copy size={16} />
                  </button>
                  <button type="button" onClick={() => setRotatedAccess(null)} className="admin-mobile-icon-btn" aria-label={t('admin.ordersTable.dismissAccessCode')}>
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}

            {ordersError && <AdminMobileError message={ordersError} onRetry={() => void loadOrders()} retryLabel={t('admin.ordersTable.retry')} />}
            {loadingOrders ? (
              <AdminMobileLoading label={t('admin.ordersTable.loading')} />
            ) : filteredOrders.length === 0 ? (
              <AdminMobileEmpty label={ordersError ? '' : t('admin.ordersTable.noResults')} />
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((order) => (
                  <article key={order.id} className="admin-mobile-card">
                    <button
                      type="button"
                      className="w-full text-start"
                      aria-expanded={expandedOrderId === order.id}
                      onClick={() => setExpandedOrderId((current) => (current === order.id ? null : order.id))}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-serif text-sm font-semibold text-[#1F1A17]">{order.id}</p>
                          <p className="mt-1 text-[11px] text-stone-400">{formatDate(order.created_at, lang)}</p>
                        </div>
                        <div className="text-end">
                          <p className="font-serif text-sm font-bold text-[#A88645]">{formatPrice(order.total)}</p>
                          <span className="mt-1 inline-block rounded-full bg-stone-100 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-stone-600">
                            {t(`admin.ordersTable.${order.status}`)}
                          </span>
                        </div>
                      </div>
                      <p className="mt-3 truncate text-xs text-stone-600">{order.customer_name} · {order.customer_phone}</p>
                      <p className="mt-1 text-[11px] text-stone-400">{order.items.length} {t('admin.mobile.items')}</p>
                    </button>

                    {expandedOrderId === order.id && (
                      <div className="mt-4 space-y-4 border-t border-stone-100 pt-4">
                        <div>
                          <p className="admin-mobile-label">{t('admin.mobile.customer')}</p>
                          <p className="mt-1 text-xs text-stone-700">{order.customer_name}</p>
                          <p className="text-xs text-stone-700">{order.customer_phone}</p>
                          {order.customer_email && <p className="break-all text-xs text-stone-700">{order.customer_email}</p>}
                        </div>
                        <div>
                          <p className="admin-mobile-label">{t('admin.mobile.address')}</p>
                          <p className="mt-1 text-xs leading-relaxed text-stone-700">
                            {[order.customer_street, order.customer_apartment, order.customer_city, order.customer_country]
                              .filter(Boolean)
                              .join(', ')}
                          </p>
                        </div>
                        <div>
                          <p className="admin-mobile-label">{t('admin.mobile.items')}</p>
                          <div className="mt-2 space-y-2">
                            {order.items.map((item, index) => (
                              <div key={`${item.product_id}-${index}`} className="flex gap-3 rounded-xl border border-stone-100 bg-stone-50/60 p-2">
                                <img src={item.image} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-semibold text-stone-800">{item.name}</p>
                                  <p className="mt-0.5 text-[11px] text-stone-500">
                                    {getVariantLabelFromFields(item, t)} · ×{item.quantity} · {formatPrice(item.price)}
                                  </p>
                                  {item.availability_to_confirm && (
                                    <span className="mt-1 inline-block rounded bg-[#F8EFD9] px-2 py-0.5 text-[9px] font-bold text-[#7A622B]">
                                      {t('admin.ordersTable.availabilityRequest')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div>
                          <p className="admin-mobile-label">{t('admin.mobile.pricing')}</p>
                          <div className="mt-2 space-y-1 text-xs text-stone-600">
                            <div className="flex justify-between"><span>{t('admin.ordersTable.subtotal')}</span><span>{formatPrice(order.subtotal)}</span></div>
                            <div className="flex justify-between"><span>{t('admin.ordersTable.discount')}</span><span>{formatPrice(order.discount_amount)}</span></div>
                            <div className="flex justify-between"><span>{t('admin.ordersTable.payment')}</span><span>{t('admin.ordersTable.cashOnDelivery')}</span></div>
                            <div className="flex justify-between border-t border-stone-100 pt-1 font-bold text-[#1F1A17]"><span>Total</span><span>{formatPrice(order.total)}</span></div>
                          </div>
                          {order.order_notes && (
                            <p className="mt-3 text-[11px] italic text-stone-500">{t('admin.ordersTable.notes')}: {order.order_notes}</p>
                          )}
                        </div>

                        {order.status === 'awaiting_availability' ? (
                          <div className="grid grid-cols-2 gap-3">
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => void handleStatusChange(order, 'confirmed')}
                              className="admin-mobile-btn-primary disabled:opacity-60"
                            >
                              {t('admin.ordersTable.confirmAvailability')}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => void handleStatusChange(order, 'cancelled')}
                              className="admin-mobile-btn-danger disabled:opacity-60"
                            >
                              {t('admin.ordersTable.markUnavailable')}
                            </button>
                          </div>
                        ) : (
                          <label className="block">
                            <span className="admin-mobile-label">{t('admin.ordersTable.status')}</span>
                            <select
                              value={order.status}
                              disabled={busyId === order.id}
                              onChange={(event) => void handleStatusChange(order, event.target.value)}
                              className="admin-mobile-input mt-2"
                            >
                              {STATUSES.map((status) => (
                                <option key={status} value={status}>{t(`admin.ordersTable.${status}`)}</option>
                              ))}
                            </select>
                          </label>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <a
                            href={`https://wa.me/${order.customer_phone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(t('admin.ordersTable.contactWhatsappMessage', { name: order.customer_name, orderId: order.id }))}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`admin-mobile-btn-secondary ${order.customer_phone.replace(/\D/g, '') ? '' : 'pointer-events-none opacity-50'}`}
                          >
                            <Phone size={15} />
                            {t('admin.ordersTable.contactCustomer')}
                          </a>
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => confirmRotateAccess(order)}
                            className="admin-mobile-btn-secondary disabled:opacity-60"
                          >
                            <ShieldCheck size={15} />
                            {t('admin.ordersTable.rotateAccess')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => confirmDeleteOrder(order)}
                            className="admin-mobile-btn-danger col-span-2 disabled:opacity-60"
                          >
                            <Trash2 size={15} />
                            {t('admin.ordersTable.delete')}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'messages' && (
          <section className="space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#1F1A17]">{t('admin.tabs.messages', { count: messages.length })}</h2>
            <AdminMobileSearch value={messageSearch} onChange={setMessageSearch} placeholder={t('admin.messagesTable.searchPlaceholder')} />
            {messagesError && <AdminMobileError message={messagesError} onRetry={() => void loadMessages()} retryLabel={t('admin.ordersTable.retry')} />}
            {loadingMessages ? (
              <AdminMobileLoading label={t('admin.messagesTable.loading')} />
            ) : filteredMessages.length === 0 ? (
              <AdminMobileEmpty label={messagesError ? '' : t('admin.messagesTable.noResults')} />
            ) : (
              <div className="space-y-3">
                {filteredMessages.map((message) => (
                  <article key={message.id} className="admin-mobile-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#1F1A17]">{message.fullName}</p>
                        <p className="mt-0.5 truncate text-[11px] text-stone-400">{message.email}</p>
                      </div>
                      <span className={`rounded-full px-2 py-1 text-[9px] font-bold uppercase ${message.status === 'new' ? 'bg-[#F8EFD9] text-[#7A622B]' : 'bg-stone-100 text-stone-500'}`}>
                        {t(`admin.messagesTable.${message.status}`)}
                      </span>
                    </div>
                    <p className="mt-3 text-xs font-semibold text-stone-700">{message.subject || '-'}</p>
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-stone-600">{message.message}</p>
                    <p className="mt-3 text-[10px] text-stone-400">{formatDate(message.createdAt, lang)}</p>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      {message.status === 'new' && (
                        <button
                          type="button"
                          disabled={busyId === message.id}
                          onClick={() => void markMessageRead(message)}
                          className="admin-mobile-btn-secondary disabled:opacity-60"
                        >
                          <Mail size={15} />
                          {t('admin.messagesTable.markRead')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === message.id}
                        onClick={() => deleteMessage(message)}
                        className="admin-mobile-btn-danger disabled:opacity-60"
                      >
                        <Trash2 size={15} />
                        {t('admin.messagesTable.delete')}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'subscribers' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-serif text-xl font-semibold text-[#1F1A17]">{t('admin.subscribersTable.total', { count: subscribers.length })}</h2>
            </div>
            <AdminMobileSearch value={subscriberSearch} onChange={setSubscriberSearch} placeholder={t('admin.subscribersTable.searchPlaceholder')} />
            {subscribersError && <AdminMobileError message={subscribersError} onRetry={() => void loadSubscribers()} retryLabel={t('admin.ordersTable.retry')} />}
            {loadingSubscribers ? (
              <AdminMobileLoading label={t('admin.subscribersTable.loading')} />
            ) : filteredSubscribers.length === 0 ? (
              <AdminMobileEmpty label={subscribersError ? '' : t('admin.subscribersTable.noResults')} />
            ) : (
              <div className="space-y-3">
                {filteredSubscribers.map((subscriber) => (
                  <article key={subscriber.id} className="admin-mobile-card flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1F1A17]">{subscriber.email}</p>
                      <p className="mt-1 text-[10px] text-stone-400">{formatDate(subscriber.createdAt, lang)}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === subscriber.id}
                      onClick={() => deleteSubscriber(subscriber)}
                      className="admin-mobile-btn-danger shrink-0 px-3 disabled:opacity-60"
                      aria-label={t('admin.subscribersTable.delete')}
                    >
                      <Trash2 size={15} />
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'reviews' && (
          <section className="space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#1F1A17]">{t('admin.tabs.reviews', { count: reviews.length })}</h2>
            <AdminMobileSearch value={reviewSearch} onChange={setReviewSearch} placeholder={t('admin.reviewsTable.searchPlaceholder')} />
            {reviewsError && <AdminMobileError message={reviewsError} onRetry={() => void loadReviews()} retryLabel={t('admin.ordersTable.retry')} />}
            {loadingReviews ? (
              <AdminMobileLoading label={t('admin.reviewsTable.loading')} />
            ) : filteredReviews.length === 0 ? (
              <AdminMobileEmpty label={reviewsError ? '' : t('admin.reviewsTable.noResults')} />
            ) : (
              <div className="space-y-3">
                {filteredReviews.map((review) => (
                  <article key={review.id} className="admin-mobile-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#1F1A17]">{review.customerName}</p>
                        <p className="mt-0.5 truncate text-[11px] text-stone-400">{review.product_id}</p>
                      </div>
                      <span className="text-xs font-bold text-[#A88645]">{'★'.repeat(review.rating)}</span>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-stone-600">{review.comment}</p>
                    <p className="mt-2 text-[10px] text-stone-400">
                      {formatDate(review.createdAt, lang)} · {t(`admin.reviewsTable.${review.status}`)}
                    </p>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      {review.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === review.id}
                            onClick={() => void moderateReview(review, 'approved')}
                            className="admin-mobile-btn-primary disabled:opacity-60"
                          >
                            <Check size={15} />
                            {t('admin.reviewsTable.approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === review.id}
                            onClick={() => void moderateReview(review, 'rejected')}
                            className="admin-mobile-btn-secondary disabled:opacity-60"
                          >
                            {t('admin.reviewsTable.reject')}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={busyId === review.id}
                        onClick={() => deleteReview(review)}
                        className={`admin-mobile-btn-danger ${review.status === 'pending' ? 'col-span-2' : ''} disabled:opacity-60`}
                      >
                        <Trash2 size={15} />
                        {t('admin.reviewsTable.delete')}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <AdminMobileTabBar active={activeTab} counts={tabCounts} onChange={setActiveTab} />

      {formOpen && (
        <div className="admin-mobile-modal-backdrop" role="presentation" onMouseDown={() => !savingProduct && setFormOpen(false)}>
          <div
            className="admin-mobile-sheet admin-mobile-form-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-product-form-title"
            dir={dir}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-stone-100 bg-white/95 px-5 py-4 backdrop-blur">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#A88645]">{t('admin.dashboard.heading')}</p>
                <h2 id="admin-product-form-title" className="truncate font-serif text-lg font-semibold text-[#1F1A17]">
                  {editingProduct ? t('admin.form.editTitle', { name: editingProduct.name }) : t('admin.form.newTitle')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                disabled={savingProduct}
                className="admin-mobile-icon-btn"
                aria-label={t('admin.mobile.close')}
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 px-5 py-5">
              <AdminMobileField label={t('admin.form.name')}>
                <input className="admin-mobile-input" value={form.name} onChange={(e) => updateForm({ name: e.target.value })} />
              </AdminMobileField>
              <AdminMobileField label={t('admin.form.description')}>
                <textarea className="admin-mobile-input min-h-24" value={form.description} onChange={(e) => updateForm({ description: e.target.value })} />
              </AdminMobileField>
              <div className="grid grid-cols-2 gap-3">
                <AdminMobileField label={t('admin.form.price')}>
                  <input type="number" min="0" className="admin-mobile-input" value={form.price} onChange={(e) => updateForm({ price: e.target.value })} />
                </AdminMobileField>
                <AdminMobileField label={t('admin.form.stock')}>
                  <input type="number" min="0" className="admin-mobile-input" value={form.stock} onChange={(e) => updateForm({ stock: e.target.value })} />
                </AdminMobileField>
              </div>
              <AdminMobileField label={t('admin.form.compareAtPrice')}>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  className="admin-mobile-input"
                  value={form.compareAtPrice}
                  onChange={(e) => updateForm({ compareAtPrice: e.target.value })}
                  aria-describedby="admin-mobile-compare-at-price-help"
                />
                <p id="admin-mobile-compare-at-price-help" className="text-[10px] leading-relaxed text-stone-400">
                  {t('admin.form.compareAtPriceHelp')}
                </p>
              </AdminMobileField>
              <AdminMobileField label={t('admin.form.category')}>
                <select className="admin-mobile-input" value={form.category} onChange={(e) => updateForm({ category: e.target.value })}>
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>{t(`admin.catalog.${category}`)}</option>
                  ))}
                </select>
              </AdminMobileField>
              <AdminMobileField label={t('admin.form.material')}>
                <input className="admin-mobile-input" value={form.material} onChange={(e) => updateForm({ material: e.target.value })} />
              </AdminMobileField>
              <AdminMobileField label={t('admin.form.color')}>
                <input className="admin-mobile-input" value={form.color} onChange={(e) => updateForm({ color: e.target.value })} />
              </AdminMobileField>
              <AdminMobileField label={t('admin.form.images')}>
                <textarea className="admin-mobile-input min-h-20" value={form.images} onChange={(e) => updateForm({ images: e.target.value })} />
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleImageUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => uploadInputRef.current?.click()}
                  className="admin-mobile-btn-secondary mt-3 w-full disabled:opacity-60"
                >
                  {uploading ? <RefreshCw size={15} className="animate-spin" /> : <ImagePlus size={15} />}
                  {uploading ? t('admin.form.uploading') : t('admin.form.upload')}
                </button>
                <p className="mt-2 text-[10px] leading-relaxed text-stone-400">{t('admin.form.uploadNote')}</p>
              </AdminMobileField>

              <details className="rounded-2xl border border-[#E8DFD1] bg-[#FCFAF6] p-4">
                <summary className="cursor-pointer list-none text-xs font-bold uppercase tracking-[0.2em] text-[#7A622B]">
                  {t('admin.form.googlePreview')} / {t('admin.form.seoScore')}
                </summary>
                <div className="mt-4 space-y-4">
                  <AdminMobileField label={t('admin.form.seoTitle')}>
                    <input className="admin-mobile-input" maxLength={70} value={form.seoTitle} onChange={(e) => updateForm({ seoTitle: e.target.value })} />
                  </AdminMobileField>
                  <AdminMobileField label={t('admin.form.metaDescription')}>
                    <textarea className="admin-mobile-input min-h-20" maxLength={170} value={form.metaDescription} onChange={(e) => updateForm({ metaDescription: e.target.value })} />
                  </AdminMobileField>
                  <AdminMobileField label={t('admin.form.urlSlug')}>
                    <input
                      className="admin-mobile-input"
                      value={form.slug}
                      onChange={(e) => {
                        setSlugManuallyEdited(true);
                        updateForm({ slug: e.target.value });
                      }}
                    />
                  </AdminMobileField>
                  <AdminMobileField label={t('admin.form.imageAltText')}>
                    <input className="admin-mobile-input" value={form.imageAltText} onChange={(e) => updateForm({ imageAltText: e.target.value })} />
                  </AdminMobileField>
                  <AdminMobileField label={t('admin.form.productTags')}>
                    <div className="flex gap-2">
                      <input
                        className="admin-mobile-input"
                        value={form.tagInput}
                        placeholder={t('admin.form.productTagsPlaceholder')}
                        onChange={(e) => updateForm({ tagInput: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addListItem('tags', 'tagInput');
                          }
                        }}
                      />
                      <button type="button" onClick={() => addListItem('tags', 'tagInput')} className="admin-mobile-btn-secondary shrink-0 px-4">
                        {t('admin.form.addTag')}
                      </button>
                    </div>
                    <TagList tags={form.tags} onRemove={(index) => removeListItem('tags', index)} />
                  </AdminMobileField>
                  <AdminMobileField label={t('admin.form.primaryKeyword')}>
                    <input className="admin-mobile-input" value={form.primaryKeyword} onChange={(e) => updateForm({ primaryKeyword: e.target.value })} />
                  </AdminMobileField>
                  <AdminMobileField label={t('admin.form.secondaryKeywords')}>
                    <div className="flex gap-2">
                      <input
                        className="admin-mobile-input"
                        value={form.secondaryKeywordInput}
                        placeholder={t('admin.form.secondaryKeywordsPlaceholder')}
                        onChange={(e) => updateForm({ secondaryKeywordInput: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addListItem('secondaryKeywords', 'secondaryKeywordInput');
                          }
                        }}
                      />
                      <button type="button" onClick={() => addListItem('secondaryKeywords', 'secondaryKeywordInput')} className="admin-mobile-btn-secondary shrink-0 px-4">
                        {t('admin.form.addKeyword')}
                      </button>
                    </div>
                    <TagList tags={form.secondaryKeywords} onRemove={(index) => removeListItem('secondaryKeywords', index)} />
                  </AdminMobileField>
                  <div className="rounded-xl border border-stone-200 bg-white p-3">
                    <p className="text-[10px] text-stone-400">ccjaouhara.com/product/{form.slug || '...'}</p>
                    <p className="mt-1 truncate text-xs font-semibold text-[#1F1A17]">{form.seoTitle || t('admin.form.noMetaDescription')}</p>
                    <p className="mt-1 line-clamp-2 text-[11px] text-stone-500">{form.metaDescription || t('admin.form.noMetaDescription')}</p>
                  </div>
                </div>
              </details>

              {editingProduct?.variants?.length ? (
                <p className="rounded-xl bg-stone-50 px-4 py-3 text-[11px] text-stone-500">
                  {editingProduct.variants.length} variants · {editingProduct.inventory_policy || 'tracked'} · {t('admin.form.variantPreserved') || 'preserved'}
                </p>
              ) : null}

              {formError && <AdminMobileError message={formError} />}

              <div className="grid grid-cols-2 gap-3">
                <button type="button" disabled={savingProduct} onClick={() => setFormOpen(false)} className="admin-mobile-btn-secondary disabled:opacity-60">
                  {t('admin.form.cancel')}
                </button>
                <button type="button" disabled={savingProduct} onClick={() => void submitProduct()} className="admin-mobile-btn-primary disabled:opacity-60">
                  <UploadCloud size={15} />
                  {savingProduct ? t('admin.mobile.saving') : editingProduct ? t('admin.form.commit') : t('admin.form.introduce')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmState && (
        <AdminMobileConfirmSheet
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          busy={busyId !== null}
          onCancel={() => setConfirmState(null)}
          onConfirm={async () => {
            const action = confirmState.onConfirm;
            setConfirmState(null);
            await action();
          }}
        />
      )}
    </div>
  );
}

function AdminMobileSearch({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="block">
      <span className="sr-only">{placeholder}</span>
      <span className="relative block">
        <Search size={16} className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-stone-400" />
        <input
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="admin-mobile-input !ps-11"
        />
      </span>
    </label>
  );
}

function AdminMobileLoading({ label }: { label: string }) {
  return (
    <div className="admin-mobile-card flex items-center justify-center gap-3 py-10 text-xs text-stone-500">
      <RefreshCw size={16} className="animate-spin text-[#A88645]" />
      {label}
    </div>
  );
}

function AdminMobileEmpty({ label }: { label: string }) {
  return (
    <div className="admin-mobile-card py-10 text-center text-xs text-stone-400">
      {label || <Package size={22} className="mx-auto opacity-40" />}
    </div>
  );
}

function AdminMobileError({ message, onRetry, retryLabel }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700" role="alert">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="shrink-0 font-bold underline">
          {retryLabel}
        </button>
      )}
    </div>
  );
}

function AdminMobileField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="admin-mobile-label">{label}</span>
      <div className="mt-2">{children}</div>
    </label>
  );
}

function TagList({ tags, onRemove }: { tags: string[]; onRemove: (index: number) => void }) {
  if (!tags.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {tags.map((tag, index) => (
        <span key={`${tag}-${index}`} className="inline-flex items-center gap-1 rounded-full bg-[#F8EFD9] px-3 py-1 text-[10px] font-semibold text-[#7A622B]">
          {tag}
          <button type="button" onClick={() => onRemove(index)} aria-label={`Remove ${tag}`}>
            <X size={11} />
          </button>
        </span>
      ))}
    </div>
  );
}
