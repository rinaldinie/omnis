import React from "react";
import { DaySessionDto, formatImageUrl } from "../../types";
import { useTranslation } from "../../i18n";
import { Clock, ExternalLink } from "lucide-react";
import soundEffects from "../../utils/soundEffects";
import { Button } from "@/components/ui/button";
import { ActionTooltip } from "@/components/ui/tooltip";

const LOCALE_MAP: Record<string, string> = {
  it: "it-IT",
  de: "de-DE",
  es: "es-ES",
  fr: "fr-FR",
  ja: "ja-JP",
  en: "en-US",
};

export function getIntlLocale(locale: string): string {
  return LOCALE_MAP[locale] || "en-US";
}

export function formatActivityDuration(seconds: number): string {
  if (seconds <= 0) return "0m";
  if (seconds < 60) return `${seconds}s`;
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatSessionTime(isoStr: string, localeStr: string): string {
  try {
    const d = new Date(isoStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString(localeStr, {
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  } catch {
    // Fallback to raw time slice below
  }
  return isoStr.slice(11, 16) || isoStr;
}

export function formatCalendarDate(
  dateStr: string,
  localeStr: string,
  options: Intl.DateTimeFormatOptions
): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  if (isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString(localeStr, { ...options, timeZone: "UTC" });
}

interface DaySessionCardsProps {
  sessions: DaySessionDto[];
  onSelectGame?: (gameId: string) => void;
}

export default function DaySessionCards({
  sessions,
  onSelectGame,
}: DaySessionCardsProps) {
  const { t, locale } = useTranslation();
  const localeStr = getIntlLocale(locale);

  if (!sessions || sessions.length === 0) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
      {sessions.map((session, sIdx) => {
        const coverUrl = formatImageUrl(session.cover_image);
        const startTime = formatSessionTime(session.started_at, localeStr);
        const endTime = formatSessionTime(session.ended_at, localeStr);

        return (
          <div
            key={session.id || sIdx}
            className="flex items-center gap-3 p-3 rounded-xl border transition-all duration-200"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-color)",
            }}
          >
            {/* Cover image or initials fallback */}
            <div className="w-12 h-16 rounded-lg overflow-hidden shrink-0 bg-slate-900 border border-white/5 relative">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={session.game_title}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center font-bold text-xs text-[var(--accent-primary)] bg-[var(--accent-glow)]">
                  {session.game_title.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>

            {/* Session Information */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <h4
                  className="text-xs font-bold text-[var(--text-primary)] truncate transition-colors"
                  title={session.game_title}
                >
                  {session.game_title}
                </h4>
                {session.library_id && (
                  <span
                    className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded border text-[var(--text-muted)] shrink-0"
                    style={{ borderColor: "var(--border-color)" }}
                  >
                    {session.library_id}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mt-1">
                <Clock className="w-3 h-3 shrink-0 opacity-70" />
                <span>
                  {t("statistics.session_time_range", {
                    start: startTime,
                    end: endTime,
                  })}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 mt-2">
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-md"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--accent-primary, #6366f1) 12%, transparent)",
                    color: "var(--accent-primary, #6366f1)",
                  }}
                >
                  {formatActivityDuration(session.duration_seconds)}
                </span>

                {onSelectGame && session.game_id && (
                  <ActionTooltip label={t("statistics.view_game_in_library")}>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => {
                        soundEffects.playSelect();
                        onSelectGame(session.game_id);
                      }}
                      className="h-auto p-0 text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-primary)] flex items-center gap-1"
                      aria-label={t("statistics.view_game_in_library")}
                    >
                      <span>{t("statistics.view_game_in_library")}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </ActionTooltip>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
