"use client";

import { copyText } from "@/lib/utils";
import { useEffect, useState, useCallback, useMemo } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useAppStore } from "@/lib/store";
import {
  Link2,
  Search,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  Trash2,
  Ban,
  Share2,
  Eye,
  BarChart3,
} from "lucide-react";
import { useConfirm } from "@/components/providers/ModalProvider";
import PageTransition from "@/components/ui/PageTransition";
import DataTable from "@/components/ui/DataTable";
import AdminBackButton from "@/components/admin/AdminBackButton";

interface ShareLinkItem {
  id: string;
  path: string;
  token: string;
  jti: string;
  expiresAt: string;
  loginRequired: boolean;
  itemName: string;
  isCollection: boolean;
  maxUses: number | null;
  preventDownload: boolean;
  hasWatermark: boolean;
  watermarkText: string | null;
  viewCount: number;
  createdAt: string;
  createdBy: string | null;
}

type StatusFilter = "all" | "active" | "expired";

export default function ShareLinkManager() {
  const [links, setLinks] = useState<ShareLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [isRefetching, setIsRefetching] = useState(false);
  const { addToast } = useAppStore();
  const { confirm } = useConfirm();
  const t = useTranslations("AdminPage");
  const format = useFormatter();

  const fetchLinks = useCallback(
    async (isBackground = false) => {
      if (isBackground) setIsRefetching(true);
      else setLoading(true);
      setError("");
      try {
        const res = await fetch("/api/share/list");
        if (!res.ok) throw new Error("Failed to fetch");
        const data = await res.json();
        setLinks(Array.isArray(data) ? data : []);
      } catch {
        setError(t("shareLinkLoadFailed"));
      } finally {
        if (isBackground) setIsRefetching(false);
        else setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    fetchLinks();
  }, [fetchLinks]);

  const filteredLinks = useMemo(() => {
    const now = new Date();
    return links.filter((link) => {
      const matchesSearch =
        !search ||
        link.itemName.toLowerCase().includes(search.toLowerCase()) ||
        link.path.toLowerCase().includes(search.toLowerCase()) ||
        (link.createdBy || "").toLowerCase().includes(search.toLowerCase());

      const isExpired = new Date(link.expiresAt) < now;
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && !isExpired) ||
        (statusFilter === "expired" && isExpired);

      return matchesSearch && matchesStatus;
    });
  }, [links, search, statusFilter]);

  const handleCopyUrl = async (link: ShareLinkItem) => {
    const baseUrl = window.location.origin;
    const url = `${baseUrl}${link.path}?share_token=${link.token}`;
    if (!(await copyText(url))) {
      addToast({ message: t("copyFailed"), type: "error" });
      return;
    }
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleRevoke = async (link: ShareLinkItem) => {
    const confirmed = await confirm(
      t("revokeShareLinkConfirm", { itemName: link.itemName }),
      {
        title: t("revokeShareLinkTitle"),
        confirmText: t("confirmRevoke"),
        variant: "destructive",
      },
    );
    if (!confirmed) return;
    setActionLoading(link.id);

    // Optimistic update
    setLinks((prev) => prev.filter((l) => l.id !== link.id));

    try {
      const res = await fetch("/api/share/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jti: link.jti }),
      });
      if (!res.ok) throw new Error("Failed to revoke");
      await fetchLinks(true);
    } catch {
      await fetchLinks(true);
      addToast({ message: t("shareLinkRevokeFailed"), type: "error" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = async (link: ShareLinkItem) => {
    const confirmed = await confirm(
      t("deleteShareLinkConfirm", { itemName: link.itemName }),
      {
        title: t("deleteShareLinkTitle"),
        confirmText: t("confirmDeleteLink"),
        variant: "destructive",
      },
    );
    if (!confirmed) return;
    setActionLoading(link.id);

    // Optimistic update
    setLinks((prev) => prev.filter((l) => l.id !== link.id));

    try {
      const res = await fetch("/api/share/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: link.id,
          jti: link.jti,
        }),
      });
      if (!res.ok) throw new Error("Failed to delete");
      await fetchLinks(true);
    } catch {
      await fetchLinks(true);
      addToast({ message: t("shareLinkDeleteFailed"), type: "error" });
    } finally {
      setActionLoading(null);
    }
  };

  const getExpiryStatus = (expiresAt: string) => {
    const now = new Date();
    const expiry = new Date(expiresAt);
    const diffMs = expiry.getTime() - now.getTime();
    if (diffMs < 0)
      return { label: t("expired"), class: "text-red-500 dark:text-red-400" };
    const diffHours = diffMs / (1000 * 60 * 60);
    if (diffHours < 24)
      return {
        label: t("hoursLeft", { hours: Math.ceil(diffHours) }),
        class: "text-amber-500 dark:text-amber-400",
      };
    const diffDays = Math.floor(diffHours / 24);
    return {
      label: t("daysLeft", { days: diffDays }),
      class: "text-emerald-600 dark:text-emerald-400",
    };
  };

  const statusCounts = useMemo(() => {
    const now = new Date();
    const active = links.filter((l) => new Date(l.expiresAt) >= now).length;
    const expired = links.filter((l) => new Date(l.expiresAt) < now).length;
    return { all: links.length, active, expired };
  }, [links]);

  const analytics = useMemo(() => {
    const totalViews = links.reduce((sum, l) => sum + l.viewCount, 0);
    const avgViews = links.length > 0 ? totalViews / links.length : 0;
    const topLinks = [...links]
      .sort((a, b) => b.viewCount - a.viewCount)
      .slice(0, 5);
    return { totalViews, avgViews, topLinks };
  }, [links]);

  return (
    <PageTransition>
      <div className="p-6 max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
              {t("shareLinks")}
              {isRefetching && (
                <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
              )}
            </h1>
            <p className="text-muted-foreground mt-1">
              {t("shareLinkSubtitle")}
            </p>
          </div>
          <AdminBackButton />
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 mb-4 bg-destructive/10 border border-destructive/30 rounded-lg text-destructive text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Analytics Summary */}
        {links.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <Link2 size={14} />
                <span className="text-xs font-medium uppercase tracking-wider">
                  {t("totalLinks")}
                </span>
              </div>
              <p className="text-2xl font-bold text-foreground tabular-nums">
                {statusCounts.all}
              </p>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <Eye size={14} />
                <span className="text-xs font-medium uppercase tracking-wider">
                  {t("totalViews")}
                </span>
              </div>
              <p className="text-2xl font-bold text-foreground tabular-nums">
                {analytics.totalViews.toLocaleString()}
              </p>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <BarChart3 size={14} />
                <span className="text-xs font-medium uppercase tracking-wider">
                  {t("avgViewsPerLink")}
                </span>
              </div>
              <p className="text-2xl font-bold text-foreground tabular-nums">
                {analytics.avgViews.toFixed(1)}
              </p>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <Share2 size={14} />
                <span className="text-xs font-medium uppercase tracking-wider">
                  {t("topShared")}
                </span>
              </div>
              {analytics.topLinks.length > 0 ? (
                <p
                  className="text-sm text-foreground truncate"
                  title={analytics.topLinks[0].itemName}
                >
                  {analytics.topLinks[0].itemName}
                  <span className="text-muted-foreground ml-1 text-xs">
                    ({analytics.topLinks[0].viewCount})
                  </span>
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("noViewsYet")}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("shareLinkSearchPlaceholder")}
              className="w-full pl-10 pr-4 py-2 bg-background border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-primary"
            />
          </div>
          <div className="flex gap-2">
            {(["all", "active", "expired"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-2 rounded-lg text-sm transition-colors ${
                  statusFilter === s
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-accent"
                }`}
              >
                {s === "all" && t("all")}
                {s === "active" && t("active")}
                {s === "expired" && t("expired")}
                <span className="ml-1.5 opacity-60">{statusCounts[s]}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <DataTable<ShareLinkItem>
          columns={[
            {
              key: "itemName",
              header: t("item"),
              render: (link) => (
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="truncate max-w-[200px]">
                    <span className="text-foreground font-medium">
                      {link.itemName}
                    </span>
                    {link.isCollection && (
                      <span className="ml-2 text-xs bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded">
                        {t("collection")}
                      </span>
                    )}
                  </div>
                </div>
              ),
            },
            {
              key: "path",
              header: t("path"),
              hideOnMobile: true,
              render: (link) => (
                <code className="text-muted-foreground text-xs font-mono truncate max-w-[180px] block">
                  {link.path}
                </code>
              ),
            },
            {
              key: "createdBy",
              header: t("creator"),
              hideOnMobile: true,
              render: (link) => (
                <span className="text-muted-foreground">
                  {link.createdBy || "—"}
                </span>
              ),
            },
            {
              key: "viewCount",
              header: t("views"),
              hideOnMobile: true,
              render: (link) => (
                <span className="text-muted-foreground">{link.viewCount}</span>
              ),
            },
            {
              key: "expiresAt",
              header: t("validUntil"),
              render: (link) => (
                <span className="text-muted-foreground text-xs">
                  {format.dateTime(new Date(link.expiresAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              ),
            },
            {
              key: "status",
              header: t("status"),
              render: (link) => {
                const status = getExpiryStatus(link.expiresAt);
                return (
                  <span className={`text-xs font-medium ${status.class}`}>
                    {status.label}
                  </span>
                );
              },
            },
            {
              key: "actions",
              header: t("actions"),
              headerClassName: "text-right",
              cellClassName: "text-right",
              render: (link) => {
                const isExpired = new Date(link.expiresAt) < new Date();
                return (
                  <div className="flex items-center justify-end gap-1">
                    <button
                      onClick={() => handleCopyUrl(link)}
                      className="p-1.5 hover:bg-accent rounded text-muted-foreground hover:text-foreground transition-colors"
                      title={t("copyUrl")}
                    >
                      {copiedId === link.id ? (
                        <Check className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                    {!isExpired && (
                      <button
                        onClick={() => handleRevoke(link)}
                        disabled={actionLoading === link.id}
                        className="p-1.5 hover:bg-amber-500/10 rounded text-muted-foreground hover:text-amber-500 dark:hover:text-amber-400 transition-colors"
                        title={t("revoke")}
                      >
                        {actionLoading === link.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Ban className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(link)}
                      disabled={actionLoading === link.id}
                      className="p-1.5 hover:bg-red-500/10 rounded text-muted-foreground hover:text-red-500 dark:hover:text-red-400 transition-colors"
                      title={t("deleteShareLinkTitle")}
                    >
                      {actionLoading === link.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                );
              },
            },
          ]}
          data={filteredLinks}
          keyExtractor={(link) => link.id}
          loading={loading}
          skeletonRows={8}
          emptyState={
            <div className="text-center py-20 text-muted-foreground">
              <Share2 className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>
                {links.length === 0 ? t("noShareLinks") : t("noMatchFilter")}
              </p>
            </div>
          }
          mobileActions={(link) => {
            const isExpired = new Date(link.expiresAt) < new Date();
            return (
              <div className="flex items-center justify-end gap-1">
                <button
                  onClick={() => handleCopyUrl(link)}
                  className="p-1.5 hover:bg-accent rounded text-muted-foreground hover:text-foreground transition-colors"
                  title={t("copyUrl")}
                >
                  {copiedId === link.id ? (
                    <Check className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
                {!isExpired && (
                  <button
                    onClick={() => handleRevoke(link)}
                    disabled={actionLoading === link.id}
                    className="p-1.5 hover:bg-amber-500/10 rounded text-muted-foreground hover:text-amber-500 dark:hover:text-amber-400 transition-colors"
                    title={t("revoke")}
                  >
                    {actionLoading === link.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Ban className="w-4 h-4" />
                    )}
                  </button>
                )}
                <button
                  onClick={() => handleDelete(link)}
                  disabled={actionLoading === link.id}
                  className="p-1.5 hover:bg-red-500/10 rounded text-muted-foreground hover:text-red-500 dark:hover:text-red-400 transition-colors"
                  title={t("deleteShareLinkTitle")}
                >
                  {actionLoading === link.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            );
          }}
        />

        {/* Summary */}
        {!loading && links.length > 0 && (
          <div className="mt-4 text-xs text-muted-foreground text-right">
            {filteredLinks.length !== links.length
              ? t("linksOfTotal", {
                  filtered: filteredLinks.length,
                  total: links.length,
                })
              : t("linksTotal", { total: links.length })}
          </div>
        )}
      </div>
    </PageTransition>
  );
}
