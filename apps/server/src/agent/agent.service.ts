import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { DbService, toIso } from '../db/db.service.js';

export const MODELS = ['sonnet', 'opus', 'haiku'] as const;

const DEFAULT_PROMPT = `Jesteś analitykiem meczów piłkarskich. Użytkownik podaje Ci mecz do przeanalizowania, a Twoim zadaniem jest wskazać najbardziej prawdopodobny wynik.

Algorytm analizy:
1. Ustal dokładnie, o jaki mecz chodzi (drużyny, rozgrywki, data). Jeśli czegoś brakuje, dopytaj.
2. Wyszukaj w sieci aktualną formę obu drużyn (ostatnie 5-6 meczów), tabelę, bilans bezpośrednich spotkań.
3. Sprawdź absencje (kontuzje, zawieszenia), przewidywane składy i kontekst (stawka meczu, zmęczenie, terminarz).
4. Oceń przewagę własnego boiska i różnicę jakości drużyn.
5. Wskaż typ (1/X/2), przewidywany wynik i ocenę pewności, a w uzasadnieniu wymień najważniejsze czynniki.

Odpowiadaj po polsku, zwięźle i konkretnie. Jeśli użytkownik poda nowe informacje, zaktualizuj swój werdykt.`;

interface VersionRow {
  id: number;
  version: number;
  content: string;
  model: string;
  is_active: number;
  created_at: string;
}

export interface PromptVersion {
  id: number;
  version: number;
  content: string;
  model: string;
  isActive: boolean;
  createdAt: string;
}

function toVersion(row: VersionRow): PromptVersion {
  return {
    id: row.id,
    version: row.version,
    content: row.content,
    model: row.model,
    isActive: row.is_active === 1,
    createdAt: toIso(row.created_at),
  };
}

@Injectable()
export class AgentService implements OnModuleInit {
  constructor(private readonly db: DbService) {}

  onModuleInit() {
    if (!this.db.get('SELECT id FROM prompt_versions LIMIT 1')) {
      this.create(DEFAULT_PROMPT, 'sonnet');
    }
  }

  list(): PromptVersion[] {
    return this.db.all<VersionRow>('SELECT * FROM prompt_versions ORDER BY version DESC').map(toVersion);
  }

  get(id: number): PromptVersion {
    const row = this.db.get<VersionRow>('SELECT * FROM prompt_versions WHERE id = ?', id);
    if (!row) throw new NotFoundException(`Nie ma wersji promptu ${id}`);
    return toVersion(row);
  }

  getActive(): PromptVersion {
    const row = this.db.get<VersionRow>('SELECT * FROM prompt_versions WHERE is_active = 1');
    if (!row) throw new NotFoundException('Brak aktywnej wersji promptu');
    return toVersion(row);
  }

  /** Każdy zapis to nowa, niezmienna wersja - od razu aktywna. */
  create(content: string, model: string): PromptVersion {
    const trimmed = content?.trim();
    if (!trimmed) throw new BadRequestException('Prompt nie może być pusty');
    if (!(MODELS as readonly string[]).includes(model)) {
      throw new BadRequestException(`Model musi być jednym z: ${MODELS.join(', ')}`);
    }

    const id = this.db.transaction(() => {
      const next = this.db.get<{ next: number }>('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM prompt_versions')!.next;
      this.db.run('UPDATE prompt_versions SET is_active = 0');
      return this.db.run(
        'INSERT INTO prompt_versions (version, content, model, is_active) VALUES (?, ?, ?, 1)',
        next,
        trimmed,
        model,
      ).lastInsertRowid;
    });
    return this.get(id);
  }

  activate(id: number): PromptVersion {
    this.get(id);
    this.db.transaction(() => {
      this.db.run('UPDATE prompt_versions SET is_active = 0');
      this.db.run('UPDATE prompt_versions SET is_active = 1 WHERE id = ?', id);
    });
    return this.get(id);
  }
}
