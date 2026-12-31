'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { apiClient } from '@/lib/api-client';
import { dispatchAppEvent } from '@/lib/events';
import { QUICK_ACTION_LABELS, RESCHEDULE_MISSED } from '@/lib/coach/wording';
import { createClient } from '@/lib/supabase/client';
import type { ProposedOption, ProactiveSuggestion } from '@/types/coach-v4';

export type QuickAction = keyof typeof QUICK_ACTION_LABELS;

export interface CoachMessage {
  /** The database id, so the message can be named when applying, stopping or retrying. */
  id: string;
  role: 'user' | 'assistant';
  content: string;
  options?: ProposedOption[];
  suggestedActions?: string[];
  /** No AI could be reached. What the user wrote can be sent again. */
  unreachable?: boolean;
  /** Kept, not shown. */
  thinking?: string[];
  contextUsed?: string[];
  isApplying?: boolean;
  selected_option_id?: string;
  undoToken?: string | null;
  /** The blocks it changed. */
  changed?: string[];
  /** On Donna's reply to a tapped option: what that option said. */
  choice?: string | null;
  /** A user message that never got a reply. Shown with "Try again". */
  failed?: boolean;
  /** Written while Donna was still answering. It is sent when that answer is there. */
  waiting?: boolean;
  /** The missed blocks it asks to reschedule, for "Try again". */
  blockIds?: string[];
  timestamp?: number;
}

/** What is kept in the browser, only so the page has something to show before the server answers. */
interface SavedChat {
  messages: CoachMessage[];
  conversationId: string | null;
  /** The day of the chat on screen. Null for chats from before there was one per day. */
  day: string | null;
  userId: string | null;
}

interface CoachState extends SavedChat {
  /** The coach's current day, from the server. It turns over at 06:00, or when the user ends the day. */
  today: string | null;
  /** Past chats are read-only. */
  isPast: boolean;
  /** False until we know the saved chat belongs to this user and day. */
  isReady: boolean;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingHistory: boolean;
  error: string | null;
  hasLoadedProactive: boolean;
  proactiveSuggestion: ProactiveSuggestion | null;
  checkingProactive: boolean;
  abortController: AbortController | null;

  /** False when it could not be loaded. `again` does not wait for one that is on its way. */
  openToday: (again?: boolean) => Promise<boolean>;
  openChat: (conversationId: string) => Promise<void>;
  loadEarlier: () => Promise<void>;
  sendMessage: (text: string) => Promise<{ success: boolean; error?: string }>;
  runQuickAction: (action: QuickAction) => Promise<{ success: boolean; error?: string }>;
  /** Picked in the daily review. Donna answers with a plan. */
  rescheduleMissed: (blockIds: string[]) => Promise<{ success: boolean; error?: string }>;
  stopGenerating: () => Promise<string>;
  retryMessage: (messageId: string) => Promise<{ success: boolean; error?: string }>;
  applyOption: (messageId: string, optionId: string) => Promise<ProposedOption | false>;
  /** Undoes the change made by one message. */
  undo: (messageId: string) => Promise<boolean>;
  clearError: () => void;
  refreshContext: () => Promise<void>;
  loadProactiveInsight: () => Promise<void>;
  dismissProactive: () => Promise<void>;
  actOnProactive: () => void;
}

/** The server is done after 25 seconds, and changes nothing after 32. */
const GIVE_UP_AFTER_MS = 40_000;
const STORAGE_KEY = 'plannrai-coach-conversation';
const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const localDate = (daysAgo = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toLocaleDateString('en-CA');
};

/** Keeps raw JSON out of the chat when the model broke its own format. */
function readable(text: string): string {
  const trimmed = (text || '').trim();
  if (trimmed.startsWith('{') || trimmed.includes('"options":')) {
    try {
      const parsed = JSON.parse(trimmed);
      return parsed.summary || parsed.text || parsed.response || 'I found a few options.';
    } catch {
      const json = trimmed.indexOf('{');
      return json > 0 ? trimmed.substring(0, json).trim() : 'I found a few options.';
    }
  }
  return trimmed.replace(/```(?:json)?\s*\{[\s\S]*\}\s*```/g, '').trim();
}

const fromServer = (m: any): CoachMessage => ({
  id: m.id,
  role: m.role,
  content: m.role === 'assistant' ? readable(m.content) : m.content,
  options: m.options || undefined,
  selected_option_id: m.selected_option_id || undefined,
  undoToken: m.undo_token ?? null,
  changed: m.changed,
  choice: m.choice ?? null,
  unreachable: m.unreachable || undefined,
  timestamp: new Date(m.created_at).getTime(),
});

