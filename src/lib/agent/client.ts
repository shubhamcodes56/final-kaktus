import type { ImageAttachment } from './image-attachments';
import { recordTokensUsed } from '@/lib/tokens';
import {
  createSseParser,
  type AgentFunctionCall,
  type AgentStreamEvent,
} from './stream';
import type { AgentTraceContext } from './trace';

export type AgentPart = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface AgentMessage {
  role: 'user' | 'model';
  parts: AgentPart[];
}

export function toGeminiImagePart(image: ImageAttachment): AgentPart {
  return { inline_data: { mime_type: image.mimeType, data: image.data } };
}

export interface AgentResponse {
  text: string;
  sources: Array<{ title: string; uri: string }>;
  searchQueries: string[];
  researched: boolean;
  taskId?: string;
  durationMs?: number;
  requestedModel?: string;
  modelUsed?: string;
  downgraded?: boolean;
  downgradeReason?: string;
  functionCalls?: AgentFunctionCall[];
  usage?: number;
  inputTokens?: number;
  outputTokens?: number;
  trace?: AgentTraceContext;
}

export type AgentErrorCode =
  | 'APP_QUOTA_EXCEEDED'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_QUOTA_EXHAUSTED'
  | 'PROVIDER_AUTH_ERROR'
  | 'API_KEY_MISSING'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'REQUEST_ABORTED'
  | string;

export class AgentRequestError extends Error {
  readonly code?: AgentErrorCode;
  readonly status?: number;

  constructor(message: string, code?: AgentErrorCode, status?: number) {
    super(message);
    this.name = 'AgentRequestError';
    this.code = code;
    this.status = status;
  }
}

function responseError(data: unknown, status: number): AgentRequestError {
  const payload = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const message = typeof payload.error === 'string' ? payload.error : 'Agent request failed.';
  const code = typeof payload.code === 'string'
    ? payload.code
    : status === 429
      ? 'PROVIDER_RATE_LIMIT'
      : status === 504
        ? 'UPSTREAM_TIMEOUT'
        : undefined;
  return new AgentRequestError(message, code, status);
}

export interface AgentRequest {
  apiKeys: string[];
  model: string;
  systemPrompt: string;
  contents: AgentMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  research?: boolean;
  abortSignal?: AbortSignal;
  taskId?: string;
  stream?: boolean;
  useNativeFunctions?: boolean;
  taskComplexity?: 'simple' | 'standard' | 'complex';
  trace?: AgentTraceContext;
  onStreamEvent?: (event: AgentStreamEvent) => void;
  onTextDelta?: (delta: string, accumulatedText: string) => void;
}

function isTransientError(status?: number, code?: string): boolean {
  if (status === 400 || status === 401 || status === 403 || status === 413 || status === 429) return false;
  if (
    code === 'APP_QUOTA_EXCEEDED'
    || code === 'PROVIDER_RATE_LIMIT'
    || code === 'PROVIDER_QUOTA_EXHAUSTED'
    || code === 'PROVIDER_AUTH_ERROR'
    || code === 'API_KEY_MISSING'
    || code === 'REQUEST_ABORTED'
  ) {
    return false;
  }
  return status === 502 || status === 503 || status === 504 || code === 'UPSTREAM_TIMEOUT' || code === 'UPSTREAM_ERROR' || !status;
}

