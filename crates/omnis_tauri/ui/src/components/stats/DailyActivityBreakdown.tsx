import React, { useEffect, useMemo, useState } from "react";
import { DayActivityDto } from "../../types";
import { useTranslation } from "../../i18n";
import {
  BarChart3,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  List,
  X,
} from "lucide-react";
import soundEffects from "../../utils/soundEffects";
import { Card } from "../ui/card";
import { Button } from "@/components/ui/button";
import { ActionTooltip } from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import DaySessionCards, {
  formatActivityDuration,
  formatCalendarDate,
  getIntlLocale,
} from "./DaySessionCards";

type ViewMode = "chart" | "list";
type SortOrder = "date_desc" | "date_asc" | "duration_desc";

interface DailyActivityBreakdownProps {
  activityData: DayActivityDto[];
  year: number;
  onSelectGame?: (gameId: string) => void;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function buildDateStr(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function getDefaultMonth(activityData: DayActivityDto[], year: number): number {
  const activeDates = activityData
    .filter((d) => d.duration_seconds > 0)
    .map((d) => d.date)
    .sort();
  if (activeDates.length > 0) {
    const latest = activeDates[activeDates.length - 1];
    const m = Number(latest.slice(5, 7)) - 1;
    if (m >= 0 && m <= 11) return m;
  }
  const now = new Date();
  if (now.getUTCFullYear() === year) {
    return now.getUTCMonth();
  }
  return 0;
}

export default function DailyActivityBreakdown({
  activityData,
  year,
  onSelectGame,
}: DailyActivityBreakdownProps) {
  const { t, locale } = useTranslation();
  const localeStr = getIntlLocale(locale);

  const [viewMode, setViewMode] = useState<ViewMode>("chart");
  const [selectedMonth, setSelectedMonth] = useState<number>(() =>
    getDefaultMonth(activityData, year)
  );
  const [listPeriod, setListPeriod] = useState<string>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("date_desc");
  const [showEmptyDays, setShowEmptyDays] = useState<boolean>(false);
  const [selectedChartDate, setSelectedChartDate] = useState<string | null>(null);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});

  // Reset month & selections when year changes
  useEffect(() => {
    setSelectedMonth(getDefaultMonth(activityData, year));
    setListPeriod("all");
    setSelectedChartDate(null);
    setExpandedDates({});
  }, [year, activityData]);

  // Index activity by YYYY-MM-DD
  const activityMap = useMemo(() => {
    const map = new Map<string, DayActivityDto>();
    for (const item of activityData) {
      map.set(item.date, item);
    }
    return map;
  }, [activityData]);

  // Monthly totals for the dropdown labels
  const monthTotals = useMemo(() => {
    const totals = Array(12).fill(0) as number[];
    for (const item of activityData) {
      if (item.duration_seconds <= 0) continue;
      const m = Number(item.date.slice(5, 7)) - 1;
      if (m >= 0 && m < 12) {
        totals[m] += item.duration_seconds;
      }
    }
    return totals;
  }, [activityData]);

