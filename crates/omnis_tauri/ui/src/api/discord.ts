import { invokeIpc } from "./client";

export interface DiscordRpcSettings {
  enabled: boolean;
  client_id: string | null;
  hide_hidden_games: boolean;
  hide_adult_games: boolean;
  excluded_categories: string[];
  show_store_in_state: boolean;
  show_elapsed_time: boolean;
}

export interface DiscordRpcSettingsResponse extends DiscordRpcSettings {
  has_effective_client_id: boolean;
}

export const discordApi = {
  /** Load persisted Discord Rich Presence settings and effective client ID status */
  getSettings: (): Promise<DiscordRpcSettingsResponse> =>
    invokeIpc<DiscordRpcSettingsResponse>("get_discord_rpc_settings"),

  /** Save Discord Rich Presence settings and apply immediately to active sessions */
  saveSettings: (
    settings: DiscordRpcSettings
  ): Promise<DiscordRpcSettingsResponse> =>
    invokeIpc<DiscordRpcSettingsResponse>("save_discord_rpc_settings", {
      settings,
    }),

  /** Verify local Discord IPC socket connectivity with optional Application ID override */
  testConnection: (clientId?: string | null): Promise<string> =>
    invokeIpc<string>("test_discord_rpc_connection", {
      clientId: clientId ?? null,
    }),
};
