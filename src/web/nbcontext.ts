/**
 * Context of the notebook's chat: how full the model's window is, and
 * staged trimming when a long conversation no longer fits.
 *
 * The window size comes from the model (pi's model data, or the local
 * server's /props, /slots, /v1/models). When it is unknown -- an online
 * API -- nothing is trimmed: the limits follow the model actually
 * connected, so a model with a large window is never cut by numbers
 * measured on a small one.
 *
 * Trimming works on the OpenAI message list, in stages, only when the
 * estimated prompt passes the limit (window minus room for the answer):
 *   0  always kept: the system message, the first question, the last
 *      KEEP_TURNS questions with everything after them;
 *   1  code blocks in older answers become a placeholder (the current code
 *      is in the notebook's cells), older tool results too;
 *   2  older answers shrink to their first paragraph; questions stay whole;
 *   3  the oldest turns are left out (never the first question).
 * Once trimming starts it goes down to TARGET_SHARE of the limit, and a
 * reached stage stays for the conversation: the start of the prompt then
 * stays the same from turn to turn and the model server can reuse it.
 */

import { contentText, type Message } from "./nbrelay.ts";

/** The last questions kept whole, with their answers. */
export const KEEP_TURNS = 3;
/** After trimming the prompt is at most this share of the limit. */
export const TARGET_SHARE = 0.65;
/** Characters per token before the server reported a real count. */
export const DEFAULT_CHARS_PER_TOKEN = 3.5;
export const CODE_PLACEHOLDER = "[code omitted - the current version is in the notebook cells]";
export const ANSWER_PLACEHOLDER = "[rest of the answer omitted]";
export const TOOL_PLACEHOLDER = "[tool result omitted]";

/** Room kept for the answer (thinking included): a fifth of the window,
 * at least 4096 and at most 16384 tokens, never more than half. */
export function answerRoom(window: number): number {
	return Math.min(Math.floor(window / 2), Math.max(4096, Math.min(16384, Math.round(window * 0.2))));
}

/** The longest prompt that leaves room for the answer. */
export function promptLimit(window: number): number {
	return window - answerRoom(window);
}

/** What the relay remembers about one chat. */
export interface ContextState {
	/** The first question: a new chat in marimo starts a new state. */
	first: string;
	/** Highest stage used so far (0 = nothing trimmed). */
	stage: 0 | 1 | 2 | 3;
	/** Turns left out at stage 3 (oldest first, never the first question). */
	dropped: number;
	/** Characters per token, from the server's last count. */
	charsPerToken: number;
	/** The model's window, null = unknown (nothing is trimmed). */
	window: number | null;
	/** Prompt tokens of the last request (server count, else estimate). */
	used: number | null;
	/** The last answer was cut at the length limit. */
	cut: boolean;
	/** The last request left turns out or shortened them. */
	trimmed: boolean;
}

export function freshState(first: string, window: number | null): ContextState {
	return { first, stage: 0, dropped: 0, charsPerToken: DEFAULT_CHARS_PER_TOKEN, window, used: null, cut: false, trimmed: false };
}

/** Characters of a message list as the model reads them. */
export function messageChars(messages: Message[]): number {
	let chars = 0;
	for (const message of messages) {
		chars += contentText(message.content).length + 8;
		if (message.tool_calls) chars += JSON.stringify(message.tool_calls).length;
	}
	return chars;
}

export function estimateTokens(messages: Message[], charsPerToken: number): number {
	return Math.ceil(messageChars(messages) / charsPerToken);
}

/** The conversation split into turns, each starting with a user message;
 * `head` holds what comes before the first question (the system message). */
function turnsOf(messages: Message[]): { head: Message[]; turns: Message[][] } {
	const head: Message[] = [];
	const turns: Message[][] = [];
	for (const message of messages) {
		if (message.role === "user") turns.push([message]);
		else if (turns.length) turns[turns.length - 1].push(message);
		else head.push(message);
	}
	return { head, turns };
}

function withText(message: Message, text: string): Message {
	return { ...message, content: text };
}

/** One older message at a stage (1 or 2); questions stay whole. */
function shorten(message: Message, stage: number): Message {
	if (message.role === "tool") return withText(message, TOOL_PLACEHOLDER);
	if (message.role !== "assistant") return message;
	let text = contentText(message.content).replace(/```[\s\S]*?(?:```|$)/g, CODE_PLACEHOLDER);
	if (stage >= 2) {
		const first = text.split(/\n\s*\n/).find((part) => part.trim()) ?? "";
		if (first.trim() !== text.trim()) text = `${first.trim()}\n\n${ANSWER_PLACEHOLDER}`;
	}
	return withText(message, text);
}

