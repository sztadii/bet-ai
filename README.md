# Bet AI

Lokalna aplikacja do analizy meczów z agentem opartym o lokalne **Claude Code CLI** (`claude`).
Bez logowania, bez chmury: Angular (`apps/web`) + NestJS (`apps/server`) + SQLite (`data/bet-ai.sqlite`).

## Uruchomienie

```bash
pnpm install
pnpm dev    # API: http://127.0.0.1:3000/api, UI: http://localhost:4200
pnpm test   # testy serwera (Vitest)
pnpm check  # Biome: format + lint + importy (bez zapisu)
pnpm format # Biome: to samo z automatycznymi poprawkami
```

Formatowanie i lint frontendu/serwera robi [Biome](https://biomejs.dev) (`biome.json`: domyślne ustawienia, pojedyncze apostrofy i brak średników). Serwer ma dodatkowo type-aware `oxlint` (`pnpm --filter server lint`).

Wymagania: Node 24+ (używamy wbudowanego `node:sqlite`), pnpm 10 i zalogowane `claude` w PATH.

## Strony

- **Chat** - rozmowa z agentem. Nowy czat = nowy mecz. Wersję promptu i model (domyślnie Opus 5.5) wybierasz w nagłówku pustego czatu; po wysłaniu pierwszej wiadomości są zablokowane (serwer zwraca 409). Po każdej odpowiedzi agent zwraca werdykt (typ 1/X/2, wynik, pewność), który trafia do Matches. Usunięcie czatu (ikona kosza w nagłówku) kasuje też jego typ; mecz znika razem z ostatnim typem (wraz z wpisanym wynikiem).
- **Matches** - jeden rekord na mecz. Zmiana zdania agenta w tej samej rozmowie nadpisuje predykcję. Ten sam mecz oceniony innymi wersjami promptu lub modelami pokazuje się jako kolejne wiersze pod jednym meczem. Można wpisać faktyczny wynik i zobaczyć trafność per wersja promptu i model.
- **Agent** - edycja promptu. Każdy zapis to nowa, niezmienna wersja. Czat zapamiętuje, na której wersji działa.

## Architektura w skrócie

- Serwer woła `claude -p --session-id/--resume ... --output-format stream-json` (model z sesji czatu, pełne ID: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`; narzędzia: tylko `WebSearch` i `WebFetch`, `--setting-sources ""` dla izolacji od Twoich ustawień).
- Do promptu użytkownika serwer dokleja stałą stopkę (`apps/server/src/claude/match-result.ts`) z poleceniem zwracania bloku `<match_result>{json}</match_result>`, który jest wycinany z czatu i zapisywany jako predykcja.
- Odpowiedź leci do przeglądarki jako strumień NDJSON (`POST /api/chats/:id/messages`).
- UI: Angular (zoneless, signals, `httpResource`) + [spartan/ui](https://spartan.ng) (odpowiednik shadcn) w `apps/web/src/app/ui`.

## Zmienne środowiskowe (opcjonalne)

`PORT`, `DB_PATH`, `AGENT_CWD`, `CLAUDE_BIN`.
