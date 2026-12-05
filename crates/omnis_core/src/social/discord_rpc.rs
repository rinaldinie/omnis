//! Discord Rich Presence service over local IPC socket.
//!
//! Uses `discord-rich-presence` to update the user's Discord status on game launch
//! and clear/close the IPC socket when the tracked process terminates, keeping idle
//! CPU usage at zero.

use chrono::{DateTime, Utc};
use discord_rich_presence::{
    activity::{Activity, Assets, Timestamps},
    DiscordIpc, DiscordIpcClient,
};
use omnis_sdk::Game;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::{Arc, Mutex, RwLock};
use uuid::Uuid;

const SETTINGS_FILENAME: &str = "settings.json";
const SETTINGS_KEY: &str = "discord_rpc";
const DEFAULT_OMNIS_ASSET_KEY: &str = "omnis_logo";
pub const DEFAULT_DISCORD_CLIENT_ID: &str = "1578696994665275464";
const MAX_DISCORD_TEXT_LEN: usize = 128;

fn default_true() -> bool {
    true
}

/// Persistent user configuration for Discord Rich Presence and privacy filtering.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiscordRpcSettings {
    /// Master switch to enable or disable Discord Rich Presence (default: true).
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Optional Discord Application ID (17-22 digits) overriding `OMNIS_DISCORD_CLIENT_ID`.
    #[serde(default)]
    pub client_id: Option<String>,
    /// Suppress presence for games marked as hidden (`is_hidden = true`).
    #[serde(default = "default_true")]
    pub hide_hidden_games: bool,
    /// Suppress presence for adult / NSFW games based on metadata tags, genres, or rating.
    #[serde(default = "default_true")]
    pub hide_adult_games: bool,
    /// User-defined list of category, genre, or tag names (case-insensitive) to hide.
    #[serde(default)]
    pub excluded_categories: Vec<String>,
    /// Show the storefront / platform name in the presence state line.
    #[serde(default = "default_true")]
    pub show_store_in_state: bool,
    /// Show elapsed session duration in Discord Rich Presence.
    #[serde(default = "default_true")]
    pub show_elapsed_time: bool,
}

impl Default for DiscordRpcSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            client_id: None,
            hide_hidden_games: true,
            hide_adult_games: true,
            excluded_categories: Vec::new(),
            show_store_in_state: true,
            show_elapsed_time: true,
        }
    }
}

/// Resolved activity payload dispatched to Discord IPC.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscordPresencePayload {
    pub details: String,
    pub state: String,
    pub start_timestamp_secs: Option<i64>,
    pub large_image: Option<String>,
    pub large_text: Option<String>,
    pub small_image: Option<String>,
    pub small_text: Option<String>,
}

/// Loads `DiscordRpcSettings` from `<app_dir>/settings.json` under the `discord_rpc` key.
pub fn load_discord_rpc_settings(app_dir: &Path) -> DiscordRpcSettings {
    let path = app_dir.join(SETTINGS_FILENAME);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return DiscordRpcSettings::default();
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return DiscordRpcSettings::default();
    };
    let Some(section) = json.get(SETTINGS_KEY) else {
        return DiscordRpcSettings::default();
    };
    serde_json::from_value(section.clone()).unwrap_or_default()
}

/// Saves `DiscordRpcSettings` into `<app_dir>/settings.json`, preserving all other keys.
pub fn save_discord_rpc_settings(
    app_dir: &Path,
    settings: &DiscordRpcSettings,
) -> Result<(), String> {
    let path = app_dir.join(SETTINGS_FILENAME);
    let mut root: serde_json::Map<String, serde_json::Value> = if path.is_file() {
        let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&raw)
            .unwrap_or_default()
    } else {
        serde_json::Map::new()
    };

    let normalized = normalize_settings(settings.clone());
    let serialized = serde_json::to_value(&normalized).map_err(|e| e.to_string())?;
    root.insert(SETTINGS_KEY.to_string(), serialized);

    let formatted = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
    std::fs::write(&path, formatted).map_err(|e| e.to_string())
}

fn normalize_settings(mut settings: DiscordRpcSettings) -> DiscordRpcSettings {
    settings.client_id = settings
        .client_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut seen = std::collections::HashSet::new();
    settings.excluded_categories = settings
        .excluded_categories
        .into_iter()
        .map(|c| c.trim().to_string())
        .filter(|c| !c.is_empty() && seen.insert(c.to_ascii_lowercase()))
        .collect();

    settings
}

