import { NextResponse } from "next/server";
import { computeWinProbability } from "@/lib/win-predictor";
import { getTeamStats } from "@/lib/team-stats";
import { callFireworksAI } from "@/lib/fireworks";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const homeTeamId = String(body.homeTeamId || "den").toLowerCase();
    const awayTeamId = String(body.awayTeamId || "kc").toLowerCase();

    const basePrediction = computeWinProbability({
      homeTeamId,
      awayTeamId,
      homeRecord: body.homeRecord,
      awayRecord: body.awayRecord,
      isLive: Boolean(body.isLive),
      isFinal: Boolean(body.isFinal),
      homeScore: typeof body.homeScore === "number" ? body.homeScore : undefined,
      awayScore: typeof body.awayScore === "number" ? body.awayScore : undefined,
      period: typeof body.period === "number" ? body.period : undefined,
      espnHomeWinPct:
        typeof body.espnHomeWinPct === "number" ? body.espnHomeWinPct : undefined,
      espnAwayWinPct:
        typeof body.espnAwayWinPct === "number" ? body.espnAwayWinPct : undefined,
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
