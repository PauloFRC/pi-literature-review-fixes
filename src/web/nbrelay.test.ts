/** Offline tests for src/web/nbrelay.ts (marimo's chat to the model) and
 * the pure parts of src/web/marimo.ts (sandbox and start commands). */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { hiddenPaths, marimoArgs, sandboxArgs, terminalCommand } from "./marimo.ts";
import { appendSystem, contentText, LOOP_LINE_REPEATS, LoopWatch, mergeSystemMessages, moveCellsLast, THINKING_BUDGET, thinkingLevel, modelsList, NO_THINKING_SUFFIX, relayChat, relayModelNames, shapeRequest, THINKING_SUFFIX, thinkingOf, transcript, type NotebookTarget } from "./nbrelay.ts";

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
// Our model replaces marimo's; the thinking level from the setting, the
// picker's "thinking off" wins; a local server gets switch + budget.
const shaped = shapeRequest({ model: "LLM (thinking off)", messages: [{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "q" }], stream: true }, local);
assert.equal(shaped.model, "real-model");
assert.deepEqual(shaped.chat_template_kwargs, { enable_thinking: false });
assert.equal(shaped.reasoning_budget_tokens, undefined);
assert.equal((shaped.messages as unknown[]).length, 2);
const lowLocal = shapeRequest({ model: "LLM", messages: [], max_tokens: 1000 }, local);
assert.deepEqual([lowLocal.chat_template_kwargs, lowLocal.reasoning_budget_tokens, lowLocal.max_tokens], [{ enable_thinking: true }, THINKING_BUDGET.low, 1000 + THINKING_BUDGET.low]);
assert.equal(shapeRequest({ model: "LLM", messages: [] }, local, { thinking: "medium" }).reasoning_budget_tokens, 4096);
assert.equal(thinkingLevel("LLM (thinking on)", "off"), "low");
assert.equal(thinkingLevel("LLM (thinking on)", "high"), "high");
assert.equal(thinkingLevel("LLM", "off"), "off");
// Online: nothing for a model not known to think; reasoning_effort for one that does.
const online = { ...local, local: false };
assert.deepEqual(Object.keys(shapeRequest({ model: "LLM", messages: [] }, online)).sort(), ["messages", "model"]);
assert.equal(shapeRequest({ model: "LLM", messages: [] }, { ...online, reasoning: true }).reasoning_effort, "low");
assert.equal(shapeRequest({ model: "LLM (thinking off)", messages: [] }, { ...online, reasoning: true }).reasoning_effort, undefined);
// Cells last: out of the system message, in front of the last question.
const marimoSystem = "Guide\n\n## Additional rules:\nR\n\n<code_from_other_cells>\nx = 1\n</code_from_other_cells>";
assert.deepEqual(moveCellsLast([{ role: "system", content: marimoSystem }, { role: "user", content: "q1" }, { role: "assistant", content: "a1" }, { role: "user", content: "q2" }]), [
	{ role: "system", content: "Guide\n\n## Additional rules:\nR" },
	{ role: "user", content: "q1" },
	{ role: "assistant", content: "a1" },
	{ role: "user", content: "<code_from_other_cells>\nx = 1\n</code_from_other_cells>\n\nq2" },
]);
assert.deepEqual((moveCellsLast([{ role: "system", content: marimoSystem }, { role: "user", content: [{ type: "text", text: "q" }] }])[1].content as unknown[])[0], { type: "text", text: "<code_from_other_cells>\nx = 1\n</code_from_other_cells>" });
// Unchanged: no cells, cells twice, a tool result last.
const noCells = [{ role: "system", content: "Guide" }, { role: "user", content: "q" }];
assert.equal(moveCellsLast(noCells), noCells);
const twice = [{ role: "system", content: `${marimoSystem}\n${marimoSystem}` }, { role: "user", content: "q" }];
assert.equal(moveCellsLast(twice), twice);
const toolLast = [{ role: "system", content: marimoSystem }, { role: "tool", content: "r" }];
assert.equal(moveCellsLast(toolLast), toolLast);
// The method sections go behind the system message, the cells stay last;
// the switch keeps marimo's order.
const cellsShaped = shapeRequest({ model: "LLM", messages: [{ role: "system", content: marimoSystem }, { role: "user", content: "q" }] }, local, { extra: "METHODS" });
assert.deepEqual(cellsShaped.messages, [{ role: "system", content: "Guide\n\n## Additional rules:\nR\n\nMETHODS" }, { role: "user", content: "<code_from_other_cells>\nx = 1\n</code_from_other_cells>\n\nq" }]);
assert.equal((shapeRequest({ model: "LLM", messages: [{ role: "system", content: marimoSystem }, { role: "user", content: "q" }] }, local, { cellsLast: false }).messages as Array<{ content: string }>)[0].content, marimoSystem);
// The method sections go behind the merged system message.
const withMethods = shapeRequest({ model: "LLM", messages: [{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "q" }] }, local, { extra: "METHODS" });
assert.deepEqual(withMethods.messages, [{ role: "system", content: "A\n\nB\n\nMETHODS" }, { role: "user", content: "q" }]);
assert.deepEqual(appendSystem([{ role: "user", content: "q" }], "M"), [{ role: "system", content: "M" }, { role: "user", content: "q" }]);
assert.deepEqual(appendSystem([{ role: "user", content: "q" }], ""), [{ role: "user", content: "q" }]);
assert.equal(transcript([{ role: "user", text: "a" }]), "a");
assert.equal(transcript([{ role: "user", text: "a" }, { role: "assistant", text: "b" }, { role: "user", text: "c" }]), "User: a\n\nAssistant: b\n\nUser: c");

