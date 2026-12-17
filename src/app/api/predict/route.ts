import { NextResponse } from "next/server";
import { computeWinProbability } from "@/lib/win-predictor";
import { getTeamStats } from "@/lib/team-stats";
import { callFireworksAI } from "@/lib/fireworks";
import {
  checkRateLimit,
  readJsonBodyWithLimit,
  resolveValidTeam,
  sanitizeText,
} from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const limited = checkRateLimit(req, "predict-post", 25, 60_000);
  if (limited) return limited;

  const parsed = await readJsonBodyWithLimit(req, 8192);
  if (!parsed.ok) return parsed.response;

  try {
    const body = parsed.data;
    const validHome = resolveValidTeam(body.homeTeamId) || resolveValidTeam("den")!;
    const validAway = resolveValidTeam(body.awayTeamId) || resolveValidTeam("kc")!;
    const homeTeamId = validHome.id;
    const awayTeamId = validAway.id;

    const clampNum = (v: unknown, min: number, max: number) =>
      typeof v === "number" && Number.isFinite(v)
        ? Math.min(max, Math.max(min, v))
        : undefined;

    const safeRecord = (r: unknown): { wins: number; losses: number; ties?: number } | undefined => {
      if (!r || typeof r !== "object" || Array.isArray(r)) return undefined;
      const obj = r as Record<string, unknown>;
      const wins = clampNum(obj.wins, 0, 20);
      const losses = clampNum(obj.losses, 0, 20);
      if (wins === undefined || losses === undefined) return undefined;
      const ties = clampNum(obj.ties, 0, 5);
      return ties !== undefined ? { wins, losses, ties } : { wins, losses };
    };

    const basePrediction = computeWinProbability({
      homeTeamId,
      awayTeamId,
      homeRecord: safeRecord(body.homeRecord),
      awayRecord: safeRecord(body.awayRecord),
      isLive: Boolean(body.isLive),
      isFinal: Boolean(body.isFinal),
      homeScore: clampNum(body.homeScore, 0, 120),
      awayScore: clampNum(body.awayScore, 0, 120),
      period: clampNum(body.period, 1, 6),
      espnHomeWinPct: clampNum(body.espnHomeWinPct, 0, 100),
      espnAwayWinPct: clampNum(body.espnAwayWinPct, 0, 100),
    });

    const homeStats = getTeamStats(basePrediction.homeTeamId);
    const awayStats = getTeamStats(basePrediction.awayTeamId);

    let aiSummary = `${basePrediction.predictedWinnerName} is projected to win with a ${basePrediction.winnerChancePct.toFixed(
      1
    )}% chance (${basePrediction.awayAbbr} ${basePrediction.projectedAwayScore} - ${
      basePrediction.homeAbbr
    } ${basePrediction.projectedHomeScore}), backed by scoring efficiency, turnover margin, and matchup analytics.`;
    let aiFactors = basePrediction.factors;

    // Enhance with AI scouting narrative (non-blocking fallback if AI unavailable)
    try {
      const prompt = `Matchup: ${basePrediction.awayName} (${basePrediction.awayWinPct}% win chance, ${awayStats.pointsPerGame} PPG, ${awayStats.pointsAllowedPerGame} PAPG, ${awayStats.turnoverDifferential} TO diff) AT ${basePrediction.homeName} (${basePrediction.homeWinPct}% win chance, ${homeStats.pointsPerGame} PPG, ${homeStats.pointsAllowedPerGame} PAPG, ${homeStats.turnoverDifferential} TO diff).
Projected Score: ${basePrediction.awayAbbr} ${basePrediction.projectedAwayScore} - ${basePrediction.homeAbbr} ${basePrediction.projectedHomeScore}.
${
  body.isLive
    ? `LIVE GAME RIGHT NOW: ${basePrediction.awayAbbr} ${body.awayScore} - ${basePrediction.homeAbbr} ${body.homeScore} (${body.status || "Live"}).`
    : ""
}
Explain concisely why ${basePrediction.predictedWinnerName} has the ${basePrediction.winnerChancePct}% chance to win. Return ONLY valid JSON: {"summary": "2 concise sentences", "keyFactors": ["short factor 1", "short factor 2", "short factor 3"]}`;

      const aiText = await callFireworksAI(
        [
          {
            role: "system",
            content:
              "You are the 100-Yards NFL Win Probability AI Analyst. Be sharp, factual, and concise. Return ONLY valid JSON with keys summary and keyFactors.",
          },
          { role: "user", content: prompt },
        ],
        { temperature: 0.25, maxTokens: 320 }
      );

      if (aiText) {
        const cleaned = aiText.replace(/```json|```/g, "").trim();
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start !== -1 && end !== -1) {
          const parsed = JSON.parse(cleaned.slice(start, end + 1));
          if (typeof parsed.summary === "string" && parsed.summary.trim().length > 15) {
            aiSummary = parsed.summary.trim();
          }
          if (Array.isArray(parsed.keyFactors) && parsed.keyFactors.length > 0) {
            aiFactors = parsed.keyFactors.slice(0, 3).map(String);
          }
        }
      }
    } catch {
      // Keep deterministic high-speed statistical explanation
    }

    return NextResponse.json({
      prediction: {
        ...basePrediction,
        aiSummary,
        factors: aiFactors,
      },
      homeStats,
      awayStats,
      generatedAt: new Date().toLocaleTimeString(),
    });
  } catch (err) {
    console.error("Win prediction API error:", err);
    return NextResponse.json({ error: "Failed to generate win prediction" }, { status: 500 });
  }
}
