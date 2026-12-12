"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Image from "next/image";
import {
  Trophy,
  Sparkles,
  Search,
  Plus,
  X,
  RefreshCw,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Shield,
  Users,
  TrendingUp,
  ClipboardList,
  Trash2,
} from "lucide-react";
import { NFL_TEAMS } from "@/lib/nfl-teams";

type ScoringFormat = "ppr" | "half" | "standard";

interface FantasyLeaderPlayer {
  id: string;
  name: string;
  position: string;
  teamAbbr: string;
  teamId: string;
  avatarUrl: string;
  status: string;
  statsLine: string;
  seasonFantasyPts: number;
  projectedWeeklyPts: number;
  grade: string;
  reason: string;
}

interface BestLineupSlot {
  slot: string;
  player: FantasyLeaderPlayer;
}

interface RosterColumnEntry {
  slot: string;
  isStarter: boolean;
  name: string;
  position: string;
  teamAbbr: string;
  teamId: string;
  avatarUrl: string;
  status: string;
  statsLine: string;
  projectedPts: number;
  action: "MUST START" | "START" | "FLEX START" | "SIT / BENCH" | "INJURY ALERT";
  advice: string;
}

interface CoachAnalysisResponse {
  format: ScoringFormat;
  rosterGrade: string;
  projectedStarterTotal: number;
  startersCount: number;
  benchCount: number;
  coachSummary: string;
  waiverTip: string;
  howToPlaySteps: string[];
  fullRosterColumn: RosterColumnEntry[];
  updatedAt: string;
}

const SAMPLE_ROSTER = [
  "Bo Nix",
  "Jahmyr Gibbs",
  "J.K. Dobbins",
  "Justin Jefferson",
  "Courtland Sutton",
  "Evan Engram",
  "Jaylen Waddle",
  "Wil Lutz",
  "Denver Broncos D/ST",
  "Dak Prescott",
  "Bucky Irving",
  "Marvin Mims Jr.",
  "George Kittle",
];

const BRONCOS_STACK_ROSTER = [
  "Bo Nix",
  "J.K. Dobbins",
  "RJ Harvey",
  "Courtland Sutton",
  "Jaylen Waddle",
  "Marvin Mims Jr.",
  "Evan Engram",
  "Wil Lutz",
  "Denver Broncos D/ST",
  "Jarrett Stidham",
  "Pat Bryant",
];

const STORAGE_KEY = "100yards_my_fantasy_roster_v1";

interface FantasyHubProps {
  onInspectPlayer?: (player: { id?: string; name: string }) => void;
}

