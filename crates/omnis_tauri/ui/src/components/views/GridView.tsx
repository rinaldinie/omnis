import React from "react";
import { Gamepad2, ChevronRight, ChevronDown, Play, Download, Square, MoreHorizontal, Clock, EyeOff } from "lucide-react";
import { ActiveGameSession, GameDto, GroupBy, ViewMode } from "../../types";
import { MultiStoreBadgeGroup } from "../common/StoreBadge";
import { Slot } from "../common/Slot";
import { GameCardCover } from "../common/GameCardCover";
import EmptyGamesView from "../common/EmptyGamesView";
import { useTranslation } from "../../i18n";
import { useVirtualWindow } from "../../hooks/useVirtualWindow";
import { useActiveGameTimer } from "../../context/ActiveGameTimerContext";
import { useOptionalGameOperationsContext } from "../../context/GameOperationsContext";
import { useLibraryStore, useUiStore, useModalStore } from "../../stores";
import { getRecentSettings } from "../../utils/recentSettings";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { ScrollArea } from "../ui/scroll-area";
import { ActionTooltip } from "../ui/tooltip";

const COMPLETION_STATUS_CONFIG: Record<string, { dot: string; labelKey: string }> = {
  Playing: { dot: "bg-sky-400", labelKey: "playing" },
  Completed: { dot: "bg-emerald-400", labelKey: "completed" },
  Beaten: { dot: "bg-purple-400", labelKey: "beaten" },
  PlanToPlay: { dot: "bg-indigo-400", labelKey: "plan_to_play" },
  Backlog: { dot: "bg-amber-400", labelKey: "backlog" },
  Abandoned: { dot: "bg-rose-400", labelKey: "abandoned" },
};

interface GridViewProps {
  filteredGames: GameDto[];
  groupedGames: Record<string, GameDto[]>;
  groupBy: GroupBy;
  collapsedGroups: Record<string, boolean>;
  toggleGroup: (groupName: string) => void;
  gridCardWidth: number;
  selectedGame?: GameDto | null;
  setSelectedGame?: (game: GameDto) => void;
  setViewMode?: (mode: ViewMode) => void;
  handleOpenContextMenu?: (e: React.MouseEvent, game: GameDto) => void;
  handleLaunch?: (gameId: string) => void;
  setGameToEdit?: (game: GameDto) => void;
  setShowEditorModal?: (show: boolean) => void;
  activeGame?: ActiveGameSession | null;
  elapsedSeconds?: number;
  formatDuration?: (seconds: number) => string;
  handleKillRunningGame?: () => void;
  activeFilter?: string;
  searchQuery?: string;
  onClearFilters?: () => void;
  hasActiveFilters?: boolean;
}

interface GameCardItemProps {
  game: GameDto;
  isRunning: boolean;
  activeGameState?: "launching" | "running" | "stopping";
  elapsedSeconds?: number;
  formatDuration?: (seconds: number) => string;
  onSelect: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onLaunch: () => void;
  onKill?: () => void;
  onEdit?: () => void;
}

