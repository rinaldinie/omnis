use crate::types::AppState;
use omnis_plugin_save_backup::{
    BatchSaveBackupResult, GameSaveBackupsList, GameSaveIdentity, GameSaveOperationResult,
    ManifestUpdateReport, SaveBackupPluginStatus, SaveBackupSettings,
};
use omnis_sdk::Game;
use std::collections::HashSet;
use tauri::State;
use uuid::Uuid;

pub(crate) fn game_to_save_identity(game: &Game) -> GameSaveIdentity {
    GameSaveIdentity {
        game_id: game.id.to_string(),
        title: game.title.clone(),
        library_id: game.library_id.clone(),
        external_id: game.external_id.clone(),
        install_dir: game
            .install_dir
            .as_ref()
            .map(|p| p.to_string_lossy().to_string()),
    }
}

fn load_game_identity(state: &AppState, game_id: &str) -> Result<GameSaveIdentity, String> {
    let id = Uuid::parse_str(game_id).map_err(|e| format!("ID gioco non valido: {e}"))?;
    let game = state
        .db
        .get_game_by_id(id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Gioco non trovato".to_string())?;
    Ok(game_to_save_identity(&game))
}

fn load_library_identities(
    state: &AppState,
    game_ids: Option<Vec<String>>,
) -> Result<Vec<GameSaveIdentity>, String> {
    let filter: Option<HashSet<String>> = game_ids
        .filter(|ids| !ids.is_empty())
        .map(|ids| ids.into_iter().collect());

    let games = state.db.get_all_games().map_err(|e| e.to_string())?;
    Ok(games
        .iter()
        .filter(|g| match &filter {
            Some(ids) => ids.contains(&g.id.to_string()),
            None => true,
        })
        .map(game_to_save_identity)
        .collect())
}

/// Returns current Save Backup plugin status, manifest metadata, and effective settings.
#[tauri::command]
pub async fn get_save_backup_status(
    state: State<'_, AppState>,
) -> Result<SaveBackupPluginStatus, String> {
    state
        .save_backup_service
        .get_status()
        .map_err(|e| e.to_string())
}

/// Saves Save Backup plugin settings (including enable/disable toggle and auto-backup options).
#[tauri::command]
pub async fn save_save_backup_settings(
    settings: SaveBackupSettings,
    state: State<'_, AppState>,
) -> Result<SaveBackupPluginStatus, String> {
    state
        .save_backup_service
        .save_settings(settings)
        .map_err(|e| e.to_string())
}

/// Opens native folder picker for the Save Backup target directory.
#[tauri::command]
pub async fn pick_save_backup_dir() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        let dir = rfd::FileDialog::new()
            .set_title("Seleziona cartella per il backup dei salvataggi")
            .pick_folder();
        Ok(dir.map(|p| p.to_string_lossy().to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Updates the Ludusavi PCGamingWiki manifest on disk.
#[tauri::command]
pub async fn update_save_backup_manifest(
    force: Option<bool>,
    state: State<'_, AppState>,
) -> Result<ManifestUpdateReport, String> {
    state
        .save_backup_service
        .update_manifest(force.unwrap_or(true))
        .await
        .map_err(|e| e.to_string())
}

/// Dry-run scan showing which save files and registry keys exist for a single game.
#[tauri::command]
pub async fn preview_game_save_backup(
    game_id: String,
    state: State<'_, AppState>,
) -> Result<GameSaveOperationResult, String> {
    let identity = load_game_identity(&state, &game_id)?;
    state
        .save_backup_service
        .preview_game_backup(identity)
        .await
        .map_err(|e| e.to_string())
}

/// Backs up save files and registry keys for a single game.
#[tauri::command]
pub async fn backup_game_saves(
    game_id: String,
    skip_downgrade: Option<bool>,
    state: State<'_, AppState>,
) -> Result<GameSaveOperationResult, String> {
    let identity = load_game_identity(&state, &game_id)?;
    let skip = skip_downgrade.unwrap_or(false);
    state
        .save_backup_service
        .backup_game(identity, skip)
        .await
        .map_err(|e| e.to_string())
}

/// Lists all stored save backup snapshots for a single game.
#[tauri::command]
pub async fn list_game_save_backups(
    game_id: String,
    state: State<'_, AppState>,
) -> Result<GameSaveBackupsList, String> {
    let identity = load_game_identity(&state, &game_id)?;
    state
        .save_backup_service
        .list_game_backups(identity)
        .await
        .map_err(|e| e.to_string())
}

/// Previews which files and registry keys would be restored for a single game.
#[tauri::command]
pub async fn preview_game_save_restore(
    game_id: String,
    backup_name: Option<String>,
    state: State<'_, AppState>,
) -> Result<GameSaveOperationResult, String> {
    let identity = load_game_identity(&state, &game_id)?;
    state
        .save_backup_service
        .preview_game_restore(identity, backup_name)
        .await
        .map_err(|e| e.to_string())
}

/// Restores save files and registry keys for a single game from the latest or named snapshot.
#[tauri::command]
pub async fn restore_game_saves(
    game_id: String,
    backup_name: Option<String>,
    state: State<'_, AppState>,
) -> Result<GameSaveOperationResult, String> {
    let identity = load_game_identity(&state, &game_id)?;
    state
        .save_backup_service
        .restore_game(identity, backup_name)
        .await
        .map_err(|e| e.to_string())
}

/// Scans all (or selected) library games and returns a batch save backup preview.
#[tauri::command]
pub async fn preview_library_save_backup(
    game_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<BatchSaveBackupResult, String> {
    let identities = load_library_identities(&state, game_ids)?;
    state
        .save_backup_service
        .preview_library_backup(identities)
        .await
        .map_err(|e| e.to_string())
}

/// Executes a batch save backup across all (or selected) library games.
#[tauri::command]
pub async fn backup_library_saves(
    game_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<BatchSaveBackupResult, String> {
    let identities = load_library_identities(&state, game_ids)?;
    state
        .save_backup_service
        .backup_library(identities)
        .await
        .map_err(|e| e.to_string())
}

/// Opens the save backups root folder (or a game's backup subfolder when `game_id` is given).
#[tauri::command]
pub async fn open_save_backup_folder(
    game_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let status = state
        .save_backup_service
        .get_status()
        .map_err(|e| e.to_string())?;
    let mut target = std::path::PathBuf::from(&status.effective_backup_dir);

    if let Some(gid) = game_id.filter(|s| !s.trim().is_empty()) {
        if let Ok(identity) = load_game_identity(&state, &gid) {
            if let Ok(list) = state.save_backup_service.list_game_backups(identity).await {
                if let Some(path) = list.backup_path {
                    let candidate = std::path::PathBuf::from(path);
                    if candidate.is_dir() {
                        target = candidate;
                    }
                }
            }
        }
    }

    let _ = std::fs::create_dir_all(&target);
    crate::types::open_folder_in_os(&target);
    Ok(())
}
