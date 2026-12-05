import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { I18nProvider } from "@/i18n";
import { DiscordRpcSettingsTab } from "./DiscordRpcSettingsTab";

const mockGetSettings = vi.fn();
const mockSaveSettings = vi.fn();
const mockTestConnection = vi.fn();

vi.mock("../../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      discord: {
        getSettings: (...args: unknown[]) => mockGetSettings(...args),
        saveSettings: (...args: unknown[]) => mockSaveSettings(...args),
        testConnection: (...args: unknown[]) => mockTestConnection(...args),
      },
    },
  };
});

describe("DiscordRpcSettingsTab", () => {
  const baseResponse = {
    enabled: true,
    client_id: "123456789012345678",
    hide_hidden_games: true,
    hide_adult_games: true,
    excluded_categories: ["Private"],
    show_store_in_state: true,
    show_elapsed_time: true,
    has_effective_client_id: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    mockGetSettings.mockResolvedValue(baseResponse);
    mockSaveSettings.mockImplementation(async (next) => ({
      ...next,
      has_effective_client_id: Boolean(next.client_id),
    }));
    mockTestConnection.mockResolvedValue("Connessione Discord IPC riuscita");
  });

  it("loads settings and allows toggling Discord Rich Presence on and off", async () => {
    render(
      <I18nProvider initialLocale="en">
        <DiscordRpcSettingsTab />
      </I18nProvider>
    );

    await waitFor(() => expect(mockGetSettings).toHaveBeenCalledTimes(1));

    const masterSwitch = screen.getByRole("switch", {
      name: "Enable Discord Rich Presence",
    });
    expect(masterSwitch.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(masterSwitch);

    await waitFor(() =>
      expect(mockSaveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false })
      )
    );
  });

  it("supports adding and removing excluded categories", async () => {
    render(
      <I18nProvider initialLocale="en">
        <DiscordRpcSettingsTab />
      </I18nProvider>
    );

    await waitFor(() => expect(screen.getByText("Private")).toBeTruthy());

    const input = screen.getByPlaceholderText(
      "e.g. Private, Visual Novel, Dating Sim..."
    );
    fireEvent.change(input, { target: { value: "Visual Novel" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(mockSaveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          excluded_categories: ["Private", "Visual Novel"],
        })
      )
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove Private" }));

    await waitFor(() =>
      expect(mockSaveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          excluded_categories: ["Visual Novel"],
        })
      )
    );
  });
});
