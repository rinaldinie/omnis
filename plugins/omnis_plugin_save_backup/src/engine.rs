use crate::error::SaveBackupError;
use crate::settings::{SaveBackupFormat, SaveBackupSettings};
use crate::types::{
    BatchSaveBackupResult, GameSaveBackupSnapshot, GameSaveBackupsList, GameSaveIdentity,
    GameSaveOperationResult, ManifestUpdateReport, SaveBackupPluginStatus, SaveChangeKind,
    SaveFileEntry, SaveRegistryEntry,
};
use ludusavi::api::{parameters, Finality, Ludusavi, StrictPath, TitleQuery};
use ludusavi::prelude::CONFIG_DIR;
use ludusavi::report::{ApiGame, ApiOutput};
use ludusavi::resource::cache::Cache;
use ludusavi::resource::config::{BackupFormat, Config};
use ludusavi::resource::manifest::{Manifest, Os};
use ludusavi::resource::ResourceFile;
use ludusavi::scan::ScanChange;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tracing::{info, warn};

/// Minimum fuzzy match score accepted when exact/store-id/normalized lookup fails.
const FUZZY_MATCH_MIN_SCORE: f64 = 0.92;

/// Stateful synchronous wrapper around the `ludusavi` crate.
///
/// All calls must be serialized behind a mutex because Ludusavi reads the global
/// `CONFIG_DIR` static when resolving `manifest.yaml` and `cache.yaml`.
pub struct LudusaviEngine {
    plugin_data_dir: PathBuf,
    ludusavi_dir: PathBuf,
    default_backup_dir: PathBuf,
    settings: SaveBackupSettings,
    instance: Option<Ludusavi>,
    manifest_game_count: usize,
}

impl LudusaviEngine {
    pub fn new(plugin_data_dir: PathBuf, default_backup_dir: PathBuf) -> Self {
        let ludusavi_dir = plugin_data_dir.join("ludusavi");
        let settings = SaveBackupSettings::load(&plugin_data_dir);
        Self {
            plugin_data_dir,
            ludusavi_dir,
            default_backup_dir,
            settings,
            instance: None,
            manifest_game_count: 0,
        }
    }

    pub fn settings(&self) -> &SaveBackupSettings {
        &self.settings
    }

    pub fn is_enabled(&self) -> bool {
        self.settings.enabled
    }

    pub fn effective_backup_dir(&self) -> PathBuf {
        self.settings.effective_backup_dir(&self.default_backup_dir)
    }

    /// Updates and persists plugin settings, invalidating any cached Ludusavi state.
    pub fn update_settings(&mut self, next: SaveBackupSettings) -> Result<SaveBackupSettings, SaveBackupError> {
        let normalized = next.normalized();
        normalized.save(&self.plugin_data_dir)?;
        self.settings = normalized.clone();
        self.instance = None;
        Ok(normalized)
    }

    /// Returns lightweight plugin & manifest status without triggering network I/O.
    pub fn status(&self) -> SaveBackupPluginStatus {
        self.apply_config_dir();
        let manifest_path = self.ludusavi_dir.join("manifest.yaml");
        let manifest_ready = manifest_path.is_file();

        let (last_updated, last_checked) = self.read_manifest_timestamps();

        SaveBackupPluginStatus {
            plugin_id: crate::PLUGIN_ID.to_string(),
            plugin_name: crate::PLUGIN_NAME.to_string(),
            enabled: self.settings.enabled,
            effective_backup_dir: self.effective_backup_dir().to_string_lossy().to_string(),
            manifest_ready,
            manifest_game_count: self.manifest_game_count,
            manifest_last_updated: last_updated,
            manifest_last_checked: last_checked,
            settings: self.settings.clone(),
        }
    }

