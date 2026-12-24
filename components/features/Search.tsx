"use client";

import { useAppPathname } from "@/hooks/useAppPathname";
import { useRootFolderId } from "@/components/providers/RootFolderProvider";
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAppStore } from "@/lib/store";
import {
  X,
  Globe,
  FileText,
  ScanText,
  Filter,
  Calendar,
  HardDrive,
  File,
  History,
  Loader2,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";

interface SearchProps {
  onSearchClose?: () => void;
}

export default function Search({ onSearchClose }: SearchProps) {
  const rootFolderId = useRootFolderId();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isSearchPage = useAppPathname().startsWith("/search");
  const { currentFolderId } = useAppStore();
  const t = useTranslations("Search");

  const [searchTerm, setSearchTerm] = useState("");
  const [searchType, setSearchType] = useState<"name" | "fullText">("name");
  const [isGlobalSearch, setIsGlobalSearch] = useState(!currentFolderId);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastPushedQuery = useRef<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [mimeType, setMimeType] = useState("any");
  const [modifiedTime, setModifiedTime] = useState("any");
  const [minSize, setMinSize] = useState("");

  const RECENT_SEARCHES_KEY = "zee-index:recent-searches";
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(
        window.localStorage.getItem(RECENT_SEARCHES_KEY) || "[]",
      );
    } catch {
      return [];
    }
  });
  const [showRecent, setShowRecent] = useState(false);

  const saveRecentSearch = useCallback((term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const next = [trimmed, ...prev.filter((s) => s !== trimmed)].slice(0, 5);
      try {
        window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // noop
      }
      return next;
    });
  }, []);

  const basePath =
    !currentFolderId || currentFolderId === rootFolderId
      ? "/"
      : `/folder/${encodeURIComponent(currentFolderId)}`;

  const isPendingSearch =
    searchTerm.trim() !== "" &&
    searchTerm.trim() !== (searchParams.get("q") || "");

  const performSearch = useCallback(
    (term: string) => {
      if (
        term.trim() ||
        mimeType !== "any" ||
        modifiedTime !== "any" ||
        minSize
      ) {
        saveRecentSearch(term);
        const params = new URLSearchParams();
        params.set("q", term.trim());
        params.set("searchType", searchType);
        params.set("mimeType", mimeType);
        params.set("modifiedTime", modifiedTime);
        if (minSize) params.set("minSize", minSize);

        // After a reload the store has no folder yet, but the URL still does.
        const folderId = currentFolderId || searchParams.get("folderId");
        if (!isGlobalSearch && folderId) {
          params.set("folderId", folderId);
        }

        // The box was just filled from this URL; do not push it again.
        if (isSearchPage && params.toString() === searchParams.toString()) {
          return;
        }

        lastPushedQuery.current = params.toString();
        router.push(`/search?${params.toString()}`);
        onSearchClose?.();
      } else {
        if (isSearchPage) {
          router.push(basePath);
        }
      }
    },
    [
      router,
      searchType,
      isGlobalSearch,
      currentFolderId,
      onSearchClose,
      basePath,
      isSearchPage,
      searchParams,
      mimeType,
      modifiedTime,
      minSize,
      saveRecentSearch,
    ],
  );

  useEffect(() => {
    const debounceTimer = setTimeout(() => {
      if (
        !isSearchPage &&
        searchTerm.trim() === "" &&
        mimeType === "any" &&
        modifiedTime === "any" &&
        !minSize
      ) {
        return;
      }

      performSearch(searchTerm);
    }, 500);

    return () => clearTimeout(debounceTimer);
  }, [
    searchTerm,
    mimeType,
    modifiedTime,
    minSize,
    isSearchPage,
    performSearch,
  ]);

  useEffect(() => {
    // Our own navigation has landed; the user may have typed more since.
    if (searchParams.toString() === lastPushedQuery.current) {
      lastPushedQuery.current = null;
      return;
    }
    const query = searchParams.get("q");
    if (isSearchPage) {
      setSearchTerm(query || "");
      setMimeType(searchParams.get("mimeType") || "any");
      setModifiedTime(searchParams.get("modifiedTime") || "any");
      setMinSize(searchParams.get("minSize") || "");
      setSearchType(
        searchParams.get("searchType") === "fullText" ? "fullText" : "name",
      );
      setIsGlobalSearch(!searchParams.get("folderId"));
    }
  }, [searchParams, isSearchPage]);

  useEffect(() => {
    if (!isSearchPage) {
      lastPushedQuery.current = null;
      setSearchTerm("");
      setMimeType("any");
      setModifiedTime("any");
      setMinSize("");
      setAdvancedOpen(false);
    }
  }, [isSearchPage]);

  useEffect(() => {
    if (!isSearchPage) setIsGlobalSearch(!currentFolderId);
  }, [currentFolderId, isSearchPage]);

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    performSearch(searchTerm);
  };

  const clearSearch = () => {
    setSearchTerm("");
    setMimeType("any");
    setModifiedTime("any");
    setMinSize("");
    setAdvancedOpen(false);
    inputRef.current?.focus();
    router.push(basePath);
  };

  const placeholderText = isGlobalSearch ? t("searchAll") : t("searchFolder");

  return (
    <form onSubmit={handleFormSubmit} className="w-full relative">
      <div className="relative w-full">
        <button
          type="button"
          onClick={() => setAdvancedOpen(!advancedOpen)}
          className="absolute inset-y-0 left-0 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
          title={t("advancedFilter")}
        >
          <Filter size={18} className={advancedOpen ? "text-primary" : ""} />
        </button>

        <input
          ref={inputRef}
          type="text"
          placeholder={placeholderText}
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setShowRecent(false);
          }}
          onFocus={() => setShowRecent(!searchTerm)}
          onBlur={() => setShowRecent(false)}
          className="w-full pl-10 pr-32 py-2 border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary transition-shadow text-sm"
        />

        {showRecent && recentSearches.length > 0 && (
          <div className="absolute top-full left-0 right-0 z-20 mt-1 p-2 bg-card border rounded-lg shadow-lg">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t("recentSearches")}
              </span>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  try {
                    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
                  } catch {
                    // noop
                  }
                  setRecentSearches([]);
                  setShowRecent(false);
                }}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                {t("clear")}
              </button>
            </div>
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setSearchTerm(term);
                  setShowRecent(false);
                  performSearch(term);
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-sm rounded-md hover:bg-accent text-left"
              >
                <History size={14} className="text-muted-foreground shrink-0" />
                <span className="truncate">{term}</span>
              </button>
            ))}
          </div>
        )}

        {searchTerm && (
          <button
            type="button"
            onClick={isPendingSearch ? undefined : clearSearch}
            className="absolute inset-y-0 right-20 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
            title={isPendingSearch ? t("searching") : t("clear")}
            aria-label={isPendingSearch ? t("searching") : t("clear")}
            disabled={isPendingSearch}
          >
            {isPendingSearch ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <X size={18} />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            setSearchType((prev) => (prev === "name" ? "fullText" : "name"))
          }
          className="absolute inset-y-0 right-10 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
          title={
            searchType === "name" ? t("searchByName") : t("searchByContent")
          }
        >
          {searchType === "name" ? (
            <FileText size={18} />
          ) : (
            <ScanText size={18} className="text-primary" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setIsGlobalSearch(!isGlobalSearch)}
          className="absolute inset-y-0 right-0 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
          title={
            isGlobalSearch ? t("globalSearchActive") : t("enableGlobalSearch")
          }
        >
          <Globe size={18} className={isGlobalSearch ? "text-primary" : ""} />
        </button>
      </div>
      <AnimatePresence>
        {advancedOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="absolute top-full left-0 right-0 z-10 mt-2 p-4 bg-card border rounded-lg shadow-lg grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div className="space-y-1">
              <label
                htmlFor="search-type"
                className="text-xs font-medium text-muted-foreground flex items-center gap-1"
              >
                <File size={12} /> {t("fileType")}
              </label>
              <select
                id="search-type"
                value={mimeType}
                onChange={(e) => setMimeType(e.target.value)}
                className="w-full px-3 py-1.5 border rounded-md bg-background text-sm focus:ring-1 focus:ring-primary"
              >
                <option value="any">{t("typeAll")}</option>
                <option value="image">{t("typeImage")}</option>
                <option value="video">{t("typeVideo")}</option>
                <option value="audio">{t("typeAudio")}</option>
                <option value="pdf">{t("typePdf")}</option>
                <option value="folder">{t("typeFolder")}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="search-modified"
                className="text-xs font-medium text-muted-foreground flex items-center gap-1"
              >
                <Calendar size={12} /> {t("modifiedTime")}
              </label>
              <select
                id="search-modified"
                value={modifiedTime}
                onChange={(e) => setModifiedTime(e.target.value)}
                className="w-full px-3 py-1.5 border rounded-md bg-background text-sm focus:ring-1 focus:ring-primary"
              >
                <option value="any">{t("timeAnytime")}</option>
                <option value="today">{t("timeToday")}</option>
                <option value="week">{t("timeWeek")}</option>
                <option value="month">{t("timeMonth")}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="search-min-size"
                className="text-xs font-medium text-muted-foreground flex items-center gap-1"
              >
                <HardDrive size={12} /> {t("minSize")}
              </label>
              <input
                id="search-min-size"
                type="number"
                placeholder={t("exampleSize")}
                value={minSize}
                onChange={(e) => setMinSize(e.target.value)}
                className="w-full px-3 py-1.5 border rounded-md bg-background text-sm focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="md:col-span-3 flex justify-end">
              <button
                type="submit"
                className="bg-primary text-primary-foreground px-4 py-1.5 rounded-md text-sm font-medium"
              >
                {t("applyFilter")}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}
