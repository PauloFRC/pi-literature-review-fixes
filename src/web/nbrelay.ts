/**
 * The notebook relay: marimo's chat speaks to the model through this
 * server, never directly. marimo is configured with our address
 * (/nb-llm/<key>/v1) and a per-process key; the relay
 *  - sends every request to the model chosen in the Settings ("Notebook
 *    LLM"), whatever model name marimo sends,
 *  - merges marimo's system messages into one leading message (some chat
 *    templates, e.g. Qwen 3.5 on llama.cpp, accept only one at the start)
 *    and appends the paper's method sections when the user switched them
 *    on (invisible in the notebook, read anew on every request),
 *  - offers marimo fixed model names ("LLM", "LLM (thinking on)", "LLM
 *    (thinking off)"), so the picker never goes stale when the Settings
 *    change while marimo runs,
 *  - leaves thinking as the model server has it, unless the user picked a
 *    "thinking on/off" entry (applied to local servers, which all read the
 *    same on/off switch, and to the text bridge),
 *  - keeps an online service's key here (marimo never sees it).
 * Models that do not speak the OpenAI chat API (inside pi, e.g. Anthropic)
 * get a text-only bridge: enough for marimo's Manual mode, not for its
 * agent mode (tool calls).
 */

import type { ServerResponse } from "node:http";

/** The model name marimo's picker shows for the Coding Notebook LLM. */
export const RELAY_MODEL = "LLM";
export const THINKING_SUFFIX = " (thinking on)";
export const NO_THINKING_SUFFIX = " (thinking off)";

export type NotebookTarget =
	| {
		kind: "openai";
		/** OpenAI-compatible root including /v1, no trailing slash. */
		v1: string;
		headers: Record<string, string>;
		/** Model name the upstream server expects. */
		model: string;
		/** Model name for messages (provider/id). */
		label: string;
		local: boolean;
	}
	| {
		kind: "text";
		label: string;
		local: boolean;
		/** One completion over the flattened conversation. */
		complete: (system: string, turns: ChatTurn[], think: boolean | undefined, signal: AbortSignal) => Promise<string>;
	};

export interface ChatTurn {
	role: "user" | "assistant";
	text: string;
}

/** The names marimo's model picker shows: fixed, whatever model the
 * Settings name, so a model change needs no marimo restart. */
export function relayModelNames(): string[] {
	return [RELAY_MODEL, RELAY_MODEL + THINKING_SUFFIX, RELAY_MODEL + NO_THINKING_SUFFIX];
}

/** true / false when the picked name asks for thinking on / off,
 * undefined = as the server has it. */
export function thinkingOf(model: unknown): boolean | undefined {
	if (typeof model !== "string") return undefined;
	if (model.endsWith(THINKING_SUFFIX)) return true;
	if (model.endsWith(NO_THINKING_SUFFIX)) return false;
	return undefined;
}

/** Plain text of an OpenAI message content (string or parts). */
export function contentText(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) {
		return content.map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : "")).filter(Boolean).join("\n");
	}
	return "";
}

type Message = Record<string, unknown> & { role?: unknown; content?: unknown };

/** All system messages merged into one at the start, order kept. */
export function mergeSystemMessages(messages: Message[]): Message[] {
	const system = messages.filter((message) => message.role === "system" || message.role === "developer");
	if (system.length === 0) return messages;
	const rest = messages.filter((message) => !(message.role === "system" || message.role === "developer"));
	const text = system.map((message) => contentText(message.content)).filter((part) => part.trim()).join("\n\n");
	return [{ role: "system", content: text }, ...rest];
}

/** The messages with `extra` appended to the leading system message (one
 * is added when there is none). */
export function appendSystem(messages: Message[], extra: string): Message[] {
	if (!extra) return messages;
	const [first, ...rest] = messages;
	if (first && (first.role === "system" || first.role === "developer")) {
		return [{ ...first, content: `${contentText(first.content)}\n\n${extra}` }, ...rest];
	}
	return [{ role: "system", content: extra }, ...messages];
}

