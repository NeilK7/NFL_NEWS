import { NextResponse } from "next/server";
import { NFL_TEAMS } from "@/lib/nfl-teams";
import { TEAM_STATS_DATA, getTeamStats } from "@/lib/team-stats";
import { callFireworksAI } from "@/lib/fireworks";
import { checkRateLimit, readJsonBodyWithLimit, sanitizeText } from "@/lib/security";

export const dynamic = "force-dynamic";

type ScoringFormat = "ppr" | "half" | "standard";

interface LiveLeaderPlayer {
  id: string;
  name: string;
  position: string;
  teamAbbr: string;
  teamId: string;
  avatarUrl: string;
  status: string;
  passingYards: number;
  passingTDs: number;
  rushingYards: number;
  rushingTDs: number;
  receivingYards: number;
  receptions: number;
  receivingTDs: number;
  kickingPoints: number;
  statsLine: string;
  seasonFantasyPts: number;
  projectedWeeklyPts: number;
  grade: string;
  reason: string;
}

const GAMES_PLAYED_EST = 12;

function calcFantasyPoints(
  p: {
    passingYards: number;
    passingTDs: number;
    rushingYards: number;
    rushingTDs: number;
    receivingYards: number;
    receptions: number;
    receivingTDs: number;
    kickingPoints: number;
    position: string;
  },
  format: ScoringFormat
): number {
  if (p.position === "PK" || p.position === "K") {
    return p.kickingPoints > 0 ? p.kickingPoints : 95;
  }
  const pprBonus = format === "ppr" ? 1 : format === "half" ? 0.5 : 0;
  const pts =
    p.passingYards * 0.04 +
    p.passingTDs * 4 +
    p.rushingYards * 0.1 +
    p.rushingTDs * 6 +
    p.receivingYards * 0.1 +
    p.receivingTDs * 6 +
    p.receptions * pprBonus;
  return Math.round(pts * 10) / 10;
}

function buildStatsLine(p: {
  position: string;
  passingYards: number;
  passingTDs: number;
  rushingYards: number;
  rushingTDs: number;
  receivingYards: number;
  receptions: number;
  receivingTDs: number;
  kickingPoints: number;
}): string {
  const parts: string[] = [];
  if (p.passingYards > 0) parts.push(`${p.passingYards.toLocaleString()} PASS YDS`);
  if (p.passingTDs > 0) parts.push(`${p.passingTDs} PASS TD`);
  if (p.rushingYards > 0) parts.push(`${p.rushingYards.toLocaleString()} RUSH YDS`);
  if (p.rushingTDs > 0) parts.push(`${p.rushingTDs} RUSH TD`);
  if (p.receptions > 0) parts.push(`${p.receptions} REC`);
  if (p.receivingYards > 0) parts.push(`${p.receivingYards.toLocaleString()} REC YDS`);
  if (p.receivingTDs > 0) parts.push(`${p.receivingTDs} REC TD`);
  if (p.kickingPoints > 0 && (p.position === "PK" || p.position === "K")) {
    parts.push(`${p.kickingPoints} TOTAL KICKING PTS`);
  }
  return parts.length > 0 ? parts.join(" • ") : "Active Starter";
}

function getBestDSTs(): LiveLeaderPlayer[] {
  return NFL_TEAMS.map((t) => {
    const st = TEAM_STATS_DATA[t.id] || getTeamStats(t.id);
    const weeklyPts = Math.max(
      5.5,
      Math.round(
        (11.5 - (st.pointsAllowedPerGame - 18) * 0.45 + st.sacks * 0.08 + st.interceptions * 0.18) *
          10
      ) / 10
    );
    return {
      id: `dst-${t.id}`,
      name: `${t.city} ${t.name} D/ST`,
      position: "D/ST",
      teamAbbr: t.abbreviation,
      teamId: t.id,
      avatarUrl: t.logoUrl,
      status: "Active",
      passingYards: 0,
      passingTDs: 0,
      rushingYards: 0,
      rushingTDs: 0,
      receivingYards: 0,
      receptions: 0,
      receivingTDs: 0,
      kickingPoints: 0,
      statsLine: `${st.pointsAllowedPerGame.toFixed(1)} PAPG • ${st.sacks} SACKS • ${st.interceptions} INT • ${st.turnoverDifferential >= 0 ? "+" : ""}${st.turnoverDifferential} TO`,
      seasonFantasyPts: Math.round(weeklyPts * GAMES_PLAYED_EST * 10) / 10,
      projectedWeeklyPts: weeklyPts,
      grade: weeklyPts >= 11 ? "A+" : weeklyPts >= 9.5 ? "A" : "B+",
      reason: `Rank #${st.rankings?.scoringDefenseRank ?? 16} scoring defense (${st.pointsAllowedPerGame.toFixed(1)} pts allowed/gm) with ${st.sacks} sacks.`,
    };
  }).sort((a, b) => b.projectedWeeklyPts - a.projectedWeeklyPts);
}

