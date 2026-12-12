import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import "./dialogs.css";
import "./runs.css";

/** Modal shell shared by the run dialogs: focus moves to the title and returns to the opener on close. */
export function RunDialog({ title, close, busy = false, size = "default", children }: {
  title: string;
  close: () => void;
  busy?: boolean;
  size?: "default" | "wide" | "xl" | "settings";
  children: ReactNode;
}) {
  const element = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = element.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    heading.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog ref={element} className={size === "xl" ? "planning-dialog run-dialog-xl" : size === "settings" ? "planning-dialog run-dialog-settings" : size === "wide" ? "planning-dialog run-dialog-wide" : "planning-dialog"}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}>
      <header className="planning-dialog__header">
        <h2 ref={heading} id={id} tabIndex={-1}>{title}</h2>
      </header>
      {children}
    </dialog>
  );
}
