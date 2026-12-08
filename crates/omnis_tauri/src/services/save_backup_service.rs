//! Post-session automatic save game backup service.

use crate::commands::save_backup::game_to_save_identity;
use crate::types::AppState;
use omnis_plugin_save_backup::SaveChangeKind;
use omnis_sdk::constants::events;
use tauri::{AppHandle, Emitter, Manager};
use tracing::{info, warn};
use uuid::Uuid;

/// Runs an automatic save backup after a tracked game session exits, when the
/// Save Backup plugin and its `auto_backup_on_exit` option are enabled.
pub async fn run_post_session_save_backup(app_handle: AppHandle, game_id: Uuid) {
    let state = app_handle.state::<AppState>();

    let settings = match state.save_backup_service.get_settings() {
        Ok(s) => s,
        Err(e) => {
            warn!("Could not read save backup settings after game exit: {}", e);
            return;
        }
    };

    if !settings.enabled || !settings.auto_backup_on_exit {
        return;
    }

    let game = match state.db.get_game_by_id(game_id) {
        Ok(Some(g)) => g,
        Ok(None) => return,
        Err(e) => {
            warn!("Failed to load game {} for post-exit save backup: {}", game_id, e);
            return;
        }
    };

    // Brief grace delay so the exiting game can finish flushing save files to disk.
    tokio::time::sleep(std::time::Duration::from_secs(2)).await;

    let identity = game_to_save_identity(&game);
    match state
        .save_backup_service
        .auto_backup_after_game_exit(identity)
        .await
    {
        Ok(Some(result)) => {
            let status = if result.failed_count > 0 {
                "error"
            } else if matches!(result.change, SaveChangeKind::New | SaveChangeKind::Different) {
                "backed_up"
            } else {
                "unchanged"
            };

            info!(
                "Post-exit save backup for '{}' finished with status '{}' ({} files, {} bytes)",
                game.title, status, result.file_count, result.total_bytes
            );

            let _ = app_handle.emit(
                events::SAVE_BACKUP_COMPLETED,
                serde_json::json!({
                    "game_id": game.id.to_string(),
                    "game_title": game.title,
                    "status": status,
                    "file_count": result.file_count,
                    "total_bytes": result.total_bytes,
                }),
            );
        }
        Ok(None) => {}
        Err(err) => {
            warn!(
                "Post-exit save backup failed for '{}': {}",
                game.title, err
            );
            let _ = app_handle.emit(
                events::SAVE_BACKUP_COMPLETED,
                serde_json::json!({
                    "game_id": game.id.to_string(),
                    "game_title": game.title,
                    "status": "error",
                    "file_count": 0,
                    "total_bytes": 0,
                    "error": err.to_string(),
                }),
            );
        }
    }
}
