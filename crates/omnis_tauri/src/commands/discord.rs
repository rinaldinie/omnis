use crate::types::AppState;
use omnis_core::social::is_valid_discord_client_id;
use omnis_core::{
    effective_client_id, save_discord_rpc_settings as persist_discord_rpc_settings,
    DiscordRpcSettings,
};
use serde::Serialize;
use tauri::State;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct DiscordRpcSettingsResponse {
    #[serde(flatten)]
    pub settings: DiscordRpcSettings,
    pub has_effective_client_id: bool,
}

impl DiscordRpcSettingsResponse {
    fn from_settings(settings: DiscordRpcSettings) -> Self {
        let has_effective_client_id = effective_client_id(&settings).is_some();
        Self {
            settings,
            has_effective_client_id,
        }
    }
}

#[tauri::command]
pub async fn get_discord_rpc_settings(
    state: State<'_, AppState>,
) -> Result<DiscordRpcSettingsResponse, String> {
    Ok(DiscordRpcSettingsResponse::from_settings(
        state.discord_rpc.get_settings(),
    ))
}

#[tauri::command]
pub async fn save_discord_rpc_settings(
    settings: DiscordRpcSettings,
    state: State<'_, AppState>,
) -> Result<DiscordRpcSettingsResponse, String> {
    if let Some(ref cid) = settings.client_id {
        let trimmed = cid.trim();
        if !trimmed.is_empty() && !is_valid_discord_client_id(trimmed) {
            return Err(
                "Discord Application ID non valido: deve contenere tra 17 e 22 cifre numeriche"
                    .to_string(),
            );
        }
    }

    persist_discord_rpc_settings(&state.app_dir, &settings)?;
    state.discord_rpc.update_settings(settings).await;
    let updated = state.discord_rpc.get_settings();

    if let Some(session) = state.active_game_manager.get_running().await {
        if session.state == omnis_sdk::SessionState::Running {
            if let Ok(gid) = Uuid::parse_str(&session.game_id) {
                if let Ok(Some(game)) = state.db.get_game_by_id(gid) {
                    state
                        .discord_rpc
                        .on_game_started(&game, session.started_at)
                        .await;
                }
            }
        }
    }

    Ok(DiscordRpcSettingsResponse::from_settings(updated))
}

#[tauri::command]
pub async fn test_discord_rpc_connection(
    client_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state.discord_rpc.test_connection(client_id).await
}
