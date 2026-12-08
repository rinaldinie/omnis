import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { I18nProvider } from "@/i18n";
import { SaveBackupSettingsTab } from "./SaveBackupSettingsTab";
import { GameSaveBackupCard } from "../views/details/GameSaveBackupCard";
import type { GameDto } from "../../types";

const mockGetStatus = vi.fn();
const mockSaveSettings = vi.fn();
const mockUpdateManifest = vi.fn();
const mockPreviewLibraryBackup = vi.fn();
const mockBackupLibrary = vi.fn();
const mockListGameBackups = vi.fn();
const mockPreviewGameBackup = vi.fn();
const mockBackupGame = vi.fn();
const mockPreviewGameRestore = vi.fn();
const mockRestoreGame = vi.fn();

vi.mock("../../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api")>();
  return {
    ...actual,
    listenTauri: vi.fn().mockResolvedValue(() => {}),
    api: {
      ...actual.api,
      saveBackup: {
        ...actual.api.saveBackup,
        getStatus: (...args: unknown[]) => mockGetStatus(...args),
        saveSettings: (...args: unknown[]) => mockSaveSettings(...args),
        updateManifest: (...args: unknown[]) => mockUpdateManifest(...args),
        previewLibraryBackup: (...args: unknown[]) => mockPreviewLibraryBackup(...args),
        backupLibrary: (...args: unknown[]) => mockBackupLibrary(...args),
        listGameBackups: (...args: unknown[]) => mockListGameBackups(...args),
        previewGameBackup: (...args: unknown[]) => mockPreviewGameBackup(...args),
        backupGame: (...args: unknown[]) => mockBackupGame(...args),
        previewGameRestore: (...args: unknown[]) => mockPreviewGameRestore(...args),
        restoreGame: (...args: unknown[]) => mockRestoreGame(...args),
      },
    },
  };
});

const baseStatus = {
  plugin_id: "save_backup",
  plugin_name: "Save Backup (Ludusavi)",
  enabled: true,
  effective_backup_dir: "C:/Omnis/save_backups",
  manifest_ready: true,
  manifest_game_count: 14500,
  manifest_last_updated: "2026-12-06T08:00:00Z",
  manifest_last_checked: "2026-12-06T08:00:00Z",
  settings: {
    enabled: true,
    backup_dir: null,
    auto_backup_on_exit: false,
    skip_downgrade: true,
    format: "zip" as const,
    retention_full: 3,
    retention_diff: 0,
    only_constructive: true,
    auto_update_manifest: true,
  },
};

const sampleGame: GameDto = {
  id: "game-uuid-1",
  external_id: "12345",
  title: "Hollow Knight",
  library: "steam",
  is_installed: true,
  playtime_seconds: 3600,
  playtime_formatted: "1h 0m",
  critic_score: 90,
  release_date: "2017-02-24",
  description: null,
  cover_image: null,
  background_image: null,
  icon_image: null,
  genres: [],
  developers: [],
  publishers: [],
  series: null,
  completion_status: null,
  user_notes: null,
  custom_links: [],
};

