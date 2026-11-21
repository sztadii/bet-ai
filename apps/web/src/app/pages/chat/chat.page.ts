import { DatePipe, NgTemplateOutlet } from '@angular/common'
import { HttpErrorResponse, httpResource } from '@angular/common/http'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	type ElementRef,
	effect,
	inject,
	input,
	linkedSignal,
	signal,
	untracked,
	viewChild,
} from '@angular/core'
import { Router, RouterLink } from '@angular/router'
import { HlmButtonImports } from '@spartan-ng/helm/button'
import { HlmSelectImports } from '@spartan-ng/helm/select'
import { HlmTextareaImports } from '@spartan-ng/helm/textarea'
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip'
import { ApiService } from '../../api.service'
import { ConfirmationService } from '../../confirmation/confirmation.service'
import { MarkdownPipe } from '../../helpers/markdown.pipe'
import { predictionLabel, predictionParts } from '../../helpers/prediction'
import { selectableItem } from '../../helpers/selectable-item'
import type {
	Chat,
	ChatStreamEvent,
	ChatSummary,
	Message,
	PromptVersion,
} from '../../models'

@Component({
	selector: 'app-chat-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		RouterLink,
		DatePipe,
		MarkdownPipe,
		NgTemplateOutlet,
		HlmButtonImports,
		HlmSelectImports,
		HlmTextareaImports,
		HlmTooltipImports,
	],
	templateUrl: './chat.page.html',
})
export class ChatPage {
	protected readonly api = inject(ApiService)
	private readonly router = inject(Router)
	private readonly confirmation = inject(ConfirmationService)

	/** Prompt/model pills in the header: white tiles with an icon and a label, same height as the Delete button. */
	protected readonly pillClass =
		'relative inline-flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border bg-card px-3 text-sm font-medium shadow-xs sm:flex-none sm:px-3.5'

	/** the :id URL parameter (withComponentInputBinding) */
	readonly id = input<string>()
	protected readonly chatId = computed(() => this.id() ?? null)

	protected readonly chats = httpResource<ChatSummary[]>(() => '/api/chats')
	protected readonly versions = httpResource<PromptVersion[]>(
		() => '/api/agent/versions',
	)
	protected readonly chat = httpResource<Chat>(() =>
		this.chatId() ? `/api/chats/${this.chatId()}` : undefined,
	)

	/** messages from the server + those appended locally during the conversation */
	protected readonly messages = linkedSignal<Message[]>(
		() => this.chat.value()?.messages ?? [],
	)
	protected readonly liveChat = signal<ChatSummary | null>(null)
	/** after the first message is sent (also while the answer is in progress) the agent is locked */
	protected readonly locked = computed(
		() =>
			this.sending() || (this.liveChat() ?? this.chat.value())?.locked === true,
	)
	/** The last agent answer in the conversation - the one the verdict belongs to. */
	protected readonly lastAssistantId = computed(() => {
		const list = this.messages()
		for (let i = list.length - 1; i >= 0; i--)
			if (list[i].role === 'assistant') return list[i].id
		return undefined
	})
	protected readonly prediction = computed(
		() => (this.liveChat() ?? this.chat.value())?.prediction ?? null,
	)

	protected readonly draft = signal('')
	protected readonly streaming = signal('')
	protected readonly sending = signal(false)
	protected readonly error = signal<string | null>(null)
	protected readonly deleting = signal(false)
	/** On narrow screens the chat list is a panel opened with a button (on wide screens it is always visible). */
	protected readonly listOpen = signal(false)

	private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller')
	private readonly composer =
		viewChild<ElementRef<HTMLTextAreaElement>>('composer')
	private abort: AbortController | null = null
	private previousId: string | null = null
	/** Unsent text per chat, so switching chats neither loses it nor carries it over. */
	private readonly drafts = new Map<string, string>()

