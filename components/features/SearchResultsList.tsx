"use client";

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams, useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store";
import Loading from "@/components/common/Loading";
import FileList from "@/components/file-browser/FileList";
import type { DriveFile } from "@/lib/drive";
import { motion } from "framer-motion";
import React from "react";
import EmptyState from "@/components/file-browser/EmptyState";
import { SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import { useUser } from "@/hooks/useUser";
import { useFileQuickActions } from "@/hooks/useFileQuickActions";

export default function SearchResultsList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchTerm = searchParams.get("q");
  const folderId = searchParams.get("folderId");
  const searchType = searchParams.get("searchType") || "name";
  const filters = new URLSearchParams();
  for (const name of ["mimeType", "modifiedTime", "minSize"]) {
    const value = searchParams.get(name);
    if (value && value !== "any") filters.set(name, value);
  }
  const filterQuery = filters.toString();
  const hasCriteria = !!searchTerm || !!filterQuery;
  const { shareToken, addToast, currentFolderId } = useAppStore();
  const user = useUser();
  const quickActions = useFileQuickActions(shareToken);
  const t = useTranslations("SearchResultsList");
  const apiError = useApiError();

  const {
    data: results = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: [
      "search-page-results",
      searchTerm,
      folderId,
      searchType,
      filterQuery,
      shareToken,
    ],
    queryFn: async () => {
      const isGlobalSearch = !folderId;
      const apiPath = isGlobalSearch ? "/api/search/global" : "/api/search";

      const url = new URL(apiPath, window.location.origin);
      url.search = filterQuery;
      if (searchTerm) url.searchParams.append("q", searchTerm);
      url.searchParams.append("searchType", searchType);

      if (!isGlobalSearch && folderId) {
        url.searchParams.append("folderId", folderId);
      }

      if (shareToken) {
        url.searchParams.append("share_token", shareToken);
      }

      const response = await fetch(url.toString());
      const data = await response.json();

      if (!response.ok) {
        throw new Error(apiError(data, t("searchError")));
      }
      return data.files as DriveFile[];
    },
    enabled: hasCriteria,
    staleTime: 60 * 1000,
    retry: 1,
  });

  const createSlug = (name: string) =>
    encodeURIComponent(name.replace(/\s+/g, "-").toLowerCase());

  const isAdmin = user?.role === "ADMIN" && !user?.isGuest;

  const handleItemClick = useCallback(
    (file: DriveFile) => {
      let destinationUrl = "";
      const parentFolder = file.parents?.[0] || currentFolderId;

      if (file.isFolder) {
        destinationUrl = `/folder/${encodeURIComponent(file.id)}`;
      } else if (parentFolder) {
        destinationUrl = `/folder/${encodeURIComponent(parentFolder)}/file/${encodeURIComponent(file.id)}/${createSlug(
          file.name,
        )}`;
      } else {
        addToast({
          message: t("locationError"),
          type: "error",
        });
        return;
      }

      if (shareToken) {
        destinationUrl += `?share_token=${shareToken}`;
      }

      router.push(destinationUrl);
    },
    [router, shareToken, addToast, currentFolderId, t],
  );

  if (isLoading) {
    return <Loading />;
  }

  if (error) {
    return (
      <div className="text-center py-20 text-red-500">
        {t("errorPrefix", {
          error: (error as Error).message || "Unknown error",
        })}
      </div>
    );
  }

  return (
    <motion.div
      className="py-3"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <h1 className="text-xl font-bold mb-8">
        {t("title", { searchTerm: searchTerm || "" })}
      </h1>
      {results.length > 0 ? (
        <FileList
          files={results}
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
