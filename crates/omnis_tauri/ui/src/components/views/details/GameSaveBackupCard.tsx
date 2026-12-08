import React, { useCallback, useEffect, useState } from "react";
import {
  Save,
  Search,
  RotateCcw,
  FolderOpen,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  FileCode2,
  History,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  api,
  GameSaveBackupsList,
  GameSaveOperationResult,
  listenTauri,
  SaveBackupCompletedEvent,
  SaveChangeKind,
  TAURI_EVENTS,
} from "../../../api";
import { GameDto } from "../../../types";
import { useTranslation } from "../../../i18n";
import soundEffects from "../../../utils/soundEffects";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export interface GameSaveBackupCardProps {
  game: GameDto;
}

export const GameSaveBackupCard: React.FC<GameSaveBackupCardProps> = ({ game }) => {
  const { t } = useTranslation();

  const [pluginEnabled, setPluginEnabled] = useState<boolean>(false);
  const [checkedEnabled, setCheckedEnabled] = useState<boolean>(false);
  const [backupsList, setBackupsList] = useState<GameSaveBackupsList | null>(null);
  const [scanResult, setScanResult] = useState<GameSaveOperationResult | null>(null);
  const [restorePreview, setRestorePreview] = useState<{
    backupName: string;
    result: GameSaveOperationResult;
  } | null>(null);

  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [showFiles, setShowFiles] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadGameState = useCallback(async () => {
    try {
      const status = await api.saveBackup.getStatus();
      setPluginEnabled(status.enabled);
      setCheckedEnabled(true);
      if (!status.enabled) {
        setBackupsList(null);
        return;
      }
      if (status.manifest_ready) {
        try {
          const list = await api.saveBackup.listGameBackups(game.id);
          setBackupsList(list);
        } catch {
          setBackupsList(null);
        }
      }
    } catch {
      setPluginEnabled(false);
      setCheckedEnabled(true);
    }
  }, [game.id]);

  useEffect(() => {
    setScanResult(null);
    setRestorePreview(null);
    setFeedback(null);
    void loadGameState();
  }, [game.id, loadGameState]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listenTauri<SaveBackupCompletedEvent>(TAURI_EVENTS.SAVE_BACKUP_COMPLETED, (payload) => {
      if (payload.game_id === game.id) {
        void loadGameState();
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [game.id, loadGameState]);

  if (!checkedEnabled || !pluginEnabled) {
    return null;
  }

  const handlePreviewBackup = async () => {
    setIsScanning(true);
    setFeedback(null);
    setRestorePreview(null);
    try {
      soundEffects.playSelect();
      const res = await api.saveBackup.previewGameBackup(game.id);
      setScanResult(res);
      setShowFiles(true);
      const list = await api.saveBackup.listGameBackups(game.id);
      setBackupsList(list);
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setIsScanning(false);
    }
  };

  const handleBackupNow = async () => {
    setIsBackingUp(true);
    setFeedback(null);
    setRestorePreview(null);
    try {
      soundEffects.playSelect();
      const res = await api.saveBackup.backupGame(game.id, false);
      setScanResult(res);
      const list = await api.saveBackup.listGameBackups(game.id);
      setBackupsList(list);

      if (!res.has_saves) {
        setFeedback({
          type: "error",
          text: t("save_backup.no_saves_detected", {
            defaultValue: "No save files were detected on disk for this game.",
          }),
        });
      } else if (res.failed_count > 0) {
        setFeedback({
          type: "error",
          text: t("save_backup.backup_partial_error", {
            count: res.failed_count,
            defaultValue: `Backup completed with ${res.failed_count} failed entries.`,
          }),
        });
      } else {
        setFeedback({
          type: "success",
          text: t("save_backup.game_backup_success", {
            files: res.file_count,
            size: formatBytes(res.total_bytes),
            defaultValue: `Backed up ${res.file_count} files (${formatBytes(res.total_bytes)}).`,
          }),
        });
      }
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handlePreviewRestore = async (backupName: string) => {
    setIsScanning(true);
    setFeedback(null);
    try {
      soundEffects.playSelect();
      const res = await api.saveBackup.previewGameRestore(game.id, backupName);
      setRestorePreview({ backupName, result: res });
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setIsScanning(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview) return;
    setIsRestoring(true);
    setFeedback(null);
    try {
      soundEffects.playSelect();
      const res = await api.saveBackup.restoreGame(game.id, restorePreview.backupName);
      setRestorePreview(null);
      setScanResult(res);
      if (res.failed_count > 0) {
        setFeedback({
          type: "error",
          text: t("save_backup.restore_partial_error", {
            count: res.failed_count,
            defaultValue: `Restore completed with ${res.failed_count} failed entries.`,
          }),
        });
      } else {
        setFeedback({
          type: "success",
          text: t("save_backup.game_restore_success", {
            files: res.file_count,
            defaultValue: `Restored ${res.file_count} save files successfully.`,
          }),
        });
      }
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setIsRestoring(false);
    }
  };

  const renderChangePill = (change: SaveChangeKind) => {
    switch (change) {
      case "new":
        return (
          <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30 text-[10px]">
            {t("save_backup.change_new", { defaultValue: "New" })}
          </Badge>
        );
      case "different":
        return (
          <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/30 text-[10px]">
            {t("save_backup.change_different", { defaultValue: "Updated" })}
          </Badge>
        );
      case "same":
        return (
          <Badge className="bg-slate-500/20 text-slate-300 border-slate-500/30 text-[10px]">
            {t("save_backup.change_same", { defaultValue: "Up to date" })}
          </Badge>
        );
      default:
        return null;
    }
  };

  const snapshots = backupsList?.backups ?? [];
  const busy = isScanning || isBackingUp || isRestoring;

  return (
    <Card className="p-6 rounded-xl bg-white/[0.02] border-white/[0.06] space-y-4 shadow-none">
      {/* HEADER + ACTIONS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Save className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-xs font-semibold tracking-wider uppercase text-[var(--text-muted)]">
            {t("save_backup.card_title", { defaultValue: "Save Backups (Ludusavi)" })}
          </span>
          {snapshots.length > 0 && (
            <Badge
              variant="outline"
              className="text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            >
              {snapshots.length}{" "}
              {snapshots.length === 1
                ? t("save_backup.snapshot_singular", { defaultValue: "backup" })
                : t("save_backup.snapshot_plural", { defaultValue: "backups" })}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={handlePreviewBackup}
            className="h-auto px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08]"
          >
            {isScanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>{t("save_backup.btn_preview", { defaultValue: "Preview" })}</span>
          </Button>

          <Button
            type="button"
            size="xs"
            disabled={busy}
            onClick={handleBackupNow}
            className="h-auto px-3 py-1.5 rounded-lg text-xs font-bold text-white"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            {isBackingUp ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>
              {isBackingUp
                ? t("save_backup.backing_up", { defaultValue: "Backing up..." })
                : t("save_backup.btn_backup_now", { defaultValue: "Back up now" })}
            </span>
          </Button>

          {backupsList?.backup_path && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => void api.saveBackup.openBackupFolder(game.id)}
              className="h-auto p-1.5 rounded-lg text-slate-400 hover:text-white bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08]"
              title={t("save_backup.open_folder", { defaultValue: "Open backup folder" })}
              aria-label={t("save_backup.open_folder", { defaultValue: "Open backup folder" })}
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* FEEDBACK BANNER */}
      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
            feedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* PREVIEW / SCAN RESULT */}
      {scanResult && (
        <div className="p-3.5 rounded-xl border border-white/[0.07] bg-black/20 space-y-2.5 text-xs">
          {!scanResult.matched ? (
            <p className="text-slate-400">
              {t("save_backup.game_not_in_manifest", {
                defaultValue:
                  "This game was not found in the Ludusavi PCGamingWiki manifest.",
              })}
            </p>
          ) : !scanResult.has_saves ? (
            <p className="text-slate-400">
              {t("save_backup.no_saves_detected", {
                defaultValue: "No save files were detected on disk for this game.",
              })}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowFiles((v) => !v)}
                  className="flex items-center gap-1.5 text-slate-200 font-semibold hover:text-white"
                >
                  {showFiles ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {scanResult.file_count}{" "}
                    {t("save_backup.files_unit", { defaultValue: "files" })}
                    {scanResult.registry_count > 0 && ` · ${scanResult.registry_count} reg`}
                  </span>
                  <span className="text-slate-400 font-mono">
                    ({formatBytes(scanResult.total_bytes)})
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  {renderChangePill(scanResult.change)}
                  {scanResult.is_preview && (
                    <Badge variant="outline" className="text-[10px] border-white/15 text-slate-400">
                      {t("save_backup.preview_badge", { defaultValue: "Preview" })}
                    </Badge>
                  )}
                </div>
              </div>

              {showFiles && (
                <div className="space-y-1 max-h-44 overflow-y-auto pt-1 border-t border-white/[0.05]">
                  {scanResult.files.map((f, idx) => (
                    <div
                      key={`${f.path}-${idx}`}
                      className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-300"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <FileCode2 className="w-3 h-3 text-slate-500 shrink-0" />
                        <span className="truncate" title={f.path}>
                          {f.path}
                        </span>
                      </span>
                      <span className="text-slate-400 shrink-0">{formatBytes(f.bytes)}</span>
                    </div>
                  ))}
                  {scanResult.registry.map((r, idx) => (
                    <div
                      key={`${r.path}-${idx}`}
                      className="text-[11px] font-mono text-amber-300/90 truncate"
                      title={r.path}
                    >
                      [REG] {r.path}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* INLINE RESTORE CONFIRMATION */}
      {restorePreview && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-amber-200">
                {t("save_backup.restore_confirm_title", {
                  defaultValue: "Confirm Save Restore",
                })}
              </p>
              <p className="text-amber-100/80">
                {t("save_backup.restore_confirm_desc", {
                  files: restorePreview.result.file_count,
                  size: formatBytes(restorePreview.result.total_bytes),
                  defaultValue: `This will restore ${restorePreview.result.file_count} files (${formatBytes(restorePreview.result.total_bytes)}) and overwrite current local saves.`,
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={isRestoring}
              onClick={() => setRestorePreview(null)}
              className="text-slate-300 hover:text-white"
            >
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={isRestoring}
              onClick={handleConfirmRestore}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold"
            >
              {isRestoring ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>
                {isRestoring
                  ? t("save_backup.restoring", { defaultValue: "Restoring..." })
                  : t("save_backup.btn_confirm_restore", { defaultValue: "Restore Saves" })}
              </span>
            </Button>
          </div>
        </div>
      )}

      {/* STORED SNAPSHOTS LIST */}
      {snapshots.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <History className="w-3.5 h-3.5" />
            <span>
              {t("save_backup.snapshots_title", { defaultValue: "Stored Snapshots" })}
            </span>
          </div>
          <div className="space-y-1.5">
            {snapshots.slice(0, 5).map((snap) => (
              <div
                key={snap.name}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-white/[0.06] bg-white/[0.02] text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-200 block truncate">
                    {formatDate(snap.created_at)}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 truncate block">
                    {snap.name}
                    {snap.os ? ` · ${snap.os}` : ""}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={busy}
                  onClick={() => handlePreviewRestore(snap.name)}
                  className="h-auto px-2.5 py-1 rounded-lg text-[11px] font-semibold text-amber-300 hover:text-white bg-amber-500/10 hover:bg-amber-500/25 border border-amber-500/30 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t("save_backup.btn_restore", { defaultValue: "Restore" })}</span>
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};
