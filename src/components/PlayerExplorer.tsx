"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Image from "next/image";
import {
  Search,
  Zap,
  Ruler,
  Scale,
  Timer,
  GraduationCap,
  Award,
  MapPin,
  BarChart2,
  Calendar,
  Newspaper,
  ExternalLink,
  BookOpen,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  Activity,
} from "lucide-react";
import { NFL_TEAMS } from "@/lib/nfl-teams";

interface PlayerProfileData {
  bio: {
    fullName: string;
    jersey: string;
    position: string;
    positionFull: string;
    isPlaceKicker?: boolean;
    teamId: string;
    teamAbbr: string;
    teamName: string;
    teamLogo: string;
    primaryColor: string;
    avatarUrl: string;
    status: string;
    height: string;
    weight: string;
    age: number | null;
    dob: string;
    birthPlace: string;
    college: string;
    draft: string;
    experience: string;
  };
  combine: {
    fortyYardDash: string;
    fortySeconds: number;
    fortySource: string;
    verticalJump?: string;
    broadJump?: string;
    archetype: string;
    speedRating: number;
  };
  positionMetric?: {
    label: string;
    value: string;
    detail: string;
  };
  injuryReport?: {
    status: string;
    shortCode: string;
    bodyPart: string;
    detail: string;
    returnDate: string;
    shortComment: string;
    longComment: string;
    updatedDate: string;
  } | null;
  seasonStats: {
    title: string;
    labels: string[];
    regularSeason: string[];
    projected: string[];
  } | null;
  gameLog: {
    eventId: string;
    date: string;
    opponent: string;
    opponentLogo: string;
    result: string;
    score: string;
    labels: string[];
    stats: string[];
  }[];
  rotowire: { headline: string; story: string } | null;
  news: { headline: string; description: string; published: string; link: string }[];
  thingsToKnow: string[];
  scoutingSummary: string;
  updatedAt: string;
}

interface PlayerExplorerProps {
  initialPlayer?: { id?: string; name?: string } | null;
  onSelectTeam?: (teamId: string) => void;
}

const FEATURED_STARS = [
  "Bo Nix",
  "Pat Surtain II",
  "Jaylen Waddle",
  "Courtland Sutton",
  "Jahmyr Gibbs",
  "Jaxon Smith-Njigba",
  "Justin Jefferson",
  "CeeDee Lamb",
  "Josh Allen",
  "Lamar Jackson",
  "Patrick Mahomes",
  "Xavier Worthy",
];