    /// Forces or refreshes the Ludusavi PCGamingWiki manifest and reloads the engine.
    pub fn update_manifest(&mut self, force: bool) -> Result<ManifestUpdateReport, SaveBackupError> {
        self.ensure_dirs()?;
        self.apply_config_dir();

        let config = self.build_ludusavi_config();
        let mut cache = Cache::load().unwrap_or_default();
        let prev_updated = self.primary_manifest_updated(&config, &cache);

        let update_res = Manifest::update_mut(&config, &mut cache, force);
        if let Err(err) = update_res {
            let manifest_path = self.ludusavi_dir.join("manifest.yaml");
            if !manifest_path.is_file() {
                return Err(SaveBackupError::ManifestUnavailable(format!("{err:?}")));
            }
            warn!("Ludusavi manifest update failed (using cached manifest): {err:?}");
        }

        let manifest = Manifest::load()
            .map_err(|e| SaveBackupError::ManifestUnavailable(format!("{e:?}")))?;
        self.manifest_game_count = manifest.0.len();
        self.instance = Some(Ludusavi::new(config.clone(), manifest));

        let cache_after = Cache::load().unwrap_or(cache);
        let next_updated = self.primary_manifest_updated(&config, &cache_after);
        let (last_updated, last_checked) = self.read_manifest_timestamps();

        Ok(ManifestUpdateReport {
            updated: force || next_updated != prev_updated,
            manifest_game_count: self.manifest_game_count,
            last_updated,
            last_checked,
        })
    }

    /// Previews save files and registry keys for a single game without writing anything.
    pub fn preview_game_backup(
        &mut self,
        game: &GameSaveIdentity,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        self.require_enabled()?;
        self.ensure_loaded()?;

        let Some(manifest_title) = self.resolve_game_title(game) else {
            return Ok(unmatched_game_result(game, true));
        };

        let output = self
            .engine_mut()?
            .back_up(parameters::BackUp {
                games: vec![manifest_title.clone()],
                finality: Finality::Preview,
                resolve_cloud_conflict: None,
                wine_prefix: None,
                include_disabled: true,
                skip_downgrade: false,
            })
            .map_err(|e| SaveBackupError::Engine(format!("{e:?}")))?;

        Ok(extract_single_game_result(
            game,
            Some(manifest_title),
            true,
            &output,
            None,
        ))
    }

    /// Executes a save backup for a single game.
    pub fn backup_game(
        &mut self,
        game: &GameSaveIdentity,
        skip_downgrade: bool,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        self.require_enabled()?;
        self.ensure_loaded()?;

        let Some(manifest_title) = self.resolve_game_title(game) else {
            return Err(SaveBackupError::GameNotFoundInManifest(game.title.clone()));
        };

        let backup_dir = self.effective_backup_dir();
        std::fs::create_dir_all(&backup_dir)?;

        let output = self
            .engine_mut()?
            .back_up(parameters::BackUp {
                games: vec![manifest_title.clone()],
                finality: Finality::Final,
                resolve_cloud_conflict: None,
                wine_prefix: None,
                include_disabled: true,
                skip_downgrade,
            })
            .map_err(|e| SaveBackupError::Engine(format!("{e:?}")))?;

        Ok(extract_single_game_result(
            game,
            Some(manifest_title),
            false,
            &output,
            None,
        ))
    }

    /// Lists all stored backup snapshots for a single game.
    pub fn list_game_backups(
        &mut self,
        game: &GameSaveIdentity,
    ) -> Result<GameSaveBackupsList, SaveBackupError> {
        self.require_enabled()?;
        self.ensure_loaded()?;

        let Some(manifest_title) = self.resolve_game_title(game) else {
            return Ok(GameSaveBackupsList {
                game_id: game.game_id.clone(),
                game_title: game.title.clone(),
                manifest_title: None,
                backup_path: None,
                backups: Vec::new(),
            });
        };

        let output = match self.engine_ref()?.list_backups(parameters::ListBackups {
            games: vec![manifest_title.clone()],
        }) {
            Ok(out) => out,
            Err(_) => {
                return Ok(GameSaveBackupsList {
                    game_id: game.game_id.clone(),
                    game_title: game.title.clone(),
                    manifest_title: Some(manifest_title),
                    backup_path: None,
                    backups: Vec::new(),
                });
            }
        };

        let mut backup_path = None;
        let mut snapshots = Vec::new();

        if let Some(ApiGame::Stored {
            backup_path: path,
            backups,
        }) = output.games.get(&manifest_title)
        {
            backup_path = Some(path.clone());
            snapshots = backups
                .iter()
                .map(|b| GameSaveBackupSnapshot {
                    name: b.name.clone(),
                    created_at: b.when.to_rfc3339(),
                    os: b.os.map(format_os),
                    comment: b.comment.clone(),
                    locked: b.locked,
                })
                .collect();
            // Most recent snapshot first
            snapshots.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        }

        Ok(GameSaveBackupsList {
            game_id: game.game_id.clone(),
            game_title: game.title.clone(),
            manifest_title: Some(manifest_title),
            backup_path,
            backups: snapshots,
        })
    }

