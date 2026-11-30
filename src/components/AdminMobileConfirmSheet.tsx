import { AlertTriangle } from 'lucide-react';
import { useTranslation } from '../i18n';

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function AdminMobileConfirmSheet({
  title,
  message,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
}: Props) {
  const { t } = useTranslation();

  return (
    <div className="admin-mobile-modal-backdrop" role="presentation" onMouseDown={busy ? undefined : onCancel}>
      <div
        className="admin-mobile-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="admin-confirm-title"
        aria-describedby="admin-confirm-message"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="admin-confirm-title" className="font-serif text-lg font-semibold text-[#1F1A17]">
              {title}
            </h2>
            <p id="admin-confirm-message" className="mt-2 text-sm leading-relaxed text-stone-600">
              {message}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="admin-mobile-btn-secondary disabled:opacity-50"
          >
            {t('admin.mobile.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="admin-mobile-btn-danger disabled:opacity-60"
          >
            {busy ? t('admin.mobile.deleting') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
