"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { format } from "date-fns";
import {
  AlertTriangle,
  AlertCircle,
  AlertOctagon,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Eye,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Bell,
  Play,
} from "lucide-react";
import { CardSkeleton } from "@/components/admin/skeletons";
import PageTransition from "@/components/ui/PageTransition";
import AdminBackButton from "@/components/admin/AdminBackButton";

type IncidentStatus = "open" | "acknowledged" | "resolved";
type IncidentSeverity = "warning" | "error" | "critical";

interface IncidentRecord {
  id: string;
  ruleId: string;
  fingerprint: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  createdAt: number;
  updatedAt: number;
  lastTriggeredAt: number;
  triggerCount: number;
  sourceEventIds: string[];
  metadata?: Record<string, unknown>;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
  resolvedAt?: number;
  resolvedBy?: string;
  cooldownSeconds: number;
}

interface ListResponse {
  incidents: IncidentRecord[];
  total: number;
  openCount: number;
}

type StatusFilter = "all" | IncidentStatus;

const SEVERITY_CONFIG = {
  warning: {
    icon: AlertTriangle,
    label: "severityWarning",
    class: "text-amber-500 bg-amber-500/10 border-amber-500/20",
  },
  error: {
    icon: AlertCircle,
    label: "severityError",
    class: "text-orange-500 bg-orange-500/10 border-orange-500/20",
  },
  critical: {
    icon: AlertOctagon,
    label: "severityCritical",
    class: "text-red-500 bg-red-500/10 border-red-500/20",
  },
} as const satisfies Record<IncidentSeverity, object>;

const STATUS_CONFIG = {
  open: {
    label: "incidentOpen",
    class: "text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/30",
  },
  acknowledged: {
    label: "incidentAcknowledged",
    class: "text-amber-400 bg-amber-900/30 border-amber-800/30",
  },
  resolved: {
    label: "incidentResolved",
    class:
      "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
  },
} as const satisfies Record<IncidentStatus, object>;

const ITEMS_PER_PAGE = 20;

