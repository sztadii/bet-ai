import type { ChatStreamEvent } from './chat.service.js'

/**
 * Odpowiedź agenta liczona w tle, niezależnie od połączenia HTTP. Można się do niej podpinać
 * wielokrotnie (np. po odświeżeniu strony): nowy słuchacz dostaje najpierw tekst, który już
 * powstał, a potem zdarzenia na żywo aż do "done" / "error".
 */
export class ChatRun {
	/** Przerywa agenta (np. przy zamykaniu serwera); samo zamknięcie połączenia go NIE przerywa. */
	readonly abort = new AbortController()

	/** Dotychczas wysłany (przefiltrowany) tekst odpowiedzi. */
	private text = ''
	private last: ChatStreamEvent | null = null
	private readonly listeners = new Set<(event: ChatStreamEvent) => void>()

	constructor(readonly chatId: string) {}

	emit(event: ChatStreamEvent) {
		if (event.type === 'delta') this.text += event.text
		else this.last = event
		for (const listener of this.listeners) listener(event)
	}

	async *subscribe(signal?: AbortSignal): AsyncGenerator<ChatStreamEvent> {
		const queue: ChatStreamEvent[] = []
		let wake: (() => void) | null = null
		const listener = (event: ChatStreamEvent) => {
			queue.push(event)
			wake?.()
		}
		const onAbort = () => wake?.()

		if (this.text) queue.push({ type: 'delta', text: this.text })
		if (this.last) queue.push(this.last)
		this.listeners.add(listener)
		signal?.addEventListener('abort', onAbort)

		try {
			while (!signal?.aborted) {
				while (queue.length) {
					const event = queue.shift() as ChatStreamEvent
					yield event
					if (event.type !== 'delta') return
				}
				await new Promise<void>((resolve) => {
					wake = resolve
				})
				wake = null
			}
		} finally {
			this.listeners.delete(listener)
			signal?.removeEventListener('abort', onAbort)
		}
	}
}
