import type { ChatStreamEvent } from './chat.service.js'

/**
 * The agent's answer computed in the background, independent of the HTTP connection. You can attach to it
 * many times (e.g. after a page refresh): a new listener first gets the text produced so far, and then
 * live events until "done" / "error".
 */
export class ChatRun {
	/** Aborts the agent (e.g. when the server shuts down); merely closing the connection does NOT abort it. */
	readonly abort = new AbortController()

	/** The (filtered) answer text sent so far. */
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
