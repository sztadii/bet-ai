import {
	HttpClient,
	HttpErrorResponse,
	httpResource,
} from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { firstValueFrom, type Observable } from 'rxjs'
import type {
	AgentInfo,
	ChatStreamEvent,
	ChatSummary,
	Match,
	Pick,
	PromptVersion,
} from './models'

@Injectable({ providedIn: 'root' })
export class ApiService {
	private readonly http = inject(HttpClient)

	/** dostępne modele, model domyślny i stopka formatu */
	readonly info = httpResource<AgentInfo>(() => '/api/agent')

	modelLabel(id: string): string {
		return this.info.value()?.models.find((m) => m.id === id)?.label ?? id
	}

	/** Czaty od najnowszego. */
	listChats(): Promise<ChatSummary[]> {
		return firstValueFrom(this.http.get<ChatSummary[]>('/api/chats'))
	}

	createChat(): Promise<ChatSummary> {
		return firstValueFrom(this.http.post<ChatSummary>('/api/chats', {}))
	}

	/** Działa tylko, dopóki w czacie nie ma wiadomości (serwer zwróci 409). */
	updateChat(
		id: string,
		patch: { promptVersionId?: number; model?: string },
	): Promise<ChatSummary> {
		return firstValueFrom(
			this.http.patch<ChatSummary>(`/api/chats/${id}`, patch),
		)
	}

	/** Usuwa czat razem z wiadomościami i typem meczu (serwer: 409, gdy agent właśnie odpowiada). */
	deleteChat(id: string): Promise<void> {
		return this.call(this.http.delete<void>(`/api/chats/${id}`))
	}

	/** Nowa wersja promptu (kolejny numer, od razu aktywna) z podanej treści. */
	saveVersion(content: string): Promise<PromptVersion> {
		return this.call(
			this.http.post<PromptVersion>('/api/agent/versions', { content }),
		)
	}

	/** Zmienia treść istniejącej wersji w miejscu. */
	updateVersion(id: number, content: string): Promise<PromptVersion> {
		return this.call(
			this.http.put<PromptVersion>(`/api/agent/versions/${id}`, { content }),
		)
	}

	/** Usuwa wersję, której nie używa żadna rozmowa (serwer: 409 w przeciwnym razie). */
	deleteVersion(id: number): Promise<void> {
		return this.call(this.http.delete<void>(`/api/agent/versions/${id}`))
	}

	activateVersion(id: number): Promise<PromptVersion> {
		return firstValueFrom(
			this.http.post<PromptVersion>(`/api/agent/versions/${id}/activate`, {}),
		)
	}

	setActualOutcome(
		matchId: number,
		actualOutcome: Pick | null,
	): Promise<Match> {
		return firstValueFrom(
			this.http.patch<Match>(`/api/matches/${matchId}`, { actualOutcome }),
		)
	}

	/** Wysyła wiadomość i zwraca strumień zdarzeń (NDJSON) z odpowiedzią agenta. */
	async *sendMessage(
		chatId: string,
		content: string,
		signal?: AbortSignal,
	): AsyncGenerator<ChatStreamEvent> {
		const response = await fetch(`/api/chats/${chatId}/messages`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ content }),
			signal,
		})
		yield* this.readEvents(response)
	}

	/**
	 * Podpina się pod odpowiedź, którą agent właśnie pisze (np. po odświeżeniu strony): najpierw
	 * dostaje tekst, który już powstał, potem resztę na żywo. Nic nie zwraca, gdy agent nie pracuje.
	 */
	async *attach(
		chatId: string,
		signal?: AbortSignal,
	): AsyncGenerator<ChatStreamEvent> {
		const response = await fetch(`/api/chats/${chatId}/stream`, { signal })
		if (response.status === 204) return
		yield* this.readEvents(response)
	}

	/** Zamienia błąd HTTP na zwykły Error z komunikatem z serwera. */
	private async call<T>(request: Observable<T>): Promise<T> {
		try {
			return await firstValueFrom(request)
		} catch (e) {
			if (e instanceof HttpErrorResponse)
				throw new Error(e.error?.message ?? `Error ${e.status}`)
			throw e
		}
	}

	private async *readEvents(
		response: Response,
	): AsyncGenerator<ChatStreamEvent> {
		if (!response.ok || !response.body) {
			const body = (await response.json().catch(() => null)) as {
				message?: string
			} | null
			throw new Error(body?.message ?? `Error ${response.status}`)
		}

		const reader = response.body
			.pipeThrough(new TextDecoderStream())
			.getReader()
		let buffer = ''
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			buffer += value
			for (
				let newline = buffer.indexOf('\n');
				newline >= 0;
				newline = buffer.indexOf('\n')
			) {
				const line = buffer.slice(0, newline).trim()
				buffer = buffer.slice(newline + 1)
				if (line) yield JSON.parse(line) as ChatStreamEvent
			}
		}
	}
}
