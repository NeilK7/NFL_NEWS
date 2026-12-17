import { NextResponse } from "next/server";
import { NFL_TEAMS } from "@/lib/nfl-teams";
import { getPlayerCombineProfile } from "@/lib/player-combine";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const searchQuery = (searchParams.get("search") || "").trim();

    // Live NFL player search (includes Free Agents, Practice Squad, IR, and all active players)
    if (searchQuery.length >= 2) {
      const results: {
        id: string;
        name: string;
        position: string;
        number: number;
        teamId: string;
        teamAbbr: string;
        teamName: string;
        avatarUrl: string;
        status: string;
      }[] = [];
      const seen = new Set<string>();

      try {
        const espnSearchRes = await fetch(
          `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(
            searchQuery
          )}&limit=10&type=player&sport=football&league=nfl`,
          { cache: "no-store", signal: AbortSignal.timeout(4000) }
        );
        if (espnSearchRes.ok) {
          const sd = await espnSearchRes.json();
          for (const item of sd.items || []) {
            const aid = String(item.id || "");
            const name = item.displayName || item.name || "";
            if (!aid || !name || seen.has(name.toLowerCase())) continue;
            seen.add(name.toLowerCase());

            const teamRel = item.teamRelationships?.[0]?.core;
            const tAbbr = String(teamRel?.abbreviation || "FA").toUpperCase();
            const matchedLocalTeam = NFL_TEAMS.find(
              (t) =>
                t.abbreviation.toLowerCase() === tAbbr.toLowerCase() ||
                t.id.toLowerCase() === tAbbr.toLowerCase()
            );

            const rawSearchPos =
              typeof item.position === "string"
                ? item.position
                : item.position?.abbreviation ||
                  item.position?.displayName ||
                  item.position?.name ||
                  "NFL";
            const upperPos = String(rawSearchPos).toUpperCase();
            const cleanSearchPos =
              upperPos === "PK" || upperPos === "PLACEKICKER" || upperPos === "PLACE KICKER"
                ? "K"
                : upperPos;

            results.push({
              id: `espn-${aid}`,
              name,
              position: cleanSearchPos,
              number: Number(item.jersey || 0),
              teamId: matchedLocalTeam?.id || "fa",
              teamAbbr: matchedLocalTeam ? matchedLocalTeam.abbreviation : tAbbr,
              teamName: matchedLocalTeam
                ? `${matchedLocalTeam.city} ${matchedLocalTeam.name}`
                : teamRel?.displayName ||
                  (typeof item.label === "string" && item.label.startsWith("NFL - ")
                    ? item.label.replace("NFL - ", "")
                    : "NFL Free Agent"),
              avatarUrl:
                item.headshot?.href ||
                `https://a.espncdn.com/i/headshots/nfl/players/full/${aid}.png`,
              status: item.isRetired ? "Retired" : "NFL",
            });
          }
        }
      } catch {
        // ignore live search timeout
      }

      return NextResponse.json({ results });
    }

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

    // Extract numeric ESPN Athlete ID — works for both local roster players AND Free Agents / ESPN search players!
    let espnId: string | null = null;
    const rawNumMatch = rawId.match(/(\d+)$/);
    if (found) {
      const localNumMatch = matchedPlayer.id.match(/(\d+)$/);
      espnId = localNumMatch ? localNumMatch[1] : rawNumMatch ? rawNumMatch[1] : null;
    } else if (rawNumMatch) {
      espnId = rawNumMatch[1];
    } else if (rawName) {
      // Live ESPN lookup for Free Agents / Practice Squad / recently released veterans (e.g. Aaron Rodgers, Tyreek Hill)
      try {
        const sRes = await fetch(
          `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(
            rawName
          )}&limit=3&type=player&sport=football&league=nfl`,
          { cache: "no-store", signal: AbortSignal.timeout(4000) }
        );
        if (sRes.ok) {
          const sd = await sRes.json();
          const first = sd.items?.[0];
          if (first?.id) {
            espnId = String(first.id);
          }
        }
      } catch {
        // fallback below
      }
    }

    let bio = found
      ? {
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
        }
      : {
          fullName: rawName || "NFL Player",
          jersey: "",
          position: "NFL",
          positionFull: "NFL Player",
          teamId: "fa",
          teamAbbr: "FA",
          teamName: "Free Agent",
          teamLogo: "/logo.svg",
          primaryColor: "#d97706",
          avatarUrl: espnId
            ? `https://a.espncdn.com/i/headshots/nfl/players/full/${espnId}.png`
            : "/logo.svg",
          status: "Free Agent",
          height: "N/A",
          weight: "N/A",
          age: null as number | null,
          dob: "",
          birthPlace: "",
          college: "NFL",
          draft: "NFL Veteran",
          experience: "NFL",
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
    let injuryReport: {
      status: string;
      shortCode: string;
      bodyPart: string;
      detail: string;
      returnDate: string;
      shortComment: string;
      longComment: string;
      updatedDate: string;
    } | null = null;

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
            // Determine TRUE injury status from a.injuries[0] first — ESPN often sets a.status.name="Day-To-Day" even for IR players!
            let trueStatus = a.status?.name || bio.status;
            const latestInj = Array.isArray(a.injuries) && a.injuries.length > 0 ? a.injuries[0] : null;
            if (latestInj) {
              const rawInjStatus = String(
                latestInj.status || latestInj.type?.description || ""
              ).trim();
              const lowerStatus = rawInjStatus.toLowerCase();
              const isIR =
                lowerStatus.includes("injured reserve") ||
                lowerStatus === "ir" ||
                latestInj.type?.abbreviation === "IR" ||
                latestInj.details?.fantasyStatus?.abbreviation === "IR";
              const isPUP = lowerStatus.includes("pup") || lowerStatus.includes("physically unable");
              const isOut = lowerStatus.includes("out");
              const isDoubtful = lowerStatus.includes("doubtful");
              const isQuestionable = lowerStatus.includes("questionable");

              let shortCode = "Q";
              if (isIR) {
                trueStatus = "IR (Injured Reserve)";
                shortCode = "IR";
              } else if (isPUP) {
                trueStatus = "PUP (Out)";
                shortCode = "PUP";
              } else if (isOut) {
                trueStatus = "Out";
                shortCode = "OUT";
              } else if (isDoubtful) {
                trueStatus = "Doubtful";
                shortCode = "D";
              } else if (isQuestionable) {
                trueStatus = "Questionable";
                shortCode = "Q";
              } else if (rawInjStatus) {
                trueStatus = rawInjStatus;
                shortCode = rawInjStatus.slice(0, 4).toUpperCase();
              }

              const side = latestInj.details?.side ? `${latestInj.details.side} ` : "";
              const typePart = latestInj.details?.type || "Undisclosed";
              const detailPart = latestInj.details?.detail || "";
              const bodyPart = `${side}${typePart}`.trim();
              const retRaw = latestInj.details?.returnDate;
              const returnDate = retRaw
                ? new Date(retRaw).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : isIR
                ? "On Injured Reserve"
                : "";
              const updatedDate = latestInj.date
                ? new Date(latestInj.date).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })
                : "Recent";

              injuryReport = {
                status: trueStatus,
                shortCode,
                bodyPart,
                detail: detailPart,
                returnDate,
                shortComment: latestInj.shortComment || "",
                longComment: latestInj.longComment || "",
                updatedDate,
              };
            } else if (trueStatus.toLowerCase() === "day-to-day") {
              trueStatus = bio.status && bio.status !== "Active" ? bio.status : "Questionable";
            }

            const espnTeamAbbr = (a.team?.abbreviation || "").toLowerCase();
            const matchedEspnTeam = espnTeamAbbr
              ? NFL_TEAMS.find(
                  (t) =>
                    t.id.toLowerCase() === espnTeamAbbr ||
                    t.abbreviation.toLowerCase() === espnTeamAbbr
                )
              : null;
            const isFreeAgent =
              (a.status?.type || "").toLowerCase() === "free-agent" ||
              (a.status?.name || "").toLowerCase() === "free agent";

            const rawPosAbbr = (a.position?.abbreviation || bio.position || "NFL").toUpperCase();
            const cleanPosAbbr = rawPosAbbr === "PK" ? "K" : rawPosAbbr;
            const rawPosFull = a.position?.displayName || a.position?.name || bio.position;
            const cleanPosFull =
              rawPosFull.toLowerCase().includes("place kicker") ||
              rawPosFull.toLowerCase().includes("placekicker") ||
              cleanPosAbbr === "K"
                ? "Kicker"
                : rawPosFull;

            bio = {
              ...bio,
              fullName: a.fullName || a.displayName || bio.fullName,
              jersey: a.jersey ? String(a.jersey) : bio.jersey,
              position: cleanPosAbbr,
              positionFull: cleanPosFull,
              teamId: isFreeAgent ? "fa" : matchedEspnTeam?.id || bio.teamId,
              teamAbbr: isFreeAgent ? "FA" : matchedEspnTeam?.abbreviation || bio.teamAbbr,
              teamName: isFreeAgent
                ? matchedEspnTeam
                  ? `Free Agent (Last: ${matchedEspnTeam.city} ${matchedEspnTeam.name})`
                  : "NFL Free Agent"
                : matchedEspnTeam
                ? `${matchedEspnTeam.city} ${matchedEspnTeam.name}`
                : a.team?.displayName || bio.teamName,
              teamLogo: matchedEspnTeam?.logoUrl || bio.teamLogo,
              primaryColor: matchedEspnTeam?.primaryColor || bio.primaryColor,
              avatarUrl: a.headshot?.href || bio.avatarUrl,
              status: trueStatus,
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
    if (injuryReport) {
      thingsToKnow.push(
        `Injury Alert (${injuryReport.status}): ${injuryReport.bodyPart}${injuryReport.detail ? ` — ${injuryReport.detail}` : ""}${injuryReport.returnDate ? ` • Est. Return: ${injuryReport.returnDate}` : ""}. ${injuryReport.shortComment}`.trim()
      );
    }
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
    if (rotowire?.headline && !injuryReport) {
      thingsToKnow.push(`Latest Scouting Wire: ${rotowire.headline}`);
    }

    const scoutingSummary = `${bio.fullName} (#${bio.jersey || "NFL"} ${bio.positionFull}) is a ${combine.archetype} for the ${bio.teamName}. Listed at ${bio.height} and ${bio.weight} with a ${combine.fortyYardDash} 40-yard dash (${combine.speedRating}/99 speed rating), ${bio.fullName} brings ${bio.experience.toLowerCase()} experience out of ${bio.college}${bio.draft && bio.draft !== "Undrafted / Free Agent" ? ` (${bio.draft})` : ""}.${injuryReport ? ` Currently listed as ${injuryReport.status} (${injuryReport.bodyPart}${injuryReport.detail ? ` - ${injuryReport.detail}` : ""}).` : rotowire?.headline ? ` ${rotowire.headline}` : ""}`;

    return NextResponse.json({
      bio,
      combine,
      injuryReport,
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
