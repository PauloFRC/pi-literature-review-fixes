/** Offline tests for src/web/nbrelay.ts (marimo's chat to the model) and
 * the pure parts of src/web/marimo.ts (sandbox and start commands). */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { hiddenPaths, marimoArgs, sandboxArgs, terminalCommand } from "./marimo.ts";
import { appendSystem, contentText, mergeSystemMessages, modelsList, NO_THINKING_SUFFIX, relayChat, relayModelNames, shapeRequest, THINKING_SUFFIX, thinkingOf, transcript, type NotebookTarget } from "./nbrelay.ts";

// Model names: the thinking switch only for local servers.
assert.deepEqual(relayModelNames(), ["LLM", "LLM (thinking on)", "LLM (thinking off)"]);
assert.equal(thinkingOf("LLM (thinking on)"), true);
assert.equal(thinkingOf("LLM (thinking off)"), false);
assert.equal(thinkingOf("qwen"), undefined);
assert.equal(modelsList(["a"]).object, "list");

// System messages merged into one at the start.
assert.deepEqual(mergeSystemMessages([{ role: "system", content: "A" }, { role: "user", content: "q" }, { role: "system", content: [{ type: "text", text: "B" }] }]), [{ role: "system", content: "A\n\nB" }, { role: "user", content: "q" }]);
assert.equal(contentText([{ type: "text", text: "x" }, { type: "image_url" }]), "x");

const local: Extract<NotebookTarget, { kind: "openai" }> = { kind: "openai", v1: "http://x/v1", headers: {}, model: "real-model", label: "real-model", local: true };
// Our model replaces marimo's; thinking only when picked.
const shaped = shapeRequest({ model: "LLM (thinking off)", messages: [{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "q" }], stream: true }, local);
assert.equal(shaped.model, "real-model");
assert.deepEqual(shaped.chat_template_kwargs, { enable_thinking: false });
assert.equal((shaped.messages as unknown[]).length, 2);
assert.equal(shapeRequest({ model: "real-model", messages: [] }, local).chat_template_kwargs, undefined);
assert.equal(shapeRequest({ model: "LLM (thinking on)", messages: [] }, { ...local, local: false }).chat_template_kwargs, undefined);
// The method sections go behind the merged system message.
const withMethods = shapeRequest({ model: "LLM", messages: [{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "q" }] }, local, "METHODS");
assert.deepEqual(withMethods.messages, [{ role: "system", content: "A\n\nB\n\nMETHODS" }, { role: "user", content: "q" }]);
assert.deepEqual(appendSystem([{ role: "user", content: "q" }], "M"), [{ role: "system", content: "M" }, { role: "user", content: "q" }]);
assert.deepEqual(appendSystem([{ role: "user", content: "q" }], ""), [{ role: "user", content: "q" }]);
assert.equal(transcript([{ role: "user", text: "a" }]), "a");
assert.equal(transcript([{ role: "user", text: "a" }, { role: "assistant", text: "b" }, { role: "user", text: "c" }]), "User: a\n\nAssistant: b\n\nUser: c");

// The sandbox: secrets and the store hidden, only the folders that need it writable.
const args = sandboxArgs({ folder: "/s/notebooks/p", configDir: "/s/marimo/k", store: "/s", uv: ["/h/.cache/uv"], hidden: { dirs: ["/h/.ssh"], files: ["/h/.netrc"] } });
const pairs = (flag: string) => args.flatMap((value, i) => (value === flag ? [args[i + 1]] : []));
assert.deepEqual(pairs("--tmpfs"), ["/tmp", "/h/.ssh", "/s"]);
assert.deepEqual(pairs("--bind"), ["/h/.cache/uv", "/s/notebooks/p", "/s/marimo/k"]);
assert.ok(args.indexOf("--tmpfs") < args.indexOf("--bind"), "the store is hidden before the notebook folder is bound back");
assert.ok(args.includes("--unshare-pid") && args.includes("--die-with-parent"));
assert.deepEqual(args.slice(args.indexOf("--ro-bind", 2), args.indexOf("--ro-bind", 2) + 3), ["--ro-bind", "/dev/null", "/h/.netrc"]);
assert.ok(hiddenPaths("/nonexistent-home").dirs.length === 0);
const marimo = marimoArgs("vos.py", 1234, "tok");
assert.deepEqual(marimo.slice(-11), ["edit", "--sandbox", "--watch", "--headless", "--host", "127.0.0.1", "--port", "1234", "--token-password", "tok", "vos.py"]);
assert.ok(marimo[1].startsWith("pydantic-ai-slim[openai]"));

