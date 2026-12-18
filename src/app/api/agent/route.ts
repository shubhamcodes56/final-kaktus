export const runtime = 'nodejs';
export const maxDuration = 60;

import { getServerCandidateKeyRecords, type ServerCandidateKeyInfo } from '@/lib/server/api-keys';
import { extractBearerToken } from '@/lib/server/auth';
import { verifyUserToken } from '@/lib/server/firebase-admin';
import { recordApiUsage, checkAndConsumeEntitlement, rollbackEntitlement } from '@/lib/server/usage-meter';
import { checkSharedRateLimit, rateLimitExceededResponse } from '@/lib/server/rate-limiter';
import { AGENT_FUNCTION_DECLARATIONS } from '@/lib/agent/functions';
import {
  createSseParser,
  formatSseEvent,
  parseGeminiSsePayload,
  type AgentFunctionCall,
  type AgentStreamEvent,
  type AgentStreamSource,
} from '@/lib/agent/stream';
import { createTraceContext, recordAgentTrace, type AgentTraceContext } from '@/lib/agent/trace';

const MAX_BODY_BYTES = 1_500_000;
const MODEL_PATTERN = /^(?:models\/)?gemini-[a-zA-Z0-9._-]+$/;
const TOTAL_EXECUTION_DEADLINE_MS = 48_000;
const PER_ATTEMPT_TIMEOUT_MS = 25_000;
const MIN_ATTEMPT_BUDGET_MS = 3_000;

// Note on deduplication: process-local inFlightTasks maps are unreliable across serverless
// instances. Client-side submission guards (submittingRef) prevent duplicate browser requests,
// and true cross-instance idempotency requires a shared store when configured.

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface GeminiResponsePart {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
}

interface GeminiResponse {
  error?: { message?: string; code?: number };
  candidates?: Array<{
    content?: { parts?: GeminiResponsePart[] };
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      webSearchQueries?: string[];
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

type AgentGatewayErrorCode =
  | 'API_KEY_MISSING'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_QUOTA_EXHAUSTED'
  | 'PROVIDER_AUTH_ERROR'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'APP_QUOTA_EXCEEDED'
  | 'INVALID_REQUEST'
  | 'REQUEST_ABORTED';

function providerLimitMessage(status: number): string {
  if (status === 429) {
    return 'Gemini API quota or rate limit reached for the configured Google project or model. This is separate from your Openwell token allowance. Check the project limits in Google AI Studio, wait for the limit to reset, or try another configured key or model.';
  }
  return 'Gemini provider quota is unavailable for the configured key or model. This is separate from your Openwell token allowance. Check the Google AI Studio or Google Cloud project quota and billing for that key.';
}

function modelTier(model: string): number {
  const lower = model.toLowerCase();
  if (lower.includes('lite')) return 1;
  if (/(^|[-/])pro(?:[-/]|$)/.test(lower) || ['gemini-3.5', 'gemini-3.6', 'gemini-3.7', 'gemini-3.8'].some(p => lower.includes(p))) {
    return 3;
  }
  return 2;
}

function inferTaskComplexity(body: Record<string, unknown>): 'simple' | 'standard' | 'complex' {
  if (body.taskComplexity === 'simple' || body.taskComplexity === 'standard' || body.taskComplexity === 'complex') {
    return body.taskComplexity;
  }
  const maxTokens = typeof body.maxOutputTokens === 'number' ? body.maxOutputTokens : 0;
  const sysLen = typeof body.systemPrompt === 'string' ? body.systemPrompt.length : 0;
  if (body.research === true || maxTokens >= 12_000 || sysLen > 8_000) {
    return 'complex';
  }
  return 'standard';
}

function buildDowngradeInfo(requestedModel: string, modelUsed: string, reason?: string): {
  downgraded: boolean;
  downgradeReason?: string;
} {
  if (modelUsed === requestedModel) {
    return { downgraded: false };
  }
  const requestedTier = modelTier(requestedModel);
  const usedTier = modelTier(modelUsed);
  const downgraded = usedTier < requestedTier || modelUsed !== requestedModel;
  return {
    downgraded,
    downgradeReason: downgraded
      ? reason || `Fell back from ${requestedModel} to ${modelUsed} due to provider quota or availability.`
      : undefined,
  };
}

function linkAbortSignals(signals: Array<AbortSignal | undefined>): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const listeners: Array<{ sig: AbortSignal; fn: () => void }> = [];

  for (const sig of signals) {
    if (!sig) continue;
    if (sig.aborted) {
      controller.abort(sig.reason);
      return { signal: controller.signal, cleanup: () => undefined };
    }
    const fn = () => controller.abort(sig.reason);
    sig.addEventListener('abort', fn, { once: true });
    listeners.push({ sig, fn });
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      for (const { sig, fn } of listeners) {
        sig.removeEventListener('abort', fn);
      }
    },
  };
}

