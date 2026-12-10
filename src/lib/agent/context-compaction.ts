export interface ConversationTextMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface CompactedConversationContext {
  recentMessages: ConversationTextMessage[];
  earlierContext: string;
  estimatedTokens: number;
}

export interface ProjectStateLedgerInput {
  projectName?: string;
  activeTabName?: string;
  components?: Array<{ id: string; type: string; value?: string; label?: string }>;
  wires?: Array<{ from: string; to: string; net?: string }>;
  allTabs?: Array<{
    name: string;
    isActive: boolean;
    components?: Array<{ id: string; type: string }>;
    wires?: Array<{ from: string; to: string; net?: string }>;
    pinAssignments?: string[];
    stepOutline?: string[];
  }>;
  plan?: {
    title?: string;
    assumptions?: string[];
    billOfMaterials?: Array<{ item: string; quantity?: string; specification?: string }>;
    risks?: string[];
    subsystems?: Array<{ name: string }>;
  };
  completedPhaseIndices?: number[];
  firmwareRefs?: Array<{ stepName: string; boardName?: string; status?: string }>;
  unresolvedConflicts?: string[];
  userConstraints?: string[];
  priorDecisions?: string[];
}

export interface ProjectStateLedger {
  activeProject: string;
  activeModuleAndTab: string;
  billOfMaterials: string[];
  componentInventory: string[];
  pinAssignments: string[];
  wiringState: string[];
  completedPhases: string[];
  firmwareReferences: string[];
  unresolvedConflicts: string[];
  engineeringRisks: string[];
  userConstraints: string[];
  priorDecisions: string[];
}

export interface CompactionOptions {
  maxRecentMessages?: number;
  maxRecentChars?: number;
  maxEarlierChars?: number;
  maxTotalTokens?: number;
}

const DEFAULT_RECENT_MESSAGES = 10;
const DEFAULT_RECENT_CHARS = 18_000;
const DEFAULT_EARLIER_CHARS = 3_200;

export function estimateTokenCount(text: string): number {
  return Math.ceil(text.length / 4);
}

function isEngineeringDecisionLine(line: string): boolean {
  return /\b(?:decided|decision|selected|chosen|pin|gpio|voltage|5v|3\.3v|3v3|12v|constraint|limit|budget|risk|conflict|warning|board|arduino|esp32|fqbn|firmware|library|compiled|failed|error|fixed|wire|rail|gnd|vcc|vbus)\b/i.test(line);
}

