'use client';

import { useState, useRef, useCallback, useEffect, useMemo, type ChangeEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { ChatBox, ImplementationPlanCard } from '@/components/ChatBox';
import { ModelSelector } from '@/components/ModelSelector';
import type { TerminalCommandResult, TerminalConnectionStatus, TerminalRef } from '@/components/Terminal';
import type { TutorialData } from '@/components/CircuitCanvas';
import { TerminalSquare, X, Cpu, Cable, Usb, Trash2, RefreshCw, PanelLeftClose, PanelLeftOpen, Home as HomeIcon, Plus, GitMerge } from 'lucide-react';
import { extractProjectPlanResponse } from '@/lib/agent/protocol';
import type { PlanBuildAction, ProjectPlan, ResearchSource } from '@/lib/agent/protocol';
import { buildChatProjectMemory, insertStepsAfter, mergeCircuitSteps } from '@/lib/agent/workspace';
import { useAuth } from '@/components/AuthProvider';
import { getApiPool } from '@/lib/admin';
import { OpenwellMark } from '@/components/brand/Logo';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';
import { IdeIntro } from '@/components/transition/IdeIntro';
import { syncToFirebase, loadFromFirebase } from '@/lib/firebase-sync';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { getTokenLimit, getStoredTokensUsed, getTimeUntilMidnight, checkAndResetDailyTokens } from '@/lib/tokens';
import {
  CHAT_SESSION_REGISTRY_KEY,
  chatSessionKey,
  createChatSessionId,
  LEGACY_CHAT_KEY,
  LEGACY_WORKSPACE_KEY,
  normalizeSessionTitle,
  parseChatSessionRegistry,
  workspaceSessionKey,
  type ChatSessionSummary,
} from '@/lib/session-store';

interface WorkspaceTab {
  id: string;
  name: string;
  data: TutorialData | null;
  currentStep: number;
  kind?: 'circuit' | 'plan';
  plan?: ProjectPlan;
  sources?: ResearchSource[];
  planTargetTabId?: string;
  planApproved?: boolean;
  mergedFrom?: string[];
}

interface WorkspaceState {
  tabs: WorkspaceTab[];
  activeTabId: string;
}

function emptyWorkspace(): WorkspaceState {
  return { tabs: [{ id: 'main', name: 'Main Assembly', data: null, currentStep: 0 }], activeTabId: 'main' };
}

function parseWorkspaceSnapshot(value: string | null): WorkspaceState | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as WorkspaceState).tabs)) return null;
    const snapshot = parsed as WorkspaceState;
    if (!snapshot.tabs.length || !snapshot.tabs.every(tab => tab && typeof tab.id === 'string' && typeof tab.name === 'string')) return null;
    const activeTabId = snapshot.tabs.some(tab => tab.id === snapshot.activeTabId) ? snapshot.activeTabId : snapshot.tabs[0].id;
    return { tabs: snapshot.tabs, activeTabId };
  } catch {
    return null;
  }
}

function mergeWorkspaceTabIntoPrevious(state: WorkspaceState, sourceTabId: string): WorkspaceState {
  const sourceIndex = state.tabs.findIndex(tab => tab.id === sourceTabId && tab.kind !== 'plan');
  if (sourceIndex < 0 || sourceTabId === 'main') return state;
  const sourceTab = state.tabs[sourceIndex];
  if (!sourceTab.data) return state;

  const previousCircuitTab = state.tabs.slice(0, sourceIndex).reverse().find(tab => tab.kind !== 'plan');
  const fallbackTab = state.tabs.find(tab => tab.id === 'main' && tab.id !== sourceTabId);
  const targetTab = previousCircuitTab || fallbackTab;
  if (!targetTab || targetTab.id === sourceTabId) return state;

  const mergedSteps = mergeCircuitSteps(targetTab.data?.steps || [], sourceTab.data.steps || []);
  const sourceStepIndex = mergedSteps.sourceStepIndices[sourceTab.currentStep] ?? Math.max(0, mergedSteps.steps.length - 1);
  const sourceLineage = [...(sourceTab.mergedFrom || []), sourceTab.name];
  const mergedTab: WorkspaceTab = {
    ...targetTab,
    data: {
      project_name: targetTab.data?.project_name || sourceTab.data.project_name || targetTab.name,
      description: [targetTab.data?.description, sourceTab.data.description]
        .filter((value, index, values): value is string => Boolean(value) && values.indexOf(value) === index)
        .join('\n\n'),
      blueprint_svg: targetTab.data?.blueprint_svg || sourceTab.data.blueprint_svg,
      steps: mergedSteps.steps,
    },
    currentStep: Math.min(sourceStepIndex, Math.max(0, mergedSteps.steps.length - 1)),
    mergedFrom: Array.from(new Set([...(targetTab.mergedFrom || []), ...sourceLineage])),
  };
  const tabs = state.tabs
    .filter(tab => tab.id !== sourceTabId)
    .map(tab => tab.id === targetTab.id ? mergedTab : tab);

  return { ...state, tabs, activeTabId: targetTab.id };
}

const Terminal = dynamic(() => import('@/components/Terminal').then((mod) => mod.Terminal), { ssr: false });
const CircuitCanvas = dynamic(() => import('@/components/CircuitCanvas').then((mod) => mod.CircuitCanvas), { ssr: false });
const FlashPanel = dynamic(() => import('@/components/FlashPanel').then((mod) => mod.FlashPanel), { ssr: false });
const UsbAutoDetect = dynamic(() => import('@/components/UsbAutoDetect').then((mod) => mod.UsbAutoDetect), { ssr: false });

