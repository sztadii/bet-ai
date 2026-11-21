import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { ApiService } from '../../api.service';
import { Chat, ChatSummary, Message, PromptVersion } from '../../models';

@Component({
  selector: 'app-chat-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, DatePipe, HlmButtonImports, HlmBadgeImports, HlmCardImports, HlmTextareaImports],
  template: `
    <div class="grid h-full grid-cols-[18rem_1fr]">
      <!-- lista sesji -->
      <aside class="flex min-h-0 flex-col gap-3 border-r p-4">
        <button hlmBtn (click)="newChat()">Nowy czat</button>

        <ul class="-mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1">
          @for (c of chats.value() ?? []; track c.id) {
            <li>
              <a
                [routerLink]="['/chat', c.id]"
                class="block rounded-md border px-3 py-2 text-sm transition-colors hover:bg-accent"
                [class.bg-accent]="c.id === chatId()"
              >
                <div class="truncate font-medium">{{ c.title }}</div>
                <div class="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <span>v{{ c.promptVersion.version }} · {{ api.modelLabel(c.promptVersion.model) }}</span>
                  @if (c.prediction?.pick; as pick) {
                    <span hlmBadge variant="secondary">{{ pick }} · {{ c.prediction?.confidence ?? '?' }}%</span>
                  }
                  <span class="ml-auto">{{ c.createdAt | date: 'dd.MM HH:mm' }}</span>
                </div>
              </a>
            </li>
          } @empty {
            <li class="px-1 text-sm text-muted-foreground">Brak czatów. Zacznij nowy.</li>
          }
        </ul>
      </aside>

      <!-- rozmowa -->
      <section class="flex min-h-0 flex-col">
        @if (chat.value(); as c) {
          <div class="flex items-center gap-3 border-b px-6 py-3">
            <h1 class="truncate text-base font-semibold">{{ c.title }}</h1>
            @if (locked()) {
              <span hlmBadge variant="outline">
                prompt v{{ c.promptVersion.version }} · {{ api.modelLabel(c.promptVersion.model) }}
              </span>
            } @else {
              <label class="flex items-center gap-1.5 text-xs text-muted-foreground">
                Prompt
                <select
                  class="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
                  (change)="changeAgent({ promptVersionId: +$any($event.target).value })"
                >
                  @for (v of versions.value() ?? []; track v.id) {
                    <option [value]="v.id" [selected]="v.id === c.promptVersion.id">
                      v{{ v.version }}{{ v.isActive ? ' (aktywna)' : '' }}
                    </option>
                  }
                </select>
              </label>
              <label class="flex items-center gap-1.5 text-xs text-muted-foreground">
                Model
                <select
                  class="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
                  (change)="changeAgent({ model: $any($event.target).value })"
                >
                  @for (m of api.info.value()?.models ?? []; track m.id) {
                    <option [value]="m.id" [selected]="m.id === c.promptVersion.model">{{ m.label }}</option>
                  }
                </select>
              </label>
              <span class="text-xs text-muted-foreground">(zablokuje się po pierwszej wiadomości)</span>
            }
            @if (prediction(); as p) {
              <span hlmBadge>
                Typ: {{ p.pick ?? '?' }}{{ p.score ? ' (' + p.score + ')' : '' }} · {{ p.confidence ?? '?' }}%
              </span>
            }
          </div>

          <div #scroller class="flex-1 overflow-y-auto px-6 py-4">
            <div class="mx-auto flex max-w-3xl flex-col gap-3">
              @for (m of messages(); track m.id) {
                <div [class]="bubble(m.role)">{{ m.content }}</div>
              }
              @if (sending()) {
                <div [class]="bubble('assistant')">
                  @if (streaming()) {
                    {{ streaming() }}
                  } @else {
                    <span class="text-muted-foreground">Agent analizuje…</span>
                  }
                </div>
              }
              @if (error(); as e) {
                <div class="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {{ e }}
                </div>
              }
              @if (!messages().length && !sending()) {
                <p class="py-10 text-center text-sm text-muted-foreground">
                  Napisz, jaki mecz mam przeanalizować (drużyny, rozgrywki, data).
                </p>
              }
            </div>
          </div>

          @if (c.prediction?.summary; as summary) {
            <div class="border-t bg-muted/40 px-6 py-2 text-xs text-muted-foreground">
              <span class="font-medium text-foreground">Werdykt:</span> {{ summary }}
            </div>
          }

          <form class="flex gap-2 border-t p-4" (submit)="send($event)">
            <textarea
              hlmTextarea
              class="min-h-12 flex-1 resize-none"
              rows="2"
              placeholder="Napisz do agenta… (Enter wysyła, Shift+Enter nowa linia)"
              [value]="draft()"
              (input)="draft.set($any($event.target).value)"
              (keydown.enter)="onEnter($event)"
              [disabled]="sending()"
            ></textarea>
            <button hlmBtn type="submit" [disabled]="sending() || !draft().trim()">Wyślij</button>
          </form>
        } @else if (chatId() && chat.isLoading()) {
          <p class="p-6 text-sm text-muted-foreground">Ładowanie…</p>
        } @else {
          <div class="grid flex-1 place-items-center text-sm text-muted-foreground">
            Wybierz czat z listy albo zacznij nowy.
          </div>
        }
      </section>
    </div>
  `,
})
export class ChatPage {
  protected readonly api = inject(ApiService);
  private readonly router = inject(Router);

