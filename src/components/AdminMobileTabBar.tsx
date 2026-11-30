import { Mail, Package, ShoppingBag, Star, Users } from 'lucide-react';
import { useTranslation } from '../i18n';

export type AdminTab = 'products' | 'orders' | 'messages' | 'subscribers' | 'reviews';

interface Props {
  active: AdminTab;
  counts: Record<AdminTab, number>;
  onChange: (tab: AdminTab) => void;
}

const TAB_ICON = {
  products: Package,
  orders: ShoppingBag,
  messages: Mail,
  subscribers: Users,
  reviews: Star,
} as const;

const TAB_LABEL_KEY = {
  products: 'admin.mobile.tabs.products',
  orders: 'admin.mobile.tabs.orders',
  messages: 'admin.mobile.tabs.messages',
  subscribers: 'admin.mobile.tabs.subscribers',
  reviews: 'admin.mobile.tabs.reviews',
} as const;

export default function AdminMobileTabBar({ active, counts, onChange }: Props) {
  const { t } = useTranslation();
  const tabs = Object.keys(TAB_ICON) as AdminTab[];

  return (
    <nav className="admin-mobile-tabbar" aria-label="Admin sections">
      {tabs.map((tab) => {
        const Icon = TAB_ICON[tab];
        const isActive = active === tab;
        return (
          <button
            key={tab}
            type="button"
            onClick={() => onChange(tab)}
            aria-current={isActive ? 'page' : undefined}
            className={`admin-mobile-tab ${isActive ? 'admin-mobile-tab-active' : ''}`}
          >
            <Icon size={20} strokeWidth={1.8} />
            <span className="mt-1 text-[10px] font-semibold leading-none">
              {t(TAB_LABEL_KEY[tab])}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
