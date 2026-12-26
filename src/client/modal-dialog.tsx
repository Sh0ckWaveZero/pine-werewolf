import React, { useEffect, useRef } from "react";

export function ModalDialog({
  className,
  labelledBy,
  describedBy,
  ariaLabel,
  onClose,
  children,
}: {
  className?: string;
  labelledBy?: string;
  describedBy?: string;
  ariaLabel?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);

  // The latest close callback for the dialog's close listener, written after
  // commit so render stays pure.
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = ref.current!;
    let active = true;

    if (!dialog.open) dialog.showModal();
    const target =
      dialog.querySelector<HTMLElement>("[data-autofocus], [autofocus]") ??
      dialog.querySelector<HTMLElement>(
        "button.gold, input:not([type=hidden])",
      );
    target?.focus();

    const handleCancel = (e: Event) => {
      e.preventDefault();
    };
    const handleClose = () => {
      if (active) onCloseRef.current();
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);

    return () => {
      active = false;
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-label={ariaLabel}
      {...({ closedby: "none" } as Record<string, string>)}
    >
      {children}
    </dialog>
  );
}
