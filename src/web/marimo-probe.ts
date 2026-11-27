/**
 * Upgrade probe: does a marimo version still fit what this package relies
 * on? Run before raising MARIMO_VERSION:
 *
 *   node src/web/marimo-probe.ts            (the pinned version)
 *   node src/web/marimo-probe.ts 0.26.0     (a candidate)
 *
 * Needs uv and the network (uvx fetches marimo once). Checks, each PASS or
 * FAIL with what was seen:
 *  1. `marimo edit` still takes every flag marimoArgs passes;
 *  2. marimo reads our marimo.toml (relay address, model names, rules);
 *  3. the chat's system prompt still ends with the cells in
 *     <code_from_other_cells> exactly once (the relay's "cells last" and
 *     the trimming rely on it), with our rules in it;
 *  4. the chat endpoint still passes the cells into that prompt;
 *  5. `marimo check` exists (AGENTS.md tells agents to run it).
 * Exit code 1 when a check fails. A failed check 3 does no harm at run
 * time (the relay then leaves the request as marimo sent it), but the
 * notebook loses the cache benefit.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MARIMO_VERSION, marimoConfig } from "../notebook.ts";
import { MARIMO_AI_EXTRA, marimoArgs } from "./marimo.ts";

const version = process.argv[2] ?? MARIMO_VERSION;
const results: Array<{ name: string; ok: boolean; detail: string }> = [];
const check = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

function uvx(args: string[], env: NodeJS.ProcessEnv = process.env): string {
	return execFileSync("uvx", ["--with", MARIMO_AI_EXTRA, "--from", `marimo==${version}`, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 });
}

const work = mkdtempSync(join(tmpdir(), "plr-marimo-probe-"));
try {
	// 1. Flags of `marimo edit`.
	try {
		const help = uvx(["marimo", "edit", "--help"]);
		const flags = marimoArgs("x.py", 1, "t").filter((arg) => arg.startsWith("--") && arg !== "--with");
		const missing = flags.filter((flag) => !help.includes(flag));
		check("marimo edit flags", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : flags.join(" "));
	} catch (error) {
		check("marimo edit flags", false, String(error).slice(0, 300));
	}

	// 2. Our configuration file is read.
	try {
		mkdirSync(join(work, "marimo"), { recursive: true });
		const relay = "http://127.0.0.1:9/nb-llm/probe/v1";
		writeFileSync(join(work, "marimo", "marimo.toml"), marimoConfig({ relay, key: "probe-key", models: ["LLM", "LLM (thinking off)"], setupNames: ["mo", "np"] }));
		const shown = uvx(["marimo", "config", "show"], { ...process.env, XDG_CONFIG_HOME: work });
		const wanted = [relay, "openai_compatible/LLM", "The notebook's setup cell already imports mo, np"];
		const missing = wanted.filter((text) => !shown.includes(text));
		check("config read", missing.length === 0, missing.length ? `not in "marimo config show": ${missing.join(" | ")}` : "relay, models and rules in effect");
	} catch (error) {
		check("config read", false, String(error).slice(0, 300));
	}

	// 3 + 4. The chat prompt and the endpoint that builds it.
	const python = `
import inspect, json
out = {}
from marimo._server.ai import prompts
try:
    out["prompt"] = prompts.get_chat_system_prompt(custom_rules="PROBE-RULES", include_other_code="x = 1", mode="manual", session_id="probe")
except Exception as error:
    out["error"] = repr(error)
    out["signature"] = str(inspect.signature(prompts.get_chat_system_prompt))
try:
    import marimo._server.api.endpoints.ai as endpoint
    out["endpoint"] = inspect.getsource(endpoint).count("include_other_code")
except Exception as error:
    out["endpoint_error"] = repr(error)
print(json.dumps(out))
`;
	try {
		const out = JSON.parse(uvx(["python", "-c", python]).trim().split("\n").pop() ?? "{}") as { prompt?: string; error?: string; signature?: string; endpoint?: number; endpoint_error?: string };
		if (out.prompt) {
			const tags = out.prompt.match(/<code_from_other_cells>/g)?.length ?? 0;
			const atEnd = out.prompt.trimEnd().endsWith("<code_from_other_cells>\nx = 1\n</code_from_other_cells>");
			check("cells in the system prompt", tags === 1 && atEnd, `tag found ${tags} time(s)${atEnd ? ", at the end" : ", NOT at the end"}`);
			check("rules in the system prompt", out.prompt.includes("PROBE-RULES"), out.prompt.includes("PROBE-RULES") ? "present" : "missing");
		} else check("cells in the system prompt", false, `get_chat_system_prompt failed: ${out.error} ${out.signature ?? ""}`);
		check("chat endpoint passes the cells", (out.endpoint ?? 0) > 0, out.endpoint_error ?? `${out.endpoint ?? 0} use(s) of include_other_code`);
	} catch (error) {
		check("cells in the system prompt", false, String(error).slice(0, 300));
	}

	// 5. marimo check.
	try {
		writeFileSync(join(work, "nb.py"), "import marimo\n\napp = marimo.App()\n\n\n@app.cell\ndef _():\n    x = 1\n    return (x,)\n\n\nif __name__ == \"__main__\":\n    app.run()\n");
		uvx(["marimo", "check", join(work, "nb.py")]);
		check("marimo check", true, "runs on a clean notebook");
	} catch (error) {
		check("marimo check", false, String(error).slice(0, 300));
	}
} finally {
	rmSync(work, { recursive: true, force: true });
}

console.log(`marimo ${version}${version === MARIMO_VERSION ? " (pinned)" : ` (pinned: ${MARIMO_VERSION})`}`);
for (const result of results) console.log(`${result.ok ? "PASS" : "FAIL"}  ${result.name}: ${result.detail}`);
process.exit(results.every((result) => result.ok) ? 0 : 1);
