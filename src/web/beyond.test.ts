// Standalone and offline: node src/web/beyond.test.ts
import assert from "node:assert/strict";
import {
	fallbackWebQuery, gateMemoryAnswer, gateWebAnswer, hostOf, isAskSource, libraryQuestion, memoryPrompt, parseWebQuery, referenceMentions,
	stripIdentifiers, webAnswerPrompt,
} from "./beyond.ts";

assert.ok(isAskSource("memory"));
assert.ok(!isAskSource("model"));
assert.ok(!isAskSource(3));

// The rest of the library: the chat's paper titles go along with the question.
assert.equal(libraryQuestion(" why TOA? ", ["CoastSat"]), "why TOA? (The question is about the paper “CoastSat”.)");
assert.equal(libraryQuestion("q?", ["A", "A", " B "]), "q? (The question is about the papers “A”, “B”.)");
assert.equal(libraryQuestion("q?", []), "q?");

// Memory: the papers' labels come first, then the question.
assert.equal(memoryPrompt(" why TOA? ", ["Vos et al. 2019 · CoastSat"]), "The question is about this paper: Vos et al. 2019 · CoastSat.\n\nQuestion: why TOA?");
assert.match(memoryPrompt("q", ["A", "B"]), /^The question is about these papers:\n- A\n- B\n\nQuestion: q$/);
assert.equal(memoryPrompt("q", []), "Question: q");

// DOIs and web addresses written from memory are taken out.
const stripped = stripIdentifiers("See the catalogue (https://developers.google.com/earth-engine/x) and doi:10.1016/j.envsoft.2019.104528. Also www.example.org , fine.");
assert.equal(stripped.removed, 3);
assert.equal(stripped.text, "See the catalogue and. Also, fine.");
assert.equal(stripIdentifiers("Nothing to take out.").removed, 0);

// "Author (year)" mentions are found; plain years and sensor names are not.
assert.deepEqual(referenceMentions("Otsu (1979) and Vos et al. (2019) describe it; see also Lorensen and Cline 1987, and (Xu, 2006)."), ["Otsu (1979)", "Vos et al. (2019)", "Lorensen and Cline 1987", "Xu, 2006"]);
assert.deepEqual(referenceMentions("Since 2017 the collection is complete. Landsat 8 was launched in 2013. Sentinel 2015 data exist."), []);
assert.deepEqual(referenceMentions("Vos et al. (2019) again, Vos et al. (2019)."), ["Vos et al. (2019)"]);

const memory = gateMemoryAnswer("A likely reason is availability (Gorelick et al., 2017), see https://earthengine.google.com.\n");
assert.ok(memory);
assert.equal(memory.removed, 1);
assert.ok(!/https?:/.test(memory.prose));
assert.deepEqual(memory.mentions, ["Gorelick et al., 2017"]);
assert.equal(gateMemoryAnswer("  https://only.example/a  "), null);

// Web request: a plain line of 2 to 14 words, else the code's own.
assert.equal(parseWebQuery('"TOA reflectance vs surface reflectance Earth Engine shoreline".'), "TOA reflectance vs surface reflectance Earth Engine shoreline");
assert.equal(parseWebQuery("Query: Otsu threshold bimodal histogram\nBecause ..."), "Otsu threshold bimodal histogram");
assert.equal(parseWebQuery("word"), null);
assert.equal(parseWebQuery("see https://x.org for more"), null);
assert.equal(parseWebQuery("a b c d e f g h i j k l m n o p"), null);
assert.equal(fallbackWebQuery("Why do they use TOA reflectance and not BOA reflectance?", ["CoastSat: A Google Earth Engine-enabled Python toolkit"]), "TOA reflectance BOA CoastSat Google Earth Engine-enabled Python toolkit");

// Web answer: markers are renumbered by first use, links come from the hits only.
const hits = [
	{ url: "https://developers.google.com/earth-engine/datasets/s2", title: "Sentinel-2 SR", text: "Surface reflectance from 2017." },
	{ url: "ftp://files.example.org/x", title: "FTP", text: "x" },
	{ url: "https://www.github.com/kvos/CoastSat/issues/1", title: "", text: "TOA keeps it identical." },
];
assert.match(webAnswerPrompt("why?", hits), /^Web search results:\n\n\[1\] Sentinel-2 SR\nSurface reflectance from 2017\.\n\n\[2\] FTP\nx\n\n\[3\] github\.com\nTOA keeps it identical\.\n\nQuestion: why\?$/);
const web = gateWebAnswer("TOA is identical across missions [3]. SR starts in 2017 [1, 3] [2][9]. See https://evil.example/x .", hits);
assert.ok(web);
assert.equal(web.prose, "TOA is identical across missions [1]. SR starts in 2017 [2][1]. See.");
assert.deepEqual(web.links, [
	{ n: 1, url: "https://www.github.com/kvos/CoastSat/issues/1", title: "github.com", host: "github.com" },
	{ n: 2, url: "https://developers.google.com/earth-engine/datasets/s2", title: "Sentinel-2 SR", host: "developers.google.com" },
]);
assert.equal(web.invalid, 2);
assert.equal(gateWebAnswer("   ", hits), null);
assert.equal(hostOf("not a url"), "");

console.log("beyond.test.ts: ok");