    /// Previews what files and registry keys will be restored for a single game.
    pub fn preview_game_restore(
        &mut self,
        game: &GameSaveIdentity,
        backup_name: Option<String>,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        self.require_enabled()?;
        self.ensure_loaded()?;

        let Some(manifest_title) = self.resolve_game_title(game) else {
            return Err(SaveBackupError::GameNotFoundInManifest(game.title.clone()));
        };

        let output = self
            .engine_mut()?
            .restore(parameters::Restore {
                games: vec![manifest_title.clone()],
                finality: Finality::Preview,
                backup: backup_name,
                resolve_cloud_conflict: None,
                include_disabled: true,
                skip_downgrade: false,
            })
            .map_err(|e| SaveBackupError::Engine(format!("{e:?}")))?;

        Ok(extract_single_game_result(
            game,
            Some(manifest_title),
            true,
            &output,
            None,
        ))
    }

    /// Restores saves for a single game from the latest or specified backup snapshot.
    pub fn restore_game(
        &mut self,
        game: &GameSaveIdentity,
        backup_name: Option<String>,
    ) -> Result<GameSaveOperationResult, SaveBackupError> {
        self.require_enabled()?;
        self.ensure_loaded()?;

        let Some(manifest_title) = self.resolve_game_title(game) else {
            return Err(SaveBackupError::GameNotFoundInManifest(game.title.clone()));
        };

        let output = self
            .engine_mut()?
            .restore(parameters::Restore {
                games: vec![manifest_title.clone()],
                finality: Finality::Final,
                backup: backup_name,
                resolve_cloud_conflict: None,
                include_disabled: true,
                skip_downgrade: false,
            })
            .map_err(|e| SaveBackupError::Engine(format!("{e:?}")))?;

        Ok(extract_single_game_result(
            game,
            Some(manifest_title),
            false,
            &output,
            None,
        ))
    }

    /// Scans all provided Omnis library games in parallel and returns a preview or executes a batch backup.
    pub fn batch_backup_library(
        &mut self,
        games: &[GameSaveIdentity],
        is_preview: bool,
    ) -> Result<BatchSaveBackupResult, SaveBackupError> {
        self.require_enabled()?;
        self.ensure_loaded()?;

        let total_library_games = games.len();

        // Map manifest_title -> Omnis GameSaveIdentity (deduplicated so Ludusavi scans each title once)
        let mut manifest_to_omnis: HashMap<String, GameSaveIdentity> = HashMap::new();
        for game in games {
            if let Some(manifest_title) = self.resolve_game_title(game) {
                manifest_to_omnis
                    .entry(manifest_title)
                    .or_insert_with(|| game.clone());
            }
        }

        let matched_manifest_games = manifest_to_omnis.len();
        if matched_manifest_games == 0 {
            return Ok(BatchSaveBackupResult {
                is_preview,
                total_library_games,
                matched_manifest_games: 0,
                games_with_saves: 0,
                games_changed: 0,
                games_failed: 0,
                total_bytes: 0,
                games: Vec::new(),
            });
        }

        if !is_preview {
            let backup_dir = self.effective_backup_dir();
            std::fs::create_dir_all(&backup_dir)?;
        }

        let target_titles: Vec<String> = manifest_to_omnis.keys().cloned().collect();
        let finality = if is_preview {
            Finality::Preview
        } else {
            Finality::Final
        };

        let output = self
            .engine_mut()?
            .back_up(parameters::BackUp {
                games: target_titles,
                finality,
                resolve_cloud_conflict: None,
                wine_prefix: None,
                include_disabled: true,
                skip_downgrade: false,
            })
            .map_err(|e| SaveBackupError::Engine(format!("{e:?}")))?;

        let mut results = Vec::new();
        let mut games_with_saves = 0usize;
        let mut games_changed = 0usize;
        let mut games_failed = 0usize;
        let mut total_bytes = 0u64;

        for (manifest_title, api_game) in &output.games {
            let Some(omnis_game) = manifest_to_omnis.get(manifest_title) else {
                continue;
            };
            let result = convert_api_game(
                omnis_game,
                Some(manifest_title.clone()),
                is_preview,
                api_game,
                None,
            );
            if result.has_saves {
                games_with_saves += 1;
                total_bytes = total_bytes.saturating_add(result.total_bytes);
                if matches!(
                    result.change,
                    SaveChangeKind::New | SaveChangeKind::Different
                ) {
                    games_changed += 1;
                }
                if result.failed_count > 0 {
                    games_failed += 1;
                }
                results.push(result);
            }
        }

        results.sort_by(|a, b| {
            b.total_bytes
                .cmp(&a.total_bytes)
                .then_with(|| a.game_title.to_lowercase().cmp(&b.game_title.to_lowercase()))
        });

        Ok(BatchSaveBackupResult {
            is_preview,
            total_library_games,
            matched_manifest_games,
            games_with_saves,
            games_changed,
            games_failed,
            total_bytes,
            games: results,
        })
    }

