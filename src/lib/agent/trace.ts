export type AgentTraceStage =
  | 'request'
  | 'gateway'
  | 'format_repair'
  | 'module_completion'
  | 'pin_repair'
  | 'firmware_compile'
  | 'firmware_repair'
  | 'terminal_followup'
  | 'pcb_design'
  | 'canvas_inline';

export interface AgentTraceContext {
  sessionId?: string;
  turnId: string;
  parentTaskId?: string;
  stage: AgentTraceStage;
  repairAttempt?: number;
}

export interface AgentTraceRecord {
  sessionId?: string;
  turnId: string;
  parentTaskId?: string;
  taskId: string;
  stage: AgentTraceStage;
  requestedModel?: string;
  modelUsed: string;
  downgraded?: boolean;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  repairAttempt: number;
  success: boolean;
  errorCode?: string;
  surface?: 'circuit' | 'pcb' | 'canvas' | 'general';
  timestamp: string;
}

export interface AgentEvaluationSnapshot {
  totalTurns: number;
  firstPassValidTutorialRate: number;
  structuredFunctionCallSuccessRate: number;
  pinConflictRate: number;
  firmwareFirstCompilePassRate: number;
  firmwareRepairConvergenceRate: number;
  modelFallbackFrequency: number;
  averageRequestLatencyMs: number;
  timeoutFrequency: number;
  multiStageTaskCompletionRate: number;
  surfacesUsingSharedHarness: { circuit: number; pcb: number };
}

interface EvaluationCounters {
  totalTurns: number;
  tutorialRequests: number;
  firstPassValidTutorials: number;
  functionCallAttempts: number;
  functionCallSuccesses: number;
  pinCheckRuns: number;
  pinConflictOccurrences: number;
  firmwareCompileRuns: number;
  firmwareFirstPassSuccesses: number;
  firmwareRepairRuns: number;
  firmwareRepairConvergences: number;
  totalGatewayRequests: number;
  modelFallbackCount: number;
  totalLatencyMs: number;
  timeoutCount: number;
  multiStageStarted: number;
  multiStageCompleted: number;
  circuitRunnerCalls: number;
  pcbRunnerCalls: number;
}

const counters: EvaluationCounters = {
  totalTurns: 0,
  tutorialRequests: 0,
  firstPassValidTutorials: 0,
  functionCallAttempts: 0,
  functionCallSuccesses: 0,
  pinCheckRuns: 0,
  pinConflictOccurrences: 0,
  firmwareCompileRuns: 0,
  firmwareFirstPassSuccesses: 0,
  firmwareRepairRuns: 0,
  firmwareRepairConvergences: 0,
  totalGatewayRequests: 0,
  modelFallbackCount: 0,
  totalLatencyMs: 0,
  timeoutCount: 0,
  multiStageStarted: 0,
  multiStageCompleted: 0,
  circuitRunnerCalls: 0,
  pcbRunnerCalls: 0,
};

const recentTraces: AgentTraceRecord[] = [];
const MAX_RECENT_TRACES = 200;

export function createTurnId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `turn_${crypto.randomUUID()}`;
  }
  return `turn_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createTraceContext(
  partial?: Partial<AgentTraceContext>,
  defaultStage: AgentTraceStage = 'request',
): AgentTraceContext {
  return {
    sessionId: partial?.sessionId,
    turnId: partial?.turnId || createTurnId(),
    parentTaskId: partial?.parentTaskId,
    stage: partial?.stage || defaultStage,
    repairAttempt: partial?.repairAttempt ?? 0,
  };
}

export function recordAgentTrace(record: AgentTraceRecord): void {
  recentTraces.push(record);
  if (recentTraces.length > MAX_RECENT_TRACES) {
    recentTraces.shift();
  }

  counters.totalGatewayRequests += 1;
  counters.totalLatencyMs += Math.max(0, record.durationMs);
  if (record.downgraded) counters.modelFallbackCount += 1;
  if (record.errorCode === 'UPSTREAM_TIMEOUT') counters.timeoutCount += 1;
  if (record.surface === 'circuit') counters.circuitRunnerCalls += 1;
  if (record.surface === 'pcb') counters.pcbRunnerCalls += 1;
}

export function recordEvaluationEvent(
  event:
    | { kind: 'turn_started' }
    | { kind: 'tutorial_check'; firstPassValid: boolean }
    | { kind: 'function_call_check'; valid: boolean }
    | { kind: 'pin_check'; hadConflict: boolean }
    | { kind: 'firmware_compile'; firstPassOk: boolean }
    | { kind: 'firmware_repair'; converged: boolean }
    | { kind: 'multi_stage'; completed: boolean },
): void {
  switch (event.kind) {
    case 'turn_started':
      counters.totalTurns += 1;
      break;
    case 'tutorial_check':
      counters.tutorialRequests += 1;
      if (event.firstPassValid) counters.firstPassValidTutorials += 1;
      break;
    case 'function_call_check':
      counters.functionCallAttempts += 1;
      if (event.valid) counters.functionCallSuccesses += 1;
      break;
    case 'pin_check':
      counters.pinCheckRuns += 1;
      if (event.hadConflict) counters.pinConflictOccurrences += 1;
      break;
    case 'firmware_compile':
      counters.firmwareCompileRuns += 1;
      if (event.firstPassOk) counters.firmwareFirstPassSuccesses += 1;
      break;
    case 'firmware_repair':
      counters.firmwareRepairRuns += 1;
      if (event.converged) counters.firmwareRepairConvergences += 1;
      break;
    case 'multi_stage':
      counters.multiStageStarted += 1;
      if (event.completed) counters.multiStageCompleted += 1;
      break;
  }
}

function safeRate(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}

export function getAgentEvaluationSnapshot(): AgentEvaluationSnapshot {
  return {
    totalTurns: counters.totalTurns,
    firstPassValidTutorialRate: safeRate(counters.firstPassValidTutorials, counters.tutorialRequests),
    structuredFunctionCallSuccessRate: safeRate(counters.functionCallSuccesses, counters.functionCallAttempts),
    pinConflictRate: safeRate(counters.pinConflictOccurrences, counters.pinCheckRuns),
    firmwareFirstCompilePassRate: safeRate(counters.firmwareFirstPassSuccesses, counters.firmwareCompileRuns),
    firmwareRepairConvergenceRate: safeRate(counters.firmwareRepairConvergences, counters.firmwareRepairRuns),
    modelFallbackFrequency: safeRate(counters.modelFallbackCount, counters.totalGatewayRequests),
    averageRequestLatencyMs: safeRate(counters.totalLatencyMs, counters.totalGatewayRequests),
    timeoutFrequency: safeRate(counters.timeoutCount, counters.totalGatewayRequests),
    multiStageTaskCompletionRate: safeRate(counters.multiStageCompleted, counters.multiStageStarted),
    surfacesUsingSharedHarness: {
      circuit: counters.circuitRunnerCalls,
      pcb: counters.pcbRunnerCalls,
    },
  };
}

export function getRecentAgentTraces(): AgentTraceRecord[] {
  return [...recentTraces];
}

export function resetAgentMetricsForTest(): void {
  recentTraces.length = 0;
  for (const key of Object.keys(counters) as Array<keyof EvaluationCounters>) {
    counters[key] = 0;
  }
}
