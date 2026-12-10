export type InventoryPolicy = 'tracked' | 'availability_to_confirm';

export interface ProductVariant {
  id: string;
  sku?: string;
  finish: string;
  color: string;
  images: string[];
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  compareAtPrice?: number | null;
  images: string[];
  stock: number;
  category: string;
  material: string;
  color: string;
  rating?: number | null;
  reviews?: number | null;
  seoTitle?: string;
  metaDescription?: string;
  slug?: string;
  imageAltText?: string;
  tags?: string[];
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  variants?: ProductVariant[];
  inventory_policy?: InventoryPolicy;
}

export interface OrderItem {
  product_id: string;
  name: string;
  price: number;
  quantity: number;
  selected_size: string;
  image: string;
  variant_id?: string;
  variant_sku?: string;
  variant_finish?: string;
  variant_color?: string;
  variant_label?: string;
  availability_to_confirm?: boolean;
}

export interface Order {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  customer_country: string;
  customer_city: string;
  customer_street: string;
  customer_apartment?: string;
  payment_method: string;
  order_notes?: string;
  items: OrderItem[];
  subtotal: number;
  shipping_cost: number;
  discount_amount: number;
  discount_code?: string;
  total: number;
  idempotency_key?: string;
  // Server-only SHA-256 digest of the one-time customer access code.
  access_token_hash?: string;
  status: 'pending' | 'awaiting_availability' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  created_at: string;
}

// Public DTO for customer-facing order lookup. Deliberately excludes every
// customer contact field, delivery address, notes, idempotency key and token
// digest. The plaintext access code is returned only once by order creation.
export interface PublicOrderItem {
  product_id: string;
  name: string;
  price: number;
  quantity: number;
  selected_size: string;
  image: string;
  variant_id?: string;
  variant_sku?: string;
  variant_finish?: string;
  variant_color?: string;
  variant_label?: string;
  availability_to_confirm?: boolean;
}

export interface PublicOrder {
  id: string;
  status: Order['status'];
  created_at: string;
  payment_method: string;
  items: PublicOrderItem[];
  subtotal: number;
  shipping_cost: number;
  discount_amount: number;
  discount_code: string;
  total: number;
}

export type BlogLocale = 'en' | 'fr' | 'ar';
export type BlogStatus = 'draft' | 'published';

export interface BlogTranslation {
  locale: BlogLocale;
  title: string;
  excerpt: string;
  contentHtml: string;
  categoryLabel: string;
  tags: string[];
  seoTitle: string;
  metaDescription: string;
  coverAlt: string;
}

export interface PublicBlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  categoryKey: string;
  categoryLabel: string;
  coverImageUrl: string;
  coverImageAlt: string;
  author: string;
  publishedAt: string;
  updatedAt: string;
  tags: string[];
  availableLocales: BlogLocale[];
}

export interface PublicBlogArticle extends PublicBlogPost {
  contentHtml: string;
  // Optional because the retired database-backed blog DTO does not provide
  // these fields. The six static articles always supply them.
  seoTitle?: string;
  metaDescription?: string;
  ogTitle?: string;
  ogDescription?: string;
  focusKeyword?: string;
  coverImageCaption?: string;
  readingMinutes?: number;
}

export interface BlogAdminPost {
  id: string;
  slug: string;
  status: BlogStatus;
  categoryKey: string;
  coverImageUrl: string;
  coverImagePath: string;
  author: string;
  version: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  translations: Record<BlogLocale, BlogTranslation>;
}

export interface BlogKpis {
  total: number;
  published: number;
  drafts: number;
}

export interface BlogCategoryOption {
  key: string;
  label: string;
}

export interface BlogAdminListResponse {
  posts: BlogAdminPost[];
  kpis: BlogKpis;
  categories: BlogCategoryOption[];
}

export interface ContactMessage {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  createdAt: string;
  status: 'new' | 'read';
}

export interface Subscriber {
  id: string;
  email: string;
  createdAt: string;
  status: 'active';
}

export interface CartItem {
  id: string; // product_id + variant id for variants, otherwise product_id + selected_size
  product_id: string;
  name: string;
  price: number;
  quantity: number;
  selected_size: string;
  image: string;
  max_stock: number;
  variant_id?: string;
  variant_sku?: string;
  variant_finish?: string;
  variant_color?: string;
  variant_label?: string;
  availability_to_confirm?: boolean;
}
export interface Review {
  id: string;
  product_id: string;
  customerName: string;
  customerEmail?: string;
  rating: number;
  comment: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
}

// Public DTO: never expose customer email or moderation status to shoppers.
export interface PublicReview {
  id: string;
  product_id: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}