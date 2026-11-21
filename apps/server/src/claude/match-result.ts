export interface MatchResult {
  home: string;
  away: string;
  competition: string | null;
  kickoffDate: string | null;
  pick: '1' | 'X' | '2' | null;
  score: string | null;
  confidence: number | null;
  summary: string | null;
}

const OPEN_TAG = '<match_result>';
const BLOCK_RE = /<match_result>([\s\S]*?)<\/match_result>/g;

/** Instrukcja formatu doklejana do KAŻDEGO promptu agenta (poza edytowalnym promptem użytkownika). */
export const RESULT_FOOTER = `
---
FORMAT ODPOWIEDZI (wymóg techniczny aplikacji):
Na samym końcu KAŻDEJ swojej odpowiedzi umieść dokładnie jeden blok z aktualnym werdyktem dla analizowanego meczu:

<match_result>{"home":"Gospodarz","away":"Gość","competition":"Liga","kickoffDate":"YYYY-MM-DD","pick":"1","score":"2:1","confidence":65,"summary":"Jedno–dwa zdania uzasadnienia."}</match_result>

Zasady: "pick" to "1" (wygrywa gospodarz), "X" (remis) lub "2" (wygrywa gość); "score" to przewidywany wynik lub null;
"confidence" to liczba 0-100; nieznane pola ustaw na null. Jeśli zmieniasz zdanie podczas rozmowy, w kolejnej odpowiedzi
podaj zaktualizowany blok (ten blok zastępuje poprzedni). Jeśli nie wiesz jeszcze, którego meczu dotyczy rozmowa, pomiń blok.
Nie wspominaj użytkownikowi o tym bloku.`;

function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildMatchKey(home: string, away: string, kickoffDate: string | null): string {
  return `${normalizeKey(home)}|${normalizeKey(away)}|${kickoffDate ?? ''}`;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Zwraca ostatni poprawny blok <match_result> z tekstu oraz tekst bez wszystkich takich bloków. */
export function extractMatchResult(text: string): { cleanText: string; result: MatchResult | null } {
  let result: MatchResult | null = null;

  for (const match of text.matchAll(BLOCK_RE)) {
    try {
      const raw = JSON.parse(match[1]) as Record<string, unknown>;
      const home = asString(raw['home']);
      const away = asString(raw['away']);
      if (!home || !away) continue;

      const pick = asString(raw['pick'])?.toUpperCase();
      const confidence = typeof raw['confidence'] === 'number' ? Math.round(raw['confidence']) : null;
      const kickoffDate = asString(raw['kickoffDate']);

      result = {
        home,
        away,
        competition: asString(raw['competition']),
        kickoffDate: kickoffDate && /^\d{4}-\d{2}-\d{2}$/.test(kickoffDate) ? kickoffDate : null,
        pick: pick === '1' || pick === 'X' || pick === '2' ? pick : null,
        score: asString(raw['score']),
        confidence: confidence === null ? null : Math.min(100, Math.max(0, confidence)),
        summary: asString(raw['summary']),
      };
    } catch {
      // niepoprawny JSON - ignorujemy ten blok
    }
  }

  const cleanText = text
    .replace(BLOCK_RE, '')
    .replace(/<match_result>[\s\S]*$/, '') // niedomknięty blok
    .trimEnd();
  return { cleanText, result };
}

/**
 * Filtr dla strumienia tekstu: przepuszcza tekst, ale wstrzymuje wszystko od początku
 * bloku <match_result> (oraz końcówkę, która może być początkiem tagu).
 */
export class StreamFilter {
  private buffer = '';
  private emitted = 0;

  push(delta: string): string {
    this.buffer += delta;
    const tagStart = this.buffer.indexOf(OPEN_TAG);
    let safeEnd: number;

    if (tagStart !== -1) {
      safeEnd = tagStart;
    } else {
      safeEnd = this.buffer.length;
      for (let len = Math.min(OPEN_TAG.length - 1, this.buffer.length); len > 0; len--) {
        if (OPEN_TAG.startsWith(this.buffer.slice(this.buffer.length - len))) {
          safeEnd = this.buffer.length - len;
          break;
        }
      }
    }

    // nie cofamy się, jeśli coś już wysłaliśmy
    const out = safeEnd > this.emitted ? this.buffer.slice(this.emitted, safeEnd) : '';
    this.emitted = Math.max(this.emitted, safeEnd);
    return out;
  }
}
