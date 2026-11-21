import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { ApiService } from '../../api.service';
import { Match, Pick, Prediction, VersionStats } from '../../models';

@Component({
  selector: 'app-matches-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, HlmBadgeImports, HlmButtonImports, HlmCardImports, HlmTableImports],
  template: `
    <div class="mx-auto flex h-full max-w-6xl flex-col gap-4 overflow-y-auto p-6">
      @if (stats.value()?.length) {
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="text-muted-foreground">Trafność typów (mecze z wpisanym wynikiem):</span>
          @for (s of stats.value(); track s.promptVersionId + s.model) {
            <span hlmBadge variant="secondary">
              v{{ s.version }} · {{ api.modelLabel(s.model) }}: {{ s.correct }}/{{ s.total }} ({{ percent(s) }}%)
            </span>
          }
        </div>
      }

      @for (m of matches.value() ?? []; track m.id) {
        <div hlmCard class="gap-3 py-4">
          <div hlmCardHeader class="flex-row items-center gap-3">
            <div class="min-w-0">
              <h2 hlmCardTitle class="truncate">{{ m.home }} – {{ m.away }}</h2>
              <p hlmCardDescription>
                {{ m.kickoffDate ? (m.kickoffDate | date: 'dd.MM.yyyy') : 'brak daty' }}
                @if (m.competition) {
                  · {{ m.competition }}
                }
              </p>
            </div>
            <div class="ml-auto flex items-center gap-1" role="group" aria-label="Faktyczny wynik">
              <span class="mr-1 text-xs text-muted-foreground">Wynik:</span>
              @for (o of outcomes; track o) {
                <button
                  hlmBtn
                  size="sm"
                  [variant]="m.actualOutcome === o ? 'default' : 'outline'"
                  (click)="setOutcome(m, o)"
                >
                  {{ o }}
                </button>
              }
            </div>
          </div>
          <div hlmCardContent>
            <div hlmTableContainer>
              <table hlmTable>
                <thead hlmTHead>
                  <tr hlmTr>
                    <th hlmTh>Prompt</th>
                    <th hlmTh>Typ</th>
                    <th hlmTh>Wynik</th>
                    <th hlmTh>Pewność</th>
                    <th hlmTh>Uzasadnienie</th>
                    <th hlmTh>Zaktualizowano</th>
                    <th hlmTh></th>
                  </tr>
                </thead>
                <tbody hlmTBody>
                  @for (p of m.predictions; track p.id) {
                    <tr hlmTr>
                      <td hlmTd class="whitespace-nowrap">v{{ p.promptVersion.version }} · {{ api.modelLabel(p.promptVersion.model) }}</td>
                      <td hlmTd>
                        <span hlmBadge [variant]="badgeVariant(m, p)">{{ p.pick ?? '?' }}</span>
                      </td>
                      <td hlmTd>{{ p.score ?? '–' }}</td>
                      <td hlmTd>{{ p.confidence !== null ? p.confidence + '%' : '–' }}</td>
                      <td hlmTd class="max-w-md whitespace-normal text-xs text-muted-foreground">{{ p.summary }}</td>
                      <td hlmTd class="whitespace-nowrap text-xs">{{ p.updatedAt | date: 'dd.MM HH:mm' }}</td>
                      <td hlmTd>
                        <a hlmBtn variant="link" size="sm" [routerLink]="['/chat', p.sessionId]">Czat</a>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      } @empty {
        <p class="py-16 text-center text-sm text-muted-foreground">
          Brak meczów. Porozmawiaj z agentem w zakładce Chat, a wyniki pojawią się tutaj.
        </p>
      }
    </div>
  `,
})
export class MatchesPage {
  protected readonly api = inject(ApiService);

  protected readonly matches = httpResource<Match[]>(() => '/api/matches');
  protected readonly stats = httpResource<VersionStats[]>(() => '/api/matches/stats');
  protected readonly outcomes: Pick[] = ['1', 'X', '2'];

  protected percent(s: VersionStats): number {
    return Math.round((s.correct / s.total) * 100);
  }

  protected badgeVariant(match: Match, p: Prediction) {
    if (!match.actualOutcome) return 'secondary';
    return p.pick === match.actualOutcome ? 'default' : 'destructive';
  }

  protected async setOutcome(match: Match, outcome: Pick) {
    await this.api.setActualOutcome(match.id, match.actualOutcome === outcome ? null : outcome);
    this.matches.reload();
    this.stats.reload();
  }
}
