import { invokeIpc } from "./client";

export type SaveBackupFormat = "simple" | "zip";

export type SaveChangeKind = "new" | "different" | "removed" | "same" | "unknown";

export interface SaveBackupSettings {
  enabled: boolean;
  backup_dir: string | null;
  auto_backup_on_exit: boolean;
  skip_downgrade: boolean;
  format: SaveBackupFormat;
  retention_full: number;
  retention_diff: number;
  only_constructive: boolean;
  auto_update_manifest: boolean;
}

export interface SaveBackupPluginStatus {
  plugin_id: string;
  plugin_name: string;
  enabled: boolean;
  effective_backup_dir: string;
  manifest_ready: boolean;
  manifest_game_count: number;
  manifest_last_updated?: string | null;
  manifest_last_checked?: string | null;
  settings: SaveBackupSettings;
}

export interface ManifestUpdateReport {
  updated: boolean;
  manifest_game_count: number;
  last_updated?: string | null;
  last_checked?: string | null;
}

export interface SaveFileEntry {
  path: string;
  bytes: number;
  change: SaveChangeKind;
  failed: boolean;
  ignored: boolean;
  error?: string | null;
}

export interface SaveRegistryEntry {
  path: string;
  change: SaveChangeKind;
  failed: boolean;
  ignored: boolean;
  error?: string | null;
}

export interface GameSaveOperationResult {
  game_id: string;
  game_title: string;
  manifest_title: string | null;
  is_preview: boolean;
  matched: boolean;
  has_saves: boolean;
  change: SaveChangeKind;
  total_bytes: number;
  file_count: number;
  registry_count: number;
  failed_count: number;
  files: SaveFileEntry[];
  registry: SaveRegistryEntry[];
  note?: string | null;
}

export interface GameSaveBackupSnapshot {
  name: string;
  created_at: string;
  os?: string | null;
  comment?: string | null;
  locked: boolean;
}

export interface GameSaveBackupsList {
  game_id: string;
  game_title: string;
  manifest_title: string | null;
  backup_path?: string | null;
  backups: GameSaveBackupSnapshot[];
}

export interface BatchSaveBackupResult {
  is_preview: boolean;
  total_library_games: number;
  matched_manifest_games: number;
  games_with_saves: number;
  games_changed: number;
  games_failed: number;
  total_bytes: number;
  games: GameSaveOperationResult[];
}

export interface SaveBackupCompletedEvent {
  game_id: string;
  game_title: string;
  status: "backed_up" | "unchanged" | "error";
  file_count: number;
  total_bytes: number;
  error?: string;
}

export const saveBackupApi = {
  getStatus: (): Promise<SaveBackupPluginStatus> =>
    invokeIpc<SaveBackupPluginStatus>("get_save_backup_status"),

  saveSettings: (settings: SaveBackupSettings): Promise<SaveBackupPluginStatus> =>
    invokeIpc<SaveBackupPluginStatus>("save_save_backup_settings", { settings }),

  pickBackupDir: (): Promise<string | null> =>
    invokeIpc<string | null>("pick_save_backup_dir"),

  updateManifest: (force = true): Promise<ManifestUpdateReport> =>
    invokeIpc<ManifestUpdateReport>("update_save_backup_manifest", { force }),

  previewGameBackup: (gameId: string): Promise<GameSaveOperationResult> =>
    invokeIpc<GameSaveOperationResult>("preview_game_save_backup", { gameId }),

  backupGame: (gameId: string, skipDowngrade = false): Promise<GameSaveOperationResult> =>
    invokeIpc<GameSaveOperationResult>("backup_game_saves", { gameId, skipDowngrade }),

  listGameBackups: (gameId: string): Promise<GameSaveBackupsList> =>
    invokeIpc<GameSaveBackupsList>("list_game_save_backups", { gameId }),

  previewGameRestore: (
    gameId: string,
    backupName?: string | null
  ): Promise<GameSaveOperationResult> =>
    invokeIpc<GameSaveOperationResult>("preview_game_save_restore", {
      gameId,
      backupName: backupName ?? null,
    }),

  restoreGame: (
    gameId: string,
    backupName?: string | null
  ): Promise<GameSaveOperationResult> =>
    invokeIpc<GameSaveOperationResult>("restore_game_saves", {
      gameId,
      backupName: backupName ?? null,
    }),

  previewLibraryBackup: (gameIds?: string[]): Promise<BatchSaveBackupResult> =>
    invokeIpc<BatchSaveBackupResult>("preview_library_save_backup", {
      gameIds: gameIds ?? null,
    }),

  backupLibrary: (gameIds?: string[]): Promise<BatchSaveBackupResult> =>
    invokeIpc<BatchSaveBackupResult>("backup_library_saves", {
      gameIds: gameIds ?? null,
    }),

  openBackupFolder: (gameId?: string | null): Promise<void> =>
    invokeIpc<void>("open_save_backup_folder", { gameId: gameId ?? null }),
};
