import { Modal } from './Modal';
import { Button } from './Button';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  /** The way out that changes nothing (default "Cancel"). */
  cancelLabel?: string;
  danger?: boolean;
  /** Stacking class, for a confirmation opened over something drawn above the default `z-50`. */
  zIndexClass?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = true, zIndexClass, busy = false, onConfirm, onCancel,
}: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onCancel} maxWidth="max-w-sm" zIndexClass={zIndexClass}>
      <h2 className="text-sm font-semibold text-[var(--theme-text-primary)]">{title}</h2>
      <div className="mt-2 text-xs text-[var(--theme-text-secondary)]">{message}</div>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} size="sm" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
