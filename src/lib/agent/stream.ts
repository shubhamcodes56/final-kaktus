import type { AgentTraceContext } from './trace';

export interface AgentFunctionCall {
  name: string;
  args: Record<string, unknown>;
}

export interface AgentKeyDiagnostic {
  id: string;
  label: string;
  source: string;
  maskedKey: string;
  modelUsed: string;
}

export interface AgentStreamSource {
  title: string;
  uri: string;
}

export type AgentStreamEvent =
  | {
      type: 'metadata';
      taskId: string;
      requestedModel: string;
      modelUsed: string;
      downgraded: boolean;
      downgradeReason?: string;
      keyDiagnostic?: AgentKeyDiagnostic;
      trace?: AgentTraceContext;
    }
  | {
      type: 'text_delta';
      text: string;
    }
  | {
      type: 'function_call';
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: 'completion';
      text: string;
      sources: AgentStreamSource[];
      searchQueries: string[];
      researched: boolean;
      usage: number;
      inputTokens?: number;
      outputTokens?: number;
      taskId: string;
      durationMs: number;
      requestedModel: string;
      modelUsed: string;
      downgraded: boolean;
      downgradeReason?: string;
      functionCalls?: AgentFunctionCall[];
      keyDiagnostic?: AgentKeyDiagnostic;
      trace?: AgentTraceContext;
    }
  | {
      type: 'error';
      error: string;
      code: string;
      status?: number;
      taskId?: string;
      durationMs?: number;
      trace?: AgentTraceContext;
    };

export function formatSseEvent(event: AgentStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * Incremental SSE frame parser that handles arbitrary chunk boundaries, CRLF/LF,
 * multi-line data fields, comments, and EOF flushing.
 */
export function createSseParser(onData: (data: string) => void): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let buffer = '';
  let dataLines: string[] = [];

  const dispatchEvent = () => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n').trim();
    dataLines = [];
    if (payload && payload !== '[DONE]') {
      onData(payload);
    }
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      dispatchEvent();
      return;
    }
    if (line.startsWith(':')) {
      // SSE comment / keep-alive
      return;
    }
    if (line.startsWith('data:')) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        processLine(line);
        newlineIdx = buffer.indexOf('\n');
      }
    },
    flush() {
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = '';
      }
      dispatchEvent();
    },
  };
}

export interface ParsedGeminiChunk {
  textDeltas: string[];
  functionCalls: AgentFunctionCall[];
  sources: AgentStreamSource[];
  searchQueries: string[];
  usage?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
  error?: { message?: string; code?: number };
}

export function parseGeminiSsePayload(rawJson: string): ParsedGeminiChunk | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.error && typeof obj.error === 'object') {
    return {
      textDeltas: [],
      functionCalls: [],
      sources: [],
      searchQueries: [],
      error: obj.error as { message?: string; code?: number },
    };
  }

  const textDeltas: string[] = [];
  const functionCalls: AgentFunctionCall[] = [];
  const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  const firstCandidate = candidates[0] && typeof candidates[0] === 'object' ? (candidates[0] as Record<string, unknown>) : undefined;
  const content = firstCandidate?.content && typeof firstCandidate.content === 'object' ? (firstCandidate.content as Record<string, unknown>) : undefined;
  const parts = Array.isArray(content?.parts) ? content.parts : [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const p = part as Record<string, unknown>;
    if (typeof p.text === 'string' && p.text.length > 0) {
      textDeltas.push(p.text);
    }
    if (p.functionCall && typeof p.functionCall === 'object') {
      const fc = p.functionCall as Record<string, unknown>;
      if (typeof fc.name === 'string' && fc.name.trim()) {
        const args = fc.args && typeof fc.args === 'object' && !Array.isArray(fc.args)
          ? (fc.args as Record<string, unknown>)
          : {};
        functionCalls.push({ name: fc.name.trim(), args });
      }
    }
  }

  const grounding = firstCandidate?.groundingMetadata && typeof firstCandidate.groundingMetadata === 'object'
    ? (firstCandidate.groundingMetadata as Record<string, unknown>)
    : undefined;
  const rawChunks = Array.isArray(grounding?.groundingChunks) ? grounding.groundingChunks : [];
  const sources: AgentStreamSource[] = [];
  for (const chunk of rawChunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const web = (chunk as Record<string, unknown>).web;
    if (web && typeof web === 'object') {
      const uri = (web as Record<string, unknown>).uri;
      const title = (web as Record<string, unknown>).title;
      if (typeof uri === 'string' && typeof title === 'string' && uri && title) {
        sources.push({ title: title.slice(0, 240), uri });
      }
    }
  }
  const searchQueries = Array.isArray(grounding?.webSearchQueries)
    ? grounding.webSearchQueries.filter((q): q is string => typeof q === 'string').slice(0, 12)
    : [];

  const usageMeta = obj.usageMetadata && typeof obj.usageMetadata === 'object'
    ? (obj.usageMetadata as Record<string, unknown>)
    : undefined;
  const usage = usageMeta
    ? {
        promptTokenCount: typeof usageMeta.promptTokenCount === 'number' ? usageMeta.promptTokenCount : 0,
        candidatesTokenCount: typeof usageMeta.candidatesTokenCount === 'number' ? usageMeta.candidatesTokenCount : 0,
        totalTokenCount: typeof usageMeta.totalTokenCount === 'number' ? usageMeta.totalTokenCount : 0,
      }
    : undefined;

  return { textDeltas, functionCalls, sources, searchQueries, usage };
}
