import { NextResponse } from 'next/server';
import { computeWinProbability } from '@/lib/win-predictor';
import { checkRateLimit } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = checkRateLimit(request, 'scoreboard-get', 90, 60_000);
  if (limited) return limited;

  try {
    const [scoreRes, standingsRes, yahooRes, nflRes] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard', {
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      }).catch(() => null),
      fetch('https://site.api.espn.com/apis/v2/sports/football/nfl/standings', {
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      }).catch(() => null),
      fetch('https://sports.yahoo.com/nfl/rss.xml', {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
      fetch('https://www.nfl.com/rss/rsslanding?searchString=home', {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
    ]);

    const games: any[] = [];
    const teamRecords: Record<string, { wins: number; losses: number; ties: number }> = {};
    const tickerItems: { tag: string; text: string }[] = [];
    let weekLabel = 'Live NFL Slate';

    // 1. Parse all 32 team records from official NFL standings
    if (standingsRes && standingsRes.ok) {
      try {
        const stData = await standingsRes.json();
        const children = stData?.children || [];
        for (const conf of children) {
          const entries = conf?.standings?.entries || [];
          for (const entry of entries) {
            const abbr = (entry.team?.abbreviation || '').toLowerCase();
            if (!abbr) continue;
            const stats = entry.stats || [];
            const wins = Number(stats.find((s: any) => s.name === 'wins')?.value ?? 0);
            const losses = Number(stats.find((s: any) => s.name === 'losses')?.value ?? 0);
            const ties = Number(stats.find((s: any) => s.name === 'ties')?.value ?? 0);
            teamRecords[abbr] = { wins, losses, ties };
          }
        }
      } catch {
        // ignore standings parse error
      }
    }

    // 2. Parse live scoreboard games
    if (scoreRes && scoreRes.ok) {
      const data = await scoreRes.json();
      if (data?.week?.number) {
        weekLabel = `Week ${data.week.number} Official NFL Slate`;
      }
      const events = data?.events || [];

      for (const ev of events) {
        const comp = ev.competitions?.[0];
        if (!comp) continue;
        const competitors = comp.competitors || [];
        const home = competitors.find((c: any) => c.homeAway === 'home') || competitors[0];
        const away = competitors.find((c: any) => c.homeAway === 'away') || competitors[1];
        if (!home || !away) continue;

        const parseRec = (recStr?: string) => {
          if (!recStr) return null;
          const parts = recStr.split('-').map(Number);
          return { wins: parts[0] || 0, losses: parts[1] || 0, ties: parts[2] || 0 };
        };

        const homeAbbr = (home.team?.abbreviation || '').toLowerCase();
        const awayAbbr = (away.team?.abbreviation || '').toLowerCase();
        const homeRecSummary = home.records?.[0]?.summary || '';
        const awayRecSummary = away.records?.[0]?.summary || '';

        if (homeAbbr && homeRecSummary && !teamRecords[homeAbbr]) {
          const r = parseRec(homeRecSummary);
          if (r) teamRecords[homeAbbr] = r;
        }
        if (awayAbbr && awayRecSummary && !teamRecords[awayAbbr]) {
          const r = parseRec(awayRecSummary);
          if (r) teamRecords[awayAbbr] = r;
        }

        const state = comp.status?.type?.state;
        const isLive = state === 'in';
        const isFinal = state === 'post';
        const statusDetail =
          comp.status?.type?.shortDetail || comp.status?.type?.detail || 'Scheduled';
        const clock = comp.status?.displayClock || '';
        const period = Number(comp.status?.period || 0);
        const network =
          comp.broadcasts?.[0]?.media?.shortName ||
          comp.geoBroadcasts?.[0]?.media?.shortName ||
          'NFL';
        const downDist =
          comp.situation?.downDistanceText ||
          (isFinal
            ? 'Final'
            : homeRecSummary
            ? `${away.team?.abbreviation} (${awayRecSummary}) @ ${home.team?.abbreviation} (${homeRecSummary})`
            : 'NFL Matchup');
        const lastPlay = (comp.situation?.lastPlay?.text || '').trim();
        const isRedZone = Boolean(comp.situation?.isRedZone);
        const homeTimeouts = comp.situation?.homeTimeouts ?? null;
        const awayTimeouts = comp.situation?.awayTimeouts ?? null;
        const homeLinescores = Array.isArray(home.linescores)
          ? home.linescores.map((ls: any) => Number(ls.value ?? 0))
          : [];
        const awayLinescores = Array.isArray(away.linescores)
          ? away.linescores.map((ls: any) => Number(ls.value ?? 0))
          : [];
        const espnHomeWinPct =
          typeof comp.situation?.lastPlay?.probability?.homeWinPercentage === 'number'
            ? comp.situation.lastPlay.probability.homeWinPercentage
            : null;
        const espnAwayWinPct =
          typeof comp.situation?.lastPlay?.probability?.awayWinPercentage === 'number'
            ? comp.situation.lastPlay.probability.awayWinPercentage
            : null;

        const winPred = computeWinProbability({
          homeTeamId: homeAbbr,
          awayTeamId: awayAbbr,
          homeRecord: teamRecords[homeAbbr],
          awayRecord: teamRecords[awayAbbr],
          isLive,
          isFinal,
          homeScore: Number(home.score || 0),
          awayScore: Number(away.score || 0),
          period,
          espnHomeWinPct,
          espnAwayWinPct,
        });

        const gameObj = {
          id: ev.id,
          homeTeam: {
            id: homeAbbr,
            name: home.team?.shortDisplayName || home.team?.name || 'Home',
            abbreviation: home.team?.abbreviation || 'HOME',
            logoUrl:
              home.team?.logo ||
              `https://a.espncdn.com/i/teamlogos/nfl/500/${homeAbbr || 'nfl'}.png`,
            record: homeRecSummary,
          },
          awayTeam: {
            id: awayAbbr,
            name: away.team?.shortDisplayName || away.team?.name || 'Away',
            abbreviation: away.team?.abbreviation || 'AWAY',
            logoUrl:
              away.team?.logo ||
              `https://a.espncdn.com/i/teamlogos/nfl/500/${awayAbbr || 'nfl'}.png`,
            record: awayRecSummary,
          },
          homeScore: Number(home.score || 0),
          awayScore: Number(away.score || 0),
          homeLinescores,
          awayLinescores,
          homeTimeouts,
          awayTimeouts,
          status: statusDetail,
          state: state || 'pre',
          clock,
          period,
          isLive,
          isFinal,
          isRedZone,
          lastPlay,
          venue: comp.venue?.fullName || '',
          startTime: ev.date || '',
          possession:
            comp.situation?.possession === home.id
              ? homeAbbr
              : comp.situation?.possession === away.id
              ? awayAbbr
              : null,
          downDistance: downDist,
          network,
          broadcastType: ev.shortName || 'NFL Matchup',
          homeWinPct: winPred.homeWinPct,
          awayWinPct: winPred.awayWinPct,
          projectedHomeScore: winPred.projectedHomeScore,
          projectedAwayScore: winPred.projectedAwayScore,
          confidenceLabel: winPred.confidenceLabel,
          espnHomeWinPct,
          espnAwayWinPct,
        };

        games.push(gameObj);

        if (isLive || isFinal) {
          tickerItems.push({
            tag: isLive ? (isRedZone ? 'RED ZONE' : 'LIVE SCORE') : 'FINAL',
            text: `${gameObj.awayTeam.abbreviation} ${gameObj.awayScore} - ${gameObj.homeTeam.abbreviation} ${gameObj.homeScore} (${statusDetail})${isLive && downDist ? ` • ${downDist}` : ''}`,
          });
        } else {
          tickerItems.push({
            tag: 'UPCOMING',
            text: `${gameObj.awayTeam.name} @ ${gameObj.homeTeam.name} (${statusDetail} on ${network})`,
          });
        }
      }
    }

    // Sort games so LIVE games always come first, then Upcoming, then Final
    games.sort((a, b) => {
      const rank = (g: any) => (g.isLive ? 0 : g.state === 'pre' ? 1 : 2);
      return rank(a) - rank(b);
    });

    if (yahooRes && yahooRes.ok) {
      const xml = await yahooRes.text();
      const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
      for (const item of items.slice(0, 4)) {
        const titleMatch = item.match(
          /<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title>([\s\S]*?)<\/title>/
        );
        const rawTitle = (titleMatch?.[1] || titleMatch?.[2] || '')
          .replace(/&amp;/g, '&')
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .trim();
        if (rawTitle) {
          tickerItems.push({ tag: 'YAHOO SPORTS', text: rawTitle });
        }
      }
    }

    if (nflRes && nflRes.ok) {
      const xml = await nflRes.text();
      const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
      for (const item of items.slice(0, 4)) {
        const titleMatch = item.match(
          /<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title>([\s\S]*?)<\/title>/
        );
        const rawTitle = (titleMatch?.[1] || titleMatch?.[2] || '')
          .replace(/&amp;/g, '&')
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .trim();
        if (rawTitle) {
          tickerItems.push({ tag: 'NFL.COM', text: rawTitle });
        }
      }
    }

    const liveCount = games.filter((g) => g.isLive).length;
    tickerItems.sort((a, b) => {
      const rank = (tag: string) =>
        tag === 'RED ZONE' ? 0 : tag === 'LIVE SCORE' ? 1 : tag === 'FINAL' ? 2 : 3;
      return rank(a.tag) - rank(b.tag);
    });

    return NextResponse.json(
      {
        weekLabel,
        games,
        liveCount,
        teamRecords,
        tickerItems: tickerItems.slice(0, 14),
        updatedAt: new Date().toLocaleTimeString(),
        timestamp: Date.now(),
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (err) {
    console.warn('Scoreboard API error:', err);
    return NextResponse.json({
      weekLabel: 'Live NFL Slate',
      games: [],
      liveCount: 0,
      teamRecords: {},
      tickerItems: [],
      updatedAt: new Date().toLocaleTimeString(),
      timestamp: Date.now(),
    });
  }
}
