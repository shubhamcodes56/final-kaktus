import {
  requestAgent,
  type AgentMessage,
  type AgentResponse,
} from './client';
import {
  extractTutorialResponse,
  processFunctionCalls,
  type AgentPlan,
  type ProcessedFunctionCallsResult,
} from './protocol';
import type { AgentStreamEvent } from './stream';
import {
  createTraceContext,
  recordEvaluationEvent,
  type AgentTraceContext,
  type AgentTraceStage,
} from './trace';
import { findSignalPinReuseConflicts, type WorkspaceMemoryTab } from './workspace';

export interface AgentRunnerOptions {
  surface: 'circuit' | 'pcb' | 'canvas' | 'general';
  apiKeys: string[];
  model: string;
  systemPrompt: string;
  contents: AgentMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  research?: boolean;
  stream?: boolean;
  useNativeFunctions?: boolean;
  taskComplexity?: 'simple' | 'standard' | 'complex';
  abortSignal?: AbortSignal;
  sessionId?: string;
  turnId?: string;
  parentTaskId?: string;
  stage?: AgentTraceStage;
  repairAttempt?: number;
  onStreamEvent?: (event: AgentStreamEvent) => void;
  onTextDelta?: (delta: string, accumulatedText: string) => void;
}

export interface AgentRunnerResult {
  response: AgentResponse;
  structured: ProcessedFunctionCallsResult;
  trace: AgentTraceContext;
}

/**
 * Shared headless AgentRunner used by both Circuit and PCB surfaces.
 * Handles request construction, streaming, native function-call processing,
 * cancellation, and trace correlation.
 */
export async function runAgentTurn(options: AgentRunnerOptions): Promise<AgentRunnerResult> {
  const trace = createTraceContext(
    {
      sessionId: options.sessionId,
      turnId: options.turnId,
      parentTaskId: options.parentTaskId,
      stage: options.stage || (options.surface === 'pcb' ? 'pcb_design' : 'request'),
      repairAttempt: options.repairAttempt ?? 0,
    },
    options.surface === 'pcb' ? 'pcb_design' : 'request',
  );

  if ((options.repairAttempt ?? 0) === 0) {
    recordEvaluationEvent({ kind: 'turn_started' });
  }

  const response = await requestAgent({
    apiKeys: options.apiKeys,
    model: options.model,
    systemPrompt: options.systemPrompt,
    contents: options.contents,
    maxOutputTokens: options.maxOutputTokens,
    temperature: options.temperature,
    research: options.research,
    stream: options.stream ?? Boolean(options.onStreamEvent || options.onTextDelta),
    useNativeFunctions: options.useNativeFunctions,
    taskComplexity: options.taskComplexity,
    abortSignal: options.abortSignal,
    trace,
    onStreamEvent: options.onStreamEvent,
    onTextDelta: options.onTextDelta,
  });

  const structured = processFunctionCalls(response.functionCalls);
  if (response.functionCalls && response.functionCalls.length > 0) {
    recordEvaluationEvent({
      kind: 'function_call_check',
      valid: structured.errors.length === 0,
    });
  }

  return { response, structured, trace };
}

export interface PinConflictRepairParams {
  apiKeys: string[];
  model: string;
  systemPrompt: string;
  pinConflicts: string[];
  pinLedger: WorkspaceMemoryTab[];
  failedPlan: AgentPlan;
  activeTabName: string;
  targetTabName: string;
  originalRequest: string;
  sessionId?: string;
  turnId?: string;
  parentTaskId?: string;
  abortSignal?: AbortSignal;
}

export interface PinConflictRepairOutcome {
  repairedPlan: AgentPlan | null;
  remainingConflicts: string[];
  response?: AgentResponse;
}

/**
 * Performs at most ONE bounded repair turn to resolve cross-tab or intra-tab
 * signal pin reuse conflicts while preserving the intended circuit.
 */
