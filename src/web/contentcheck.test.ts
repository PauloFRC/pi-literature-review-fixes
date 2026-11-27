/** Offline tests for src/web/contentcheck.ts (the notepad's content check). */
import assert from "node:assert/strict";
import type { LibraryPaper, PaperIndex } from "../corpus.ts";
import { checkPrompt, gateVerdict, missingNumbers, numberPassages, numbersOf, quotePhrase, runCheck } from "./contentcheck.ts";

const passages = [
	{ page: 3, text: "Landsat 5 (TM) images do not have a panchromatic band, however the 30 m bands are down-sampled to 15 m by bilinear interpolation." },
	{ page: 5, text: "A total of 502 satellite-derived shorelines were extracted between 1987 and 2018, with a RMSE of 7.2 m." },
];

// Numbers: two digits or more, decimals, thousands; single digits are left out.
assert.deepEqual(numbersOf("5,000 pixels from 5 sites, RMSE 7.2m, 10-fold, Landsat 7,8 in 2018"), ["5000", "7.2", "10", "2018"]);
assert.deepEqual(missingNumbers("502 shorelines between 2000 and 2018", [passages[1].text], [passages[0].text, passages[1].text]), [{ value: "2000", inPaper: false }]);
assert.deepEqual(missingNumbers("down-sampled to 15 m, RMSE 7.2", [passages[1].text], [passages[0].text, passages[1].text]), [{ value: "15", inPaper: true }]);

// The prompt numbers the passages from 1.
assert.match(checkPrompt("a  statement", passages), /\[2\] \(page 5\) A total of 502[\s\S]*Statement from the notes: a statement$/);

// A verdict with a quote that stands in the named passage passes.
assert.deepEqual(gateVerdict("VERDICT: SUPPORTED\nEXCERPT: 2\nQUOTE: \"A total of 502 satellite-derived shorelines were extracted\"", passages), { verdict: "supported", cited: 1, quote: "A total of 502 satellite-derived shorelines were extracted" });
assert.equal(gateVerdict("VERDICT: CONTRADICTED\nEXCERPT: [1]\nQUOTE: do not have a panchromatic band", passages)?.verdict, "contradicted");
// The quote stands in another passage than the one named: the verdict moves there.
assert.equal(gateVerdict("VERDICT: SUPPORTED\nEXCERPT: 1\nQUOTE: with a RMSE of 7.2 m", passages)?.cited, 1);
// No such quote, no passage, too short a quote: not found, with the reason.
assert.deepEqual(gateVerdict("VERDICT: SUPPORTED\nEXCERPT: 1\nQUOTE: the classifier reaches 99% accuracy", passages), { verdict: "not_found", cited: null, quote: "", withdrawn: "the model's quote is not in the paper's passages" });
assert.equal(gateVerdict("VERDICT: CONTRADICTED\nEXCERPT: 7\nQUOTE:", passages)?.verdict, "not_found");
assert.equal(gateVerdict("VERDICT: SUPPORTED\nEXCERPT: 2\nQUOTE: 502", passages)?.withdrawn, "the model named no passage of the paper");
assert.deepEqual(gateVerdict("VERDICT: NOT_FOUND\nEXCERPT: 0\nQUOTE:", passages), { verdict: "not_found", cited: null, quote: "" });
// No verdict line at all.
assert.equal(gateVerdict("The statement seems right.", passages), null);

// The highlight phrase: the first run of plain words.
assert.equal(quotePhrase("Landsat 5 (TM) images do not have a panchromatic band, however"), "images do not have a panchromatic band");
assert.equal(quotePhrase("a RMSE of 7.2 m"), null);

// A short note of numbers gets the passage that holds them.
const vector = [1, 0];
const index: PaperIndex = { schema: 3, sha256: "x", embedding_model: "m", chunking: "c", paper: { key: "doi:10.1/x", title: "T", authors: ["A"], year: "2019", doi: "10.1/x", arxiv_id: "" }, chunks: passages.map((passage, id) => ({ id, page: passage.page, text: passage.text, embedding: id === 0 ? [1, 0] : [0, 1], phrase_words: 0 })) };
const first = [{ id: 1, paper: index.paper, page: 3, score: 1, text: passages[0].text }];
assert.deepEqual(numberPassages("502 shorelines 1987 and 2018", first, [index]).map((chunk) => chunk.page), [5]);
assert.deepEqual(numberPassages("the 30 m bands", first, [index]), []);

// The whole pass with a stand-in model: verdict, verified quote, numbers.
const paper: LibraryPaper = { file: "/x/vos.pdf", base: "vos", key: "doi:10.1/x", entry: { title: "CoastSat", authors: ["Vos"], year: "2019", doi: "10.1/x", arxiv_id: "" } as LibraryPaper["entry"] };
let prompts = 0;
const deps = {
	pool: async () => [paper],
	indexes: async () => [index],
	embed: async (texts: string[]) => texts.map(() => vector),
	generate: async (_system: string, user: string) => { prompts += 1; return prompts === 1 ? "I think it is fine." : `VERDICT: SUPPORTED\nEXCERPT: ${user.includes("[2] (page 5)") ? 2 : 1}\nQUOTE: 502 satellite-derived shorelines were extracted between 1987 and 2018`; },
};
const result = await runCheck("502 satellite derived shoreline between 1987 and 2021", ["vos"], deps);
assert.equal(prompts, 2); // the unreadable first reply was asked for again
assert.equal(result.verdict, "supported");
assert.equal(result.passages[result.cited ?? -1].page, 5);
assert.equal(result.passages[result.cited ?? -1].base, "vos");
assert.deepEqual(result.numbers, [{ value: "2021", inPaper: false }]);
await assert.rejects(runCheck("a statement here", ["other"], deps), /not in the library/);

console.log("contentcheck tests passed");
