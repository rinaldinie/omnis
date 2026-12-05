pub mod discord_rpc;

pub use discord_rpc::{
    effective_client_id, is_adult_game, is_valid_discord_client_id, load_discord_rpc_settings,
    resolve_cover_asset, save_discord_rpc_settings, should_suppress_presence,
    DiscordPresencePayload, DiscordRpcService, DiscordRpcSettings, DEFAULT_DISCORD_CLIENT_ID,
};
