/** Offline tests for src/web/nbcontext.ts (context window and staged
 * trimming of the notebook chat). */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterReply, answerRoom, applyStage, ANSWER_PLACEHOLDER, CODE_PLACEHOLDER, CONTEXT_UPDATE, contextParts, estimateTokens, firstQuestion, foldUpdates, freshState, KEEP_TOOL_RESULTS, KEEP_TURNS, promptLimit, serverWindow, TARGET_SHARE, TOOL_PLACEHOLDER, trimForContext } from "./nbcontext.ts";

type Message = { role: string; content: string; tool_call_id?: string };

// Room for the answer follows the window; a big window keeps almost all of it.
assert.equal(answerRoom(65536), 13107);
assert.equal(answerRoom(8192), 4096);
assert.equal(answerRoom(4096), 2048);
assert.equal(answerRoom(1_000_000), 16384);
assert.equal(promptLimit(1_000_000), 983_616);

// A conversation: system, ten turns with code in every answer.
const answer = (n: number) => `Here is step ${n}.\n\n\`\`\`python\ndef step_${n}():\n${"    x = 1\n".repeat(200)}\`\`\`\n\nIt uses the paper's value.`;
const conversation: Message[] = [{ role: "system", content: "S".repeat(4000) }];
for (let n = 1; n <= 10; n++) conversation.push({ role: "user", content: `question ${n}` }, { role: "assistant", content: answer(n) });
conversation.push({ role: "user", content: "question 11" });
assert.equal(firstQuestion(conversation), "question 1");

// Stage 1: code of older answers replaced; the first question and the last
// KEEP_TURNS turns untouched.
const one = applyStage(conversation, 1, 0) as Message[];
assert.equal(one.length, conversation.length);
assert.equal(one[1].content, "question 1");
assert.ok(one[2].content.includes(CODE_PLACEHOLDER) && one[2].content.startsWith("Here is step 1."));
const keptFrom = conversation.length - (KEEP_TURNS * 2 - 1);
assert.deepEqual(one.slice(keptFrom), conversation.slice(keptFrom));
// Stage 2: older answers down to their first paragraph.
const two = applyStage(conversation, 2, 0) as Message[];
assert.equal(two[2].content, `Here is step 1.\n\n${ANSWER_PLACEHOLDER}`);
assert.equal(two[3].content, "question 2");
// Stage 3: oldest turns out, the first question stays.
const three = applyStage(conversation, 3, 2) as Message[];
assert.deepEqual(three.slice(0, 4).map((message) => message.content.slice(0, 12)), ["S".repeat(12), "question 1", "question 4", "Here is step"]);
// marimo 0.26: cells as context updates in the questions. Stage 3 folds the
// updates of the left-out turns into the first question: newest code per
// cell, only the cells the newest update lists, in its order.
const ask = (text: string, update: object) => ({ role: "user", content: [{ type: "text", text }, { type: "text", text: CONTEXT_UPDATE + JSON.stringify(update) }] });
const cellChat = [
	{ role: "system", content: "S" },
	ask("q1", { cellIds: ["a", "b"], cells: [{ code: "a = 1", id: "a" }, { code: "b = 1", id: "b" }], sessionId: "s" }),
	{ role: "assistant", content: "r1" },
	ask("q2", { cellIds: ["a", "b", "c"], cells: [{ code: "b = 2", id: "b" }, { code: "c = 1", id: "c" }], sessionId: "s" }),
	{ role: "assistant", content: "r2" },
	ask("q3", { cellIds: ["a", "c", "d"], cells: [{ code: "d = 1", id: "d" }], sessionId: "s" }),
	{ role: "assistant", content: "r3" },
	...Array.from({ length: KEEP_TURNS }, (_, i) => ask(`k${i}`, { cellIds: ["a", "c", "d", "e"], cells: i === 0 ? [{ code: "e = 1", id: "e" }] : [], sessionId: "s" })),
];
const folded = applyStage(cellChat as never, 3, 2) as unknown as Array<{ content: Array<{ text: string }> | string }>;
assert.deepEqual(folded.map((message) => (typeof message.content === "string" ? message.content : message.content[0].text)), ["S", "q1", "k0", "k1", "k2"]);
assert.deepEqual(JSON.parse((folded[1].content as Array<{ text: string }>)[1].text.slice(CONTEXT_UPDATE.length)), { cellIds: ["a", "c", "d", "e"], cells: [{ code: "a = 1", id: "a" }, { code: "c = 1", id: "c" }, { code: "d = 1", id: "d" }], sessionId: "s" });
// Not the expected form: no fold, the turns are left out as before.
assert.equal(foldUpdates({ role: "user", content: "plain" }, [], undefined), null);
assert.equal(foldUpdates(ask("q", { cells: "x" }) as never, [], undefined), null);

// The parts of a request: system split into marimo's text and the method
// sections, cell updates apart from the questions, tools as sent.
const parts = contextParts([
	{ role: "system", content: "MARIMO\n\nMETHODS" },
	{ role: "user", content: [{ type: "text", text: "q" }, { type: "text", text: CONTEXT_UPDATE + "{}" }] },
	{ role: "assistant", content: "ab" },
] as never, "METHODS".length + 2, 500);
assert.deepEqual(parts, { instructions: 6, methods: 9, tools: 500, cells: CONTEXT_UPDATE.length + 2, conversation: 8 + 2 + 8 + 2 });
// The tools count in the estimate that decides on trimming.
assert.ok(trimForContext(cellChat as never, freshState("q1", null), 3500).estimate >= trimForContext(cellChat as never, freshState("q1", null)).estimate + 1000);

