import {
	HttpClient,
	HttpErrorResponse,
	httpResource,
} from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { firstValueFrom, type Observable } from 'rxjs'
import { fetchNdjson } from './helpers/ndjson'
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

	/** available models, the default model and the format footer */
	readonly info = httpResource<AgentInfo>(() => '/api/agent')

	modelLabel(id: string): string {
		return this.info.value()?.models.find((m) => m.id === id)?.label ?? id
	}

	/** Chats, newest first. */
	listChats(): Promise<ChatSummary[]> {
		return firstValueFrom(this.http.get<ChatSummary[]>('/api/chats'))
	}

	createChat(): Promise<ChatSummary> {
		return firstValueFrom(this.http.post<ChatSummary>('/api/chats', {}))
	}

	/** Only works while the chat has no messages (the server returns 409). */
	updateChat(
		id: string,
		patch: { promptVersionId?: number; model?: string },
	): Promise<ChatSummary> {
		return firstValueFrom(
			this.http.patch<ChatSummary>(`/api/chats/${id}`, patch),
		)
	}

	/** Deletes a chat together with its messages and prediction (server: 409 while the agent is answering). */
	deleteChat(id: string): Promise<void> {
		return this.call(this.http.delete<void>(`/api/chats/${id}`))
	}

	/** A new prompt version (next number, active right away) from the given content. */
	saveVersion(content: string): Promise<PromptVersion> {
		return this.call(
			this.http.post<PromptVersion>('/api/agent/versions', { content }),
		)
	}

	/** Changes the content of an existing version in place. */
	updateVersion(id: number, content: string): Promise<PromptVersion> {
		return this.call(
			this.http.put<PromptVersion>(`/api/agent/versions/${id}`, { content }),
		)
	}

	/** Deletes a version that no chat uses (server: 409 otherwise). */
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

	/** Sends a message and returns the stream of events with the agent's answer. */
	sendMessage(
		chatId: string,
		content: string,
		signal?: AbortSignal,
	): AsyncGenerator<ChatStreamEvent> {
		return fetchNdjson(`/api/chats/${chatId}/messages`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ content }),
			signal,
		})
	}

	/**
	 * Attaches to the answer the agent is writing right now (e.g. after a page refresh): it first
	 * gets the text produced so far, then the rest live. Yields nothing when the agent is idle.
	 */
	attach(
		chatId: string,
		signal?: AbortSignal,
	): AsyncGenerator<ChatStreamEvent> {
		return fetchNdjson(`/api/chats/${chatId}/stream`, { signal })
	}

	/** Turns an HTTP error into a plain Error with the message from the server. */
	private async call<T>(request: Observable<T>): Promise<T> {
		try {
			return await firstValueFrom(request)
		} catch (e) {
			if (e instanceof HttpErrorResponse)
				throw new Error(e.error?.message ?? `Error ${e.status}`)
			throw e
		}
	}
}