async function fetchLiveFantasyPool(format: ScoringFormat): Promise<{
  players: LiveLeaderPlayer[];
  dsts: LiveLeaderPlayer[];
}> {
  const map: Record<string, LiveLeaderPlayer> = {};

  // Build quick lookup for player status from NFL_TEAMS
  const rosterLookup: Record<string, { status: string; teamId: string; teamAbbr: string; avatarUrl: string; position: string }> = {};
  for (const t of NFL_TEAMS) {
    for (const p of t.starPlayers) {
      rosterLookup[p.name.toLowerCase()] = {
        status: p.status || "Active",
        teamId: t.id,
        teamAbbr: t.abbreviation,
        avatarUrl: p.avatarUrl,
        position: p.position,
      };
    }
  }

  try {
    const res = await fetch(
      "https://site.api.espn.com/apis/site/v3/sports/football/nfl/leaders",
      { cache: "no-store", signal: AbortSignal.timeout(5500) }
    );
    if (res.ok) {
      const data = await res.json();
      const categories = data?.leaders?.categories || [];

      const catFieldMap: Record<string, keyof LiveLeaderPlayer> = {
        passingYards: "passingYards",
        passingTouchdowns: "passingTDs",
        rushingYards: "rushingYards",
        rushingTouchdowns: "rushingTDs",
        receivingYards: "receivingYards",
        receptions: "receptions",
        receivingTouchdowns: "receivingTDs",
        totalPoints: "kickingPoints",
      };

      for (const cat of categories) {
        const field = catFieldMap[cat.name];
        if (!field) continue;

        for (const entry of cat.leaders || []) {
          const ath = entry.athlete;
          if (!ath?.id) continue;
          const pos = (ath.position?.abbreviation || "").toUpperCase();
          if (cat.name === "totalPoints" && pos !== "PK" && pos !== "K") continue;
          if (!["QB", "RB", "WR", "TE", "PK", "K"].includes(pos)) continue;

          const id = String(ath.id);
          const name = ath.displayName || ath.fullName || "NFL Player";
          const teamAbbr = (entry.team?.abbreviation || "NFL").toUpperCase();
          const teamId = teamAbbr.toLowerCase();
          const rostered = rosterLookup[name.toLowerCase()];

          if (!map[id]) {
            map[id] = {
              id: `espn-${id}`,
              name,
              position: pos === "PK" ? "K" : pos,
              teamAbbr: rostered?.teamAbbr || teamAbbr,
              teamId: rostered?.teamId || teamId,
              avatarUrl:
                ath.headshot?.href ||
                rostered?.avatarUrl ||
                `https://a.espncdn.com/i/headshots/nfl/players/full/${id}.png`,
              status: rostered?.status || "Active",
              passingYards: 0,
              passingTDs: 0,
              rushingYards: 0,
              rushingTDs: 0,
              receivingYards: 0,
              receptions: 0,
              receivingTDs: 0,
              kickingPoints: 0,
              statsLine: "",
              seasonFantasyPts: 0,
              projectedWeeklyPts: 0,
              grade: "A",
              reason: "",
            };
          }

          (map[id] as any)[field] = Number(entry.value || 0);
        }
      }
    }
  } catch (err) {
    console.warn("ESPN live leaders fetch warning:", err);
  }

  // Compute fantasy totals & projections
  const players = Object.values(map).map((p) => {
    const seasonPts = calcFantasyPoints(p, format);
    const weeklyBase = seasonPts / GAMES_PLAYED_EST;
    // Slight baseline floor for stars whose secondary stat didn't crack top-10 league leader list
    const posFloor =
      p.position === "QB"
        ? 18.5
        : p.position === "RB"
        ? 14.5
        : p.position === "WR"
        ? 14.2
        : p.position === "TE"
        ? 11.2
        : 8.5;
    const weekly = Math.round(Math.max(weeklyBase, posFloor) * 10) / 10;
    const statsLine = buildStatsLine(p);
    const grade =
      weekly >= 22 ? "A+" : weekly >= 17.5 ? "A+" : weekly >= 14.5 ? "A" : "B+";

    return {
      ...p,
      statsLine,
      seasonFantasyPts: seasonPts,
      projectedWeeklyPts: weekly,
      grade,
      reason: `League leader production (${statsLine}) projecting ${weekly.toFixed(1)} ${format.toUpperCase()} pts.`,
    };
  });

  players.sort((a, b) => b.projectedWeeklyPts - a.projectedWeeklyPts);

  return { players, dsts: getBestDSTs() };
}

