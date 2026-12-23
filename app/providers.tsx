"use client";

import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { RootFolderProvider } from "@/components/providers/RootFolderProvider";
import { ModalProvider } from "@/components/providers/ModalProvider";
import { AppInitializer } from "@/components/providers/AppInitializer";

type Props = {
  children?: React.ReactNode;
  nonce?: string;
  rootFolderId: string;
};

const ReactQueryDevtools = dynamic(
  () =>
    import("@tanstack/react-query-devtools").then((m) => m.ReactQueryDevtools),
  { ssr: false },
);

export function Providers({ children, nonce, rootFolderId }: Props) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            gcTime: 10 * 60 * 1000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <SessionProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          nonce={nonce}
        >
          <AppInitializer>
            <ModalProvider>
              <RootFolderProvider value={rootFolderId}>
                {children}
              </RootFolderProvider>
            </ModalProvider>
          </AppInitializer>
        </ThemeProvider>
        {process.env.NODE_ENV === "development" && (
          <ReactQueryDevtools initialIsOpen={false} />
        )}
      </QueryClientProvider>
    </SessionProvider>
  );
}