	constructor() {
		inject(DestroyRef).onDestroy(() => this.abort?.abort())

		// switching the chat clears the conversation state; an unused "New chat" we leave is deleted,
		// and what was typed in the composer is remembered per chat
		effect(() => {
			const id = this.chatId()
			untracked(() => {
				const left = this.previousId
				if (left && left !== id) this.leave(left)
				this.previousId = id
				this.draft.set(id ? (this.drafts.get(id) ?? '') : '')
				this.listOpen.set(false)
			})
			this.abort?.abort()
			this.streaming.set('')
			this.sending.set(false)
			this.error.set(null)
			this.liveChat.set(null)
		})

		// the chat does not exist (e.g. deleted or an old URL) - go back to /chat, which picks the first chat
		effect(() => {
			const error = this.chat.error()
			if (
				error instanceof HttpErrorResponse &&
				(error.status === 400 || error.status === 404)
			)
				void this.router.navigate(['/chat'], { replaceUrl: true })
		})

		// after a page refresh the agent may still be working - attach to its answer
		effect(() => {
			const chat = this.chat.value()
			if (!chat?.running || chat.id !== this.chatId()) return
			if (untracked(() => this.sending())) return
			void this.attach(chat.id)
		})

		// auto-scroll to the bottom
		effect(() => {
			this.messages()
			this.streaming()
			const el = this.scroller()?.nativeElement
			if (el)
				queueMicrotask(() => {
					el.scrollTop = el.scrollHeight
				})
		})
	}

	/** Examples in an empty chat: clicking one puts it in the field, and Enter sends it. */
	protected readonly suggestions = [
		'Arsenal vs Chelsea',
		'Real Madrid vs Barcelona, La Liga',
		'Legia Warsaw vs Lech Poznań, Ekstraklasa',
	]

	/** The chat in which the agent is working right now (from the server or from this tab). */
	protected isRunning(chat: ChatSummary): boolean {
		return chat.running || (this.sending() && chat.id === this.chatId())
	}

	/** The answer text copied a moment ago (for a short "Copied"). */
	protected readonly copied = signal<string | null>(null)

	protected readonly predictionLabel = predictionLabel
	protected readonly predictionParts = predictionParts
	protected readonly selectableItem = selectableItem

	protected useSuggestion(text: string) {
		this.draft.set(text)
		this.composer()?.nativeElement.focus()
	}

	/** Leaving a chat: unsent text is remembered; an empty "New chat" (nothing typed) is deleted. */
	private leave(id: string) {
		const text = this.draft()
		if (text.trim()) {
			this.drafts.set(id, text)
			return
		}
		this.drafts.delete(id)
		if (this.sending()) return // the agent is working on it, so it is not an empty chat
		const summary = this.chats.value()?.find((c) => c.id === id)
		if (summary && (summary.locked || summary.running)) return

		// it disappears from the list right away; the server is asked again before anything is deleted
		this.chats.value.update((list) => list?.filter((c) => c.id !== id))
		void this.discardIfEmpty(id)
	}

	/** Deletes the chat only if the server confirms it is still empty (no messages, no answer in progress). */
	private async discardIfEmpty(id: string) {
		try {
			const fresh = (await this.api.listChats()).find((c) => c.id === id)
			if (fresh && !fresh.locked && !fresh.running)
				await this.api.deleteChat(id)
		} catch {
			// best-effort cleanup: the chat just stays if anything goes wrong
		}
		this.chats.reload()
	}

	protected async copy(text: string) {
		try {
			await navigator.clipboard.writeText(text)
			this.copied.set(text)
			setTimeout(() => this.copied() === text && this.copied.set(null), 1500)
		} catch {
			// clipboard unavailable (e.g. no permission) - do nothing
		}
	}

	/** The text shown in the Prompt select for a version id. */
	protected readonly promptLabel = (id: number): string => {
		const v = this.versions.value()?.find((x) => x.id === id)
		return v ? `v${v.version}${v.isActive ? ' (active)' : ''}` : ''
	}
	/** The text shown in the Model select for a model id. */
	protected readonly modelLabel = (id: string): string =>
		this.api.modelLabel(id)

	protected setPrompt(id: unknown) {
		void this.changeAgent({ promptVersionId: Number(id) })
	}
	protected setModel(id: unknown) {
		void this.changeAgent({ model: String(id) })
	}

	protected async changeAgent(patch: {
		promptVersionId?: number
		model?: string
	}) {
		const chatId = this.chatId()
		if (!chatId) return
		try {
			await this.api.updateChat(chatId, patch)
		} catch (e) {
			this.error.set(e instanceof Error ? e.message : String(e))
		}
		this.chat.reload()
		this.chats.reload()
	}