const GameCardItem = React.memo(
  function GameCardItem({
    game,
    isRunning,
    activeGameState,
    elapsedSeconds,
    formatDuration,
    onSelect,
    onContextMenu,
    onLaunch,
    onKill,
    onEdit: _onEdit,
  }: GameCardItemProps) {
    const { t } = useTranslation();
    const timerContextSeconds = useActiveGameTimer();
    const actualElapsed = elapsedSeconds ?? timerContextSeconds;
    return (
      <article
        data-omnis="game-card"
        data-state={isRunning ? "running" : game.is_installed ? "installed" : "missing"}
        role="button"
        tabIndex={0}
        aria-label={game.title}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        onContextMenu={onContextMenu}
        className={`group relative flex flex-col rounded-2xl overflow-hidden cursor-pointer transition-all duration-300 hover:-translate-y-1 shadow-md border outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/50 ${
          isRunning
            ? "border-emerald-500/60 ring-1 ring-emerald-500/30 shadow-lg"
            : "border-[var(--border-color)] hover:border-white/20"
        }`}
        style={{
          contentVisibility: "auto",
          containIntrinsicSize: "auto 180px auto 340px",
          backgroundColor: "var(--bg-card)",
        }}
      >
        <div className="aspect-[2/3] w-full relative overflow-hidden bg-black/40">
          <GameCardCover
            coverImage={game.cover_image}
            backgroundImage={game.background_image}
            title={game.title}
          />

          {/* Top Left: Store Badge & Status (visible on hover or focus, elevated above overlay) */}
          <div data-omnis="game-card.badge" className="absolute top-2 left-2 flex items-center gap-1.5 z-30 pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200">
            <MultiStoreBadgeGroup primaryLibrary={game.library} otherCopies={game.other_copies} />
            {game.is_hidden && (
              <span
                className="flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9px] font-semibold bg-rose-500/20 border-rose-500/40 text-rose-300 backdrop-blur-sm shadow-xs"
                title={t("sidebar.hidden")}
              >
                <EyeOff className="w-3 h-3 text-rose-300" />
                <span>{t("sidebar.hidden")}</span>
              </span>
            )}
            {isRunning ? (
              <div
                className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold shadow-sm backdrop-blur-sm ${
                  activeGameState === "launching"
                    ? "bg-amber-500/20 border-amber-500/50 text-amber-300 animate-pulse"
                    : activeGameState === "stopping"
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                    : "bg-emerald-500/20 border-emerald-500/50 text-emerald-300 animate-pulse"
                }`}
              >
                <span>
                  {activeGameState === "launching"
                    ? `⏳ ${t("status.launching")}`
                    : activeGameState === "stopping"
                    ? `🛑 ${t("status.stopping")}`
                    : `● ${t("status.running")} (${formatDuration ? formatDuration(actualElapsed || 0) : `${actualElapsed || 0}s`})`}
                </span>
              </div>
            ) : (
              game.is_installed && (
                <span className="w-2 h-2 rounded-full bg-emerald-400/90 shadow-sm" />
              )
            )}
          </div>

          {/* Top Right: Score Badge */}
          {game.critic_score && (
            <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-[9px] font-bold text-amber-300 border border-white/10 z-30 shadow-sm pointer-events-none">
              ★ {game.critic_score}
            </div>
          )}

          {/* Centered Hover Action Overlay */}
          <div
            onKeyDown={(e) => e.stopPropagation()}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-events-none group-hover:pointer-events-auto group-focus-within:pointer-events-auto flex items-center justify-center gap-2 p-3 transition-opacity duration-200 z-20"
          >
            {isRunning ? (
              <>
                {onKill && (
                  <ActionTooltip label={t("status.kill_game_title")}>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onKill();
                      }}
                      className="h-auto bg-rose-600 hover:bg-rose-500 active:scale-95 text-white font-bold rounded-xl px-4 py-2 shadow-lg text-xs"
                      aria-label={t("status.kill_game_title")}
                    >
                      <Square className="w-3.5 h-3.5 fill-white" />
                      <span>{t("status.kill_game")}</span>
                    </Button>
                  </ActionTooltip>
                )}
                <ActionTooltip label={t("game_details.manage")}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      onContextMenu(e);
                    }}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/10"
                    aria-label={t("game_details.manage")}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
              </>
            ) : (
              <>
                <ActionTooltip label={game.is_installed ? t("common.play") : t("common.install")}>
                  <Button
                    type="button"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLaunch();
                    }}
                    className="h-auto bg-[var(--accent-primary)] hover:brightness-110 active:scale-95 text-white font-bold rounded-xl px-4 py-2 shadow-lg text-xs"
                    aria-label={game.is_installed ? t("common.play") : t("common.install")}
                  >
                    {game.is_installed ? (
                      <Play className="w-3.5 h-3.5 fill-white" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-white" />
                    )}
                    <span>{game.is_installed ? t("common.play") : t("common.install")}</span>
                  </Button>
                </ActionTooltip>

                <ActionTooltip label={t("game_details.manage")}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      onContextMenu(e);
                    }}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/10"
                    aria-label={t("game_details.manage")}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
              </>
            )}
          </div>
        </div>

        {/* Bottom Info Bar */}
        <div className="p-2.5 flex flex-col gap-0.5">
          <h3
            data-omnis="game-card.title"
            className="font-bold text-xs text-white truncate leading-snug"
            title={game.title}
          >
            {game.title}
          </h3>
          <div
            className="flex items-center justify-between text-[10px]"
            style={{ color: "var(--text-muted)" }}
          >
            <div className="flex items-center gap-1.5 truncate">
              {game.completion_status && COMPLETION_STATUS_CONFIG[game.completion_status] && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${COMPLETION_STATUS_CONFIG[game.completion_status].dot}`}
                  title={t(`completion_status.${COMPLETION_STATUS_CONFIG[game.completion_status].labelKey}`)}
                />
              )}
              <span className="truncate">{game.playtime_formatted}</span>
            </div>
            <span className="truncate max-w-[70px] text-right">
              {game.genres[0] || "Gioco"}
            </span>
          </div>
          <Slot name="game-card.badges" gameId={game.id} />
        </div>
      </article>
    );
  },
  (prev, next) => {
    if (prev.game !== next.game) return false;
    if (prev.isRunning !== next.isRunning) return false;
    if (prev.activeGameState !== next.activeGameState) return false;
    if (next.isRunning && prev.elapsedSeconds !== next.elapsedSeconds) return false;
    return true;
  }
);