/** Messages the server's answer does not have: added since it was asked, or never sent. */
const unsaved = (local: CoachMessage[], saved: CoachMessage[], askedAt: number, sameDay: boolean, answering: string | null) =>
  local.filter(m => (((m.failed || m.waiting) && sameDay) || m.id === answering || (m.timestamp || 0) >= askedAt) && !saved.some(s => s.id === m.id));

/** What was not answered can still be tried again after the server's copy is loaded. */
const stillFailed = (saved: CoachMessage[], local: CoachMessage[]) => saved.map((m, i) =>
  (m.role === 'user' && saved[i + 1]?.role !== 'assistant' && local.some(l => l.id === m.id && l.failed) ? { ...m, failed: true } : m));

export const useCoach = create<CoachState>()(
  persist(
    (set, get) => {
      /** Counts loads, so a slow one cannot replace the chat opened after it. */
      let loads = 0;
      let opening: Promise<boolean> | null = null;
      /** The load that is opening another chat. */
      let openingChat = 0;
      /** Something was done in the chat on screen, so the one being opened must not replace it. */
      const stayHere = () => {
        if (openingChat !== loads || !openingChat) return;
        loads++;
        set({ isLoadingHistory: false });
      };
      /** The message Donna is replying to. */
      let answering: string | null = null;
      /** What was written meanwhile, in order. */
      const line: Array<{ message: CoachMessage; sent: (result: { success: boolean; error?: string }) => void }> = [];

      const append = (...added: CoachMessage[]) => set(state => {
        // The chat can have been loaded meanwhile, with the answer already in it
        const fresh = added.filter(m => !state.messages.some(old => old.id === m.id));
        // An answer goes before what is still waiting: that is the order they are saved in
        const at = fresh.some(m => m.waiting) ? -1 : state.messages.findIndex(m => m.waiting);
        return { messages: at < 0 ? [...state.messages, ...fresh] : [...state.messages.slice(0, at), ...fresh, ...state.messages.slice(at)] };
      });
      const update = (id: string, changes: Partial<CoachMessage>) =>
        set(state => ({ messages: state.messages.map(m => (m.id === id ? { ...m, ...changes } : m)) }));

      /** A reply can arrive after midnight has started a new chat. Then the server's copy is the one to show. */
      const belongsHere = (day?: string | null) => {
        if (!day || day === get().day || !get().day) return true;
        void get().openToday();
        return false;
      };

      return {
        messages: [],
        conversationId: null,
        day: null,
        userId: null,
        today: null,
        isPast: false,
        isReady: false,
        hasMore: false,
        isLoading: false,
        isLoadingHistory: false,
        error: null,
        hasLoadedProactive: false,
        proactiveSuggestion: null,
        checkingProactive: false,
        abortController: null,

        // The page and the chat both ask on arrival; they share one load
        openToday: (again = false) => {
          if (opening && !again) return opening;
          const mine: Promise<boolean> = loadToday().finally(() => { if (opening === mine) opening = null; });
          return (opening = mine);
        },

        openChat: async (conversationId: string) => {
          if (get().isLoading) return;
          const load = openingChat = ++loads;
          set({ isLoadingHistory: true });
          try {
            const res = await apiClient.get<any>(
              `/api/coach/history?id=${conversationId}&tz=${encodeURIComponent(timezone())}`);
            if (load !== loads) return;
            set({
              messages: (res.messages || []).map(fromServer),
              conversationId: res.conversation_id,
              day: res.day,
              today: res.today,
              hasMore: !!res.has_more,
              isPast: res.day !== res.today,
              error: null,
            });
          } catch (error) {
            console.error('[Coach] Failed to open chat:', error);
            if (load === loads) set({ error: "Couldn't open that chat. Try again." });
          } finally {
            if (load === loads) {
              openingChat = 0;
              set({ isLoadingHistory: false });
            }
          }
        },

        loadEarlier: async () => {
          const { conversationId, hasMore, messages, isLoadingHistory } = get();
          const oldest = messages[0]?.timestamp;
          if (!hasMore || isLoadingHistory || !conversationId || !oldest) return;
          const load = ++loads;
          set({ isLoadingHistory: true });
          try {
            const res = await apiClient.get<any>(
              `/api/coach/history?id=${conversationId}&before=${encodeURIComponent(new Date(oldest).toISOString())}`);
            if (load !== loads) return;
            set(state => ({ messages: [...(res.messages || []).map(fromServer), ...state.messages], hasMore: !!res.has_more }));
          } catch (error) {
            console.error('[Coach] Failed to load earlier messages:', error);
          } finally {
            if (load === loads) set({ isLoadingHistory: false });
          }
        },

        stopGenerating: async () => {
          const { abortController, messages } = get();
          if (!abortController) return '';
          abortController.abort();

          // Hand the message back for editing, as if it was never sent
          // The one being answered, which after "Try again" need not be the newest
          const stopped = messages.find(m => m.id === answering);
          set({ isLoading: false, abortController: null, messages: messages.filter(m => m !== stopped) });
          if (stopped) {
            // Once it is gone, the server drops the reply and changes nothing
            await apiClient.delete(`/api/coach/messages?id=${stopped.id}`)
              .catch(e => console.error('[Coach] Failed to take back the message:', e));
            // It may have been a moment too late. Then what was changed is there, with its Undo
            if (!get().isLoading && !get().isPast) void get().openToday(true);
            dispatchAppEvent({ type: 'calendar-refresh' });
          }
          return stopped?.content || '';
        },

        sendMessage: async (text: string) => {
          if (get().isLoading) {
            // Only behind another message. A quick action brings its own text along.
            if (!get().abortController) return { success: false, error: 'Still replying' };
            const message: CoachMessage = { id: crypto.randomUUID(), role: 'user', content: text, waiting: true, timestamp: Date.now() };
            append(message);
            return new Promise(sent => { line.push({ message, sent }); });
          }
          stayHere();
          if (get().isPast) await get().openToday();
          const message: CoachMessage = { id: crypto.randomUUID(), role: 'user', content: text, timestamp: Date.now() };
          append(message);
          return deliver(message);
        },

        // Sent again under the same id: if the first try got through after all, the
        // server answers with that reply instead of making the change twice.
        retryMessage: async (messageId: string) => {
          const message = get().messages.find(m => m.id === messageId);
          if (!message || get().isLoading) return { success: false };
          stayHere();
          if (message.blockIds) {
            set(state => ({ messages: state.messages.filter(m => m.id !== messageId) }));
            return askQuick(message.content, { action: 'reschedule_missed', block_ids: message.blockIds });
          }
          // "I can't reach the AI" goes: the new answer takes its place, here and on the server
          set(state => {
            const next = state.messages[state.messages.findIndex(m => m.id === messageId) + 1];
            return { messages: next?.unreachable ? state.messages.filter(m => m !== next) : state.messages };
          });
          update(messageId, { failed: false });
          return deliver(message);
        },

        runQuickAction: async (action: QuickAction) => {
          if (get().isLoading) return { success: false, error: 'Still replying' };
          stayHere();
          if (get().isPast) await get().openToday();
          return askQuick(QUICK_ACTION_LABELS[action], { action });
        },

        rescheduleMissed: async (blockIds: string[]) => {
          if (get().isLoading) return { success: false, error: 'Still replying' };
          stayHere();
          if (get().isPast) await get().openToday();
          return askQuick(RESCHEDULE_MISSED, { action: 'reschedule_missed', block_ids: blockIds });
        },

        applyOption: async (messageId: string, optionId: string) => {
          const message = get().messages.find(m => m.id === messageId);
          const option = message?.options?.find(o => o.id === optionId);
          if (!option || message?.isApplying || message?.selected_option_id) return false;

          stayHere();
          const chat = get().conversationId;
          /** Another chat may be open by the time it is done. That one is not where it was asked. */
          const appendHere = (reply: CoachMessage) => { if (get().conversationId === chat) append(reply); };
          update(messageId, { isApplying: true });
          set({ error: null });
          try {
            const res = await apiClient.post<any>('/api/coach/apply', {
              message_id: messageId, option_id: optionId, clientTimezone: timezone(),
            });
            if (!res?.success) {
              // The time was taken in the meantime. Donna says so, and offers the nearest one.
              update(messageId, { isApplying: false });
              if (res?.reply) appendHere(fromServer(res.reply));
              else set({ error: res?.error || "That didn't work. Try again?" });
              return false;
            }
            update(messageId, { isApplying: false, selected_option_id: optionId });
            // "Another time" took back what was done before it, so that has no Undo of its own any more
            if (res.undone_token) set(state => ({ messages: state.messages.map(m => (m.undoToken === res.undone_token ? { ...m, undoToken: null } : m)) }));
            appendHere(res.reply ? fromServer(res.reply) : {
              id: crypto.randomUUID(), role: 'assistant', content: 'Done.', undoToken: res.undo_token, timestamp: Date.now(),
            });
            if (res.partial) set({ error: 'Part of that change did not go through. Check your calendar.' });
            dispatchAppEvent({ type: 'calendar-refresh' });
            return option;
          } catch (error: any) {
            console.error('[Coach] Apply option error:', error);
            update(messageId, { isApplying: false });
            set({ error: error.message || "That didn't work. Try again?" });
            return false;
          }
        },

        undo: async (messageId: string) => {
          const token = get().messages.find(m => m.id === messageId)?.undoToken;
          if (!token) return false;
          stayHere();
          const chat = get().conversationId;
          try {
            const res = await apiClient.post<any>('/api/coach/undo', { undo_token: token, clientTimezone: timezone() });
            if (!res?.success) throw new Error(res?.error);
            set(state => ({
              error: null,
              messages: [
                ...state.messages.map(m => (m.undoToken === token ? { ...m, undoToken: null } : m)),
                ...(state.conversationId !== chat ? [] : [res.reply ? fromServer(res.reply) : {
                  id: crypto.randomUUID(), role: 'assistant' as const, content: res.message || 'Undone.', timestamp: Date.now(),
                }]),
              ],
            }));
            dispatchAppEvent({ type: 'calendar-refresh' });
            return true;
          } catch (error: any) {
            console.error('[Coach] Undo error:', error);
            set({ error: error?.message || "Couldn't undo that change. It may have been undone already." });
            return false;
          }
        },

        clearError: () => set({ error: null }),

        // Called when goals or blocks change elsewhere. The server reads the calendar afresh for
        // every message, so only the nudge can be out of date. This used to post a message to the
        // chat in the user's name.
        refreshContext: () => get().loadProactiveInsight(),

        loadProactiveInsight: async () => {
          if (get().checkingProactive) return;
          set({ checkingProactive: true });
          try {
            const raw = await apiClient.get<any>('/api/coach/proactive');
            set({ proactiveSuggestion: raw?.suggestion || null, hasLoadedProactive: true });
          } catch (error) {
            console.error('[Coach] Proactive insight load error:', error);
          } finally {
            set({ checkingProactive: false });
          }
        },

        dismissProactive: async () => {
          const suggestion = get().proactiveSuggestion;
          if (!suggestion?.dismiss_uid) return;
          try {
            await apiClient.post('/api/coach/dismiss', { suggestion_id: suggestion.dismiss_uid });
            set({ proactiveSuggestion: null });
          } catch (error) {
            console.error('[Coach] Failed to dismiss proactive:', error);
          }
        },

        actOnProactive: () => {
          const suggestion = get().proactiveSuggestion;
          if (!suggestion?.query || get().isLoading) return;
          set({ proactiveSuggestion: null });
          void get().sendMessage(suggestion.query);
        },
      };

      async function loadToday(): Promise<boolean> {
        const load = ++loads;
        const startedAt = Date.now();
        set({ isLoadingHistory: true });
        // Read from the browser's own session: no request, so the first paint stays fast
        const { data } = await createClient().auth.getSession().catch(() => ({ data: { session: null } }));
        const userId = data.session?.user?.id ?? null;
        const { day, userId: owner, isReady } = get();
        // Before 06:00 yesterday's chat may still be the current one; the server decides
        const mayBeToday = day === localDate() || (new Date().getHours() < 6 && day === localDate(1));
        // Without a connection the session cannot be renewed. That is not somebody else.
        const keep = !!owner && (!userId || owner === userId) && (isReady || mayBeToday);
        set({ isReady: true, userId: userId ?? owner, ...(keep ? {} : { messages: [], conversationId: null, day: null }) });
        try {
          const res = await apiClient.get<any>(`/api/coach/history?tz=${encodeURIComponent(timezone())}`);
          if (load !== loads) return true;
          const saved = stillFailed((res.messages || []).map(fromServer), get().messages);
          const sameDay = get().day === res.day;
          set(state => ({
            messages: [...saved, ...unsaved(state.messages, saved, startedAt, sameDay, state.isLoading ? answering : null)],
            conversationId: res.conversation_id,
            day: res.day,
            today: res.today,
            userId: res.user_id,
            hasMore: !!res.has_more,
            isPast: false,
            error: null,
          }));
          return true;
        } catch (error) {
          console.error('[Coach] Failed to load today\'s chat:', error);
          // Coming back from a past day, that chat must not pose as today's
          if (load === loads && get().isPast) {
            set({ messages: [], conversationId: null, day: null, hasMore: false, isPast: false });
          }
          return false;
        } finally {
          if (load === loads) set({ isLoadingHistory: false });
        }
      }

      async function askQuick(
        content: string, request: { action: string; block_ids?: string[] }
      ): Promise<{ success: boolean; error?: string }> {
        // The server saves its own copy; this one only fills the wait
        const asked: CoachMessage = { id: crypto.randomUUID(), role: 'user', content, blockIds: request.block_ids, timestamp: Date.now() };
        append(asked);
        const drop = () => set(state => ({ messages: state.messages.filter(m => m.id !== asked.id) }));
        set({ isLoading: true, error: null });
        try {
          const res = await apiClient.post<any>('/api/coach/quick-action', {
            ...request,
            clientTimezone: timezone(),
          });
          set({ isLoading: false });
          drop();
          if (belongsHere(res.day)) {
            append(...(res.messages || []).map(fromServer));
            set({ conversationId: res.conversation_id, day: res.day, today: res.day });
          }
          return { success: true };
        } catch (error: any) {
          console.error('[Coach] Quick action failed:', error);
          const message = "That didn't work. Try again?";
          // A chip can be tapped again; the blocks picked on another page would be lost
          if (request.block_ids) update(asked.id, { failed: true });
          else drop();
          set({ isLoading: false, error: message });
          return { success: false, error: message };
        }
      }

      /** Sends it, and then what was written meanwhile. */
      async function deliver(message: CoachMessage): Promise<{ success: boolean; error?: string }> {
        const result = await sendNow(message);
        const next = get().isLoading ? undefined : line.shift();
        if (next) {
          const message = { ...next.message, waiting: undefined, timestamp: Date.now() };
          update(message.id, message);
          void deliver(message).then(next.sent);
        }
        return result;
      }

      async function sendNow(message: CoachMessage): Promise<{ success: boolean; error?: string }> {
        const abortController = new AbortController();
        answering = message.id;
        set({ isLoading: true, error: null, abortController });
        try {
          const res = await apiClient.post<any>('/api/coach/message', {
            message: message.content,
            message_id: message.id,
            clientTimezone: timezone(),
          }, { signal: abortController.signal, timeout: GIVE_UP_AFTER_MS });

          const reply = res?.response;
          if (!reply?.dialogue_response && !reply?.proposed_options?.length) {
            throw new Error('Something went wrong on my side. Try that again?');
          }
          set({ isLoading: false, abortController: null });
          if (belongsHere(res.day)) {
            append({
              id: res.message_id || crypto.randomUUID(),
              role: 'assistant',
              content: readable(reply.dialogue_response || ''),
              options: reply.proposed_options || undefined,
              suggestedActions: reply.contextual_options,
              unreachable: res.unreachable || undefined,
              thinking: reply.thinking,
              contextUsed: reply.context_used,
              undoToken: res.undo_token,
              changed: res.changed_blocks,
              timestamp: Date.now(),
            });
            set({ conversationId: res.conversation_id, day: res.day, today: res.day });
          }
          if (res.undone_token) { // "undo that": the change's own Undo link goes too
            set(state => ({ messages: state.messages.map(m => (m.undoToken === res.undone_token ? { ...m, undoToken: null } : m)) }));
          }
          if (res.changed) dispatchAppEvent({ type: 'calendar-refresh' });
          return { success: true };
        } catch (error: any) {
          // apiClient's own timeout is also an AbortError; only this signal means Stop
          if (abortController.signal.aborted) return { success: false, error: 'Stopped by user' };
          console.error('Coach Error:', error);
          const errorMessage = error.name === 'AbortError'
            ? 'That took too long. Try again.'
            : error.message || 'Connection issue. Please try again.';
          update(message.id, { failed: true });
          set({ isLoading: false, error: errorMessage, abortController: null });
          return { success: false, error: errorMessage };
        }
      }
    },
    {
      name: STORAGE_KEY,
      version: 1, // version 0 had no day or owner, so it could never be shown
      migrate: () => ({ messages: [], conversationId: null, day: null, userId: null }),
      // A chat closed mid-apply was saved as still applying, and nothing would ever clear it
      merge: (persisted, current) => {
        const saved = (persisted || {}) as Partial<SavedChat>;
        return { ...current, ...saved, messages: (saved.messages || []).map(m =>
          // Closed before it was sent, so it never was
          ({ ...m, isApplying: false, ...(m.waiting ? { waiting: false, failed: true } : {}) })) };
      },
      partialize: (state): SavedChat => (state.isPast
        ? { messages: [], conversationId: null, day: null, userId: state.userId }
        : { messages: state.messages.slice(-50), conversationId: state.conversationId, day: state.day, userId: state.userId }),
    }
  )
);
