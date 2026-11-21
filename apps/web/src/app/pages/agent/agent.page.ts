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
import { HlmTextareaImports } from '@spartan-ng/helm/textarea'
import { ApiService } from '../../api.service'
import type { PromptVersion } from '../../models'
import { selectableItem } from '../../selectable-item'

@Component({
	selector: 'app-agent-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, HlmButtonImports, HlmTextareaImports],
	template: `
		<div class="grid h-full grid-cols-[19rem_1fr]">
			<!-- wersje promptu -->
			<aside class="flex min-h-0 flex-col gap-3 border-r p-4">
				<div class="flex items-baseline justify-between px-1 pt-1">
					<h2 class="text-sm font-semibold">Wersje promptu</h2>
					<span class="text-xs text-muted-foreground tabular-nums">{{ versions.value()?.length ?? 0 }}</span>
				</div>

				<ul class="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
					@for (v of versions.value() ?? []; track v.id) {
						<li>
							<div
								role="button"
								tabindex="0"
								[class]="selectableItem(v.id === base()?.id)"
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
								<p class="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
									{{ v.content }}
								</p>
								@if (!v.isActive) {
									<button
										hlmBtn
										variant="outline"
										size="sm"
										class="mt-2 bg-card"
										(click)="$event.stopPropagation(); activate(v)"
									>
										Aktywuj
									</button>
								}
							</div>
						</li>
					}
				</ul>
			</aside>

			<!-- edytor -->
			<section class="flex min-h-0 flex-col bg-card">
				<div class="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b px-6 py-2">
					<h1 class="text-[15px] font-semibold">Prompt agenta</h1>
					<p class="text-xs text-muted-foreground">
						Każdy zapis tworzy nową, niezmienną wersję (v{{ nextVersion() }}), którą wybierzesz w nowym czacie.
					</p>
				</div>

				<div class="flex-1 overflow-y-auto">
					<div class="mx-auto flex max-w-3xl flex-col gap-4 px-6 py-6">
						<textarea
							hlmTextarea
							class="min-h-[28rem] font-mono text-[13px] leading-relaxed"
							[value]="draft()"
							(input)="draft.set($any($event.target).value)"
						></textarea>

						<details class="group rounded-lg border">
							<summary
								class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium select-none [&::-webkit-details-marker]:hidden"
							>
								<svg
									viewBox="0 0 24 24"
									class="size-4 text-muted-foreground transition-transform group-open:rotate-90"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="m9 18 6-6-6-6" />
								</svg>
								Stopka formatu
								<span class="text-xs font-normal text-muted-foreground">tylko do odczytu</span>
							</summary>
							<div class="flex flex-col gap-3 border-t px-4 py-4">
								<p class="text-xs text-muted-foreground">
									Aplikacja dokleja ją do każdego promptu, żeby wyciągnąć werdykt z rozmowy. Nie musisz jej pisać.
								</p>
								<pre
									class="max-h-72 overflow-auto rounded-md bg-muted/60 p-3 text-xs leading-relaxed whitespace-pre-wrap"
									>{{ api.info.value()?.footer }}</pre
								>
							</div>
						</details>
					</div>
				</div>

				<div class="border-t py-3">
					<div class="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 px-6">
						<button hlmBtn (click)="save()" [disabled]="!canSave() || saving()">
							{{ saving() ? 'Zapisywanie…' : 'Zapisz jako nową wersję' }}
						</button>
						@if (dirty()) {
							<button hlmBtn variant="outline" [disabled]="saving()" (click)="cancel()">Anuluj zmiany</button>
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
			</section>
		</div>
	`,
})
export class AgentPage {
	protected readonly api = inject(ApiService)
	protected readonly selectableItem = selectableItem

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

	/** Klawiatura na elemencie wersji (Enter/Spacja); klawisze wciśnięte na przycisku w środku są pomijane. */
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