    /// Runs automatic post-session save backup when enabled and configured.
    ///
    /// Returns `Ok(None)` when disabled, auto-backup is off, or the game is not in the manifest.
    pub fn auto_backup_after_game_exit(
        &mut self,
        game: &GameSaveIdentity,
    ) -> Result<Option<GameSaveOperationResult>, SaveBackupError> {
        if !self.settings.enabled || !self.settings.auto_backup_on_exit {
            return Ok(None);
        }

        self.ensure_loaded()?;
        let Some(manifest_title) = self.resolve_game_title(game) else {
            info!(
                "Skipping post-exit save backup for '{}': no manifest entry found",
                game.title
            );
            return Ok(None);
        };

        let skip_downgrade = self.settings.skip_downgrade;
        let backup_dir = self.effective_backup_dir();
        std::fs::create_dir_all(&backup_dir)?;

        let output = self
            .engine_mut()?
            .back_up(parameters::BackUp {
                games: vec![manifest_title.clone()],
                finality: Finality::Final,
                resolve_cloud_conflict: None,
                wine_prefix: None,
                include_disabled: true,
                skip_downgrade,
            })
            .map_err(|e| SaveBackupError::Engine(format!("{e:?}")))?;

        let result = extract_single_game_result(
            game,
            Some(manifest_title),
            false,
            &output,
            None,
        );

        if !result.has_saves {
            return Ok(None);
        }

        Ok(Some(result))
    }

    fn require_enabled(&self) -> Result<(), SaveBackupError> {
        if !self.settings.enabled {
            return Err(SaveBackupError::Disabled);
        }
        Ok(())
    }

    fn ensure_dirs(&self) -> Result<(), SaveBackupError> {
        std::fs::create_dir_all(&self.plugin_data_dir)?;
        std::fs::create_dir_all(&self.ludusavi_dir)?;
        Ok(())
    }

    fn apply_config_dir(&self) {
        if let Ok(mut guard) = CONFIG_DIR.lock() {
            *guard = Some(self.ludusavi_dir.clone());
        }
    }

    fn build_ludusavi_config(&self) -> Config {
        let mut config = Config::default();
        let backup_dir = self.effective_backup_dir();
        config.backup.path = StrictPath::from(backup_dir.clone());
        config.restore.path = StrictPath::from(backup_dir);
        config.backup.format.chosen = match self.settings.format {
            SaveBackupFormat::Simple => BackupFormat::Simple,
            SaveBackupFormat::Zip => BackupFormat::Zip,
        };
        config.backup.retention.full = self.settings.retention_full.clamp(1, 20);
        config.backup.retention.differential = self.settings.retention_diff.min(20);
        config.backup.only_constructive = self.settings.only_constructive;
        config.manifest.enable = true;
        config.cloud.synchronize = false;

        let missing_roots = config.find_missing_roots();
        config.roots.extend(missing_roots);
        config
    }

