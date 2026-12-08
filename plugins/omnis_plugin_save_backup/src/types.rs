use crate::settings::SaveBackupSettings;
use serde::{Deserialize, Serialize};

/// Minimal game descriptor passed from Omnis core/Tauri into the Save Backup plugin.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameSaveIdentity {
    /// Omnis game UUID string.
    pub game_id: String,
    /// Display title in Omnis.
    pub title: String,
    /// Library/store ID (e.g. `"steam"`, `"gog"`, `"epic"`, `"xbox"`, `"amazon"`, `"custom"`).
    pub library_id: String,
    /// Store-specific external ID (Steam AppID, GOG Product ID, etc.).
    pub external_id: String,
    /// Optional local installation directory if known.
    #[serde(default)]
    pub install_dir: Option<String>,
}

/// Classification of a detected save item relative to the latest backup or live state.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SaveChangeKind {
    New,
    Different,
    Removed,
    Same,
    #[default]
    Unknown,
}

/// Individual save file discovered during a preview, backup, or restore.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveFileEntry {
    pub path: String,
    pub bytes: u64,
    pub change: SaveChangeKind,
    pub failed: bool,
    pub ignored: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Individual Windows registry key discovered during a preview, backup, or restore.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveRegistryEntry {
    pub path: String,
    pub change: SaveChangeKind,
    pub failed: bool,
    pub ignored: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Result of previewing, backing up, or restoring a single game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameSaveOperationResult {
    pub game_id: String,
    pub game_title: String,
    /// Canonical title matched in the Ludusavi manifest (if any).
    pub manifest_title: Option<String>,
    /// Whether this was a dry-run preview (`true`) or executed operation (`false`).
    pub is_preview: bool,
    /// Whether the game was found in the Ludusavi manifest / backups.
    pub matched: bool,
    /// Whether any save files or registry entries were detected.
    pub has_saves: bool,
    /// Aggregate change status for the game.
    pub change: SaveChangeKind,
    /// Total size of detected/processed save files in bytes.
    pub total_bytes: u64,
    /// Number of save files detected/processed.
    pub file_count: usize,
    /// Number of Windows registry keys detected/processed.
    pub registry_count: usize,
    /// Number of failed file/registry entries.
    pub failed_count: usize,
    /// Detailed list of detected save files.
    pub files: Vec<SaveFileEntry>,
    /// Detailed list of detected registry entries.
    pub registry: Vec<SaveRegistryEntry>,
    /// Optional human-readable warning or note (e.g. skipped due to downgrade protection).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Metadata for a single stored backup snapshot of a game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameSaveBackupSnapshot {
    /// Ludusavi backup identifier (used to restore a specific snapshot).
    pub name: String,
    /// RFC3339 UTC timestamp when the backup was created.
    pub created_at: String,
    /// Operating system where the backup was created (e.g. `"windows"`, `"linux"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os: Option<String>,
    /// Optional user comment stored on the snapshot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    /// Whether the snapshot is locked against automatic retention pruning.
    pub locked: bool,
}

/// Stored backups list for a single game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameSaveBackupsList {
    pub game_id: String,
    pub game_title: String,
    pub manifest_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backup_path: Option<String>,
    pub backups: Vec<GameSaveBackupSnapshot>,
}

/// Summary of a library-wide preview or batch backup operation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchSaveBackupResult {
    pub is_preview: bool,
    pub total_library_games: usize,
    pub matched_manifest_games: usize,
    pub games_with_saves: usize,
    pub games_changed: usize,
    pub games_failed: usize,
    pub total_bytes: u64,
    pub games: Vec<GameSaveOperationResult>,
}

/// Result of updating the Ludusavi manifest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestUpdateReport {
    pub updated: bool,
    pub manifest_game_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_updated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_checked: Option<String>,
}

/// Overall plugin status and effective configuration returned to the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveBackupPluginStatus {
    pub plugin_id: String,
    pub plugin_name: String,
    pub enabled: bool,
    pub effective_backup_dir: String,
    pub manifest_ready: bool,
    pub manifest_game_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manifest_last_updated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manifest_last_checked: Option<String>,
    pub settings: SaveBackupSettings,
}