/// Validates and returns the effective Discord Application ID from settings, environment, or built-in default.
pub fn effective_client_id(settings: &DiscordRpcSettings) -> Option<String> {
    if let Some(ref id) = settings.client_id {
        let trimmed = id.trim();
        if is_valid_discord_client_id(trimmed) {
            return Some(trimmed.to_string());
        }
    }

    if let Ok(env_id) = std::env::var("OMNIS_DISCORD_CLIENT_ID") {
        let trimmed = env_id.trim();
        if is_valid_discord_client_id(trimmed) {
            return Some(trimmed.to_string());
        }
    }

    if let Some(compile_id) = option_env!("OMNIS_DISCORD_CLIENT_ID") {
        let trimmed = compile_id.trim();
        if is_valid_discord_client_id(trimmed) {
            return Some(trimmed.to_string());
        }
    }

    if is_valid_discord_client_id(DEFAULT_DISCORD_CLIENT_ID) {
        return Some(DEFAULT_DISCORD_CLIENT_ID.to_string());
    }

    None
}

/// Returns true if `raw` matches a Discord Application ID snowflake (17-22 ASCII digits).
pub fn is_valid_discord_client_id(raw: &str) -> bool {
    let trimmed = raw.trim();
    (17..=22).contains(&trimmed.len()) && trimmed.chars().all(|c| c.is_ascii_digit())
}

/// Returns true if a game carries explicit adult / NSFW indicators.
pub fn is_adult_game(game: &Game) -> bool {
    const ADULT_TOKENS: &[&str] = &[
        "adult",
        "adult only",
        "adults only",
        "nsfw",
        "eroge",
        "hentai",
        "porn",
        "pornographic",
        "18+",
    ];

    if let Some(ref rating) = game.age_rating {
        let lower = rating.trim().to_ascii_lowercase();
        if lower == "ao"
            || lower.contains("adults only")
            || lower.contains("adult only")
            || lower.contains("nsfw")
        {
            return true;
        }
    }

    game.genres
        .iter()
        .chain(game.tags.iter())
        .chain(game.categories.iter())
        .any(|entry| {
            let lower = entry.trim().to_ascii_lowercase();
            ADULT_TOKENS.iter().any(|tok| lower == *tok)
        })
}

/// Returns true if Discord Rich Presence must be suppressed for `game` under `settings`.
pub fn should_suppress_presence(game: &Game, settings: &DiscordRpcSettings) -> bool {
    if !settings.enabled {
        return true;
    }

    if settings.hide_hidden_games && game.is_hidden {
        return true;
    }

    if settings.hide_adult_games && is_adult_game(game) {
        return true;
    }

    if !settings.excluded_categories.is_empty() {
        let excluded: Vec<String> = settings
            .excluded_categories
            .iter()
            .map(|c| c.trim().to_ascii_lowercase())
            .filter(|c| !c.is_empty())
            .collect();

        let matches_excluded = game
            .categories
            .iter()
            .chain(game.tags.iter())
            .chain(game.genres.iter())
            .any(|val| {
                let lower = val.trim().to_ascii_lowercase();
                excluded.iter().any(|ex| ex == &lower)
            });

        if matches_excluded {
            return true;
        }
    }

    false
}

/// Resolves a public cover image URL or fallback asset key for Discord Rich Presence.
///
/// Discord RPC `large_image` only accepts public `https://` URLs or asset keys uploaded
/// to the Discord Developer Portal. Local cache paths are ignored in favor of public store
/// CDNs (e.g. Steam) or store/Omnis asset keys.
pub fn resolve_cover_asset(game: &Game) -> (String, bool) {
    if let Some(ref path) = game.cover_image_path {
        let trimmed = path.trim();
        if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
            return (trimmed.to_string(), true);
        }
    }

    if game.library_id.eq_ignore_ascii_case("steam") {
        let app_id = game.external_id.trim();
        if !app_id.is_empty() && app_id.chars().all(|c| c.is_ascii_digit()) {
            return (
                format!(
                    "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{}/library_600x900.jpg",
                    app_id
                ),
                true,
            );
        }
    }

    (store_asset_key(&game.library_id).to_string(), false)
}

fn store_display_name(library_id: &str) -> Option<&'static str> {
    let lower = library_id.trim().to_ascii_lowercase();
    match lower.as_str() {
        "steam" => Some("Steam"),
        "epic" => Some("Epic Games"),
        "gog" => Some("GOG Galaxy"),
        "xbox" => Some("Xbox"),
        "amazon" => Some("Amazon Games"),
        "switch" => Some("Nintendo Switch"),
        id if id.starts_with("emulator_") => Some("Emulator"),
        _ => None,
    }
}