function compactOlderText(text: string, limit: number): string {
  const withoutTags = text
    .replace(/<tutorial>[\s\S]*?<\/tutorial>/gi, '[structured circuit update]')
    .replace(/<implementation_plan>[\s\S]*?<\/implementation_plan>/gi, '[structured project plan]')
    .replace(/<pcb_design>[\s\S]*?<\/pcb_design>/gi, '[structured PCB update]')
    .replace(/<cmd>[\s\S]*?<\/cmd>/gi, '[command]')
    .replace(/```[\s\S]*?```/g, '[code block]');

  const lines = withoutTags.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const keyLines = lines.filter(isEngineeringDecisionLine);
  const selected = (keyLines.length > 0 ? keyLines : lines).join(' ').replace(/\s+/g, ' ').trim();

  if (selected.length <= limit) return selected;
  return `${selected.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

function limitRecentText(text: string, limit: number): string {
  const value = text.trim();
  if (value.length <= limit) return value;
  const head = Math.floor(limit * 0.65);
  const tail = Math.max(0, limit - head - 24);
  return `${value.slice(0, head).trimEnd()}\n…[middle trimmed]…\n${value.slice(value.length - tail).trimStart()}`;
}

/**
 * Budget-aware conversation compaction that preserves recent turns,
 * important older engineering decisions, and active code/plans within token limits.
 */
export function compactConversationContext(
  messages: ConversationTextMessage[],
  options?: CompactionOptions,
): CompactedConversationContext {
  const maxRecentMessages = options?.maxRecentMessages ?? DEFAULT_RECENT_MESSAGES;
  const maxRecentChars = options?.maxTotalTokens
    ? Math.min(options?.maxRecentChars ?? DEFAULT_RECENT_CHARS, options.maxTotalTokens * 3)
    : (options?.maxRecentChars ?? DEFAULT_RECENT_CHARS);
  const maxEarlierChars = options?.maxTotalTokens
    ? Math.min(options?.maxEarlierChars ?? DEFAULT_EARLIER_CHARS, options.maxTotalTokens)
    : (options?.maxEarlierChars ?? DEFAULT_EARLIER_CHARS);

  // Select recent messages fitting within both count and character budget (newest first)
  const selectedRecent: ConversationTextMessage[] = [];
  let recentCharsUsed = 0;

  for (let i = messages.length - 1; i >= 0 && selectedRecent.length < maxRecentMessages; i -= 1) {
    const msg = messages[i];
    const isLatest = i === messages.length - 1;
    const perMessageLimit = isLatest ? 6_000 : msg.role === 'user' ? 2_500 : 2_000;
    const bounded = limitRecentText(msg.text, perMessageLimit);

    if (!isLatest && recentCharsUsed + bounded.length > maxRecentChars) {
      break;
    }
    selectedRecent.unshift({ role: msg.role, text: bounded });
    recentCharsUsed += bounded.length;
  }

  const splitIndex = Math.max(0, messages.length - selectedRecent.length);
  const olderMessages = messages.slice(0, splitIndex);

  const earlierLines: string[] = [];
  let earlierCharsUsed = 0;
  // Walk backwards through older messages so recent historical decisions take priority, then reverse
  for (let i = olderMessages.length - 1; i >= 0; i -= 1) {
    const message = olderMessages[i];
    const summary = compactOlderText(message.text, message.role === 'user' ? 280 : 220);
    if (!summary) continue;
    const line = `${message.role === 'user' ? 'User' : 'Assistant'}: ${summary}`;
    if (earlierCharsUsed + line.length + 1 > maxEarlierChars) {
      break;
    }
    earlierLines.unshift(line);
    earlierCharsUsed += line.length + 1;
  }

  const earlierContext = earlierLines.join('\n');
  const estimatedTokens = estimateTokenCount(
    earlierContext + selectedRecent.map(m => m.text).join('\n'),
  );

  return { recentMessages: selectedRecent, earlierContext, estimatedTokens };
}

/**
 * Build a structured, pinned project state ledger that survives long conversations
 * without duplicating active-tab data between components/wires and allTabs.
 */
export function buildPinnedProjectStateLedger(input: ProjectStateLedgerInput): ProjectStateLedger {
  const activeTab = input.allTabs?.find(t => t.isActive);
  const activeTabName = input.activeTabName || activeTab?.name || 'Main';

  const componentInventory = (input.components || []).map(c =>
    `${c.id} (${c.type}${c.value ? `, ${c.value}` : ''}${c.label ? `, "${c.label}"` : ''})`,
  );

  const wiringState = (input.wires || []).map(w =>
    `${w.from} -> ${w.to}${w.net ? ` [${w.net}]` : ''}`,
  );

  const pinAssignments = new Set<string>();
  for (const w of input.wires || []) {
    pinAssignments.add(`${w.from} <-> ${w.to}${w.net ? ` (${w.net})` : ''}`);
  }
  for (const tab of input.allTabs || []) {
    if (tab.isActive) continue; // Deduplicate active tab
    for (const p of tab.pinAssignments || []) {
      pinAssignments.add(`[${tab.name}] ${p}`);
    }
  }

  const billOfMaterials = (input.plan?.billOfMaterials || []).slice(0, 30).map(b =>
    `${b.item}${b.quantity ? ` x${b.quantity}` : ''}${b.specification ? ` (${b.specification})` : ''}`,
  );

  const completedPhases = (input.completedPhaseIndices || [])
    .map(idx => input.plan?.subsystems?.[idx]?.name)
    .filter((name): name is string => Boolean(name));

  const firmwareReferences = (input.firmwareRefs || []).map(f =>
    `${f.stepName}${f.boardName ? ` [${f.boardName}]` : ''}${f.status ? `: ${f.status}` : ''}`,
  );

  return {
    activeProject: input.projectName || input.plan?.title || 'untitled',
    activeModuleAndTab: activeTabName,
    billOfMaterials,
    componentInventory,
    pinAssignments: Array.from(pinAssignments).slice(0, 60),
    wiringState: wiringState.slice(0, 60),
    completedPhases,
    firmwareReferences,
    unresolvedConflicts: input.unresolvedConflicts || [],
    engineeringRisks: (input.plan?.risks || []).slice(0, 12),
    userConstraints: (input.userConstraints || input.plan?.assumptions || []).slice(0, 12),
    priorDecisions: (input.priorDecisions || []).slice(0, 15),
  };
}

export function formatProjectStateLedger(ledger: ProjectStateLedger): string {
  const sections: string[] = [
    `Active Project: ${ledger.activeProject} | Active Tab/Module: ${ledger.activeModuleAndTab}`,
  ];
  if (ledger.completedPhases.length) sections.push(`Completed Phases: ${ledger.completedPhases.join(', ')}`);
  if (ledger.billOfMaterials.length) sections.push(`BOM: ${ledger.billOfMaterials.join('; ')}`);
  if (ledger.componentInventory.length) sections.push(`Active Components: ${ledger.componentInventory.join(', ')}`);
  if (ledger.pinAssignments.length) sections.push(`Reserved Pin Assignments: ${ledger.pinAssignments.join('; ')}`);
  if (ledger.firmwareReferences.length) sections.push(`Firmware Refs: ${ledger.firmwareReferences.join('; ')}`);
  if (ledger.unresolvedConflicts.length) sections.push(`Unresolved Conflicts: ${ledger.unresolvedConflicts.join('; ')}`);
  if (ledger.engineeringRisks.length) sections.push(`Engineering Risks: ${ledger.engineeringRisks.join('; ')}`);
  if (ledger.userConstraints.length) sections.push(`Constraints/Assumptions: ${ledger.userConstraints.join('; ')}`);
  if (ledger.priorDecisions.length) sections.push(`Prior Decisions: ${ledger.priorDecisions.join('; ')}`);
  return sections.join('\n');
}

export interface TerminalFollowupRound {
  command: string;
  exitCode: number;
  output: string;
  assistantSummary?: string;
}

/**
 * Compact terminal follow-up context preserving original task, prior assistant decisions,
 * executed commands, results, current error, and attempted fixes within token budget.
 */
export function buildTerminalFollowupContext(params: {
  originalTask: string;
  rounds: TerminalFollowupRound[];
  latestAssistantReply: string;
  maxChars?: number;
}): string {
  const maxChars = params.maxChars ?? 12_000;
  const executedCommands = params.rounds.map(r => r.command);
  const latestRound = params.rounds[params.rounds.length - 1];

  const historyLines = params.rounds.map((r, idx) => {
    const outSnippet = (r.output || '(no output)').slice(idx === params.rounds.length - 1 ? -3500 : -600);
    return `Round ${idx + 1}: \`${r.command}\` -> exit ${r.exitCode}\n${r.assistantSummary ? `Decision: ${r.assistantSummary.slice(0, 300)}\n` : ''}Output:\n${outSnippet}`;
  });

  const sections = [
    `Original task: ${params.originalTask.slice(0, 1000)}`,
    `Previously executed commands (do not repeat unless genuinely required): ${executedCommands.join(' | ')}`,
    latestRound && latestRound.exitCode !== 0 ? `Current error (exit ${latestRound.exitCode}): ${latestRound.output.slice(-1200)}` : '',
    `Latest assistant context:\n${params.latestAssistantReply.slice(0, 2000)}`,
    `Command execution history:\n${historyLines.join('\n\n')}`,
  ].filter(Boolean);

  const combined = sections.join('\n\n');
  return combined.length <= maxChars ? combined : `${combined.slice(0, maxChars - 1)}…`;
}

export function messageReferencesPriorImage(text: string): boolean {
  return /\b(?:image|photo|picture|screenshot|diagram|attachment|attached|upload(?:ed)?|visual|shown|ss)\b|\b(?:look at|see in|as shown)\b|\b(?:iska|iski|isme|issme|tasveer|chitra)\b|\b(?:ye|yeh|iss)\s+(?:image|photo|picture|screenshot|diagram|tasveer)\b/i.test(text);
}
