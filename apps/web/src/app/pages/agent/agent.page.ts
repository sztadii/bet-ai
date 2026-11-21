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
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip'
import { ApiService } from '../../api.service'
import { ConfirmationService } from '../../confirmation/confirmation.service'
import { diffLines } from '../../line-diff'
import type { PromptVersion } from '../../models'
import { selectableItem } from '../../selectable-item'

@Component({
	selector: 'app-agent-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, HlmButtonImports, HlmTextareaImports, HlmTooltipImports],
	templateUrl: './agent.page.html',
})
export class AgentPage {
	protected readonly api = inject(ApiService)
	private readonly confirmation = inject(ConfirmationService)
	protected readonly selectableItem = selectableItem

	protected readonly versions = httpResource<PromptVersion[]>(
		() => '/api/agent/versions',
	)

	protected readonly tabs = [
		{ id: 'edit', label: 'Edit' },
		{ id: 'preview', label: 'Preview' },
		{ id: 'changes', label: 'Changes' },
	] as const
	protected readonly tab = signal<'edit' | 'preview' | 'changes'>('edit')

	/** Wersja wczytana do edytora; `null`, gdy piszemy nową wersję od zera (albo lista jeszcze się ładuje). */
	protected readonly baseId = signal<number | null>(null)
	protected readonly creating = signal(false)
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

	/** "Update vN": treść różni się od wczytanej wersji (serwer i tak przycina białe znaki). */
	protected readonly canUpdate = computed(() => {
		const base = this.base()
		const content = this.draft().trim()
		return !!base && !!content && content !== base.content.trim()
	})
	/** "Save as v(N+1)": zawsze, gdy w edytorze coś jest - także bez zmian, czyli kopia wczytanej wersji. */
	protected readonly canCreate = computed(() => !!this.draft().trim())

	/** Usunąć można wersję, która nie jest aktywna i nie ma rozmów. */
	protected readonly canDelete = computed(() => {
		const base = this.base()
		return !!base && !base.isActive && base.chatCount === 0
	})

	/** Są niezapisane zmiany (też o same białe znaki) - można je odrzucić. Nowa wersja: cokolwiek wpisano. */
	protected readonly dirty = computed(() => {
		const base = this.base()
		return base ? this.draft() !== base.content : !!this.draft().trim()
	})

	protected readonly stats = computed(() => {
		const text = this.draft()
		const trimmed = text.trim()
		return {
			lines: text.split('\n').length,
			words: trimmed ? trimmed.split(/\s+/).length : 0,
			chars: text.length,
		}
	})

	/** Różnica między wczytaną wersją (albo pustym tekstem) a tym, co jest w edytorze, linia po linii. */
	protected readonly diff = computed(() => {
		const base = this.base()
		return diffLines(base?.content ?? '', this.draft())
	})
	protected readonly diffStats = computed(() => ({
		added: this.diff().filter((l) => l.type === 'add').length,
		removed: this.diff().filter((l) => l.type === 'del').length,
	}))

	private initialized = false

	constructor() {
		// po pierwszym załadowaniu wczytaj aktywną wersję do edytora
		effect(() => {
			const list = this.versions.value()
			if (list && !this.initialized) {
				this.initialized = true
				const active = list.find((v) => v.isActive) ?? list[0]
				if (active) untracked(() => this.load(active))
			}
		})
	}

	protected load(version: PromptVersion) {
		this.creating.set(false)
		this.baseId.set(version.id)
		this.draft.set(version.content)
		this.error.set(null)
	}

	/** Pusty edytor na zupełnie nową wersję (kolejny numer). */
	protected startNew() {
		this.creating.set(true)
		this.baseId.set(null)
		this.draft.set('')
		this.error.set(null)
		this.tab.set('edit')
	}

	/** Klawiatura na elemencie wersji (Enter/Spacja); klawisze wciśnięte na przycisku w środku są pomijane. */
	protected onCardKey(event: Event, version: PromptVersion) {
		if (event.target !== event.currentTarget) return
		event.preventDefault()
		this.load(version)
	}

	/** Odrzuca niezapisane zmiany: wraca do treści wczytanej wersji albo czyści edytor nowej. */
	protected cancel() {
		const base = this.base()
		if (base) this.load(base)
		else this.draft.set('')
	}

	/** Zapisuje zmiany w wczytanej wersji (numer i aktywność zostają). */
	protected async update() {
		const base = this.base()
		if (!base) return
		await this.run(async () => {
			const updated = await this.api.updateVersion(base.id, this.draft())
			this.versions.value.update((list) =>
				list?.map((v) => (v.id === updated.id ? updated : v)),
			)
			this.versions.reload()
			this.draft.set(updated.content)
		})
	}

	/** Zapisuje treść z edytora jako nową wersję (kolejny numer, od razu aktywną). */
	protected async create() {
		await this.run(async () => {
			const created = await this.api.saveVersion(this.draft())
			this.versions.value.update((list) => [
				created,
				...(list ?? []).map((v) => ({ ...v, isActive: false })),
			])
			this.versions.reload()
			this.load(created)
		})
	}

	protected async remove() {
		const base = this.base()
		if (!base || !this.canDelete()) return

		const confirmed = await this.confirmation.confirm({
			title: `Delete v${base.version}?`,
			description: "No chat uses it. This can't be undone.",
			confirmLabel: `Delete v${base.version}`,
			destructive: true,
		})
		if (!confirmed) return

		await this.run(async () => {
			await this.api.deleteVersion(base.id)
			const rest = (this.versions.value() ?? []).filter((v) => v.id !== base.id)
			this.versions.value.set(rest)
			this.versions.reload()
			// po usunięciu wracamy do aktywnej wersji
			const next = rest.find((v) => v.isActive) ?? rest[0]
			if (next) this.load(next)
		})
	}

	protected async activate(version: PromptVersion) {
		await this.api.activateVersion(version.id)
		this.versions.reload()
	}

	private async run(action: () => Promise<void>) {
		this.saving.set(true)
		this.error.set(null)
		try {
			await action()
		} catch (e) {
			this.error.set(e instanceof Error ? e.message : String(e))
		} finally {
			this.saving.set(false)
		}
	}
}
