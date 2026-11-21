import { DatePipe } from '@angular/common'
import { httpResource } from '@angular/common/http'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
	untracked,
} from '@angular/core'
import { HlmButtonImports } from '@spartan-ng/helm/button'
import { HlmCardImports } from '@spartan-ng/helm/card'
import { HlmTextareaImports } from '@spartan-ng/helm/textarea'
import { ApiService } from '../../api.service'
import type { PromptVersion } from '../../models'

@Component({
	selector: 'app-agent-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, HlmButtonImports, HlmCardImports, HlmTextareaImports],
	template: `
		<div class="h-full overflow-y-auto">
			<div class="mx-auto grid max-w-6xl grid-cols-[1fr_20rem] items-start gap-6 px-6 py-8">
				<section class="flex min-w-0 flex-col gap-6">
					<div hlmCard>
						<div hlmCardHeader>
							<h2 hlmCardTitle class="font-semibold">Prompt agenta</h2>
							<p hlmCardDescription>
								Algorytm analizy meczów. Każdy zapis tworzy nową, niezmienną wersję (v{{
									nextVersion()
								}}), którą wybierzesz w nowym czacie. Model wybierasz osobno, w samej sesji czatu.
							</p>
						</div>
						<div hlmCardContent class="flex flex-col gap-4">
							<textarea
								hlmTextarea
								class="min-h-[26rem] font-mono text-[13px] leading-relaxed"
								[value]="draft()"
								(input)="draft.set($any($event.target).value)"
							></textarea>

							<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
								<button hlmBtn (click)="save()" [disabled]="!canSave() || saving()">
									{{ saving() ? 'Zapisywanie…' : 'Zapisz jako nową wersję' }}
								</button>
								@if (dirty()) {
									<button hlmBtn variant="outline" [disabled]="saving()" (click)="cancel()">
										Anuluj zmiany
									</button>
								}
								@if (base(); as b) {
									<span class="text-xs text-muted-foreground">
										{{ canSave() ? 'Zmiany względem v' + b.version : 'Bez zmian względem v' + b.version }}
									</span>
								}
								@if (error(); as e) {
									<span class="text-xs text-destructive">{{ e }}</span>
								}
							</div>
						</div>
					</div>

					<div hlmCard>
						<div hlmCardHeader>
							<h2 hlmCardTitle class="font-semibold">Stopka formatu</h2>
							<p hlmCardDescription>
								Stała, tylko do odczytu. Aplikacja dokleja ją do każdego promptu, żeby wyciągnąć werdykt
								z rozmowy. Nie musisz jej pisać.
							</p>
						</div>
						<div hlmCardContent>
							<pre
								class="max-h-72 overflow-auto rounded-lg bg-muted/60 p-4 text-xs leading-relaxed whitespace-pre-wrap"
								>{{ api.info.value()?.footer }}</pre
							>
						</div>
					</div>
				</section>

				<aside class="flex min-w-0 flex-col gap-3">
					<div class="flex items-baseline justify-between">
						<h2 class="text-sm font-semibold">Wersje</h2>
						<span class="text-xs text-muted-foreground tabular-nums">
							{{ versions.value()?.length ?? 0 }}
						</span>
					</div>
					@for (v of versions.value() ?? []; track v.id) {
						<div
							role="button"
							tabindex="0"
							class="rounded-xl border bg-card p-4 shadow-xs transition-all outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
							[class]="
								v.id === base()?.id
									? 'border-primary/50 ring-3 ring-primary/10'
									: 'hover:border-primary/30 hover:shadow-sm'
							"
							[attr.aria-pressed]="v.id === base()?.id"
							(click)="load(v)"
							(keydown.enter)="onCardKey($event, v)"
							(keydown.space)="onCardKey($event, v)"
						>
							<div class="flex items-center gap-2">
								<span class="font-medium">v{{ v.version }}</span>
								@if (v.isActive) {
									<span
										class="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success"
									>
										<span class="size-1.5 rounded-full bg-success"></span>
										aktywna
									</span>
								}
								<span class="ml-auto text-xs text-muted-foreground tabular-nums">
									{{ v.createdAt | date: 'dd.MM HH:mm' }}
								</span>
							</div>
							<p class="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
								{{ v.content }}
							</p>
							@if (!v.isActive) {
								<div class="mt-3">
									<button
										hlmBtn
										variant="secondary"
										size="sm"
										(click)="$event.stopPropagation(); activate(v)"
									>
										Aktywuj
									</button>
								</div>
							}
						</div>
					}
				</aside>
			</div>
		</div>
	`,
})
export class AgentPage {
	protected readonly api = inject(ApiService)

	protected readonly versions = httpResource<PromptVersion[]>(
		() => '/api/agent/versions',
	)

	protected readonly baseId = signal<number | null>(null)
	protected readonly draft = signal('')
	protected readonly saving = signal(false)
	protected readonly error = signal<string | null>(null)

	protected readonly base = computed(
		() => this.versions.value()?.find((v) => v.id === this.baseId()) ?? null,
	)
	protected readonly nextVersion = computed(
		() =>
			Math.max(0, ...(this.versions.value() ?? []).map((v) => v.version)) + 1,
	)
	protected readonly canSave = computed(() => {
		const base = this.base()
		const content = this.draft().trim()
		return !!content && (!base || content !== base.content.trim())
	})

	/** Edytor różni się od wczytanej wersji (też o same białe znaki) - można cofnąć zmiany. */
	protected readonly dirty = computed(() => {
		const base = this.base()
		return !!base && this.draft() !== base.content
	})

	constructor() {
		// po pierwszym załadowaniu wczytaj aktywną wersję do edytora
		effect(() => {
			const list = this.versions.value()
			if (list && untracked(this.baseId) === null) {
				const active = list.find((v) => v.isActive) ?? list[0]
				if (active) this.load(active)
			}
		})
	}

	protected load(version: PromptVersion) {
		this.baseId.set(version.id)
		this.draft.set(version.content)
		this.error.set(null)
	}

	/** Klawiatura na karcie wersji (Enter/Spacja); klawisze wciśnięte na przycisku w środku są pomijane. */
	protected onCardKey(event: Event, version: PromptVersion) {
		if (event.target !== event.currentTarget) return
		event.preventDefault()
		this.load(version)
	}

	/** Odrzuca niezapisane zmiany i wraca do treści wczytanej wersji. */
	protected cancel() {
		const base = this.base()
		if (base) this.load(base)
	}

	protected async save() {
		this.saving.set(true)
		this.error.set(null)
		try {
			const created = await this.api.saveVersion(this.draft())
			this.versions.reload()
			this.baseId.set(created.id)
		} catch (e) {
			this.error.set(e instanceof Error ? e.message : String(e))
		} finally {
			this.saving.set(false)
		}
	}

	protected async activate(version: PromptVersion) {
		await this.api.activateVersion(version.id)
		this.versions.reload()
	}
}
