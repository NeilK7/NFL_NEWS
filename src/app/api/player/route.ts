import { NextResponse } from "next/server";
import { NFL_TEAMS } from "@/lib/nfl-teams";
import { getPlayerCombineProfile } from "@/lib/player-combine";
import { callFireworksAI } from "@/lib/fireworks";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawId = (searchParams.get("id") || "").trim();
    const rawName = (searchParams.get("name") || "").trim();

    // Locate the player in our 2,122-player NFL directory
    let matchedTeam = NFL_TEAMS[0];
    let matchedPlayer = NFL_TEAMS[0].starPlayers[0];
    let found = false;

    for (const t of NFL_TEAMS) {
      for (const p of t.starPlayers) {
        if (
          (rawId && (p.id.toLowerCase() === rawId.toLowerCase() || p.id.endsWith(`-${rawId}`))) ||
          (rawName && p.name.toLowerCase() === rawName.toLowerCase())
        ) {
          matchedTeam = t;
          matchedPlayer = p;
          found = true;
          break;
        }
      }
      if (found) break;
    }

    if (!found && rawName) {
      const q = rawName.toLowerCase();
      for (const t of NFL_TEAMS) {
        const partial = t.starPlayers.find((p) => p.name.toLowerCase().includes(q));
        if (partial) {
          matchedTeam = t;
          matchedPlayer = partial;
          found = true;
          break;
        }
      }
    }

    // Extract numeric ESPN Athlete ID from p.id (format: "p-den-4426338")
    const espnIdMatch = matchedPlayer.id.match(/(\d+)$/);
    const espnId = espnIdMatch ? espnIdMatch[1] : rawId.match(/^\d+$/) ? rawId : null;

    let bio = {
      fullName: matchedPlayer.name,
      jersey: String(matchedPlayer.number || ""),
      position: matchedPlayer.position,
      positionFull: matchedPlayer.position,
      teamId: matchedTeam.id,
      teamAbbr: matchedTeam.abbreviation,
      teamName: `${matchedTeam.city} ${matchedTeam.name}`,
      teamLogo: matchedTeam.logoUrl,
      primaryColor: matchedTeam.primaryColor,
      avatarUrl: matchedPlayer.avatarUrl,
      status: matchedPlayer.status || "Active",
      height: "N/A",
      weight: "N/A",
      age: null as number | null,
      dob: "",
      birthPlace: "",
      college: matchedPlayer.college || "NFL",
      draft: "Undrafted / Free Agent",
      experience: matchedPlayer.experience || "NFL Active",
    };

    let seasonStats: {
      title: string;
      labels: string[];
      regularSeason: string[];
      projected: string[];
    } | null = null;

    let gameLog: {
      eventId: string;
      date: string;
      opponent: string;
      opponentLogo: string;
      result: string;
      score: string;
      labels: string[];
      stats: string[];
    }[] = [];

    let rotowire: { headline: string; story: string } | null = null;
    let news: { headline: string; description: string; published: string; link: string }[] = [];

    if (espnId) {
      const [bioRes, ovRes] = await Promise.all([
        fetch(
          `https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/${espnId}`,
          { cache: "no-store", signal: AbortSignal.timeout(5000) }
        ).catch(() => null),
        fetch(
          `https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/${espnId}/overview`,
          { cache: "no-store", signal: AbortSignal.timeout(5000) }
        ).catch(() => null),
      ]);

      if (bioRes && bioRes.ok) {
        try {
          const bd = await bioRes.json();
          const a = bd?.athlete;
          if (a) {
            bio = {
              ...bio,
              fullName: a.fullName || a.displayName || bio.fullName,
              jersey: a.jersey ? String(a.jersey) : bio.jersey,
              position: a.position?.abbreviation || bio.position,
              positionFull: a.position?.displayName || a.position?.name || bio.position,
              avatarUrl: a.headshot?.href || bio.avatarUrl,
              status: a.status?.name || bio.status,
              height: a.displayHeight || bio.height,
              weight: a.displayWeight || bio.weight,
              age: typeof a.age === "number" ? a.age : bio.age,
              dob: a.displayDOB || "",
              birthPlace: a.displayBirthPlace || "",
              college: a.college?.name || bio.college,
              draft: a.displayDraft || bio.draft,
              experience: a.displayExperience || bio.experience,
            };
          }
        } catch {
          // keep fallback bio
        }
      }

      if (ovRes && ovRes.ok) {
        try {
          const ov = await ovRes.json();

          // 1. Live 2026 Season & Projected Stats
          if (ov.statistics && Array.isArray(ov.statistics.labels) && Array.isArray(ov.statistics.splits)) {
            const reg =
              ov.statistics.splits.find((s: any) =>
                (s.displayName || "").toLowerCase().includes("regular")
              ) || ov.statistics.splits[0];
            const proj = ov.statistics.splits.find((s: any) =>
              (s.displayName || "").toLowerCase().includes("projected")
            );
            if (reg?.stats) {
              seasonStats = {
                title: ov.statistics.displayName || "2026 Season Stats",
                labels: ov.statistics.labels,
                regularSeason: reg.stats.map(String),
                projected: proj?.stats ? proj.stats.map(String) : [],
              };
            }
          }

          // 2. Rotowire Scouting Blurb
          if (ov.rotowire?.headline || ov.rotowire?.story) {
            rotowire = {
              headline: ov.rotowire.headline || "",
              story: ov.rotowire.story || "",
            };
          }

          // 3. Player News
          if (Array.isArray(ov.news)) {
            news = ov.news.slice(0, 4).map((n: any) => ({
              headline: n.headline || "NFL Update",
              description: n.description || "",
              published: n.published
                ? new Date(n.published).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })
                : "Recent",
              link: n.links?.web?.href || "#",
            }));
          }

          // 4. Recent 5-Game Log
          const glStatGroup = ov.gameLog?.statistics?.[0];
          const glEventsMeta = ov.gameLog?.events || {};
          if (glStatGroup && Array.isArray(glStatGroup.events)) {
            const labels: string[] = glStatGroup.labels || [];
            gameLog = glStatGroup.events.slice(0, 5).map((evRow: any) => {
              const meta = glEventsMeta[evRow.eventId] || {};
              const oppAbbr = (meta.opponent?.abbreviation || "OPP").toUpperCase();
              const atVs = meta.atVs || "vs";
              return {
                eventId: evRow.eventId,
                date: meta.gameDate
                  ? new Date(meta.gameDate).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })
                  : "",
                opponent: `${atVs} ${oppAbbr}`,
                opponentLogo:
                  meta.opponent?.logo ||
                  `https://a.espncdn.com/i/teamlogos/nfl/500/${oppAbbr.toLowerCase()}.png`,
                result: meta.gameResult || "",
                score: meta.score || "",
                labels,
                stats: Array.isArray(evRow.stats) ? evRow.stats.map(String) : [],
              };
            });
          }
        } catch {
          // ignore overview parse issues
        }
      }
    }

    const combine = getPlayerCombineProfile(bio.fullName, bio.position);

    // Build "Things You Need to Know" Scouting Takeaways
    const thingsToKnow: string[] = [];
    thingsToKnow.push(
      `Measurables & Speed: ${bio.height !== "N/A" ? `${bio.height}, ${bio.weight}` : `${bio.positionFull}`} with a ${combine.fortyYardDash} 40-yard dash (${combine.fortySource}) — plays as a ${combine.archetype}.`
    );
    if (bio.draft && bio.draft !== "Undrafted / Free Agent") {
      thingsToKnow.push(
        `Pedigree: Drafted ${bio.draft} out of ${bio.college} (${bio.experience}).`
      );
    } else {
      thingsToKnow.push(
        `Background: Played collegiately at ${bio.college} (${bio.experience}${bio.birthPlace ? `, from ${bio.birthPlace}` : ""}).`
      );
    }
    if (seasonStats && seasonStats.regularSeason.length > 0) {
      const topStatPairs = seasonStats.labels
        .slice(0, 6)
        .map((lbl, i) => `${seasonStats!.regularSeason[i]} ${lbl}`)
        .join(", ");
      thingsToKnow.push(`2026 Production: ${topStatPairs}.`);
    }
    if (rotowire?.headline) {
      thingsToKnow.push(`Latest Scouting Wire: ${rotowire.headline}`);
    }

    let scoutingSummary = `${bio.fullName} (#${bio.jersey || "NFL"} ${bio.positionFull}) is a ${combine.archetype} for the ${bio.teamName}. Listed at ${bio.height} and ${bio.weight} with a ${combine.fortyYardDash} 40-yard dash, ${bio.fullName} brings ${bio.experience.toLowerCase()} experience out of ${bio.college}.`;

    // Optionally enrich scoutingSummary with AI if fast
    try {
      const aiText = await callFireworksAI(
        [
          {
            role: "system",
            content:
              'You are an NFL Draft & Scouting Analyst for 100-Yards. Write a crisp, engaging 2-sentence "What You Need to Know" scouting summary for this player based strictly on the provided facts. Return plain text only (no markdown, no quotes).',
          },
          {
            role: "user",
            content: `Player: ${bio.fullName} (${bio.positionFull}, ${bio.teamName}). Height: ${bio.height}, Weight: ${bio.weight}, 40-yard dash: ${combine.fortyYardDash}, Archetype: ${combine.archetype}, Draft: ${bio.draft}, College: ${bio.college}, Experience: ${bio.experience}. Latest note: ${rotowire?.headline || "Active NFL contributor"}.`,
          },
        ],
        { temperature: 0.3, maxTokens: 160 }
      );
      if (aiText && aiText.trim().length > 25) {
        scoutingSummary = aiText.replace(/^["']|["']$/g, "").trim();
      }
    } catch {
      // keep fast deterministic summary
    }

    return NextResponse.json({
      bio,
      combine,
      seasonStats,
      gameLog,
      rotowire,
      news,
      thingsToKnow: thingsToKnow.slice(0, 4),
      scoutingSummary,
      updatedAt: new Date().toLocaleTimeString(),
    });
  } catch (err) {
    console.error("Player profile API error:", err);
    return NextResponse.json({ error: "Failed to load player profile" }, { status: 500 });
  }
}