function buildOptimalLineup(
  players: LiveLeaderPlayer[],
  dsts: LiveLeaderPlayer[]
) {
  const activeOnly = players.filter(
    (p) => !["IR", "Out"].includes(p.status)
  );
  const used = new Set<string>();

  const pickBest = (positions: string[]): LiveLeaderPlayer | null => {
    const found = activeOnly.find(
      (p) => positions.includes(p.position) && !used.has(p.name.toLowerCase())
    );
    if (found) used.add(found.name.toLowerCase());
    return found || null;
  };

  const qb = pickBest(["QB"]);
  const rb1 = pickBest(["RB"]);
  const rb2 = pickBest(["RB"]);
  const wr1 = pickBest(["WR"]);
  const wr2 = pickBest(["WR"]);
  const te = pickBest(["TE"]);
  const flex = pickBest(["RB", "WR", "TE"]);
  const k = pickBest(["K", "PK"]);
  const dst = dsts[0] || null;

  const lineup = [
    { slot: "QB", player: qb },
    { slot: "RB1", player: rb1 },
    { slot: "RB2", player: rb2 },
    { slot: "WR1", player: wr1 },
    { slot: "WR2", player: wr2 },
    { slot: "TE", player: te },
    { slot: "FLEX", player: flex },
    { slot: "K", player: k },
    { slot: "D/ST", player: dst },
  ].filter((x) => x.player !== null) as { slot: string; player: LiveLeaderPlayer }[];

  const totalProjectedPoints =
    Math.round(lineup.reduce((acc, item) => acc + item.player.projectedWeeklyPts, 0) * 10) / 10;

  return { lineup, totalProjectedPoints };
}