export default function IncidentMonitor() {
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [openCount, setOpenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [evalLoading, setEvalLoading] = useState(false);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [offset, setOffset] = useState(0);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const t = useTranslations("AdminPage");

  const fetchIncidents = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        limit: String(ITEMS_PER_PAGE),
        offset: String(offset),
        status: statusFilter,
      });
      const res = await fetch(`/api/admin/incidents?${params}`);
      if (!res.ok) throw new Error("Failed to fetch");
      const data: ListResponse = await res.json();
      setIncidents(data.incidents || []);
      setTotal(data.total || 0);
      setOpenCount(data.openCount || 0);
    } catch {
      setError(t("incidentLoadFailed"));
    } finally {
      setLoading(false);
    }
  }, [offset, statusFilter, t]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  const handleEvaluate = async () => {
    setEvalLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/incidents/evaluate", {
        method: "POST",
      });
      if (!res.ok) throw new Error("Failed to evaluate");
      await fetchIncidents();
    } catch {
      setError(t("incidentEvalFailed"));
    } finally {
      setEvalLoading(false);
    }
  };

  const handleUpdateStatus = async (id: string, status: IncidentStatus) => {
    setActionLoading(id);
    setError("");
    try {
      const res = await fetch("/api/admin/incidents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      if (!res.ok) throw new Error("Failed to update");
      await fetchIncidents();
    } catch {
      setError(t("incidentUpdateFailed"));
    } finally {
      setActionLoading(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
  const currentPage = Math.floor(offset / ITEMS_PER_PAGE) + 1;

  const goToPage = (page: number) => {
    setOffset((page - 1) * ITEMS_PER_PAGE);
  };

  const handleFilterChange = (status: StatusFilter) => {
    setStatusFilter(status);
    setOffset(0);
  };

  return (
    <PageTransition>
      <div className="p-6 max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight">
              {t("incidentMonitor")}
            </h1>
            <p className="text-muted-foreground mt-1">
              {t("incidentSubtitle")}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <AdminBackButton />
            {openCount > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500/10 border border-red-500/30 rounded-lg text-red-700 dark:text-red-300 text-sm">
                <Bell className="w-4 h-4" />
                {t("incidentOpenCount", { count: openCount })}
              </div>
            )}
            <button
              onClick={handleEvaluate}
              disabled={evalLoading}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors text-sm"
            >
              {evalLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              {t("evaluateRules")}
            </button>
            <button
              onClick={fetchIncidents}
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2 bg-muted hover:bg-accent disabled:opacity-50 text-foreground rounded-lg transition-colors text-sm"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              {t("refresh")}
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 mb-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-700 dark:text-red-300 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Status filter tabs */}
        <div className="flex gap-2 mb-6">
          {(["all", "open", "acknowledged", "resolved"] as const).map((s) => (
            <button
              key={s}
              onClick={() => handleFilterChange(s)}
              className={`px-3 py-2 rounded-lg text-sm transition-colors ${
                statusFilter === s
                  ? "bg-indigo-600 text-white"
                  : "bg-muted text-muted-foreground hover:bg-accent"
              }`}
            >
              {t(s === "all" ? "all" : STATUS_CONFIG[s].label)}
            </button>
          ))}
        </div>

        {/* List */}
        {loading ? (
          <CardSkeleton count={4} />
        ) : incidents.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <ShieldAlert className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>{t("noIncidents")}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {incidents.map((inc) => {
              const SevIcon = SEVERITY_CONFIG[inc.severity].icon;
              const statusCfg = STATUS_CONFIG[inc.status];
              const sevCfg = SEVERITY_CONFIG[inc.severity];

              return (
                <div
                  key={inc.id}
                  className="bg-card border border-border rounded-xl p-5 hover:border-foreground/20 transition-colors"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`p-2 rounded-lg shrink-0 ${sevCfg.class}`}
                      >
                        <SevIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-foreground font-semibold">
                            {inc.title}
                          </h3>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sevCfg.class}`}
                          >
                            {t(sevCfg.label)}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusCfg.class}`}
                          >
                            {t(statusCfg.label)}
                          </span>
                        </div>
                        <p className="text-muted-foreground text-sm mt-1 line-clamp-2">
                          {inc.description}
                        </p>
                        <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                          <span>
                            {t("incidentRule")}{" "}
                            <code className="text-muted-foreground font-mono">
                              {inc.ruleId}
                            </code>
                          </span>
                          <span>
                            {t("incidentTriggered")}{" "}
                            {format(
                              new Date(inc.lastTriggeredAt),
                              "dd MMM HH:mm",
                            )}{" "}
                            (x{inc.triggerCount})
                          </span>
                          {inc.acknowledgedBy && (
                            <span>
                              {t("incidentAcknowledgedBy", {
                                name: inc.acknowledgedBy,
                              })}
                            </span>
                          )}
                          {inc.resolvedBy && (
                            <span>
                              {t("incidentResolvedBy", {
                                name: inc.resolvedBy,
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {inc.status === "open" && (
                        <button
                          onClick={() =>
                            handleUpdateStatus(inc.id, "acknowledged")
                          }
                          disabled={actionLoading === inc.id}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                        >
                          {actionLoading === inc.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          {t("acknowledge")}
                        </button>
                      )}
                      {(inc.status === "open" ||
                        inc.status === "acknowledged") && (
                        <button
                          onClick={() => handleUpdateStatus(inc.id, "resolved")}
                          disabled={actionLoading === inc.id}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-700 dark:text-emerald-300 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                        >
                          {actionLoading === inc.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {t("resolve")}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && !loading && (
          <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
            <span className="text-sm text-muted-foreground">
              {t("pageRange", {
                from: offset + 1,
                to: Math.min(offset + ITEMS_PER_PAGE, total),
                total,
              })}
              {statusFilter === "all" && (
                <span className="ml-2 text-muted-foreground">
                  ({t("incidentOpenCount", { count: openCount })})
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => goToPage(currentPage - 1)}
                aria-label={t("previousPage")}
                disabled={currentPage === 1}
                className="p-2 rounded-lg bg-muted text-muted-foreground hover:bg-accent disabled:opacity-30 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm text-muted-foreground px-2">
                {currentPage} / {totalPages}
              </span>
              <button
                onClick={() => goToPage(currentPage + 1)}
                aria-label={t("nextPage")}
                disabled={currentPage === totalPages}
                className="p-2 rounded-lg bg-muted text-muted-foreground hover:bg-accent disabled:opacity-30 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </PageTransition>
  );
}