	/** An empty chat (no messages) is deleted without asking, since there is nothing to regret. */
	private async confirmDelete(): Promise<boolean> {
		if (!this.messages().length) return true

		// the chat title is the match name once the agent has given a verdict
		const summary = this.liveChat() ?? this.chat.value()
		const p = summary?.prediction
		return this.confirmation.confirm({
			title: p ? `Delete chat “${summary?.title}”?` : 'Delete this chat?',
			description: p
				? `The prediction ${this.predictionLabel(p) ?? '?'} will be deleted too. This can't be undone.`
				: "This can't be undone.",
			confirmLabel: 'Delete chat',
			destructive: true,
		})
	}

	protected async deleteChat() {
		const chatId = this.chatId()
		if (!chatId || this.deleting()) return

		if (!(await this.confirmDelete())) return

		this.deleting.set(true)
		try {
			await this.api.deleteChat(chatId)
		} catch (e) {
			this.error.set(e instanceof Error ? e.message : String(e))
			return
		} finally {
			this.deleting.set(false)
		}
		this.previousId = null
		this.drafts.delete(chatId)
		// the deleted chat disappears from the list right away; /chat redirects to the first chat or creates a new one
		this.chats.value.update((list) => list?.filter((c) => c.id !== chatId))
		await this.router.navigate(['/chat'])
		// we fetch the list only AFTER the navigation: earlier it would be empty (the guard creates the new chat),
		// and the same component handles the next chat, so nobody would refresh it
		this.chats.reload()
	}

	protected async newChat() {
		// one empty "New chat" is enough: go to it instead of creating another
		const empty = (await this.api.listChats()).find(
			(c) => !c.locked && !c.running,
		)
		if (empty) {
			if (empty.id !== this.chatId())
				await this.router.navigate(['/chat', empty.id])
			this.composer()?.nativeElement.focus()
			return
		}
		const created = await this.api.createChat()
		this.chats.reload()
		await this.router.navigate(['/chat', created.id])
	}

	protected onEnter(event: Event) {
		if ((event as KeyboardEvent).shiftKey) return
		event.preventDefault()
		void this.send()
	}

	protected async send(event?: Event) {
		event?.preventDefault()
		const content = this.draft().trim()
		const chatId = this.chatId()
		if (!content || !chatId || this.sending()) return

		this.draft.set('')
		this.error.set(null)
		this.streaming.set('')
		this.sending.set(true)
		this.messages.update((list) => [
			...list,
			{
				id: -Date.now(),
				role: 'user',
				content,
				createdAt: new Date().toISOString(),
			},
		])

		const abort = new AbortController()
		this.abort = abort
		await this.consume(
			chatId,
			this.api.sendMessage(chatId, content, abort.signal),
			abort,
			content,
		)
	}

	/** Shows the answer the agent is writing in the background (e.g. after a page refresh while it was working). */
	private async attach(chatId: string) {
		this.error.set(null)
		this.streaming.set('')
		this.sending.set(true)
		const abort = new AbortController()
		this.abort = abort
		await this.consume(chatId, this.api.attach(chatId, abort.signal), abort)
	}

	/** Receives the agent's events (a new message or attaching after a refresh). */
	private async consume(
		chatId: string,
		events: AsyncGenerator<ChatStreamEvent>,
		abort: AbortController,
		sentContent?: string,
	) {
		let finished = false
		try {
			for await (const event of events) {
				if (this.chatId() !== chatId) return // the user moved on to another chat
				switch (event.type) {
					case 'delta':
						this.streaming.update((text) => text + event.text)
						break
					case 'error':
						finished = true
						this.error.set(event.message)
						this.streaming.set('')
						// the server rolls back a failed first message - we restore the state and hand the text back for a retry
						if (sentContent && !this.messages().some((m) => m.id > 0))
							this.draft.set(sentContent)
						this.chat.reload()
						break
					case 'done':
						finished = true
						this.messages.update((list) => [...list, event.message])
						this.liveChat.set(event.chat)
						this.streaming.set('')
						this.chats.reload()
						break
				}
			}
			// the stream ended without a result (e.g. the agent finished before we attached) - take the state from the server
			if (!finished && this.chatId() === chatId) {
				this.chat.reload()
				this.chats.reload()
			}
		} catch (e) {
			if (!abort.signal.aborted)
				this.error.set(e instanceof Error ? e.message : String(e))
		} finally {
			if (this.chatId() === chatId) this.sending.set(false)
		}
	}
}
