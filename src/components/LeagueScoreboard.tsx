"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Image from "next/image";
import {
  Trophy,
  Tv,
  Radio,
  RefreshCw,
  Flame,
  Zap,
  Activity,
  Sparkles,
} from "lucide-react";
import { NFL_TEAMS } from "@/lib/nfl-teams";
import AIWinPredictor, { WinProbabilityBar } from "@/components/AIWinPredictor";

interface LeagueScoreboardProps {
  initialSubTab?: "scores" | "predictor" | "standings";
  initialPredictMatchup?: { awayId: string; homeId: string } | null;
  focusedGameId?: string | null;
  navNonce?: number;
}

export default function LeagueScoreboard({
  initialSubTab = "scores",
  initialPredictMatchup = null,
  focusedGameId = null,
  navNonce = 0,
}: LeagueScoreboardProps = {}) {
  const [activeSubTab, setActiveSubTab] = useState<"scores" | "predictor" | "standings">(initialSubTab);
  const [highlightedGameId, setHighlightedGameId] = useState<string | null>(focusedGameId);
  const [predictorMatchup, setPredictorMatchup] = useState<{
    awayId: string;
    homeId: string;
    liveContext?: any;
  }>({
    awayId: initialPredictMatchup?.awayId || "kc",
    homeId: initialPredictMatchup?.homeId || "den",
    liveContext: null,
  });

  useEffect(() => {
    setActiveSubTab(initialSubTab);
    if (initialSubTab === "scores") {
      setScoreFilter("ALL");
    }
  }, [initialSubTab, navNonce]);

  useEffect(() => {
    if (focusedGameId) {
      setHighlightedGameId(focusedGameId);
      setActiveSubTab("scores");
      setScoreFilter("ALL");
      setTimeout(() => {
        const el = document.getElementById(`scoreboard-game-${focusedGameId}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 150);
      const t = setTimeout(() => setHighlightedGameId(null), 5000);
      return () => clearTimeout(t);
    }
  }, [focusedGameId, navNonce]);

  useEffect(() => {
    if (initialPredictMatchup) {
      setPredictorMatchup({
        awayId: initialPredictMatchup.awayId,
        homeId: initialPredictMatchup.homeId,
        liveContext: null,
      });
    }
  }, [initialPredictMatchup]);
  const [scoreFilter, setScoreFilter] = useState<"ALL" | "LIVE" | "FINAL" | "UPCOMING">("ALL");
  const [activeConference, setActiveConference] = useState<"AFC" | "NFC">("AFC");
  const [games, setGames] = useState<any[]>([]);
  const [teamRecords, setTeamRecords] = useState<Record<string, { wins: number; losses: number; ties: number }>>({});
  const [weekLabel, setWeekLabel] = useState<string>("Official Live NFL Slate");
  const [updatedAt, setUpdatedAt] = useState<string>("Syncing...");
  const [loading, setLoading] = useState<boolean>(true);
  const [secondsLeft, setSecondsLeft] = useState<number>(10);
  const [scoredFlash, setScoredFlash] = useState<Record<string, string>>({});

  const prevScoresRef = useRef<Record<string, { home: number; away: number }>>({});

  const fetchScoreboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/scoreboard?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        const nextGames = Array.isArray(data.games) ? data.games : [];

        const prevMap = prevScoresRef.current;
        if (Object.keys(prevMap).length > 0) {
          for (const g of nextGames) {
            const prev = prevMap[g.id];
            if (!prev) continue;
            const homeDiff = g.homeScore - prev.home;
            const awayDiff = g.awayScore - prev.away;
            if (homeDiff > 0 || awayDiff > 0) {
              const label =
                homeDiff > 0
                  ? `+${homeDiff} ${g.homeTeam.abbreviation}`
                  : `+${awayDiff} ${g.awayTeam.abbreviation}`;
              setScoredFlash((curr) => ({ ...curr, [g.id]: label }));
              setTimeout(() => {
                setScoredFlash((curr) => {
                  const copy = { ...curr };
                  delete copy[g.id];
                  return copy;
                });
              }, 15000);
            }
          }
        }

        const nextSnap: Record<string, { home: number; away: number }> = {};
        for (const g of nextGames) {
          nextSnap[g.id] = { home: g.homeScore, away: g.awayScore };
        }
        prevScoresRef.current = nextSnap;

        setGames(nextGames);
        if (data.teamRecords) setTeamRecords(data.teamRecords);
        if (data.weekLabel) setWeekLabel(data.weekLabel);
        if (data.updatedAt) setUpdatedAt(data.updatedAt);
        const hasLive = nextGames.some((g: any) => g.isLive);
        setSecondsLeft(hasLive ? 10 : 20);
      }
    } catch (err) {
      console.warn("Scoreboard fetch failed:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchScoreboard(false);
  }, [fetchScoreboard]);

  const liveGamesCount = games.filter((g) => g.isLive).length;
  const finalGamesCount = games.filter((g) => g.isFinal || g.state === "post").length;
  const upcomingGamesCount = games.filter((g) => !g.isLive && !g.isFinal && g.state !== "post").length;

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          fetchScoreboard(true);
          return liveGamesCount > 0 ? 10 : 20;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [fetchScoreboard, liveGamesCount]);

  const filteredGames = games.filter((g) => {
    if (scoreFilter === "LIVE") return g.isLive;
    if (scoreFilter === "FINAL") return g.isFinal || g.state === "post";
    if (scoreFilter === "UPCOMING") return !g.isLive && !g.isFinal && g.state !== "post";
    return true;
  });

  const divisions = ["East", "North", "South", "West"] as const;

  const getDivisionTeams = (conf: "AFC" | "NFC", div: string) => {
    return NFL_TEAMS.filter((t) => t.conference === conf && t.division === div)
      .map((t) => ({
        ...t,
        record: teamRecords[t.id.toLowerCase()] || teamRecords[t.abbreviation.toLowerCase()] || t.record,
      }))
      .sort((a, b) => b.record.wins - a.record.wins);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Subtab navigation */}
      <div className="flex items-center justify-between border-b border-gray-800 pb-3 flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-amber-400" />
          <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            NFL Live Scoreboard & Standings
          </h2>
          {liveGamesCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 text-[11px] font-black uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
              {liveGamesCount} LIVE
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchScoreboard(false)}
            className="p-2 rounded-xl bg-gray-900 border border-gray-800 hover:border-amber-500 text-xs text-gray-300 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-amber-400" : ""}`} />
            <span className="hidden sm:inline">
              Next sync in <strong className="text-amber-300 font-mono">{secondsLeft}s</strong> ({updatedAt})
            </span>
          </button>

          <div className="flex items-center gap-1 bg-gray-900/80 p-1 rounded-xl border border-gray-800">
            <button
              onClick={() => setActiveSubTab("scores")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeSubTab === "scores"
                  ? "bg-amber-500 text-black shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Live Scores
            </button>
            <button
              onClick={() => setActiveSubTab("predictor")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                activeSubTab === "predictor"
                  ? "bg-amber-500 text-black shadow-sm"
                  : "text-amber-300 hover:text-white"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Predictor</span>
            </button>
            <button
              onClick={() => setActiveSubTab("standings")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeSubTab === "standings"
                  ? "bg-amber-500 text-black shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Standings
            </button>
          </div>
        </div>
      </div>

      {/* 1. LIVE SCORES */}
      {activeSubTab === "scores" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-400">
              <Radio className="w-3.5 h-3.5 text-red-500 animate-pulse" /> {weekLabel}
            </span>

            {/* Score Filter Pills */}
            <div className="flex items-center gap-1.5 bg-gray-900/80 p-1 rounded-xl border border-gray-800">
              {(
                [
                  { id: "ALL", label: `All (${games.length})` },
                  { id: "LIVE", label: `Live (${liveGamesCount})` },
                  { id: "FINAL", label: `Final (${finalGamesCount})` },
                  { id: "UPCOMING", label: `Upcoming (${upcomingGamesCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setScoreFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    scoreFilter === tab.id
                      ? tab.id === "LIVE"
                        ? "bg-red-600 text-white"
                        : "bg-amber-500 text-black"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading && games.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-2xl bg-gray-900/50 border border-gray-800 animate-pulse"
                />
              ))}
            </div>
          ) : filteredGames.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center border border-gray-800 text-sm text-gray-400">
              No games currently in the <strong className="text-white">{scoreFilter}</strong> state.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredGames.map((game) => {
                const flash = scoredFlash[game.id];
                const awayQ: number[] = game.awayLinescores || [];
                const homeQ: number[] = game.homeLinescores || [];
                const maxQ = Math.max(awayQ.length, homeQ.length, 4);

                return (
                  <div
                    key={game.id}
                    id={`scoreboard-game-${game.id}`}
                    className={`glass-panel rounded-2xl p-4 border transition-all space-y-3 relative overflow-hidden ${
                      flash
                        ? "border-emerald-400 ring-2 ring-emerald-400/30 bg-emerald-950/20"
                        : highlightedGameId === game.id
                        ? "border-amber-400 ring-2 ring-amber-400/40 bg-amber-950/20"
                        : game.isLive
                        ? "border-red-500/60 shadow-lg shadow-red-500/10"
                        : "border-gray-800 hover:border-gray-700"
                    }`}
                  >
                    {/* Header info */}
                    <div className="flex items-center justify-between text-xs pb-2 border-b border-gray-800/80">
                      <div className="flex items-center gap-1.5">
                        {flash ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-500 text-black font-black text-[10px] uppercase flex items-center gap-1">
                            <Zap className="w-3 h-3 fill-black" /> SCORE UPDATE {flash}
                          </span>
                        ) : game.isLive ? (
                          <span className="px-2 py-0.5 rounded bg-red-500/20 border border-red-500/40 text-red-400 font-black text-[10px] uppercase flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
                            LIVE • {game.status}
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold text-gray-400 uppercase">
                            {game.broadcastType}
                          </span>
                        )}
                        {game.isLive && game.isRedZone && (
                          <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase flex items-center gap-0.5 animate-pulse">
                            <Flame className="w-2.5 h-2.5" /> RED ZONE
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-gray-300 font-medium">
                        <Tv className="w-3 h-3 text-amber-400" />
                        <span>{game.network}</span>
                      </div>
                    </div>

                    {/* Score lines + Quarter Breakdown */}
                    <div className="space-y-2 py-1">
                      {(game.isLive || game.isFinal) && (awayQ.length > 0 || homeQ.length > 0) && (
                        <div className="flex items-center justify-end gap-2 text-[9px] font-mono text-gray-500 pr-1">
                          {Array.from({ length: maxQ }).map((_, qi) => (
                            <span key={qi} className="w-4 text-center">
                              {qi < 4 ? `Q${qi + 1}` : "OT"}
                            </span>
                          ))}
                          <span className="w-6 text-right font-bold text-amber-400">T</span>
                        </div>
                      )}

                      {/* Away Team */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-6 h-6 relative flex-shrink-0">
                            <Image
                              src={game.awayTeam.logoUrl}
                              alt={game.awayTeam.name}
                              fill
                              className="object-contain"
                              sizes="24px"
                            />
                          </div>
                          <span className="font-extrabold text-sm text-white truncate">
                            {game.awayTeam.name}
                          </span>
                          {game.awayTeam.record && (
                            <span className="text-[10px] text-gray-500 flex-shrink-0">
                              ({game.awayTeam.record})
                            </span>
                          )}
                          {game.isLive && game.possession === game.awayTeam.id && (
                            <span
                              className="w-2 h-2 rounded-full bg-amber-400 animate-ping flex-shrink-0"
                              title="Possession"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {(game.isLive || game.isFinal) && (awayQ.length > 0 || homeQ.length > 0) && (
                            <div className="flex items-center gap-2 text-[11px] font-mono text-gray-400">
                              {Array.from({ length: maxQ }).map((_, qi) => (
                                <span key={qi} className="w-4 text-center">
                                  {awayQ[qi] !== undefined ? awayQ[qi] : "-"}
                                </span>
                              ))}
                            </div>
                          )}
                          <span
                            className={`font-mono font-black text-base w-6 text-right ${
                              game.awayScore > game.homeScore ? "text-amber-300" : "text-white"
                            }`}
                          >
                            {game.awayScore}
                          </span>
                        </div>
                      </div>

                      {/* Home Team */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-6 h-6 relative flex-shrink-0">
                            <Image
                              src={game.homeTeam.logoUrl}
                              alt={game.homeTeam.name}
                              fill
                              className="object-contain"
                              sizes="24px"
                            />
                          </div>
                          <span className="font-extrabold text-sm text-white truncate">
                            {game.homeTeam.name}
                          </span>
                          {game.homeTeam.record && (
                            <span className="text-[10px] text-gray-500 flex-shrink-0">
                              ({game.homeTeam.record})
                            </span>
                          )}
                          {game.isLive && game.possession === game.homeTeam.id && (
                            <span
                              className="w-2 h-2 rounded-full bg-amber-400 animate-ping flex-shrink-0"
                              title="Possession"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {(game.isLive || game.isFinal) && (awayQ.length > 0 || homeQ.length > 0) && (
                            <div className="flex items-center gap-2 text-[11px] font-mono text-gray-400">
                              {Array.from({ length: maxQ }).map((_, qi) => (
                                <span key={qi} className="w-4 text-center">
                                  {homeQ[qi] !== undefined ? homeQ[qi] : "-"}
                                </span>
                              ))}
                            </div>
                          )}
                          <span
                            className={`font-mono font-black text-base w-6 text-right ${
                              game.homeScore > game.awayScore ? "text-amber-300" : "text-white"
                            }`}
                          >
                            {game.homeScore}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Live Last Play Feed */}
                    {game.isLive && game.lastPlay && (
                      <div className="p-2 rounded-xl bg-gray-950/80 border border-gray-800/90 text-[11px] text-gray-300 flex items-start gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{game.lastPlay}</span>
                      </div>
                    )}

                    {/* AI Win Probability Bar for Live & Upcoming Games */}
                    {!game.isFinal &&
                      typeof game.homeWinPct === "number" &&
                      typeof game.awayWinPct === "number" && (
                        <div className="p-2.5 rounded-xl bg-gray-950/70 border border-gray-800/80 space-y-2">
                          <WinProbabilityBar
                            awayAbbr={game.awayTeam.abbreviation}
                            homeAbbr={game.homeTeam.abbreviation}
                            awayWinPct={game.awayWinPct}
                            homeWinPct={game.homeWinPct}
                            awayColor={
                              NFL_TEAMS.find((t) => t.id === game.awayTeam.id)?.primaryColor ||
                              "#3b82f6"
                            }
                            homeColor={
                              NFL_TEAMS.find((t) => t.id === game.homeTeam.id)?.primaryColor ||
                              "#f59e0b"
                            }
                            compact
                          />
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-gray-400">
                              AI Proj:{" "}
                              <strong className="text-white font-mono">
                                {game.awayTeam.abbreviation} {game.projectedAwayScore} -{" "}
                                {game.homeTeam.abbreviation} {game.projectedHomeScore}
                              </strong>
                            </span>
                            <button
                              onClick={() => {
                                setPredictorMatchup({
                                  awayId: game.awayTeam.id,
                                  homeId: game.homeTeam.id,
                                  liveContext: {
                                    isLive: game.isLive,
                                    isFinal: game.isFinal,
                                    homeScore: game.homeScore,
                                    awayScore: game.awayScore,
                                    status: game.status,
                                    period: game.period,
                                    espnHomeWinPct: game.espnHomeWinPct,
                                    espnAwayWinPct: game.espnAwayWinPct,
                                  },
                                });
                                setActiveSubTab("predictor");
                              }}
                              className="text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5 cursor-pointer"
                            >
                              <Sparkles className="w-2.5 h-2.5" /> AI Breakdown →
                            </button>
                          </div>
                        </div>
                      )}

                    {/* Game status footer */}
                    <div className="pt-2 border-t border-gray-800/80 flex items-center justify-between text-xs gap-2">
                      <span
                        className={`font-semibold ${
                          game.isLive
                            ? "text-red-400 font-bold flex items-center gap-1"
                            : "text-amber-300"
                        }`}
                      >
                        {game.isLive && (
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                        )}
                        {game.status}
                      </span>
                      <span className="text-[11px] text-amber-300/90 font-mono truncate max-w-[180px]">
                        {game.downDistance}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 1.5 AI WIN PROBABILITY PREDICTOR */}
      {activeSubTab === "predictor" && (
        <AIWinPredictor
          initialAwayId={predictorMatchup.awayId}
          initialHomeId={predictorMatchup.homeId}
          liveContext={predictorMatchup.liveContext}
          teamRecords={teamRecords}
        />
      )}

      {/* 2. NFL STANDINGS */}
      {activeSubTab === "standings" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 bg-gray-900/80 p-1 rounded-xl border border-gray-800">
              <button
                onClick={() => setActiveConference("AFC")}
                className={`px-4 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                  activeConference === "AFC"
                    ? "bg-red-600 text-white shadow-sm"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                AFC Standings
              </button>
              <button
                onClick={() => setActiveConference("NFC")}
                className={`px-4 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                  activeConference === "NFC"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                NFC Standings
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {divisions.map((div) => {
              const teams = getDivisionTeams(activeConference, div);
              return (
                <div
                  key={div}
                  className="glass-panel rounded-2xl p-5 border border-gray-800 space-y-3"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-gray-800">
                    <h3 className="font-extrabold text-sm text-white">
                      {activeConference} {div}
                    </h3>
                    <div className="flex items-center gap-4 text-[10px] font-mono text-gray-400 uppercase">
                      <span>W</span>
                      <span>L</span>
                      <span>PCT</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {teams.map((t, idx) => {
                      const total = t.record.wins + t.record.losses;
                      const pct = total > 0 ? (t.record.wins / total).toFixed(3) : ".000";
                      return (
                        <div
                          key={t.id}
                          className="flex items-center justify-between p-2 rounded-xl bg-gray-900/50 border border-gray-800/60 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-gray-500 w-3">{idx + 1}</span>
                            <div className="w-5 h-5 relative flex-shrink-0">
                              <Image
                                src={t.logoUrl}
                                alt={t.name}
                                fill
                                className="object-contain"
                                sizes="20px"
                              />
                            </div>
                            <span className="font-bold text-white">
                              {t.city} {t.name}
                            </span>
                          </div>

                          <div className="flex items-center gap-4 font-mono font-bold text-gray-300">
                            <span className="text-white">{t.record.wins}</span>
                            <span className="text-gray-400">{t.record.losses}</span>
                            <span className="text-amber-400">{pct}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
