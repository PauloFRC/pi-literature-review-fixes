/** Offline tests for src/doilist.ts. Run: node src/doilist.test.ts */
import assert from "node:assert/strict";
import { lookupDoiList, parseDoiList } from "./doilist.ts";
import type { SourceRecord } from "./types.ts";

// Identifiers only, in any mix of separators and link forms.
assert.deepEqual(parseDoiList("10.3390/rs13081505, https://doi.org/10.3390/RS18010132; doi:10.5194/hess-30-797-2026.\narXiv:2101.00001v2")?.map((id) => id.doi), [
	"10.3390/rs13081505",
	"10.3390/rs18010132",
	"10.5194/hess-30-797-2026",
	"10.48550/arxiv.2101.00001",
]);
assert.equal(parseDoiList("(10.3390/rs13081505)")?.[0].doi, "10.3390/rs13081505");
// Duplicates collapse.
assert.equal(parseDoiList("10.3390/rs13081505 10.3390/RS13081505")?.length, 1);
// Any other word makes it a normal search request.
assert.equal(parseDoiList("sandbar detection 10.3390/rs13081505"), null);
assert.equal(parseDoiList("river depth"), null);
assert.equal(parseDoiList("   "), null);

// Lookup keeps the typed order and names what OpenAlex does not know.
const record = (doi: string, arxiv = ""): SourceRecord => ({ title: doi, authors: [], year: "2020", venue: "", doi, arxiv_id: arxiv, pdf_url: "", url: "", cites: 0, source: "openalex", abstract: "" });
const ids = parseDoiList("10.1000/b 10.1000/a 10.1000/missing 2101.00001")!;
const found = await lookupDoiList(ids, {
	byDoi: async (dois) => dois.filter((doi) => doi !== "10.1000/missing").reverse().map((doi) => record(doi)),
	byArxiv: async (list) => list.map((id) => record("", id)),
});
assert.deepEqual(found.records.map((r) => r.doi || r.arxiv_id), ["10.1000/b", "10.1000/a", "2101.00001"]);
assert.deepEqual(found.missing, ["10.1000/missing"]);
console.log("doilist tests passed");
