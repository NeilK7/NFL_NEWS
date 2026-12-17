import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { UserPreferences } from '@/types';
import {
  checkRateLimit,
  readJsonBodyWithLimit,
  resolveValidTeam,
  sanitizeText,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

const PREFS_COOKIE_NAME = 'hundred_yards_prefs';
const IS_PROD = process.env.NODE_ENV === 'production';

function validatePreferences(raw: any): UserPreferences | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const rawTeams = Array.isArray(raw.favoriteTeamIds)
    ? raw.favoriteTeamIds
    : Array.isArray(raw.favoriteTeams)
    ? raw.favoriteTeams
    : [];

  const validTeamIds: string[] = Array.from(
    new Set(
      (rawTeams as unknown[])
        .slice(0, 32)
        .map((id: unknown) => resolveValidTeam(typeof id === 'string' ? id : '')?.id)
        .filter((id: string | undefined): id is string => Boolean(id))
    )
  );

  const primaryResolved = resolveValidTeam(
    typeof raw.primaryTeamId === 'string' ? raw.primaryTeamId : ''
  );
  const primaryTeamId: string = primaryResolved?.id || validTeamIds[0] || 'den';

  const rawPlayers = Array.isArray(raw.favoritePlayerIds)
    ? raw.favoritePlayerIds
    : Array.isArray(raw.favoritePlayers)
    ? raw.favoritePlayers
    : [];

  const validPlayerIds: string[] = Array.from(
    new Set(
      (rawPlayers as unknown[])
        .slice(0, 60)
        .map((id: unknown) => sanitizeText(id, 48))
        .filter((id: string) => /^[a-zA-Z0-9_-]{1,48}$/.test(id))
    )
  );

  const rawArticles = Array.isArray(raw.savedArticles) ? raw.savedArticles : [];
  const validSavedArticles: string[] = Array.from(
    new Set(
      (rawArticles as unknown[])
        .slice(0, 40)
        .map((id: unknown) => sanitizeText(id, 64))
        .filter(Boolean)
    )
  );

  return {
    favoriteTeamIds: validTeamIds,
    favoriteTeams: validTeamIds,
    primaryTeamId,
    favoritePlayerIds: validPlayerIds,
    favoritePlayers: validPlayerIds,
    savedArticles: validSavedArticles,
    notificationsEnabled: Boolean(raw.notificationsEnabled ?? true),
    theme: raw.theme === 'light' ? 'light' : 'dark',
    hasCompletedOnboarding: true,
  };
}

export async function GET(request: Request) {
  const limited = checkRateLimit(request, 'users-get', 40, 60_000);
  if (limited) return limited;

  try {
    const cookieStore = cookies();
    const rawCookie = cookieStore.get(PREFS_COOKIE_NAME)?.value;
    if (rawCookie && rawCookie.length <= 4096) {
      const parsed = JSON.parse(rawCookie);
      const valid = validatePreferences(parsed);
      if (valid) {
        return NextResponse.json(
          { preferences: valid, source: 'session-cookie' },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }
  } catch {
    // Ignore malformed cookie and return clean default
  }

  return NextResponse.json(
    { preferences: null, source: 'none' },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: Request) {
  const limited = checkRateLimit(request, 'users-post', 30, 60_000);
  if (limited) return limited;

  const parsed = await readJsonBodyWithLimit(request, 8192);
  if (!parsed.ok) return parsed.response;

  const rawPrefs = parsed.data.preferences || parsed.data;
  const validated = validatePreferences(rawPrefs);

  if (!validated) {
    return NextResponse.json({ error: 'Invalid preferences payload' }, { status: 400 });
  }

  const serialized = JSON.stringify(validated);
  const res = NextResponse.json(
    {
      success: true,
      preferences: validated,
      savedAt: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  if (serialized.length <= 3800) {
    res.cookies.set(PREFS_COOKIE_NAME, serialized, {
      httpOnly: true,
      sameSite: 'lax',
      secure: IS_PROD,
      path: '/',
      maxAge: 60 * 60 * 24 * 180, // 180 days
    });
  }

  return res;
}
