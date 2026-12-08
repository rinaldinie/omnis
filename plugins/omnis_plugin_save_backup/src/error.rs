use thiserror::Error;

/// Domain errors returned by the Save Backup plugin.
#[derive(Debug, Error)]
pub enum SaveBackupError {
    #[error("Save backup plugin is currently disabled")]
    Disabled,

    #[error("Save backup manifest is not available locally and could not be downloaded: {0}")]
    ManifestUnavailable(String),

    #[error("Game '{0}' was not found in the Ludusavi save manifest")]
    GameNotFoundInManifest(String),

    #[error("No save files or registry entries were found for '{0}'")]
    NoSavesFound(String),

    #[error("No existing backup found for '{0}'")]
    NoBackupFound(String),

    #[error("Invalid backup directory: {0}")]
    InvalidBackupDir(String),

    #[error("Ludusavi engine error: {0}")]
    Engine(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}
