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
import { HlmTextareaImports } from '@spartan-ng/helm/textarea'
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip'
import { ApiService } from '../../api.service'
import { ConfirmationService } from '../../confirmation/confirmation.service'
import { MarkdownPipe } from '../../markdown.pipe'
import type {
	Chat,
	ChatStreamEvent,
	ChatSummary,
	Message,
	PromptVersion,
} from '../../models'
import { predictionLabel, predictionParts } from '../../prediction'
import { selectableItem } from '../../selectable-item'

@Component({
	selector: 'app-chat-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		RouterLink,
		DatePipe,
		MarkdownPipe,
		NgTemplateOutlet,
		HlmButtonImports,
		HlmTextareaImports,
		HlmTooltipImports,
	],
	templateUrl: './chat.page.html',
})
export class ChatPage {
	protected readonly api = inject(ApiService)
	private readonly router = inject(Router)
	private readonly confirmation = inject(ConfirmationService)

	/** Pigułki prompt/model w nagłówku: białe kafelki z ikoną i etykietą, wysokość jak przycisk kosza. */
	protected readonly pillClass =
		'relative inline-flex h-10 items-center gap-2.5 rounded-xl border bg-card px-3.5 text-sm font-medium shadow-xs'
	protected readonly pillInteractiveClass =
		'cursor-pointer transition-colors hover:border-primary/50 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50'
	protected readonly selectClass =
		'cursor-pointer appearance-none bg-transparent pr-5 font-semibold text-foreground outline-none'

	/** parametr :id z URL (withComponentInputBinding) */
	readonly id = input<string>()
	protected readonly chatId = computed(() => this.id() ?? null)

	protected readonly chats = httpResource<ChatSummary[]>(() => '/api/chats')
	protected readonly versions = httpResource<PromptVersion[]>(
		() => '/api/agent/versions',
	)
	protected readonly chat = httpResource<Chat>(() =>
		this.chatId() ? `/api/chats/${this.chatId()}` : undefined,
	)

	/** wiadomości z serwera + te dopisane lokalnie w trakcie rozmowy */
	protected readonly messages = linkedSignal<Message[]>(
		() => this.chat.value()?.messages ?? [],
	)
	protected readonly liveChat = signal<ChatSummary | null>(null)
	/** po wysłaniu pierwszej wiadomości (także w trakcie odpowiedzi) agent jest zablokowany */
	protected readonly locked = computed(
		() =>
			this.sending() || (this.liveChat() ?? this.chat.value())?.locked === true,
	)
	protected readonly prediction = computed(
		() => (this.liveChat() ?? this.chat.value())?.prediction ?? null,
	)

	protected readonly draft = signal('')
	protected readonly streaming = signal('')
	protected readonly sending = signal(false)
	protected readonly error = signal<string | null>(null)
	protected readonly deleting = signal(false)

	private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller')
	private readonly composer =
		viewChild<ElementRef<HTMLTextAreaElement>>('composer')
	private abort: AbortController | null = null

	constructor() {
		inject(DestroyRef).onDestroy(() => this.abort?.abort())

		// przełączenie czatu czyści stan rozmowy
		effect(() => {
			this.chatId()
			this.abort?.abort()
			this.streaming.set('')
			this.sending.set(false)
			this.error.set(null)
			this.liveChat.set(null)
		})

		// czat, którego nie ma (np. usunięty albo stary adres) - wracamy do /chat, który wybierze pierwszy czat
		effect(() => {
			const error = this.chat.error()
			if (
				error instanceof HttpErrorResponse &&
				(error.status === 400 || error.status === 404)
			)
				void this.router.navigate(['/chat'], { replaceUrl: true })
		})

		// po odświeżeniu strony agent może jeszcze pracować - podpinamy się pod jego odpowiedź
		effect(() => {
			const chat = this.chat.value()
			if (!chat?.running || chat.id !== this.chatId()) return
			if (untracked(() => this.sending())) return
			void this.attach(chat.id)
		})

		// auto-scroll na dół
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

	/** Przykłady w pustym czacie: kliknięcie wpisuje je do pola, a Enter wysyła. */
	protected readonly suggestions = [
		'Arsenal vs Chelsea',
		'Real Madrid vs Barcelona, La Liga',
		'Legia Warsaw vs Lech Poznań, Ekstraklasa',
	]

	/** Czat, w którym agent właśnie pracuje (z serwera albo z tej karty). */
	protected isRunning(chat: ChatSummary): boolean {
		return chat.running || (this.sending() && chat.id === this.chatId())
	}

	/** Tekst odpowiedzi skopiowany przed chwilą (do krótkiego "Copied"). */
	protected readonly copied = signal<string | null>(null)

	protected readonly predictionLabel = predictionLabel
	protected readonly predictionParts = predictionParts
	protected readonly selectableItem = selectableItem

	protected useSuggestion(text: string) {
		this.draft.set(text)
		this.composer()?.nativeElement.focus()
	}

	protected async copy(text: string) {
		try {
			await navigator.clipboard.writeText(text)
			this.copied.set(text)
			setTimeout(() => this.copied() === text && this.copied.set(null), 1500)
		} catch {
			// schowek niedostępny (np. brak uprawnień) - nic nie robimy
		}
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

	/** Pusty czat (bez wiadomości) usuwamy bez pytania, bo nie ma czego żałować. */
	private async confirmDelete(): Promise<boolean> {
		if (!this.messages().length) return true

		// tytuł czatu to nazwa meczu, gdy agent wydał już werdykt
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
		this.chats.reload()
		await this.router.navigate(['/chat'])
	}

	protected async newChat() {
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

	/** Pokazuje odpowiedź, którą agent pisze w tle (np. po odświeżeniu strony w trakcie jego pracy). */
	private async attach(chatId: string) {
		this.error.set(null)
		this.streaming.set('')
		this.sending.set(true)
		const abort = new AbortController()
		this.abort = abort
		await this.consume(chatId, this.api.attach(chatId, abort.signal), abort)
	}

	/** Odbiera zdarzenia agenta (nowa wiadomość albo podpięcie po odświeżeniu). */
	private async consume(
		chatId: string,
		events: AsyncGenerator<ChatStreamEvent>,
		abort: AbortController,
		sentContent?: string,
	) {
		let finished = false
		try {
			for await (const event of events) {
				if (this.chatId() !== chatId) return // użytkownik przeszedł do innego czatu
				if (event.type === 'delta') {
					this.streaming.update((text) => text + event.text)
				} else if (event.type === 'error') {
					finished = true
					this.error.set(event.message)
					this.streaming.set('')
					// serwer cofa nieudaną pierwszą wiadomość - odtwarzamy stan i oddajemy tekst do ponowienia
					if (sentContent && !this.messages().some((m) => m.id > 0))
						this.draft.set(sentContent)
					this.chat.reload()
				} else {
					finished = true
					this.messages.update((list) => [...list, event.message])
					this.liveChat.set(event.chat)
					this.streaming.set('')
					this.chats.reload()
				}
			}
			// strumień skończył się bez wyniku (np. agent zdążył skończyć przed podpięciem) - bierzemy stan z serwera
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