    fn ensure_loaded(&mut self) -> Result<(), SaveBackupError> {
        self.ensure_dirs()?;
        self.apply_config_dir();

        if self.instance.is_some() {
            return Ok(());
        }

        let config = self.build_ludusavi_config();
        let manifest_path = self.ludusavi_dir.join("manifest.yaml");

        if !manifest_path.is_file() || self.settings.auto_update_manifest {
            let mut cache = Cache::load().unwrap_or_default();
            if let Err(err) = Manifest::update_mut(&config, &mut cache, false) {
                if !manifest_path.is_file() {
                    return Err(SaveBackupError::ManifestUnavailable(format!("{err:?}")));
                }
                warn!("Ludusavi manifest background check failed (using local cache): {err:?}");
            }
        }

        let manifest = Manifest::load()
            .map_err(|e| SaveBackupError::ManifestUnavailable(format!("{e:?}")))?;
        self.manifest_game_count = manifest.0.len();
        self.instance = Some(Ludusavi::new(config, manifest));
        Ok(())
    }

    fn engine_ref(&self) -> Result<&Ludusavi, SaveBackupError> {
        self.instance
            .as_ref()
            .ok_or_else(|| SaveBackupError::Engine("Ludusavi engine not initialized".to_string()))
    }

    fn engine_mut(&mut self) -> Result<&mut Ludusavi, SaveBackupError> {
        self.instance
            .as_mut()
            .ok_or_else(|| SaveBackupError::Engine("Ludusavi engine not initialized".to_string()))
    }

    /// Resolves an Omnis game to its canonical Ludusavi manifest title.
    ///
    /// Lookup precedence: Steam AppID -> GOG Product ID -> exact title -> normalized title -> high-confidence fuzzy match.
    pub fn resolve_game_title(&self, game: &GameSaveIdentity) -> Option<String> {
        let engine = self.instance.as_ref()?;

        let steam_id = if game.library_id.eq_ignore_ascii_case("steam") {
            game.external_id.trim().parse::<u32>().ok()
        } else {
            None
        };
        let gog_id = if game.library_id.eq_ignore_ascii_case("gog") {
            game.external_id.trim().parse::<u64>().ok()
        } else {
            None
        };

        let trimmed_title = game.title.trim();
        let names = if trimmed_title.is_empty() {
            Vec::new()
        } else {
            vec![trimmed_title.to_string()]
        };

        // Pass 1: Store ID + Exact + Normalized (highest precision, zero false positives)
        let exact_matches = engine.find_title(TitleQuery {
            multiple: false,
            names: names.clone(),
            steam_id,
            gog_id,
            lutris_id: None,
            normalized: true,
            fuzzy: false,
            backup: false,
            restore: false,
            disabled: true,
            partial: true,
        });
        if let Some((title, _)) = exact_matches.into_iter().next() {
            return Some(title);
        }

        if names.is_empty() {
            return None;
        }

        // Pass 2: High-confidence fuzzy match fallback for minor punctuation/subtitle differences
        let fuzzy_matches = engine.find_title(TitleQuery {
            multiple: true,
            names,
            steam_id: None,
            gog_id: None,
            lutris_id: None,
            normalized: true,
            fuzzy: true,
            backup: false,
            restore: false,
            disabled: true,
            partial: true,
        });

        fuzzy_matches
            .into_iter()
            .filter_map(|(title, m)| m.score.map(|s| (title, s)))
            .filter(|(_, score)| *score >= FUZZY_MATCH_MIN_SCORE)
            .max_by(|(_, a), (_, b)| a.total_cmp(b))
            .map(|(title, _)| title)
    }

    fn primary_manifest_updated(
        &self,
        config: &Config,
        cache: &Cache,
    ) -> Option<chrono::DateTime<chrono::Utc>> {
        cache
            .manifests
            .get(config.manifest.url())
            .and_then(|entry| entry.updated)
    }

    fn read_manifest_timestamps(&self) -> (Option<String>, Option<String>) {
        let cache = Cache::load().unwrap_or_default();
        let url = Config::default().manifest.url().to_string();
        if let Some(entry) = cache.manifests.get(&url) {
            return (
                entry.updated.map(|dt| dt.to_rfc3339()),
                entry.checked.map(|dt| dt.to_rfc3339()),
            );
        }
        (None, None)
    }

    #[cfg(test)]
    pub(crate) fn load_with_manifest_for_test(&mut self, manifest: Manifest) {
        self.apply_config_dir();
        let config = self.build_ludusavi_config();
        self.manifest_game_count = manifest.0.len();
        self.instance = Some(Ludusavi::new(config, manifest));
    }
}