export default function PlayerExplorer({
  initialPlayer = null,
  onSelectTeam,
}: PlayerExplorerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [selectedQuery, setSelectedQuery] = useState<{ id?: string; name?: string }>(
    initialPlayer || { name: "Bo Nix" }
  );
  const [profile, setProfile] = useState<PlayerProfileData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [liveSearchResults, setLiveSearchResults] = useState<
    {
      id: string;
      name: string;
      position: string;
      isPlaceKicker?: boolean;
      number: number;
      teamId: string;
      teamAbbr: string;
      teamName: string;
      avatarUrl: string;
      status: string;
    }[]
  >([]);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  // Live ESPN player search for Free Agents, Practice Squad, and veterans not on 53-man active rosters (e.g. Aaron Rodgers, Tyreek Hill)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setLiveSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/player?search=${encodeURIComponent(q)}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.results)) {
            setLiveSearchResults(data.results);
          }
        }
      } catch {
        // keep local results
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Close dropdown only when clicking outside the search container
  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, []);

  useEffect(() => {
    if (initialPlayer && (initialPlayer.id || initialPlayer.name)) {
      setSelectedQuery(initialPlayer);
    }
  }, [initialPlayer]);

  // All 2,122 NFL players searchable instantaneously
  const allPlayers = useMemo(() => {
    return NFL_TEAMS.flatMap((team) =>
      team.starPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        position: p.position,
        number: p.number,
        teamId: team.id,
        teamAbbr: team.abbreviation,
        teamName: `${team.city} ${team.name}`,
        avatarUrl: p.avatarUrl,
        status: p.status || "Active",
      }))
    );
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allPlayers.slice(0, 10);
    const localMatches = allPlayers.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.teamAbbr.toLowerCase() === q ||
        p.teamName.toLowerCase().includes(q) ||
        p.position.toLowerCase() === q ||
        String(p.number) === q
    );

    // Merge live ESPN results (Free Agents, Practice Squad, veterans) without duplicates
    const liveByName = new Map(liveSearchResults.map((lp) => [lp.name.toLowerCase(), lp]));
    const seenNames = new Set(localMatches.map((p) => p.name.toLowerCase()));
    const merged: {
      id: string;
      name: string;
      position: string;
      isPlaceKicker?: boolean;
      number: number;
      teamId: string;
      teamAbbr: string;
      teamName: string;
      avatarUrl: string;
      status: string;
    }[] = localMatches.map((p) => ({
      ...p,
      isPlaceKicker: liveByName.get(p.name.toLowerCase())?.isPlaceKicker || false,
    }));
    for (const liveP of liveSearchResults) {
      if (!seenNames.has(liveP.name.toLowerCase())) {
        seenNames.add(liveP.name.toLowerCase());
        merged.push(liveP);
      }
    }
    return merged.slice(0, 14);
  }, [searchQuery, allPlayers, liveSearchResults]);

  const fetchPlayerProfile = useCallback(async (query: { id?: string; name?: string }) => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++requestSeqRef.current;

    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.id) params.set("id", query.id);
      if (query.name) params.set("name", query.name);
      const res = await fetch(`/api/player?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (res.ok && reqId === requestSeqRef.current) {
        const data: PlayerProfileData = await res.json();
        setProfile(data);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        console.warn("Player profile fetch failed:", err);
      }
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchPlayerProfile(selectedQuery);
  }, [selectedQuery, fetchPlayerProfile]);

  const handlePickPlayer = (p: { id?: string; name: string }) => {
    setIsDropdownOpen(false);
    setSearchQuery("");
    setSelectedQuery({ id: p.id, name: p.name });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Search Header Bar */}
      <div className="relative z-30 glass-panel rounded-3xl p-5 sm:p-6 border border-amber-500/30 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-amber-400" />
              <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                100-Yards NFL Player Scouting Lab
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 mt-0.5">
              Search any of the {allPlayers.length.toLocaleString()} NFL players for their 40-yard dash, height, weight, 2026 stats, game logs & scouting report
            </p>
          </div>

          <button
            onClick={() => fetchPlayerProfile(selectedQuery)}
            className="self-start md:self-auto px-3 py-1.5 rounded-xl bg-gray-900 border border-gray-800 hover:border-amber-500/40 text-xs text-gray-300 hover:text-amber-300 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-amber-400" : ""}`} />
            <span>{profile?.updatedAt ? `Synced ${profile.updatedAt}` : "Sync Live"}</span>
          </button>
        </div>

        {/* Big Search Input */}
        <div ref={searchContainerRef} className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setIsDropdownOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && searchResults.length > 0) {
                e.preventDefault();
                handlePickPlayer({ id: searchResults[0].id, name: searchResults[0].name });
              } else if (e.key === "Escape") {
                setIsDropdownOpen(false);
              }
            }}
            placeholder="Search any NFL player by name, team, position, or # (e.g. Bo Nix, Pat Surtain II, Xavier Worthy)..."
            className="w-full bg-gray-950 border border-gray-700 focus:border-amber-400 rounded-2xl pl-10 pr-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none shadow-inner"
          />

          {isDropdownOpen && searchResults.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-2 z-50 bg-[#0b101d] border-2 border-amber-500/60 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.9)] overflow-hidden max-h-80 overflow-y-auto divide-y divide-gray-800">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handlePickPlayer({ id: p.id, name: p.name })}
                  className="w-full px-4 py-2.5 hover:bg-amber-500/15 flex items-center justify-between text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 relative rounded-full overflow-hidden bg-gray-800 border border-gray-700 flex-shrink-0">
                      <Image
                        src={p.avatarUrl}
                        alt={p.name}
                        fill
                        className="object-cover"
                        sizes="36px"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-extrabold text-sm text-white truncate">
                          {p.name}
                        </span>
                        {p.isPlaceKicker && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[9px] font-black uppercase tracking-wider text-amber-300 flex-shrink-0">
                            Place Kicker
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-gray-400">
                        {p.teamName} • {p.number > 0 ? `#${p.number} ` : ""}{p.position}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-amber-400 flex-shrink-0">
                    Inspect Profile →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Quick Featured Player Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 flex-shrink-0 mr-1">
            Popular:
          </span>
          {FEATURED_STARS.map((name) => {
            const isSelected = profile?.bio.fullName.toLowerCase() === name.toLowerCase();
            return (
              <button
                key={name}
                onClick={() => handlePickPlayer({ name })}
                className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition-all flex-shrink-0 cursor-pointer ${
                  isSelected
                    ? "bg-amber-500 text-black border-amber-400"
                    : "bg-gray-900/80 text-gray-300 border-gray-800 hover:border-amber-500/40 hover:text-amber-300"
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && !profile ? (
        <div className="glass-panel rounded-3xl p-12 border border-gray-800 text-center space-y-3">
          <Sparkles className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
          <p className="text-sm text-gray-300 font-semibold">
            Loading live measurables, 40-yard dash, 2026 stats & scouting profile...
          </p>
        </div>
      ) : profile ? (
        <div className={`relative z-10 space-y-6 transition-opacity duration-150 ${loading ? "opacity-60" : "opacity-100"}`}>
          {loading && (
            <div className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-300">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>Loading {selectedQuery.name || "player"} scouting profile...</span>
            </div>
          )}
          {/* 1. PLAYER HERO CARD + MEASURABLES */}
          <div
            className="relative overflow-hidden rounded-3xl border border-gray-800 p-6 sm:p-8 shadow-2xl"
            style={{
              background: `linear-gradient(135deg, ${profile.bio.primaryColor}35 0%, #0d121d 60%, #090b10 100%)`,
            }}
          >
            {/* Watermark Team Logo */}
            <div className="absolute -top-10 -right-10 w-64 h-64 opacity-10 pointer-events-none">
              <Image
                src={profile.bio.teamLogo}
                alt={profile.bio.teamName}
                fill
                className="object-contain"
                sizes="256px"
              />
            </div>

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              {/* Left: Headshot + Identity */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden bg-gray-900/90 border-2 border-amber-400/60 shadow-2xl flex-shrink-0">
                  <Image
                    src={profile.bio.avatarUrl}
                    alt={profile.bio.fullName}
                    fill
                    className="object-cover"
                    sizes="112px"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-lg bg-amber-500 text-black font-black text-xs uppercase">
                      #{profile.bio.jersey || "NFL"} • {profile.bio.position}
                    </span>
                    <button
                      onClick={() => onSelectTeam?.(profile.bio.teamId)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-gray-900/80 border border-gray-700 hover:border-amber-400 text-xs font-bold text-gray-200 cursor-pointer"
                    >
                      <img
                        src={profile.bio.teamLogo}
                        alt={profile.bio.teamAbbr}
                        className="w-4 h-4 object-contain"
                      />
                      <span>{profile.bio.teamName}</span>
                    </button>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-black uppercase border ${
                        profile.bio.status === "Active"
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                          : "bg-red-500/20 text-red-300 border-red-500/30"
                      }`}
                    >
                      {profile.bio.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                      {profile.bio.fullName}
                    </h1>
                    {profile.bio.isPlaceKicker && (
                      <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-300 text-xs font-black uppercase tracking-wider">
                        Place Kicker
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-300 font-bold">
                    <Zap className="w-4 h-4 fill-amber-400 text-amber-400" />
                    <span>{profile.combine.archetype}</span>
                  </div>
                </div>
              </div>

              {/* Right: Highlighted 40-Yard Dash, Position Stat & Height/Weight Quick Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-3.5 lg:w-auto">
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-500/20 to-amber-600/5 border border-amber-500/50 text-center min-w-[105px]">
                  <div className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider text-amber-300">
                    <Timer className="w-3.5 h-3.5" /> 40-Yard
                  </div>
                  <div className="text-2xl sm:text-3xl font-black font-mono text-white mt-1">
                    {profile.combine.fortyYardDash}
                  </div>
                  <div className="text-[9px] text-amber-300/80 font-semibold mt-0.5">
                    SPD {profile.combine.speedRating}/99
                  </div>
                </div>

                {profile.positionMetric && (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-600/5 border border-emerald-500/50 text-center min-w-[115px]">
                    <div className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider text-emerald-300 whitespace-nowrap">
                      <Activity className="w-3.5 h-3.5 flex-shrink-0" /> {profile.positionMetric.label}
                    </div>
                    <div className="text-2xl sm:text-3xl font-black font-mono text-white mt-1">
                      {profile.positionMetric.value}
                    </div>
                    <div
                      className="text-[9px] text-emerald-300/85 font-semibold mt-0.5 truncate"
                      title={profile.positionMetric.detail}
                    >
                      {profile.positionMetric.detail}
                    </div>
                  </div>
                )}

                <div className="p-3.5 rounded-2xl bg-gray-900/80 border border-gray-800 text-center min-w-[95px]">
                  <div className="flex items-center justify-center gap-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    <Ruler className="w-3.5 h-3.5 text-blue-400" /> Height
                  </div>
                  <div className="text-2xl sm:text-3xl font-black font-mono text-white mt-1">
                    {profile.bio.height}
                  </div>
                  <div className="text-[9px] text-gray-400 font-semibold mt-0.5">
                    {profile.bio.positionFull}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-gray-900/80 border border-gray-800 text-center min-w-[100px]">
                  <div className="flex items-center justify-center gap-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    <Scale className="w-3.5 h-3.5 text-emerald-400" /> Weight
                  </div>
                  <div className="text-2xl sm:text-3xl font-black font-mono text-white mt-1">
                    {profile.bio.weight.replace(" lbs", "")}
                  </div>
                  <div className="text-[9px] text-gray-400 font-semibold mt-0.5">
                    LBS
                  </div>
                </div>
              </div>
            </div>

            {/* Bio Details Strip */}
            <div className="relative z-10 mt-6 pt-5 border-t border-gray-800/80 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-gray-950/60 border border-gray-800/80">
                <div className="text-[10px] text-gray-400 uppercase font-bold flex items-center gap-1">
                  <GraduationCap className="w-3 h-3 text-amber-400" /> College
                </div>
                <div className="font-bold text-white mt-0.5 truncate">{profile.bio.college}</div>
              </div>

              <div className="p-2.5 rounded-xl bg-gray-950/60 border border-gray-800/80">
                <div className="text-[10px] text-gray-400 uppercase font-bold flex items-center gap-1">
                  <Award className="w-3 h-3 text-amber-400" /> NFL Draft
                </div>
                <div className="font-bold text-white mt-0.5 truncate" title={profile.bio.draft}>
                  {profile.bio.draft}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-gray-950/60 border border-gray-800/80">
                <div className="text-[10px] text-gray-400 uppercase font-bold">Age / Experience</div>
                <div className="font-bold text-white mt-0.5">
                  {profile.bio.age ? `${profile.bio.age} yrs` : "Active"} • {profile.bio.experience}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-gray-950/60 border border-gray-800/80">
                <div className="text-[10px] text-gray-400 uppercase font-bold flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-amber-400" /> Birthplace
                </div>
                <div className="font-bold text-white mt-0.5 truncate">
                  {profile.bio.birthPlace || "USA"}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-gray-950/60 border border-gray-800/80">
                <div className="text-[10px] text-gray-400 uppercase font-bold">Vertical / Broad</div>
                <div className="font-bold text-white mt-0.5">
                  {profile.combine.verticalJump || "—"} / {profile.combine.broadJump || "—"}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-gray-950/60 border border-gray-800/80">
                <div className="text-[10px] text-gray-400 uppercase font-bold">40-Yd Source</div>
                <div className="font-bold text-emerald-400 mt-0.5 truncate">
                  {profile.combine.fortySource === "Official NFL Combine / Pro Day"
                    ? "Combine / Pro Day"
                    : "Est. Speed Profile"}
                </div>
              </div>
            </div>
          </div>

          {/* 1.5 OFFICIAL NFL INJURY STATUS BANNER (IR / OUT / DOUBTFUL / QUESTIONABLE) */}
          {profile.injuryReport && (
            <div
              className={`rounded-2xl p-4 sm:p-5 border space-y-2 ${
                profile.injuryReport.shortCode === "IR" ||
                profile.injuryReport.shortCode === "OUT" ||
                profile.injuryReport.shortCode === "PUP"
                  ? "bg-red-950/35 border-red-500/50"
                  : "bg-amber-950/30 border-amber-500/40"
              }`}
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`w-5 h-5 flex-shrink-0 ${
                      profile.injuryReport.shortCode === "IR" ||
                      profile.injuryReport.shortCode === "OUT"
                        ? "text-red-400"
                        : "text-amber-400"
                    }`}
                  />
                  <span className="font-black text-sm uppercase tracking-wider text-white">
                    Official Injury Designation: {profile.injuryReport.status}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-gray-900/90 border border-gray-700 text-xs font-bold text-amber-300">
                    {profile.injuryReport.bodyPart}
                    {profile.injuryReport.detail ? ` — ${profile.injuryReport.detail}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs text-gray-300">
                  {profile.injuryReport.returnDate && (
                    <span className="font-bold text-red-300">
                      Est. Return: {profile.injuryReport.returnDate}
                    </span>
                  )}
                  <span className="text-gray-400">Updated {profile.injuryReport.updatedDate}</span>
                </div>
              </div>
              {(profile.injuryReport.shortComment || profile.injuryReport.longComment) && (
                <p className="text-xs sm:text-sm text-gray-200 leading-relaxed">
                  {profile.injuryReport.shortComment || profile.injuryReport.longComment}
                </p>
              )}
            </div>
          )}

          {/* 2. THINGS YOU NEED TO KNOW + SPEED BAR */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 glass-panel rounded-2xl p-5 sm:p-6 border border-amber-500/30 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-800">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-amber-400" />
                  <h3 className="font-black text-base sm:text-lg text-white">
                    Things You Need to Know About {profile.bio.fullName}
                  </h3>
                </div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Scouting Brief
                </span>
              </div>

              <p className="text-sm text-gray-200 leading-relaxed bg-gray-950/70 p-4 rounded-xl border border-gray-800">
                {profile.scoutingSummary}
              </p>

              <div className="space-y-2">
                {profile.thingsToKnow.map((point, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-gray-900/70 border border-gray-800/90 text-xs sm:text-sm text-gray-200 flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>

              {profile.rotowire?.story && (
                <div className="p-3.5 rounded-xl bg-blue-950/25 border border-blue-500/30 space-y-1">
                  <div className="text-[11px] font-black uppercase tracking-wider text-blue-300">
                    Latest Live Scouting Report
                  </div>
                  <p className="text-xs text-gray-300 leading-relaxed">
                    {profile.rotowire.story}
                  </p>
                </div>
              )}
            </div>

            {/* Athletic Speed Meter & News Sidebar */}
            <div className="space-y-6">
              {/* Athletic Profile Card */}
              <div className="glass-panel rounded-2xl p-5 border border-gray-800 space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-gray-800">
                  <Timer className="w-4 h-4 text-amber-400" />
                  <h3 className="font-extrabold text-sm text-white uppercase tracking-wider">
                    Athletic Speed Profile
                  </h3>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-gray-400">40-Yard Dash Speed Rating</span>
                    <span className="text-amber-400 font-mono font-black">
                      {profile.combine.speedRating} / 99
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-gray-900 overflow-hidden border border-gray-800">
                    <div
                      className="h-full bg-gradient-to-r from-amber-500 via-yellow-400 to-emerald-400 transition-all duration-700"
                      style={{ width: `${profile.combine.speedRating}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-gray-500 font-mono">
                    <span>5.20s</span>
                    <span className="text-white font-bold">
                      {profile.combine.fortyYardDash}
                    </span>
                    <span>4.21s (NFL Record)</span>
                  </div>
                </div>

                <div className="text-[11px] text-gray-400 bg-gray-950/70 p-3 rounded-xl border border-gray-800">
                  <strong className="text-gray-200">Source:</strong>{" "}
                  {profile.combine.fortySource}
                </div>
              </div>

              {/* Latest Player News */}
              <div className="glass-panel rounded-2xl p-5 border border-gray-800 space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-gray-800">
                  <Newspaper className="w-4 h-4 text-blue-400" />
                  <h3 className="font-extrabold text-sm text-white uppercase tracking-wider">
                    Latest Player Wire
                  </h3>
                </div>

                {profile.news.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No recent breaking articles listed for {profile.bio.fullName}.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {profile.news.map((item, idx) => (
                      <a
                        key={idx}
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block p-3 rounded-xl bg-gray-900/70 hover:bg-gray-800/80 border border-gray-800 hover:border-amber-500/40 transition-all space-y-1 group"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-white group-hover:text-amber-300 line-clamp-2">
                            {item.headline}
                          </span>
                          <ExternalLink className="w-3 h-3 text-gray-500 flex-shrink-0 mt-0.5" />
                        </div>
                        <div className="text-[10px] text-gray-500">{item.published}</div>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3. LIVE 2026 SEASON STATS TABLE */}
          {profile.seasonStats && (
            <div className="glass-panel rounded-2xl p-5 sm:p-6 border border-gray-800 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-800">
                <div className="flex items-center gap-2">
                  <BarChart2 className="w-5 h-5 text-amber-400" />
                  <h3 className="font-black text-base sm:text-lg text-white">
                    {profile.seasonStats.title} — Live Season & Projected Stats
                  </h3>
                </div>
                <span className="text-xs text-emerald-400 font-semibold">Official ESPN Feed</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 font-mono uppercase">
                      <th className="py-2.5 px-3 font-bold">Split</th>
                      {profile.seasonStats.labels.map((lbl, i) => (
                        <th key={`${lbl}-${i}`} className="py-2.5 px-2.5 font-bold text-right">
                          {lbl}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 font-mono">
                    <tr className="bg-amber-500/5">
                      <td className="py-3 px-3 font-sans font-extrabold text-amber-300 whitespace-nowrap">
                        2026 Regular Season
                      </td>
                      {profile.seasonStats.regularSeason.map((val, i) => (
                        <td key={i} className="py-3 px-2.5 text-right font-bold text-white">
                          {val}
                        </td>
                      ))}
                    </tr>
                    {profile.seasonStats.projected.length > 0 && (
                      <tr>
                        <td className="py-3 px-3 font-sans font-bold text-gray-400 whitespace-nowrap">
                          Full-Season Projected
                        </td>
                        {profile.seasonStats.projected.map((val, i) => (
                          <td key={i} className="py-3 px-2.5 text-right text-gray-300">
                            {val}
                          </td>
                        ))}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. RECENT 5-GAME LOG */}
          {profile.gameLog.length > 0 && (
            <div className="glass-panel rounded-2xl p-5 sm:p-6 border border-gray-800 space-y-4">
              <div className="flex items-center gap-2 pb-3 border-b border-gray-800">
                <Calendar className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-base sm:text-lg text-white">
                  Recent 5-Game Performance Log
                </h3>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 font-mono uppercase">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Matchup</th>
                      <th className="py-2 px-3">Result</th>
                      {profile.gameLog[0].labels.map((lbl, i) => (
                        <th key={`${lbl}-${i}`} className="py-2 px-2 text-right">
                          {lbl}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 font-mono">
                    {profile.gameLog.map((row) => (
                      <tr key={row.eventId} className="hover:bg-gray-900/60">
                        <td className="py-2.5 px-3 font-sans text-gray-400 whitespace-nowrap">
                          {row.date}
                        </td>
                        <td className="py-2.5 px-3 font-sans font-bold text-white whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <img
                              src={row.opponentLogo}
                              alt={row.opponent}
                              className="w-4 h-4 object-contain"
                            />
                            <span>{row.opponent}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                              row.result === "W"
                                ? "bg-emerald-500/20 text-emerald-400"
                                : "bg-red-500/20 text-red-400"
                            }`}
                          >
                            {row.result} {row.score}
                          </span>
                        </td>
                        {row.stats.map((val, i) => (
                          <td key={i} className="py-2.5 px-2 text-right text-gray-200">
                            {val}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