async function consumeSseResponse(
  response: Response,
  request: AgentRequest,
  fallbackTaskId: string,
): Promise<AgentResponse> {
  if (!response.body) {
    throw new AgentRequestError('Streaming response had no body.', 'UPSTREAM_ERROR', response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let accumulatedText = '';
  const collectedFunctionCalls: AgentFunctionCall[] = [];
  let completionResponse: AgentResponse | null = null;
  let streamError: AgentRequestError | null = null;
  let metaModelUsed: string | undefined;
  let metaRequestedModel: string | undefined;
  let metaDowngraded: boolean | undefined;
  let metaDowngradeReason: string | undefined;
  let metaTrace: AgentTraceContext | undefined;

  const parser = createSseParser(rawData => {
    let event: AgentStreamEvent;
    try {
      event = JSON.parse(rawData) as AgentStreamEvent;
    } catch {
      return;
    }
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') return;

    request.onStreamEvent?.(event);

    switch (event.type) {
      case 'metadata':
        metaRequestedModel = event.requestedModel;
        metaModelUsed = event.modelUsed;
        metaDowngraded = event.downgraded;
        metaDowngradeReason = event.downgradeReason;
        metaTrace = event.trace;
        break;
      case 'text_delta':
        accumulatedText += event.text;
        request.onTextDelta?.(event.text, accumulatedText);
        break;
      case 'function_call':
        collectedFunctionCalls.push({ name: event.name, args: event.args });
        break;
      case 'completion':
        completionResponse = {
          text: event.text || accumulatedText,
          sources: Array.isArray(event.sources) ? event.sources : [],
          searchQueries: Array.isArray(event.searchQueries) ? event.searchQueries : [],
          researched: event.researched === true,
          taskId: event.taskId || fallbackTaskId,
          durationMs: event.durationMs,
          requestedModel: event.requestedModel ?? metaRequestedModel,
          modelUsed: event.modelUsed ?? metaModelUsed,
          downgraded: event.downgraded ?? metaDowngraded,
          downgradeReason: event.downgradeReason ?? metaDowngradeReason,
          functionCalls: event.functionCalls ?? (collectedFunctionCalls.length ? collectedFunctionCalls : undefined),
          usage: event.usage,
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
          trace: event.trace ?? metaTrace,
        };
        break;
      case 'error':
        streamError = new AgentRequestError(event.error || 'Agent stream failed.', event.code, event.status);
        break;
    }
  });

  try {
    while (true) {
      if (request.abortSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        parser.push(decoder.decode(value, { stream: true }));
      }
      if (streamError) throw streamError;
    }
    parser.flush();
    if (streamError) throw streamError;
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors
    }
    throw err;
  }

  if (completionResponse) {
    return completionResponse;
  }

  if (accumulatedText || collectedFunctionCalls.length > 0) {
    return {
      text: accumulatedText,
      sources: [],
      searchQueries: [],
      researched: false,
      taskId: fallbackTaskId,
      requestedModel: metaRequestedModel,
      modelUsed: metaModelUsed,
      downgraded: metaDowngraded,
      downgradeReason: metaDowngradeReason,
      functionCalls: collectedFunctionCalls.length ? collectedFunctionCalls : undefined,
      trace: metaTrace,
    };
  }

  throw new AgentRequestError('Agent stream ended without a completion event.', 'UPSTREAM_ERROR', 502);
}

export async function requestAgent(request: AgentRequest): Promise<AgentResponse> {
  const taskId = request.taskId || (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

  const wantsStream = request.stream === true || Boolean(request.onStreamEvent) || Boolean(request.onTextDelta);

  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-task-id': taskId,
    ...(wantsStream ? { Accept: 'text/event-stream' } : {}),
  };

  if (typeof window !== 'undefined') {
    try {
      const { auth } = await import('@/lib/firebase');
      if (auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken();
        authHeaders['Authorization'] = `Bearer ${idToken}`;
      }
    } catch {
      // ignore auth lookup errors when unauthenticated
    }
  }

  const primaryKey = request.apiKeys?.find(k => typeof k === 'string' && k.trim() && k !== 'server_managed' && k !== 'default_server_key')
    || 'default_server_key';

  const payload: Record<string, unknown> = {
    model: request.model,
    systemPrompt: request.systemPrompt,
    contents: request.contents,
    maxOutputTokens: request.maxOutputTokens,
    temperature: request.temperature,
    research: request.research,
    taskId,
    apiKey: primaryKey,
    ...(wantsStream ? { stream: true } : {}),
    ...(request.useNativeFunctions !== undefined ? { useNativeFunctions: request.useNativeFunctions } : {}),
    ...(request.taskComplexity ? { taskComplexity: request.taskComplexity } : {}),
    ...(request.trace ? { trace: request.trace } : {}),
  };

  const maxRetries = 2;
  let attempt = 0;

  while (true) {
    if (request.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      const response = await fetch('/api/agent', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
        signal: request.abortSignal,
      });

      const contentType = response.headers?.get?.('content-type') || '';
      if (response.ok && contentType.includes('text/event-stream')) {
        const streamResult = await consumeSseResponse(response, request, taskId);
        if (typeof window !== 'undefined') {
          const tokensUsed = streamResult.usage || 0;
          const uid = localStorage.getItem('kaktus_user_uid') || localStorage.getItem('kaktus_user_email');
          recordTokensUsed(uid, primaryKey, streamResult.modelUsed || request.model, tokensUsed);
        }
        return streamResult;
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = responseError(data, response.status);
        if (attempt < maxRetries && isTransientError(err.status, err.code) && !request.abortSignal?.aborted) {
          attempt++;
          const backoffMs = Math.min(2000, 300 * Math.pow(2, attempt)) + Math.random() * 150;
          await new Promise(r => setTimeout(r, backoffMs));
          continue;
        }
        throw err;
      }

      if (typeof window !== 'undefined') {
        const tokensUsed = typeof data.usage === 'number' ? data.usage : (data.usage?.totalTokenCount || 0);
        const uid = localStorage.getItem('kaktus_user_uid') || localStorage.getItem('kaktus_user_email');
        recordTokensUsed(uid, primaryKey, data.modelUsed || request.model, tokensUsed);
      }

      return {
        text: data.text || '',
        sources: Array.isArray(data.sources) ? data.sources : [],
        searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
        researched: data.researched === true,
        taskId: data.taskId || taskId,
        durationMs: data.durationMs,
        requestedModel: data.requestedModel,
        modelUsed: data.modelUsed,
        downgraded: data.downgraded,
        downgradeReason: data.downgradeReason,
        functionCalls: Array.isArray(data.functionCalls) ? data.functionCalls : undefined,
        usage: typeof data.usage === 'number' ? data.usage : undefined,
        inputTokens: typeof data.inputTokens === 'number' ? data.inputTokens : undefined,
        outputTokens: typeof data.outputTokens === 'number' ? data.outputTokens : undefined,
        trace: data.trace,
      };
    } catch (err: unknown) {
      if ((err instanceof Error && err.name === 'AbortError') || request.abortSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const reqErr = err instanceof AgentRequestError ? err : null;
      if (attempt < maxRetries && isTransientError(reqErr?.status, reqErr?.code) && !request.abortSignal?.aborted) {
        attempt++;
        const backoffMs = Math.min(2000, 300 * Math.pow(2, attempt)) + Math.random() * 150;
        await new Promise(r => setTimeout(r, backoffMs));
        continue;
      }
      throw err instanceof AgentRequestError
        ? err
        : new AgentRequestError(err instanceof Error ? err.message : 'Agent request failed.');
    }
  }
}

export async function listAgentModels(apiKey: string): Promise<Array<{
  name: string;
  version: string;
  displayName: string;
  description: string;
}>> {
  const response = await fetch('/api/models?key=' + encodeURIComponent(apiKey));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not load models.');
  return data.models || [];
}
