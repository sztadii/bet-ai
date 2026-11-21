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

	protected readonly stats = computed(() => {
		const text = this.draft()
		const trimmed = text.trim()
		return {
			lines: text.split('\n').length,
			words: trimmed ? trimmed.split(/\s+/).length : 0,
			chars: text.length,
		}
	})

	/** Różnica między wczytaną wersją a tym, co jest w edytorze (linia po linii). */
	protected readonly diff = computed(() => {
		const base = this.base()
		return base ? diffLines(base.content, this.draft()) : []
	})
	protected readonly diffStats = computed(() => ({
		added: this.diff().filter((l) => l.type === 'add').length,
		removed: this.diff().filter((l) => l.type === 'del').length,
	}))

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