  /** parametr :id z URL (withComponentInputBinding) */
  readonly id = input<string>();
  protected readonly chatId = computed(() => (this.id() ? Number(this.id()) : null));

  protected readonly chats = httpResource<ChatSummary[]>(() => '/api/chats');
  protected readonly versions = httpResource<PromptVersion[]>(() => '/api/agent/versions');
  protected readonly chat = httpResource<Chat>(() => (this.chatId() ? `/api/chats/${this.chatId()}` : undefined));

  /** wiadomości z serwera + te dopisane lokalnie w trakcie rozmowy */
  protected readonly messages = linkedSignal<Message[]>(() => this.chat.value()?.messages ?? []);
  protected readonly liveChat = signal<ChatSummary | null>(null);
  /** po wysłaniu pierwszej wiadomości (także w trakcie odpowiedzi) agent jest zablokowany */
  protected readonly locked = computed(() => this.sending() || (this.liveChat() ?? this.chat.value())?.locked === true);
  protected readonly prediction = computed(() => (this.liveChat() ?? this.chat.value())?.prediction ?? null);

  protected readonly draft = signal('');
  protected readonly streaming = signal('');
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private abort: AbortController | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.abort?.abort());

    // przełączenie czatu czyści stan rozmowy
    effect(() => {
      this.chatId();
      this.abort?.abort();
      this.streaming.set('');
      this.sending.set(false);
      this.error.set(null);
      this.liveChat.set(null);
    });

    // auto-scroll na dół
    effect(() => {
      this.messages();
      this.streaming();
      const el = this.scroller()?.nativeElement;
      if (el) queueMicrotask(() => (el.scrollTop = el.scrollHeight));
    });
  }

  protected bubble(role: Message['role']): string {
    const base = 'max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm leading-relaxed';
    return role === 'user'
      ? `${base} self-end bg-primary text-primary-foreground`
      : `${base} self-start border bg-card text-card-foreground`;
  }

  protected async changeAgent(patch: { promptVersionId?: number; model?: string }) {
    const chatId = this.chatId();
    if (!chatId) return;
    try {
      await this.api.updateChat(chatId, patch);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    }
    this.chat.reload();
    this.chats.reload();
  }

  protected async newChat() {
    const created = await this.api.createChat();
    this.chats.reload();
    await this.router.navigate(['/chat', created.id]);
  }

  protected onEnter(event: Event) {
    if ((event as KeyboardEvent).shiftKey) return;
    event.preventDefault();
    void this.send();
  }

  protected async send(event?: Event) {
    event?.preventDefault();
    const content = this.draft().trim();
    const chatId = this.chatId();
    if (!content || !chatId || this.sending()) return;

    this.draft.set('');
    this.error.set(null);
    this.streaming.set('');
    this.sending.set(true);
    this.messages.update((list) => [
      ...list,
      { id: -Date.now(), role: 'user', content, createdAt: new Date().toISOString() },
    ]);

    const abort = (this.abort = new AbortController());
    try {
      for await (const event of this.api.sendMessage(chatId, content, abort.signal)) {
        if (this.chatId() !== chatId) return; // użytkownik przeszedł do innego czatu
        if (event.type === 'delta') this.streaming.update((text) => text + event.text);
        else if (event.type === 'error') {
          this.error.set(event.message);
          this.streaming.set('');
          // serwer cofa nieudaną pierwszą wiadomość - odtwarzamy stan i oddajemy tekst do ponowienia
          if (!this.messages().some((m) => m.id > 0)) this.draft.set(content);
          this.chat.reload();
        }
        else {
          this.messages.update((list) => [...list, event.message]);
          this.liveChat.set(event.chat);
          this.streaming.set('');
          this.chats.reload();
        }
      }
    } catch (e) {
      if (!abort.signal.aborted) this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (this.chatId() === chatId) this.sending.set(false);
    }
  }
}
