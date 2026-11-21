import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

export interface ClaudeRunOptions {
  prompt: string;
  systemPrompt: string;
  model: string;
  claudeSessionId: string;
  /** false przy pierwszej wiadomości (--session-id), true przy kolejnych (--resume) */
  resume: boolean;
  signal?: AbortSignal;
}

export type ClaudeEvent = { type: 'delta'; text: string };

interface StreamLine {
  type: string;
  is_error?: boolean;
  result?: string;
  event?: {
    type: string;
    content_block?: { type: string };
    delta?: { type: string; text?: string };
  };
}

/** Wrapper na lokalne `claude` CLI (tryb --print, stream-json). */
@Injectable()
export class ClaudeService {
  /** Stały katalog roboczy - sesje Claude są przypisane do katalogu, więc --resume musi używać tego samego. */
  private readonly cwd = resolve(process.env.AGENT_CWD ?? '../../data/agent-cwd');

  /** Strumieniuje tekst odpowiedzi. Rzuca błąd, gdy CLI zakończy się niepowodzeniem. */
  async *run(options: ClaudeRunOptions): AsyncGenerator<ClaudeEvent> {
    mkdirSync(this.cwd, { recursive: true });

    const args = [
      '-p',
      '--model', options.model,
      '--system-prompt', options.systemPrompt,
      '--tools', 'WebSearch,WebFetch',
      '--allowedTools', 'WebSearch WebFetch',
      '--setting-sources', '',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      options.resume ? '--resume' : '--session-id', options.claudeSessionId,
    ];

    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      cwd: this.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      signal: options.signal,
    });

    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    const exited = new Promise<number | null>((resolveExit, rejectExit) => {
      child.on('error', rejectExit);
      child.on('close', resolveExit);
    });
    exited.catch(() => undefined); // błąd (np. abort) obsłużymy niżej

    child.stdin.on('error', () => undefined);
    child.stdin.end(options.prompt);

    let hasText = false;
    let resultError: string | null = null;
    let sawResult = false;

    try {
      for await (const line of createInterface({ input: child.stdout })) {
        let parsed: StreamLine;
        try {
          parsed = JSON.parse(line) as StreamLine;
        } catch {
          continue;
        }

        if (parsed.type === 'stream_event' && parsed.event) {
          const { event } = parsed;
          // kolejne bloki tekstu (np. po użyciu narzędzia) oddzielamy pustą linią
          if (event.type === 'content_block_start' && event.content_block?.type === 'text' && hasText) {
            yield { type: 'delta', text: '\n\n' };
          }
          if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
            hasText = true;
            yield { type: 'delta', text: event.delta.text };
          }
        } else if (parsed.type === 'result') {
          sawResult = true;
          if (parsed.is_error) resultError = parsed.result ?? 'Claude zwrócił błąd';
        }
      }

      const code = await exited;
      if (resultError) throw new Error(resultError);
      if (!sawResult) throw new Error(stderr.trim() || `claude zakończył się kodem ${code}`);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
  }
}
