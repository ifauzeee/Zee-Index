"use client";

import { motion, AnimatePresence } from "framer-motion";
import React, { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export function ContextMenuItem({
  onClick,
  icon: Icon,
  label,
  variant = "default",
  disabled = false,
}: {
  onClick?: () => void;
  icon: React.ElementType;
  label: string;
  variant?: "default" | "danger" | "warning";
  disabled?: boolean;
}) {
  return (
    <li role="none">
      <button
        role="menuitem"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "w-full text-left flex items-center gap-4 md:gap-2 px-6 md:px-4 py-4 md:py-2 text-base md:text-sm font-medium transition-colors active:bg-accent disabled:opacity-50 disabled:cursor-not-allowed select-none outline-none focus:outline-none focus:bg-accent/50",
          variant === "danger"
            ? "text-red-600 dark:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10"
            : variant === "warning"
              ? "text-yellow-600 dark:text-yellow-500 hover:bg-yellow-50 dark:hover:bg-yellow-900/10"
              : "text-foreground hover:bg-accent/50",
        )}
      >
        <Icon
          className={cn(
            "size-[22px] md:size-4 shrink-0",
            variant === "danger"
              ? "text-red-500"
              : variant === "warning"
                ? "text-yellow-500"
                : "text-muted-foreground",
          )}
        />
        {label}
      </button>
    </li>
  );
}

/** A menu at the pointer on desktop, a sheet from the bottom on phones. */
export function ContextMenuPanel({
  x,
  y,
  onClose,
  cancelLabel,
  children,
}: {
  x: number;
  y: number;
  onClose: () => void;
  cancelLabel: string;
  children: React.ReactNode;
}) {
  const [isDesktop, setIsDesktop] = useState(false);
  const [mounted, setMounted] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: y, left: x });

  useEffect(() => {
    setMounted(true);
    const checkScreen = () => {
      setIsDesktop(window.innerWidth >= 768);
    };
    checkScreen();
    window.addEventListener("resize", checkScreen);
    return () => window.removeEventListener("resize", checkScreen);
  }, []);

  useEffect(() => {
    if (isDesktop && menuRef.current) {
      const { innerWidth, innerHeight } = window;
      const { offsetWidth, offsetHeight } = menuRef.current;

      let newLeft = x;
      let newTop = y;

      if (x + offsetWidth > innerWidth) {
        newLeft = x - offsetWidth;
      }

      if (y + offsetHeight > innerHeight) {
        newTop = y - offsetHeight;
      }

      setPosition({ top: newTop, left: newLeft });
    }
  }, [x, y, isDesktop]);

  // Callers pass a new onClose on every render.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!mounted) return;
    const previous = document.activeElement as HTMLElement | null;
    const menu = menuRef.current?.querySelector<HTMLElement>('[role="menu"]');
    menu?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (e.key !== "Escape" && !step) return;
      e.preventDefault();
      e.stopPropagation();
      if (!step) return closeRef.current();
      const items = Array.from(
        menu?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not(:disabled)',
        ) ?? [],
      );
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next = index < 0 && step < 0 ? -1 : index + step;
      items[(next + items.length) % items.length]?.focus();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previous?.focus();
    };
  }, [mounted]);

  const desktopStyle = isDesktop
    ? { top: position.top, left: position.left }
    : undefined;

  const content = (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[9999] select-none"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <motion.div
          ref={menuRef}
          className={cn(
            "bg-background/95 backdrop-blur-md border shadow-2xl z-[10000] overflow-hidden select-none",
            "fixed bottom-0 left-0 w-full rounded-t-3xl border-t pb-safe",
            "md:fixed md:w-64 md:rounded-xl md:border md:bottom-auto md:left-auto md:pb-0",
          )}
          style={desktopStyle}
          initial={isDesktop ? { opacity: 0, scale: 0.98 } : { y: "100%" }}
          animate={isDesktop ? { opacity: 1, scale: 1 } : { y: 0 }}
          exit={isDesktop ? { opacity: 0, scale: 0.98 } : { y: "100%" }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.preventDefault()}
        >
          <div
            className="flex md:hidden items-center justify-center pt-4 pb-2"
            onClick={onClose}
          >
            <div className="w-12 h-1.5 bg-muted-foreground/20 rounded-full" />
          </div>

          <div className="max-h-[80vh] overflow-y-auto overscroll-contain">
            <ul
              role="menu"
              tabIndex={-1}
              className="outline-none py-2 md:py-1 space-y-0.5 md:space-y-0"
            >
              {children}
            </ul>
          </div>

          <div className="p-4 pt-2 mt-2 md:hidden bg-background">
            <button
              onClick={onClose}
              className="w-full py-3.5 bg-muted/50 text-foreground rounded-2xl font-semibold active:scale-95 transition-transform"
            >
              {cancelLabel}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );

  if (!mounted) return null;
  return createPortal(content, document.body);
}
