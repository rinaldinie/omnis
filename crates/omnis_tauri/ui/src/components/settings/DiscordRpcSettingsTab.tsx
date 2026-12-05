import React, { useState, useEffect } from "react";
import {
  Gamepad2,
  EyeOff,
  ShieldAlert,
  Tag,
  Plus,
  X,
  Clock,
  Store,
  Key,
  ExternalLink,
  Check,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Save,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import soundEffects from "../../utils/soundEffects";
import { openExternalUrl } from "../../utils/openUrl";
import { api, DiscordRpcSettings } from "../../api";
import { SettingGroup, SettingRow, ToggleSwitch } from "./SettingsControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";

const DEFAULT_DISCORD_SETTINGS: DiscordRpcSettings = {
  enabled: true,
  client_id: null,
  hide_hidden_games: true,
  hide_adult_games: true,
  excluded_categories: [],
  show_store_in_state: true,
  show_elapsed_time: true,
};

export interface DiscordRpcSettingsTabProps {
  onClose?: () => void;
}

export const DiscordRpcSettingsTab: React.FC<DiscordRpcSettingsTabProps> = ({
  onClose,
}) => {
  const { t } = useTranslation();

  const [settings, setSettings] = useState<DiscordRpcSettings>(
    DEFAULT_DISCORD_SETTINGS
  );
  const [hasEffectiveClientId, setHasEffectiveClientId] =
    useState<boolean>(true);
  const [newCategory, setNewCategory] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<{
    loading: boolean;
    success?: boolean;
    message?: string;
  }>({ loading: false });

  useEffect(() => {
    let mounted = true;
    api.discord
      .getSettings()
      .then((res) => {
        if (!mounted || !res) return;
        setSettings({
          enabled: res.enabled ?? true,
          client_id: res.client_id ?? null,
          hide_hidden_games: res.hide_hidden_games ?? true,
          hide_adult_games: res.hide_adult_games ?? true,
          excluded_categories: Array.isArray(res.excluded_categories)
            ? res.excluded_categories
            : [],
          show_store_in_state: res.show_store_in_state ?? true,
          show_elapsed_time: res.show_elapsed_time ?? true,
        });
        setHasEffectiveClientId(Boolean(res.has_effective_client_id));
      })
      .catch((err) => {
        console.warn("Failed to load Discord RPC settings:", err);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const persistSettings = async (next: DiscordRpcSettings) => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const saved = await api.discord.saveSettings(next);
      if (saved) {
        setSettings({
          enabled: saved.enabled,
          client_id: saved.client_id,
          hide_hidden_games: saved.hide_hidden_games,
          hide_adult_games: saved.hide_adult_games,
          excluded_categories: saved.excluded_categories,
          show_store_in_state: saved.show_store_in_state,
          show_elapsed_time: saved.show_elapsed_time,
        });
        setHasEffectiveClientId(Boolean(saved.has_effective_client_id));
      } else {
        setSettings(next);
      }
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = (
    key:
      | "enabled"
      | "hide_hidden_games"
      | "hide_adult_games"
      | "show_store_in_state"
      | "show_elapsed_time",
    value: boolean
  ) => {
    soundEffects.playSelect();
    const updated: DiscordRpcSettings = { ...settings, [key]: value };
    setSettings(updated);
    void persistSettings(updated);
  };

  const handleAddExcludedCategory = () => {
    const trimmed = newCategory.trim();
    if (!trimmed) return;
    const exists = settings.excluded_categories.some(
      (c) => c.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) {
      setNewCategory("");
      return;
    }
    soundEffects.playSelect();
    const updated: DiscordRpcSettings = {
      ...settings,
      excluded_categories: [...settings.excluded_categories, trimmed],
    };
    setNewCategory("");
    setSettings(updated);
    void persistSettings(updated);
  };

  const handleRemoveExcludedCategory = (cat: string) => {
    soundEffects.playSelect();
    const updated: DiscordRpcSettings = {
      ...settings,
      excluded_categories: settings.excluded_categories.filter(
        (c) => c !== cat
      ),
    };
    setSettings(updated);
    void persistSettings(updated);
  };

  const handleTestConnection = async () => {
    soundEffects.playSelect();
    setTestStatus({ loading: true });
    try {
      const msg = await api.discord.testConnection(settings.client_id);
      setTestStatus({ loading: false, success: true, message: msg });
    } catch (err) {
      setTestStatus({
        loading: false,
        success: false,
        message: String(err),
      });
    }
  };

  const handleReset = () => {
    soundEffects.playSelect();
    void persistSettings({
      ...DEFAULT_DISCORD_SETTINGS,
      client_id: settings.client_id,
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 select-none">
      <ScrollArea className="flex-1" viewportClassName="p-6 space-y-6">
        {/* Header / Master Enable Card */}
        <div
          className="p-6 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-4"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <div className="flex items-start gap-4">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--accent-primary) 15%, transparent)",
                borderColor:
                  "color-mix(in srgb, var(--accent-primary) 30%, transparent)",
                color: "var(--accent-primary)",
              }}
            >
              <Gamepad2 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white">
                  {t("discord_rpc.title", {
                    defaultValue: "Discord Rich Presence",
                  })}
                </h3>
                <Badge
                  variant={settings.enabled ? "default" : "secondary"}
                  className="text-[10px] uppercase tracking-wider"
                >
                  {settings.enabled
                    ? t("common.enabled", { defaultValue: "Enabled" })
                    : t("common.disabled", { defaultValue: "Disabled" })}
                </Badge>
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-xl leading-relaxed">
                {t("discord_rpc.description", {
                  defaultValue:
                    "Automatically displays the active game, store, cover art, and elapsed session time on your Discord profile using local IPC with zero polling overhead.",
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 self-end md:self-center">
            <span className="text-xs font-semibold text-slate-300">
              {t("discord_rpc.enable_label", {
                defaultValue: "Enable Discord Rich Presence",
              })}
            </span>
            <ToggleSwitch
              checked={settings.enabled}
              onChange={(val) => handleToggle("enabled", val)}
              ariaLabel={t("discord_rpc.enable_label", {
                defaultValue: "Enable Discord Rich Presence",
              })}
            />
          </div>
        </div>

        {/* Missing Client ID Notice */}
        {settings.enabled && !hasEffectiveClientId && (
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {t("discord_rpc.missing_client_id_notice", {
                defaultValue:
                  "Enter a Discord Application ID below (or set OMNIS_DISCORD_CLIENT_ID) to broadcast your status to Discord.",
              })}
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Display Options */}
        <SettingGroup
          title={t("discord_rpc.display_group_title", {
            defaultValue: "Status Display",
          })}
          description={t("discord_rpc.display_group_desc", {
            defaultValue:
              "Customize what session details are shown on your Discord activity card.",
          })}
        >
          <SettingRow
            icon={<Store className="w-4 h-4" />}
            title={t("discord_rpc.show_store_title", {
              defaultValue: "Show Storefront / Launcher",
            })}
            description={t("discord_rpc.show_store_desc", {
              defaultValue:
                'Display the source store (e.g. "Playing via Steam on Omnis") in the status state.',
            })}
          >
            <ToggleSwitch
              checked={settings.show_store_in_state}
              disabled={!settings.enabled}
              onChange={(val) => handleToggle("show_store_in_state", val)}
              ariaLabel={t("discord_rpc.show_store_title", {
                defaultValue: "Show Storefront / Launcher",
              })}
            />
          </SettingRow>

          <SettingRow
            icon={<Clock className="w-4 h-4" />}
            title={t("discord_rpc.show_elapsed_title", {
              defaultValue: "Show Elapsed Time",
            })}
            description={t("discord_rpc.show_elapsed_desc", {
              defaultValue:
                "Display how long the current game session has been running.",
            })}
          >
            <ToggleSwitch
              checked={settings.show_elapsed_time}
              disabled={!settings.enabled}
              onChange={(val) => handleToggle("show_elapsed_time", val)}
              ariaLabel={t("discord_rpc.show_elapsed_title", {
                defaultValue: "Show Elapsed Time",
              })}
            />
          </SettingRow>
        </SettingGroup>

        {/* Privacy & Filtering */}
        <SettingGroup
          title={t("discord_rpc.privacy_group_title", {
            defaultValue: "Privacy & Sensitive Content",
          })}
          description={t("discord_rpc.privacy_group_desc", {
            defaultValue:
              "Prevent specific titles, hidden games, or categories from being shared on Discord.",
          })}
        >
          <SettingRow
            icon={<EyeOff className="w-4 h-4" />}
            title={t("discord_rpc.hide_hidden_title", {
              defaultValue: "Hide Hidden Games",
            })}
            description={t("discord_rpc.hide_hidden_desc", {
              defaultValue:
                "Do not broadcast Rich Presence when launching titles marked as hidden in your library.",
            })}
          >
            <ToggleSwitch
              checked={settings.hide_hidden_games}
              disabled={!settings.enabled}
              onChange={(val) => handleToggle("hide_hidden_games", val)}
              ariaLabel={t("discord_rpc.hide_hidden_title", {
                defaultValue: "Hide Hidden Games",
              })}
            />
          </SettingRow>

          <SettingRow
            icon={<ShieldAlert className="w-4 h-4" />}
            title={t("discord_rpc.hide_adult_title", {
              defaultValue: "Hide Adult / NSFW Games",
            })}
            description={t("discord_rpc.hide_adult_desc", {
              defaultValue:
                "Suppress titles tagged as NSFW, Adult Only, or rated Adults Only (AO).",
            })}
          >
            <ToggleSwitch
              checked={settings.hide_adult_games}
              disabled={!settings.enabled}
              onChange={(val) => handleToggle("hide_adult_games", val)}
              ariaLabel={t("discord_rpc.hide_adult_title", {
                defaultValue: "Hide Adult / NSFW Games",
              })}
            />
          </SettingRow>

          <div className="p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-white/[0.06]"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--accent-primary) 10%, transparent)",
                  color: "var(--accent-primary)",
                }}
              >
                <Tag className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  {t("discord_rpc.excluded_categories_title", {
                    defaultValue: "Excluded Categories, Genres & Tags",
                  })}
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  {t("discord_rpc.excluded_categories_desc", {
                    defaultValue:
                      "Games matching any of these categories, genres, or tags will remain private on Discord.",
                  })}
                </p>

                <div className="flex items-center gap-2 mt-3">
                  <Input
                    value={newCategory}
                    disabled={!settings.enabled}
                    onChange={(e) => setNewCategory(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddExcludedCategory();
                      }
                    }}
                    placeholder={t("discord_rpc.excluded_placeholder", {
                      defaultValue: "e.g. Private, Visual Novel, Dating Sim...",
                    })}
                    className="h-8 text-xs max-w-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!settings.enabled || !newCategory.trim()}
                    onClick={handleAddExcludedCategory}
                    className="h-8 px-3 text-xs font-semibold gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("common.add", { defaultValue: "Add" })}</span>
                  </Button>
                </div>

                {settings.excluded_categories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {settings.excluded_categories.map((cat) => (
                      <Badge
                        key={cat}
                        variant="secondary"
                        className="pl-2.5 pr-1.5 py-1 text-[11px] flex items-center gap-1.5"
                      >
                        <span>{cat}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveExcludedCategory(cat)}
                          aria-label={`Remove ${cat}`}
                          className="rounded-full p-0.5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </SettingGroup>

        {/* Discord Application ID */}
        <SettingGroup
          title={t("discord_rpc.app_group_title", {
            defaultValue: "Discord Application Configuration",
          })}
          description={t("discord_rpc.app_group_desc", {
            defaultValue:
              "Connect Omnis to your Discord Application ID for local IPC communication.",
          })}
        >
          <div className="p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-white/[0.06]"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--accent-primary) 10%, transparent)",
                    color: "var(--accent-primary)",
                  }}
                >
                  <Key className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-100">
                    {t("discord_rpc.client_id_title", {
                      defaultValue: "Discord Application ID",
                    })}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    {t("discord_rpc.client_id_desc", {
                      defaultValue:
                        "17-22 digit Application ID from the Discord Developer Portal.",
                    })}{" "}
                    <button
                      type="button"
                      onClick={() =>
                        openExternalUrl(
                          "https://discord.com/developers/applications"
                        )
                      }
                      className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      <span>Discord Developer Portal</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Input
                  value={settings.client_id ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSettings((prev) => ({
                      ...prev,
                      client_id: val.trim() ? val : null,
                    }));
                  }}
                  placeholder="Default: Omnis (1578696994665275464)"
                  className="h-8 w-56 text-xs font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testStatus.loading}
                  onClick={handleTestConnection}
                  className="h-8 px-3 text-xs font-semibold gap-1.5"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      testStatus.loading ? "animate-spin" : ""
                    }`}
                  />
                  <span>
                    {t("discord_rpc.test_connection", {
                      defaultValue: "Test IPC",
                    })}
                  </span>
                </Button>
              </div>
            </div>

            {testStatus.message && (
              <div
                className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                  testStatus.success
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                }`}
              >
                {testStatus.success ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{testStatus.message}</span>
              </div>
            )}
          </div>
        </SettingGroup>
      </ScrollArea>

      {/* Footer Actions */}
      <div
        className="flex items-center justify-between px-6 py-4 border-t bg-black/40 shrink-0"
        style={{ borderColor: "var(--border-color)" }}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleReset}
          className="px-2"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>
            {t("general_settings.reset_defaults", {
              defaultValue: "Reset Defaults",
            })}
          </span>
        </Button>

        <div className="flex items-center gap-3">
          {savedSuccess && (
            <span
              className="flex items-center gap-1.5 text-xs font-bold animate-in fade-in duration-200"
              style={{ color: "var(--accent-primary)" }}
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {t("general_settings.saved", { defaultValue: "Saved" })}
              </span>
            </span>
          )}

          <Button
            type="button"
            disabled={isSaving}
            onClick={() => {
              soundEffects.playSelect();
              void persistSettings(settings);
            }}
            className="px-6 font-bold shadow-md"
            style={{
              boxShadow: "0 4px 14px var(--accent-glow)",
            }}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{t("common.save", { defaultValue: "Save" })}</span>
          </Button>

          {onClose && (
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="px-5 font-bold"
            >
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default DiscordRpcSettingsTab;
