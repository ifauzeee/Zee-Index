"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import { getErrorMessage } from "@/lib/errors";
import { useAppStore } from "@/lib/store";

const fetchEmails = async (
  path: string,
  errorMessage: string,
): Promise<string[]> => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(errorMessage);
  const emails: string[] = await response.json();
  return [...emails].sort();
};

export function useAdminEmailsQuery() {
  return useQuery<string[]>({
    queryKey: ["adminEmails"],
    queryFn: () =>
      fetchEmails("/api/admin/users", "Failed to fetch admin list"),
    staleTime: 10_000,
  });
}

export function useEditorEmailsQuery() {
  return useQuery<string[]>({
    queryKey: ["editorEmails"],
    queryFn: () =>
      fetchEmails("/api/admin/editors", "Failed to fetch editor list"),
    staleTime: 10_000,
  });
}

export function useAdminEmailMutation() {
  const t = useTranslations("AdminPage");
  const apiError = useApiError();
  const queryClient = useQueryClient();
  const addToast = useAppStore((state) => state.addToast);

  return useMutation({
    mutationFn: async ({
      email,
      action,
    }: {
      email: string;
      action: "add" | "remove";
    }) => {
      const response = await fetch("/api/admin/users", {
        method: action === "add" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(
          apiError(
            result,
            action === "add" ? t("adminAddFailed") : t("adminRemoveFailed"),
          ),
        );
      queryClient.invalidateQueries({ queryKey: ["adminEmails"] });
      return result;
    },
    onMutate: async ({ email, action }) => {
      await queryClient.cancelQueries({ queryKey: ["adminEmails"] });
      const previous = queryClient.getQueryData<string[]>(["adminEmails"]);
      queryClient.setQueryData<string[]>(["adminEmails"], (old = []) =>
        action === "add"
          ? [...new Set([...old, email])].sort()
          : old.filter((e) => e !== email),
      );
      return { previous };
    },
    onSuccess: (_result, { action }) => {
      addToast({
        message: action === "add" ? t("adminAdded") : t("adminRemoved"),
        type: "success",
      });
    },
    onError: (error, { action }, context) => {
      queryClient.setQueryData(["adminEmails"], context?.previous);
      addToast({
        message: getErrorMessage(
          error,
          action === "add" ? t("adminAddFailed") : t("adminRemoveFailed"),
        ),
        type: "error",
      });
    },
  });
}

export function useEditorEmailMutation() {
  const t = useTranslations("AdminPage");
  const apiError = useApiError();
  const queryClient = useQueryClient();
  const addToast = useAppStore((state) => state.addToast);

  return useMutation({
    mutationFn: async ({
      email,
      action,
    }: {
      email: string;
      action: "add" | "remove";
    }) => {
      const response = await fetch("/api/admin/editors", {
        method: action === "add" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(
          apiError(
            result,
            action === "add" ? t("editorAddFailed") : t("editorRemoveFailed"),
          ),
        );
      queryClient.invalidateQueries({ queryKey: ["editorEmails"] });
      return result;
    },
    onMutate: async ({ email, action }) => {
      await queryClient.cancelQueries({ queryKey: ["editorEmails"] });
      const previous = queryClient.getQueryData<string[]>(["editorEmails"]);
      queryClient.setQueryData<string[]>(["editorEmails"], (old = []) =>
        action === "add"
          ? [...new Set([...old, email])].sort()
          : old.filter((e) => e !== email),
      );
      return { previous };
    },
    onSuccess: (_result, { action }) => {
      addToast({
        message: action === "add" ? t("editorAdded") : t("editorRemoved"),
        type: "success",
      });
    },
    onError: (error, { action }, context) => {
      queryClient.setQueryData(["editorEmails"], context?.previous);
      addToast({
        message: getErrorMessage(
          error,
          action === "add" ? t("editorAddFailed") : t("editorRemoveFailed"),
        ),
        type: "error",
      });
    },
  });
}
