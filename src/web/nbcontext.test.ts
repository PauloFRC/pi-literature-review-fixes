/** Offline tests for src/web/nbcontext.ts (context window and staged
 * trimming of the notebook chat). */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterReply, answerRoom, applyStage, ANSWER_PLACEHOLDER, CODE_PLACEHOLDER, estimateTokens, firstQuestion, freshState, KEEP_TURNS, promptLimit, serverWindow, TARGET_SHARE, TOOL_PLACEHOLDER, trimForContext } from "./nbcontext.ts";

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
// Tool results shrink, their call id stays (call and result stay a pair).
const tools: Message[] = [{ role: "system", content: "S" }, { role: "user", content: "q1" }, { role: "tool", content: "long result", tool_call_id: "t1" }, ...Array.from({ length: KEEP_TURNS }, (_, i) => ({ role: "user", content: `q${i + 2}` }))];
assert.deepEqual((applyStage(tools, 1, 0) as Message[])[2], { role: "tool", content: TOOL_PLACEHOLDER, tool_call_id: "t1" });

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
