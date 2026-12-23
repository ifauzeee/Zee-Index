"use client";

import React from "react";
import { MonitorPlay, Copy, Play, ExternalLink, Tv } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslations } from "next-intl";

/** Opens the video in another app; the callback builds that app's URL. */
export type OpenExternal = (toPlayerUrl: (url: string) => string) => void;

interface ExternalPlayerMenuProps {
  onOpenExternal: OpenExternal;
  onCopyUrl: () => void;
}

export function ExternalPlayerMenu({
  onOpenExternal,
  onCopyUrl,
}: ExternalPlayerMenuProps) {
  const t = useTranslations("VideoPlayer");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="p-2 bg-black/40 hover:bg-black/80 text-white rounded-xl backdrop-blur-md border border-white/10 transition-all shadow-lg focus:outline-none"
          title={t("externalStream")}
        >
          <MonitorPlay size={16} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56 bg-zinc-950/90 border-white/10 text-white backdrop-blur-xl z-[100]"
      >
        <DropdownMenuLabel>{t("externalPlayer")}</DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-white/10" />

        <DropdownMenuItem
          className="cursor-pointer hover:bg-white/10 focus:bg-white/10 focus:text-white"
          onClick={onCopyUrl}
        >
          <Copy className="mr-2 h-4 w-4" /> {t("copyUrl")}
        </DropdownMenuItem>

        <DropdownMenuItem
          className="cursor-pointer hover:bg-white/10 focus:bg-white/10 focus:text-white"
          onClick={() => onOpenExternal((url) => `vlc://${url}`)}
        >
          <Play className="mr-2 h-4 w-4" /> {t("openInVlcPc")}
        </DropdownMenuItem>

        <DropdownMenuItem
          className="cursor-pointer hover:bg-white/10 focus:bg-white/10 focus:text-white"
          onClick={() =>
            onOpenExternal(
              (url) =>
                `intent:${url}#Intent;package=org.videolan.vlc;type=video/*;scheme=https;end`,
            )
          }
        >
          <Play className="mr-2 h-4 w-4" /> VLC (Android)
        </DropdownMenuItem>

        <DropdownMenuItem
          className="cursor-pointer hover:bg-white/10 focus:bg-white/10 focus:text-white"
          onClick={() =>
            onOpenExternal(
              (url) =>
                `intent:${url}#Intent;package=com.mxtech.videoplayer.ad;type=video/*;scheme=https;end`,
            )
          }
        >
          <Play className="mr-2 h-4 w-4" /> MX Player (Free)
        </DropdownMenuItem>

        <DropdownMenuItem
          className="cursor-pointer hover:bg-white/10 focus:bg-white/10 focus:text-white"
          onClick={() =>
            onOpenExternal(
              (url) =>
                `intent:${url}#Intent;package=com.mxtech.videoplayer.pro;type=video/*;scheme=https;end`,
            )
          }
        >
          <Play className="mr-2 h-4 w-4" /> MX Player (Pro)
        </DropdownMenuItem>

        <DropdownMenuItem
          className="cursor-pointer hover:bg-white/10 focus:bg-white/10 focus:text-white"
          onClick={() =>
            onOpenExternal(
              (url) =>
                `infuse://x-callback-url/play?url=${encodeURIComponent(url)}`,
            )
          }
        >
          <Play className="mr-2 h-4 w-4" /> Infuse (iOS/Mac)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface VideoControlsOverlayProps {
  controlsVisible: boolean;
  isMobile: boolean;
  isTheaterMode: boolean;
  webViewLink?: string;
  preventDownload?: boolean;
  onOpenExternal: OpenExternal;
  onCopyUrl: () => void;
  onToggleTheater: () => void;
}

export function VideoControlsOverlay({
  controlsVisible,
  isMobile,
  isTheaterMode,
  webViewLink,
  preventDownload,
  onOpenExternal,
  onCopyUrl,
  onToggleTheater,
}: VideoControlsOverlayProps) {
  const t = useTranslations("VideoPlayer");

  return (
    <div
      className={cn(
        "absolute top-4 right-4 flex flex-col items-end gap-3 z-20 transition-all duration-500",
        controlsVisible ? "opacity-100" : "opacity-0 pointer-events-none",
      )}
    >
      {!preventDownload && (
        <ExternalPlayerMenu
          onOpenExternal={onOpenExternal}
          onCopyUrl={onCopyUrl}
        />
      )}

      {webViewLink && !isMobile && !preventDownload && (
        <a
          href={webViewLink}
          target="_blank"
          rel="noreferrer"
          data-prevent-nprogress="true"
          data-nprogress="off"
          className="p-2 bg-black/40 hover:bg-black/80 text-white rounded-xl backdrop-blur-md border border-white/10 transition-all shadow-lg"
          title={t("openOriginalDrive")}
        >
          <ExternalLink size={16} />
        </a>
      )}

      {!isMobile && !preventDownload && (
        <button
          onClick={onToggleTheater}
          className={cn(
            "p-2 rounded-xl backdrop-blur-md border border-white/10 transition-all shadow-lg",
            isTheaterMode
              ? "bg-primary text-primary-foreground"
              : "bg-black/40 hover:bg-black/80 text-white",
          )}
          title={t("theaterMode")}
        >
          <Tv size={16} />
        </button>
      )}
    </div>
  );
}
