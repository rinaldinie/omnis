import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import DailyActivityBreakdown from "./DailyActivityBreakdown";
import { I18nProvider } from "../../i18n";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DayActivityDto } from "../../types";

vi.mock("../../utils/soundEffects", () => ({
  default: {
    playSelect: vi.fn(),
    playNav: vi.fn(),
    playUnlock: vi.fn(),
  },
}));

const sampleActivity: DayActivityDto[] = [
  {
    date: "2026-03-05",
    count_sessions: 1,
    duration_seconds: 1800, // 30m
    sessions: [
      {
        id: "s1",
        game_id: "g1",
        game_title: "Hollow Knight",
        library_id: "steam",
        started_at: "2026-03-05T18:00:00Z",
        ended_at: "2026-03-05T18:30:00Z",
        duration_seconds: 1800,
      },
    ],
  },
  {
    date: "2026-05-10",
    count_sessions: 2,
    duration_seconds: 5400, // 1h 30m
    sessions: [
      {
        id: "s2",
        game_id: "g2",
        game_title: "Cyberpunk 2077",
        library_id: "gog",
        started_at: "2026-05-10T14:00:00Z",
        ended_at: "2026-05-10T15:00:00Z",
        duration_seconds: 3600,
      },
      {
        id: "s3",
        game_id: "g3",
        game_title: "Balatro",
        library_id: "steam",
        started_at: "2026-05-10T20:00:00Z",
        ended_at: "2026-05-10T20:30:00Z",
        duration_seconds: 1800,
      },
    ],
  },
  {
    date: "2026-05-18",
    count_sessions: 1,
    duration_seconds: 7200, // 2h
    sessions: [
      {
        id: "s4",
        game_id: "g2",
        game_title: "Cyberpunk 2077",
        library_id: "gog",
        started_at: "2026-05-18T19:00:00Z",
        ended_at: "2026-05-18T21:00:00Z",
        duration_seconds: 7200,
      },
    ],
  },
];

function renderWithProviders(ui: React.ReactElement) {
  localStorage.setItem("omnis-locale", "en");
  return render(
    <I18nProvider>
      <TooltipProvider>{ui}</TooltipProvider>
    </I18nProvider>
  );
}

describe("DailyActivityBreakdown", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("renders the daily bar chart for the latest active month and shows all calendar days", () => {
    renderWithProviders(
      <DailyActivityBreakdown activityData={sampleActivity} year={2026} />
    );

    expect(screen.getByText("Daily Activity — 2026")).toBeTruthy();
    // Latest active month is May (31 days)
    expect(screen.getByText("2 active days")).toBeTruthy();
    expect(screen.getByText("3h 30m")).toBeTruthy();

    // Every day of May (1..31) should be rendered as a clickable bar button
    const dayButtons = screen.getAllByRole("button", { pressed: false });
    expect(dayButtons.length).toBe(31);
  });

  it("shows session details when clicking a day bar in chart view and invokes onSelectGame", () => {
    const onSelectGame = vi.fn();
    renderWithProviders(
      <DailyActivityBreakdown
        activityData={sampleActivity}
        year={2026}
        onSelectGame={onSelectGame}
      />
    );

    // Click day 10 (May 10, 2026 has Cyberpunk 2077 and Balatro)
    const day10Btn = screen.getByRole("button", { name: /May 10.*1h 30m/i });
    fireEvent.click(day10Btn);

    expect(screen.getByText("Cyberpunk 2077")).toBeTruthy();
    expect(screen.getByText("Balatro")).toBeTruthy();

    const openButtons = screen.getAllByRole("button", { name: /Open in library/i });
    fireEvent.click(openButtons[0]);
    expect(onSelectGame).toHaveBeenCalledWith("g2");
  });

  it("allows navigating between months in chart view", () => {
    renderWithProviders(
      <DailyActivityBreakdown activityData={sampleActivity} year={2026} />
    );

    // May -> April (0 active days) -> March (1 active day: Hollow Knight)
    const prevBtn = screen.getByRole("button", { name: "Previous month" });
    fireEvent.click(prevBtn); // April
    expect(screen.getByText("0 active days")).toBeTruthy();
    expect(screen.getByText("No activity logged in this period")).toBeTruthy();

    fireEvent.click(prevBtn); // March
    expect(screen.getByText("1 active days")).toBeTruthy();

    const day5Btn = screen.getByRole("button", { name: /Mar 5.*30m/i });
    fireEvent.click(day5Btn);
    expect(screen.getByText("Hollow Knight")).toBeTruthy();
  });

  it("switches to list view, shows all active days, and expands a day row to show sessions", () => {
    renderWithProviders(
      <DailyActivityBreakdown activityData={sampleActivity} year={2026} />
    );

    const listTab = screen.getByRole("tab", { name: "List" });
    fireEvent.click(listTab);

    // Full year list shows all 3 active dates
    expect(screen.getByText("2026-05-18")).toBeTruthy();
    expect(screen.getByText("2026-05-10")).toBeTruthy();
    expect(screen.getByText("2026-03-05")).toBeTruthy();

    // Expand the 2026-05-10 row
    const expandButtons = screen.getAllByRole("button", { name: "Show day sessions" });
    expect(expandButtons.length).toBe(3);
    fireEvent.click(expandButtons[1]); // second row is 2026-05-10 (newest first)

    // Session cards should now be visible with store badges
    expect(screen.getByText("gog")).toBeTruthy();
    expect(screen.getByText("steam")).toBeTruthy();
  });

  it("handles empty activity gracefully", () => {
    renderWithProviders(
      <DailyActivityBreakdown activityData={[]} year={2026} />
    );

    expect(screen.getByText("0 active days")).toBeTruthy();
    expect(screen.getByText("No activity logged in this period")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "List" }));
    expect(screen.getByText("No activity logged in this period")).toBeTruthy();
  });
});
