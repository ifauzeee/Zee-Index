"use client";
import { useState, useEffect, useCallback, Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAppStore } from "@/lib/store";
import FileList from "@/components/file-browser/FileList";
import type { DriveFile } from "@/lib/drive";
import { getItemHref } from "@/lib/file-location";
import { motion } from "framer-motion";
import React from "react";
import EmptyState from "@/components/file-browser/EmptyState";
import { Link, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import { useUser } from "@/hooks/useUser";
import { useFileQuickActions } from "@/hooks/useFileQuickActions";

function SharedCollectionPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const addToast = useAppStore((state) => state.addToast);
  const user = useUser();
  const shareId = params.shareId as string;
  const shareToken = searchParams.get("share_token");
  const quickActions = useFileQuickActions(shareToken);
  const t = useTranslations("SharedCollectionPage");
  const apiError = useApiError();

  const [items, setItems] = useState<DriveFile[]>([]);
  const [collectionName, setCollectionName] = useState(t("defaultName"));
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = user?.role === "ADMIN" && !user?.isGuest;
  const handleItemClick = useCallback(
    (file: DriveFile) => {
      const href = getItemHref(file);
      if (!href) {
        addToast({
          message: t("locationError"),
          type: "error",
        });
        return;
      }

      router.push(
        shareToken
          ? `${href}?share_token=${encodeURIComponent(shareToken)}`
          : href,
      );
    },
    [router, shareToken, addToast, t],
  );
  useEffect(() => {
    if (!shareId || !shareToken) {
      setError(t("invalidLink"));
      setIsLoading(false);
      return;
    }

    const fetchCollectionItems = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const url = new URL(
          `/api/share/items/${shareId}`,
          window.location.origin,
        );
        url.searchParams.append("share_token", shareToken);

        const response = await fetch(url.toString());
        const data = await response.json();

        if (!response.ok) {
          if (response.status === 401) {
            const here = window.location.pathname + window.location.search;
            router.push(`/login?callbackUrl=${encodeURIComponent(here)}`);
          }
          throw new Error(apiError(data, t("loadError")));
        }

        setItems(data.items);
        setCollectionName(data.collectionName || t("defaultName"));
      } catch (err: unknown) {
        const errorMessage =
          err instanceof Error ? err.message : "Unknown error.";
        setError(errorMessage);
        addToast({ message: errorMessage, type: "error" });
      } finally {
        setIsLoading(false);
      }
    };

    fetchCollectionItems();
  }, [shareId, shareToken, addToast, router, t, apiError]);

  if (isLoading) {
    return (
      <motion.div
        className="py-3"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <h1 className="text-xl font-bold mb-8 flex items-center gap-2">
          <Link size={20} /> {collectionName}
        </h1>
        <div className="flex flex-col gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 border bg-card rounded-lg p-3 min-h-[68px]"
            >
              <div className="w-10 h-10 shrink-0 rounded shimmer" />
              <div className="flex-1 min-w-0">
                <div className="h-4 w-1/3 shimmer rounded-md mb-2" />
                <div className="h-3 w-1/4 shimmer rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      className="py-3"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <h1 className="text-xl font-bold mb-8 flex items-center gap-2">
        <Link size={20} /> {collectionName}
      </h1>
      {error ? (
        <div className="mt-8 text-center py-20 text-muted-foreground">
          <EmptyState icon={SearchX} title={t("failedTitle")} message={error} />
        </div>
      ) : items.length > 0 ? (
        <FileList
          files={items}
          onItemClick={handleItemClick}
          activeFileId={null}
          {...quickActions}
          isAdmin={isAdmin}
          navigatingId={null}
        />
      ) : (
        <div className="mt-8 text-center py-20 text-muted-foreground">
          <EmptyState
            icon={SearchX}
            title={t("emptyTitle")}
            message={t("emptyMessage")}
          />
        </div>
      )}
    </motion.div>
  );
}

export default function SharedCollectionPageSuspense() {
  return (
    <Suspense
      fallback={
        <motion.div
          className="py-3"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <h1 className="text-xl font-bold mb-8 flex items-center gap-2">
            <div className="h-7 w-48 shimmer rounded-md bg-muted" />
          </h1>
          <div className="flex flex-col gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 border bg-card rounded-lg p-3 min-h-[68px]"
              >
                <div className="w-10 h-10 shrink-0 rounded shimmer" />
                <div className="flex-1 min-w-0">
                  <div className="h-4 w-1/3 shimmer rounded-md mb-2" />
                  <div className="h-3 w-1/4 shimmer rounded-md" />
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      }
    >
      <SharedCollectionPage />
    </Suspense>
  );
}