export async function GET(req: Request) {
  const limited = checkRateLimit(req, "fantasy-get", 40, 60_000);
  if (limited) return limited;

  try {
    const { searchParams } = new URL(req.url);
    const rawFormat = (searchParams.get("format") || "ppr").toLowerCase();
    const format: ScoringFormat =
      rawFormat === "half" || rawFormat === "standard" ? rawFormat : "ppr";

    const { players, dsts } = await fetchLiveFantasyPool(format);
    const { lineup, totalProjectedPoints } = buildOptimalLineup(players, dsts);

    const topByPosition = {
      QB: players.filter((p) => p.position === "QB").slice(0, 6),
      RB: players.filter((p) => p.position === "RB").slice(0, 6),
      WR: players.filter((p) => p.position === "WR").slice(0, 6),
      TE: players.filter((p) => p.position === "TE").slice(0, 5),
      K: players.filter((p) => p.position === "K").slice(0, 5),
      DST: dsts.slice(0, 5),
    };

    return NextResponse.json({
      format,
      bestLineup: lineup,
      totalProjectedPoints,
      topByPosition,
      updatedAt: new Date().toLocaleTimeString(),
    });
  } catch (err) {
    console.error("Fantasy GET error:", err);
    return NextResponse.json({ error: "Failed to build best fantasy team" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const limited = checkRateLimit(req, "fantasy-post", 20, 60_000);
  if (limited) return limited;

  const parsed = await readJsonBodyWithLimit(req, 16_384);
  if (!parsed.ok) return parsed.response;

  try {
    const body = parsed.data;
    const rawFormat = sanitizeText(body.scoringFormat || "ppr", 16).toLowerCase();
    const format: ScoringFormat =
      rawFormat === "half" || rawFormat === "standard" ? rawFormat : "ppr";

    const rawEntries: string[] = Array.isArray(body.roster)
      ? body.roster.slice(0, 30).map((s: any) => sanitizeText(String(s), 64)).filter(Boolean)
      : sanitizeText(String(body.rosterText || ""), 2000)
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);

    if (rawEntries.length === 0) {
      return NextResponse.json(
        { error: "Please add at least one player to your fantasy roster." },
        { status: 400 }
      );
    }

    const { players: liveLeaders, dsts } = await fetchLiveFantasyPool(format);

    // Flatten all 2,112 NFL players from NFL_TEAMS
    const allNflPlayers = NFL_TEAMS.flatMap((team) =>
      team.starPlayers.map((p, idx) => ({
        ...p,
        teamAbbr: team.abbreviation,
        teamName: `${team.city} ${team.name}`,
        teamLogo: team.logoUrl,
        teamStats: TEAM_STATS_DATA[team.id] || getTeamStats(team.id),
        depthIndex: idx,
      }))
    );

    const normalize = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ")
        .trim();

    const matchedRoster: {
      inputName: string;
      name: string;
      position: string;
      teamAbbr: string;
      teamId: string;
      avatarUrl: string;
      status: string;
      statsLine: string;
      projectedPts: number;
      tier: "ELITE" | "STARTER" | "DEPTH";
    }[] = [];

    const seenNames = new Set<string>();

    for (const rawEntry of rawEntries.slice(0, 22)) {
      // Strip optional position prefix like "QB: Bo Nix" or "RB - Saquon Barkley"
      const cleaned = rawEntry
        .replace(/^(qb|rb\d?|wr\d?|te|flex|k|pk|dst|d\/st|def|bench|bn|ir)\s*[:\-]\s*/i, "")
        .trim();
      const normQuery = normalize(cleaned);
      if (!normQuery) continue;

      // 1. Check if it's a Defense / DST entry
      const isDstQuery =
        normQuery.includes("dst") ||
        normQuery.includes("defense") ||
        normQuery.includes("def") ||
        normQuery.includes("d st");

      if (isDstQuery) {
        const matchedDst =
          dsts.find(
            (d) =>
              normQuery.includes(d.teamId) ||
              normQuery.includes(normalize(d.name.replace(" D/ST", ""))) ||
              normQuery.includes(normalize(d.name.split(" ")[1] || ""))
          ) ||
          dsts.find((d) => {
            const tObj = NFL_TEAMS.find((t) => t.id === d.teamId);
            return (
              tObj &&
              (normQuery.includes(normalize(tObj.name)) ||
                normQuery.includes(normalize(tObj.city)))
            );
          });

        if (matchedDst && !seenNames.has(matchedDst.name.toLowerCase())) {
          seenNames.add(matchedDst.name.toLowerCase());
          matchedRoster.push({
            inputName: rawEntry,
            name: matchedDst.name,
            position: "D/ST",
            teamAbbr: matchedDst.teamAbbr,
            teamId: matchedDst.teamId,
            avatarUrl: matchedDst.avatarUrl,
            status: "Active",
            statsLine: matchedDst.statsLine,
            projectedPts: matchedDst.projectedWeeklyPts,
            tier: matchedDst.projectedWeeklyPts >= 9.5 ? "ELITE" : "STARTER",
          });
          continue;
        }
      }

      // 2. Check live ESPN leaders first
      const leaderMatch =
        liveLeaders.find((l) => normalize(l.name) === normQuery) ||
        liveLeaders.find((l) => normalize(l.name).includes(normQuery) || normQuery.includes(normalize(l.name)));

      if (leaderMatch && !seenNames.has(leaderMatch.name.toLowerCase())) {
        seenNames.add(leaderMatch.name.toLowerCase());
        const injuryPenalty =
          leaderMatch.status === "Out" || leaderMatch.status === "IR"
            ? 0
            : leaderMatch.status === "Doubtful"
            ? 0.35
            : leaderMatch.status === "Questionable"
            ? 0.88
            : 1;
        matchedRoster.push({
          inputName: rawEntry,
          name: leaderMatch.name,
          position: leaderMatch.position,
          teamAbbr: leaderMatch.teamAbbr,
          teamId: leaderMatch.teamId,
          avatarUrl: leaderMatch.avatarUrl,
          status: leaderMatch.status,
          statsLine: leaderMatch.statsLine,
          projectedPts: Math.round(leaderMatch.projectedWeeklyPts * injuryPenalty * 10) / 10,
          tier: "ELITE",
        });
        continue;
      }

      // 3. Check full 2,112 NFL player directory
      const nflMatch =
        allNflPlayers.find((p) => normalize(p.name) === normQuery) ||
        allNflPlayers.find((p) => normalize(p.name).includes(normQuery)) ||
        allNflPlayers.find((p) => {
          const last = normalize(p.name).split(" ").pop() || "";
          return last.length >= 4 && normQuery === last;
        });

      if (nflMatch && !seenNames.has(nflMatch.name.toLowerCase())) {
        seenNames.add(nflMatch.name.toLowerCase());
        const normPos = nflMatch.position === "PK" ? "K" : nflMatch.position;
        const isStarter = (nflMatch.statsHighlight || "").includes("Starter") || nflMatch.depthIndex < 8;
        const st = nflMatch.teamStats;
        const pprBoost = format === "ppr" ? 2.2 : format === "half" ? 1.1 : 0;

        let baseProj = 7.5;
        if (normPos === "QB") baseProj = isStarter ? 18.2 + (st.pointsPerGame - 21) * 0.35 : 4.5;
        else if (normPos === "RB") baseProj = isStarter ? 13.4 + pprBoost * 0.6 + (st.rushingYardsPerGame - 110) * 0.04 : 6.2;
        else if (normPos === "WR") baseProj = isStarter ? 12.6 + pprBoost + (st.passingYardsPerGame - 215) * 0.03 : 5.8;
        else if (normPos === "TE") baseProj = isStarter ? 9.4 + pprBoost * 0.8 : 4.4;
        else if (normPos === "K") baseProj = isStarter ? 8.6 + (st.pointsPerGame - 20) * 0.15 : 5.0;

        const injuryMult =
          nflMatch.status === "Out" || nflMatch.status === "IR"
            ? 0
            : nflMatch.status === "Doubtful"
            ? 0.35
            : nflMatch.status === "Questionable"
            ? 0.88
            : 1;

        const projectedPts = Math.max(0, Math.round(baseProj * injuryMult * 10) / 10);

        // Also check if this player is a team's statistical leader in TEAM_STATS_DATA
        let statText = nflMatch.statsHighlight || `${normPos} • ${nflMatch.teamAbbr}`;
        if (st.leaders?.passing?.name.toLowerCase() === nflMatch.name.toLowerCase()) {
          statText = st.leaders.passing.stat;
        } else if (st.leaders?.rushing?.name.toLowerCase() === nflMatch.name.toLowerCase()) {
          statText = st.leaders.rushing.stat;
        } else if (st.leaders?.receiving?.name.toLowerCase() === nflMatch.name.toLowerCase()) {
          statText = st.leaders.receiving.stat;
        }

        matchedRoster.push({
          inputName: rawEntry,
          name: nflMatch.name,
          position: normPos,
          teamAbbr: nflMatch.teamAbbr,
          teamId: nflMatch.teamId,
          avatarUrl: nflMatch.avatarUrl,
          status: nflMatch.status || "Active",
          statsLine: statText,
          projectedPts,
          tier: isStarter ? "STARTER" : "DEPTH",
        });
        continue;
      }

      // 4. Fallback if unrecognized custom text entry
      if (!seenNames.has(normQuery)) {
        seenNames.add(normQuery);
        matchedRoster.push({
          inputName: rawEntry,
          name: cleaned,
          position: "FLEX",
          teamAbbr: "NFL",
          teamId: "nfl",
          avatarUrl: "/logo.svg",
          status: "Active",
          statsLine: "Custom Roster Entry",
          projectedPts: 8.0,
          tier: "DEPTH",
        });
      }
    }

    // Build optimal starting lineup column from user's matched roster
    const sorted = [...matchedRoster].sort((a, b) => b.projectedPts - a.projectedPts);
    const assigned = new Set<string>();

    const assignSlot = (slot: string, allowedPositions: string[]) => {
      const candidate = sorted.find(
        (p) =>
          !assigned.has(p.name) &&
          !["Out", "IR"].includes(p.status) &&
          allowedPositions.includes(p.position)
      );
      if (!candidate) return null;
      assigned.add(candidate.name);
      return { slot, isStarter: true, ...candidate };
    };

    const starterColumn = [
      assignSlot("QB", ["QB"]),
      assignSlot("RB1", ["RB"]),
      assignSlot("RB2", ["RB"]),
      assignSlot("WR1", ["WR"]),
      assignSlot("WR2", ["WR"]),
      assignSlot("TE", ["TE"]),
      assignSlot("FLEX", ["RB", "WR", "TE", "FLEX"]),
      assignSlot("K", ["K", "PK"]),
      assignSlot("D/ST", ["D/ST"]),
    ].filter(Boolean) as any[];

    const benchColumn = sorted
      .filter((p) => !assigned.has(p.name))
      .map((p) => ({
        slot: p.status === "Out" || p.status === "IR" ? "IR / OUT" : "BENCH",
        isStarter: false,
        ...p,
      }));

    const fullRosterColumn = [...starterColumn, ...benchColumn].map((entry) => {
      let action: "MUST START" | "START" | "FLEX START" | "SIT / BENCH" | "INJURY ALERT" = "START";
      let advice = "";

      if (entry.status === "Out" || entry.status === "IR") {
        action = "INJURY ALERT";
        advice = `Move ${entry.name} to IR/Bench immediately (${entry.status}) and plug in your highest-floor healthy starter.`;
      } else if (entry.isStarter) {
        if (entry.slot === "FLEX") {
          action = "FLEX START";
          advice = `Lock ${entry.name} into your FLEX spot — projects ${entry.projectedPts.toFixed(1)} ${format.toUpperCase()} pts with stronger upside than your remaining bench options.`;
        } else if (entry.tier === "ELITE" || entry.projectedPts >= 16.5) {
          action = "MUST START";
          advice = `Auto-lock ${entry.name} as a centerpiece starter (${entry.projectedPts.toFixed(1)} proj pts). Ride their high-volume role (${entry.statsLine}).`;
        } else {
          action = "START";
          advice = `Start ${entry.name} at ${entry.slot} (${entry.projectedPts.toFixed(1)} proj pts)${entry.status === "Questionable" ? " — monitor pregame warmups (Questionable)" : ""}.`;
        }
      } else {
        action = "SIT / BENCH";
        advice = `Keep ${entry.name} on your bench this week (${entry.projectedPts.toFixed(1)} proj pts) — your active ${entry.position} starters offer a higher weekly floor.`;
      }

      return {
        ...entry,
        action,
        advice,
      };
    });

    const projectedStarterTotal =
      Math.round(
        starterColumn.reduce((sum, p) => sum + (p.projectedPts || 0), 0) * 10
      ) / 10;

    const avgPerStarter =
      starterColumn.length > 0 ? projectedStarterTotal / starterColumn.length : 0;
    const rosterGrade =
      avgPerStarter >= 16.5
        ? "A+"
        : avgPerStarter >= 14.5
        ? "A"
        : avgPerStarter >= 12.5
        ? "B+"
        : avgPerStarter >= 10.5
        ? "B"
        : "C+";

    const missingPositions = ["QB", "RB", "WR", "TE", "K", "D/ST"].filter(
      (pos) => !starterColumn.some((s) => s.slot.startsWith(pos) || s.position === pos)
    );

    let coachSummary = `Your optimal ${format.toUpperCase()} starting lineup projects ${projectedStarterTotal.toFixed(
      1
    )} points across ${starterColumn.length} active starter slots${
      benchColumn.length > 0 ? ` with ${benchColumn.length} player(s) stashed on the bench` : ""
    }.`;
    let waiverTip =
      missingPositions.length > 0
        ? `Priority Waiver Move: Add a starting ${missingPositions.join(", ")} to fill your open lineup slot(s).`
        : `Depth Check: Target high-upside RB/WR handcuffs on waivers to protect your starting core for the fantasy playoffs.`;
    let howToPlaySteps: string[] = [
      `Lock in your top scorers (${starterColumn
        .slice(0, 3)
        .map((s) => s.name)
        .join(", ")}) as your weekly foundation.`,
      benchColumn.some((b) => b.status === "Out" || b.status === "IR")
        ? `Stash injured player(s) (${benchColumn
            .filter((b) => b.status === "Out" || b.status === "IR")
            .map((b) => b.name)
            .join(", ")}) in IR so you open a free waiver spot.`
        : `Use your FLEX spot aggressively for the highest-target ${format.toUpperCase()} playmaker.`,
      `Check active/inactive reports 90 minutes before kickoff for any Questionable starters.`,
    ];

    // Enhance coaching plan + per-player notes via AI
    try {
      const rosterBrief = fullRosterColumn
        .map(
          (p) =>
            `${p.slot}: ${p.name} (${p.position}, ${p.teamAbbr}, ${p.status}) — ${p.projectedPts} proj pts | ${p.statsLine}`
        )
        .join("\n");

      const aiText = await callFireworksAI(
        [
          {
            role: "system",
            content:
              'You are the 100-Yards Fantasy Football AI Head Coach. Given a user\'s full fantasy roster and optimal lineup column, provide sharp, actionable advice on how to play their team this week. Return ONLY valid JSON: {"coachSummary": "2 sentences", "waiverTip": "1 concise sentence", "howToPlaySteps": ["step 1", "step 2", "step 3"], "playerAdvice": {"Player Full Name": "1 crisp coaching sentence"}}.',
          },
          {
            role: "user",
            content: `Scoring Format: ${format.toUpperCase()}\nProjected Starter Total: ${projectedStarterTotal} pts\nFull Roster Column:\n${rosterBrief}`,
          },
        ],
        { temperature: 0.3, maxTokens: 700 }
      );

      if (aiText) {
        const cleaned = aiText.replace(/```json|```/g, "").trim();
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start !== -1 && end !== -1) {
          const parsed = JSON.parse(cleaned.slice(start, end + 1));
          if (typeof parsed.coachSummary === "string" && parsed.coachSummary.trim()) {
            coachSummary = parsed.coachSummary.trim();
          }
          if (typeof parsed.waiverTip === "string" && parsed.waiverTip.trim()) {
            waiverTip = parsed.waiverTip.trim();
          }
          if (Array.isArray(parsed.howToPlaySteps) && parsed.howToPlaySteps.length > 0) {
            howToPlaySteps = parsed.howToPlaySteps.slice(0, 3).map(String);
          }
          if (parsed.playerAdvice && typeof parsed.playerAdvice === "object") {
            for (const row of fullRosterColumn) {
              const customTip = parsed.playerAdvice[row.name];
              if (typeof customTip === "string" && customTip.trim().length > 8) {
                row.advice = customTip.trim();
              }
            }
          }
        }
      }
    } catch {
      // keep deterministic coaching plan
    }

    return NextResponse.json({
      format,
      rosterGrade,
      projectedStarterTotal,
      startersCount: starterColumn.length,
      benchCount: benchColumn.length,
      coachSummary,
      waiverTip,
      howToPlaySteps,
      fullRosterColumn,
      updatedAt: new Date().toLocaleTimeString(),
    });
  } catch (err) {
    console.error("Fantasy POST error:", err);
    return NextResponse.json(
      { error: "Failed to analyze your fantasy team" },
      { status: 500 }
    );
  }
}
