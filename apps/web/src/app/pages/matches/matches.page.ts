import { DatePipe } from '@angular/common'
import { httpResource } from '@angular/common/http'
import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { RouterLink } from '@angular/router'
import { HlmCardImports } from '@spartan-ng/helm/card'
import { ApiService } from '../../api.service'
import type { Match, Pick, Prediction, VersionStats } from '../../models'

@Component({
	selector: 'app-matches-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, RouterLink, HlmCardImports],
	template: `
		<div class="h-full overflow-y-auto">
			<div class="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-8">
				@if (stats.value()?.length) {
					<section class="flex flex-col gap-3">
						<div class="flex items-baseline gap-2">
							<h2 class="text-sm font-semibold">Prediction accuracy</h2>
							<span class="text-xs text-muted-foreground">matches with a recorded result</span>
						</div>
						<div class="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
							@for (s of stats.value(); track s.promptVersionId + s.model) {
								<div class="rounded-xl border bg-card p-4 shadow-xs">
									<div class="text-xs text-muted-foreground">
										v{{ s.version }} · {{ api.modelLabel(s.model) }}
									</div>
									<div class="mt-1 flex items-baseline gap-2">
										<span class="text-2xl font-semibold tabular-nums">{{ percent(s) }}%</span>
										<span class="text-xs text-muted-foreground tabular-nums">
											{{ s.correct }}/{{ s.total }}
										</span>
									</div>
									<div class="mt-3 h-1 overflow-hidden rounded-full bg-muted">
										<div class="h-full rounded-full bg-success" [style.width.%]="percent(s)"></div>
									</div>
								</div>
							}
						</div>
					</section>
				}

				<section class="flex flex-col gap-4">
					@for (m of matches.value() ?? []; track m.id) {
						<article hlmCard class="shrink-0 gap-0 py-0">
							<div class="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
								<div class="min-w-0">
									<h2 class="truncate text-[15px] font-semibold">{{ m.home }} – {{ m.away }}</h2>
									<p class="mt-0.5 text-xs text-muted-foreground">
										{{ m.kickoffDate ? (m.kickoffDate | date: 'd MMM y') : 'no date' }}
										@if (m.competition) {
											· {{ m.competition }}
										}
									</p>
								</div>
								<div class="ml-auto flex items-center gap-2" role="group" aria-label="Actual result">
									<span class="text-xs text-muted-foreground">Result</span>
									<div class="inline-flex rounded-lg bg-muted p-0.5">
										@for (o of outcomes; track o) {
											<button
												type="button"
												class="min-w-9 rounded-md px-3 py-1 text-sm font-medium transition-colors"
												[class]="
													m.actualOutcome === o
														? 'bg-primary text-primary-foreground shadow-xs'
														: 'text-muted-foreground hover:bg-card hover:text-foreground'
												"
												[attr.aria-pressed]="m.actualOutcome === o"
												(click)="setOutcome(m, o)"
											>
												{{ o }}
											</button>
										}
									</div>
								</div>
							</div>

							<div class="border-t">
								<div
									class="grid grid-cols-[9rem_4.5rem_4rem_8rem_minmax(0,1fr)_1rem] items-center gap-4 px-5 py-2 text-xs font-medium text-muted-foreground"
								>
									<span>Prompt</span>
									<span>Pick</span>
									<span>Score</span>
									<span>Confidence</span>
									<span>Reasoning</span>
									<span></span>
								</div>
								<ul class="divide-y divide-border/60 border-t border-border/60">
									@for (p of m.predictions; track p.id) {
										<li>
											<a
												[routerLink]="['/chat', p.sessionId]"
												class="group grid grid-cols-[9rem_4.5rem_4rem_8rem_minmax(0,1fr)_1rem] items-center gap-4 px-5 py-3 text-sm transition-colors hover:bg-muted/50"
											>
												<span>
													v{{ p.promptVersion.version }} · {{ api.modelLabel(p.promptVersion.model) }}
												</span>
												<span class="flex items-center gap-1.5">
													<span [class]="pickClass(m, p)" [attr.title]="pickTitle(m, p)">
														{{ p.pick ?? '?' }}
													</span>
													@if (m.actualOutcome) {
														<span
															class="text-xs font-semibold"
															[class]="p.pick === m.actualOutcome ? 'text-success' : 'text-destructive'"
															aria-hidden="true"
														>
															{{ p.pick === m.actualOutcome ? '✓' : '✗' }}
														</span>
													}
												</span>
												<span class="font-medium tabular-nums">{{ p.score ?? '–' }}</span>
												@if (p.confidence !== null) {
													<span class="flex items-center gap-2">
														<span class="w-9 tabular-nums">{{ p.confidence }}%</span>
														<span class="h-1 w-12 overflow-hidden rounded-full bg-muted">
															<span
																class="block h-full rounded-full bg-primary/70"
																[style.width.%]="p.confidence"
															></span>
														</span>
													</span>
												} @else {
													<span class="text-muted-foreground">–</span>
												}
												<span
													class="line-clamp-2 text-xs leading-relaxed text-muted-foreground"
													[attr.title]="p.summary"
												>
													{{ p.summary }}
												</span>
												<svg
													viewBox="0 0 24 24"
													class="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
													fill="none"
													stroke="currentColor"
													stroke-width="2"
													stroke-linecap="round"
													stroke-linejoin="round"
													aria-hidden="true"
												>
													<path d="m9 18 6-6-6-6" />
												</svg>
											</a>
										</li>
									}
								</ul>
							</div>
						</article>
					} @empty {
						<div class="grid place-items-center py-24 text-center">
							<div>
								<p class="font-medium">No matches yet</p>
								<p class="mt-1 max-w-sm text-sm text-muted-foreground">
									Chat with the agent in the Chat tab and the results will show up here.
								</p>
							</div>
						</div>
					}
				</section>
			</div>
		</div>
	`,
})
export class MatchesPage {
	protected readonly api = inject(ApiService)

	protected readonly matches = httpResource<Match[]>(() => '/api/matches')
	protected readonly stats = httpResource<VersionStats[]>(
		() => '/api/matches/stats',
	)
	protected readonly outcomes: Pick[] = ['1', 'X', '2']

	protected percent(s: VersionStats): number {
		return Math.round((s.correct / s.total) * 100)
	}

	/** Typ jest szary, dopóki nie ma faktycznego wyniku; potem zielony (trafiony) lub czerwony. */
	protected pickClass(match: Match, p: Prediction): string {
		const base =
			'inline-grid size-7 place-items-center rounded-md text-sm font-semibold'
		if (!match.actualOutcome) return `${base} bg-muted text-foreground`
		return p.pick === match.actualOutcome
			? `${base} bg-success/15 text-success`
			: `${base} bg-destructive/10 text-destructive`
	}

	protected pickTitle(match: Match, p: Prediction): string | null {
		if (!match.actualOutcome) return null
		return p.pick === match.actualOutcome ? 'Correct' : 'Wrong'
	}

	protected async setOutcome(match: Match, outcome: Pick) {
		await this.api.setActualOutcome(
			match.id,
			match.actualOutcome === outcome ? null : outcome,
		)
		this.matches.reload()
		this.stats.reload()
	}
}
