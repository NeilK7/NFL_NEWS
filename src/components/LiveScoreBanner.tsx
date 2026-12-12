"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Image from "next/image";
import {
  Radio,
  Bell,
  BellOff,
  RefreshCw,
  Flame,
  Zap,
  X,
  ChevronRight,
} from "lucide-react";

export interface LiveScoreGame {
  id: string;
  homeTeam: {
    id: string;
    name: string;
    abbreviation: string;
    logoUrl: string;
    record?: string;
  };
  awayTeam: {
    id: string;
    name: string;
    abbreviation: string;
    logoUrl: string;
    record?: string;
  };
  homeScore: number;
  awayScore: number;
  homeLinescores?: number[];
  awayLinescores?: number[];
  homeTimeouts?: number | null;
  awayTimeouts?: number | null;
  status: string;
  state: string;
  clock?: string;
  period?: number;
  isLive: boolean;
  isFinal?: boolean;
  isRedZone?: boolean;
  lastPlay?: string;
  venue?: string;
  possession?: string | null;
  downDistance?: string;
  network?: string;
  broadcastType?: string;
  homeWinPct?: number;
  awayWinPct?: number;
  projectedHomeScore?: number;
  projectedAwayScore?: number;
  confidenceLabel?: string;
  espnHomeWinPct?: number | null;
  espnAwayWinPct?: number | null;
}

interface ScoreAlertToast {
  id: string;
  gameId: string;
  headline: string;
  scoreLine: string;
  status: string;
  lastPlay?: string;
  timestamp: string;
}

interface LiveScoreBannerProps {
  onOpenScoreboard: (gameId?: string) => void;
  onGamesUpdate?: (
    games: LiveScoreGame[],
    liveCount: number,
    teamRecords?: Record<string, { wins: number; losses: number; ties: number }>
  ) => void;
}

