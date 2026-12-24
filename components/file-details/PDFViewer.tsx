"use client";

import { useState, useRef } from "react";
import { Document, Page, Thumbnail, pdfjs } from "react-pdf";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Loader2,
  Download,
  Maximize,
  Menu,
  RotateCw,
} from "lucide-react";
import { cn, triggerDownload } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { useTranslations } from "next-intl";
import { logger } from "@/lib/logger";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// Decoders pdf.js loads for scanned pages (JBIG2, fax) and JPEG 2000.
const WASM_URLS: Record<string, string> = {
  "jbig2.wasm": new URL(
    "pdfjs-dist/wasm/jbig2.wasm",
    import.meta.url,
  ).toString(),
  "openjpeg.wasm": new URL(
    "pdfjs-dist/wasm/openjpeg.wasm",
    import.meta.url,
  ).toString(),
};

// shortcut: CMaps are not bundled, so old Chinese, Japanese or Korean PDFs
// without embedded fonts can miss characters. Serve pdfjs-dist/cmaps then.
class BundledDataFactory {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = WASM_URLS[filename];
    if (!url) throw new Error(`${filename} is not bundled`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

// Fetch only the parts the visible pages need, 1 MB at a time.
const pdfLoadOptions = {
  disableAutoFetch: true,
  disableStream: true,
  rangeChunkSize: 1024 * 1024,
  BinaryDataFactory: BundledDataFactory,
};

const THUMBNAIL_WIDTH = 200;

function ThumbnailList({
  numPages,
  pageNumber,
  onSelect,
}: {
  numPages: number;
  pageNumber: number;
  onSelect: (page: number) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- only means the compiler skips this component
  const virtualizer = useVirtualizer({
    count: numPages,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 310,
    overscan: 1,
    initialOffset: (pageNumber - 1) * 310,
  });

  return (
    <div
      ref={scrollRef}
      className="w-64 shrink-0 bg-zinc-900 border-r border-white/5 overflow-y-auto p-4 shadow-2xl"
    >
      <div
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => {
          const page = row.index + 1;
          return (
            <div
              key={row.key}
              ref={virtualizer.measureElement}
              data-index={row.index}
              className="absolute left-0 top-0 w-full pb-4"
              style={{ transform: `translateY(${row.start}px)` }}
            >
              <div
                className={cn(
                  "min-h-32 rounded-lg overflow-hidden border-2 transition-all p-1 bg-zinc-800",
                  pageNumber === page
                    ? "border-primary shadow-lg ring-2 ring-primary/20"
                    : "border-transparent hover:border-white/20",
                )}
              >
                <Thumbnail
                  pageNumber={page}
                  width={THUMBNAIL_WIDTH}
                  loading={null}
                  onItemClick={() => onSelect(page)}
                />
                <div className="text-[10px] text-center mt-1 text-zinc-500 font-mono">
                  {page}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface PDFViewerProps {
  src: string;
}

export default function PDFViewer({ src }: PDFViewerProps) {
  const t = useTranslations("PDFViewer");
  const tCommon = useTranslations("Common");
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [rotate, setRotate] = useState(0);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const { sharePolicy } = useAppStore();

  const changePage = (offset: number) => {
    setPageNumber((prev) =>
      Math.min(Math.max(1, prev + offset), numPages || 1),
    );
  };

  const handleDownload = () => triggerDownload(src);

  const handleRotate = () => {
    setRotate((prev) => (prev + 90) % 360);
  };

  return (
    <div className="flex flex-col w-full h-full bg-zinc-950 overflow-hidden rounded-xl border border-white/10 shadow-2xl relative">
      <div className="flex items-center justify-between w-full px-4 py-3 bg-zinc-900/90 backdrop-blur-md border-b border-white/5 z-20 shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowThumbnails(!showThumbnails)}
            className={cn(
              "p-2 rounded-lg transition-colors",
              showThumbnails
                ? "bg-primary text-primary-foreground"
                : "hover:bg-white/10 text-zinc-400",
            )}
            title={t("sidebar")}
          >
            <Menu size={18} />
          </button>

          <div className="h-6 w-px bg-white/10 mx-1" />

          <div className="flex items-center gap-1">
            <button
              aria-label={tCommon("previousPage")}
              onClick={() => changePage(-1)}
              disabled={pageNumber <= 1}
              className="p-1.5 rounded-md hover:bg-white/10 disabled:opacity-30 text-white transition-colors"
            >
              <ChevronLeft size={20} />
            </button>
            <div className="flex items-center px-2 bg-white/5 rounded-md border border-white/5 mx-1">
              <input
                type="number"
                value={pageNumber}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (val >= 1 && val <= (numPages || 1)) setPageNumber(val);
                }}
                className="w-10 bg-transparent text-center text-sm font-medium focus:outline-none text-white py-1"
              />
              <span className="text-zinc-500 text-xs font-mono ml-1">
                / {numPages || "--"}
              </span>
            </div>
            <button
              aria-label={tCommon("nextPage")}
              onClick={() => changePage(1)}
              disabled={pageNumber >= (numPages || 1)}
              className="p-1.5 rounded-md hover:bg-white/10 disabled:opacity-30 text-white transition-colors"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center bg-white/5 rounded-lg border border-white/5 p-1">
            <button
              aria-label={tCommon("zoomOut")}
              onClick={() => setScale((s) => Math.max(0.5, s - 0.1))}
              className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 transition-colors"
            >
              <ZoomOut size={18} />
            </button>
            <span className="text-xs font-mono text-zinc-300 w-16 text-center select-none">
              {(scale * 100).toFixed(0)}%
            </span>
            <button
              aria-label={tCommon("zoomIn")}
              onClick={() => setScale((s) => Math.min(3, s + 0.1))}
              className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 transition-colors"
            >
              <ZoomIn size={18} />
            </button>
          </div>

          <div className="h-6 w-px bg-white/10" />

          <div className="flex items-center gap-2">
            <button
              onClick={handleRotate}
              className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 transition-colors"
              title={t("rotate")}
            >
              <RotateCw size={18} />
            </button>
            {!sharePolicy?.preventDownload && (
              <button
                onClick={handleDownload}
                className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 transition-colors"
                title={t("download")}
              >
                <Download size={18} />
              </button>
            )}
          </div>
        </div>
      </div>

      <Document
        file={src}
        options={pdfLoadOptions}
        suspense={false}
        onLoadSuccess={({ numPages }) => setNumPages(numPages)}
        onLoadError={(err) =>
          logger.warn({ err }, "[PDFViewer] Failed to load the document")
        }
        loading={
          <div className="flex w-full flex-col items-center justify-center text-zinc-500 gap-4">
            <Loader2 className="animate-spin h-10 w-10 text-primary" />
            <p className="text-sm font-medium animate-pulse">
              {t("preparingDocument")}
            </p>
          </div>
        }
        error={
          <div className="flex w-full flex-col items-center justify-center gap-4 text-zinc-300">
            <p className="text-sm font-medium">{t("loadFailed")}</p>
            {!sharePolicy?.preventDownload && (
              <button
                onClick={handleDownload}
                className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-medium text-zinc-950 transition hover:bg-zinc-200"
              >
                <Download size={16} />
                {t("download")}
              </button>
            )}
          </div>
        }
        className="flex min-h-0 flex-1 overflow-hidden relative"
      >
        {showThumbnails && numPages && (
          <ThumbnailList
            numPages={numPages}
            pageNumber={pageNumber}
            onSelect={setPageNumber}
          />
        )}

        <div className="flex-1 overflow-auto bg-zinc-950 flex justify-center p-8 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent">
          <Page
            pageNumber={pageNumber}
            scale={scale}
            rotate={rotate}
            className="h-fit shadow-2xl transition-transform duration-300 ease-out"
            loading={null}
          />
        </div>
      </Document>

      <div className="absolute bottom-6 right-6 flex flex-col gap-2 z-30">
        <button
          onClick={() => setScale(1.0)}
          className="p-3 bg-zinc-900/80 backdrop-blur-md border border-white/10 text-zinc-400 rounded-full hover:bg-primary hover:text-white transition-all shadow-xl active:scale-90"
          title={t("resetZoom")}
        >
          <Maximize size={20} />
        </button>
      </div>
    </div>
  );
}
