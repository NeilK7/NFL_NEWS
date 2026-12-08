"use client";

import React, { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import {
  Sparkles,
  TrendingUp,
  Trophy,
  ArrowLeftRight,
  BarChart2,
  Zap,
  RefreshCw,
} from "lucide-react";
import { NFL_TEAMS } from "@/lib/nfl-teams";
import { computeWinProbability, WinPredictionResult } from "@/lib/win-predictor";
import { getTeamStats } from "@/lib/team-stats";

export function WinProbabilityBar({
  awayAbbr,
  homeAbbr,
  awayWinPct,
  homeWinPct,
  awayColor = "#3b82f6",
  homeColor = "#f59e0b",
  compact = false,
}: {
  awayAbbr: string;
  homeAbbr: string;
  awayWinPct: number;
  homeWinPct: number;
  awayColor?: string;
  homeColor?: string;
  compact?: boolean;
}) {
  const safeAway = Math.max(0, Math.min(100, awayWinPct));
  const safeHome = Math.max(0, Math.min(100, homeWinPct));

  return (
    <div className={compact ? "space-y-1" : "space-y-1.5"}>
      <div className="flex items-center justify-between text-[11px] font-extrabold">
        <span className={safeAway >= safeHome ? "text-amber-300" : "text-gray-300"}>
          {awayAbbr} {safeAway.toFixed(1)}%
        </span>
        <span className="text-[9px] uppercase tracking-wider text-gray-400 font-bold flex items-center gap-1">
          <Sparkles className="w-2.5 h-2.5 text-amber-400" /> AI Win Chance
        </span>
        <span className={safeHome >= safeAway ? "text-amber-300" : "text-gray-300"}>
          {homeAbbr} {safeHome.toFixed(1)}%
        </span>
      </div>
      <div className="w-full h-2.5 rounded-full overflow-hidden bg-gray-800 flex border border-gray-700/70">
        <div
          className="h-full transition-all duration-700 ease-out"
          style={{
            width: `${safeAway}%`,
            backgroundColor: awayColor,
          }}
        />
        <div
          className="h-full transition-all duration-700 ease-out"
          style={{
            width: `${safeHome}%`,
            backgroundColor: homeColor,
          }}
        />
      </div>
    </div>
  );
}

interface AIWinPredictorProps {
  initialAwayId?: string;
  initialHomeId?: string;
  liveContext?: {
    isLive?: boolean;
    isFinal?: boolean;
    homeScore?: number;
    awayScore?: number;
    status?: string;
    period?: number;
    espnHomeWinPct?: number | null;
    espnAwayWinPct?: number | null;
  } | null;
  teamRecords?: Record<string, { wins: number; losses: number; ties: number }>;
}

export default function AIWinPredictor({
  initialAwayId = "kc",
  initialHomeId = "den",
  liveContext = null,
  teamRecords = {},
}: AIWinPredictorProps) {
  const [awayTeamId, setAwayTeamId] = useState(initialAwayId);
  const [homeTeamId, setHomeTeamId] = useState(initialHomeId);
  const [loadingAI, setLoadingAI] = useState(false);
  const [aiResult, setAiResult] = useState<(WinPredictionResult & { aiSummary?: string }) | null>(null);

  useEffect(() => {
    setAwayTeamId(initialAwayId);
  }, [initialAwayId]);

  useEffect(() => {
    setHomeTeamId(initialHomeId);
  }, [initialHomeId]);

  const awayTeam = NFL_TEAMS.find((t) => t.id === awayTeamId) || NFL_TEAMS[1];
  const homeTeam = NFL_TEAMS.find((t) => t.id === homeTeamId) || NFL_TEAMS[0];
  const awayStats = getTeamStats(awayTeam.id);
  const homeStats = getTeamStats(homeTeam.id);

  const awayRec = teamRecords[awayTeam.id] || awayTeam.record;
  const homeRec = teamRecords[homeTeam.id] || homeTeam.record;

  const isMatchingLiveContext =
    liveContext &&
    initialAwayId.toLowerCase() === awayTeamId.toLowerCase() &&
    initialHomeId.toLowerCase() === homeTeamId.toLowerCase();

  // Instant deterministic prediction so UI updates immediately before AI finishes
  const instantPrediction = React.useMemo(
    () =>
      computeWinProbability({
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        homeRecord: homeRec,
        awayRecord: awayRec,
        ...(isMatchingLiveContext ? liveContext : {}),
      }),
    [homeTeam.id, awayTeam.id, homeRec, awayRec, isMatchingLiveContext, liveContext]
  );

  const runAIPrediction = useCallback(async () => {
    setLoadingAI(true);
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
          homeRecord: homeRec,
          awayRecord: awayRec,
          ...(isMatchingLiveContext ? liveContext : {}),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.prediction) {
          setAiResult(data.prediction);
        }
      }
    } catch {
      // keep instantPrediction
    } finally {
      setLoadingAI(false);
    }
  }, [homeTeam.id, awayTeam.id, homeRec, awayRec, isMatchingLiveContext, liveContext]);

  useEffect(() => {
    setAiResult(null);
    runAIPrediction();
  }, [runAIPrediction]);

  const active = aiResult || instantPrediction;

  const swapTeams = () => {
    setAwayTeamId(homeTeamId);
    setHomeTeamId(awayTeamId);
  };

  const statRows = [
    {
      label: "Record",
      awayVal: `${awayRec.wins}-${awayRec.losses}`,
      homeVal: `${homeRec.wins}-${homeRec.losses}`,
      awayBetter: awayRec.wins > homeRec.wins,
      homeBetter: homeRec.wins > awayRec.wins,
    },
    {
      label: "Points / Game",
      awayVal: awayStats.pointsPerGame.toFixed(1),
      homeVal: homeStats.pointsPerGame.toFixed(1),
      awayBetter: awayStats.pointsPerGame > homeStats.pointsPerGame,
      homeBetter: homeStats.pointsPerGame > awayStats.pointsPerGame,
    },
    {
      label: "Pts Allowed / G",
      awayVal: awayStats.pointsAllowedPerGame.toFixed(1),
      homeVal: homeStats.pointsAllowedPerGame.toFixed(1),
      awayBetter: awayStats.pointsAllowedPerGame < homeStats.pointsAllowedPerGame,
      homeBetter: homeStats.pointsAllowedPerGame < awayStats.pointsAllowedPerGame,
    },
    {
      label: "Total Yards / G",
      awayVal: awayStats.totalYardsPerGame.toFixed(1),
      homeVal: homeStats.totalYardsPerGame.toFixed(1),
      awayBetter: awayStats.totalYardsPerGame > homeStats.totalYardsPerGame,
      homeBetter: homeStats.totalYardsPerGame > awayStats.totalYardsPerGame,
    },
    {
      label: "Turnover Diff",
      awayVal: `${awayStats.turnoverDifferential >= 0 ? "+" : ""}${awayStats.turnoverDifferential}`,
      homeVal: `${homeStats.turnoverDifferential >= 0 ? "+" : ""}${homeStats.turnoverDifferential}`,
      awayBetter: awayStats.turnoverDifferential > homeStats.turnoverDifferential,
      homeBetter: homeStats.turnoverDifferential > awayStats.turnoverDifferential,
    },
    {
      label: "Red Zone TD %",
      awayVal: `${awayStats.redZonePct.toFixed(1)}%`,
      homeVal: `${homeStats.redZonePct.toFixed(1)}%`,
      awayBetter: awayStats.redZonePct > homeStats.redZonePct,
      homeBetter: homeStats.redZonePct > awayStats.redZonePct,
    },
  ];

  return (
    <div className="glass-panel rounded-3xl p-5 sm:p-7 border border-amber-500/30 space-y-6 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-gray-800">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <h3 className="text-lg sm:text-xl font-black text-white tracking-tight">
              AI Win Probability & Matchup Predictor
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-black uppercase text-amber-300">
              {active.source}
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-0.5">
            Select any two NFL teams to calculate real-time win chances, projected final score, and AI breakdown
          </p>
        </div>

        <button
          onClick={runAIPrediction}
          disabled={loadingAI}
          className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingAI ? "animate-spin" : ""}`} />
          <span>{loadingAI ? "Calculating..." : "Re-Run AI Prediction"}</span>
        </button>
      </div>

      {/* Team Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-center">
        {/* Away Team Picker */}
        <div className="md:col-span-5 bg-gray-900/80 border border-gray-800 rounded-2xl p-3.5 space-y-2">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
            Away Team (Road)
          </label>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 relative flex-shrink-0">
              <Image
                src={awayTeam.logoUrl}
                alt={awayTeam.name}
                fill
                className="object-contain"
                sizes="44px"
              />
            </div>
            <select
              value={awayTeamId}
              onChange={(e) => setAwayTeamId(e.target.value)}
              className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-amber-400 cursor-pointer"
            >
              {NFL_TEAMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.city} {t.name} ({t.abbreviation})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Swap Button */}
        <div className="md:col-span-1 flex justify-center">
          <button
            onClick={swapTeams}
            title="Swap Home & Away Teams"
            className="p-2.5 rounded-full bg-gray-900 hover:bg-amber-500/20 border border-gray-700 hover:border-amber-500/50 text-amber-400 transition-all cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
        </div>

        {/* Home Team Picker */}
        <div className="md:col-span-5 bg-gray-900/80 border border-gray-800 rounded-2xl p-3.5 space-y-2">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
            Home Team ({homeTeam.stadium})
          </label>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 relative flex-shrink-0">
              <Image
                src={homeTeam.logoUrl}
                alt={homeTeam.name}
                fill
                className="object-contain"
                sizes="44px"
              />
            </div>
            <select
              value={homeTeamId}
              onChange={(e) => setHomeTeamId(e.target.value)}
              className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-amber-400 cursor-pointer"
            >
              {NFL_TEAMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.city} {t.name} ({t.abbreviation})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Win Probability Showcase */}
      <div className="rounded-2xl bg-gradient-to-br from-[#12192b] via-[#0d121f] to-[#0a0d16] border border-gray-800 p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-3 items-center gap-2 text-center">
          {/* Away Probability */}
          <div className="space-y-1">
            <div className="text-xs font-bold text-gray-400 uppercase">{awayTeam.name}</div>
            <div
              className={`text-3xl sm:text-5xl font-black font-mono ${
                active.awayWinPct >= active.homeWinPct ? "text-amber-400" : "text-gray-300"
              }`}
            >
              {active.awayWinPct.toFixed(1)}%
            </div>
            <div className="text-xs text-gray-400 font-semibold">
              Proj. Score:{" "}
              <span className="text-white font-mono font-bold">{active.projectedAwayScore}</span>
            </div>
          </div>

          {/* Center Predicted Winner Badge */}
          <div className="space-y-2 flex flex-col items-center">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-black uppercase">
              <Trophy className="w-3.5 h-3.5" />
              <span>AI Pick</span>
            </div>
            <div className="font-black text-base sm:text-lg text-white leading-tight">
              {active.predictedWinnerAbbr} Wins
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-gray-800 text-emerald-400 border border-emerald-500/30">
              {active.confidenceLabel}
            </span>
          </div>

          {/* Home Probability */}
          <div className="space-y-1">
            <div className="text-xs font-bold text-gray-400 uppercase">{homeTeam.name}</div>
            <div
              className={`text-3xl sm:text-5xl font-black font-mono ${
                active.homeWinPct >= active.awayWinPct ? "text-amber-400" : "text-gray-300"
              }`}
            >
              {active.homeWinPct.toFixed(1)}%
            </div>
            <div className="text-xs text-gray-400 font-semibold">
              Proj. Score:{" "}
              <span className="text-white font-mono font-bold">{active.projectedHomeScore}</span>
            </div>
          </div>
        </div>

        {/* Visual Split Percentage Bar */}
        <WinProbabilityBar
          awayAbbr={awayTeam.abbreviation}
          homeAbbr={homeTeam.abbreviation}
          awayWinPct={active.awayWinPct}
          homeWinPct={active.homeWinPct}
          awayColor={awayTeam.primaryColor}
          homeColor={homeTeam.primaryColor}
        />

        {/* AI Reasoning & X-Factors */}
        <div className="pt-2 space-y-3">
          <div className="p-3.5 rounded-xl bg-gray-950/80 border border-amber-500/20 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-400">
              <Zap className="w-3.5 h-3.5 fill-amber-400" />
              <span>AI Matchup Prediction Summary</span>
            </div>
            <p className="text-xs sm:text-sm text-gray-200 leading-relaxed">
              {loadingAI && !aiResult?.aiSummary
                ? "Analyzing offensive efficiency, defensive rankings, turnover margin, and home-field edge..."
                : aiResult?.aiSummary ||
                  `${active.predictedWinnerName} holds a ${active.winnerChancePct.toFixed(
                    1
                  )}% win probability with a projected score of ${awayTeam.abbreviation} ${
                    active.projectedAwayScore
                  } - ${homeTeam.abbreviation} ${active.projectedHomeScore}.`}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {active.factors.map((factor, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-gray-900/70 border border-gray-800 text-xs text-gray-300 flex items-start gap-2"
              >
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                <span>{factor}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Head-to-Head Stat Comparison */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-gray-300">
          <BarChart2 className="w-4 h-4 text-amber-400" />
          <span>Head-to-Head Model Inputs</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {statRows.map((row) => (
            <div
              key={row.label}
              className="p-3 rounded-xl bg-gray-900/60 border border-gray-800 text-xs space-y-1.5"
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 text-center">
                {row.label}
              </div>
              <div className="flex items-center justify-between font-mono font-black text-sm">
                <span className={row.awayBetter ? "text-emerald-400" : "text-gray-300"}>
                  {awayTeam.abbreviation} {row.awayVal}
                </span>
                <span className={row.homeBetter ? "text-emerald-400" : "text-gray-300"}>
                  {row.homeVal} {homeTeam.abbreviation}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