/** The messages at a stage with `dropped` older turns left out. */
export function applyStage(messages: Message[], stage: number, dropped: number): Message[] {
	if (stage === 0) return messages;
	const { head, turns } = turnsOf(messages);
	if (turns.length <= KEEP_TURNS) return messages;
	const kept = turns.slice(-KEEP_TURNS);
	const older = turns.slice(0, -KEEP_TURNS);
	const out: Message[] = [...head];
	older.forEach((turn, index) => {
		const [question, ...rest] = turn;
		if (index === 0) {
			// The first question always stays; its answer shrinks like the others.
			out.push(question);
			if (stage < 3 || dropped === 0) out.push(...rest.map((message) => shorten(message, stage)));
			return;
		}
		if (stage >= 3 && index <= dropped) return;
		out.push(...turn.map((message) => shorten(message, Math.min(stage, 2))));
	});
	for (const turn of kept) out.push(...turn);
	return out;
}

export interface TrimResult {
	messages: Message[];
	state: ContextState;
	/** Estimated prompt tokens of the messages sent. */
	estimate: number;
	/** Even the kept part does not fit: the relay answers with a message. */
	overflow: boolean;
}

/** The messages to send for this request and the state to keep. */
export function trimForContext(messages: Message[], before: ContextState): TrimResult {
	const state: ContextState = { ...before, trimmed: false };
	const estimateAt = (stage: number, dropped: number) => {
		const list = applyStage(messages, stage, dropped);
		return { list, tokens: estimateTokens(list, state.charsPerToken) };
	};
	if (!state.window) {
		const tokens = estimateTokens(messages, state.charsPerToken);
		return { messages, state, estimate: tokens, overflow: false };
	}
	const limit = promptLimit(state.window);
	let current = estimateAt(state.stage, state.dropped);
	if (current.tokens > limit) {
		// Go down to the target, one step at a time, and keep the step reached.
		const target = Math.floor(limit * TARGET_SHARE);
		const olderTurns = Math.max(0, turnsOf(messages).turns.length - KEEP_TURNS - 1);
		const steps: Array<[0 | 1 | 2 | 3, number]> = [[1, 0], [2, 0]];
		for (let dropped = 1; dropped <= olderTurns; dropped++) steps.push([3, dropped]);
		for (const [stage, dropped] of steps) {
			if (stage < state.stage || (stage === state.stage && dropped <= state.dropped)) continue;
			current = estimateAt(stage, dropped);
			state.stage = stage;
			state.dropped = dropped;
			if (current.tokens <= target) break;
		}
		if (current.tokens > limit) return { messages: current.list, state, estimate: current.tokens, overflow: true };
	}
	state.trimmed = state.stage > 0 && current.list !== messages;
	return { messages: current.list, state, estimate: current.tokens, overflow: false };
}

/** The state after a reply: the server's prompt count corrects the
 * characters per token; a stop at the length limit is remembered. */
export function afterReply(state: ContextState, sentChars: number, promptTokens: number | null, finish: string | null, estimate: number): ContextState {
	const next = { ...state, cut: finish === "length", used: promptTokens ?? estimate };
	if (promptTokens && promptTokens > 0 && sentChars > 0) next.charsPerToken = Math.min(8, Math.max(1.5, sentChars / promptTokens));
	return next;
}

/** The first question of a message list (the key of a chat). */
export function firstQuestion(messages: Message[]): string {
	const first = messages.find((message) => message.role === "user");
	return first ? contentText(first.content).slice(0, 2000) : "";
}

/** The context window a local server reports: llama.cpp style /props,
 * /slots, /v1/models (meta.n_ctx) or Ollama's /api/ps for the model in
 * use. null when none answers. */
export async function serverWindow(v1: string, model: string, fetchImpl: typeof fetch = fetch): Promise<number | null> {
	const root = v1.replace(/\/v1\/?$/, "");
	const get = async (url: string): Promise<unknown> => {
		try {
			const response = await fetchImpl(url, { signal: AbortSignal.timeout(1500) });
			return response.ok ? await response.json() : null;
		} catch {
			return null;
		}
	};
	const positive = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);
	const props = await get(`${root}/props`) as { default_generation_settings?: { n_ctx?: unknown }; n_ctx?: unknown } | null;
	const fromProps = positive(props?.default_generation_settings?.n_ctx) ?? positive(props?.n_ctx);
	if (fromProps) return fromProps;
	const slots = await get(`${root}/slots`);
	if (Array.isArray(slots)) {
		const fromSlots = positive((slots[0] as { n_ctx?: unknown } | undefined)?.n_ctx);
		if (fromSlots) return fromSlots;
	}
	const models = await get(`${v1.replace(/\/+$/, "")}/models`) as { data?: Array<{ id?: unknown; meta?: { n_ctx?: unknown } }> } | null;
	const entry = models?.data?.find((item) => item.id === model) ?? models?.data?.[0];
	const fromModels = positive(entry?.meta?.n_ctx);
	if (fromModels) return fromModels;
	const ps = await get(`${root}/api/ps`) as { models?: Array<{ name?: unknown; model?: unknown; context_length?: unknown }> } | null;
	const running = ps?.models?.find((item) => item.name === model || item.model === model) ?? ps?.models?.[0];
	return positive(running?.context_length);
}