function buildGeminiRequestBody(body: Record<string, unknown>): Record<string, unknown> {
  const useNativeFunctions = body.useNativeFunctions === true || Array.isArray(body.functionDeclarations);
  const tools: Array<Record<string, unknown>> = [];

  if (useNativeFunctions) {
    const declarations = Array.isArray(body.functionDeclarations) && body.functionDeclarations.length > 0
      ? body.functionDeclarations
      : AGENT_FUNCTION_DECLARATIONS;
    tools.push({ functionDeclarations: declarations });
  } else if (body.research === true) {
    tools.push({ google_search: {} });
  }

  return {
    systemInstruction: { parts: [{ text: body.systemPrompt }] },
    contents: body.contents,
    ...(tools.length > 0 ? { tools } : {}),
    generationConfig: {
      temperature: typeof body.temperature === 'number' ? Math.min(Math.max(body.temperature, 0), 1) : 0.2,
      maxOutputTokens: typeof body.maxOutputTokens === 'number' ? Math.min(Math.max(body.maxOutputTokens, 256), 32768) : 16384,
      ...(useNativeFunctions ? {} : { responseMimeType: 'text/plain' }),
    },
  };
}

function mergeSources(existing: AgentStreamSource[], incoming: AgentStreamSource[]): AgentStreamSource[] {
  const seen = new Set(existing.map(s => s.uri));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.uri)) {
      seen.add(item.uri);
      merged.push(item);
      if (merged.length >= 20) break;
    }
  }
  return merged;
}