export default function LiveScoreBanner({
  onOpenScoreboard,
  onGamesUpdate,
}: LiveScoreBannerProps) {
  const [games, setGames] = useState<LiveScoreGame[]>([]);
  const [liveCount, setLiveCount] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string>("");
  const [refreshing, setRefreshing] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [recentlyScoredIds, setRecentlyScoredIds] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<ScoreAlertToast[]>([]);
  const [secondsUntilNext, setSecondsUntilNext] = useState(10);

  const prevScoresRef = useRef<Record<string, { home: number; away: number; status: string }>>({});
  const alertsEnabledRef = useRef(false);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("100yards_score_alerts");
      if (saved === "true") {
        setAlertsEnabled(true);
      }
    }
  }, []);

  const toggleAlerts = async () => {
    if (!alertsEnabled) {
      if (typeof window !== "undefined" && "Notification" in window) {
        if (Notification.permission === "default") {
          try {
            await Notification.requestPermission();
          } catch {
            // fallback to in-app toast alerts
          }
        }
      }
      setAlertsEnabled(true);
      if (typeof window !== "undefined") {
        localStorage.setItem("100yards_score_alerts", "true");
      }
      const confirmToast: ScoreAlertToast = {
        id: `alerts-on-${Date.now()}`,
        gameId: "system",
        headline: "Live Score Alerts Enabled",
        scoreLine: "You'll be notified instantly every time an NFL score changes.",
        status: "Auto-syncing every 10s",
        timestamp: new Date().toLocaleTimeString(),
      };
      setToasts((prev) => [confirmToast, ...prev].slice(0, 3));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== confirmToast.id));
      }, 5000);
    } else {
      setAlertsEnabled(false);
      if (typeof window !== "undefined") {
        localStorage.setItem("100yards_score_alerts", "false");
      }
    }
  };

  const fetchLiveScores = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const res = await fetch(`/api/scoreboard?t=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        const nextGames: LiveScoreGame[] = Array.isArray(data.games) ? data.games : [];
        const nextLiveCount =
          typeof data.liveCount === "number"
            ? data.liveCount
            : nextGames.filter((g) => g.isLive).length;

        // Detect live score changes against previous snapshot
        const prevMap = prevScoresRef.current;
        const hasPrevSnapshot = Object.keys(prevMap).length > 0;

        if (hasPrevSnapshot) {
          for (const g of nextGames) {
            const prev = prevMap[g.id];
            if (!prev) continue;
            const homeDelta = g.homeScore - prev.home;
            const awayDelta = g.awayScore - prev.away;

            if (homeDelta > 0 || awayDelta > 0) {
              const scoringTeam =
                homeDelta > 0 ? g.homeTeam.abbreviation : g.awayTeam.abbreviation;
              const pointsAdded = homeDelta > 0 ? homeDelta : awayDelta;
              const scoreType =
                pointsAdded >= 6
                  ? "TOUCHDOWN!"
                  : pointsAdded === 3
                  ? "FIELD GOAL!"
                  : pointsAdded === 2
                  ? "2-PT / SAFETY!"
                  : "EXTRA POINT!";

              const badgeText = `+${pointsAdded} ${scoringTeam}`;
              setRecentlyScoredIds((curr) => ({ ...curr, [g.id]: badgeText }));
              setTimeout(() => {
                setRecentlyScoredIds((curr) => {
                  const copy = { ...curr };
                  delete copy[g.id];
                  return copy;
                });
              }, 15000);

              const alertObj: ScoreAlertToast = {
                id: `${g.id}-${Date.now()}`,
                gameId: g.id,
                headline: `${scoringTeam} ${scoreType} (+${pointsAdded})`,
                scoreLine: `${g.awayTeam.abbreviation} ${g.awayScore} - ${g.homeTeam.abbreviation} ${g.homeScore}`,
                status: g.status,
                lastPlay: g.lastPlay,
                timestamp: new Date().toLocaleTimeString(),
              };

              setToasts((curr) => [alertObj, ...curr].slice(0, 4));
              setTimeout(() => {
                setToasts((curr) => curr.filter((t) => t.id !== alertObj.id));
              }, 12000);

              if (
                alertsEnabledRef.current &&
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "granted"
              ) {
                try {
                  new Notification(`100-Yards: ${alertObj.headline}`, {
                    body: `${alertObj.scoreLine} (${g.status})${
                      g.lastPlay ? ` — ${g.lastPlay}` : ""
                    }`,
                    icon: "/icon-192.png",
                  });
                } catch {
                  // ignore notification failure on restricted environments
                }
              }
            }
          }
        }

        // Save new snapshot
        const nextSnapshot: Record<string, { home: number; away: number; status: string }> = {};
        for (const g of nextGames) {
          nextSnapshot[g.id] = {
            home: g.homeScore,
            away: g.awayScore,
            status: g.status,
          };
        }
        prevScoresRef.current = nextSnapshot;

        setGames(nextGames);
        setLiveCount(nextLiveCount);
        setUpdatedAt(data.updatedAt || new Date().toLocaleTimeString());
        setSecondsUntilNext(nextLiveCount > 0 ? 10 : 20);
        onGamesUpdate?.(nextGames, nextLiveCount, data.teamRecords || {});
      } catch {
        // keep current scores on transient network error
      } finally {
        if (manual) setRefreshing(false);
      }
    },
    [onGamesUpdate]
  );

  useEffect(() => {
    fetchLiveScores(false);
  }, [fetchLiveScores]);

  // Countdown + auto-refresh loop (10s when live games are active, 20s otherwise)
  useEffect(() => {
    const tick = setInterval(() => {
      setSecondsUntilNext((prev) => {
        if (prev <= 1) {
          fetchLiveScores(false);
          return liveCount > 0 ? 10 : 20;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [fetchLiveScores, liveCount]);

  if (games.length === 0) return null;

  return (
    <>
      {/* Always-Visible Live NFL Score Strip */}
      <div className="w-full bg-[#0b101b] border-b border-gray-800/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 space-y-2">
          {/* Strip Header Controls */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {liveCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 text-[11px] font-black uppercase tracking-wider">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                  {liveCount} Live NFL Game{liveCount > 1 ? "s" : ""} Now
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold uppercase tracking-wider">
                  <Radio className="w-3 h-3 text-amber-400" />
                  Live NFL Scoreboard
                </span>
              )}
              <span className="text-[11px] text-gray-400 hidden sm:inline">
                Auto-updating in <span className="font-mono text-amber-300 font-bold">{secondsUntilNext}s</span>
                {updatedAt ? ` • Last sync ${updatedAt}` : ""}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={toggleAlerts}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                  alertsEnabled
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : "bg-gray-900 border-gray-800 text-gray-300 hover:border-amber-500/40 hover:text-amber-300"
                }`}
                title="Toggle instant notifications when NFL scores change"
              >
                {alertsEnabled ? (
                  <Bell className="w-3 h-3 text-emerald-400" />
                ) : (
                  <BellOff className="w-3 h-3 text-gray-400" />
                )}
                <span>{alertsEnabled ? "Score Alerts ON" : "Enable Score Alerts"}</span>
              </button>

              <button
                onClick={() => fetchLiveScores(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-900 border border-gray-800 hover:border-amber-500/40 text-[11px] text-gray-300 hover:text-amber-300 transition-colors cursor-pointer"
                title="Refresh live scores immediately"
              >
                <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin text-amber-400" : ""}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                onClick={() => onOpenScoreboard()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-[11px] font-bold text-amber-300 transition-colors cursor-pointer"
              >
                <span>All Scores</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Scrollable Live Score Cards */}
          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
            {games.map((g) => {
              const scoreFlash = recentlyScoredIds[g.id];
              return (
                <button
                  key={g.id}
                  onClick={() => onOpenScoreboard(g.id)}
                  className={`flex-shrink-0 w-48 sm:w-52 text-left rounded-xl p-2.5 border transition-all cursor-pointer ${
                    scoreFlash
                      ? "bg-emerald-950/60 border-emerald-400 ring-2 ring-emerald-400/40 animate-pulse"
                      : g.isLive
                      ? "bg-gradient-to-br from-[#19121b] to-[#111624] border-red-500/50 hover:border-red-400 shadow-md shadow-red-500/10"
                      : "bg-gray-900/70 border-gray-800 hover:border-gray-700"
                  }`}
                >
                  {/* Top status row */}
                  <div className="flex items-center justify-between text-[10px] mb-1.5">
                    {scoreFlash ? (
                      <span className="font-black text-emerald-300 uppercase flex items-center gap-1">
                        <Zap className="w-3 h-3 fill-emerald-300" /> {scoreFlash}
                      </span>
                    ) : g.isLive ? (
                      <span className="font-black text-red-400 uppercase flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                        {g.status}
                      </span>
                    ) : (
                      <span className="font-bold text-gray-400 uppercase truncate max-w-[115px]">
                        {g.status}
                      </span>
                    )}

                    {g.isLive && g.isRedZone ? (
                      <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase flex items-center gap-0.5">
                        <Flame className="w-2.5 h-2.5" /> RZ
                      </span>
                    ) : (
                      <span className="text-gray-500 font-semibold">{g.network}</span>
                    )}
                  </div>

                  {/* Away Row */}
                  <div className="flex items-center justify-between text-xs py-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className="w-4 h-4 relative flex-shrink-0">
                        <Image
                          src={g.awayTeam.logoUrl}
                          alt={g.awayTeam.abbreviation}
                          fill
                          className="object-contain"
                          sizes="16px"
                        />
                      </div>
                      <span
                        className={`font-extrabold truncate ${
                          g.awayScore > g.homeScore ? "text-white" : "text-gray-300"
                        }`}
                      >
                        {g.awayTeam.abbreviation}
                      </span>
                      {g.isLive && g.possession === g.awayTeam.id && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0"
                          title="Has Possession"
                        />
                      )}
                    </div>
                    <span
                      className={`font-mono font-black text-sm ${
                        g.awayScore > g.homeScore ? "text-amber-300" : "text-white"
                      }`}
                    >
                      {g.awayScore}
                    </span>
                  </div>

                  {/* Home Row */}
                  <div className="flex items-center justify-between text-xs py-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className="w-4 h-4 relative flex-shrink-0">
                        <Image
                          src={g.homeTeam.logoUrl}
                          alt={g.homeTeam.abbreviation}
                          fill
                          className="object-contain"
                          sizes="16px"
                        />
                      </div>
                      <span
                        className={`font-extrabold truncate ${
                          g.homeScore > g.awayScore ? "text-white" : "text-gray-300"
                        }`}
                      >
                        {g.homeTeam.abbreviation}
                      </span>
                      {g.isLive && g.possession === g.homeTeam.id && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0"
                          title="Has Possession"
                        />
                      )}
                    </div>
                    <span
                      className={`font-mono font-black text-sm ${
                        g.homeScore > g.awayScore ? "text-amber-300" : "text-white"
                      }`}
                    >
                      {g.homeScore}
                    </span>
                  </div>

                  {/* Down & Distance + Live AI Win Chance for LIVE games */}
                  {g.isLive && (
                    <div className="mt-1 pt-1 border-t border-gray-800/80 space-y-0.5">
                      {g.downDistance && (
                        <div className="text-[10px] text-amber-300/90 font-mono truncate">
                          {g.downDistance}
                        </div>
                      )}
                      {typeof g.homeWinPct === "number" && typeof g.awayWinPct === "number" && (
                        <div className="flex items-center justify-between text-[9px] font-bold text-gray-400">
                          <span>
                            AI: {g.awayWinPct >= g.homeWinPct ? g.awayTeam.abbreviation : g.homeTeam.abbreviation}{" "}
                            <strong className="text-emerald-400">
                              {Math.max(g.awayWinPct, g.homeWinPct).toFixed(0)}%
                            </strong>
                          </span>
                          <span>Win Chance</span>
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Real-Time Floating Score-Change Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 left-4 z-50 space-y-2.5 max-w-sm w-[calc(100vw-2rem)]">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="rounded-2xl bg-[#101829]/95 backdrop-blur-xl border-2 border-amber-500 shadow-2xl shadow-amber-500/20 p-3.5 text-white animate-in slide-in-from-left duration-300"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-amber-400">
                  <Zap className="w-4 h-4 fill-amber-400 flex-shrink-0" />
                  <span>{toast.headline}</span>
                </div>
                <button
                  onClick={() =>
                    setToasts((curr) => curr.filter((t) => t.id !== toast.id))
                  }
                  className="text-gray-400 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="mt-1 font-extrabold text-sm text-white">
                {toast.scoreLine}{" "}
                <span className="text-xs font-semibold text-red-400 ml-1">
                  ({toast.status})
                </span>
              </div>
              {toast.lastPlay && (
                <p className="mt-1 text-[11px] text-gray-300 line-clamp-2">
                  {toast.lastPlay}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
