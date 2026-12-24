"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Loading from "@/components/common/Loading";
import { motion } from "framer-motion";
import { ArrowLeft, AlertCircle } from "lucide-react";
import { ActivityDetails, ActivityType } from "@/lib/activityLogger";
import { useFormatter, useTranslations } from "next-intl";
import { logger } from "@/lib/logger";

interface LogEntry extends ActivityDetails {
  type: ActivityType;
  timestamp: number;
}

export default function ActivityLogPage() {
  const t = useTranslations("AdminActivityLogPage");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasError, setHasError] = useState(false);
  const { status, data: session } = useSession();
  const router = useRouter();

  const loadLogs = useCallback(async (offset: number) => {
    setIsLoadingMore(true);
    setHasError(false);
    try {
      const res = await fetch(`/api/admin/logs?offset=${offset}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { logs: LogEntry[]; hasMore: boolean };
      setLogs((prev) => (offset === 0 ? data.logs : [...prev, ...data.logs]));
      setHasMore(data.hasMore);
    } catch (err) {
      logger.error({ err }, "[LogsPage] Failed to load logs");
      setHasError(true);
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") void loadLogs(0);
  }, [status, loadLogs]);

  if (status === "loading" || isLoading) {
    return <Loading />;
  }

  if (session?.user?.role !== "ADMIN") {
    return (
      <div className="text-center py-20 text-red-500">
        <AlertCircle className="h-16 w-16 mx-auto mb-4" />
        <h1 className="text-2xl font-bold">{t("accessDenied")}</h1>
        <p className="mt-2 text-muted-foreground">{t("accessDeniedMessage")}</p>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="container mx-auto py-8"
    >
      <div className="flex items-center gap-4 mb-8">
        <button
          aria-label={tCommon("back")}
          onClick={() => router.back()}
          className="p-2 rounded-full hover:bg-accent transition-colors"
        >
          <ArrowLeft size={24} />
        </button>
        <h1 className="text-3xl font-bold">{t("title")}</h1>
      </div>

      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="px-6 py-3 font-medium">
                  {t("time")}
                </th>
                <th scope="col" className="px-6 py-3 font-medium">
                  {t("actionType")}
                </th>
                <th scope="col" className="px-6 py-3 font-medium">
                  {t("detail")}
                </th>
                <th scope="col" className="px-6 py-3 font-medium">
                  {t("actor")}
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log, index) => (
                <tr
                  // New entries are only ever appended, so the position is stable.
                  key={`${log.timestamp}-${log.type}-${index}`}
                  className="border-b last:border-b-0 hover:bg-accent/50 transition-colors"
                >
                  <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                    {format.dateTime(log.timestamp, {
                      dateStyle: "medium",
                      timeStyle: "medium",
                    })}
                  </td>
                  <td className="px-6 py-4">
                    <span className="font-mono text-xs bg-primary/10 text-primary px-2 py-1 rounded-md">
                      {log.type}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    {log.itemName && (
                      <span>
                        {t("item")} <strong>{log.itemName}</strong>
                      </span>
                    )}
                    {log.targetUser && (
                      <span>
                        {t("target")} <strong>{log.targetUser}</strong>
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {log.userEmail || t("systemPublicLink")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {hasError && (
          <p role="alert" className="text-center py-6 text-red-500">
            {t("loadError")}
          </p>
        )}
        {(hasMore || hasError) && (
          <div className="flex justify-center py-4">
            <button
              onClick={() => loadLogs(logs.length)}
              disabled={isLoadingMore}
              className="px-4 py-2 border rounded-lg text-sm font-medium hover:bg-accent transition-colors disabled:opacity-50"
            >
              {t("loadMore")}
            </button>
          </div>
        )}
        {logs.length === 0 && !hasError && (
          <p className="text-center py-12 text-muted-foreground">
            {t("empty")}
          </p>
        )}
      </div>
    </motion.div>
  );
}
