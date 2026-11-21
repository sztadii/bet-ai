import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmLabelImports } from '@spartan-ng/helm/label';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { ApiService } from '../../api.service';
import { AgentInfo, PromptVersion } from '../../models';

@Component({
  selector: 'app-agent-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, HlmButtonImports, HlmBadgeImports, HlmCardImports, HlmLabelImports, HlmTextareaImports],
  template: `
    <div class="grid h-full grid-cols-[1fr_22rem] gap-6 overflow-y-auto p-6">
      <section class="flex min-w-0 flex-col gap-4">
        <div hlmCard>
          <div hlmCardHeader>
            <h2 hlmCardTitle>Prompt agenta</h2>
            <p hlmCardDescription>
              Algorytm analizy meczów. Każdy zapis tworzy nową, niezmienną wersję (v{{ nextVersion() }}),
              którą od razu można testować w czacie.
            </p>
          </div>
          <div hlmCardContent class="flex flex-col gap-4">
            <textarea
              hlmTextarea
              class="min-h-96 font-mono text-sm"
              [value]="draft()"
              (input)="draft.set($any($event.target).value)"
            ></textarea>

            <div class="flex items-end gap-4">
              <div class="flex flex-col gap-1.5">
                <label hlmLabel for="model">Model</label>
                <select
                  id="model"
                  class="h-9 rounded-md border bg-background px-2 text-sm"
                  [value]="model()"
                  (change)="model.set($any($event.target).value)"
                >
                  @for (m of info.value()?.models ?? []; track m) {
                    <option [value]="m" [selected]="m === model()">{{ m }}</option>
                  }
                </select>
              </div>
              <button hlmBtn (click)="save()" [disabled]="!canSave() || saving()">
                {{ saving() ? 'Zapisywanie…' : 'Zapisz jako nową wersję' }}
              </button>
              @if (base(); as b) {
                <span class="pb-2 text-xs text-muted-foreground">
                  {{ canSave() ? 'Zmiany względem v' + b.version : 'Bez zmian względem v' + b.version }}
                </span>
              }
              @if (error(); as e) {
                <span class="pb-2 text-xs text-destructive">{{ e }}</span>
              }
            </div>
          </div>
        </div>

        <div hlmCard>
          <div hlmCardHeader>
            <h2 hlmCardTitle>Stopka formatu (stała, tylko do odczytu)</h2>
            <p hlmCardDescription>
              Aplikacja dokleja ją do każdego promptu, żeby wyciągnąć werdykt z rozmowy. Nie musisz jej pisać.
            </p>
          </div>
          <div hlmCardContent>
            <pre class="overflow-x-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{{ info.value()?.footer }}</pre>
          </div>
        </div>
      </section>

      <aside class="flex min-w-0 flex-col gap-2">
        <h2 class="text-sm font-semibold">Wersje</h2>
        @for (v of versions.value() ?? []; track v.id) {
          <div hlmCard class="gap-2 py-3" [class.ring-2]="v.id === base()?.id" [class.ring-primary]="v.id === base()?.id">
            <div hlmCardContent class="flex flex-col gap-2 px-4">
              <div class="flex items-center gap-2">
                <span class="font-medium">v{{ v.version }}</span>
                <span hlmBadge variant="outline">{{ v.model }}</span>
                @if (v.isActive) {
                  <span hlmBadge>aktywna</span>
                }
                <span class="ml-auto text-xs text-muted-foreground">{{ v.createdAt | date: 'dd.MM HH:mm' }}</span>
              </div>
              <p class="line-clamp-3 text-xs text-muted-foreground">{{ v.content }}</p>
              <div class="flex gap-2">
                <button hlmBtn variant="outline" size="sm" (click)="load(v)">Wczytaj</button>
                @if (!v.isActive) {
                  <button hlmBtn variant="secondary" size="sm" (click)="activate(v)">Aktywuj</button>
                }
              </div>
            </div>
          </div>
        }
      </aside>
    </div>
  `,
})
export class AgentPage {
  private readonly api = inject(ApiService);

  protected readonly versions = httpResource<PromptVersion[]>(() => '/api/agent/versions');
  protected readonly info = httpResource<AgentInfo>(() => '/api/agent');

  protected readonly baseId = signal<number | null>(null);
  protected readonly draft = signal('');
  protected readonly model = signal('sonnet');
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly base = computed(() => this.versions.value()?.find((v) => v.id === this.baseId()) ?? null);
  protected readonly nextVersion = computed(() => Math.max(0, ...(this.versions.value() ?? []).map((v) => v.version)) + 1);
  protected readonly canSave = computed(() => {
    const base = this.base();
    const content = this.draft().trim();
    return !!content && (!base || content !== base.content.trim() || this.model() !== base.model);
  });

  constructor() {
    // po pierwszym załadowaniu wczytaj aktywną wersję do edytora
    effect(() => {
      const list = this.versions.value();
      if (list && untracked(this.baseId) === null) {
        const active = list.find((v) => v.isActive) ?? list[0];
        if (active) this.load(active);
      }
    });
  }

  protected load(version: PromptVersion) {
    this.baseId.set(version.id);
    this.draft.set(version.content);
    this.model.set(version.model);
    this.error.set(null);
  }

  protected async save() {
    this.saving.set(true);
    this.error.set(null);
    try {
      const created = await this.api.saveVersion(this.draft(), this.model());
      this.versions.reload();
      this.baseId.set(created.id);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected async activate(version: PromptVersion) {
    await this.api.activateVersion(version.id);
    this.versions.reload();
  }
}
