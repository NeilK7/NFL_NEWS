import { NFL_TEAMS } from "@/lib/nfl-teams";
import { getTeamStats } from "@/lib/team-stats";

export interface WinPredictionResult {
  homeTeamId: string;
  awayTeamId: string;
  homeAbbr: string;
  awayAbbr: string;
  homeName: string;
  awayName: string;
  homeWinPct: number;
  awayWinPct: number;
  predictedWinnerId: string;
  predictedWinnerAbbr: string;
  predictedWinnerName: string;
  winnerChancePct: number;
  projectedHomeScore: number;
  projectedAwayScore: number;
  confidenceLabel: "Toss-Up" | "Slight Edge" | "Favorite" | "Heavy Favorite";
  source: "Live In-Game AI" | "100-Yards AI Model";
  factors: string[];
}

export interface PredictInput {
  homeTeamId: string;
  awayTeamId: string;
  homeRecord?: { wins: number; losses: number; ties?: number };
  awayRecord?: { wins: number; losses: number; ties?: number };
  isLive?: boolean;
  isFinal?: boolean;
  homeScore?: number;
  awayScore?: number;
  period?: number;
  espnHomeWinPct?: number | null;
  espnAwayWinPct?: number | null;
}

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

function sigmoid(x: number) {
  return 1 / (1 + Math.exp(-x));
}