// The terminal per system.
assert.deepEqual(terminalCommand("/d", "darwin"), { command: "open", args: ["-a", "Terminal", "/d"] });
assert.deepEqual(terminalCommand("/d", "linux", (program) => (program === "konsole" ? "/usr/bin/konsole" : null)), { command: "konsole", args: ["--workdir", "/d"] });
assert.deepEqual(terminalCommand("/d", "linux", (program) => (program === "ptyxis" || program === "x-terminal-emulator" ? `/usr/bin/${program}` : null)), { command: "ptyxis", args: ["--new-window", "--working-directory=/d"] });
assert.equal(terminalCommand("/d", "linux", () => null), null);
assert.equal(terminalCommand("C:\\d", "win32", (program) => (program === "wt" ? "wt.exe" : null))?.command, "wt");
assert.deepEqual(terminalCommand("C:\\d", "win32", () => null), { command: "cmd", args: ["/c", "start", "", "powershell", "-NoExit"] });

// The relay against a fake model server: one system message arrives, the
// answer streams back unchanged.
const seen: Array<Record<string, unknown>> = [];
const upstream = createServer((req: IncomingMessage, res) => {
	let body = "";
	req.on("data", (chunk) => (body += chunk));
	req.on("end", () => {
		seen.push(JSON.parse(body));
		res.writeHead(200, { "content-type": "text/event-stream" });
		res.end('data: {"choices":[{"delta":{"content":"Paris"}}]}\n\ndata: [DONE]\n\n');
	});
});
await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const front = createServer(async (req, res) => {
	let body = "";
	for await (const chunk of req) body += chunk;
	const port = (upstream.address() as AddressInfo).port;
	const target: NotebookTarget = req.url === "/text"
		? { kind: "text", label: "pi/claude", local: false, complete: async (system, turns) => `${system}|${turns.map((turn) => turn.text).join(",")}` }
		: { kind: "openai", v1: `http://127.0.0.1:${port}/v1`, headers: { authorization: "Bearer secret" }, model: "m", label: "m", local: true };
	await relayChat(JSON.parse(body), target, res, AbortSignal.timeout(5000));
});
await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
try {
	const url = `http://127.0.0.1:${(front.address() as AddressInfo).port}`;
	const reply = await fetch(`${url}/openai`, { method: "POST", body: JSON.stringify({ model: "LLM (thinking on)", stream: true, messages: [{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "q" }] }) });
	assert.match(await reply.text(), /Paris/);
	assert.deepEqual(seen[0].messages, [{ role: "system", content: "A\n\nB" }, { role: "user", content: "q" }]);
	assert.deepEqual(seen[0].chat_template_kwargs, { enable_thinking: true });
	// Text bridge: SSE in the OpenAI shape; tool calls refused.
	const text = await (await fetch(`${url}/text`, { method: "POST", body: JSON.stringify({ stream: true, messages: [{ role: "system", content: "S" }, { role: "user", content: "hi" }] }) })).text();
	assert.match(text, /"content":"S\|hi"/);
	assert.match(text, /data: \[DONE\]/);
	const plain = await (await fetch(`${url}/text`, { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) })).json() as { choices: Array<{ message: { content: string } }> };
	assert.equal(plain.choices[0].message.content, "|hi");
	assert.equal((await fetch(`${url}/text`, { method: "POST", body: JSON.stringify({ tools: [{ type: "function" }], messages: [] }) })).status, 400);
} finally {
	front.close();
	upstream.close();
}

console.log("nbrelay.test.ts: ok");
