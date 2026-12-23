"use client";

import React, { useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

interface ModalShellProps {
  onClose: () => void;
  className?: string;
  /** Leave out only when the content renders its own `DialogTitle`. */
  title?: React.ReactNode;
  variant?: "default" | "slideUp";
  children: React.ReactNode;
}

export default function ModalShell({
  onClose,
  className,
  title,
  variant = "default",
  children,
}: ModalShellProps) {
  const t = useTranslations("Common");
  const isSlideUp = variant === "slideUp";
  // There is no Radix trigger to give the focus back to.
  const [opener] = useState(() => document.activeElement);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      {/* Not in a portal: a portal mounts late, after the content's effects. */}
      <DialogPrimitive.Overlay asChild>
        <motion.div
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={isSlideUp ? { opacity: 0 } : undefined}
        >
          <DialogPrimitive.Content
            asChild
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (opener instanceof HTMLElement) opener.focus();
            }}
          >
            <motion.div
              className={cn(
                "relative w-full max-w-md bg-background p-6 rounded-lg shadow-xl",
                className,
              )}
              initial={isSlideUp ? { scale: 0.9, y: 20 } : { scale: 0.9 }}
              animate={isSlideUp ? { scale: 1, y: 0 } : { scale: 1 }}
              exit={isSlideUp ? { scale: 0.9, y: 20 } : undefined}
            >
              {title != null && (
                <DialogPrimitive.Title className="text-lg font-semibold mb-4 pr-8 break-words">
                  {title}
                </DialogPrimitive.Title>
              )}
              {children}
              <DialogPrimitive.Close
                className="absolute top-3 right-3 text-muted-foreground hover:text-foreground z-10"
                aria-label={t("close")}
              >
                <X size={20} />
              </DialogPrimitive.Close>
            </motion.div>
          </DialogPrimitive.Content>
        </motion.div>
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Root>
  );
}
