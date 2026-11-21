import { NgTemplateOutlet } from '@angular/common'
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
		NgTemplateOutlet,
		HlmButtonImports,
		HlmTextareaImports,
		HlmTooltipImports,
	],
	template: `
		<div class="grid h-full grid-cols-[19rem_1fr]">
			<!-- lista sesji -->
			<aside class="flex min-h-0 flex-col gap-4 border-r p-4">
				<button hlmBtn (click)="newChat()">
					<span class="text-base leading-none">+</span>
					New chat
				</button>

				<ul class="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
					@for (c of chats.value() ?? []; track c.id) {
						<li>
							<a
								[routerLink]="['/chat', c.id]"
								class="block"
								[class]="selectableItem(c.id === chatId())"
							>
								<span class="block truncate font-medium">{{ c.title }}</span>
								@if (predictionParts(c.prediction); as p) {
									<span class="mt-0.5 block text-[13px] tabular-nums">
										<span class="font-semibold text-primary">{{ p.result }}</span>
										@if (p.confidence) {
											<span class="ml-1 text-muted-foreground">({{ p.confidence }})</span>
										}
									</span>
								}
							</a>
						</li>
					} @empty {
						<li class="px-3 py-2 text-sm text-muted-foreground">No chats yet. Start a new one.</li>
					}
				</ul>
			</aside>

			<!-- rozmowa -->
			<section class="flex min-h-0 flex-col bg-card">
				@if (chat.value(); as c) {
					<div class="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-2">
						<h1 class="min-w-0 truncate text-[15px] font-semibold">{{ liveChat()?.title ?? c.title }}</h1>
						<div class="ml-auto flex flex-wrap items-center gap-3">
							@if (locked()) {
								<span class="text-sm text-muted-foreground">
									Prompt v{{ c.promptVersion.version }} · {{ api.modelLabel(c.promptVersion.model) }}
								</span>
							} @else {
								<span
									hlmTooltip="Locks after the first message"
									position="bottom"
									tabindex="0"
									aria-label="Prompt and model lock after the first message"
									class="inline-flex cursor-help rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
								>
									<svg
										viewBox="0 0 24 24"
										class="size-4"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										aria-hidden="true"
									>
										<circle cx="12" cy="12" r="10" />
										<path d="M12 16v-4" />
										<path d="M12 8h.01" />
									</svg>
								</span>
								<label class="flex items-center gap-2 text-xs text-muted-foreground">
									Prompt
									<select
										[class]="selectClass"
										(change)="changeAgent({ promptVersionId: +$any($event.target).value })"
									>
										@for (v of versions.value() ?? []; track v.id) {
											<option [value]="v.id" [selected]="v.id === c.promptVersion.id">
												v{{ v.version }}{{ v.isActive ? ' (active)' : '' }}
											</option>
										}
									</select>
								</label>
								<label class="flex items-center gap-2 text-xs text-muted-foreground">
									Model
									<select [class]="selectClass" (change)="changeAgent({ model: $any($event.target).value })">
										@for (m of api.info.value()?.models ?? []; track m.id) {
											<option [value]="m.id" [selected]="m.id === c.promptVersion.model">
												{{ m.label }}
											</option>
										}
									</select>
								</label>
							}
							<button
								hlmBtn
								variant="outline"
								size="icon-sm"
								class="text-muted-foreground hover:text-destructive"
								title="Delete chat"
								aria-label="Delete chat"
								[disabled]="sending() || deleting()"
								(click)="deleteChat()"
							>
								<svg
									viewBox="0 0 24 24"
									class="size-4"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="M3 6h18" />
									<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
									<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
									<path d="M10 11v6" />
									<path d="M14 11v6" />
								</svg>
							</button>
						</div>
					</div>

					<div #scroller class="flex-1 overflow-y-auto">
						<div class="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
							@for (m of messages(); track m.id) {
								@if (m.role === 'user') {
									<div
										class="max-w-[80%] self-end rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-primary-foreground"
									>
										{{ m.content }}
									</div>
								} @else {
									<ng-container
										[ngTemplateOutlet]="assistantMessage"
										[ngTemplateOutletContext]="{ $implicit: m.content }"
									/>
								}
							}
							@if (sending()) {
								<ng-container
									[ngTemplateOutlet]="assistantMessage"
									[ngTemplateOutletContext]="{ $implicit: streaming() }"
								/>
							}
							@if (error(); as e) {
								<div
									class="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
								>
									{{ e }}
								</div>
							}
							@if (!messages().length && !sending()) {
								<div class="grid place-items-center py-16 text-center">
									<div>
										<div class="mx-auto mb-4 grid size-11 place-items-center rounded-full bg-primary/10 text-primary">
											<svg
												viewBox="0 0 24 24"
												class="size-5"
												fill="none"
												stroke="currentColor"
												stroke-width="2"
												stroke-linecap="round"
												stroke-linejoin="round"
												aria-hidden="true"
											>
												<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
											</svg>
										</div>
										<p class="font-medium">Start a match analysis</p>
										<p class="mt-1 max-w-sm text-sm text-muted-foreground">
											Tell me which match to analyze (teams, competition, date).
										</p>
									</div>
								</div>
							}
						</div>
					</div>

					<div class="px-6 pt-2 pb-4">
						<div class="mx-auto flex max-w-3xl flex-col gap-3">
							@if (prediction()?.summary; as summary) {
								<div class="flex items-start gap-3 rounded-xl bg-accent/60 px-4 py-2.5 text-sm">
									<span
										class="mt-0.5 shrink-0 text-xs font-semibold tracking-wide text-accent-foreground uppercase"
									>
										Verdict
									</span>
									<span class="text-foreground/80">{{ summary }}</span>
								</div>
							}
							<form
								class="rounded-2xl border bg-card p-2 shadow-xs transition-shadow focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25"
								(submit)="send($event)"
							>
								<div class="flex items-end gap-2">
									<textarea
										hlmTextarea
										class="max-h-48 min-h-10 flex-1 resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
										rows="1"
										placeholder="Message the agent…"
										[value]="draft()"
										(input)="draft.set($any($event.target).value)"
										(keydown.enter)="onEnter($event)"
										[disabled]="sending()"
									></textarea>
									<button
										hlmBtn
										type="submit"
										size="icon"
										class="shrink-0 rounded-full"
										aria-label="Send"
										[disabled]="sending() || !draft().trim()"
									>
										<svg
											viewBox="0 0 24 24"
											class="size-4"
											fill="none"
											stroke="currentColor"
											stroke-width="2.5"
											stroke-linecap="round"
											stroke-linejoin="round"
											aria-hidden="true"
										>
											<path d="M12 19V5" />
											<path d="m5 12 7-7 7 7" />
										</svg>
									</button>
								</div>
							</form>
							<p class="text-center text-[11px] text-muted-foreground">
								Enter to send · Shift+Enter for a new line
							</p>
						</div>
					</div>
				} @else if (chat.isLoading()) {
					<p class="p-6 text-sm text-muted-foreground">Loading…</p>
				}
			</section>
		</div>

		<ng-template #assistantMessage let-text>
			<div class="flex gap-3">
				<span
					class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary"
				>
					AI
				</span>
				<div class="min-w-0 flex-1 pt-1 text-sm leading-relaxed whitespace-pre-wrap">
					@if (text) {
						<span>{{ text }}</span>
					} @else {
						<span class="inline-flex items-center gap-2 text-muted-foreground">
							<span class="flex gap-1" aria-hidden="true">
								<span class="size-1.5 animate-pulse rounded-full bg-current"></span>
								<span class="size-1.5 animate-pulse rounded-full bg-current [animation-delay:200ms]"></span>
								<span class="size-1.5 animate-pulse rounded-full bg-current [animation-delay:400ms]"></span>
							</span>
							Agent is analyzing…
						</span>
					}
				</div>
			</div>
		</ng-template>
	`,
})
export class ChatPage {
	protected readonly api = inject(ApiService)
	private readonly router = inject(Router)
	private readonly confirmation = inject(ConfirmationService)

	protected readonly selectClass =
		'h-8 cursor-pointer rounded-md border border-input bg-card px-2 text-sm text-foreground outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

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

	protected readonly predictionLabel = predictionLabel
	protected readonly predictionParts = predictionParts
	protected readonly selectableItem = selectableItem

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
