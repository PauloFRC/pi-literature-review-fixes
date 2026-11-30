/**
 * Offline tests of the notebook relay's log: line form and size limit.
 * Temp folder only.
 * Run: node src/web/relaylog.test.ts
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendRelayLog, logTime, relayLogLine, relayLogPath } from "./relaylog.ts";

const tmp = mkdtempSync(join(tmpdir(), "plr-relaylog-"));
const counts = { promptTokens: 15200, cachedTokens: 15190, promptMs: null, outputTokens: 4625, outputMs: null };
const at = new Date(2026, 10, 30, 0, 14, 7);

assert.equal(logTime(at), "2026-11-30 00:14:07");
assert.equal(relayLogPath("/store"), join("/store", "system", "logs", "notebook-relay.log"));
assert.equal(
	relayLogLine(at, "papers/2019_Vos/notebooks", "strata/qwen", { status: 200, outcome: "done", finish: "stop", counts, ms: 126000 }),
	"2026-11-30 00:14:07  papers/2019_Vos/notebooks  strata/qwen  200  done  finish=stop  15.2k in (15.2k cached)  4.6k out  126.0 s",
);
const empty = { promptTokens: null, cachedTokens: null, promptMs: null, outputTokens: null, outputMs: null };
assert.equal(
	relayLogLine(at, "nb", "m", { status: 502, outcome: "failed", finish: null, counts: empty, ms: 300, error: "fetch failed\nECONNREFUSED" }),
	"2026-11-30 00:14:07  nb  m  502  failed  0.3 s  fetch failed ECONNREFUSED",
);

// Appends, folder made on the way; past the limit the oldest half goes, cut at a line start.
const file = join(tmp, "system", "logs", "notebook-relay.log");
appendRelayLog(file, "first", 100);
appendRelayLog(file, "second", 100);
assert.equal(readFileSync(file, "utf8"), "first\nsecond\n");
for (let i = 0; i < 30; i++) appendRelayLog(file, `line ${String(i).padStart(2, "0")}`, 100);
const kept = readFileSync(file, "utf8");
assert.ok(kept.length <= 100, `kept ${kept.length}`);
assert.match(kept, /^line \d\d\n/);
assert.match(kept, /line 29\n$/);
// An unwritable place never throws.
appendRelayLog(join(file, "not-a-folder", "x.log"), "x");

console.log("relaylog.test.ts: ok");