export async function POST(request: Request) {
  const startTime = Date.now();
  const deadlineAt = startTime + TOTAL_EXECUTION_DEADLINE_MS;
  let callerUid: string | null = null;

  const token = extractBearerToken(request);
  if (!token) {
    return Response.json({ error: 'Sign in to use the agent.', code: 'AUTH_REQUIRED' }, { status: 401 });
  }
  try {
    const user = await verifyUserToken(token);
    if (!user) return Response.json({ error: 'Your session expired. Sign in again.', code: 'INVALID_TOKEN' }, { status: 401 });
    callerUid = user.uid;
  } catch {
    return Response.json({ error: 'Your session could not be verified. Sign in again.', code: 'INVALID_TOKEN' }, { status: 401 });
  }
  if (!callerUid) return Response.json({ error: 'Sign in to use the agent.', code: 'AUTH_REQUIRED' }, { status: 401 });

  const limit = await checkSharedRateLimit(callerUid, 'agent');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return Response.json({ error: 'Request is too large.', code: 'INVALID_REQUEST' }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return Response.json({ error: 'Request is too large.', code: 'INVALID_REQUEST' }, { status: 413 });
    }
    const parsed: unknown = JSON.parse(rawBody);
    if (!isRecord(parsed)) return Response.json({ error: 'Request body must be an object.', code: 'INVALID_REQUEST' }, { status: 400 });
    body = parsed;
  } catch {
    return Response.json({ error: 'Request body must be valid JSON.', code: 'INVALID_REQUEST' }, { status: 400 });
  }

  const headerTaskId = request.headers.get('x-task-id')?.trim();
  const bodyTaskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
  const taskId = bodyTaskId || headerTaskId || `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const trace: AgentTraceContext = createTraceContext(
    isRecord(body.trace) ? (body.trace as Partial<AgentTraceContext>) : undefined,
    'gateway',
  );

  if (!validText(body.model, 160) || !MODEL_PATTERN.test(body.model)) {
    return Response.json({ error: 'A valid Gemini model identifier is required.', code: 'INVALID_REQUEST', taskId }, { status: 400 });
  }
  if (!validText(body.systemPrompt, 600_000) || !Array.isArray(body.contents) || body.contents.length > 80) {
    return Response.json({ error: 'Invalid agent context.', code: 'INVALID_REQUEST', taskId }, { status: 400 });
  }

  const candidateKeys: ServerCandidateKeyInfo[] = [];
  const directKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';

  if (directKey && directKey !== 'server_managed' && directKey !== 'default_server_key') {
    candidateKeys.push({
      id: 'direct_client_key',
      label: 'Direct Client Key',
      source: 'direct' as ServerCandidateKeyInfo['source'],
      maskedKey: directKey.length > 6 ? `••••${directKey.slice(-4)}` : '••••••••',
      key: directKey,
    });
  }

  try {
    const serverRecords = await getServerCandidateKeyRecords();
    for (const rec of serverRecords) {
      if (!candidateKeys.some(k => k.key === rec.key)) {
        candidateKeys.push(rec);
      }
    }
  } catch (err) {
    console.warn('[AgentRoute] Could not get server keys from manager:', err);
  }

  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    const envKey = process.env.GEMINI_API_KEY.trim();
    if (!candidateKeys.some(k => k.key === envKey)) {
      candidateKeys.unshift({
        id: 'env_primary_gemini',
        label: 'Primary Environment Key',
        source: 'environment',
        maskedKey: envKey.length > 6 ? `••••${envKey.slice(-4)}` : '••••••••',
        key: envKey,
      });
    }
  }

  if (candidateKeys.length === 0) {
    return Response.json({
      error: 'No active Gemini API key found. Please add a Gemini key in the Admin Panel or set GEMINI_API_KEY.',
      code: 'API_KEY_MISSING' satisfies AgentGatewayErrorCode,
      taskId,
    }, { status: 503 });
  }

  const rawModel = (typeof body.model === 'string' ? body.model : '').replace(/^models\//, '').toLowerCase();
  const isProModel = (model: string) => /(^|[-/])pro(?:[-/]|$)/.test(model.toLowerCase())
    || ['gemini-3.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash']
      .some(proModel => model.toLowerCase().includes(proModel));

  const entitlement = await checkAndConsumeEntitlement(callerUid, rawModel);
  if (!entitlement.allowed) {
    return Response.json({
      error: entitlement.reason || 'This model is not available on the current plan.',
      code: 'APP_QUOTA_EXCEEDED' satisfies AgentGatewayErrorCode,
      taskId,
    }, { status: 403 });
  }

  const requestedModel = 'models/' + rawModel;
  const taskComplexity = inferTaskComplexity(body);
  const fallbackModel = (rawModel.includes('flash-lite') || rawModel.includes('lite'))
    ? 'models/gemini-2.0-flash-lite'
    : 'models/gemini-2.0-flash';

  const candidateModels = [
    requestedModel,
    'models/gemini-3.5-flash',
    'models/gemini-3.8-flash',
    fallbackModel,
    'models/gemini-2.0-flash',
    'models/gemini-2.0-flash-lite',
  ];

  // Gate fallback models: never upgrade non-Pro to Pro, and never downgrade complex hardware tasks to lite unless explicitly requested
  const uniqueCandidateModels = Array.from(new Set(candidateModels))
    .filter(model => isProModel(rawModel) || !isProModel(model))
    .filter(model => {
      if (model === requestedModel) return true;
      if (taskComplexity === 'complex' && !rawModel.includes('lite') && model.toLowerCase().includes('lite')) {
        return false;
      }
      return true;
    });

  const wantsStream = body.stream === true || request.headers.get('accept')?.includes('text/event-stream') === true;
  const geminiBody = buildGeminiRequestBody(body);

  if (wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const enqueueEvent = (event: AgentStreamEvent) => {
          try {
            controller.enqueue(encoder.encode(formatSseEvent(event)));
          } catch {
            // Stream already closed by client
          }
        };

        let lastQuotaError: { message: string; status: number; code: AgentGatewayErrorCode } | null = null;
        let lastAuthError: { message: string; status: number } | null = null;
        let lastGeneralError: { message: string; status: number; code?: AgentGatewayErrorCode } | null = null;
        let succeeded = false;
        let lastFailureReason: string | undefined;

        try {
          outer: for (const candidate of candidateKeys) {
            let keyQuotaBilledExhausted = false;
            for (const modelToTry of uniqueCandidateModels) {
              if (keyQuotaBilledExhausted) break;
              if (request.signal.aborted) break outer;

              const remainingMs = deadlineAt - Date.now();
              if (remainingMs < MIN_ATTEMPT_BUDGET_MS) {
                lastGeneralError = {
                  message: 'Gateway execution deadline reached before completing upstream request.',
                  status: 504,
                  code: 'UPSTREAM_TIMEOUT',
                };
                break outer;
              }

              const attemptTimeoutMs = Math.min(PER_ATTEMPT_TIMEOUT_MS, remainingMs);
              const attemptController = new AbortController();
              const attemptTimer = setTimeout(() => attemptController.abort('timeout'), attemptTimeoutMs);
              const { signal: linkedSignal, cleanup } = linkAbortSignals([attemptController.signal, request.signal]);

              let emittedToClient = false;

              try {
                const upstream = await fetch(
                  `https://generativelanguage.googleapis.com/v1beta/${modelToTry}:streamGenerateContent?alt=sse&key=${encodeURIComponent(candidate.key)}`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: linkedSignal,
                    body: JSON.stringify(geminiBody),
                  },
                );

                if (upstream.status === 404) {
                  lastFailureReason = `Model ${modelToTry} was unavailable (404).`;
                  continue;
                }

                if (!upstream.ok || !upstream.body) {
                  const errPayload = await upstream.json().catch((): GeminiResponse => ({}));
                  const errMsg = (errPayload.error?.message || '').toLowerCase();
                  const isQuotaHit = upstream.status === 429 || errMsg.includes('quota') || errMsg.includes('resource_exhausted');

                  if (isQuotaHit) {
                    lastFailureReason = `Model ${modelToTry} hit provider rate/quota limit.`;
                    lastQuotaError = {
                      message: providerLimitMessage(upstream.status),
                      status: upstream.status === 429 ? 429 : 503,
                      code: upstream.status === 429 ? 'PROVIDER_RATE_LIMIT' : 'PROVIDER_QUOTA_EXHAUSTED',
                    };
                    if (errMsg.includes('exceeded your current quota') || errMsg.includes('billing')) {
                      keyQuotaBilledExhausted = true;
                      break;
                    }
                    continue;
                  }

                  if (upstream.status === 401 || (upstream.status === 403 && (errMsg.includes('api key') || errMsg.includes('credential')))) {
                    lastFailureReason = `Key ${candidate.id} failed authentication.`;
                    lastAuthError = {
                      message: errPayload.error?.message || 'Invalid Gemini API key or credentials.',
                      status: upstream.status,
                    };
                    break;
                  }

                  if (errPayload.error?.message) {
                    lastGeneralError = { message: errPayload.error.message, status: upstream.status };
                  }
                  continue;
                }

                const { downgraded, downgradeReason } = buildDowngradeInfo(requestedModel, modelToTry, lastFailureReason);
                const keyDiagnostic = {
                  id: candidate.id,
                  label: candidate.label,
                  source: candidate.source,
                  maskedKey: candidate.maskedKey,
                  modelUsed: modelToTry,
                };

                enqueueEvent({
                  type: 'metadata',
                  taskId,
                  requestedModel,
                  modelUsed: modelToTry,
                  downgraded,
                  downgradeReason,
                  keyDiagnostic,
                  trace,
                });

                const reader = upstream.body.getReader();
                const decoder = new TextDecoder();
                let fullText = '';
                const functionCalls: AgentFunctionCall[] = [];
                let sources: AgentStreamSource[] = [];
                let searchQueries: string[] = [];
                let inputTokens = 0;
                let outputTokens = 0;
                let totalTokens = 0;
                let streamError: { message?: string; code?: number } | undefined;

                const parser = createSseParser(rawData => {
                  const chunk = parseGeminiSsePayload(rawData);
                  if (!chunk) return;
                  if (chunk.error) {
                    streamError = chunk.error;
                    return;
                  }
                  for (const delta of chunk.textDeltas) {
                    emittedToClient = true;
                    fullText += delta;
                    enqueueEvent({ type: 'text_delta', text: delta });
                  }
                  for (const fc of chunk.functionCalls) {
                    emittedToClient = true;
                    functionCalls.push(fc);
                    enqueueEvent({ type: 'function_call', name: fc.name, args: fc.args });
                  }
                  if (chunk.sources.length) {
                    sources = mergeSources(sources, chunk.sources);
                  }
                  if (chunk.searchQueries.length) {
                    searchQueries = Array.from(new Set([...searchQueries, ...chunk.searchQueries])).slice(0, 12);
                  }
                  if (chunk.usage) {
                    inputTokens = chunk.usage.promptTokenCount || inputTokens;
                    outputTokens = chunk.usage.candidatesTokenCount || outputTokens;
                    totalTokens = chunk.usage.totalTokenCount || totalTokens;
                  }
                });

                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  if (value) {
                    parser.push(decoder.decode(value, { stream: true }));
                  }
                  if (streamError) break;
                }
                parser.flush();

                if (streamError) {
                  const msg = streamError.message || 'Upstream stream error.';
                  if (!emittedToClient) {
                    lastGeneralError = { message: msg, status: streamError.code || 502 };
                    continue;
                  }
                  lastGeneralError = { message: msg, status: streamError.code || 502 };
                  break outer;
                }

                const durationMs = Date.now() - startTime;
                succeeded = true;

                recordAgentTrace({
                  sessionId: trace.sessionId,
                  turnId: trace.turnId,
                  parentTaskId: trace.parentTaskId,
                  taskId,
                  stage: trace.stage,
                  requestedModel,
                  modelUsed: modelToTry,
                  downgraded,
                  durationMs,
                  inputTokens,
                  outputTokens,
                  repairAttempt: trace.repairAttempt ?? 0,
                  success: true,
                  timestamp: new Date().toISOString(),
                });

                if (callerUid) {
                  recordApiUsage({
                    uid: callerUid,
                    endpoint: '/api/agent',
                    provider: 'Gemini',
                    model: modelToTry,
                    timestamp: new Date().toISOString(),
                    success: true,
                    failure: false,
                    durationMs,
                    inputTokens,
                    outputTokens,
                    totalTokens,
                    keyId: candidate.id,
                  }).catch(err => console.warn('[AgentRoute] Failed to record usage:', err));
                }

                enqueueEvent({
                  type: 'completion',
                  text: fullText,
                  sources,
                  searchQueries,
                  researched: body.research === true && sources.length > 0,
                  usage: totalTokens,
                  inputTokens,
                  outputTokens,
                  taskId,
                  durationMs,
                  requestedModel,
                  modelUsed: modelToTry,
                  downgraded,
                  downgradeReason,
                  functionCalls: functionCalls.length > 0 ? functionCalls : undefined,
                  keyDiagnostic,
                  trace,
                });

                controller.close();
                return;
              } catch (fetchErr: unknown) {
                const isClientAbort = request.signal.aborted;
                const isTimeout = !isClientAbort && (fetchErr instanceof Error ? fetchErr.name === 'AbortError' : true);

                if (isClientAbort) {
                  lastGeneralError = { message: 'Request aborted by client.', status: 499, code: 'REQUEST_ABORTED' };
                  break outer;
                }
                if (emittedToClient) {
                  lastGeneralError = {
                    message: isTimeout ? 'Gemini stream timed out before completion.' : 'Stream interrupted before completion.',
                    status: isTimeout ? 504 : 502,
                    code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR',
                  };
                  break outer;
                }
                if (isTimeout) {
                  lastFailureReason = `Model ${modelToTry} timed out after ${attemptTimeoutMs}ms.`;
                  lastGeneralError = {
                    message: 'Gemini request timed out. Please retry shortly.',
                    status: 504,
                    code: 'UPSTREAM_TIMEOUT',
                  };
                } else {
                  lastGeneralError = {
                    message: 'Temporary network failure while communicating with Gemini provider.',
                    status: 503,
                    code: 'UPSTREAM_ERROR',
                  };
                }
              } finally {
                clearTimeout(attemptTimer);
                cleanup();
              }
            }
          }

          if (!succeeded) {
            if (entitlement.decremented) await rollbackEntitlement(callerUid);
            const finalError = lastQuotaError || lastGeneralError || lastAuthError;
            const finalDurationMs = Date.now() - startTime;
            const errorCode: AgentGatewayErrorCode = lastQuotaError?.code
              || (lastAuthError ? 'PROVIDER_AUTH_ERROR' : lastGeneralError?.code || (lastGeneralError?.status === 504 ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'));

            recordAgentTrace({
              sessionId: trace.sessionId,
              turnId: trace.turnId,
              parentTaskId: trace.parentTaskId,
              taskId,
              stage: trace.stage,
              requestedModel,
              modelUsed: requestedModel,
              downgraded: false,
              durationMs: finalDurationMs,
              inputTokens: 0,
              outputTokens: 0,
              repairAttempt: trace.repairAttempt ?? 0,
              success: false,
              errorCode,
              timestamp: new Date().toISOString(),
            });

            if (callerUid) {
              const errorType = lastQuotaError ? 'quota_exceeded' : lastAuthError ? 'auth_error' : lastGeneralError?.status === 504 ? 'upstream_timeout' : 'request_error';
              recordApiUsage({
                uid: callerUid,
                endpoint: '/api/agent',
                provider: 'Gemini',
                model: rawModel || 'gemini-model',
                timestamp: new Date().toISOString(),
                success: false,
                failure: true,
                errorType,
                durationMs: finalDurationMs,
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0,
                keyId: 'all_exhausted',
              }).catch(err => console.warn('[AgentRoute] Failed to record failure usage:', err));
            }

            if (!request.signal.aborted) {
              enqueueEvent({
                type: 'error',
                error: finalError?.message || 'Gemini request failed. Please check your keys or quota.',
                code: errorCode,
                status: finalError?.status || 502,
                taskId,
                durationMs: finalDurationMs,
                trace,
              });
            }
          }
        } catch (unexpectedErr) {
          if (entitlement.decremented && !succeeded) {
            await rollbackEntitlement(callerUid);
          }
          if (!request.signal.aborted) {
            enqueueEvent({
              type: 'error',
              error: unexpectedErr instanceof Error ? unexpectedErr.message : 'Unexpected gateway failure.',
              code: 'UPSTREAM_ERROR',
              status: 500,
              taskId,
              durationMs: Date.now() - startTime,
              trace,
            });
          }
        } finally {
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  // Non-streaming JSON mode (backward-compatible)
  let lastQuotaError: { message: string; status: number; code: AgentGatewayErrorCode } | null = null;
  let lastAuthError: { message: string; status: number } | null = null;
  let lastGeneralError: { message: string; status: number; code?: AgentGatewayErrorCode } | null = null;
  let lastFailureReason: string | undefined;

  try {
    outerJson: for (const candidate of candidateKeys) {
      let keyQuotaBilledExhausted = false;
      for (const modelToTry of uniqueCandidateModels) {
        if (keyQuotaBilledExhausted) break;
        if (request.signal.aborted) break outerJson;

        const remainingMs = deadlineAt - Date.now();
        if (remainingMs < MIN_ATTEMPT_BUDGET_MS) {
          lastGeneralError = {
            message: 'Gateway execution deadline reached before completing upstream request.',
            status: 504,
            code: 'UPSTREAM_TIMEOUT',
          };
          break outerJson;
        }

        const attemptTimeoutMs = Math.min(PER_ATTEMPT_TIMEOUT_MS, remainingMs);
        const attemptController = new AbortController();
        const attemptTimer = setTimeout(() => attemptController.abort('timeout'), attemptTimeoutMs);
        const { signal: linkedSignal, cleanup } = linkAbortSignals([attemptController.signal, request.signal]);

        try {
          const upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/${modelToTry}:generateContent?key=${encodeURIComponent(candidate.key)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: linkedSignal,
              body: JSON.stringify(geminiBody),
            },
          );

          const result: GeminiResponse = await upstream.json().catch((): GeminiResponse => ({}));

          if (upstream.status === 404) {
            lastFailureReason = `Model ${modelToTry} was unavailable (404).`;
            continue;
          }

          if (upstream.ok && !result.error) {
            const parts = result.candidates?.[0]?.content?.parts || [];
            const text = parts.map(part => part.text || '').join('');
            const functionCalls: AgentFunctionCall[] = parts
              .filter((part): part is { functionCall: { name: string; args?: Record<string, unknown> } } =>
                Boolean(part.functionCall && typeof part.functionCall.name === 'string' && part.functionCall.name.trim()),
              )
              .map(part => ({
                name: part.functionCall.name.trim(),
                args: isRecord(part.functionCall.args) ? part.functionCall.args : {},
              }));

            const grounding = result.candidates?.[0]?.groundingMetadata;
            const sources = Array.isArray(grounding?.groundingChunks)
              ? grounding.groundingChunks.flatMap(chunk => chunk.web?.uri && chunk.web?.title
                ? [{ title: chunk.web.title.slice(0, 240), uri: chunk.web.uri }]
                : []).filter((source: { uri: string }, index: number, all: { uri: string }[]) => all.findIndex(item => item.uri === source.uri) === index).slice(0, 20)
              : [];
            const searchQueries = Array.isArray(grounding?.webSearchQueries) ? grounding.webSearchQueries.slice(0, 12) : [];
            const usage = result.usageMetadata?.totalTokenCount || 0;
            const inputTokens = result.usageMetadata?.promptTokenCount || 0;
            const outputTokens = result.usageMetadata?.candidatesTokenCount || 0;
            const durationMs = Date.now() - startTime;
            const { downgraded, downgradeReason } = buildDowngradeInfo(requestedModel, modelToTry, lastFailureReason);

            console.log(`[AgentRoute] Task "${taskId}" succeeded in ${durationMs}ms with model ${modelToTry} using key [id="${candidate.id}", source="${candidate.source}"]`);

            recordAgentTrace({
              sessionId: trace.sessionId,
              turnId: trace.turnId,
              parentTaskId: trace.parentTaskId,
              taskId,
              stage: trace.stage,
              requestedModel,
              modelUsed: modelToTry,
              downgraded,
              durationMs,
              inputTokens,
              outputTokens,
              repairAttempt: trace.repairAttempt ?? 0,
              success: true,
              timestamp: new Date().toISOString(),
            });

            if (callerUid) {
              recordApiUsage({
                uid: callerUid,
                endpoint: '/api/agent',
                provider: 'Gemini',
                model: modelToTry,
                timestamp: new Date().toISOString(),
                success: true,
                failure: false,
                durationMs,
                inputTokens,
                outputTokens,
                totalTokens: usage,
                keyId: candidate.id,
              }).catch(err => console.warn('[AgentRoute] Failed to record usage:', err));
            }

            return Response.json({
              text,
              sources,
              searchQueries,
              researched: body.research === true && sources.length > 0,
              usage,
              inputTokens,
              outputTokens,
              taskId,
              durationMs,
              requestedModel,
              modelUsed: modelToTry,
              downgraded,
              downgradeReason,
              ...(functionCalls.length > 0 ? { functionCalls } : {}),
              trace,
              keyDiagnostic: {
                id: candidate.id,
                label: candidate.label,
                source: candidate.source,
                maskedKey: candidate.maskedKey,
                modelUsed: modelToTry,
              },
            });
          }

          const errMsg = (result.error?.message || '').toLowerCase();
          const isQuotaHit = upstream.status === 429 || errMsg.includes('quota') || errMsg.includes('resource_exhausted');

          if (isQuotaHit) {
            lastFailureReason = `Model ${modelToTry} hit provider rate/quota limit.`;
            lastQuotaError = {
              message: providerLimitMessage(upstream.status),
              status: upstream.status === 429 ? 429 : 503,
              code: upstream.status === 429 ? 'PROVIDER_RATE_LIMIT' : 'PROVIDER_QUOTA_EXHAUSTED',
            };
            if (errMsg.includes('exceeded your current quota') || errMsg.includes('billing')) {
              keyQuotaBilledExhausted = true;
              break;
            }
            continue;
          }

          if (upstream.status === 401 || (upstream.status === 403 && (errMsg.includes('api key') || errMsg.includes('credential')))) {
            lastFailureReason = `Key ${candidate.id} failed authentication.`;
            lastAuthError = {
              message: result.error?.message || 'Invalid Gemini API key or credentials.',
              status: upstream.status,
            };
            break;
          }

          if (result.error?.message) {
            lastGeneralError = {
              message: result.error.message,
              status: upstream.status,
            };
          }
        } catch (fetchErr: unknown) {
          if (request.signal.aborted) {
            lastGeneralError = { message: 'Request aborted by client.', status: 499, code: 'REQUEST_ABORTED' };
            break outerJson;
          }
          const isTimeout = fetchErr instanceof Error && fetchErr.name === 'AbortError';
          if (isTimeout) {
            lastFailureReason = `Model ${modelToTry} timed out after ${attemptTimeoutMs}ms.`;
            lastGeneralError = {
              message: 'Gemini request timed out. Please retry shortly.',
              status: 504,
              code: 'UPSTREAM_TIMEOUT',
            };
          } else {
            lastGeneralError = {
              message: 'Temporary network failure while communicating with Gemini provider.',
              status: 503,
              code: 'UPSTREAM_ERROR',
            };
          }
        } finally {
          clearTimeout(attemptTimer);
          cleanup();
        }
      }
    }

    const finalError = lastQuotaError || lastGeneralError || lastAuthError;
    const finalDurationMs = Date.now() - startTime;
    const errorCode: AgentGatewayErrorCode = lastQuotaError?.code
      || (lastAuthError ? 'PROVIDER_AUTH_ERROR' : lastGeneralError?.code || (lastGeneralError?.status === 504 ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'));

    if (entitlement.decremented) await rollbackEntitlement(callerUid);

    recordAgentTrace({
      sessionId: trace.sessionId,
      turnId: trace.turnId,
      parentTaskId: trace.parentTaskId,
      taskId,
      stage: trace.stage,
      requestedModel,
      modelUsed: requestedModel,
      downgraded: false,
      durationMs: finalDurationMs,
      inputTokens: 0,
      outputTokens: 0,
      repairAttempt: trace.repairAttempt ?? 0,
      success: false,
      errorCode,
      timestamp: new Date().toISOString(),
    });

    if (callerUid) {
      const errorType = lastQuotaError ? 'quota_exceeded' : lastAuthError ? 'auth_error' : lastGeneralError?.status === 504 ? 'upstream_timeout' : 'request_error';
      recordApiUsage({
        uid: callerUid,
        endpoint: '/api/agent',
        provider: 'Gemini',
        model: rawModel || 'gemini-model',
        timestamp: new Date().toISOString(),
        success: false,
        failure: true,
        errorType,
        durationMs: finalDurationMs,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        keyId: 'all_exhausted',
      }).catch(err => console.warn('[AgentRoute] Failed to record failure usage:', err));
    }

    return Response.json({
      error: finalError?.message || 'Gemini request failed. Please check your keys or quota.',
      code: errorCode,
      taskId,
      durationMs: finalDurationMs,
      requestedModel,
      trace,
    }, { status: finalError?.status || 502 });
  } catch (err) {
    if (entitlement.decremented) await rollbackEntitlement(callerUid);
    return Response.json({
      error: err instanceof Error ? err.message : 'Unexpected agent gateway error.',
      code: 'UPSTREAM_ERROR' satisfies AgentGatewayErrorCode,
      taskId,
      durationMs: Date.now() - startTime,
      trace,
    }, { status: 500 });
  }
}

export async function GET() {
  return Response.json({ ok: true, service: 'Hardware Studio Agent Gateway' });
}
