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
import { ConfirmationService } from '../../confirmation/confirmation.service'
import { diffLines } from '../../helpers/line-diff'
import { selectableItem } from '../../helpers/selectable-item'
import type { PromptVersion } from '../../models'

@Component({
	selector: 'app-agent-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, HlmButtonImports, HlmTextareaImports],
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

	/** The version loaded into the editor; `null` when we are writing a new version from scratch (or the list is still loading). */
	protected readonly baseId = signal<number | null>(null)
	protected readonly creating = signal(false)
	protected readonly draft = signal('')
	protected readonly saving = signal(false)
	/** On narrow screens the version list is a panel opened with a button (on wide screens it is always visible). */
	protected readonly listOpen = signal(false)
	protected readonly error = signal<string | null>(null)

	protected readonly base = computed(
		() => this.versions.value()?.find((v) => v.id === this.baseId()) ?? null,
	)
	protected readonly nextVersion = computed(
		() =>
			Math.max(0, ...(this.versions.value() ?? []).map((v) => v.version)) + 1,
	)

	/** "Update vN": the content differs from the loaded version (the server trims whitespace anyway). */
	protected readonly canUpdate = computed(() => {
		const base = this.base()
		const content = this.draft().trim()
		return !!base && !!content && content !== base.content.trim()
	})
	/** "Save as v(N+1)": whenever the editor has anything - also unchanged, i.e. a copy of the loaded version. */
	protected readonly canCreate = computed(() => !!this.draft().trim())

	/** A version can be deleted when it is not active and has no chats. */
	protected readonly canDelete = computed(() => {
		const base = this.base()
		return !!base && !base.isActive && base.chatCount === 0
	})

	/** There are unsaved changes (even whitespace-only) - they can be discarded. New version: anything typed. */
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

	/** The difference between the loaded version (or empty text) and what is in the editor, line by line. */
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
		// after the first load, load the active version into the editor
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
		this.listOpen.set(false)
		this.creating.set(false)
		this.baseId.set(version.id)
		this.draft.set(version.content)
		this.error.set(null)
	}

	/** The version we came from before "+ New" - where "Cancel" returns to. */
	private cameFromId: number | null = null

	/** An empty editor for a completely new version (next number). */
	protected startNew() {
		this.listOpen.set(false)
		if (!this.creating()) this.cameFromId = this.baseId()
		this.creating.set(true)
		this.baseId.set(null)
		this.draft.set('')
		this.error.set(null)
		this.tab.set('edit')
	}

	/** Keyboard on a version item (Enter/Space); keys pressed on a button inside are ignored. */
	protected onCardKey(event: Event, version: PromptVersion) {
		if (event.target !== event.currentTarget) return
		event.preventDefault()
		this.load(version)
	}

	/** Discards unsaved changes: goes back to the loaded version's content. */
	protected cancel() {
		const base = this.base()
		if (base) this.load(base)
	}

	/** Leaves the new-version editor (the draft is dropped) and goes back to the version we came from. */
	protected cancelNew() {
		const list = this.versions.value() ?? []
		const back =
			list.find((v) => v.id === this.cameFromId) ??
			list.find((v) => v.isActive) ??
			list[0]
		if (back) this.load(back)
	}

	/** Saves changes to the loaded version (the number and active state stay). */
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

	/** Saves the editor content as a new version (next number, active right away). */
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
			// after deletion we go back to the active version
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
