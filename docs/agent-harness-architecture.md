# Kaktus Agent Harness Architecture

This document describes the production agent harness implemented on `feat/agent-harness-audit`.

## 1. Request Lifecycle & Gateway (`/api/agent`)

- **Authentication, Rate Limiting & Entitlements**: `POST /api/agent` verifies the Firebase Bearer token, enforces `checkSharedRateLimit`, validates the payload, resolves candidate Gemini API keys (`GEMINI_API_KEY` + Firestore pool), and consumes Pro entitlement (`checkAndConsumeEntitlement`) before starting upstream calls.
- **Deadline & Timeout Budgeting**:
  - Total gateway execution deadline: `48_000 ms` (`TOTAL_EXECUTION_DEADLINE_MS`).
  - Per-attempt timeout cap: `25_000 ms` (`PER_ATTEMPT_TIMEOUT_MS`).
  - Minimum viable attempt budget: `3_000 ms` (`MIN_ATTEMPT_BUDGET_MS`).
  - Before each provider attempt, remaining budget is computed as `deadlineAt - Date.now()`. If `remainingMs < MIN_ATTEMPT_BUDGET_MS`, no new upstream call is started. Each attempt timeout is `Math.min(PER_ATTEMPT_TIMEOUT_MS, remainingMs)` and is linked to `request.signal` so client disconnects abort upstream fetches immediately.
- **Entitlement Rollback**: If all keys/models fail, the deadline expires, or the client aborts before completion, `rollbackEntitlement(callerUid)` restores any decremented Pro quota.
- **Deduplication Note**: Process-local `inFlightTasks` was removed because it is unreliable across serverless instances; client-side `submittingRef` guards prevent duplicate browser submissions.

## 2. SSE Streaming (`src/lib/agent/stream.ts`)

- **Negotiation**: Callers requesting `stream: true` or `Accept: text/event-stream` receive `text/event-stream` backed by Gemini's `:streamGenerateContent?alt=sse` endpoint. Non-streaming JSON callers continue to receive `Response.json(...)`.
- **Typed Event Contract (`AgentStreamEvent`)**:
  - `metadata`: `taskId`, `requestedModel`, `modelUsed`, `downgraded`, `downgradeReason`, `keyDiagnostic`, `trace`
  - `text_delta`: incremental text chunks
  - `function_call`: native `functionCall` invocations
  - `completion`: final text, grounding `sources`, `searchQueries`, token usage, and `functionCalls`
  - `error`: structured error code, message, and HTTP status
- **Chunk & Error Handling**: `createSseParser` buffers partial lines across arbitrary network chunk boundaries and ignores malformed JSON events without crashing the stream.

## 3. Native Gemini Function Calling (`src/lib/agent/functions.ts`, `src/lib/agent/protocol.ts`)

- **Function Declarations (`AGENT_FUNCTION_DECLARATIONS`)**:
  - `emit_tutorial`: structured circuit build/edit tutorial
  - `propose_implementation_plan`: approval-gated multi-subsystem project plan
  - `run_terminal_command`: shell command execution (still gated by `isExplicitTerminalTask` and `hasExplicitTerminalToolRequest`)
  - `navigate_step`: canvas step navigation
- **Validation & Safe Fallback**: `processFunctionCalls` validates every `functionCall` payload through `validateAgentPlan` / `parseProjectPlan` before application. Legacy `<tutorial>`, `<implementation_plan>`, `<cmd>`, and `<nav>` text extraction remains active as a fallback.
- **String-Safe JSON Cleanup**: `stripTrailingCommasOutsideStrings` strips trailing commas only outside JSON string literals, preventing corruption of C++ firmware arrays and braces.

## 4. Model Fallback Transparency

- Gateway responses and `metadata` / `completion` SSE events include `requestedModel`, `modelUsed`, `downgraded`, and `downgradeReason`.
- Complex hardware tasks (`taskComplexity === 'complex'`) never silently downgrade to `*-lite` models unless a lite model was explicitly requested.
- Both `ChatBox.tsx` and `PCBChatBox.tsx` surface an inline fallback notice whenever `downgraded === true`.

## 5. Context Compaction & Electrical/Repair Reliability

- **Budgeted Context & Pinned Project State Ledger (`src/lib/agent/context-compaction.ts`)**: `compactConversationContext` enforces token/character budgets while prioritizing recent turns and engineering-decision lines. `buildPinnedProjectStateLedger` preserves active project/tab, BOM, components, pin assignments, wiring, completed phases, firmware references, risks, and constraints without duplicating active-tab data.
- **Electrical Validation (`src/lib/agent/protocol.ts`)**:
  - Undirected canonical wire keys (`A:B` and `B:A` resolve identically on add/remove).
  - Expanded case-insensitive power-rail recognition (`5V`, `3V3`, `3.3V`, `3V`, `1.8V`, `VIN`, `VCC`, `VBUS`, `VSYS`, `VDD`, `AVCC`, `IOREF`, `VBATT`, `Battery+`, `12V`, `24V`).
  - Footprint bounding-box overlap warnings based on `circuit-diagram.ts` component dimensions.
- **Bounded Pin-Conflict & Firmware Repair (`src/lib/agent/runner.ts`, `src/components/ChatBox.tsx`)**:
  - `attemptPinConflictRepair` runs at most 1 bounded repair turn with full pin/wiring/tab context and revalidates before applying.
  - `buildFirmwareRepairPrompt` grounds compiler repair in actual circuit components, wiring, pin assignments, board/FQBN, and project state.
  - `buildTerminalFollowupContext` preserves original task, executed commands, exit codes, and output across follow-up rounds.

## 6. Shared `AgentRunner` & Trace Correlation (`src/lib/agent/runner.ts`, `src/lib/agent/trace.ts`)

- Both `ChatBox.tsx` (Circuit) and `PCBChatBox.tsx` (PCB) invoke `runAgentTurn`, propagating `sessionId`, `turnId`, `parentTaskId`, `stage`, and `repairAttempt`.
- `trace.ts` records `AgentTraceRecord` entries and computes evaluation metrics (`getAgentEvaluationSnapshot`) without logging raw API keys or credentials.