fn map_scan_change(change: ScanChange) -> SaveChangeKind {
    match change {
        ScanChange::New => SaveChangeKind::New,
        ScanChange::Different => SaveChangeKind::Different,
        ScanChange::Removed => SaveChangeKind::Removed,
        ScanChange::Same => SaveChangeKind::Same,
        ScanChange::Unknown => SaveChangeKind::Unknown,
    }
}

fn format_os(os: Os) -> String {
    match os {
        Os::Windows => "windows".to_string(),
        Os::Linux => "linux".to_string(),
        Os::Mac => "mac".to_string(),
        Os::Other => "other".to_string(),
    }
}

fn unmatched_game_result(game: &GameSaveIdentity, is_preview: bool) -> GameSaveOperationResult {
    GameSaveOperationResult {
        game_id: game.game_id.clone(),
        game_title: game.title.clone(),
        manifest_title: None,
        is_preview,
        matched: false,
        has_saves: false,
        change: SaveChangeKind::Unknown,
        total_bytes: 0,
        file_count: 0,
        registry_count: 0,
        failed_count: 0,
        files: Vec::new(),
        registry: Vec::new(),
        note: None,
    }
}

fn extract_single_game_result(
    game: &GameSaveIdentity,
    manifest_title: Option<String>,
    is_preview: bool,
    output: &ApiOutput,
    note: Option<String>,
) -> GameSaveOperationResult {
    if let Some(ref title) = manifest_title {
        if let Some(api_game) = output.games.get(title) {
            return convert_api_game(game, manifest_title.clone(), is_preview, api_game, note);
        }
    }
    if let Some((title, api_game)) = output.games.iter().next() {
        return convert_api_game(game, Some(title.clone()), is_preview, api_game, note);
    }

    GameSaveOperationResult {
        game_id: game.game_id.clone(),
        game_title: game.title.clone(),
        manifest_title,
        is_preview,
        matched: true,
        has_saves: false,
        change: SaveChangeKind::Same,
        total_bytes: 0,
        file_count: 0,
        registry_count: 0,
        failed_count: 0,
        files: Vec::new(),
        registry: Vec::new(),
        note,
    }
}

fn convert_api_game(
    game: &GameSaveIdentity,
    manifest_title: Option<String>,
    is_preview: bool,
    api_game: &ApiGame,
    note: Option<String>,
) -> GameSaveOperationResult {
    match api_game {
        ApiGame::Operative {
            change,
            files,
            registry,
            ..
        } => {
            let mut file_entries = Vec::with_capacity(files.len());
            let mut total_bytes = 0u64;
            let mut failed_count = 0usize;

            for (path, info) in files {
                if !info.ignored {
                    total_bytes = total_bytes.saturating_add(info.bytes);
                }
                if info.failed {
                    failed_count += 1;
                }
                file_entries.push(SaveFileEntry {
                    path: path.clone(),
                    bytes: info.bytes,
                    change: map_scan_change(info.change),
                    failed: info.failed,
                    ignored: info.ignored,
                    error: info.error.as_ref().map(|e| e.message.clone()),
                });
            }

            let mut registry_entries = Vec::with_capacity(registry.len());
            for (path, info) in registry {
                if info.failed {
                    failed_count += 1;
                }
                registry_entries.push(SaveRegistryEntry {
                    path: path.clone(),
                    change: map_scan_change(info.change),
                    failed: info.failed,
                    ignored: info.ignored,
                    error: info.error.as_ref().map(|e| e.message.clone()),
                });
            }

            let has_saves = !file_entries.is_empty() || !registry_entries.is_empty();

            GameSaveOperationResult {
                game_id: game.game_id.clone(),
                game_title: game.title.clone(),
                manifest_title,
                is_preview,
                matched: true,
                has_saves,
                change: map_scan_change(*change),
                total_bytes,
                file_count: file_entries.len(),
                registry_count: registry_entries.len(),
                failed_count,
                files: file_entries,
                registry: registry_entries,
                note,
            }
        }
        _ => GameSaveOperationResult {
            game_id: game.game_id.clone(),
            game_title: game.title.clone(),
            manifest_title,
            is_preview,
            matched: true,
            has_saves: false,
            change: SaveChangeKind::Unknown,
            total_bytes: 0,
            file_count: 0,
            registry_count: 0,
            failed_count: 0,
            files: Vec::new(),
            registry: Vec::new(),
            note,
        },
    }
}

