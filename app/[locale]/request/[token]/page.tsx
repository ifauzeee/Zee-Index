"use client";

import { useState, useEffect, useRef } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  UploadCloud,
  File,
  CheckCircle,
  AlertCircle,
  Loader2,
  FolderOpen,
} from "lucide-react";
import { formatBytes } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { logger } from "@/lib/logger";

interface RequestInfo {
  title: string;
  folderName: string;
}

interface PendingFile {
  file: File;
  progress?: number;
  isDone?: boolean;
  error?: string;
}

export default function PublicUploadPage() {
  const params = useParams();
  const token = params.token as string;
  const t = useTranslations("RequestPage");
  const [requestInfo, setRequestInfo] = useState<RequestInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [files, setFiles] = useState<PendingFile[]>([]);
  const [subfolderName, setSubfolderName] = useState("");
  const [uploadStatus, setUploadStatus] = useState<
    "idle" | "uploading" | "completed" | "error"
  >("idle");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fetchInfo = async () => {
      try {
        const res = await fetch(`/api/file-request/${token}`);
        if (!res.ok) {
          if (res.status === 404 || res.status === 410)
            throw new Error(t("invalidLink"));
          throw new Error(t("loadError"));
        }
        const data = await res.json();
        setRequestInfo(data);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Unknown error");
      } finally {
        setIsLoading(false);
      }
    };
    fetchInfo();
  }, [token, t]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Read before the input is cleared, which allows picking a file again.
    const picked = Array.from(e.target.files ?? [], (file) => ({ file }));
    e.target.value = "";
    setFiles((prev) => [...prev, ...picked]);
  };

  const updateFile = (file: File, change: Partial<PendingFile>) =>
    setFiles((prev) =>
      prev.map((entry) =>
        entry.file === file ? { ...entry, ...change } : entry,
      ),
    );

  const uploadFile = async (file: File) => {
    try {
      const initRes = await fetch(
        `/api/file-request/upload?type=init&token=${token}`,
        {
          method: "POST",
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            subfolder: subfolderName,
          }),
        },
      );

      if (!initRes.ok) throw new Error("Init failed");
      const { uploadUrl } = await initRes.json();

      const CHUNK_SIZE = 2 * 1024 * 1024;

      for (let start = 0; start < file.size; start += CHUNK_SIZE) {
        const end = Math.min(start + CHUNK_SIZE, file.size);
        const chunk = file.slice(start, end);

        const chunkRes = await fetch(
          `/api/file-request/upload?type=chunk&token=${token}&uploadUrl=${encodeURIComponent(
            uploadUrl,
          )}`,
          {
            method: "POST",
            headers: {
              "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
              "Content-Type": "application/octet-stream",
            },
            body: chunk,
          },
        );

        if (!chunkRes.ok) {
          throw new Error(`Chunk upload failed: ${chunkRes.statusText}`);
        }

        const { status } = await chunkRes.json();
        if (status === "completed") return;
        updateFile(file, { progress: Math.round((end / file.size) * 100) });
      }
      throw new Error("The server did not confirm the upload");
    } catch (err) {
      logger.error({ err }, "[FileRequest] Upload error");
      throw err;
    }
  };

  const handleStartUpload = async () => {
    if (files.length === 0) return;
    setUploadStatus("uploading");

    let hasFailed = false;
    // Files sent in an earlier attempt are not sent twice.
    for (const { file } of files.filter((entry) => !entry.isDone)) {
      if (file.size === 0) {
        hasFailed = true;
        updateFile(file, { error: t("emptyFile") });
        continue;
      }
      updateFile(file, { progress: 0, error: undefined });
      try {
        await uploadFile(file);
        updateFile(file, { progress: 100, isDone: true });
      } catch {
        hasFailed = true;
        updateFile(file, { progress: undefined, error: t("fileFailed") });
      }
    }

    setUploadStatus(hasFailed ? "error" : "completed");
    if (!hasFailed) setFiles([]);
  };

  if (isLoading)
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin" />
      </div>
    );

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <div className="bg-red-100 text-red-600 p-4 rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-4">
            <AlertCircle size={32} />
          </div>
          <h1 className="text-2xl font-bold mb-2">{t("unavailableTitle")}</h1>
          <p className="text-muted-foreground">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-5xl"
      >
        <div className="flex flex-col md:flex-row md:items-center">
          <div className="p-8 text-center md:text-left md:w-1/2">
            <div className="w-16 h-16 bg-primary/10 text-primary rounded-2xl flex items-center justify-center mx-auto md:mx-0 mb-4">
              <UploadCloud size={32} />
            </div>
            <h1 className="text-2xl font-bold">{requestInfo?.title}</h1>
            <p className="text-muted-foreground mt-2 text-sm">
              {t("invitedToUpload")} <strong>{requestInfo?.folderName}</strong>.
            </p>
          </div>

          <div className="p-8 space-y-6 md:w-1/2 w-full">
            {uploadStatus === "completed" ? (
              <div className="flex flex-col items-center justify-center h-full py-8 text-center animate-in fade-in zoom-in duration-300">
                <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-6">
                  <CheckCircle className="w-8 h-8" />
                </div>
                <h3 className="text-2xl font-bold mb-2">
                  {t("uploadSuccessTitle")}
                </h3>
                <p className="text-muted-foreground mb-8">
                  {t("uploadSuccessMessage")}
                </p>

                {requestInfo && (
                  <div className="w-full max-w-sm bg-card border rounded-xl p-4 shadow-sm mb-8 text-left hover:shadow-md transition-shadow">
                    <p className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wider">
                      {t("savedTo")}
                    </p>
                    <div className="flex items-center gap-4">
                      <div className="p-2.5 bg-primary/10 text-primary rounded-lg">
                        <FolderOpen size={20} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-semibold text-foreground truncate text-sm">
                          {requestInfo.folderName}
                        </h4>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  onClick={() => {
                    setUploadStatus("idle");
                    setSubfolderName("");
                  }}
                  className="text-primary font-medium hover:underline text-sm"
                >
                  {t("sendAnother")}
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-2 mb-4">
                  <label
                    htmlFor="subfolder"
                    className="text-sm font-semibold text-foreground"
                  >
                    {t("senderSubfolder")}
                  </label>
                  <input
                    id="subfolder"
                    type="text"
                    value={subfolderName}
                    onChange={(e) => setSubfolderName(e.target.value)}
                    placeholder={t("senderSubfolderPlaceholder")}
                    disabled={uploadStatus === "uploading"}
                    className="w-full px-3.5 py-2.5 bg-background border rounded-lg text-sm focus:ring-1 focus:ring-primary focus:border-primary outline-none"
                  />
                </div>

                <input
                  type="file"
                  multiple
                  ref={fileInputRef}
                  disabled={uploadStatus === "uploading"}
                  className="hidden"
                  onChange={handleFileSelect}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadStatus === "uploading"}
                  className="w-full border-2 border-dashed border-border hover:border-primary hover:bg-primary/5 rounded-xl p-8 text-center cursor-pointer transition-all"
                >
                  <UploadCloud className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  <p className="font-medium">{t("clickToSelect")}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("fileTypes")}
                  </p>
                </button>

                {files.length > 0 && (
                  <div className="space-y-3 max-h-60 overflow-y-auto">
                    {files.map(({ file, progress, error: fileError }, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg"
                      >
                        <File size={20} className="text-primary shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">
                            {file.name}
                          </p>
                          <div className="flex justify-between text-xs text-muted-foreground mt-1">
                            <span>{formatBytes(file.size)}</span>
                            {progress !== undefined && <span>{progress}%</span>}
                          </div>
                          {fileError && (
                            <p className="text-xs text-red-600 mt-1">
                              {fileError}
                            </p>
                          )}
                          {progress !== undefined && (
                            <div className="h-1 w-full bg-muted rounded-full mt-1 overflow-hidden">
                              <div
                                className="h-full bg-primary transition-all duration-300"
                                style={{
                                  width: `${progress}%`,
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {files.length > 0 && (
                  <button
                    onClick={handleStartUpload}
                    disabled={uploadStatus === "uploading"}
                    className="w-full py-3 bg-primary text-primary-foreground rounded-lg font-semibold hover:bg-primary/90 disabled:opacity-70 flex justify-center items-center gap-2"
                  >
                    {uploadStatus === "uploading" ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      t("startUpload")
                    )}
                  </button>
                )}

                {uploadStatus === "error" && (
                  <div className="p-3 bg-red-100 text-red-600 text-sm rounded-lg text-center">
                    {t("uploadFailed")}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div className="p-4 text-center text-xs text-muted-foreground mt-8">
          {t("poweredBy")}
        </div>
      </motion.div>
    </div>
  );
}
