import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ChatStreamEvent, ChatSummary, Match, Pick, PromptVersion } from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  createChat(promptVersionId: number | null): Promise<ChatSummary> {
    return firstValueFrom(this.http.post<ChatSummary>('/api/chats', { promptVersionId }));
  }

  saveVersion(content: string, model: string): Promise<PromptVersion> {
    return firstValueFrom(this.http.post<PromptVersion>('/api/agent/versions', { content, model }));
  }

  activateVersion(id: number): Promise<PromptVersion> {
    return firstValueFrom(this.http.post<PromptVersion>(`/api/agent/versions/${id}/activate`, {}));
  }

  setActualOutcome(matchId: number, actualOutcome: Pick | null): Promise<Match> {
    return firstValueFrom(this.http.patch<Match>(`/api/matches/${matchId}`, { actualOutcome }));
  }

  /** Wysyła wiadomość i zwraca strumień zdarzeń (NDJSON) z odpowiedzią agenta. */
  async *sendMessage(chatId: number, content: string, signal?: AbortSignal): AsyncGenerator<ChatStreamEvent> {
    const response = await fetch(`/api/chats/${chatId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal,
    });
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new Error(body?.message ?? `Błąd ${response.status}`);
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield JSON.parse(line) as ChatStreamEvent;
      }
    }
  }
}