export async function attemptPinConflictRepair(
  params: PinConflictRepairParams,
): Promise<PinConflictRepairOutcome> {
  const existingPins = params.pinLedger.flatMap(tab => [
    ...(tab.pinAssignments || []).map((p: string) => `[${tab.name}] ${p}`),
    ...(tab.wires || []).map(w => `[${tab.name}] ${w.from} -> ${w.to}${w.net ? ` (${w.net})` : ''}`),
  ]);
  const componentIds = params.pinLedger.flatMap(tab =>
    (tab.components || []).map(c => `[${tab.name}] ${c.id} (${c.type})`),
  );

  const repairPrompt = [
    'PIN CONFLICT REPAIR REQUIRED (1 bounded attempt):',
    `Original user request: ${params.originalRequest}`,
    `Active tab: ${params.activeTabName || 'Main'} | Target tab: ${params.targetTabName || 'Main'}`,
    `Exact pin conflicts detected:\n- ${params.pinConflicts.join('\n- ')}`,
    componentIds.length ? `Existing components:\n${componentIds.slice(0, 60).join('\n')}` : '',
    existingPins.length ? `Existing pin assignments & wiring:\n${existingPins.slice(0, 80).join('\n')}` : '',
    `Previous plan JSON that caused the conflict:\n${JSON.stringify(params.failedPlan).slice(0, 12_000)}`,
    'Reassign ONLY the conflicting signal pins to free, valid pins on the same controller/components (or use an explicitly shared bus net where electrically valid) while preserving the intended circuit, components, and firmware pin definitions.',
    'Return the complete corrected tutorial via emit_tutorial or <tutorial> JSON.',
  ].filter(Boolean).join('\n\n');

  const runnerResult = await runAgentTurn({
    surface: 'circuit',
    apiKeys: params.apiKeys,
    model: params.model,
    systemPrompt: params.systemPrompt,
    contents: [{ role: 'user', parts: [{ text: repairPrompt }] }],
    temperature: 0.1,
    maxOutputTokens: 16_384,
    research: false,
    useNativeFunctions: true,
    taskComplexity: 'complex',
    abortSignal: params.abortSignal,
    sessionId: params.sessionId,
    turnId: params.turnId,
    parentTaskId: params.parentTaskId,
    stage: 'pin_repair',
    repairAttempt: 1,
  });

  const candidatePlan = runnerResult.structured.tutorial
    || extractTutorialResponse(runnerResult.response.text).plan;

  if (!candidatePlan) {
    return {
      repairedPlan: null,
      remainingConflicts: params.pinConflicts,
      response: runnerResult.response,
    };
  }

  const remainingConflicts = findSignalPinReuseConflicts(
    params.pinLedger,
    candidatePlan.steps,
    candidatePlan.target_tab || params.targetTabName || params.activeTabName || '',
  );

  return {
    repairedPlan: remainingConflicts.length === 0 ? candidatePlan : null,
    remainingConflicts,
    response: runnerResult.response,
  };
}

export interface FirmwareRepairPromptContext {
  boardName: string;
  fqbn: string;
  stepInstruction: string;
  originalRequest?: string;
  components?: Array<{ id: string; type: string; value?: string; label?: string }>;
  wires?: Array<{ from: string; to: string; color?: string; net?: string }>;
  projectStateSummary?: string;
  diagnostics: string;
  currentSource: string;
}

/**
 * Build a hardware-grounded firmware repair prompt that includes actual circuit
 * components, wiring, pin assignments, board/FQBN, and project state.
 */
export function buildFirmwareRepairPrompt(ctx: FirmwareRepairPromptContext): string {
  const componentList = ctx.components?.length
    ? ctx.components.map(c => `- ${c.id} (${c.type}${c.value ? `, ${c.value}` : ''}${c.label ? `, ${c.label}` : ''})`).join('\n')
    : 'none provided';

  const wireList = ctx.wires?.length
    ? ctx.wires.map(w => `- ${w.from} -> ${w.to}${w.net ? ` [net: ${w.net}]` : ''}`).join('\n')
    : 'none provided';

  return [
    `Target board: ${ctx.boardName} (${ctx.fqbn})`,
    ctx.originalRequest ? `Original user requirements: ${ctx.originalRequest}` : '',
    `Step task: ${ctx.stepInstruction}`,
    ctx.projectStateSummary ? `Project state:\n${ctx.projectStateSummary}` : '',
    `Actual circuit components:\n${componentList}`,
    `Actual circuit wiring and pin assignments (MUST be preserved; NEVER invent or change pins just to make code compile):\n${wireList}`,
    `Compiler diagnostics:\n${ctx.diagnostics}`,
    `Current complete sketch:\n\n\`\`\`cpp\n${ctx.currentSource}\n\`\`\``,
  ].filter(Boolean).join('\n\n');
}
