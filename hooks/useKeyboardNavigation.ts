"use client";

import { useAppPathname } from "@/hooks/useAppPathname";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

interface UseKeyboardNavigationProps {
  files: Array<{ id: string; name: string; mimeType: string }>;
  onFileOpen?: (file: { id: string; name: string; mimeType: string }) => void;
  onFilePreview?: (file: {
    id: string;
    name: string;
    mimeType: string;
  }) => void;
  onFileDelete?: (file: { id: string; name: string; mimeType: string }) => void;
  onFileRename?: (file: { id: string; name: string; mimeType: string }) => void;
  onOpenSearch?: () => void;
}

export function useKeyboardNavigation({
  files,
  onFileOpen,
  onFilePreview,
  onFileDelete,
  onFileRename,
  onOpenSearch,
}: UseKeyboardNavigationProps) {
  const router = useRouter();
  const pathname = useAppPathname();
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const [searchBuffer, setSearchBuffer] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.defaultPrevented ||
        target.isContentEditable ||
        target.closest?.(
          'input, textarea, select, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      ) {
        return;
      }
      // Enter and Space belong to the focused control.
      if (
        (e.key === "Enter" || e.key === " ") &&
        target.closest?.('button, a[href], summary, [role="button"]')
      ) {
        return;
      }

      // A clicked button keeps focus and would still get Enter and Space, so
      // moving the highlight takes the focus off it.
      const moveTo = (index: number) => {
        target.blur?.();
        setFocusedIndex(index);
      };

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          moveTo(Math.min(focusedIndex + 1, files.length - 1));
          break;

        case "ArrowUp":
          e.preventDefault();
          moveTo(Math.max(focusedIndex - 1, 0));
          break;

        case "Enter":
          if (focusedIndex >= 0 && focusedIndex < files.length) {
            const file = files[focusedIndex];
            if (file.mimeType === "application/vnd.google-apps.folder") {
              router.push(`/folder/${encodeURIComponent(file.id)}`);
            } else if (onFileOpen) {
              onFileOpen(file);
            }
          }
          break;

        case "Backspace":
          if (searchBuffer.length > 0) {
            setSearchBuffer((prev) => prev.slice(0, -1));
          } else if (pathname !== "/" && !pathname?.startsWith("/admin")) {
            e.preventDefault();
            router.back();
          }
          break;

        case "Home":
          e.preventDefault();
          moveTo(0);
          break;

        case "End":
          e.preventDefault();
          moveTo(files.length - 1);
          break;

        case "Escape":
          setFocusedIndex(-1);
          setSearchBuffer("");
          break;

        case " ":
          e.preventDefault();
          if (
            !e.repeat &&
            focusedIndex >= 0 &&
            focusedIndex < files.length &&
            onFilePreview
          ) {
            onFilePreview(files[focusedIndex]);
          }
          break;

        case "Delete":
          if (
            focusedIndex >= 0 &&
            focusedIndex < files.length &&
            onFileDelete
          ) {
            e.preventDefault();
            onFileDelete(files[focusedIndex]);
          }
          break;

        case "F2":
          if (
            focusedIndex >= 0 &&
            focusedIndex < files.length &&
            onFileRename
          ) {
            e.preventDefault();
            onFileRename(files[focusedIndex]);
          }
          break;

        case "/":
          if (searchBuffer.length === 0 && onOpenSearch) {
            e.preventDefault();
            onOpenSearch();
          }
          break;

        default:
          if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            const newBuffer = searchBuffer + e.key.toLowerCase();
            setSearchBuffer(newBuffer);

            const matchIndex = files.findIndex((file) =>
              file.name.toLowerCase().startsWith(newBuffer),
            );

            if (matchIndex !== -1) {
              moveTo(matchIndex);
            }

            if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
            searchTimerRef.current = setTimeout(() => setSearchBuffer(""), 500);
          }
          break;
      }
    },
    [
      files,
      focusedIndex,
      router,
      pathname,
      onFileOpen,
      onFilePreview,
      onFileDelete,
      onFileRename,
      onOpenSearch,
      searchBuffer,
    ],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [handleKeyDown]);

  useEffect(() => {
    setFocusedIndex(-1);
  }, [pathname]);

  useEffect(() => {
    if (focusedIndex >= 0) {
      const element = document.querySelector(
        `[data-file-index="${focusedIndex}"]`,
      );
      if (element) {
        element.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
  }, [focusedIndex]);

  return {
    focusedIndex,
    setFocusedIndex,
  };
}