// Loop watch: one line repeated LOOP_LINE_REPEATS times, across pushes;
// lines without words, code fences and marimo's per-cell lines never count.
const watch = new LoopWatch();
for (let i = 0; i < LOOP_LINE_REPEATS - 1; i++) assert.equal(watch.push("import concurrent\n```\n```python\n# -----\n@app.cell\ndef _():\n    return\n"), null);
assert.equal(watch.push("import conc"), null);
assert.equal(watch.push("urrent\n"), "import concurrent");
const quiet = new LoopWatch();
for (let i = 0; i < 200; i++) quiet.push(`x_${i} = ${i}\n# ------\n\n| --- | --- |\n`);
assert.equal(quiet.tripped, null);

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
let loopAborted = false;
const upstream = createServer((req: IncomingMessage, res) => {
	let body = "";
	req.on("data", (chunk) => (body += chunk));
	req.on("end", () => {
		seen.push(JSON.parse(body));
		if ((JSON.parse(body) as { loop?: boolean }).loop) {
			// A looping model: the same line forever, events cut mid-line.
			res.writeHead(200, { "content-type": "text/event-stream" });
			res.on("close", () => (loopAborted = true));
			const event = `data: ${JSON.stringify({ id: "c1", created: 1, model: "m", choices: [{ index: 0, delta: { content: "import concurrent\n" } }] })}\n\n`;
			const timer = setInterval(() => {
				if (res.destroyed) return clearInterval(timer);
				res.write(event.slice(0, 20));
				res.write(event.slice(20));
			}, 1);
			return;
		}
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
		? { kind: "text", label: "pi/claude", local: false, complete: async (system, turns, thinking) => `${system}|${turns.map((turn) => turn.text).join(",")}|${thinking}` }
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
	assert.equal(seen[0].reasoning_budget_tokens, THINKING_BUDGET.low);
	// A loop is stopped: the model's connection closed, a note and the end mark sent.
	const looped = await (await fetch(`${url}/openai`, { method: "POST", body: JSON.stringify({ model: "LLM", stream: true, loop: true, messages: [{ role: "user", content: "q" }] }) })).text();
	assert.match(looped, /\[Stopped: the model repeated the line \\"import concurrent\\" 40 times/);
	assert.match(looped, /"finish_reason":"stop"/);
	assert.match(looped, /data: \[DONE\]\n\n$/);
	assert.equal(looped.match(/import concurrent\\n/g)?.length, LOOP_LINE_REPEATS);
	for (const event of looped.split("\n\n").filter((part) => part.trim())) assert.match(event.trim(), /^data: /);
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(loopAborted, true);
	// Text bridge: SSE in the OpenAI shape; tool calls refused.
	const text = await (await fetch(`${url}/text`, { method: "POST", body: JSON.stringify({ stream: true, messages: [{ role: "system", content: "S" }, { role: "user", content: "hi" }] }) })).text();
	assert.match(text, /"content":"S\|hi\|low"/);
	assert.match(text, /data: \[DONE\]/);
	const plain = await (await fetch(`${url}/text`, { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) })).json() as { choices: Array<{ message: { content: string } }> };
	assert.equal(plain.choices[0].message.content, "|hi|low");
	assert.equal((await fetch(`${url}/text`, { method: "POST", body: JSON.stringify({ tools: [{ type: "function" }], messages: [] }) })).status, 400);
} finally {
	front.close();
	upstream.close();
}

console.log("nbrelay.test.ts: ok");