export function computeWinProbability(input: PredictInput): WinPredictionResult {
  const homeTeam =
    NFL_TEAMS.find(
      (t) =>
        t.id.toLowerCase() === input.homeTeamId.toLowerCase() ||
        t.abbreviation.toLowerCase() === input.homeTeamId.toLowerCase()
    ) || NFL_TEAMS[0];
  const awayTeam =
    NFL_TEAMS.find(
      (t) =>
        t.id.toLowerCase() === input.awayTeamId.toLowerCase() ||
        t.abbreviation.toLowerCase() === input.awayTeamId.toLowerCase()
    ) || NFL_TEAMS[1];

  const homeStats = getTeamStats(homeTeam.id);
  const awayStats = getTeamStats(awayTeam.id);

  const hRec = input.homeRecord || homeTeam.record || { wins: 0, losses: 0, ties: 0 };
  const aRec = input.awayRecord || awayTeam.record || { wins: 0, losses: 0, ties: 0 };

  const hGames = Math.max(1, hRec.wins + hRec.losses + (hRec.ties || 0));
  const aGames = Math.max(1, aRec.wins + aRec.losses + (aRec.ties || 0));
  const hWinRate = (hRec.wins + (hRec.ties || 0) * 0.5) / hGames;
  const aWinRate = (aRec.wins + (aRec.ties || 0) * 0.5) / aGames;

  // Point differential & yardage efficiency power ratings
  const hPointDiff = homeStats.pointsPerGame - homeStats.pointsAllowedPerGame;
  const aPointDiff = awayStats.pointsPerGame - awayStats.pointsAllowedPerGame;
  const hYardDiff = (homeStats.totalYardsPerGame - homeStats.yardsAllowedPerGame) / 25;
  const aYardDiff = (awayStats.totalYardsPerGame - awayStats.yardsAllowedPerGame) / 25;

  // Home field advantage (~2.2 points)
  const homeEdgePoints =
    (hPointDiff - aPointDiff) * 0.45 +
    (hWinRate - aWinRate) * 9.5 +
    (hYardDiff - aYardDiff) * 0.3 +
    (homeStats.turnoverDifferential - awayStats.turnoverDifferential) * 0.25 +
    (homeStats.redZonePct - awayStats.redZonePct) * 0.04 +
    2.2;

  // Projected pregame scores
  const rawHomeScore =
    (homeStats.pointsPerGame + awayStats.pointsAllowedPerGame) / 2 + homeEdgePoints * 0.18;
  const rawAwayScore =
    (awayStats.pointsPerGame + homeStats.pointsAllowedPerGame) / 2 - homeEdgePoints * 0.12;

  let projectedHomeScore = Math.max(10, Math.round(rawHomeScore));
  let projectedAwayScore = Math.max(10, Math.round(rawAwayScore));

  let homeWinPct = Math.round(clamp(sigmoid(homeEdgePoints * 0.135) * 100, 8, 92) * 10) / 10;
  let source: "Live In-Game AI" | "100-Yards AI Model" = "100-Yards AI Model";

  if (input.isFinal && typeof input.homeScore === "number" && typeof input.awayScore === "number") {
    homeWinPct =
      input.homeScore > input.awayScore ? 100 : input.homeScore < input.awayScore ? 0 : 50;
    projectedHomeScore = input.homeScore;
    projectedAwayScore = input.awayScore;
    source = "Live In-Game AI";
  } else if (input.isLive) {
    source = "Live In-Game AI";
    if (
      typeof input.espnHomeWinPct === "number" &&
      input.espnHomeWinPct > 0 &&
      input.espnHomeWinPct <= 1
    ) {
      homeWinPct = Math.round(clamp(input.espnHomeWinPct * 100, 1, 99) * 10) / 10;
    } else if (typeof input.homeScore === "number" && typeof input.awayScore === "number") {
      const scoreDiff = input.homeScore - input.awayScore;
      const periodWeight = clamp((input.period || 1) / 4, 0.25, 1.25);
      const liveLogit = scoreDiff * (0.12 + periodWeight * 0.18) + homeEdgePoints * (1 - periodWeight * 0.65) * 0.1;
      homeWinPct = Math.round(clamp(sigmoid(liveLogit) * 100, 2, 98) * 10) / 10;
    }

    // Adjust projected final score during live game so it's always >= current score
    if (typeof input.homeScore === "number" && typeof input.awayScore === "number") {
      const remFraction = clamp((4 - Math.min(3.6, (input.period || 1) - 0.5)) / 4, 0.1, 0.9);
      projectedHomeScore = Math.max(
        input.homeScore,
        Math.round(input.homeScore + rawHomeScore * remFraction)
      );
      projectedAwayScore = Math.max(
        input.awayScore,
        Math.round(input.awayScore + rawAwayScore * remFraction)
      );
    }
  }

  const awayWinPct = Math.round((100 - homeWinPct) * 10) / 10;

  // Ensure projected winner score reflects predicted winner when not tied/final
  if (!input.isFinal && projectedHomeScore === projectedAwayScore) {
    if (homeWinPct >= awayWinPct) projectedHomeScore += 3;
    else projectedAwayScore += 3;
  }

  const homeFavored = homeWinPct >= awayWinPct;
  const winnerTeam = homeFavored ? homeTeam : awayTeam;
  const winnerChancePct = homeFavored ? homeWinPct : awayWinPct;

  let confidenceLabel: WinPredictionResult["confidenceLabel"] = "Toss-Up";
  if (winnerChancePct >= 72) confidenceLabel = "Heavy Favorite";
  else if (winnerChancePct >= 60) confidenceLabel = "Favorite";
  else if (winnerChancePct >= 54) confidenceLabel = "Slight Edge";

  const factors: string[] = [];
  if (input.isLive && typeof input.homeScore === "number" && typeof input.awayScore === "number") {
    factors.push(
      `Live scoreboard factor: ${awayTeam.abbreviation} ${input.awayScore} - ${homeTeam.abbreviation} ${input.homeScore} with real-time in-game win probability weighting.`
    );
  }
  if (Math.abs(homeStats.pointsPerGame - awayStats.pointsPerGame) >= 1.5) {
    const betterOff = homeStats.pointsPerGame >= awayStats.pointsPerGame ? homeTeam : awayTeam;
    const betterPpg = Math.max(homeStats.pointsPerGame, awayStats.pointsPerGame);
    factors.push(
      `Scoring edge: ${betterOff.city} ${betterOff.name} average ${betterPpg.toFixed(1)} PPG on offense.`
    );
  }
  if (Math.abs(homeStats.pointsAllowedPerGame - awayStats.pointsAllowedPerGame) >= 1.5) {
    const betterDef =
      homeStats.pointsAllowedPerGame <= awayStats.pointsAllowedPerGame ? homeTeam : awayTeam;
    const betterPapg = Math.min(homeStats.pointsAllowedPerGame, awayStats.pointsAllowedPerGame);
    factors.push(
      `Defensive clamp: ${betterDef.city} ${betterDef.name} hold opponents to ${betterPapg.toFixed(1)} PPG.`
    );
  }
  if (homeStats.turnoverDifferential !== awayStats.turnoverDifferential) {
    const betterTo =
      homeStats.turnoverDifferential >= awayStats.turnoverDifferential ? homeTeam : awayTeam;
    const val = Math.max(homeStats.turnoverDifferential, awayStats.turnoverDifferential);
    factors.push(
      `Turnover margin: ${betterTo.abbreviation} holds a ${val >= 0 ? "+" : ""}${val} turnover differential advantage.`
    );
  }
  factors.push(
    `Home-field edge: ${homeTeam.city} (${homeStats.homeRecord} at home) playing at ${homeTeam.stadium}.`
  );

  return {
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    homeAbbr: homeTeam.abbreviation,
    awayAbbr: awayTeam.abbreviation,
    homeName: `${homeTeam.city} ${homeTeam.name}`,
    awayName: `${awayTeam.city} ${awayTeam.name}`,
    homeWinPct,
    awayWinPct,
    predictedWinnerId: winnerTeam.id,
    predictedWinnerAbbr: winnerTeam.abbreviation,
    predictedWinnerName: `${winnerTeam.city} ${winnerTeam.name}`,
    winnerChancePct,
    projectedHomeScore,
    projectedAwayScore,
    confidenceLabel,
    source,
    factors: factors.slice(0, 3),
  };
}