// Tool results shrink, their call id stays (call and result stay a pair).
const tools: Message[] = [{ role: "system", content: "S" }, { role: "user", content: "q1" }, { role: "tool", content: "long result", tool_call_id: "t1" }, ...Array.from({ length: KEEP_TURNS }, (_, i) => ({ role: "user", content: `q${i + 2}` }))];
assert.deepEqual((applyStage(tools, 1, 0) as Message[])[2], { role: "tool", content: TOOL_PLACEHOLDER, tool_call_id: "t1" });

// Stage 4: one agent run = one question and many tool calls. Turn stages
// cannot help; the oldest tool results go, the newest five stay, calls stay.
const run: Message[] = [{ role: "system", content: "S".repeat(2000) }, { role: "user", content: "build it" }];
for (let i = 0; i < 20; i++) {
	run.push({ role: "assistant", content: `step ${i}` } as Message, { role: "tool", content: `out ${i} ` + "x".repeat(3000), tool_call_id: `t${i}` });
}
const runTokens = estimateTokens(run, 3.5);
const runWindow = Math.ceil(runTokens * 0.8 + answerRoom(runTokens));
const agent = trimForContext(run, freshState("build it", runWindow));
assert.equal(agent.overflow, false);
assert.equal(agent.state.stage, 4);
const results = agent.messages.filter((message) => message.role === "tool") as Message[];
assert.equal(results.length, 20);
assert.equal(results[0].content, TOOL_PLACEHOLDER);
assert.equal(results[0].tool_call_id, "t0");
assert.ok(results.slice(-KEEP_TOOL_RESULTS).every((message) => message.content.startsWith("out ")));
assert.equal(agent.messages.filter((message) => message.role === "assistant").length, 20);
assert.ok(agent.estimate <= promptLimit(runWindow) * TARGET_SHARE);
// The next request (one more tool call) keeps the cut: the start stays the same.
const more = [...run, { role: "assistant", content: "step 20" } as Message, { role: "tool", content: "out 20", tool_call_id: "t20" }];
const again = trimForContext(more, agent.state);
assert.equal(again.state.toolsCut, agent.state.toolsCut);
assert.deepEqual(again.messages.slice(0, agent.messages.length), agent.messages);

// Unknown window: never trimmed, whatever the length.
const open = trimForContext(conversation, freshState("question 1", null));
assert.equal(open.messages, conversation);
assert.equal(open.state.stage, 0);
// Fits: unchanged. Too long: down to the target share, stage kept.
const full = estimateTokens(conversation, 3.5);
assert.equal(trimForContext(conversation, freshState("question 1", full * 3)).messages, conversation);
const window = Math.ceil((full * 0.9 + answerRoom(full)) );
const cut = trimForContext(conversation, freshState("question 1", window));
assert.equal(cut.overflow, false);
assert.ok(cut.state.stage >= 1);
assert.ok(cut.estimate <= promptLimit(window) * TARGET_SHARE, `${cut.estimate} <= target`);
assert.equal(cut.state.trimmed, true);
// The next turn keeps the reached stage, so the prompt's start stays the same.
const longer = [...conversation, { role: "assistant", content: "short" }, { role: "user", content: "question 12" }];
const next = trimForContext(longer, cut.state);
assert.equal(next.state.stage, cut.state.stage);
assert.deepEqual(next.messages.slice(0, 6), cut.messages.slice(0, 6));
// Even the kept part too long: overflow.
assert.equal(trimForContext(conversation, freshState("question 1", 2000)).overflow, true);

// After a reply: the server's count corrects the estimate; a length stop is kept.
const after = afterReply(freshState("q", 8192), 7000, 2000, "length", 1800);
assert.deepEqual([after.charsPerToken, after.used, after.cut], [3.5, 2000, true]);
assert.equal(afterReply(after, 7000, null, "stop", 1900).used, 1900);

// The window as local servers report it.
const replies: Record<string, unknown> = {};
const server = createServer((req, res) => {
	const body = replies[req.url ?? ""];
	res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
	res.end(JSON.stringify(body ?? { error: "not found" }));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
	const v1 = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
	assert.equal(await serverWindow(v1, "m"), null);
	replies["/api/ps"] = { models: [{ name: "m", context_length: 8192 }] };
	assert.equal(await serverWindow(v1, "m"), 8192);
	replies["/v1/models"] = { data: [{ id: "m", meta: { n_ctx: 32768 } }] };
	assert.equal(await serverWindow(v1, "m"), 32768);
	replies["/slots"] = [{ id: 0, n_ctx: 40960 }];
	assert.equal(await serverWindow(v1, "m"), 40960);
	replies["/props"] = { default_generation_settings: { n_ctx: 65536 } };
	assert.equal(await serverWindow(v1, "m"), 65536);
} finally {
	server.close();
}

console.log("nbcontext.test.ts: ok");