fn store_asset_key(library_id: &str) -> &'static str {
    let lower = library_id.trim().to_ascii_lowercase();
    match lower.as_str() {
        "steam" => "store_steam",
        "epic" => "store_epic",
        "gog" => "store_gog",
        "xbox" => "store_xbox",
        "amazon" => "store_amazon",
        "switch" => "store_switch",
        _ => DEFAULT_OMNIS_ASSET_KEY,
    }
}

fn truncate_discord_field(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= MAX_DISCORD_TEXT_LEN {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(MAX_DISCORD_TEXT_LEN - 1).collect();
    out.push('…');
    out
}

/// Builds the Discord RPC payload for a game session.
pub fn build_presence_payload(
    game: &Game,
    started_at: DateTime<Utc>,
    settings: &DiscordRpcSettings,
) -> DiscordPresencePayload {
    let details = truncate_discord_field(if game.title.trim().is_empty() {
        "In Game"
    } else {
        &game.title
    });

    let state = if settings.show_store_in_state {
        match store_display_name(&game.library_id) {
            Some(store) => truncate_discord_field(&format!("Playing via {} on Omnis", store)),
            None => "Playing on Omnis".to_string(),
        }
    } else {
        "Playing on Omnis".to_string()
    };

    let start_timestamp_secs = if settings.show_elapsed_time {
        Some(started_at.timestamp())
    } else {
        None
    };

    let (large_image_key, is_external_cover) = resolve_cover_asset(game);
    let large_text = Some(details.clone());
    let (small_image, small_text) = if is_external_cover {
        (
            Some(store_asset_key(&game.library_id).to_string()),
            Some(
                store_display_name(&game.library_id)
                    .map(|s| format!("{} · Omnis", s))
                    .unwrap_or_else(|| "Omnis".to_string()),
            ),
        )
    } else {
        (
            Some(DEFAULT_OMNIS_ASSET_KEY.to_string()),
            Some("Omnis Game Library".to_string()),
        )
    };

    DiscordPresencePayload {
        details,
        state,
        start_timestamp_secs,
        large_image: Some(large_image_key),
        large_text,
        small_image,
        small_text,
    }
}

#[derive(Default)]
struct RpcConnectionState {
    client: Option<DiscordIpcClient>,
    connected_client_id: Option<String>,
    active_game_id: Option<Uuid>,
    last_payload: Option<DiscordPresencePayload>,
}

/// Thread-safe coordinator for Discord Rich Presence IPC updates.
pub struct DiscordRpcService {
    settings: RwLock<DiscordRpcSettings>,
    inner: Arc<Mutex<RpcConnectionState>>,
}

impl Default for DiscordRpcService {
    fn default() -> Self {
        Self::new(DiscordRpcSettings::default())
    }
}

impl DiscordRpcService {
    pub fn new(settings: DiscordRpcSettings) -> Self {
        Self {
            settings: RwLock::new(normalize_settings(settings)),
            inner: Arc::new(Mutex::new(RpcConnectionState::default())),
        }
    }

    pub fn get_settings(&self) -> DiscordRpcSettings {
        self.settings
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    /// Updates in-memory settings and clears any active presence if disabled or invalidated.
    pub async fn update_settings(&self, new_settings: DiscordRpcSettings) {
        let normalized = normalize_settings(new_settings);
        let prev_client_id = {
            let guard = self.get_settings();
            effective_client_id(&guard)
        };
        let next_client_id = effective_client_id(&normalized);
        let should_clear = !normalized.enabled || prev_client_id != next_client_id;

        if let Ok(mut guard) = self.settings.write() {
            *guard = normalized;
        }

        if should_clear {
            self.clear_presence_now().await;
        }
    }

    /// Connects (if needed) and dispatches Discord Rich Presence for a started game.
    pub async fn on_game_started(&self, game: &Game, started_at: DateTime<Utc>) {
        let settings = self.get_settings();
        if should_suppress_presence(game, &settings) {
            tracing::debug!(
                "Discord RPC suppressed for game '{}' (enabled={}, hidden={})",
                game.title,
                settings.enabled,
                game.is_hidden
            );
            self.clear_presence_now().await;
            return;
        }

        let Some(client_id) = effective_client_id(&settings) else {
            tracing::debug!("Discord RPC enabled but no valid Discord Application ID is configured");
            return;
        };

        let payload = build_presence_payload(game, started_at, &settings);
        let game_id = game.id;
        let inner = self.inner.clone();

        let _ = tokio::task::spawn_blocking(move || {
            Self::dispatch_presence_sync(&inner, &client_id, game_id, &payload);
        })
        .await;
    }

    /// Clears Discord Rich Presence and closes the IPC socket when the tracked process exits.
    pub async fn on_process_terminated(&self, game_id: Uuid) {
        let inner = self.inner.clone();
        let _ = tokio::task::spawn_blocking(move || {
            Self::clear_for_game_sync(&inner, Some(game_id));
        })
        .await;
    }

    /// Immediately clears any active Discord presence and closes the IPC socket.
    pub async fn clear_presence_now(&self) {
        let inner = self.inner.clone();
        let _ = tokio::task::spawn_blocking(move || {
            Self::clear_for_game_sync(&inner, None);
        })
        .await;
    }

    /// Tests establishing a handshake against the local Discord desktop IPC socket.
    pub async fn test_connection(&self, client_id_override: Option<String>) -> Result<String, String> {
        let settings = self.get_settings();
        let candidate = client_id_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| effective_client_id(&settings))
            .ok_or_else(|| "Nessun Discord Application ID configurato".to_string())?;

        if !is_valid_discord_client_id(&candidate) {
            return Err(
                "Application ID non valido: deve contenere 17-22 cifre numeriche".to_string(),
            );
        }

        tokio::task::spawn_blocking(move || {
            let mut client = DiscordIpcClient::new(&candidate);
            let app_name = Self::connect_and_verify(&mut client)?;
            let _ = client.close();
            Ok(match app_name {
                Some(name) => format!("Connessione Discord IPC riuscita (App: {})", name),
                None => "Connessione Discord IPC riuscita".to_string(),
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    fn connect_and_verify(client: &mut DiscordIpcClient) -> Result<Option<String>, String> {
        client
            .connect_ipc()
            .map_err(|e| format!("Impossibile connettersi al socket IPC di Discord: {}", e))?;

        client
            .send(
                serde_json::json!({
                    "v": 1,
                    "client_id": client.get_client_id()
                }),
                0,
            )
            .map_err(|e| format!("Errore invio handshake Discord: {}", e))?;

        let (_op, resp) = client
            .recv()
            .map_err(|e| format!("Errore lettura risposta handshake Discord: {}", e))?;

        if resp.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
            let msg = resp
                .pointer("/data/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Handshake rifiutato da Discord");
            return Err(format!("Discord ha rifiutato il Client ID: {}", msg));
        }

        let app_name = resp
            .pointer("/data/config/api_endpoint")
            .and_then(|_| resp.pointer("/data/user/username"))
            .and_then(|v| v.as_str())
            .map(|u| format!("utente @{}", u));

        Ok(app_name)
    }

    fn dispatch_presence_sync(
        inner: &Mutex<RpcConnectionState>,
        client_id: &str,
        game_id: Uuid,
        payload: &DiscordPresencePayload,
    ) {
        let Ok(mut state) = inner.lock() else {
            return;
        };

        let needs_new_client = state.client.is_none()
            || state.connected_client_id.as_deref() != Some(client_id);

        if needs_new_client {
            if let Some(mut old) = state.client.take() {
                let _ = old.close();
            }
            let mut client = DiscordIpcClient::new(client_id);
            if let Err(err) = Self::connect_and_verify(&mut client) {
                tracing::warn!("Discord IPC unavailable (is Discord running?): {}", err);
                state.connected_client_id = None;
                state.active_game_id = None;
                state.last_payload = None;
                return;
            }
            state.client = Some(client);
            state.connected_client_id = Some(client_id.to_string());
        }

        let send_res = if let Some(ref mut client) = state.client {
            Self::send_and_verify_activity(client, payload)
        } else {
            return;
        };

        if let Err(first_err) = send_res {
            tracing::warn!("Discord IPC SET_ACTIVITY failed ({}), attempting reconnect", first_err);
            if let Some(ref mut client) = state.client {
                let _ = client.close();
            }
            let mut fresh = DiscordIpcClient::new(client_id);
            if Self::connect_and_verify(&mut fresh).is_ok()
                && Self::send_and_verify_activity(&mut fresh, payload).is_ok()
            {
                state.client = Some(fresh);
                state.active_game_id = Some(game_id);
                state.last_payload = Some(payload.clone());
                tracing::info!("Discord Rich Presence active for '{}'", payload.details);
                return;
            }
            state.client = None;
            state.connected_client_id = None;
            state.active_game_id = None;
            state.last_payload = None;
        } else {
            state.active_game_id = Some(game_id);
            state.last_payload = Some(payload.clone());
            tracing::info!(
                "Discord Rich Presence active for '{}' ({})",
                payload.details,
                payload.state
            );
        }
    }

    fn send_and_verify_activity(
        client: &mut DiscordIpcClient,
        payload: &DiscordPresencePayload,
    ) -> Result<serde_json::Value, String> {
        let mut activity = Activity::new()
            .details(&payload.details)
            .state(&payload.state);

        if let Some(start) = payload.start_timestamp_secs {
            activity = activity.timestamps(Timestamps::new().start(start));
        }

        let mut assets = Assets::new();
        let mut has_assets = false;
        if let Some(ref large_img) = payload.large_image {
            assets = assets.large_image(large_img);
            has_assets = true;
        }
        if let Some(ref large_txt) = payload.large_text {
            assets = assets.large_text(large_txt);
            has_assets = true;
        }
        if let Some(ref small_img) = payload.small_image {
            assets = assets.small_image(small_img);
            has_assets = true;
        }
        if let Some(ref small_txt) = payload.small_text {
            assets = assets.small_text(small_txt);
            has_assets = true;
        }
        if has_assets {
            activity = activity.assets(assets);
        }

        client
            .set_activity(activity)
            .map_err(|e| format!("Errore invio SET_ACTIVITY: {}", e))?;

        let (_op, resp) = client
            .recv()
            .map_err(|e| format!("Errore lettura risposta SET_ACTIVITY: {}", e))?;

        if resp.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
            let msg = resp
                .pointer("/data/message")
                .and_then(|v| v.as_str())
                .unwrap_or("SET_ACTIVITY rifiutato");
            return Err(format!("Discord ha rifiutato SET_ACTIVITY: {}", msg));
        }

        Ok(resp)
    }

    fn clear_for_game_sync(inner: &Mutex<RpcConnectionState>, expected_game_id: Option<Uuid>) {
        let Ok(mut state) = inner.lock() else {
            return;
        };

        if let Some(expected) = expected_game_id {
            if state.active_game_id != Some(expected) {
                return;
            }
        }

        if let Some(mut client) = state.client.take() {
            let _ = client.clear_activity();
            let _ = client.close();
        }
        state.connected_client_id = None;
        state.active_game_id = None;
        state.last_payload = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn sample_game() -> Game {
        let mut g = Game::new("steam".into(), "1091500".into(), "Cyberpunk 2077".into());
        g.genres = vec!["RPG".into(), "Action".into()];
        g.tags = vec!["Open World".into()];
        g.categories = vec!["Single-player".into()];
        g
    }

    #[test]
    fn test_default_settings_enabled_by_default() {
        let settings = DiscordRpcSettings::default();
        assert!(settings.enabled);
        assert!(settings.hide_hidden_games);
        assert!(settings.hide_adult_games);
        assert!(settings.show_store_in_state);
        assert!(settings.show_elapsed_time);
        assert!(settings.excluded_categories.is_empty());
    }

    #[test]
    fn test_suppress_when_disabled() {
        let game = sample_game();
        let mut settings = DiscordRpcSettings::default();
        assert!(!should_suppress_presence(&game, &settings));

        settings.enabled = false;
        assert!(should_suppress_presence(&game, &settings));
    }

    #[test]
    fn test_suppress_hidden_and_adult_and_excluded_categories() {
        let mut game = sample_game();
        let mut settings = DiscordRpcSettings::default();

        game.is_hidden = true;
        assert!(should_suppress_presence(&game, &settings));
        settings.hide_hidden_games = false;
        assert!(!should_suppress_presence(&game, &settings));

        // Mainstream M/18 games should NOT be suppressed by hide_adult_games
        game.age_rating = Some("PEGI 18".into());
        assert!(!should_suppress_presence(&game, &settings));

        // Explicit NSFW / AO should be suppressed
        game.tags.push("NSFW".into());
        assert!(should_suppress_presence(&game, &settings));
        game.tags.pop();

        game.age_rating = Some("ESRB AO (Adults Only)".into());
        assert!(should_suppress_presence(&game, &settings));
        game.age_rating = None;

        settings.excluded_categories = vec!["single-player".into()];
        assert!(should_suppress_presence(&game, &settings));
    }

    #[test]
    fn test_resolve_cover_asset_prefers_https_and_steam_cdn() {
        let mut game = sample_game();
        game.cover_image_path = Some("C:\\Users\\test\\cache\\covers\\abc.jpg".into());
        let (asset, is_url) = resolve_cover_asset(&game);
        assert!(is_url);
        assert_eq!(
            asset,
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/library_600x900.jpg"
        );

        game.cover_image_path = Some("https://cdn.example.com/custom.jpg".into());
        let (asset, is_url) = resolve_cover_asset(&game);
        assert!(is_url);
        assert_eq!(asset, "https://cdn.example.com/custom.jpg");

        let mut epic_game = Game::new("epic".into(), "Sugar".into(), "Rocket League".into());
        epic_game.cover_image_path = Some("cache/covers/rl.jpg".into());
        let (asset, is_url) = resolve_cover_asset(&epic_game);
        assert!(!is_url);
        assert_eq!(asset, "store_epic");
    }

    #[test]
    fn test_build_presence_payload_fields_and_truncation() {
        let mut game = sample_game();
        game.title = "A".repeat(150);
        let started = Utc.with_ymd_and_hms(2026, 5, 1, 12, 0, 0).unwrap();
        let settings = DiscordRpcSettings::default();

        let payload = build_presence_payload(&game, started, &settings);
        assert_eq!(payload.details.chars().count(), MAX_DISCORD_TEXT_LEN);
        assert!(payload.details.ends_with('…'));
        assert_eq!(payload.state, "Playing via Steam on Omnis");
        assert_eq!(payload.start_timestamp_secs, Some(started.timestamp()));
    }

    #[test]
    fn test_settings_roundtrip_preserves_other_json_keys() {
        let dir = std::env::temp_dir().join(format!("omnis_discord_rpc_test_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let settings_path = dir.join(SETTINGS_FILENAME);
        std::fs::write(&settings_path, r#"{"other_feature": {"flag": 42}}"#).unwrap();

        let cfg = DiscordRpcSettings {
            enabled: false,
            client_id: Some(" 123456789012345678 ".into()),
            hide_hidden_games: true,
            hide_adult_games: false,
            excluded_categories: vec!["Private".into(), "private".into(), "  ".into()],
            show_store_in_state: false,
            show_elapsed_time: true,
        };
        save_discord_rpc_settings(&dir, &cfg).unwrap();

        let loaded = load_discord_rpc_settings(&dir);
        assert!(!loaded.enabled);
        assert_eq!(loaded.client_id.as_deref(), Some("123456789012345678"));
        assert!(!loaded.hide_adult_games);
        assert_eq!(loaded.excluded_categories, vec!["Private".to_string()]);
        assert!(!loaded.show_store_in_state);

        let raw: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&settings_path).unwrap()).unwrap();
        assert_eq!(raw["other_feature"]["flag"], 42);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_client_id_validation_and_default_fallback() {
        assert!(is_valid_discord_client_id(DEFAULT_DISCORD_CLIENT_ID));
        assert!(is_valid_discord_client_id("123456789012345678"));
        assert!(!is_valid_discord_client_id("12345"));
        assert!(!is_valid_discord_client_id("12345678901234567a"));

        let mut settings = DiscordRpcSettings::default();
        assert_eq!(
            effective_client_id(&settings).as_deref(),
            Some(DEFAULT_DISCORD_CLIENT_ID)
        );

        settings.client_id = Some("999999999999999999".into());
        assert_eq!(
            effective_client_id(&settings).as_deref(),
            Some("999999999999999999")
        );
    }

    #[test]
    #[ignore = "Requires local Discord desktop client running"]
    fn test_live_discord_ipc_roundtrip() {
        let mut client = DiscordIpcClient::new(DEFAULT_DISCORD_CLIENT_ID);
        let info = DiscordRpcService::connect_and_verify(&mut client).expect("handshake");
        println!("Handshake info: {:?}", info);

        let game = sample_game();
        let payload = build_presence_payload(&game, Utc::now(), &DiscordRpcSettings::default());
        let resp = DiscordRpcService::send_and_verify_activity(&mut client, &payload)
            .expect("SET_ACTIVITY");
        println!("SET_ACTIVITY response: {}", serde_json::to_string_pretty(&resp).unwrap());

        let _ = client.clear_activity();
        let _ = client.close();
    }
}
