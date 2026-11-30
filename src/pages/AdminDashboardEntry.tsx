import { Product } from '../types';
import { useAdminShellMode } from '../hooks/useAdminShellMode';
import AdminDashboard from './AdminDashboard';
import AdminDashboardMobile from './AdminDashboardMobile';

interface Props {
  products: Product[];
  isLoadingProducts: boolean;
  onRefreshProducts: () => void | Promise<void>;
}

/**
 * Keeps the existing desktop dashboard untouched while routing iPhone-sized
 * viewports and Home Screen launches to the dedicated mobile admin shell.
 */
export default function AdminDashboardEntry(props: Props) {
  const useMobileShell = useAdminShellMode(true);
  return useMobileShell ? <AdminDashboardMobile {...props} /> : <AdminDashboard {...props} />;
}