/// Validates that a user-chosen backup destination directory path is non-empty and usable.
pub fn validate_backup_dir(path: &Path) -> Result<(), SaveBackupError> {
    if path.as_os_str().is_empty() {
        return Err(SaveBackupError::InvalidBackupDir(
            "Path cannot be empty".to_string(),
        ));
    }
    if path.exists() && !path.is_dir() {
        return Err(SaveBackupError::InvalidBackupDir(format!(
            "'{}' exists and is not a directory",
            path.display()
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ludusavi::resource::manifest::{Game as ManifestGame, GameFileEntry, SteamMetadata};
    use std::collections::BTreeMap;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "omnis_save_backup_{label}_{}_{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn preview_backup_list_and_restore_end_to_end() {
        let root = make_temp_dir("e2e");
        let plugin_dir = root.join("plugin");
        let backup_dir = root.join("backups");
        let save_dir = root.join("game_saves");
        std::fs::create_dir_all(&save_dir).unwrap();

        let save_file = save_dir.join("slot1.sav");
        std::fs::write(&save_file, b"initial-save-data").unwrap();

        let mut files = BTreeMap::new();
        files.insert(
            save_file.to_string_lossy().replace('\\', "/"),
            GameFileEntry::default(),
        );

        let mut manifest_games = BTreeMap::new();
        manifest_games.insert(
            "Chrono Quest".to_string(),
            ManifestGame {
                files,
                steam: SteamMetadata { id: Some(123456) },
                ..Default::default()
            },
        );

        let mut engine = LudusaviEngine::new(plugin_dir, backup_dir);
        engine.load_with_manifest_for_test(Manifest(manifest_games));

        let identity = GameSaveIdentity {
            game_id: "game-1".to_string(),
            title: "Chrono Quest: Definitive Edition".to_string(),
            library_id: "steam".to_string(),
            external_id: "123456".to_string(),
            install_dir: None,
        };

        // 1. Resolve via Steam ID
        let resolved = engine.resolve_game_title(&identity);
        assert_eq!(resolved.as_deref(), Some("Chrono Quest"));

        // 2. Preview backup
        let preview = engine.preview_game_backup(&identity).expect("preview");
        assert!(preview.is_preview);
        assert!(preview.matched);
        assert!(preview.has_saves);
        assert_eq!(preview.file_count, 1);
        assert_eq!(preview.total_bytes, 17);
        assert_eq!(preview.change, SaveChangeKind::New);

        // 3. Execute backup
        let backup_res = engine.backup_game(&identity, true).expect("backup");
        assert!(!backup_res.is_preview);
        assert!(backup_res.has_saves);
        assert_eq!(backup_res.failed_count, 0);

        // 4. List stored backups
        let list = engine.list_game_backups(&identity).expect("list backups");
        assert_eq!(list.backups.len(), 1);
        let snapshot_name = list.backups[0].name.clone();

        // 5. Mutate live save file, then restore from backup
        std::fs::write(&save_file, b"corrupted").unwrap();
        let restore_preview = engine
            .preview_game_restore(&identity, Some(snapshot_name.clone()))
            .expect("preview restore");
        assert!(restore_preview.is_preview);
        assert_eq!(restore_preview.change, SaveChangeKind::Different);

        let restore_res = engine
            .restore_game(&identity, Some(snapshot_name))
            .expect("restore");
        assert!(!restore_res.is_preview);
        assert_eq!(restore_res.failed_count, 0);
        assert_eq!(std::fs::read(&save_file).unwrap(), b"initial-save-data");

        // 6. Disabling plugin blocks operations
        let mut disabled = engine.settings().clone();
        disabled.enabled = false;
        engine.update_settings(disabled).expect("disable");
        assert!(matches!(
            engine.preview_game_backup(&identity),
            Err(SaveBackupError::Disabled)
        ));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn batch_library_preview_and_backup_skips_unmatched() {
        let root = make_temp_dir("batch");
        let plugin_dir = root.join("plugin");
        let backup_dir = root.join("backups");
        let save_dir = root.join("saves");
        std::fs::create_dir_all(&save_dir).unwrap();

        let save_a = save_dir.join("game_a.sav");
        let save_b = save_dir.join("game_b.sav");
        std::fs::write(&save_a, b"alpha-save").unwrap();
        std::fs::write(&save_b, b"beta-save-12345").unwrap();

        let mut files_a = BTreeMap::new();
        files_a.insert(save_a.to_string_lossy().replace('\\', "/"), GameFileEntry::default());
        let mut files_b = BTreeMap::new();
        files_b.insert(save_b.to_string_lossy().replace('\\', "/"), GameFileEntry::default());

        let mut manifest_games = BTreeMap::new();
        manifest_games.insert(
            "Alpha Adventure".to_string(),
            ManifestGame {
                files: files_a,
                ..Default::default()
            },
        );
        manifest_games.insert(
            "Beta Chronicles".to_string(),
            ManifestGame {
                files: files_b,
                ..Default::default()
            },
        );

        let mut engine = LudusaviEngine::new(plugin_dir, backup_dir);
        engine.load_with_manifest_for_test(Manifest(manifest_games));

        let library = vec![
            GameSaveIdentity {
                game_id: "id-a".to_string(),
                title: "Alpha Adventure".to_string(),
                library_id: "epic".to_string(),
                external_id: "ep-a".to_string(),
                install_dir: None,
            },
            GameSaveIdentity {
                game_id: "id-b".to_string(),
                title: "Beta Chronicles".to_string(),
                library_id: "gog".to_string(),
                external_id: "9999".to_string(),
                install_dir: None,
            },
            GameSaveIdentity {
                game_id: "id-unknown".to_string(),
                title: "Totally Unknown Indie Game".to_string(),
                library_id: "custom".to_string(),
                external_id: "c1".to_string(),
                install_dir: None,
            },
        ];

        let preview = engine.batch_backup_library(&library, true).expect("batch preview");
        assert!(preview.is_preview);
        assert_eq!(preview.total_library_games, 3);
        assert_eq!(preview.matched_manifest_games, 2);
        assert_eq!(preview.games_with_saves, 2);
        assert_eq!(preview.total_bytes, 25);

        let done = engine.batch_backup_library(&library, false).expect("batch backup");
        assert!(!done.is_preview);
        assert_eq!(done.games_with_saves, 2);
        assert_eq!(done.games_failed, 0);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn auto_backup_on_exit_respects_toggle() {
        let root = make_temp_dir("auto_exit");
        let plugin_dir = root.join("plugin");
        let backup_dir = root.join("backups");
        let save_dir = root.join("saves");
        std::fs::create_dir_all(&save_dir).unwrap();

        let save_file = save_dir.join("progress.dat");
        std::fs::write(&save_file, b"level-42").unwrap();

        let mut files = BTreeMap::new();
        files.insert(save_file.to_string_lossy().replace('\\', "/"), GameFileEntry::default());

        let mut manifest_games = BTreeMap::new();
        manifest_games.insert(
            "Star Odyssey".to_string(),
            ManifestGame {
                files,
                ..Default::default()
            },
        );

        let mut engine = LudusaviEngine::new(plugin_dir, backup_dir);
        engine.load_with_manifest_for_test(Manifest(manifest_games.clone()));

        let game = GameSaveIdentity {
            game_id: "id-star".to_string(),
            title: "Star Odyssey".to_string(),
            library_id: "steam".to_string(),
            external_id: "42".to_string(),
            install_dir: None,
        };

        // Off by default -> no-op
        let skipped = engine
            .auto_backup_after_game_exit(&game)
            .expect("auto backup disabled");
        assert!(skipped.is_none());

        // Enable auto_backup_on_exit -> executes backup
        let mut settings = engine.settings().clone();
        settings.auto_backup_on_exit = true;
        engine.update_settings(settings).unwrap();
        engine.load_with_manifest_for_test(Manifest(manifest_games));

        let backed_up = engine
            .auto_backup_after_game_exit(&game)
            .expect("auto backup enabled")
            .expect("should produce backup result");
        assert!(backed_up.has_saves);
        assert_eq!(backed_up.file_count, 1);
        assert_eq!(backed_up.failed_count, 0);

        let _ = std::fs::remove_dir_all(&root);
    }
}
