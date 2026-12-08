use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// File name for persisted plugin settings inside the plugin data directory.
const SETTINGS_FILE: &str = "settings.json";

/// Storage format used by Ludusavi for backed up save data.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SaveBackupFormat {
    /// Store saves as uncompressed mirrored directories.
    Simple,
    /// Store saves inside compressed `.zip` archives (recommended for retention).
    #[default]
    Zip,
}

fn default_true() -> bool {
    true
}

fn default_retention_full() -> u8 {
    3
}

/// Persistent user configuration for the Save Backup plugin.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveBackupSettings {
    /// Master enable/disable toggle for the save backup plugin.
    #[serde(default = "default_true")]
    pub enabled: bool,

    /// Destination root directory for save backups. When `None` or empty,
    /// defaults to `<app_dir>/save_backups`.
    #[serde(default)]
    pub backup_dir: Option<String>,

    /// Automatically back up a game's saves when its tracked session exits.
    #[serde(default)]
    pub auto_backup_on_exit: bool,

    /// Skip automatic backup when the existing backup is newer than live save files,
    /// protecting against accidentally overwriting newer saves after temporarily restoring an older one.
    #[serde(default = "default_true")]
    pub skip_downgrade: bool,

    /// Storage format for save archives (`zip` or `simple`).
    #[serde(default)]
    pub format: SaveBackupFormat,

    /// Maximum number of full backups to retain per game (1..=20).
    #[serde(default = "default_retention_full")]
    pub retention_full: u8,

    /// Maximum number of differential backups per full backup (0..=20).
    #[serde(default)]
    pub retention_diff: u8,

    /// Only create a new backup when files were added or modified (skip if files were only deleted).
    #[serde(default = "default_true")]
    pub only_constructive: bool,

    /// Automatically refresh the Ludusavi PCGamingWiki manifest when older than 24 hours.
    #[serde(default = "default_true")]
    pub auto_update_manifest: bool,
}

impl Default for SaveBackupSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            backup_dir: None,
            auto_backup_on_exit: false,
            skip_downgrade: true,
            format: SaveBackupFormat::Zip,
            retention_full: default_retention_full(),
            retention_diff: 0,
            only_constructive: true,
            auto_update_manifest: true,
        }
    }
}

impl SaveBackupSettings {
    /// Normalizes numeric bounds and empty path strings.
    pub fn normalized(mut self) -> Self {
        self.retention_full = self.retention_full.clamp(1, 20);
        self.retention_diff = self.retention_diff.min(20);
        self.backup_dir = self
            .backup_dir
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty());
        self
    }

    /// Resolves the effective backup directory, falling back to `default_dir` when unset.
    pub fn effective_backup_dir(&self, default_dir: &Path) -> PathBuf {
        self.backup_dir
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| default_dir.to_path_buf())
    }

    /// Loads persisted settings from `plugin_data_dir/settings.json`, falling back to defaults.
    pub fn load(plugin_data_dir: &Path) -> Self {
        std::fs::read_to_string(plugin_data_dir.join(SETTINGS_FILE))
            .ok()
            .and_then(|raw| serde_json::from_str::<Self>(&raw).ok())
            .map(Self::normalized)
            .unwrap_or_default()
    }

    /// Persists settings atomically to `plugin_data_dir/settings.json`.
    pub fn save(&self, plugin_data_dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(plugin_data_dir)?;
        let normalized = self.clone().normalized();
        let json = serde_json::to_string_pretty(&normalized).map_err(std::io::Error::other)?;
        let target = plugin_data_dir.join(SETTINGS_FILE);
        let tmp = plugin_data_dir.join(format!("{SETTINGS_FILE}.tmp"));
        std::fs::write(&tmp, json)?;
        std::fs::rename(&tmp, &target)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalized_clamps_retention_and_trims_empty_dir() {
        let s = SaveBackupSettings {
            backup_dir: Some("   ".to_string()),
            retention_full: 0,
            retention_diff: 99,
            ..Default::default()
        }
        .normalized();

        assert_eq!(s.backup_dir, None);
        assert_eq!(s.retention_full, 1);
        assert_eq!(s.retention_diff, 20);
    }

    #[test]
    fn roundtrip_save_and_load() {
        let dir = std::env::temp_dir().join(format!(
            "omnis_save_backup_settings_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);

        let settings = SaveBackupSettings {
            enabled: false,
            backup_dir: Some("D:/Backups/Saves".to_string()),
            auto_backup_on_exit: true,
            skip_downgrade: true,
            format: SaveBackupFormat::Simple,
            retention_full: 5,
            retention_diff: 2,
            only_constructive: false,
            auto_update_manifest: true,
        };

        settings.save(&dir).expect("save settings");
        let loaded = SaveBackupSettings::load(&dir);
        assert_eq!(loaded, settings);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
