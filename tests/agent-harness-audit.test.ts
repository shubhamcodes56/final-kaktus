import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { requestAgent, AgentRequestError } from '@/lib/agent/client';
import { createSseParser, formatSseEvent, parseGeminiSsePayload } from '@/lib/agent/stream';
import { AGENT_FUNCTION_DECLARATIONS } from '@/lib/agent/functions';
import {
  extractTaggedJson,
  extractTutorialResponse,
  processFunctionCalls,
  stripTrailingCommasOutsideStrings,
  validateAgentPlan,
} from '@/lib/agent/protocol';
import {
  buildPinnedProjectStateLedger,
  buildTerminalFollowupContext,
  compactConversationContext,
  formatProjectStateLedger,
} from '@/lib/agent/context-compaction';
import {
  attemptPinConflictRepair,
  buildFirmwareRepairPrompt,
  runAgentTurn,
} from '@/lib/agent/runner';
import {
  getAgentEvaluationSnapshot,
  getRecentAgentTraces,
  resetAgentMetricsForTest,
} from '@/lib/agent/trace';

describe('Kaktus Agent Harness Audit — Comprehensive Regression Suite', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    resetAgentMetricsForTest();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('1. Gateway & Client Retry Prevention', () => {
    it('sends a single request without client-side key iteration even when multiple apiKeys are passed', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          text: 'Single gateway call succeeded.',
          requestedModel: 'models/gemini-2.5-flash',
          modelUsed: 'models/gemini-2.5-flash',
          downgraded: false,
          usage: 120,
        }),
      } as unknown as Response);

      const res = await requestAgent({
        apiKeys: ['key-1', 'key-2', 'key-3'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'System',
        contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(res.text).toBe('Single gateway call succeeded.');
      expect(res.downgraded).toBe(false);
    });

    it('surfaces model fallback transparency metadata when gateway downgrades model', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          text: 'Completed on fallback.',
          requestedModel: 'models/gemini-3.5-flash',
          modelUsed: 'models/gemini-2.0-flash',
          downgraded: true,
          downgradeReason: 'Model models/gemini-3.5-flash hit provider rate/quota limit.',
        }),
      } as unknown as Response);

      const res = await requestAgent({
        apiKeys: ['key-1'],
        model: 'models/gemini-3.5-flash',
        systemPrompt: 'System',
        contents: [{ role: 'user', parts: [{ text: 'Design a circuit' }] }],
      });

      expect(res.requestedModel).toBe('models/gemini-3.5-flash');
      expect(res.modelUsed).toBe('models/gemini-2.0-flash');
      expect(res.downgraded).toBe(true);
      expect(res.downgradeReason).toContain('rate/quota limit');
    });

    it('does not retry on 429 provider rate limit', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ error: 'Rate limit exceeded', code: 'PROVIDER_RATE_LIMIT' }),
      } as unknown as Response);

      await expect(requestAgent({
        apiKeys: ['key-1', 'key-2'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'System',
        contents: [{ role: 'user', parts: [{ text: 'Test' }] }],
      })).rejects.toThrow(AgentRequestError);

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('propagates AbortSignal cancellation cleanly', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(requestAgent({
        apiKeys: ['key-1'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'System',
        contents: [{ role: 'user', parts: [{ text: 'Test' }] }],
        abortSignal: controller.signal,
      })).rejects.toThrow();
    });
  });

  describe('2. SSE Streaming & Chunk Parsing', () => {
    it('parses split network chunks and ignores malformed SSE events', () => {
      const received: string[] = [];
      const parser = createSseParser(data => received.push(data));

      parser.push('data: {"candidates":[{"content":{"parts":[{"text":"Hel');
      expect(received).toHaveLength(0);
      parser.push('lo"}]}}]}\n\n');
      expect(received).toHaveLength(1);

      parser.push(': keep-alive\n\ndata: {not-valid-json}\n\ndata: [DONE]\n\n');
      parser.flush();

      expect(received).toHaveLength(2);
      expect(parseGeminiSsePayload(received[0])?.textDeltas).toEqual(['Hello']);
      expect(parseGeminiSsePayload(received[1])).toBeNull();
    });

    it('streams progressive text deltas, function calls, and completion metadata', async () => {
      const encoder = new TextEncoder();
      const events = [
        formatSseEvent({
          type: 'metadata',
          taskId: 'stream_1',
          requestedModel: 'models/gemini-2.5-flash',
          modelUsed: 'models/gemini-2.5-flash',
          downgraded: false,
        }),
        formatSseEvent({ type: 'text_delta', text: 'Part 1 ' }),
        formatSseEvent({ type: 'text_delta', text: 'Part 2' }),
        formatSseEvent({
          type: 'function_call',
          name: 'navigate_step',
          args: { step: 2 },
        }),
        formatSseEvent({
          type: 'completion',
          text: 'Part 1 Part 2',
          sources: [{ title: 'Datasheet', uri: 'https://example.com/ds.pdf' }],
          searchQueries: ['uno pinout'],
          researched: true,
          usage: 250,
          inputTokens: 150,
          outputTokens: 100,
          taskId: 'stream_1',
          durationMs: 420,
          requestedModel: 'models/gemini-2.5-flash',
          modelUsed: 'models/gemini-2.5-flash',
          downgraded: false,
          functionCalls: [{ name: 'navigate_step', args: { step: 2 } }],
        }),
      ];

      // Split the stream across awkward mid-line boundaries
      const combined = events.join('');
      const mid = Math.floor(combined.length / 2);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(combined.slice(0, mid)));
          controller.enqueue(encoder.encode(combined.slice(mid)));
          controller.close();
        },
      });

      global.fetch = vi.fn().mockResolvedValue(new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }));

      const deltas: string[] = [];
      const res = await requestAgent({
        apiKeys: ['key-1'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'System',
        contents: [{ role: 'user', parts: [{ text: 'Stream test' }] }],
        stream: true,
        onTextDelta: delta => deltas.push(delta),
      });

      expect(deltas).toEqual(['Part 1 ', 'Part 2']);
      expect(res.text).toBe('Part 1 Part 2');
      expect(res.usage).toBe(250);
      expect(res.sources).toHaveLength(1);
      expect(res.functionCalls).toEqual([{ name: 'navigate_step', args: { step: 2 } }]);
    });
  });

  describe('3. Structured Protocol & Native Function Calling', () => {
    it('defines all four required Gemini function declarations', () => {
      const names = AGENT_FUNCTION_DECLARATIONS.map(d => d.name);
      expect(names).toEqual([
        'emit_tutorial',
        'propose_implementation_plan',
        'run_terminal_command',
        'navigate_step',
      ]);
    });

    it('validates emit_tutorial function calls and rejects invalid arguments', () => {
      const valid = processFunctionCalls([{
        name: 'emit_tutorial',
        args: {
          action: 'NEW_PROJECT',
          project_name: 'LED Blink',
          steps: [{
            phase: 'Assembly',
            instruction: 'Place Arduino Uno',
            detail: 'Place the controller on the canvas.',
            verify: 'Arduino Uno is visible.',
            add_components: [{ id: 'uno1', type: 'arduino_uno', x: 300, y: 300 }],
            add_wiring: [],
          }],
        },
      }]);
      expect(valid.errors).toHaveLength(0);
      expect(valid.tutorial?.steps).toHaveLength(1);

      const invalid = processFunctionCalls([{
        name: 'emit_tutorial',
        args: { action: 'NEW_PROJECT', steps: [{ instruction: 'Missing detail and verify' }] },
      }]);
      expect(invalid.tutorial).toBeNull();
      expect(invalid.errors.length).toBeGreaterThan(0);
    });

    it('preserves C++ firmware braces and arrays without corruption during JSON extraction', () => {
      const cppCode = 'int pins[] = {2, 3, 4, };\nvoid setup() { pinMode(pins[0], OUTPUT); }';
      const payload = {
        action: 'NEW_PROJECT',
        project_name: 'Array Test',
        steps: [{
          phase: 'Firmware',
          instruction: 'Add sketch',
          detail: 'Uses an array of pins.',
          verify: 'Sketch compiles.',
          code_language: 'ino',
          code: cppCode,
          add_components: [],
          add_wiring: [],
        }],
      };
      const tagged = `<tutorial>\n${JSON.stringify(payload).replace(/\}\s*$/, ',}')}\n</tutorial>`;
      const cleaned = stripTrailingCommasOutsideStrings(JSON.stringify(payload));
      expect(cleaned).toContain('{2, 3, 4, }');

      const extracted = extractTaggedJson(tagged, 'tutorial') as typeof payload;
      expect(extracted).not.toBeNull();
      expect(extracted.steps[0].code).toBe(cppCode);

      const legacyMalformed = extractTutorialResponse('<tutorial>{"action":"NEW_PROJECT","steps":[{"instruction":"broken"}]}</tutorial>');
      expect(legacyMalformed.plan).toBeNull();
      expect(legacyMalformed.errors.length).toBeGreaterThan(0);
    });
  });

  describe('4. Electrical Validation', () => {
    it('handles reverse-direction wire removal (A:B removed by B:A)', () => {
      const result = validateAgentPlan({
        action: 'NEW_PROJECT',
        steps: [
          {
            instruction: 'Place parts and wire',
            detail: 'Connect uno1:D2 to led1:A.',
            verify: 'Wire added.',
            add_components: [
              { id: 'uno1', type: 'arduino_uno', x: 100, y: 100 },
              { id: 'led1', type: 'led', x: 500, y: 100 },
            ],
            add_wiring: [{ from: 'uno1:D2', to: 'led1:A', color: 'green' }],
          },
          {
            instruction: 'Remove wire in reverse direction and rewire',
            detail: 'Remove led1:A->uno1:D2.',
            verify: 'Wire removed.',
            remove_wiring: [{ from: 'led1:A', to: 'uno1:D2' } as unknown as string],
            add_components: [],
            add_wiring: [],
          },
        ],
      });
      expect(result.ok).toBe(true);
    });

    it('detects power-to-ground shorts for expanded power rails (VBUS, VSYS, VDD, AVCC, IOREF)', () => {
      for (const rail of ['VBUS', 'VSYS', 'VDD', 'AVCC', 'IOREF']) {
        const res = validateAgentPlan({
          action: 'NEW_PROJECT',
          steps: [{
            instruction: `Short ${rail} to GND`,
            detail: 'Invalid short.',
            verify: 'Fails validation.',
            add_components: [
              { id: 'u1', type: 'esp32', x: 100, y: 100 },
              { id: 'u2', type: 'sensor', x: 500, y: 100 },
            ],
            add_wiring: [{ from: `u1:${rail}`, to: 'u2:GND', color: 'red' }],
          }],
        });
        expect(res.ok).toBe(false);
        expect(res.errors.some(e => e.includes('short circuit'))).toBe(true);
      }
    });

    it('warns on overlapping components and stays clean for non-overlapping layouts', () => {
      const overlapping = validateAgentPlan({
        action: 'NEW_PROJECT',
        steps: [{
          instruction: 'Place overlapping boards',
          detail: 'Two boards at nearly the same position.',
          verify: 'Check spacing.',
          add_components: [
            { id: 'uno1', type: 'arduino_uno', x: 100, y: 100 },
            { id: 'esp1', type: 'esp32', x: 120, y: 120 },
          ],
          add_wiring: [],
        }],
      });
      expect(overlapping.warnings.some(w => w.includes('overlaps'))).toBe(true);

      const spaced = validateAgentPlan({
        action: 'NEW_PROJECT',
        steps: [{
          instruction: 'Place well-spaced boards',
          detail: 'Two boards spaced 600px apart.',
          verify: 'No overlap.',
          add_components: [
            { id: 'uno1', type: 'arduino_uno', x: 100, y: 100 },
            { id: 'esp1', type: 'esp32', x: 700, y: 100 },
          ],
          add_wiring: [],
        }],
      });
      expect(spaced.warnings.some(w => w.includes('overlaps'))).toBe(false);
    });
  });

  describe('5. Context Compaction, Repair & Terminal Follow-up', () => {
    it('builds a pinned project state ledger without duplicating active tab data', () => {
      const ledger = buildPinnedProjectStateLedger({
        projectName: 'Rover',
        activeTabName: 'Drive',
        components: [{ id: 'uno1', type: 'arduino_uno' }],
        wires: [{ from: 'uno1:D9', to: 'drv1:ENA', net: 'pwm_left' }],
        allTabs: [
          { name: 'Drive', isActive: true, pinAssignments: ['uno1:D9 -> drv1:ENA'] },
          { name: 'Sensors', isActive: false, pinAssignments: ['uno1:A0 -> ir1:OUT'] },
        ],
      });
      const formatted = formatProjectStateLedger(ledger);
      expect(formatted).toContain('Active Project: Rover');
      expect(formatted).toContain('[Sensors] uno1:A0 -> ir1:OUT');
      expect(formatted).not.toContain('[Drive]');
    });

    it('repairs pin conflict in 1 bounded turn and rejects unresolved conflicts', async () => {
      const repairedTutorial = {
        action: 'UPDATE_CURRENT',
        steps: [{
          phase: 'Wiring',
          instruction: 'Use free pin D10',
          detail: 'Moved signal from D9 to D10.',
          verify: 'No conflict.',
          add_components: [],
          add_wiring: [{ from: 'uno1:D10', to: 'servo2:SIG', color: 'orange' }],
        }],
      };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          text: '',
          functionCalls: [{ name: 'emit_tutorial', args: repairedTutorial }],
        }),
      } as unknown as Response);

      const okOutcome = await attemptPinConflictRepair({
        apiKeys: ['k1'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'sys',
        pinConflicts: ['uno1:d9 is already assigned to servo1:SIG'],
        pinLedger: [{ name: 'Main', components: [{ id: 'uno1', type: 'arduino_uno' }], wires: [{ from: 'uno1:D9', to: 'servo1:SIG' }] }],
        failedPlan: { action: 'UPDATE_CURRENT', steps: [] },
        activeTabName: 'Main',
        targetTabName: 'Main',
        originalRequest: 'Add servo2',
      });
      expect(okOutcome.repairedPlan).not.toBeNull();
      expect(okOutcome.remainingConflicts).toHaveLength(0);

      // Unresolved conflict case
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          text: '',
          functionCalls: [{
            name: 'emit_tutorial',
            args: {
              ...repairedTutorial,
              steps: [{
                ...repairedTutorial.steps[0],
                add_wiring: [{ from: 'uno1:D9', to: 'servo2:SIG', color: 'orange' }],
              }],
            },
          }],
        }),
      } as unknown as Response);

      const failOutcome = await attemptPinConflictRepair({
        apiKeys: ['k1'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'sys',
        pinConflicts: ['uno1:d9 is already assigned to servo1:SIG'],
        pinLedger: [{ name: 'Main', components: [{ id: 'uno1', type: 'arduino_uno' }], wires: [{ from: 'uno1:D9', to: 'servo1:SIG' }] }],
        failedPlan: { action: 'UPDATE_CURRENT', steps: [] },
        activeTabName: 'Main',
        targetTabName: 'Main',
        originalRequest: 'Add servo2',
      });
      expect(failOutcome.repairedPlan).toBeNull();
      expect(failOutcome.remainingConflicts.length).toBeGreaterThan(0);
    });

    it('includes exact wiring and pin assignments in firmware repair prompts', () => {
      const prompt = buildFirmwareRepairPrompt({
        boardName: 'Arduino Uno',
        fqbn: 'arduino:avr:uno',
        stepInstruction: 'Control servo',
        components: [{ id: 'uno1', type: 'arduino_uno' }, { id: 'srv1', type: 'servo' }],
        wires: [{ from: 'uno1:D9', to: 'srv1:SIG', net: 'servo_pwm' }],
        diagnostics: 'error: expected ; before }',
        currentSource: 'void setup() {}',
      });
      expect(prompt).toContain('arduino:avr:uno');
      expect(prompt).toContain('uno1:D9 -> srv1:SIG');
      expect(prompt).toContain('NEVER invent or change pins');
    });

    it('preserves terminal history across follow-up rounds', () => {
      const ctx = buildTerminalFollowupContext({
        originalTask: 'Fix lint errors and run tests',
        rounds: [
          { command: 'npm run lint', exitCode: 1, output: 'Unused var x', assistantSummary: 'Running lint first' },
          { command: 'npx vitest run', exitCode: 0, output: 'All passed', assistantSummary: 'Verified tests' },
        ],
        latestAssistantReply: 'Tests passed after fixing lint.',
      });
      expect(ctx).toContain('Fix lint errors and run tests');
      expect(ctx).toContain('npm run lint');
      expect(ctx).toContain('npx vitest run');
    });

    it('budgets conversation compaction by token/character limits', () => {
      const longMessages = Array.from({ length: 20 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        text: `Turn ${i}: decided to use GPIO ${i + 2} for sensor ${i}. ` + 'x'.repeat(500),
      }));
      const compacted = compactConversationContext(longMessages, { maxTotalTokens: 1500 });
      expect(compacted.estimatedTokens).toBeLessThanOrEqual(1600);
      expect(compacted.earlierContext).toContain('GPIO');
    });
  });

  describe('6. Harness Unification & Observability', () => {
    it('runs both circuit and pcb turns through AgentRunner with trace correlation', async () => {
      global.fetch = vi.fn().mockImplementation(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          text: 'OK',
          taskId: 't_1',
          durationMs: 50,
          modelUsed: 'models/gemini-2.5-flash',
          downgraded: false,
        }),
      }));

      const circuitTurn = await runAgentTurn({
        surface: 'circuit',
        apiKeys: ['k1'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'sys',
        contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
        sessionId: 'sess_1',
      });

      const pcbTurn = await runAgentTurn({
        surface: 'pcb',
        apiKeys: ['k1'],
        model: 'models/gemini-2.5-flash',
        systemPrompt: 'sys',
        contents: [{ role: 'user', parts: [{ text: 'pcb' }] }],
        sessionId: 'sess_1',
      });

      expect(circuitTurn.trace.turnId).toBeDefined();
      expect(pcbTurn.trace.stage).toBe('pcb_design');
      expect(getAgentEvaluationSnapshot().totalTurns).toBe(2);
      expect(Array.isArray(getRecentAgentTraces())).toBe(true);
    });

    it('verifies both ChatBox.tsx and PCBChatBox.tsx import runAgentTurn from AgentRunner', () => {
      const chatBox = fs.readFileSync(path.resolve(__dirname, '../src/components/ChatBox.tsx'), 'utf8');
      const pcbChatBox = fs.readFileSync(path.resolve(__dirname, '../src/components/PCBChatBox.tsx'), 'utf8');
      expect(chatBox).toContain("from '@/lib/agent/runner'");
      expect(chatBox).toContain('runAgentTurn');
      expect(pcbChatBox).toContain("from '@/lib/agent/runner'");
      expect(pcbChatBox).toContain('runAgentTurn');
    });
  });
});
