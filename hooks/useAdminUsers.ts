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

type Role = "admin" | "editor";

const ROLES = {
  admin: { path: "/api/admin/users", queryKey: ["adminEmails"] },
  editor: { path: "/api/admin/editors", queryKey: ["editorEmails"] },
};

function useRoleEmailsQuery(role: Role) {
  const { path, queryKey } = ROLES[role];
  return useQuery<string[]>({
    queryKey,
    queryFn: () => fetchEmails(path, `Failed to fetch ${role} list`),
    staleTime: 10_000,
  });
}

export const useAdminEmailsQuery = () => useRoleEmailsQuery("admin");
export const useEditorEmailsQuery = () => useRoleEmailsQuery("editor");

function useRoleEmailMutation(role: Role) {
  const { path, queryKey } = ROLES[role];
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
      const response = await fetch(path, {
        method: action === "add" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(
          apiError(
            result,
            action === "add" ? t(`${role}AddFailed`) : t(`${role}RemoveFailed`),
          ),
        );
      queryClient.invalidateQueries({ queryKey });
      return result;
    },
    onMutate: async ({ email, action }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<string[]>(queryKey);
      queryClient.setQueryData<string[]>(queryKey, (old = []) =>
        action === "add"
          ? [...new Set([...old, email])].sort()
          : old.filter((e) => e !== email),
      );
      return { previous };
    },
    onSuccess: (_result, { action }) => {
      addToast({
        message: action === "add" ? t(`${role}Added`) : t(`${role}Removed`),
        type: "success",
      });
    },
    onError: (error, { action }, context) => {
      queryClient.setQueryData(queryKey, context?.previous);
      addToast({
        message: getErrorMessage(
          error,
          action === "add" ? t(`${role}AddFailed`) : t(`${role}RemoveFailed`),
        ),
        type: "error",
      });
    },
  });
}

export const useAdminEmailMutation = () => useRoleEmailMutation("admin");
export const useEditorEmailMutation = () => useRoleEmailMutation("editor");
