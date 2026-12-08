//! Save Game Backup & Restore plugin for Omnis Game Library, powered by Ludusavi.
//!
//! Encapsulates `ludusavi` (`default-features = false`) behind a clean, disableable
//! workspace plugin with isolated configuration, manifest caching, single-game and
//! batch library backup/restore, and optional automatic post-session backup with
//! downgrade protection.

pub mod engine;
pub mod error;
pub mod settings;
pub mod types;

pub use engine::{validate_backup_dir, LudusaviEngine};
pub use error::SaveBackupError;
pub use settings::{SaveBackupFormat, SaveBackupSettings};
pub use types::{
    BatchSaveBackupResult, GameSaveBackupSnapshot, GameSaveBackupsList, GameSaveIdentity,
    GameSaveOperationResult, ManifestUpdateReport, SaveBackupPluginStatus, SaveChangeKind,
    SaveFileEntry, SaveRegistryEntry,
};

use async_trait::async_trait;
use omnis_sdk::{PluginEvent, ReactivePlugin};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

/// Plugin identifier registered in Omnis `PluginHost` and plugin data folder.
pub const PLUGIN_ID: &str = "save_backup";

/// Human-readable plugin name.
pub const PLUGIN_NAME: &str = "Save Backup (Ludusavi)";

/// Thread-safe async facade around [`LudusaviEngine`].
///
/// All blocking filesystem, registry, archive, and HTTP operations are offloaded
/// to Tokio's blocking thread pool via `spawn_blocking`.
#[derive(Clone)]
pub struct SaveBackupService {
    engine: Arc<Mutex<LudusaviEngine>>,
}

impl SaveBackupService {
    pub fn new(plugin_data_dir: PathBuf, default_backup_dir: PathBuf) -> Self {
        Self {
            engine: Arc::new(Mutex::new(LudusaviEngine::new(
                plugin_data_dir,
                default_backup_dir,
            ))),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.engine
            .lock()
            .map(|e| e.is_enabled())
            .unwrap_or(false)
    }

    pub fn get_status(&self) -> Result<SaveBackupPluginStatus, SaveBackupError> {
        let guard = self
            .engine
            .lock()
            .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
        Ok(guard.status())
    }

    pub fn get_settings(&self) -> Result<SaveBackupSettings, SaveBackupError> {
        let guard = self
            .engine
            .lock()
            .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
        Ok(guard.settings().clone())
    }

    pub fn save_settings(
        &self,
        settings: SaveBackupSettings,
    ) -> Result<SaveBackupPluginStatus, SaveBackupError> {
        if let Some(ref dir) = settings.backup_dir {
            let trimmed = dir.trim();
            if !trimmed.is_empty() {
                validate_backup_dir(std::path::Path::new(trimmed))?;
            }
        }
        let mut guard = self
            .engine
            .lock()
            .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
        guard.update_settings(settings)?;
        Ok(guard.status())
    }

    pub async fn update_manifest(
        &self,
        force: bool,
    ) -> Result<ManifestUpdateReport, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.update_manifest(force)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn preview_game_backup(
        &self,
        game: GameSaveIdentity,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.preview_game_backup(&game)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn backup_game(
        &self,
        game: GameSaveIdentity,
        skip_downgrade: bool,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.backup_game(&game, skip_downgrade)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn list_game_backups(
        &self,
        game: GameSaveIdentity,
    ) -> Result<GameSaveBackupsList, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.list_game_backups(&game)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn preview_game_restore(
        &self,
        game: GameSaveIdentity,
        backup_name: Option<String>,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.preview_game_restore(&game, backup_name)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn restore_game(
        &self,
        game: GameSaveIdentity,
        backup_name: Option<String>,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.restore_game(&game, backup_name)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn preview_library_backup(
        &self,
        games: Vec<GameSaveIdentity>,
    ) -> Result<BatchSaveBackupResult, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.batch_backup_library(&games, true)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn backup_library(
        &self,
        games: Vec<GameSaveIdentity>,
    ) -> Result<BatchSaveBackupResult, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.batch_backup_library(&games, false)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }

    pub async fn auto_backup_after_game_exit(
        &self,
        game: GameSaveIdentity,
    ) -> Result<Option<GameSaveOperationResult>, SaveBackupError> {
        let engine = self.engine.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = engine
                .lock()
                .map_err(|e| SaveBackupError::Engine(format!("Lock poisoned: {e}")))?;
            guard.auto_backup_after_game_exit(&game)
        })
        .await
        .map_err(|e| SaveBackupError::Engine(format!("Task join error: {e}")))?
    }
}

/// ReactivePlugin adapter so `omnis_plugin_save_backup` registers cleanly in Omnis `PluginHost`.
#[derive(Clone)]
pub struct SaveBackupPlugin {
    service: SaveBackupService,
}

impl SaveBackupPlugin {
    pub fn new(service: SaveBackupService) -> Self {
        Self { service }
    }

    pub fn service(&self) -> &SaveBackupService {
        &self.service
    }
}

#[async_trait]
impl ReactivePlugin for SaveBackupPlugin {
    fn id(&self) -> &'static str {
        PLUGIN_ID
    }

    fn name(&self) -> &'static str {
        PLUGIN_NAME
    }

    async fn initialize(&mut self, _config_json: &str) -> Result<(), String> {
        Ok(())
    }

    async fn handle_event(&mut self, _event: PluginEvent) -> Result<Vec<PluginEvent>, String> {
        Ok(Vec::new())
    }
}
