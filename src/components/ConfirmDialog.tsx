// SPDX-License-Identifier: GPL-3.0-or-later
import type { Ref } from 'react';

interface Props {
  ref?: Ref<HTMLDialogElement>;
  id: string;
  title: string;
  message: string;
  confirmLabel: string;
  confirmId?: string;
  destructive?: boolean;
  disabled?: boolean;
  onResult: (confirmed: boolean) => void;
}

export function ConfirmDialog({ ref, id, title, message, confirmLabel, confirmId, destructive, disabled, onResult }: Props) {
  return (
    <dialog
      ref={ref}
      id={id}
      className="launcher-dialog"
      data-destructive={destructive}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={({ currentTarget }) => {
        const confirmed = currentTarget.returnValue === 'confirm';
        currentTarget.returnValue = '';
        onResult(confirmed);
      }}
    >
      <form method="dialog">
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-text`}>{message}</p>
        <div className="dialog-actions">
          <button
            className="btn"
            type="submit"
            value="cancel"
          >
            Cancel
          </button>
          <button
            className="btn sunset"
            type="submit"
            value="confirm"
            id={confirmId ?? `${id}-accept`}
            disabled={disabled}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
