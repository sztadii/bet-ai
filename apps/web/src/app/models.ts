export type Pick = '1' | 'X' | '2';

export interface PromptVersion {
  id: number;
  version: number;
  content: string;
  model: string;
  isActive: boolean;
  createdAt: string;
}

export interface AgentInfo {
  models: string[];
  footer: string;
}

export interface VersionRef {
  id: number;
  version: number;
  model: string;
}

export interface Prediction {
  id: number;
  sessionId: number;
  matchId: number;
  promptVersion: VersionRef;
  pick: Pick | null;
  score: string | null;
  confidence: number | null;
  summary: string | null;
  updatedAt: string;
}

export interface Match {
  id: number;
  home: string;
  away: string;
  competition: string | null;
  kickoffDate: string | null;
  actualOutcome: Pick | null;
  predictions: Prediction[];
}

export interface VersionStats {
  promptVersionId: number;
  version: number;
  model: string;
  total: number;
  correct: number;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface ChatSummary {
  id: number;
  title: string;
  createdAt: string;
  promptVersion: VersionRef;
  prediction: Prediction | null;
}

export interface Chat extends ChatSummary {
  messages: Message[];
}

export type ChatStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; message: Message; chat: ChatSummary }
  | { type: 'error'; message: string };
