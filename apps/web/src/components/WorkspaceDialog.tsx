import { useEffect, useId, useRef, type ReactNode } from "react";

export function WorkspaceDialog({ title, onClose, children, busy = false, className = "" }: {
  title: string; onClose: () => void; children: ReactNode; busy?: boolean; className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return <dialog ref={dialog} className={`workspace-dialog card ${className}`} aria-labelledby={heading} onClose={onClose}
    onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <header className="section-heading"><h2 id={heading}>{title}</h2>
      <button type="button" className="secondary icon-button" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}>×</button>
    </header>
    {children}
  </dialog>;
}