  const monthNames = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) =>
        new Date(Date.UTC(year, idx, 1)).toLocaleDateString(localeStr, {
          month: "long",
          timeZone: "UTC",
        })
      ),
    [year, localeStr]
  );

  // All calendar days for the selected chart month (1..daysInMonth)
  const chartMonthDays = useMemo(() => {
    const count = getDaysInMonth(year, selectedMonth);
    const days: Array<{
      day: number;
      dateStr: string;
      activity: DayActivityDto | null;
      durationSeconds: number;
      sessionCount: number;
    }> = [];
    for (let d = 1; d <= count; d++) {
      const dateStr = buildDateStr(year, selectedMonth, d);
      const act = activityMap.get(dateStr) || null;
      days.push({
        day: d,
        dateStr,
        activity: act,
        durationSeconds: act?.duration_seconds ?? 0,
        sessionCount: act?.count_sessions ?? 0,
      });
    }
    return days;
  }, [year, selectedMonth, activityMap]);

  const chartMaxDuration = useMemo(
    () => Math.max(...chartMonthDays.map((d) => d.durationSeconds), 0),
    [chartMonthDays]
  );

  // Rows for the List view
  const listRows = useMemo(() => {
    let rows: Array<{
      dateStr: string;
      durationSeconds: number;
      sessionCount: number;
      activity: DayActivityDto | null;
      uniqueGames: Array<{ title: string; duration: number }>;
    }> = [];

    const buildRow = (dateStr: string, act: DayActivityDto | null) => {
      const gameMap = new Map<string, number>();
      if (act?.sessions) {
        for (const s of act.sessions) {
          gameMap.set(
            s.game_title,
            (gameMap.get(s.game_title) ?? 0) + s.duration_seconds
          );
        }
      }
      const uniqueGames = Array.from(gameMap.entries())
        .map(([title, duration]) => ({ title, duration }))
        .sort((a, b) => b.duration - a.duration);

      return {
        dateStr,
        durationSeconds: act?.duration_seconds ?? 0,
        sessionCount: act?.count_sessions ?? 0,
        activity: act,
        uniqueGames,
      };
    };

    if (listPeriod === "all") {
      rows = activityData
        .filter((d) => d.duration_seconds > 0)
        .map((d) => buildRow(d.date, d));
    } else {
      const monthIdx = Number(listPeriod);
      const count = getDaysInMonth(year, monthIdx);
      for (let d = 1; d <= count; d++) {
        const dateStr = buildDateStr(year, monthIdx, d);
        const act = activityMap.get(dateStr) || null;
        if (showEmptyDays || (act && act.duration_seconds > 0)) {
          rows.push(buildRow(dateStr, act));
        }
      }
    }

    rows.sort((a, b) => {
      if (sortOrder === "date_desc") return b.dateStr.localeCompare(a.dateStr);
      if (sortOrder === "date_asc") return a.dateStr.localeCompare(b.dateStr);
      return (
        b.durationSeconds - a.durationSeconds ||
        b.dateStr.localeCompare(a.dateStr)
      );
    });

    return rows;
  }, [activityData, activityMap, listPeriod, showEmptyDays, sortOrder, year]);

  const listMaxDuration = useMemo(
    () => Math.max(...listRows.map((r) => r.durationSeconds), 0),
    [listRows]
  );

  // Summary stats for the currently visible period
  const periodSummary = useMemo(() => {
    const source =
      viewMode === "chart"
        ? chartMonthDays.filter((d) => d.durationSeconds > 0)
        : listRows.filter((r) => r.durationSeconds > 0);
    const totalSeconds = source.reduce((acc, d) => acc + d.durationSeconds, 0);
    const activeDays = source.length;
    const totalSessions = source.reduce((acc, d) => acc + d.sessionCount, 0);
    const avgSeconds =
      activeDays > 0 ? Math.round(totalSeconds / activeDays) : 0;
    return { totalSeconds, activeDays, totalSessions, avgSeconds };
  }, [viewMode, chartMonthDays, listRows]);

  const selectedChartDay = selectedChartDate
    ? chartMonthDays.find((d) => d.dateStr === selectedChartDate) || null
    : null;

  const handleStepMonth = (delta: number) => {
    const next = selectedMonth + delta;
    if (next < 0 || next > 11) return;
    soundEffects.playSelect();
    setSelectedMonth(next);
    setSelectedChartDate(null);
  };

  const toggleExpandDate = (dateStr: string) => {
    soundEffects.playSelect();
    setExpandedDates((prev) => ({ ...prev, [dateStr]: !prev[dateStr] }));
  };

  return (
    <Card
      className="flex flex-col gap-4 p-5 transition-colors duration-300 shadow-none"
      style={{
        backgroundColor: "var(--bg-card)",
        borderColor: "var(--border-color)",
      }}
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <CalendarDays
            className="w-4 h-4 shrink-0"
            style={{ color: "var(--accent-primary, #6366f1)" }}
          />
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
            {t("statistics.daily_activity_title", { year })}
          </span>
          <span
            className="text-xs font-medium px-2 py-0.5 rounded-full border transition-colors"
            style={{
              backgroundColor:
                "color-mix(in srgb, var(--accent-primary, #6366f1) 15%, transparent)",
              borderColor:
                "color-mix(in srgb, var(--accent-primary, #6366f1) 30%, transparent)",
              color: "var(--accent-primary, #6366f1)",
            }}
          >
            {t("statistics.active_days", { count: periodSummary.activeDays })}
          </span>
        </div>

        {/* Controls: View Mode + Month/Sort Selectors */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Segmented View Toggle */}
          <div
            className="inline-flex items-center p-0.5 rounded-xl border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-color)",
            }}
            role="tablist"
            aria-label={t("statistics.daily_activity_title", { year })}
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "chart"}
              onClick={() => {
                soundEffects.playSelect();
                setViewMode("chart");
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "chart"
                  ? "text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
              style={
                viewMode === "chart"
                  ? { backgroundColor: "var(--accent-primary, #6366f1)" }
                  : undefined
              }
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>{t("statistics.daily_view_chart")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              onClick={() => {
                soundEffects.playSelect();
                setViewMode("list");
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "list"
                  ? "text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
              style={
                viewMode === "list"
                  ? { backgroundColor: "var(--accent-primary, #6366f1)" }
                  : undefined
              }
            >
              <List className="w-3.5 h-3.5" />
              <span>{t("statistics.daily_view_list")}</span>
            </button>
          </div>

          {viewMode === "chart" ? (
            <div className="flex items-center gap-1">
              <ActionTooltip label={t("statistics.prev_month")}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={selectedMonth === 0}
                  onClick={() => handleStepMonth(-1)}
                  className="h-[32px] w-[32px] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-color)",
                  }}
                  aria-label={t("statistics.prev_month")}
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
              </ActionTooltip>

              <Select
                value={String(selectedMonth)}
                onValueChange={(val) => {
                  soundEffects.playSelect();
                  setSelectedMonth(Number(val));
                  setSelectedChartDate(null);
                }}
              >
                <SelectTrigger
                  aria-label={t("statistics.select_month")}
                  className="h-[32px] w-auto min-w-[140px] gap-2 px-3 rounded-xl text-xs font-semibold capitalize"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-primary)",
                  }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {monthNames.map((name, idx) => (
                    <SelectItem
                      key={idx}
                      value={String(idx)}
                      className="capitalize"
                    >
                      {name}
                      {monthTotals[idx] > 0
                        ? ` (${formatActivityDuration(monthTotals[idx])})`
                        : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <ActionTooltip label={t("statistics.next_month")}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={selectedMonth === 11}
                  onClick={() => handleStepMonth(1)}
                  className="h-[32px] w-[32px] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-color)",
                  }}
                  aria-label={t("statistics.next_month")}
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </ActionTooltip>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {/* Period filter for List view */}
              <Select
                value={listPeriod}
                onValueChange={(val) => {
                  soundEffects.playSelect();
                  setListPeriod(val);
                  if (val === "all") {
                    setShowEmptyDays(false);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t("statistics.select_month")}
                  className="h-[32px] w-auto min-w-[140px] gap-2 px-3 rounded-xl text-xs font-semibold capitalize"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-primary)",
                  }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t("statistics.all_months")}
                  </SelectItem>
                  {monthNames.map((name, idx) => (
                    <SelectItem
                      key={idx}
                      value={String(idx)}
                      className="capitalize"
                    >
                      {name}
                      {monthTotals[idx] > 0
                        ? ` (${formatActivityDuration(monthTotals[idx])})`
                        : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Sort order */}
              <Select
                value={sortOrder}
                onValueChange={(val) => {
                  soundEffects.playSelect();
                  setSortOrder(val as SortOrder);
                }}
              >
                <SelectTrigger
                  aria-label={t("console_ui.sort_by")}
                  className="h-[32px] w-auto min-w-[130px] gap-2 px-3 rounded-xl text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-primary)",
                  }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="date_desc">
                    {t("statistics.sort_date_desc")}
                  </SelectItem>
                  <SelectItem value="date_asc">
                    {t("statistics.sort_date_asc")}
                  </SelectItem>
                  <SelectItem value="duration_desc">
                    {t("statistics.sort_duration_desc")}
                  </SelectItem>
                </SelectContent>
              </Select>

              {listPeriod !== "all" && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer select-none px-1">
                  <input
                    type="checkbox"
                    checked={showEmptyDays}
                    onChange={(e) => {
                      soundEffects.playSelect();
                      setShowEmptyDays(e.target.checked);
                    }}
                    className="rounded accent-[var(--accent-primary)] cursor-pointer"
                  />
                  <span>{t("statistics.show_empty_days")}</span>
                </label>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div
          className="px-3 py-2 rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-color)",
          }}
        >
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
            {t("statistics.month_total")}
          </span>
          <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
            {formatActivityDuration(periodSummary.totalSeconds)}
          </span>
        </div>
        <div
          className="px-3 py-2 rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-color)",
          }}
        >
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
            {t("statistics.daily_average")}
          </span>
          <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
            {formatActivityDuration(periodSummary.avgSeconds)}
          </span>
        </div>
        <div
          className="px-3 py-2 rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-color)",
          }}
        >
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
            {t("console_ui.stats_sessions")}
          </span>
          <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
            {periodSummary.totalSessions}
          </span>
        </div>
      </div>

      {/* CHART VIEW: Every day of the selected month (1..31) */}
      {viewMode === "chart" ? (
        <div className="space-y-3">
          <div className="overflow-x-auto pb-1 custom-scrollbar">
            <div className="min-w-[600px] flex items-end gap-1 h-40 pt-6 px-1">
              {chartMonthDays.map((item) => {
                const pct =
                  chartMaxDuration > 0 && item.durationSeconds > 0
                    ? Math.max((item.durationSeconds / chartMaxDuration) * 100, 6)
                    : 0;
                const isSelected = selectedChartDate === item.dateStr;
                const isPeak =
                  chartMaxDuration > 0 &&
                  item.durationSeconds === chartMaxDuration;
                const formattedDate = formatCalendarDate(
                  item.dateStr,
                  localeStr,
                  {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  }
                );

                return (
                  <button
                    key={item.dateStr}
                    type="button"
                    onClick={() => {
                      soundEffects.playSelect();
                      setSelectedChartDate(isSelected ? null : item.dateStr);
                    }}
                    title={`${formattedDate}: ${
                      item.durationSeconds > 0
                        ? `${formatActivityDuration(item.durationSeconds)} (${item.sessionCount} ${t(
                            item.sessionCount === 1
                              ? "statistics.session"
                              : "statistics.sessions"
                          )})`
                        : t("statistics.no_sessions")
                    }`}
                    aria-label={`${formattedDate} - ${formatActivityDuration(
                      item.durationSeconds
                    )}`}
                    aria-pressed={isSelected}
                    className={`flex-1 h-full flex flex-col items-center justify-end gap-1 group cursor-pointer rounded-md px-0.5 py-0.5 transition-colors ${
                      isSelected
                        ? "ring-1 ring-[var(--accent-primary)]"
                        : "hover:bg-white/[0.04]"
                    }`}
                    style={
                      isSelected
                        ? {
                            backgroundColor:
                              "color-mix(in srgb, var(--accent-primary, #6366f1) 12%, transparent)",
                          }
                        : undefined
                    }
                  >
                    {/* Duration label on peak or selected bar */}
                    <span className="text-[9px] font-mono text-[var(--text-muted)] h-3 leading-none whitespace-nowrap">
                      {item.durationSeconds > 0 && (isSelected || isPeak)
                        ? formatActivityDuration(item.durationSeconds)
                        : ""}
                    </span>

                    {/* Bar track */}
                    <div className="w-full flex-1 flex items-end justify-center">
                      {item.durationSeconds > 0 ? (
                        <div
                          className="w-full max-w-[18px] rounded-t-md transition-all duration-200 group-hover:brightness-110"
                          style={{
                            height: `${pct}%`,
                            backgroundColor:
                              isSelected || isPeak
                                ? "var(--accent-primary, #6366f1)"
                                : "color-mix(in srgb, var(--accent-primary, #6366f1) 65%, transparent)",
                          }}
                        />
                      ) : (
                        <div
                          className="w-full max-w-[18px] h-[3px] rounded-full opacity-40"
                          style={{ backgroundColor: "var(--border-color)" }}
                        />
                      )}
                    </div>

                    {/* Day number */}
                    <span
                      className={`text-[10px] tabular-nums leading-none ${
                        isSelected
                          ? "font-bold text-[var(--accent-primary)]"
                          : item.durationSeconds > 0
                          ? "font-semibold text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] opacity-60"
                      }`}
                    >
                      {item.day}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Details Panel in Chart Mode */}
          {selectedChartDay ? (
            <div
              className="p-4 rounded-xl border animate-in fade-in slide-in-from-top-2 duration-200"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-color)",
              }}
            >
              <div
                className="flex items-center justify-between gap-3 pb-3 border-b"
                style={{ borderColor: "var(--border-color)" }}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--accent-primary, #6366f1) 15%, transparent)",
                      color: "var(--accent-primary, #6366f1)",
                    }}
                  >
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)] capitalize">
                      {t("statistics.day_details_title", {
                        date: formatCalendarDate(
                          selectedChartDay.dateStr,
                          localeStr,
                          {
                            weekday: "long",
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          }
                        ),
                      })}
                    </h3>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {selectedChartDay.sessionCount > 0
                        ? t("statistics.day_sessions_count", {
                            count: selectedChartDay.sessionCount,
                          })
                        : t("statistics.no_sessions")}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className="text-xs font-semibold px-2.5 py-1 rounded-full border"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--accent-primary, #6366f1) 15%, transparent)",
                      borderColor:
                        "color-mix(in srgb, var(--accent-primary, #6366f1) 30%, transparent)",
                      color: "var(--accent-primary, #6366f1)",
                    }}
                  >
                    {formatActivityDuration(selectedChartDay.durationSeconds)}
                  </span>
                  <ActionTooltip label={t("statistics.close_details")}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => {
                        soundEffects.playSelect();
                        setSelectedChartDate(null);
                      }}
                      className="h-7 w-7 p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card)]"
                      aria-label={t("statistics.close_details")}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </div>
              </div>

              {selectedChartDay.activity?.sessions &&
              selectedChartDay.activity.sessions.length > 0 ? (
                <div className="mt-3">
                  <DaySessionCards
                    sessions={selectedChartDay.activity.sessions}
                    onSelectGame={onSelectGame}
                  />
                </div>
              ) : (
                <p className="mt-3 text-xs text-[var(--text-muted)]">
                  {t("statistics.no_sessions")}
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)] text-center">
              {periodSummary.activeDays > 0
                ? t("statistics.select_day_hint")
                : t("statistics.no_activity_in_period")}
            </p>
          )}
        </div>
      ) : (
        /* LIST VIEW: Day-by-day expandable log */
        <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1 custom-scrollbar">
          {listRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {t("statistics.no_activity_in_period")}
            </div>
          ) : (
            listRows.map((row) => {
              const isExpanded = !!expandedDates[row.dateStr];
              const hasSessions =
                !!row.activity?.sessions && row.activity.sessions.length > 0;
              const barPct =
                listMaxDuration > 0 && row.durationSeconds > 0
                  ? Math.max((row.durationSeconds / listMaxDuration) * 100, 4)
                  : 0;

              return (
                <div
                  key={row.dateStr}
                  className="rounded-xl border transition-colors"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: isExpanded
                      ? "color-mix(in srgb, var(--accent-primary, #6366f1) 45%, var(--border-color))"
                      : "var(--border-color)",
                  }}
                >
                  <button
                    type="button"
                    disabled={!hasSessions}
                    onClick={() => hasSessions && toggleExpandDate(row.dateStr)}
                    aria-expanded={hasSessions ? isExpanded : undefined}
                    aria-label={
                      hasSessions
                        ? isExpanded
                          ? t("statistics.collapse_day")
                          : t("statistics.expand_day")
                        : undefined
                    }
                    className={`w-full px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-left ${
                      hasSessions ? "cursor-pointer" : "cursor-default opacity-65"
                    }`}
                  >
                    {/* Date */}
                    <div className="flex items-center gap-2 min-w-[155px] shrink-0">
                      <span className="text-xs font-bold text-[var(--text-primary)] capitalize">
                        {formatCalendarDate(row.dateStr, localeStr, {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        {row.dateStr}
                      </span>
                    </div>

                    {/* Progress bar + games summary */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="h-1.5 rounded-full overflow-hidden bg-white/10">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${barPct}%`,
                            backgroundColor: "var(--accent-primary, #6366f1)",
                          }}
                        />
                      </div>
                      {row.uniqueGames.length > 0 ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {row.uniqueGames.slice(0, 3).map((g) => (
                            <span
                              key={g.title}
                              className="text-[10px] px-1.5 py-0.5 rounded-md border text-[var(--text-muted)] truncate max-w-[180px]"
                              style={{
                                backgroundColor: "var(--bg-card)",
                                borderColor: "var(--border-color)",
                              }}
                              title={`${g.title} (${formatActivityDuration(g.duration)})`}
                            >
                              {g.title}
                            </span>
                          ))}
                          {row.uniqueGames.length > 3 && (
                            <span className="text-[10px] text-[var(--text-muted)]">
                              +{row.uniqueGames.length - 3}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {t("statistics.no_sessions")}
                        </span>
                      )}
                    </div>

                    {/* Metrics + Chevron */}
                    <div className="flex items-center gap-3 shrink-0 justify-end">
                      <div className="text-right">
                        <span
                          className="text-xs font-bold tabular-nums block"
                          style={{
                            color:
                              row.durationSeconds > 0
                                ? "var(--accent-primary, #6366f1)"
                                : "var(--text-muted)",
                          }}
                        >
                          {formatActivityDuration(row.durationSeconds)}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {row.sessionCount}{" "}
                          {t(
                            row.sessionCount === 1
                              ? "statistics.session"
                              : "statistics.sessions"
                          )}
                        </span>
                      </div>
                      {hasSessions ? (
                        isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
                        )
                      ) : (
                        <span className="w-4" />
                      )}
                    </div>
                  </button>

                  {isExpanded && hasSessions && (
                    <div
                      className="px-3.5 pb-3.5 pt-2.5 border-t animate-in fade-in duration-150"
                      style={{ borderColor: "var(--border-color)" }}
                    >
                      <DaySessionCards
                        sessions={row.activity!.sessions!}
                        onSelectGame={onSelectGame}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </Card>
  );
}