interface DesktopRecentCardProps {
  game: GameDto;
  isRunning: boolean;
  onSelect: () => void;
  onLaunch: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

const DesktopRecentCard = React.memo(function DesktopRecentCard({
  game,
  isRunning,
  onSelect,
  onLaunch,
  onContextMenu,
}: DesktopRecentCardProps) {
  const { t } = useTranslation();
  const [imgError, setImgError] = React.useState(false);
  const bgImg = !imgError ? game.background_image || game.cover_image : game.cover_image;

  return (
    <article
      data-omnis="recent-card"
      role="button"
      tabIndex={0}
      aria-label={game.title}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      onContextMenu={onContextMenu}
      className={`group relative flex flex-col rounded-xl overflow-hidden cursor-pointer transition-all duration-200 hover:-translate-y-1 shadow-md border outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/50 aspect-video ${
        isRunning
          ? "border-emerald-500/60 ring-1 ring-emerald-500/30 shadow-lg"
          : "border-[var(--border-color)] hover:border-white/25"
      }`}
      style={{
        backgroundColor: "var(--bg-card)",
        contentVisibility: "auto",
        containIntrinsicSize: "0 140px",
      }}
    >
      {/* Background Banner */}
      {bgImg ? (
        <img
          src={bgImg}
          alt={game.title}
          onError={() => setImgError(true)}
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-indigo-950/60 to-slate-900 flex items-center justify-center p-3 text-center">
          <span className="text-xs font-bold text-white/70 line-clamp-2">{game.title}</span>
        </div>
      )}

      {/* Dark Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent transition-opacity group-hover:from-black/95" />

      {/* Running Badge */}
      {isRunning && (
        <span className="absolute top-2 left-2 z-10 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500 text-white text-[10px] font-bold uppercase tracking-wider shadow-md">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
          <span>LIVE</span>
        </span>
      )}

      {/* Store Badge Top-Right (visible on hover, elevated above overlay) */}
      <div className="absolute top-2 right-2 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
        <MultiStoreBadgeGroup primaryLibrary={game.library} otherCopies={game.other_copies} />
      </div>

      {/* Play Button on Hover */}
      <div className="absolute inset-0 z-10 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
        <ActionTooltip label={game.is_installed ? t("common.play") : t("common.install")}>
          <Button
            type="button"
            size="icon"
            onClick={(e) => {
              e.stopPropagation();
              onLaunch();
            }}
            className="w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white shadow-xl transform transition-transform hover:scale-110 active:scale-95"
            aria-label={game.is_installed ? t("common.play") : t("common.install")}
          >
            {game.is_installed ? (
              <Play className="w-4 h-4 fill-white ml-0.5" />
            ) : (
              <Download className="w-4 h-4 text-white" />
            )}
          </Button>
        </ActionTooltip>
      </div>

      {/* Bottom Game Title & Info */}
      <div className="absolute inset-x-0 bottom-0 p-2.5 z-10 flex flex-col justify-end">
        <h3 className="font-bold text-xs text-white truncate leading-tight drop-shadow-sm" title={game.title}>
          {game.title}
        </h3>
        <div className="flex items-center justify-between text-[10px] text-slate-300 mt-0.5">
          <span className="truncate">{game.playtime_formatted}</span>
          {game.completion_status && COMPLETION_STATUS_CONFIG[game.completion_status] && (
            <span className="text-[9px] px-1.5 py-0.2 rounded bg-white/10 text-white/80 font-medium truncate max-w-[80px]">
              {t(`completion_status.${COMPLETION_STATUS_CONFIG[game.completion_status].labelKey}`)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
});

function defaultFormatDuration(s: number): string {
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

interface GridCardSectionProps {
  games: GameDto[];
  gridCardWidth: number;
  gridColumns: number;
  rowHeight: number;
  getScrollElement: () => HTMLElement | null;
  useContainerOffset: boolean;
  layoutKey: string;
  activeGame: ActiveGameSession | null | undefined;
  elapsedSeconds: number;
  formatDuration: (seconds: number) => string;
  onSelectGame: (game: GameDto) => void;
  onContextMenu: (e: React.MouseEvent, game: GameDto) => void;
  onLaunch: (gameId: string) => void;
  onKill?: () => void;
  onEdit: (game: GameDto) => void;
}

function GridCardSection({
  games,
  gridCardWidth,
  gridColumns,
  rowHeight,
  getScrollElement,
  useContainerOffset,
  layoutKey,
  activeGame,
  elapsedSeconds,
  formatDuration,
  onSelectGame,
  onContextMenu,
  onLaunch,
  onKill,
  onEdit,
}: GridCardSectionProps) {
  const sectionRef = React.useRef<HTMLDivElement | null>(null);
  const getContainerElement = React.useCallback(
    () => (useContainerOffset ? sectionRef.current : null),
    [useContainerOffset]
  );
  const resolveScrollElement = React.useCallback(
    () =>
      getScrollElement() ??
      sectionRef.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]") ??
      null,
    [getScrollElement]
  );

  const virtual = useVirtualWindow({
    itemCount: games.length,
    rowHeight,
    columns: gridColumns,
    overscanRows: 3,
    threshold: 100,
    enabled: true,
    getScrollElement: resolveScrollElement,
    getContainerElement: useContainerOffset ? getContainerElement : undefined,
    layoutKey,
  });

  const renderedGames = virtual.isVirtualized
    ? games.slice(virtual.startIndex, virtual.endIndex)
    : games;

  return (
    <div ref={sectionRef}>
      {virtual.isVirtualized && virtual.topSpacerPx > 0 && (
        <div aria-hidden="true" style={{ height: `${virtual.topSpacerPx}px` }} />
      )}
      {renderedGames.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(auto-fill, minmax(${gridCardWidth}px, 1fr))`,
            gap: "1.25rem",
          }}
        >
          {renderedGames.map((game) => {
            const isRunning = activeGame?.game_id === game.id;

            return (
              <GameCardItem
                key={game.id}
                game={game}
                isRunning={isRunning}
                activeGameState={isRunning ? activeGame?.state : undefined}
                elapsedSeconds={isRunning ? elapsedSeconds : undefined}
                formatDuration={formatDuration}
                onSelect={() => onSelectGame(game)}
                onContextMenu={(e) => onContextMenu(e, game)}
                onLaunch={() => onLaunch(game.id)}
                onKill={onKill}
                onEdit={() => onEdit(game)}
              />
            );
          })}
        </div>
      )}
      {virtual.isVirtualized && virtual.bottomSpacerPx > 0 && (
        <div aria-hidden="true" style={{ height: `${virtual.bottomSpacerPx}px` }} />
      )}
    </div>
  );
}

export default function GridView(props: GridViewProps) {
  const {
    filteredGames,
    groupedGames,
    groupBy,
    collapsedGroups,
    toggleGroup,
    gridCardWidth,
    activeFilter = "all",
    searchQuery = "",
    onClearFilters,
    hasActiveFilters,
  } = props;

  const { t } = useTranslation();
  const gameOps = useOptionalGameOperationsContext();
  const elapsedTimerSeconds = useActiveGameTimer();
  const { setViewMode: storeSetViewMode, setContextMenu, activeGame: storeActiveGame } = useUiStore();
  const { setSelectedGame: storeSetSelectedGame } = useLibraryStore();
  const { openGameEditor } = useModalStore();

  const handleLaunch = props.handleLaunch ?? gameOps?.handleLaunch ?? (() => {});
  const handleKillRunningGame = props.handleKillRunningGame ?? gameOps?.handleKillRunningGame;
  const activeGame = props.activeGame !== undefined ? props.activeGame : storeActiveGame;
  const elapsedSeconds = props.elapsedSeconds !== undefined ? props.elapsedSeconds : elapsedTimerSeconds;
  const formatDuration = props.formatDuration ?? defaultFormatDuration;
  const setSelectedGame = props.setSelectedGame ?? storeSetSelectedGame;
  const setViewMode = props.setViewMode ?? storeSetViewMode;
  const handleOpenContextMenu =
    props.handleOpenContextMenu ??
    ((e, game) => setContextMenu({ x: e.clientX, y: e.clientY, game }));
  const handleEditGame =
    props.setGameToEdit && props.setShowEditorModal
      ? (game: GameDto) => {
          props.setGameToEdit!(game);
          props.setShowEditorModal!(true);
        }
      : (game: GameDto) => openGameEditor(game);

  const recentGames = React.useMemo(() => {
    if (activeFilter !== "all" || searchQuery.trim() !== "") return [];
    const settings = getRecentSettings();
    const cutoff = settings.timeWindowDays > 0 ? Date.now() - settings.timeWindowDays * 24 * 60 * 60 * 1000 : 0;
    const candidates: Array<{ game: GameDto; ts: number }> = [];
    for (const g of filteredGames) {
      if (!g.is_installed || !g.last_activity) continue;
      const ts = Date.parse(g.last_activity) || 0;
      if (ts <= 0 || (cutoff > 0 && ts < cutoff)) continue;
      candidates.push({ game: g, ts });
    }
    candidates.sort((a, b) => b.ts - a.ts);
    return candidates.slice(0, Math.min(settings.maxCount || 6, 12)).map((c) => c.game);
  }, [filteredGames, activeFilter, searchQuery]);

  const scrollAreaRef = React.useRef<HTMLDivElement | null>(null);
  const gridContainerRef = React.useRef<HTMLDivElement | null>(null);
  const [gridMetrics, setGridMetrics] = React.useState(() => ({
    columns: 4,
    rowHeight: Math.round(gridCardWidth * 1.5 + 56 + 20),
  }));

  React.useEffect(() => {
    const el = gridContainerRef.current;
    const gapPx = 20;
    const fallbackRowHeight = Math.round(gridCardWidth * 1.5 + 56 + gapPx);
    if (!el || filteredGames.length <= 100) {
      setGridMetrics((prev) =>
        prev.rowHeight === fallbackRowHeight
          ? prev
          : { ...prev, rowHeight: fallbackRowHeight }
      );
      return;
    }

    const updateMetrics = () => {
      if (el.clientWidth <= 0) return;
      const cols = Math.max(1, Math.floor((el.clientWidth + gapPx) / (gridCardWidth + gapPx)));
      const actualCardWidth = (el.clientWidth - (cols - 1) * gapPx) / cols;
      const rowHeight = Math.round(actualCardWidth * 1.5 + 56 + gapPx);
      setGridMetrics((prev) =>
        prev.columns === cols && prev.rowHeight === rowHeight
          ? prev
          : { columns: cols, rowHeight }
      );
    };

    updateMetrics();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateMetrics);
    observer.observe(el);
    return () => observer.disconnect();
  }, [filteredGames.length, gridCardWidth]);

  const getGridScrollElement = React.useCallback(
    () =>
      scrollAreaRef.current?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]") ??
      null,
    []
  );

  const layoutKey = React.useMemo(
    () =>
      `${groupBy}:${filteredGames.length}:${recentGames.length}:${gridCardWidth}:${Object.entries(collapsedGroups)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join(",")}`,
    [groupBy, filteredGames.length, recentGames.length, gridCardWidth, collapsedGroups]
  );

  const handleSelectCard = React.useCallback(
    (game: GameDto) => {
      setSelectedGame(game);
      setViewMode("details");
    },
    [setSelectedGame, setViewMode]
  );

  if (filteredGames.length === 0) {
    return (
      <EmptyGamesView
        onClearFilters={onClearFilters}
        hasActiveFilters={hasActiveFilters ?? (activeFilter !== "all" || searchQuery.trim() !== "")}
      />
    );
  }

  return (
    <ScrollArea ref={scrollAreaRef} className="flex-1">
      <div className="p-6 space-y-6">
      {/* SECTION: Continua a giocare (Recent Games Shelf) */}
      {recentGames.length > 0 && (
        <section className="space-y-3 pb-3 border-b border-white/[0.08]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                {t("console_ui.continue_playing")}
              </h2>
              <Badge variant="outline" className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/[0.06] border-white/[0.08] text-[var(--accent-primary)]">
                {recentGames.length}
              </Badge>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
            {recentGames.map((game) => (
              <DesktopRecentCard
                key={game.id}
                game={game}
                isRunning={activeGame?.game_id === game.id}
                onSelect={() => {
                  setSelectedGame(game);
                  setViewMode("details");
                }}
                onLaunch={() => handleLaunch(game.id)}
                onContextMenu={(e) => handleOpenContextMenu(e, game)}
              />
            ))}
          </div>
        </section>
      )}

      {/* SECTION HEADER: All Games (when recents shown and ungrouped) */}
      {recentGames.length > 0 && groupBy === "none" && filteredGames.length > 0 && (
        <div className="flex items-center gap-2 pt-1 pb-0.5">
          <Gamepad2 className="w-4 h-4 text-slate-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {t("sidebar.all_games")}
          </h2>
          <Badge variant="outline" className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/[0.06] border-white/[0.08] text-slate-400">
            {filteredGames.length}
          </Badge>
        </div>
      )}

      <div ref={gridContainerRef} className="space-y-6">
        {Object.entries(groupedGames).map(([groupName, groupGames]) => {
          const isCollapsed = !!collapsedGroups[groupName];
          const isGrouped = groupBy !== "none";

          return (
            <div key={groupName} className="space-y-3">
              {isGrouped && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => toggleGroup(groupName)}
                  className="w-full h-auto justify-between py-2 px-3.5 rounded-xl border border-[var(--border-color)] hover:border-white/20 text-left group bg-[var(--bg-card)] hover:bg-[var(--bg-card)]"
                >
                  <div className="flex items-center gap-2.5">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-200 transition-colors" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-slate-200 transition-colors" />
                    )}
                    <span className="text-xs font-bold uppercase tracking-wider text-white">
                      {groupName}
                    </span>
                    <Badge variant="outline" className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/[0.06] border-white/[0.08] text-[var(--accent-primary)]">
                      {groupGames.length}
                    </Badge>
                  </div>
                  <span className="text-[10px] font-medium" style={{ color: "var(--text-muted)" }}>
                    {isCollapsed ? t("views.expand") : t("views.collapse")}
                  </span>
                </Button>
              )}

              {!isCollapsed && (
                <GridCardSection
                  games={groupGames}
                  gridCardWidth={gridCardWidth}
                  gridColumns={gridMetrics.columns}
                  rowHeight={gridMetrics.rowHeight}
                  getScrollElement={getGridScrollElement}
                  useContainerOffset={isGrouped || recentGames.length > 0}
                  layoutKey={layoutKey}
                  activeGame={activeGame}
                  elapsedSeconds={elapsedSeconds}
                  formatDuration={formatDuration}
                  onSelectGame={handleSelectCard}
                  onContextMenu={handleOpenContextMenu}
                  onLaunch={handleLaunch}
                  onKill={handleKillRunningGame}
                  onEdit={handleEditGame}
                />
              )}
            </div>
          );
        })}
      </div>
      </div>
    </ScrollArea>
  );
}