describe("SaveBackupSettingsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    mockGetStatus.mockResolvedValue(baseStatus);
    mockSaveSettings.mockImplementation(async (next) => ({
      ...baseStatus,
      enabled: next.enabled,
      settings: next,
    }));
    mockPreviewLibraryBackup.mockResolvedValue({
      is_preview: true,
      total_library_games: 20,
      matched_manifest_games: 15,
      games_with_saves: 1,
      games_changed: 1,
      games_failed: 0,
      total_bytes: 2048,
      games: [
        {
          game_id: "game-uuid-1",
          game_title: "Hollow Knight",
          manifest_title: "Hollow Knight",
          is_preview: true,
          matched: true,
          has_saves: true,
          change: "new",
          total_bytes: 2048,
          file_count: 1,
          registry_count: 0,
          failed_count: 0,
          files: [
            {
              path: "C:/Users/Test/AppData/LocalLow/Team Cherry/Hollow Knight/user1.dat",
              bytes: 2048,
              change: "new",
              failed: false,
              ignored: false,
            },
          ],
          registry: [],
        },
      ],
    });
  });

  it("loads plugin status and toggles enable/disable + auto-backup on exit", async () => {
    render(
      <I18nProvider initialLocale="en">
        <SaveBackupSettingsTab />
      </I18nProvider>
    );

    await waitFor(() => expect(mockGetStatus).toHaveBeenCalledTimes(1));

    const autoSwitch = screen.getByRole("switch", {
      name: "Auto-backup saves on game exit",
    });
    expect(autoSwitch.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(autoSwitch);

    await waitFor(() =>
      expect(mockSaveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ auto_backup_on_exit: true })
      )
    );

    const masterSwitch = screen.getByRole("switch", {
      name: "Enable Save Backup plugin",
    });
    fireEvent.click(masterSwitch);

    await waitFor(() =>
      expect(mockSaveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false })
      )
    );
  });

  it("previews library saves and displays detected games", async () => {
    render(
      <I18nProvider initialLocale="en">
        <SaveBackupSettingsTab />
      </I18nProvider>
    );

    await waitFor(() => expect(mockGetStatus).toHaveBeenCalled());
    fireEvent.click(screen.getByText("Scan Library (Preview)"));

    await waitFor(() => expect(screen.getByText("Hollow Knight")).toBeTruthy());
    expect(screen.getByText("Back up (1)")).toBeTruthy();
  });
});

describe("GameSaveBackupCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetStatus.mockResolvedValue(baseStatus);
    mockListGameBackups.mockResolvedValue({
      game_id: sampleGame.id,
      game_title: sampleGame.title,
      manifest_title: sampleGame.title,
      backup_path: "C:/Omnis/save_backups/Hollow Knight",
      backups: [
        {
          name: "backup-20261206T090000Z.zip",
          created_at: "2026-12-06T09:00:00Z",
          os: "windows",
          comment: null,
          locked: false,
        },
      ],
    });
    mockPreviewGameRestore.mockResolvedValue({
      game_id: sampleGame.id,
      game_title: sampleGame.title,
      manifest_title: sampleGame.title,
      is_preview: true,
      matched: true,
      has_saves: true,
      change: "different",
      total_bytes: 1024,
      file_count: 1,
      registry_count: 0,
      failed_count: 0,
      files: [],
      registry: [],
    });
    mockRestoreGame.mockResolvedValue({
      game_id: sampleGame.id,
      game_title: sampleGame.title,
      manifest_title: sampleGame.title,
      is_preview: false,
      matched: true,
      has_saves: true,
      change: "different",
      total_bytes: 1024,
      file_count: 1,
      registry_count: 0,
      failed_count: 0,
      files: [],
      registry: [],
    });
  });

  it("hides itself completely when save backup plugin is disabled", async () => {
    mockGetStatus.mockResolvedValue({
      ...baseStatus,
      enabled: false,
      settings: { ...baseStatus.settings, enabled: false },
    });

    const { container } = render(
      <I18nProvider initialLocale="en">
        <GameSaveBackupCard game={sampleGame} />
      </I18nProvider>
    );

    await waitFor(() => expect(mockGetStatus).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });

  it("lists snapshots and confirms restore before overwriting live saves", async () => {
    render(
      <I18nProvider initialLocale="en">
        <GameSaveBackupCard game={sampleGame} />
      </I18nProvider>
    );

    await waitFor(() =>
      expect(screen.getByText("Save Backups (Ludusavi)")).toBeTruthy()
    );
    await waitFor(() =>
      expect(screen.getByText("Restore")).toBeTruthy()
    );

    fireEvent.click(screen.getByText("Restore"));
    await waitFor(() =>
      expect(screen.getByText("Confirm Save Restore")).toBeTruthy()
    );

    fireEvent.click(screen.getByText("Restore Saves"));
    await waitFor(() =>
      expect(mockRestoreGame).toHaveBeenCalledWith(
        sampleGame.id,
        "backup-20261206T090000Z.zip"
      )
    );
  });
});
