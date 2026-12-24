import type { ReactElement, ReactNode, RefObject } from "react";
import { InterfaceIcon } from "../Icon";

export type ConfirmDialogProps = Readonly<{
  dialogRef: RefObject<HTMLDialogElement | null>;
  id: string;
  heading: string;
  children: ReactNode;
  keepLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose?: () => void;
}>;

export function ConfirmDialog({ dialogRef, id, heading, children, keepLabel, confirmLabel, onClose, onConfirm }: ConfirmDialogProps): ReactElement {
  return (
    <dialog aria-labelledby={`${id}-heading`} className="mm-confirm" id={id} onClose={onClose} ref={dialogRef}>
      <form method="dialog">
        <h2 id={`${id}-heading`}><InterfaceIcon name="warning" />{heading}</h2>
        {children}
        <div className="mm-confirm__actions">
          <button className="mm-secondary-action" value="cancel">{keepLabel}</button>
          <button className="mm-primary-action" onClick={onConfirm} value="confirm">{confirmLabel}</button>
        </div>
      </form>
    </dialog>
  );
}
