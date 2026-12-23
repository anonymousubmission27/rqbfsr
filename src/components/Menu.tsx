import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Button with a drop-down panel (closes on outside click and Esc). */
export default function Menu({ label, children, align = "right", title }: { label: ReactNode; children: ReactNode; align?: "left" | "right"; title?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // the panel is moved back inside the window when it would come out of it (button near an edge, narrow screen)
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open || !panel.current) { setShift(0); return; }
    const r = panel.current.getBoundingClientRect(), w = document.documentElement.clientWidth;
    setShift(r.right > w - 8 ? Math.max(8 - r.left, w - 8 - r.right) : r.left < 8 ? 8 - r.left : 0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", down);
    addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", down); removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button className="menu-trigger" aria-expanded={open} aria-haspopup="true" title={title} onClick={() => setOpen(o => !o)}>{label}</button>
      {open && (
        <div className={`menu-panel ${align}`} role="menu" ref={panel}
          style={shift ? { transform: `translateX(${shift}px)` } : undefined}>{children}</div>
      )}
    </div>
  );
}
