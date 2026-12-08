import React, { useCallback, useEffect, useState } from "react";
import {
  Save,
  FolderOpen,
  ExternalLink,
  RefreshCw,
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Loader2,
  HardDrive,
  FileCode2,
  Database,
  Check,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import soundEffects from "../../utils/soundEffects";
import {
  api,
  BatchSaveBackupResult,
  SaveBackupFormat,
  SaveBackupPluginStatus,
  SaveBackupSettings,
  SaveChangeKind,
} from "../../api";
import { SettingGroup, SettingRow, ToggleSwitch } from "./SettingsControls";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";

const DEFAULT_SETTINGS: SaveBackupSettings = {
  enabled: true,
  backup_dir: null,
  auto_backup_on_exit: false,
  skip_downgrade: true,
  format: "zip",
  retention_full: 3,
  retention_diff: 0,
  only_constructive: true,
  auto_update_manifest: true,
};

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

function formatDate(iso?: string | null): string {
  if (!iso) return "-";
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

export interface SaveBackupSettingsTabProps {
  onClose?: () => void;
}

export const SaveBackupSettingsTab: React.FC<SaveBackupSettingsTabProps> = () => {
  const { t } = useTranslation();

  const [status, setStatus] = useState<SaveBackupPluginStatus | null>(null);
  const [settings, setSettings] = useState<SaveBackupSettings>(DEFAULT_SETTINGS);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isUpdatingManifest, setIsUpdatingManifest] = useState<boolean>(false);
  const [isScanningLibrary, setIsScanningLibrary] = useState<boolean>(false);
  const [isBackingUpLibrary, setIsBackingUpLibrary] = useState<boolean>(false);

  const [batchResult, setBatchResult] = useState<BatchSaveBackupResult | null>(null);
  const [selectedGameIds, setSelectedGameIds] = useState<Record<string, boolean>>({});
  const [expandedGameIds, setExpandedGameIds] = useState<Record<string, boolean>>({});

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const loadStatus = useCallback(async () => {
    try {
      const next = await api.saveBackup.getStatus();
      setStatus(next);
      setSettings(next.settings);
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const persistSettings = async (next: SaveBackupSettings) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const updated = await api.saveBackup.saveSettings(next);
      setStatus(updated);
      setSettings(updated.settings);
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = <K extends keyof SaveBackupSettings>(
    key: K,
    value: SaveBackupSettings[K]
  ) => {
    soundEffects.playSelect();
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    void persistSettings(updated);
  };

  const handlePickBackupDir = async () => {
    try {
      soundEffects.playSelect();
      setErrorMessage(null);
      const picked = await api.saveBackup.pickBackupDir();
      if (picked) {
        const updated: SaveBackupSettings = { ...settings, backup_dir: picked };
        setSettings(updated);
        await persistSettings(updated);
      }
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleResetBackupDir = async () => {
    soundEffects.playSelect();
    const updated: SaveBackupSettings = { ...settings, backup_dir: null };
    setSettings(updated);
    await persistSettings(updated);
  };

  const handleOpenBackupFolder = async () => {
    try {
      soundEffects.playSelect();
      await api.saveBackup.openBackupFolder();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleUpdateManifest = async () => {
    setIsUpdatingManifest(true);
    setErrorMessage(null);
    try {
      soundEffects.playSelect();
      const report = await api.saveBackup.updateManifest(true);
      await loadStatus();
      setToastMessage(
        t("save_backup.manifest_updated_toast", {
          count: report.manifest_game_count,
          defaultValue: `Ludusavi manifest updated (${report.manifest_game_count} games).`,
        })
      );
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setIsUpdatingManifest(false);
    }
  };

  const handlePreviewLibrary = async () => {
    setIsScanningLibrary(true);
    setErrorMessage(null);
    try {
      soundEffects.playSelect();
      const res = await api.saveBackup.previewLibraryBackup();
      setBatchResult(res);
      const nextSelection: Record<string, boolean> = {};
      for (const g of res.games) {
        nextSelection[g.game_id] = true;
      }
      setSelectedGameIds(nextSelection);
      setExpandedGameIds({});
      await loadStatus();
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setIsScanningLibrary(false);
    }
  };

  const handleBackupLibrary = async () => {
    setIsBackingUpLibrary(true);
    setErrorMessage(null);
    try {
      soundEffects.playSelect();
      const chosenIds = batchResult
        ? batchResult.games
            .filter((g) => selectedGameIds[g.game_id] !== false)
            .map((g) => g.game_id)
        : undefined;
      const res = await api.saveBackup.backupLibrary(
        chosenIds && chosenIds.length > 0 ? chosenIds : undefined
      );
      setBatchResult(res);
      setToastMessage(
        t("save_backup.batch_backup_done", {
          count: res.games_with_saves,
          size: formatBytes(res.total_bytes),
          defaultValue: `Save backup complete: ${res.games_with_saves} games (${formatBytes(res.total_bytes)}).`,
        })
      );
      await loadStatus();
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setIsBackingUpLibrary(false);
    }
  };

  const toggleSelectGame = (gameId: string) => {
    setSelectedGameIds((prev) => ({ ...prev, [gameId]: prev[gameId] === false }));
  };

  const toggleExpandGame = (gameId: string) => {
    setExpandedGameIds((prev) => ({ ...prev, [gameId]: !prev[gameId] }));
  };

  const renderChangeBadge = (change: SaveChangeKind) => {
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
      case "removed":
        return (
          <Badge className="bg-rose-500/20 text-rose-300 border-rose-500/30 text-[10px]">
            {t("save_backup.change_removed", { defaultValue: "Removed" })}
          </Badge>
        );
      default:
        return null;
    }
  };

  const isDisabled = !settings.enabled;
  const selectedCount = batchResult
    ? batchResult.games.filter((g) => selectedGameIds[g.game_id] !== false).length
    : 0;

  return (
    <ScrollArea className="flex-1" viewportClassName="p-6 space-y-6">
      {/* FEEDBACK BANNERS */}
      {toastMessage && (
        <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span className="break-all">{errorMessage}</span>
        </div>
      )}

      {/* HEADER + MASTER ENABLE SWITCH */}
      <section
        className="p-6 rounded-3xl border shadow-xl space-y-4"
        style={{
          backgroundColor: "var(--bg-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className="w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 shadow-md"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--accent-primary) 15%, transparent)",
                borderColor:
                  "color-mix(in srgb, var(--accent-primary) 30%, transparent)",
                color: "var(--accent-primary)",
              }}
            >
              <Save className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-2 flex-wrap">
                <span>
                  {t("save_backup.title", { defaultValue: "Game Save Backups" })}
                </span>
                <Badge variant="outline" className="text-[10px] border-white/15 text-slate-300">
                  Ludusavi
                </Badge>
                <Badge
                  className={
                    settings.enabled
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30 text-[10px]"
                      : "bg-slate-700/60 text-slate-400 border-white/10 text-[10px]"
                  }
                >
                  {settings.enabled
                    ? t("common.enabled", { defaultValue: "Enabled" })
                    : t("common.disabled", { defaultValue: "Disabled" })}
                </Badge>
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-xl leading-relaxed">
                {t("save_backup.subtitle", {
                  defaultValue:
                    "Automatically detect, back up, and restore PC game save files and Windows registry keys using the embedded Ludusavi engine and PCGamingWiki manifest.",
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 pt-1">
            {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
            <ToggleSwitch
              checked={settings.enabled}
              onChange={(val) => handleToggle("enabled", val)}
              ariaLabel={t("save_backup.enable_plugin", {
                defaultValue: "Enable Save Backup plugin",
              })}
            />
          </div>
        </div>
      </section>

      {/* STORAGE, MANIFEST & AUTOMATION */}
      <div className={`space-y-6 transition-opacity ${isDisabled ? "opacity-50 pointer-events-none" : ""}`}>
        {/* DESTINATION & MANIFEST */}
        <SettingGroup
          title={t("save_backup.storage_section", {
            defaultValue: "Backup Folder & Manifest",
          })}
          description={t("save_backup.storage_section_desc", {
            defaultValue:
              "Choose where game saves are stored and keep the PCGamingWiki save-path manifest up to date.",
          })}
        >
          {/* Destination folder */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-200">
                {t("save_backup.backup_dir_label", {
                  defaultValue: "Save Backups Directory",
                })}
              </label>
              {settings.backup_dir && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleResetBackupDir}
                  className="text-[11px] text-slate-400 hover:text-white h-auto py-0.5 px-2"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>
                    {t("save_backup.reset_default_dir", {
                      defaultValue: "Use default",
                    })}
                  </span>
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div
                className="flex-1 px-3.5 py-2 rounded-xl border text-xs font-mono text-slate-200 truncate select-all"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-color)",
                }}
                title={status?.effective_backup_dir || ""}
              >
                {isLoading
                  ? "..."
                  : status?.effective_backup_dir ||
                    settings.backup_dir ||
                    ""}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePickBackupDir}
                className="border-white/15 bg-white/5 hover:bg-white/10 text-white"
              >
                <FolderOpen className="w-3.5 h-3.5" style={{ color: "var(--accent-primary)" }} />
                <span>
                  {t("backup_settings.btn_choose_folder", {
                    defaultValue: "Choose folder...",
                  })}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleOpenBackupFolder}
                className="border-white/15 bg-white/5 hover:bg-white/10 text-slate-200"
                title={t("save_backup.open_folder", { defaultValue: "Open folder" })}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          {/* Manifest row */}
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-sky-400 shrink-0" />
                <span className="text-xs font-bold text-white">
                  {t("save_backup.manifest_title", {
                    defaultValue: "Ludusavi Save Manifest (PCGamingWiki)",
                  })}
                </span>
                <Badge
                  className={
                    status?.manifest_ready
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30 text-[10px]"
                      : "bg-amber-500/20 text-amber-300 border-amber-500/30 text-[10px]"
                  }
                >
                  {status?.manifest_ready
                    ? t("save_backup.manifest_ready", { defaultValue: "Ready" })
                    : t("save_backup.manifest_not_downloaded", {
                        defaultValue: "Not downloaded yet",
                      })}
                </Badge>
              </div>
              <p className="text-[11px] text-slate-400">
                {status?.manifest_last_updated
                  ? t("save_backup.manifest_last_updated", {
                      date: formatDate(status.manifest_last_updated),
                      defaultValue: `Last updated: ${formatDate(status.manifest_last_updated)}`,
                    })
                  : t("save_backup.manifest_auto_hint", {
                      defaultValue:
                        "Downloaded automatically on first scan, or click Update to fetch it now.",
                    })}
                {status && status.manifest_game_count > 0 && (
                  <span className="ml-2 text-slate-300 font-semibold">
                    ({status.manifest_game_count.toLocaleString()} {t("common.games", { defaultValue: "games" })})
                  </span>
                )}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isUpdatingManifest}
              onClick={handleUpdateManifest}
              className="border-white/15 bg-white/5 hover:bg-white/10 text-white shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isUpdatingManifest ? "animate-spin" : ""}`} />
              <span>
                {isUpdatingManifest
                  ? t("save_backup.updating_manifest", { defaultValue: "Updating..." })
                  : t("save_backup.btn_update_manifest", { defaultValue: "Update Manifest" })}
              </span>
            </Button>
          </div>
        </SettingGroup>

        {/* AUTOMATION & RETENTION */}
        <SettingGroup
          title={t("save_backup.automation_section", {
            defaultValue: "Automation & Archive Options",
          })}
          description={t("save_backup.automation_section_desc", {
            defaultValue:
              "Configure post-session automatic save backups, downgrade protection, and archive format.",
          })}
        >
          <SettingRow
            icon={<Save className="w-4 h-4 text-emerald-400" />}
            title={t("save_backup.auto_backup_title", {
              defaultValue: "Auto-backup saves on game exit",
            })}
            description={t("save_backup.auto_backup_desc", {
              defaultValue:
                "Automatically back up a game's saves shortly after closing a tracked session.",
            })}
          >
            <ToggleSwitch
              checked={settings.auto_backup_on_exit}
              onChange={(val) => handleToggle("auto_backup_on_exit", val)}
              ariaLabel={t("save_backup.auto_backup_title", {
                defaultValue: "Auto-backup saves on game exit",
              })}
            />
          </SettingRow>

          <SettingRow
            icon={<ShieldCheck className="w-4 h-4 text-sky-400" />}
            title={t("save_backup.skip_downgrade_title", {
              defaultValue: "Anti-downgrade protection",
            })}
            description={t("save_backup.skip_downgrade_desc", {
              defaultValue:
                "Skip automatic backup if the stored backup is newer than live save files (protects against overwriting newer saves after temporarily testing an older snapshot).",
            })}
          >
            <ToggleSwitch
              checked={settings.skip_downgrade}
              onChange={(val) => handleToggle("skip_downgrade", val)}
              ariaLabel={t("save_backup.skip_downgrade_title", {
                defaultValue: "Anti-downgrade protection",
              })}
            />
          </SettingRow>

          <SettingRow
            icon={<HardDrive className="w-4 h-4 text-indigo-400" />}
            title={t("save_backup.format_title", {
              defaultValue: "Backup archive format",
            })}
            description={t("save_backup.format_desc", {
              defaultValue:
                "ZIP compresses saves and supports multi-version retention; Simple copies raw folders.",
            })}
          >
            <div className="flex items-center gap-1.5">
              {(["zip", "simple"] as SaveBackupFormat[]).map((fmt) => {
                const active = settings.format === fmt;
                return (
                  <Button
                    key={fmt}
                    type="button"
                    size="xs"
                    variant={active ? "default" : "outline"}
                    onClick={() => handleToggle("format", fmt)}
                    className={
                      active
                        ? "px-3 py-1.5 h-auto text-xs font-bold"
                        : "px-3 py-1.5 h-auto text-xs border-white/15 bg-white/5 text-slate-300"
                    }
                  >
                    {fmt === "zip"
                      ? t("save_backup.format_zip", { defaultValue: "ZIP" })
                      : t("save_backup.format_simple", { defaultValue: "Folder" })}
                  </Button>
                );
              })}
            </div>
          </SettingRow>

          <SettingRow
            icon={<RotateCcw className="w-4 h-4 text-amber-400" />}
            title={t("save_backup.retention_title", {
              defaultValue: "Snapshots to keep per game",
            })}
            description={t("save_backup.retention_desc", {
              defaultValue:
                "Number of full save backup versions retained per game before rotating older ones.",
            })}
          >
            <div className="flex items-center gap-2">
              {[1, 3, 5, 10].map((count) => {
                const active = settings.retention_full === count;
                return (
                  <Button
                    key={count}
                    type="button"
                    size="xs"
                    variant={active ? "default" : "outline"}
                    onClick={() => handleToggle("retention_full", count)}
                    className={
                      active
                        ? "w-8 h-7 p-0 text-xs font-bold"
                        : "w-8 h-7 p-0 text-xs border-white/15 bg-white/5 text-slate-300"
                    }
                  >
                    {count}
                  </Button>
                );
              })}
            </div>
          </SettingRow>

          <SettingRow
            icon={<Check className="w-4 h-4 text-teal-400" />}
            title={t("save_backup.only_constructive_title", {
              defaultValue: "Constructive backups only",
            })}
            description={t("save_backup.only_constructive_desc", {
              defaultValue:
                "Avoid creating a new snapshot when files were only removed with no new or modified saves.",
            })}
          >
            <ToggleSwitch
              checked={settings.only_constructive}
              onChange={(val) => handleToggle("only_constructive", val)}
              ariaLabel={t("save_backup.only_constructive_title", {
                defaultValue: "Constructive backups only",
              })}
            />
          </SettingRow>
        </SettingGroup>

        {/* BATCH LIBRARY SAVE BACKUP */}
        <section
          className="p-6 rounded-3xl border shadow-xl space-y-5"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h4 className="text-sm font-black text-white flex items-center gap-2">
                <Download className="w-4 h-4" style={{ color: "var(--accent-primary)" }} />
                <span>
                  {t("save_backup.batch_title", {
                    defaultValue: "Library Batch Save Backup",
                  })}
                </span>
              </h4>
              <p className="text-xs text-slate-400 mt-1">
                {t("save_backup.batch_desc", {
                  defaultValue:
                    "Scan your entire Omnis library to preview detected save files, then back up all or selected games in one step.",
                })}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                disabled={isScanningLibrary || isBackingUpLibrary}
                onClick={handlePreviewLibrary}
                className="border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold"
              >
                {isScanningLibrary ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>
                  {isScanningLibrary
                    ? t("save_backup.scanning", { defaultValue: "Scanning..." })
                    : t("save_backup.btn_scan_library", {
                        defaultValue: "Scan Library (Preview)",
                      })}
                </span>
              </Button>

              <Button
                type="button"
                disabled={
                  isScanningLibrary ||
                  isBackingUpLibrary ||
                  (batchResult !== null && selectedCount === 0)
                }
                onClick={handleBackupLibrary}
                className="font-bold shadow-md"
                style={{ boxShadow: "0 4px 14px var(--accent-glow)" }}
              >
                {isBackingUpLibrary ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>
                  {isBackingUpLibrary
                    ? t("save_backup.backing_up", { defaultValue: "Backing up..." })
                    : batchResult && batchResult.games.length > 0
                    ? t("save_backup.btn_backup_selected", {
                        count: selectedCount,
                        defaultValue: `Back up (${selectedCount})`,
                      })
                    : t("save_backup.btn_backup_library", {
                        defaultValue: "Back up all saves",
                      })}
                </span>
              </Button>
            </div>
          </div>

          {/* BATCH SCAN / BACKUP RESULTS */}
          {batchResult && (
            <div className="space-y-4 pt-2 border-t border-white/10">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    {t("save_backup.stat_library_games", {
                      defaultValue: "Library Games",
                    })}
                  </span>
                  <span className="text-sm font-black text-white">
                    {batchResult.total_library_games}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    {t("save_backup.stat_matched", {
                      defaultValue: "In Manifest",
                    })}
                  </span>
                  <span className="text-sm font-black text-white">
                    {batchResult.matched_manifest_games}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    {t("save_backup.stat_with_saves", {
                      defaultValue: "Saves Found",
                    })}
                  </span>
                  <span className="text-sm font-black text-emerald-400">
                    {batchResult.games_with_saves}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    {t("save_backup.stat_total_size", {
                      defaultValue: "Total Size",
                    })}
                  </span>
                  <span className="text-sm font-black text-sky-300">
                    {formatBytes(batchResult.total_bytes)}
                  </span>
                </div>
              </div>

              {batchResult.games.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">
                  {t("save_backup.no_library_saves_found", {
                    defaultValue:
                      "No local save files were detected for games in your library.",
                  })}
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {batchResult.games.map((item) => {
                    const isChecked = selectedGameIds[item.game_id] !== false;
                    const isExpanded = Boolean(expandedGameIds[item.game_id]);
                    return (
                      <div
                        key={item.game_id}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.02] overflow-hidden"
                      >
                        <div className="flex items-center gap-3 px-3.5 py-2.5 text-xs">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectGame(item.game_id)}
                            className="rounded border-white/20 bg-black/30 accent-[var(--accent-primary)]"
                            aria-label={item.game_title}
                          />
                          <button
                            type="button"
                            onClick={() => toggleExpandGame(item.game_id)}
                            className="text-slate-400 hover:text-white shrink-0"
                            aria-label="Toggle files"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <div className="flex-1 min-w-0">
                            <span className="font-bold text-white truncate block">
                              {item.game_title}
                            </span>
                            {item.manifest_title &&
                              item.manifest_title !== item.game_title && (
                                <span className="text-[10px] text-slate-400 truncate block">
                                  Manifest: {item.manifest_title}
                                </span>
                              )}
                          </div>
                          {renderChangeBadge(item.change)}
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {item.file_count} {t("save_backup.files_unit", { defaultValue: "files" })}
                            {item.registry_count > 0 && ` · ${item.registry_count} reg`}
                          </span>
                          <span className="text-[11px] font-mono text-slate-200 shrink-0 w-16 text-right">
                            {formatBytes(item.total_bytes)}
                          </span>
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-3 pt-1 border-t border-white/[0.05] space-y-1 bg-black/20">
                            {item.files.map((f, idx) => (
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
                                <span className="text-slate-400 shrink-0">
                                  {formatBytes(f.bytes)}
                                </span>
                              </div>
                            ))}
                            {item.registry.map((r, idx) => (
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
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </ScrollArea>
  );
};