export default function Home() {
  const router = useRouter();
  const { user, loading: authLoading, plan, planExpiresAt, role, testQuotaMode } = useAuth();
  const tokenLimit = getTokenLimit(plan, planExpiresAt, role, testQuotaMode);
  const [apiKeys, setApiKeys] = useState<string[]>(['server_managed']);
  const [selectedModel, setSelectedModel] = useState('models/gemini-2.5-flash-lite');
  const [availableModels, setAvailableModels] = useState<Array<{ name: string; displayName?: string }>>([]);
  
  const [workspace, setWorkspace] = useState<WorkspaceState>(emptyWorkspace);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSaved, setLastSaved] = useState<string>('');
  const [totalTokens, setTotalTokens] = useState(0);
  const [resetCountdown, setResetCountdown] = useState('12:00 AM');
  const [isQuotaModalDismissed, setIsQuotaModalDismissed] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const syncTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [userRole, setUserRole] = useState<string>('USER');

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?redirect=/ide');
    } else if (user) {
      setUserRole('USER');
      user.getIdTokenResult(true).then(result => {
        if (result.claims?.role) {
          setUserRole(result.claims.role as string);
        }
      }).catch(console.error);
    }
  }, [user, authLoading, router]);

  // Reset modal dismissal when day rolls over and tokens drop below limit
  useEffect(() => {
    if (totalTokens < tokenLimit && isQuotaModalDismissed) {
      setIsQuotaModalDismissed(false);
    }
  }, [totalTokens, tokenLimit, isQuotaModalDismissed]);

  useEffect(() => {
    const updateTokens = () => {
      try {
        const uid = user?.uid || (typeof window !== 'undefined' ? (localStorage.getItem('kaktus_user_uid') || localStorage.getItem('kaktus_user_email')) : null);
        const { formatted } = getTimeUntilMidnight();
        setResetCountdown(formatted);

        checkAndResetDailyTokens(uid);
        const total = getStoredTokensUsed(uid);
        setTotalTokens(total);
      } catch (e) {
        console.error(e);
      }
    };
    updateTokens();
    const interval = setInterval(updateTokens, 1000);
    const onUsageUpdated = () => updateTokens();
    const onQuotaExceeded = () => {
      updateTokens();
      setIsUpgradeModalOpen(true);
    };
    window.addEventListener('geminiUsageUpdated', onUsageUpdated);
    window.addEventListener('geminiQuotaExceeded', onQuotaExceeded);
    
    return () => {
      clearInterval(interval);
      window.removeEventListener('geminiUsageUpdated', onUsageUpdated);
      window.removeEventListener('geminiQuotaExceeded', onQuotaExceeded);
    };
  }, [user?.uid]);

  // Auto-save to Firebase with debounce (3 seconds after last change)
  const triggerAutoSave = useCallback(() => {
    if (!user?.uid || !workspaceReady) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      setIsSyncing(true);
      try {
        const registry = JSON.parse(localStorage.getItem(CHAT_SESSION_REGISTRY_KEY(user.uid)) || 'null');
        const workspaces: any = {};
        const chats: any = {};
        if (registry && registry.sessions) {
          registry.sessions.forEach((s: any) => {
            const ws = localStorage.getItem(workspaceSessionKey(s.id, user.uid));
            const chat = localStorage.getItem(chatSessionKey(s.id, user.uid))
              || localStorage.getItem(chatSessionKey(s.id, 'local'));
            if (ws) workspaces[s.id] = JSON.parse(ws);
            if (chat) chats[s.id] = JSON.parse(chat);
          });
        }
        await syncToFirebase(user, registry, workspaces, chats);
        setLastSaved(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      } catch { /* silent fail */ }
      finally { setIsSyncing(false); }
    }, 3000);
  }, [user, workspaceReady]);
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [pendingPlanAction, setPendingPlanAction] = useState<PlanBuildAction | null>(null);
  const [planImportStatus, setPlanImportStatus] = useState('');
  const planFileInputRef = useRef<HTMLInputElement>(null);

  const handleOpenImplementationPlan = useCallback((plan: ProjectPlan, sources: ResearchSource[], tabId: string, requestedTargetTabId: string, focus = true) => {
    setWorkspace(prev => {
      const existing = prev.tabs.find(tab => tab.id === tabId);
      const targetTabId = prev.tabs.some(tab => tab.id === requestedTargetTabId && tab.kind !== 'plan')
        ? requestedTargetTabId
        : existing?.planTargetTabId || prev.tabs.find(tab => tab.id === 'main')?.id || 'main';
      const planTab: WorkspaceTab = {
        id: tabId,
        name: 'Implementation Plan',
        data: null,
        currentStep: 0,
        kind: 'plan',
        plan,
        sources,
        planTargetTabId: targetTabId,
        planApproved: existing?.planApproved || false,
      };
      const tabs = existing
        ? prev.tabs.map(tab => tab.id === tabId ? planTab : tab)
        : [...prev.tabs, planTab];
      return { tabs, activeTabId: focus ? tabId : prev.activeTabId };
    });
  }, []);

  const handlePlanActionConsumed = useCallback(() => setPendingPlanAction(null), []);

  useEffect(() => {
    if (authLoading) return;
    const init = async () => {
      if (user) await loadFromFirebase(user);
      let nextSessionId = '';
      let nextSessions: ChatSessionSummary[] = [];
      try {
        const rawRegistry = localStorage.getItem(CHAT_SESSION_REGISTRY_KEY(user?.uid));
        const registry = rawRegistry ? parseChatSessionRegistry(JSON.parse(rawRegistry)) : null;
        if (registry) {
          nextSessionId = registry.activeId;
          nextSessions = [...registry.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
        } else {
          nextSessionId = createChatSessionId();
          nextSessions = [{ id: nextSessionId, title: 'New chat', updatedAt: Date.now() }];
        }

        const restored = parseWorkspaceSnapshot(localStorage.getItem(workspaceSessionKey(nextSessionId, user?.uid)));
        setWorkspace(restored || emptyWorkspace());
        setSessions(nextSessions);
        setSessionId(nextSessionId);
        localStorage.setItem(CHAT_SESSION_REGISTRY_KEY(user?.uid), JSON.stringify({ version: 1, activeId: nextSessionId, sessions: nextSessions }));
      } catch { /* Ignore an unreadable workspace snapshot. */ }
      if (!nextSessionId) {
        nextSessionId = createChatSessionId();
        nextSessions = [{ id: nextSessionId, title: 'New chat', updatedAt: Date.now() }];
        setWorkspace(emptyWorkspace());
        setSessions(nextSessions);
        setSessionId(nextSessionId);
      }
      setWorkspaceReady(true);
    };
    init();
  }, [user?.uid, authLoading]);

  useEffect(() => {
    if (!workspaceReady || !sessionId) return;
    try { localStorage.setItem(workspaceSessionKey(sessionId, user?.uid), JSON.stringify(workspace)); } catch { /* Keep the active workspace usable if storage is full. */ }
    triggerAutoSave();
  }, [workspace, workspaceReady, sessionId]);

  useEffect(() => {
    if (!workspaceReady || !sessionId || !sessions.length) return;
    try {
      localStorage.setItem(CHAT_SESSION_REGISTRY_KEY(user?.uid), JSON.stringify({ version: 1, activeId: sessionId, sessions }));
    } catch { /* Keep saved sessions available in memory if storage is full. */ }
    triggerAutoSave();
  }, [sessions, sessionId, workspaceReady]);

  const startNewChat = useCallback(() => {
    if (!workspaceReady) return;
    const id = createChatSessionId();
    setSessions(previous => [{ id, title: 'New chat', updatedAt: Date.now() }, ...previous]);
    setSessionId(id);
    setWorkspace(emptyWorkspace());
    setPendingPlanAction(null);
  }, [workspaceReady]);

  const selectChatSession = useCallback((id: string) => {
    if (id === sessionId) return;
    const selected = sessions.find(session => session.id === id);
    if (!selected) return;
    const restored = parseWorkspaceSnapshot(localStorage.getItem(workspaceSessionKey(id, user?.uid)));
    setSessions(previous => previous.map(session => session.id === id ? { ...session, updatedAt: Date.now() } : session).sort((a, b) => b.updatedAt - a.updatedAt));
    setSessionId(id);
    setWorkspace(restored || emptyWorkspace());
    setPendingPlanAction(null);
  }, [sessionId, sessions]);

  const updateSessionActivity = useCallback((title?: string) => {
    setSessions(previous => previous.map(session => session.id === sessionId
      ? { ...session, title: title && session.title === 'New chat' ? normalizeSessionTitle(title) : session.title, updatedAt: Date.now() }
      : session).sort((a, b) => b.updatedAt - a.updatedAt));
  }, [sessionId]);

  const deleteChatSession = useCallback((id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    
    // First, clear from local storage
    try {
      localStorage.removeItem(chatSessionKey(id, user?.uid));
      localStorage.removeItem(workspaceSessionKey(id, user?.uid));
    } catch {}

    setSessions(previous => {
      const updated = previous.filter(s => s.id !== id);
      if (updated.length === 0) {
        const newId = createChatSessionId();
        setSessionId(newId);
        setWorkspace(emptyWorkspace());
        return [{ id: newId, title: 'New chat', updatedAt: Date.now() }];
      }
      
      if (id === sessionId) {
        setSessionId(updated[0].id);
        const restored = parseWorkspaceSnapshot(localStorage.getItem(workspaceSessionKey(updated[0].id, user?.uid)));
        setWorkspace(restored || emptyWorkspace());
        setPendingPlanAction(null);
      }
      return updated;
    });
  }, [sessionId]);
  
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [hasOpenedTerminal, setHasOpenedTerminal] = useState(false);
  const [terminalStatus, setTerminalStatus] = useState<TerminalConnectionStatus>('connecting');
  const [isFlashOpen, setIsFlashOpen] = useState(false);
  const [connectedDeviceName, setConnectedDeviceName] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [bridgeSetupRunning, setBridgeSetupRunning] = useState(false);
  const terminalRef = useRef<TerminalRef>(null);

  const [sidebarWidth, setSidebarWidth] = useState(360);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const isDraggingSidebar = useRef(false);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingSidebar.current) return;
      const newWidth = Math.max(240, Math.min(e.clientX, window.innerWidth * 0.7));
      setSidebarWidth(newWidth);
    };
    const handlePointerUp = () => {
      if (isDraggingSidebar.current) {
        isDraggingSidebar.current = false;
        document.body.style.cursor = 'default';
      }
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);
  
    useEffect(() => {
      const localKeys: string[] = [];
      try {
        const stored = localStorage.getItem('gemini_api_keys');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            parsed.forEach((k: string) => {
              if (typeof k === 'string' && k.trim() && !localKeys.includes(k.trim())) localKeys.push(k.trim());
            });
          }
        }
        const oldKey = localStorage.getItem('gemini_api_key');
        if (oldKey && typeof oldKey === 'string' && oldKey.trim() && !localKeys.includes(oldKey.trim())) {
          localKeys.push(oldKey.trim());
        }
      } catch {}

      getApiPool().then(pool => {
        if (pool && pool.length > 0) {
          try {
            localStorage.setItem('kaktus_api_pool_meta', JSON.stringify(
              pool.map(p => ({ key: p.key, label: p.label || '' }))
            ));
          } catch {}
        }
        const poolKeys = (pool && pool.length > 0) ? pool.map(p => p.key) : ['server_managed'];
        const merged = Array.from(new Set([...localKeys, ...poolKeys])).filter(Boolean);
        setApiKeys(merged.length > 0 ? merged : ['server_managed']);
      }).catch(() => {
        setApiKeys(localKeys.length > 0 ? localKeys : ['server_managed']);
      });
    }, []);
  

  const handleExecuteCommand = async (cmd: string): Promise<TerminalCommandResult> => {
    setHasOpenedTerminal(true);
    setIsTerminalOpen(true);
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const terminal = terminalRef.current;
      if (terminal) return terminal.runCommand(cmd);
      await new Promise(resolve => window.setTimeout(resolve, 50));
    }
    throw new Error('The terminal could not open. Close and reopen it, then retry the task.');
  };

  useEffect(() => {
    if (!isTerminalOpen) terminalRef.current?.blur();
  }, [isTerminalOpen]);

  const handleRequestBridgeSetup = useCallback(() => {
    if (bridgeSetupRunning) return;
    const terminal = terminalRef.current;
    if (!terminal) {
      // Terminal not available — can't auto-run
      return;
    }
    setBridgeSetupRunning(true);
    terminal.sendCommand('npm run hardware:bridge\r');
  }, [bridgeSetupRunning]);

  const handleCircuitUpdate = useCallback((data: TutorialData, requestedTabId?: string) => {
    setWorkspace(prev => {
      const { tabs } = prev;
      let activeTabId = requestedTabId || prev.activeTabId;
      let action = data.action;
      
      // MERGE TAB logic: Git-style merge (replace main with branch)
      if (action === 'MERGE_TAB') {
        return mergeWorkspaceTabIntoPrevious(prev, activeTabId);
      }
      
      // NEW_TAB logic: Create fresh independent tab for a sub-system
      if (action === 'NEW_TAB') {
        const steps = data.steps || [];
        const hasContent = steps.some((s: any) => 
          (s.add_components && s.add_components.length > 0) || 
          (s.add_wiring && s.add_wiring.length > 0) ||
          s.code
        );
        const targetName = (data.target_tab || data.project_name || '').trim();
        const existingTargetIndex = targetName
          ? tabs.findIndex(tab => tab.kind !== 'plan' && tab.name.trim().toLowerCase() === targetName.toLowerCase())
          : -1;
        
        // GUARD: If AI sent empty NEW_TAB (no components/wires), fall through to UPDATE_CURRENT
        if (steps.length === 0 || !hasContent) {
          // Don't create empty tabs — treat as UPDATE_CURRENT on active tab
          action = 'UPDATE_CURRENT';
        } else if (existingTargetIndex >= 0) {
          activeTabId = tabs[existingTargetIndex].id;
          action = 'UPDATE_CURRENT';
        } else {
          const newTabData = {
            project_name: data.project_name || 'New Module',
            description: data.description || '',
            blueprint_svg: data.blueprint_svg,
            steps
          };
          
          const newId = 'tab_' + Date.now();
          return {
            ...prev,
            tabs: [...tabs, { 
              id: newId, 
              name: data.target_tab || data.project_name || 'New Module', 
              data: newTabData, 
              currentStep: 0
            }],
            activeTabId: newId
          };
        }
      }
      
      // Find target tab (by explicit target_tab name, or default to active)
      let targetIndex = activeTabId ? tabs.findIndex(t => t.id === activeTabId && t.kind !== 'plan') : 0;
      if (data.target_tab) {
        const foundIndex = tabs.findIndex(t => t.kind !== 'plan' && t.name.trim().toLowerCase() === data.target_tab?.trim().toLowerCase());
        if (foundIndex >= 0) targetIndex = foundIndex;
      }
      
      const targetTab = tabs[targetIndex];
      if (!targetTab || targetTab.kind === 'plan') return prev;
      
      // If it's a completely new project wipe
      if (action === 'NEW_PROJECT' || (data.project_name && targetTab.data?.project_name && data.project_name !== targetTab.data.project_name && data.project_name !== 'SAME_PROJECT' && !action)) {
        const updatedTabs = [...tabs];
        updatedTabs[targetIndex] = { ...targetTab, data, currentStep: 0, name: data.project_name || targetTab.name };
        return { ...prev, tabs: updatedTabs, activeTabId: targetTab.id };
      }
      
      // Incremental Update (UPDATE_CURRENT)
      if (!targetTab.data) {
        const updatedTabs = [...tabs];
        updatedTabs[targetIndex] = { ...targetTab, data, currentStep: 0, name: data.project_name || targetTab.name };
        return { ...prev, tabs: updatedTabs, activeTabId: targetTab.id };
      }
      
      const { steps: newSteps, firstInsertedIndex } = insertStepsAfter(targetTab.data.steps, data.steps);

      const mergedData = {
        ...targetTab.data,
        blueprint_svg: data.blueprint_svg || targetTab.data.blueprint_svg,
        steps: newSteps,
      };
      
      const updatedTabs = [...tabs];
      updatedTabs[targetIndex] = { ...targetTab, data: mergedData, currentStep: firstInsertedIndex };
      return { ...prev, tabs: updatedTabs, activeTabId: targetTab.id };
    });
  }, []);

  const handleApplyFirmwareRepair = useCallback((repair: {
    targetTabId?: string;
    targetTabName: string;
    stepInstruction: string;
    phase?: string;
    expectedCode: string;
    repairedCode: string;
  }) => {
    const normalizeCode = (source: string) => source.replace(/\r\n?/g, '\n').trim();
    setWorkspace(previous => {
      let targetIndex = previous.tabs.findIndex(tab => tab.kind !== 'plan'
        && tab.name.trim().toLowerCase() === repair.targetTabName.trim().toLowerCase());
      if (targetIndex < 0 && repair.targetTabId) {
        targetIndex = previous.tabs.findIndex(tab => tab.kind !== 'plan' && tab.id === repair.targetTabId);
      }
      if (targetIndex < 0) return previous;
      const target = previous.tabs[targetIndex];
      if (!target.data) return previous;

      const stepIndex = target.data.steps.findIndex(step => step.instruction === repair.stepInstruction
        && (!repair.phase || step.phase === repair.phase)
        && normalizeCode(step.code || '') === normalizeCode(repair.expectedCode));
      if (stepIndex < 0) return previous;

      const steps = [...target.data.steps];
      steps[stepIndex] = { ...steps[stepIndex], code: repair.repairedCode };
      const tabs = [...previous.tabs];
      tabs[targetIndex] = { ...target, data: { ...target.data, steps } };
      return { ...previous, tabs };
    });
  }, []);

  const handleStepChange = useCallback((step: number) => {
    setWorkspace(prev => {
      const tabs = [...prev.tabs];
      const idx = tabs.findIndex(t => t.id === prev.activeTabId);
      if (idx >= 0) {
        tabs[idx] = { ...tabs[idx], currentStep: step };
      }
      return { ...prev, tabs };
    });
  }, []);

  const activeTab = workspace.tabs.find(t => t.id === workspace.activeTabId) || workspace.tabs[0];
  const activeCircuitTab = activeTab.kind === 'plan'
    ? workspace.tabs.find(tab => tab.id === activeTab.planTargetTabId && tab.kind !== 'plan') || workspace.tabs.find(tab => tab.id === 'main') || workspace.tabs[0]
    : activeTab;
  const circuitData = activeCircuitTab.data;
  const currentStep = activeCircuitTab.currentStep;
  const totalSteps = circuitData?.steps?.length || 0;

  const handlePlanFileImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const extracted = extractProjectPlanResponse(await file.text());
      if (!extracted.plan) throw new Error('No valid implementation plan was found in that file.');
      handleOpenImplementationPlan(extracted.plan, [], 'implementation-plan', activeCircuitTab.id);
      setPlanImportStatus(`Imported ${file.name}`);
    } catch (error) {
      setPlanImportStatus(error instanceof Error ? error.message : 'Could not import this implementation plan.');
    } finally {
      event.target.value = '';
    }
  };

  // Compute stats for info panel
  const stats = circuitData ? (() => {
    let comps = 0, wires = 0;
    circuitData.steps.forEach(s => {
      comps += s.add_components?.length || 0;
      wires += s.add_wiring?.length || 0;
    });
    return { comps, wires };
  })() : null;

  // Compute all tabs summary with FULL component/wire detail for AI context
  const allTabs = useMemo(() => {
    return workspace.tabs.filter(t => t.kind !== 'plan').map(t => {
      const componentMap = new Map<string, { id: string; type: string; x?: number; y?: number }>();
      const wireMap = new Map<string, { from: string; to: string; color?: string; net?: string; stepIndex: number }>();
      const wireKey = (from: string, to: string) => [from.toLowerCase(), to.toLowerCase()].sort().join('|');
      for (const [stepIndex, step] of (t.data?.steps || []).entries()) {
        for (const id of step.remove_components || []) {
          componentMap.delete(id);
          for (const [key, wire] of wireMap) {
            if (wire.from.startsWith(`${id}:`) || wire.to.startsWith(`${id}:`)) wireMap.delete(key);
          }
        }
        for (const removal of step.remove_wiring || []) {
          for (const [key, wire] of wireMap) {
            const remove = typeof removal === 'string'
              ? wire.from === removal || wire.to === removal
              : wireKey(wire.from, wire.to) === wireKey(removal.from, removal.to);
            if (remove) wireMap.delete(key);
          }
        }
        for (const component of step.add_components || []) {
          componentMap.set(component.id, { id: component.id, type: component.type, x: component.x, y: component.y });
        }
        for (const wire of step.add_wiring || []) {
          wireMap.set(wireKey(wire.from, wire.to), { from: wire.from, to: wire.to, color: wire.color, net: wire.net, stepIndex });
        }
      }
      const components = Array.from(componentMap.values());
      const wires = Array.from(wireMap.values());
      const pinLinks = new Map<string, Set<string>>();
      wires.forEach(wire => {
        for (const [endpoint, peer] of [[wire.from, wire.to], [wire.to, wire.from]]) {
          if (typeof endpoint !== 'string' || typeof peer !== 'string' || !endpoint.includes(':')) continue;
          const links = pinLinks.get(endpoint) || new Set<string>();
          links.add(peer);
          pinLinks.set(endpoint, links);
        }
      });
      return {
        name: t.name,
        isActive: t.id === activeCircuitTab.id,
        mergedFrom: t.mergedFrom || [],
        componentCount: components.length,
        wireCount: wires.length,
        stepCount: t.data?.steps?.length || 0,
        components,
        wires,
        pinAssignments: Array.from(pinLinks, ([pin, peers]) => `${pin} -> ${Array.from(peers).join(', ')}`),
        stepOutline: (() => {
          const outline = t.data?.steps?.map((step: any) => `${step.phase || 'Build'}: ${step.instruction}`) || [];
          const recentOutline = outline.length > 10
            ? [outline[0], `${outline.length - 9} earlier steps summarized`, ...outline.slice(-8)]
            : outline;
          return recentOutline.map((step: string) => step.length > 180 ? `${step.slice(0, 179).trimEnd()}…` : step);
        })()
      };
    });
  }, [workspace.tabs, activeCircuitTab.id]);

  const projectMemory = useMemo(() => buildChatProjectMemory(allTabs), [allTabs]);

  if (!authLoading && !user) return null;

  return (
    <div className="ow-ide min-h-screen h-screen bg-canvas text-ink flex flex-col font-sans overflow-hidden">
      <IdeIntro />
      {/* Top bar */}
      <motion.header
        initial={{ y: -12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5, delay: 0.15 }}
        className="relative h-12 flex items-center justify-between gap-3 px-2.5 bg-canvas-2 border-b border-line flex-shrink-0 select-none"
      >
        {/* Left: brand + panel toggles */}
        <div className="flex items-center h-full gap-2">
          <Link href="/" title="Back to the Openwell Labs home page" className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-accent-soft transition-colors">
            <OpenwellMark className="w-6 text-ink transition-transform duration-500 group-hover:rotate-90" />
            <span className="hidden md:flex flex-col leading-none">
              <span className="font-tech text-[12px] font-semibold tracking-[0.2em]">OPENWELL</span>
              <span className="font-tech text-[7.5px] tracking-[0.55em] text-muted mt-0.5">WORKSPACE</span>
            </span>
          </Link>

          <span className="mx-1 h-5 w-px bg-line" />

          <nav className="flex items-center gap-1 rounded-full border border-line bg-surface/60 p-0.5 text-[12px] font-tech">
            <button
              onClick={() => setIsSidebarOpen(prev => !prev)}
              className={`h-7 px-3 flex items-center gap-1.5 rounded-full transition-colors cursor-pointer ${isSidebarOpen ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}
              title={isSidebarOpen ? 'Hide the chat panel' : 'Show the chat panel'}
              aria-label="Toggle chat panel"
            >
              {isSidebarOpen ? <PanelLeftClose size={13} /> : <PanelLeftOpen size={13} />}
              <span className="hidden sm:inline">Chat</span>
            </button>
            <button
              onClick={() => {
                const open = !isTerminalOpen;
                if (open) setHasOpenedTerminal(true);
                setIsTerminalOpen(open);
                if (open) setIsFlashOpen(false);
              }}
              className={`h-7 px-3 flex items-center gap-1.5 rounded-full transition-colors cursor-pointer ${isTerminalOpen ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}
              title="Open the local terminal"
            >
              <TerminalSquare size={13} />
              <span className="hidden sm:inline">Terminal</span>
            </button>
            <button
              onClick={async () => {
                if (isFlashOpen) {
                  setIsFlashOpen(false);
                  return;
                }
                // If no device authorized yet, open browser serial picker
                if (!connectedDeviceName && 'serial' in navigator) {
                  const { requestSerialDevice } = await import('@/components/UsbAutoDetect');
                  const device = await requestSerialDevice();
                  if (device) {
                    setConnectedDeviceName(device.board?.name || device.usbLabel || 'USB Device');
                  }
                }
                setIsFlashOpen(true);
                setIsTerminalOpen(false);
              }}
              className={`h-7 px-3 flex items-center gap-1.5 rounded-full transition-colors cursor-pointer ${isFlashOpen ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}
              title="Connect a microcontroller and open the hardware console"
            >
              <Usb size={13} />
              <span className="hidden sm:inline max-w-[120px] truncate">{connectedDeviceName || 'Connect'}</span>
              {connectedDeviceName && <span className="hidden sm:flex h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />}
            </button>
          </nav>
        </div>

        {/* Centre: project + stats */}
        <div className="absolute left-1/2 -translate-x-1/2 hidden md:flex items-center gap-3">
          <span className="font-tech text-[13px] tracking-wide text-ink max-w-[260px] truncate">
            {circuitData?.project_name || activeCircuitTab.name}
          </span>
          {stats ? (
            <div className="flex items-center gap-2 rounded-full border border-line bg-surface/60 px-2.5 py-1 font-mono text-[10.5px] text-muted">
              <span className="flex items-center gap-1" title="Components"><Cpu size={11} className="text-accent" /> {stats.comps}</span>
              <span className="w-px h-3 bg-line-2"></span>
              <span className="flex items-center gap-1" title="Connections"><Cable size={11} className="text-accent" /> {stats.wires}</span>
              {totalSteps > 0 && (<><span className="w-px h-3 bg-line-2"></span><span title="Build step">step {currentStep + 1}/{totalSteps}</span></>)}
            </div>
          ) : (
            <span className="rounded-full border border-line px-2.5 py-1 font-mono text-[10.5px] text-faint">empty board</span>
          )}
        </div>

        {/* Right: theme, session */}
        <div className="flex items-center h-full gap-2">
          <ThemeSwitcher compact />
          {(userRole === 'ADMIN' || userRole === 'SUPER_ADMIN') && (
            <Link href="/admin" className="hidden md:flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent transition-colors" title="Admin Panel">
              Admin
            </Link>
          )}
          {user && (
            <details className="group relative">
              <summary className="flex items-center gap-2 rounded-full border border-line bg-surface/60 py-1 pl-1 pr-3 cursor-pointer list-none hover:border-line-2 transition-colors [&::-webkit-details-marker]:hidden" title="Account and plan">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-accent-ink text-[11px] font-semibold">
                  {(user.displayName || user.email || 'U')[0].toUpperCase()}
                </span>
                <span className="hidden sm:flex flex-col leading-none">
                  <span className="max-w-[120px] truncate text-[11px] text-ink">{user.displayName || user.email?.split('@')[0] || 'User'}</span>
                  <span className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-faint">{isSyncing ? 'saving…' : plan === 'free' ? 'free plan' : `${plan} plan`}</span>
                </span>
              </summary>
              <div className="absolute right-0 top-[calc(100%+8px)] z-[100] w-64 rounded-2xl border border-line bg-surface p-3 shadow-2xl">
                <div className="border-b border-line pb-3">
                  <p className="truncate text-xs font-medium text-ink">{user.displayName || user.email?.split('@')[0] || 'User'}</p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-faint">{user.email}</p>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="ow-label text-faint">Current plan</p>
                    <p className="mt-1 text-xs font-semibold capitalize text-ink">{plan} Pack</p>
                  </div>
                  <span className="font-mono text-[10px] text-muted">{lastSaved ? `saved ${lastSaved}` : 'synced'}</span>
                </div>
                <div className="flex gap-2 border-t border-line pt-3">
                  <Link href="/profile" className="flex-1 rounded-full border border-line px-2 py-1.5 text-center text-[11px] text-muted transition-colors hover:border-line-2 hover:text-ink">
                    My profile
                  </Link>
                  <button
                    type="button"
                    onClick={() => { router.push('/'); setTimeout(() => signOut(auth), 100); }}
                    className="flex-1 rounded-full bg-ink px-2 py-1.5 text-[11px] font-medium text-canvas transition-opacity hover:opacity-85 cursor-pointer"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            </details>
          )}
          <Link href="/" title="Home" className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink transition-colors">
            <HomeIcon size={15} />
          </Link>
        </div>
      </motion.header>

      {/* Main Workspace */}
      <main className="flex-1 flex overflow-hidden relative">

        {/* Left: Chat Pane */}
        <AnimatePresence initial={false}>
        {isSidebarOpen && (
          <motion.div
            key="chat-pane"
            initial={{ x: -40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -40, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }}
            className="flex-shrink-0 bg-[var(--ide-panel)] flex flex-col relative z-10 border-r border-line"
            style={{ width: `${sidebarWidth}px`, maxWidth: '85vw' }}
          >
            {/* Drag Handle (Touch & Mouse) */}
            <div
              className="group absolute -right-1 top-0 bottom-0 w-2 cursor-col-resize z-50 touch-none"
              onPointerDown={(e) => {
                isDraggingSidebar.current = true;
                document.body.style.cursor = 'col-resize';
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
              }}
            >
              <span className="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[var(--accent)]" />
              <span className="absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--line-2)] opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <div className="flex-1 overflow-hidden">
              {workspaceReady && sessionId && <ChatBox
                key={sessionId}
                apiKeys={apiKeys}
                model={selectedModel}
                availableModels={availableModels}
                onModelChange={setSelectedModel}
                onExecuteCommand={handleExecuteCommand}
                onUpdateCircuit={handleCircuitUpdate}
                onApplyFirmwareRepair={handleApplyFirmwareRepair}
                onStepChange={handleStepChange}
                currentStep={currentStep}
                totalSteps={circuitData?.steps?.length || 0}
                circuitData={circuitData}
                allTabs={allTabs}
                projectMemory={projectMemory}
                activeTabId={activeCircuitTab.id}
                targetWorkspaceTabId={activeTab.kind === 'plan' ? activeTab.planTargetTabId || 'main' : activeTab.id}
                sessionId={sessionId}
                sessionTitle={sessions.find(session => session.id === sessionId)?.title || 'New chat'}
                sessions={sessions}
                onNewChat={startNewChat}
                onSelectSession={selectChatSession}
                onUpdateSessionTitle={updateSessionActivity}
                onDeleteSession={deleteChatSession}
                onOpenImplementationPlan={handleOpenImplementationPlan}
                pendingPlanAction={pendingPlanAction}
                onPlanActionConsumed={handlePlanActionConsumed}
                onQuotaReached={() => {}}
                isQuotaReached={false}
                onMessagesChange={triggerAutoSave}
                modelSelectorNode={<ModelSelector apiKey={apiKeys[0] || ''} selectedModel={selectedModel} onModelChange={setSelectedModel} onAvailableModelsChange={setAvailableModels} onUpgradeClick={() => {}} variant="minimal" />}
              />}
            </div>
          </motion.div>
        )}
        </AnimatePresence>

        {/* Center: Circuit Canvas & Tabs */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.25 }}
          className="flex-1 flex flex-col relative bg-[var(--ide-bg)] overflow-hidden"
        >
          {/* Tab Bar */}
          <div className="h-10 bg-[var(--ide-panel)] border-b border-line flex items-center justify-between gap-2 px-2 overflow-x-auto select-none relative flex-shrink-0 touch-pan-x scrollbar-none">
            <div className="flex items-center gap-1">
              {workspace.tabs.map(tab => {
                const isActiveTab = workspace.activeTabId === tab.id;
                return (
                  <div
                    key={tab.id}
                    onClick={() => setWorkspace(s => ({ ...s, activeTabId: tab.id }))}
                    className={`group relative flex h-7 items-center gap-2 rounded-full px-3.5 cursor-pointer text-[12px] font-tech tracking-wide transition-colors select-none whitespace-nowrap ${
                      isActiveTab
                        ? 'bg-surface text-ink border border-line-2'
                        : 'text-muted border border-transparent hover:text-ink hover:bg-surface/60'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isActiveTab ? 'bg-accent' : 'bg-line-2'}`} style={isActiveTab ? { boxShadow: '0 0 8px var(--glow)' } : undefined} />
                    {tab.name}

                    {/* Merge the branch into the previous circuit tab while preserving both histories. */}
                    {isActiveTab && tab.id !== 'main' && tab.kind !== 'plan' && tab.data && (
                      <button
                        title="Merge into the previous circuit tab"
                        onClick={(e) => {
                          e.stopPropagation();
                          setWorkspace(prev => mergeWorkspaceTabIntoPrevious(prev, tab.id));
                        }}
                        className="ml-1 flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] text-accent hover:bg-accent hover:text-accent-ink transition-colors cursor-pointer"
                      >
                        <GitMerge size={10} /> Merge
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Add Tab Button */}
              <button
                onClick={() => {
                  const newId = `sub-${Date.now()}`;
                  setWorkspace(prev => ({
                    tabs: [...prev.tabs, { id: newId, name: `Module ${prev.tabs.length}`, data: null, currentStep: 0 }],
                    activeTabId: newId
                  }));
                }}
                className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-accent transition-colors cursor-pointer"
                title="New module tab"
              >
                <Plus size={14} />
              </button>
            </div>
            <span className="hidden lg:block ow-label text-faint pr-2">Main canvas</span>
          </div>

          <div className="flex-1 relative overflow-hidden">
            {activeTab.kind === 'plan' && activeTab.plan ? (
              <div className="h-full overflow-y-auto p-5 md:p-8">
                <div className="mx-auto w-full max-w-4xl">
                  <ImplementationPlanCard
                    plan={activeTab.plan}
                    sources={activeTab.sources || []}
                    approved={activeTab.planApproved}
                    canApprove={apiKeys.length > 0 && !!selectedModel}
                    onApprove={(startApproach, phaseIndex) => {
                      setWorkspace(prev => ({
                        ...prev,
                        tabs: prev.tabs.map(tab => tab.id === activeTab.id ? { ...tab, planApproved: true } : tab),
                      }));
                      setPendingPlanAction({
                        id: `plan-action-${Date.now()}`,
                        plan: activeTab.plan!,
                        phaseIndex,
                        completedPhaseIndices: [],
                        targetTabId: activeTab.planTargetTabId || 'main',
                        startApproach,
                      });
                    }}
                  />
                </div>
              </div>
            ) : (
              <CircuitCanvas
                key={sessionId}
                data={circuitData}
                currentStep={currentStep}
                allTabs={allTabs}
                projectMemory={projectMemory}
                sessionId={sessionId}
                workspaceTabId={activeTab.id}
                onStepChange={handleStepChange}
                apiKeys={apiKeys}
                model={selectedModel}
                onUpdateCircuit={handleCircuitUpdate}
                onCompileRequest={(code) => {
                  setGeneratedCode(code);
                  setIsTerminalOpen(false);
                  setIsFlashOpen(true);
                }}
              />
            )}
          </div>
        </motion.div>

        {/* Hardware terminal drawer: scan the USB bridge and show board/port controls. */}
        <AnimatePresence>
          {isFlashOpen && (
            <FlashPanel
              key="hardware-console"
              code={generatedCode}
              left={isSidebarOpen ? sidebarWidth : 0}
              onClose={() => setIsFlashOpen(false)}
              onRequestBridgeSetup={terminalStatus === 'connected' ? handleRequestBridgeSetup : undefined}
              bridgeSetupRunning={bridgeSetupRunning}
            />
          )}
        </AnimatePresence>

        {/* Right/Bottom: Sliding Terminal Drawer */}
        <AnimatePresence>
          {hasOpenedTerminal && (
            <motion.div
              initial={{ y: '100%', opacity: 0 }}
              animate={isTerminalOpen ? { y: 0, opacity: 1 } : { y: '100%', opacity: 0 }}
              transition={{ type: "spring", bounce: 0, duration: 0.4 }}
              style={{ left: isSidebarOpen ? sidebarWidth : 0, pointerEvents: isTerminalOpen ? 'auto' : 'none' }}
              aria-hidden={!isTerminalOpen}
              className="absolute bottom-0 right-0 z-40 flex h-[36vh] min-h-[220px] max-h-[380px] flex-col overflow-hidden rounded-tl-2xl border-l border-t border-line-2 bg-[#0d0f12] shadow-2xl"
            >
              <div className="h-10 shrink-0 border-b border-white/10 bg-[#14171c] flex items-center justify-between px-3">
                <div className="flex min-w-0 items-center gap-2 text-[11px]">
                  <TerminalSquare size={14} className="text-[var(--accent)]" />
                  <span className="font-tech tracking-wide text-[#e6e8ee]">Terminal</span>
                  <span className="h-3 w-px bg-white/15" />
                  <span className={`h-1.5 w-1.5 rounded-full ${terminalStatus === 'connected' ? 'bg-emerald-500' : terminalStatus === 'connecting' ? 'bg-amber-500 animate-pulse' : 'bg-red-500'}`} />
                  <span className="flex items-center gap-1.5 truncate font-mono text-[#8b93a1]">
                    {terminalStatus === 'connected' ? 'Local PowerShell' : terminalStatus === 'connecting' ? 'Connecting...' : terminalStatus === 'unavailable' ? 'Local terminal unavailable' : 'Reconnecting...'}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[#8b93a1]">
                  <button
                    type="button"
                    onClick={() => terminalRef.current?.reconnect()}
                    className="rounded-md p-1.5 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                    title="Retry local terminal connection"
                    aria-label="Retry local terminal connection"
                  >
                    <RefreshCw size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => terminalRef.current?.clear()}
                    className="rounded-md p-1.5 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                    title="Clear terminal output"
                    aria-label="Clear terminal output"
                  >
                    <Trash2 size={13} />
                  </button>
                  <button type="button" onClick={() => setIsTerminalOpen(false)} className="rounded-md p-1.5 transition-colors hover:bg-white/10 hover:text-white cursor-pointer" title="Close terminal" aria-label="Close terminal">
                    <X size={14} />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                 <Terminal ref={terminalRef} onStatusChange={setTerminalStatus} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* USB Auto-Detect: background polling + notification toast */}
        <UsbAutoDetect
          isFlashOpen={isFlashOpen}
          onDeviceConnected={(device) => {
            setConnectedDeviceName(device.board?.name || device.usbLabel || 'USB Device');
            setIsFlashOpen(true);
            setIsTerminalOpen(false);
          }}
        />

      </main>
    </div>
  );
}