export default function FantasyHub({ onInspectPlayer }: FantasyHubProps = {}) {
  const [scoringFormat, setScoringFormat] = useState<ScoringFormat>("ppr");
  const [bestLineup, setBestLineup] = useState<BestLineupSlot[]>([]);
  const [bestTotalPts, setBestTotalPts] = useState<number>(0);
  const [topByPosition, setTopByPosition] = useState<Record<string, FantasyLeaderPlayer[]>>({});
  const [activePosTab, setActivePosTab] = useState<"QB" | "RB" | "WR" | "TE" | "K" | "DST">("QB");
  const [loadingBest, setLoadingBest] = useState<boolean>(true);
  const [bestUpdatedAt, setBestUpdatedAt] = useState<string>("");

  // My Fantasy Team Box State
  const [rosterText, setRosterText] = useState<string>(SAMPLE_ROSTER.join("\n"));
  const [playerSearch, setPlayerSearch] = useState<string>("");
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [analysis, setAnalysis] = useState<CoachAnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState<string>("");

  // Load saved roster from localStorage on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && saved.trim().length > 0) {
        setRosterText(saved);
      }
    }
  }, []);

  // Persist rosterText edits
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, rosterText);
    }
  }, [rosterText]);

  // Flat searchable directory of all 2,112 NFL players + 32 Team Defenses
  const searchablePool = useMemo(() => {
    const players = NFL_TEAMS.flatMap((t) =>
      t.starPlayers
        .filter((p) => ["QB", "RB", "WR", "TE", "PK", "K"].includes(p.position))
        .map((p) => ({
          id: p.id,
          name: p.name,
          position: p.position === "PK" ? "K" : p.position,
          teamAbbr: t.abbreviation,
          avatarUrl: p.avatarUrl,
          status: p.status || "Active",
        }))
    );
    const dsts = NFL_TEAMS.map((t) => ({
      id: `dst-${t.id}`,
      name: `${t.city} ${t.name} D/ST`,
      position: "D/ST",
      teamAbbr: t.abbreviation,
      avatarUrl: t.logoUrl,
      status: "Active",
    }));
    return [...players, ...dsts];
  }, []);

  const searchResults = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    return searchablePool
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.teamAbbr.toLowerCase() === q ||
          p.position.toLowerCase() === q
      )
      .slice(0, 8);
  }, [playerSearch, searchablePool]);

  const parsedRosterList = useMemo(
    () =>
      rosterText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [rosterText]
  );

  const addPlayerToBox = (name: string) => {
    const exists = parsedRosterList.some((p) => p.toLowerCase() === name.toLowerCase());
    if (exists) {
      setPlayerSearch("");
      return;
    }
    const next = [...parsedRosterList, name].join("\n");
    setRosterText(next);
    setPlayerSearch("");
  };

  const removePlayerFromBox = (name: string) => {
    const next = parsedRosterList
      .filter((p) => p.toLowerCase() !== name.toLowerCase())
      .join("\n");
    setRosterText(next);
  };

  const fetchBestFantasyTeam = useCallback(async (fmt: ScoringFormat) => {
    setLoadingBest(true);
    try {
      const res = await fetch(`/api/fantasy?format=${fmt}&t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setBestLineup(Array.isArray(data.bestLineup) ? data.bestLineup : []);
        setBestTotalPts(Number(data.totalProjectedPoints || 0));
        setTopByPosition(data.topByPosition || {});
        setBestUpdatedAt(data.updatedAt || new Date().toLocaleTimeString());
      }
    } catch (err) {
      console.warn("Failed to load best fantasy lineup:", err);
    } finally {
      setLoadingBest(false);
    }
  }, []);

  useEffect(() => {
    fetchBestFantasyTeam(scoringFormat);
  }, [scoringFormat, fetchBestFantasyTeam]);

  const analyzeMyTeam = useCallback(
    async (customText?: string, customFormat?: ScoringFormat) => {
      const textToSend = customText !== undefined ? customText : rosterText;
      const fmtToSend = customFormat || scoringFormat;
      if (!textToSend.trim()) {
        setAnalysisError("Add at least one player to your roster box first.");
        return;
      }
      setAnalysisError("");
      setAnalyzing(true);
      try {
        const res = await fetch("/api/fantasy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rosterText: textToSend,
            scoringFormat: fmtToSend,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setAnalysisError(data.error || "Could not analyze roster.");
        } else {
          setAnalysis(data);
        }
      } catch {
        setAnalysisError("Network error while analyzing your team. Try again.");
      } finally {
        setAnalyzing(false);
      }
    },
    [rosterText, scoringFormat]
  );

  // Auto-run initial analysis on mount so the full roster column is immediately populated
  useEffect(() => {
    analyzeMyTeam(SAMPLE_ROSTER.join("\n"), "ppr");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getActionBadgeStyle = (action: RosterColumnEntry["action"]) => {
    switch (action) {
      case "MUST START":
        return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
      case "START":
        return "bg-amber-500/20 text-amber-300 border-amber-500/40";
      case "FLEX START":
        return "bg-blue-500/20 text-blue-300 border-blue-500/40";
      case "INJURY ALERT":
        return "bg-red-500/20 text-red-300 border-red-500/40";
      default:
        return "bg-gray-800 text-gray-400 border-gray-700";
    }
  };

  const startersColumn = analysis?.fullRosterColumn.filter((p) => p.isStarter) || [];
  const benchColumn = analysis?.fullRosterColumn.filter((p) => !p.isStarter) || [];

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Header & Scoring Format Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="w-6 h-6 text-amber-400" />
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              100-Yards Fantasy Football HQ
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Live optimal fantasy football lineup with 2026 NFL stats + AI Head Coach roster column builder
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-gray-900/90 p-1 rounded-xl border border-gray-800">
            {(
              [
                { id: "ppr", label: "PPR" },
                { id: "half", label: "Half-PPR" },
                { id: "standard", label: "Standard" },
              ] as const
            ).map((fmt) => (
              <button
                key={fmt.id}
                onClick={() => {
                  setScoringFormat(fmt.id);
                  if (parsedRosterList.length > 0) {
                    analyzeMyTeam(rosterText, fmt.id);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                  scoringFormat === fmt.id
                    ? "bg-amber-500 text-black shadow-sm"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => fetchBestFantasyTeam(scoringFormat)}
            className="p-2 rounded-xl bg-gray-900 border border-gray-800 hover:border-amber-500/50 text-xs text-gray-300 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingBest ? "animate-spin text-amber-400" : ""}`} />
            <span className="hidden sm:inline">Live Stats {bestUpdatedAt}</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SECTION 1: BEST FANTASY FOOTBALL TEAM TO PLAY (OPTIMAL LINEUP)    */}
      {/* ================================================================= */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6 border border-amber-500/30 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-800">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <h3 className="text-lg sm:text-xl font-black text-white">
                Best Fantasy Football Team to Play This Week
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase">
                Live 2026 Stats
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Optimal {scoringFormat.toUpperCase()} starting 9 calculated directly from live NFL season statistical leaders
            </p>
          </div>

          <div className="px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-500/20 to-yellow-500/10 border border-amber-500/40 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              Projected Team Total
            </div>
            <div className="text-2xl font-black font-mono text-white">
              {bestTotalPts.toFixed(1)}{" "}
              <span className="text-xs font-bold text-amber-400">PTS</span>
            </div>
          </div>
        </div>

        {loadingBest && bestLineup.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <div
                key={n}
                className="h-28 rounded-2xl bg-gray-900/60 border border-gray-800 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {bestLineup.map(({ slot, player }) => (
              <div
                key={slot}
                className="p-4 rounded-2xl bg-gray-900/75 border border-gray-800 hover:border-amber-500/50 transition-all flex flex-col justify-between gap-2.5 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative w-12 h-12 rounded-full overflow-hidden bg-gray-800 border border-amber-500/40 flex-shrink-0">
                      <Image
                        src={player.avatarUrl}
                        alt={player.name}
                        fill
                        className="object-cover"
                        sizes="48px"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-amber-500 text-black font-black text-[10px] uppercase">
                          {slot}
                        </span>
                        <span className="text-[10px] font-bold text-gray-400">
                          {player.teamAbbr}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-black">
                          {player.grade}
                        </span>
                      </div>
                      <button
                        onClick={() => {
                          if (player.position !== "D/ST") {
                            onInspectPlayer?.({ name: player.name });
                          }
                        }}
                        className="font-extrabold text-sm text-white truncate mt-0.5 hover:text-amber-300 transition-colors text-left block cursor-pointer"
                        title={
                          player.position !== "D/ST"
                            ? `Inspect ${player.name} (40-yd dash, height, weight & stats)`
                            : player.name
                        }
                      >
                        {player.name}
                      </button>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="font-mono font-black text-lg text-amber-400">
                      {player.projectedWeeklyPts.toFixed(1)}
                    </div>
                    <div className="text-[9px] font-bold uppercase text-gray-500">
                      Proj Pts
                    </div>
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-gray-950/80 border border-gray-800/80 text-[11px] font-semibold text-gray-200 flex items-center justify-between gap-2">
                  <span className="truncate">{player.statsLine}</span>
                  <button
                    onClick={() => addPlayerToBox(player.name)}
                    title={`Add ${player.name} to My Fantasy Team Box`}
                    className="flex-shrink-0 px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-black text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    + My Team
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Quick Position Leaders Strip */}
        <div className="pt-3 border-t border-gray-800/80 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-amber-400" />
              Top Fantasy Performers by Position (Click to Add to Your Team)
            </span>
            <div className="flex items-center gap-1 bg-gray-950 p-1 rounded-xl border border-gray-800">
              {(["QB", "RB", "WR", "TE", "K", "DST"] as const).map((pos) => (
                <button
                  key={pos}
                  onClick={() => setActivePosTab(pos)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    activePosTab === pos
                      ? "bg-amber-500 text-black"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {pos === "DST" ? "D/ST" : pos}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(topByPosition[activePosTab] || []).map((p, idx) => (
              <div
                key={p.id}
                className="p-2.5 rounded-xl bg-gray-950/70 border border-gray-800 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-xs font-bold text-gray-500 w-4">
                    #{idx + 1}
                  </span>
                  <div className="w-8 h-8 relative rounded-full overflow-hidden bg-gray-800 flex-shrink-0">
                    <Image
                      src={p.avatarUrl}
                      alt={p.name}
                      fill
                      className="object-cover"
                      sizes="32px"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white truncate">
                      {p.name}{" "}
                      <span className="text-[10px] text-amber-400 font-bold">
                        {p.teamAbbr}
                      </span>
                    </div>
                    <div className="text-[10px] text-gray-400 truncate">
                      {p.statsLine}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="font-mono text-xs font-black text-emerald-400">
                    {p.projectedWeeklyPts.toFixed(1)}
                  </span>
                  <button
                    onClick={() => addPlayerToBox(p.name)}
                    className="p-1 rounded-lg bg-gray-800 hover:bg-amber-500 text-amber-300 hover:text-black transition-colors cursor-pointer"
                    title={`Add ${p.name} to your roster`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SECTION 2: PUT YOUR WHOLE TEAM BOX + AI FULL ROSTER COLUMN        */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT PANEL (5 COLS): ENTER YOUR WHOLE FANTASY TEAM BOX */}
        <div className="relative z-20 lg:col-span-5 glass-panel rounded-3xl p-5 sm:p-6 border border-gray-800 space-y-4">
          <div className="pb-3 border-b border-gray-800 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg font-black text-white">
                  Enter Your Whole Fantasy Team
                </h3>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {parsedRosterList.length} Players
              </span>
            </div>
            <p className="text-xs text-gray-400">
              Search and add players below OR type/paste your whole roster into the box. Our AI Coach will build your optimal full-roster column and tell you exactly who to start and sit.
            </p>
          </div>

          {/* Search & Quick-Add Any NFL Player or D/ST */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={playerSearch}
              onChange={(e) => setPlayerSearch(e.target.value)}
              placeholder="Search any NFL player or D/ST to add (e.g. Bo Nix, Gibbs)..."
              className="w-full bg-gray-950 border border-gray-700 focus:border-amber-400 rounded-xl pl-9 pr-3 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none"
            />

            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-[#0b101d] border-2 border-amber-500/60 rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.9)] overflow-hidden divide-y divide-gray-800">
                {searchResults.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addPlayerToBox(p.name)}
                    className="w-full px-3 py-2 hover:bg-amber-500/15 flex items-center justify-between text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 relative rounded-full overflow-hidden bg-gray-800 flex-shrink-0">
                        <Image
                          src={p.avatarUrl}
                          alt={p.name}
                          fill
                          className="object-cover"
                          sizes="28px"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {p.name}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          {p.position} • {p.teamAbbr}
                          {p.status !== "Active" ? ` • ${p.status}` : ""}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-black text-amber-400 flex items-center gap-0.5 flex-shrink-0">
                      <Plus className="w-3 h-3" /> Add
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Preset Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setRosterText(SAMPLE_ROSTER.join("\n"))}
              className="px-2.5 py-1 rounded-lg bg-gray-900 border border-gray-800 hover:border-amber-500/40 text-[11px] font-semibold text-gray-300 hover:text-amber-300 cursor-pointer"
            >
              Load Sample Roster
            </button>
            <button
              onClick={() => setRosterText(BRONCOS_STACK_ROSTER.join("\n"))}
              className="px-2.5 py-1 rounded-lg bg-gray-900 border border-gray-800 hover:border-amber-500/40 text-[11px] font-semibold text-gray-300 hover:text-amber-300 cursor-pointer"
            >
              Load Broncos Stack
            </button>
            <button
              onClick={() => setRosterText("")}
              className="px-2.5 py-1 rounded-lg bg-gray-900 border border-gray-800 hover:border-red-500/40 text-[11px] font-semibold text-gray-400 hover:text-red-400 flex items-center gap-1 cursor-pointer ml-auto"
            >
              <Trash2 className="w-3 h-3" /> Clear
            </button>
          </div>

          {/* Whole-Team Textarea Box */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block">
              Your Whole Team Roster Box (One player per line or comma-separated)
            </label>
            <textarea
              value={rosterText}
              onChange={(e) => setRosterText(e.target.value)}
              rows={9}
              placeholder={"Bo Nix\nJahmyr Gibbs\nSaquon Barkley\nJustin Jefferson\nCourtland Sutton\nEvan Engram\nWil Lutz\nDenver Broncos D/ST"}
              className="w-full bg-gray-950 border border-gray-700 focus:border-amber-400 rounded-2xl p-3.5 text-xs sm:text-sm text-white font-medium placeholder-gray-600 focus:outline-none leading-relaxed resize-y"
            />
          </div>

          {/* Current Roster Chips */}
          {parsedRosterList.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
              {parsedRosterList.map((name, i) => (
                <span
                  key={`${name}-${i}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-800 text-[11px] text-gray-200 font-semibold"
                >
                  <span>{name}</span>
                  <button
                    onClick={() => removePlayerFromBox(name)}
                    className="text-gray-500 hover:text-red-400 cursor-pointer"
                    title={`Remove ${name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {analysisError && (
            <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {analysisError}
            </div>
          )}

          {/* Analyze CTA */}
          <button
            onClick={() => analyzeMyTeam()}
            disabled={analyzing || parsedRosterList.length === 0}
            className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-xl shadow-amber-500/20 transition-all hover:scale-[1.01] cursor-pointer disabled:opacity-50"
          >
            <Sparkles className={`w-4 h-4 fill-black ${analyzing ? "animate-spin" : ""}`} />
            <span>
              {analyzing
                ? "AI Coach Analyzing Your Full Roster..."
                : "AI Coach: Tell Me How to Play My Team"}
            </span>
          </button>
        </div>

        {/* RIGHT COLUMN (7 COLS): AI FULL-ROSTER PLAYBOOK COLUMN */}
        <div className="lg:col-span-7 glass-panel rounded-3xl p-5 sm:p-6 border border-amber-500/30 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-gray-800">
            <div>
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg sm:text-xl font-black text-white">
                  AI Full-Roster Playbook Column
                </h3>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                Your complete roster organized slot-by-slot with Start/Sit instructions & projections
              </p>
            </div>

            {analysis && (
              <div className="flex items-center gap-2.5">
                <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-center">
                  <div className="text-[9px] font-bold uppercase text-emerald-300">
                    Grade
                  </div>
                  <div className="text-lg font-black text-white leading-none">
                    {analysis.rosterGrade}
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-center">
                  <div className="text-[9px] font-bold uppercase text-amber-300">
                    Proj Total
                  </div>
                  <div className="text-lg font-black font-mono text-white leading-none">
                    {analysis.projectedStarterTotal.toFixed(1)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {analyzing && !analysis ? (
            <div className="py-16 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
              <p className="text-sm text-gray-300 font-semibold">
                AI Head Coach is evaluating every player on your roster...
              </p>
            </div>
          ) : analysis ? (
            <div className="space-y-5">
              {/* AI Head Coach Gameplan Summary */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#141c2f] to-[#0c111d] border border-amber-500/30 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-amber-400">
                  <Zap className="w-4 h-4 fill-amber-400" />
                  <span>How to Play Your Team This Week ({analysis.format.toUpperCase()})</span>
                </div>
                <p className="text-xs sm:text-sm text-gray-200 leading-relaxed">
                  {analysis.coachSummary}
                </p>

                <div className="space-y-1.5 pt-1">
                  {analysis.howToPlaySteps.map((step, i) => (
                    <div
                      key={i}
                      className="text-xs text-gray-300 flex items-start gap-2"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                      <span>{step}</span>
                    </div>
                  ))}
                </div>

                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-start gap-2">
                  <Shield className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-amber-300">Waiver / Roster Tip:</strong>{" "}
                    {analysis.waiverTip}
                  </span>
                </div>
              </div>

              {/* FULL ROSTER VERTICAL COLUMN: STARTERS */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                  <span className="text-xs font-black uppercase tracking-wider text-emerald-300">
                    Optimal Starting Lineup ({startersColumn.length} Starters)
                  </span>
                  <span className="text-[11px] font-mono font-bold text-amber-300">
                    {analysis.projectedStarterTotal.toFixed(1)} Proj Pts
                  </span>
                </div>

                <div className="space-y-2">
                  {startersColumn.map((row, idx) => (
                    <div
                      key={`${row.slot}-${row.name}-${idx}`}
                      className="p-3.5 rounded-2xl bg-gray-900/80 border border-gray-800 hover:border-amber-500/40 transition-all space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-12 text-center py-1 rounded-lg bg-amber-500 text-black font-black text-[11px] uppercase flex-shrink-0">
                            {row.slot}
                          </span>
                          <div className="w-9 h-9 relative rounded-full overflow-hidden bg-gray-800 border border-gray-700 flex-shrink-0">
                            <Image
                              src={row.avatarUrl}
                              alt={row.name}
                              fill
                              className="object-cover"
                              sizes="36px"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                onClick={() => {
                                  if (row.position !== "D/ST") {
                                    onInspectPlayer?.({ name: row.name });
                                  }
                                }}
                                className="font-extrabold text-sm text-white hover:text-amber-300 transition-colors cursor-pointer"
                                title={`View ${row.name} full scouting profile & 40-yard dash`}
                              >
                                {row.name}
                              </button>
                              <span className="text-[10px] font-bold text-gray-400 bg-gray-800 px-1.5 py-0.5 rounded">
                                {row.position} • {row.teamAbbr}
                              </span>
                              {row.status !== "Active" && (
                                <span className="text-[10px] font-black text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded">
                                  {row.status}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-400 truncate max-w-md">
                              {row.statsLine}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 flex-shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${getActionBadgeStyle(
                              row.action
                            )}`}
                          >
                            {row.action}
                          </span>
                          <div className="text-right min-w-[50px]">
                            <div className="font-mono font-black text-base text-amber-300">
                              {row.projectedPts.toFixed(1)}
                            </div>
                            <div className="text-[9px] uppercase text-gray-500 font-bold">
                              Proj
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="pl-15 text-xs text-gray-300 bg-gray-950/60 border border-gray-800/70 rounded-xl px-3 py-2">
                        <span className="text-amber-400 font-bold mr-1">AI Playbook:</span>
                        {row.advice}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* FULL ROSTER VERTICAL COLUMN: BENCH / IR */}
              {benchColumn.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-gray-900 border border-gray-800">
                    <span className="text-xs font-black uppercase tracking-wider text-gray-400">
                      Bench & IR Stashes ({benchColumn.length} Players)
                    </span>
                    <span className="text-[10px] font-semibold text-gray-500">
                      Sit / Monitor
                    </span>
                  </div>

                  <div className="space-y-2">
                    {benchColumn.map((row, idx) => (
                      <div
                        key={`bench-${row.name}-${idx}`}
                        className={`p-3 rounded-2xl border transition-all space-y-1.5 ${
                          row.action === "INJURY ALERT"
                            ? "bg-red-950/20 border-red-500/30"
                            : "bg-gray-950/60 border-gray-800/80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-12 text-center py-1 rounded-lg font-black text-[10px] uppercase flex-shrink-0 ${
                                row.action === "INJURY ALERT"
                                  ? "bg-red-500/20 text-red-300 border border-red-500/40"
                                  : "bg-gray-800 text-gray-400"
                              }`}
                            >
                              {row.slot}
                            </span>
                            <div className="w-8 h-8 relative rounded-full overflow-hidden bg-gray-800 flex-shrink-0">
                              <Image
                                src={row.avatarUrl}
                                alt={row.name}
                                fill
                                className="object-cover"
                                sizes="32px"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-sm text-gray-200">
                                  {row.name}
                                </span>
                                <span className="text-[10px] font-bold text-gray-400 bg-gray-900 px-1.5 py-0.5 rounded">
                                  {row.position} • {row.teamAbbr}
                                </span>
                                {row.status !== "Active" && (
                                  <span className="text-[10px] font-black text-red-300 bg-red-500/15 border border-red-500/30 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                                    <AlertTriangle className="w-2.5 h-2.5" /> {row.status}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-500 truncate max-w-md">
                                {row.statsLine}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 flex-shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${getActionBadgeStyle(
                                row.action
                              )}`}
                            >
                              {row.action}
                            </span>
                            <span className="font-mono font-bold text-sm text-gray-400 min-w-[40px] text-right">
                              {row.projectedPts.toFixed(1)}
                            </span>
                          </div>
                        </div>

                        <div className="text-[11px] text-gray-400 px-2">
                          <span className="text-gray-300 font-semibold mr-1">Coach Note:</span>
                          {row.advice}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-gray-400">
              Enter your fantasy players on the left and click{" "}
              <strong className="text-amber-300">AI Coach: Tell Me How to Play My Team</strong> to see your full-roster column!
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