/** The request as it goes upstream: our model, one system message (plus
 * `extra`), the thinking switch only when the user picked it. */
export function shapeRequest(body: Record<string, unknown>, target: Extract<NotebookTarget, { kind: "openai" }>, extra = ""): Record<string, unknown> {
	const think = thinkingOf(body.model);
	const out: Record<string, unknown> = { ...body, model: target.model };
	if (Array.isArray(body.messages)) out.messages = appendSystem(mergeSystemMessages(body.messages as Message[]), extra);
	if (think !== undefined && target.local) {
		const kwargs = (body.chat_template_kwargs && typeof body.chat_template_kwargs === "object") ? body.chat_template_kwargs as Record<string, unknown> : {};
		out.chat_template_kwargs = { ...kwargs, enable_thinking: think };
	}
	return out;
}

/** The OpenAI model list marimo may ask for. */
export function modelsList(names: string[]): Record<string, unknown> {
	return { object: "list", data: names.map((id) => ({ id, object: "model", created: 0, owned_by: "pi-literature-review" })) };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
	res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
	res.end(JSON.stringify(body));
}

/** An OpenAI-style error marimo shows in its chat. */
export function sendRelayError(res: ServerResponse, status: number, message: string): void {
	sendJson(res, status, { error: { message, type: "relay_error" } });
}

/** One chat completion through the relay; `extra` is appended to the
 * system message. */
export async function relayChat(body: Record<string, unknown>, target: NotebookTarget, res: ServerResponse, signal: AbortSignal, extra = "", fetchImpl: typeof fetch = fetch): Promise<void> {
	if (target.kind === "openai") {
		let upstream: Response;
		try {
			upstream = await fetchImpl(`${target.v1}/chat/completions`, {
				method: "POST",
				headers: { "content-type": "application/json", ...target.headers },
				body: JSON.stringify(shapeRequest(body, target, extra)),
				signal,
			});
		} catch (error) {
			return sendRelayError(res, 502, `the notebook's model server did not answer (${target.v1}): ${error instanceof Error ? error.message : String(error)}`);
		}
		res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" });
		if (!upstream.body) {
			res.end();
			return;
		}
		const reader = upstream.body.getReader();
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				res.write(value);
			}
		} catch {
			// the browser or the model server went away; end what was sent
		}
		res.end();
		return;
	}
	// Text-only bridge (a pi model without the OpenAI chat API).
	if (Array.isArray(body.tools) && body.tools.length > 0) {
		return sendRelayError(res, 400, `${target.label} works in marimo's Manual mode only (agent mode needs a model with an OpenAI-compatible API).`);
	}
	const messages = Array.isArray(body.messages) ? body.messages as Message[] : [];
	const system = [...messages.filter((message) => message.role === "system" || message.role === "developer").map((message) => contentText(message.content)), extra].filter(Boolean).join("\n\n");
	const turns: ChatTurn[] = messages
		.filter((message) => message.role === "user" || message.role === "assistant")
		.map((message) => ({ role: message.role as "user" | "assistant", text: contentText(message.content) }))
		.filter((turn) => turn.text.trim());
	let text: string;
	try {
		text = await target.complete(system, turns, thinkingOf(body.model), signal);
	} catch (error) {
		return sendRelayError(res, 502, `the notebook's model did not answer: ${error instanceof Error ? error.message : String(error)}`);
	}
	const id = `chatcmpl-${Date.now()}`;
	const created = Math.floor(Date.now() / 1000);
	const model = typeof body.model === "string" ? body.model : target.label;
	if (body.stream === true) {
		res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
		const chunk = (delta: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
		res.write(chunk({ role: "assistant", content: text }, null));
		res.write(chunk({}, "stop"));
		res.end("data: [DONE]\n\n");
		return;
	}
	sendJson(res, 200, { id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] });
}

/** A flat transcript for models that take one user message. */
export function transcript(turns: ChatTurn[]): string {
	if (turns.length === 1) return turns[0].text;
	return turns.map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.text}`).join("\n\n");
}
