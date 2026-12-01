/**
 * Offline tests of the BibTeX export: parsing the registry's answer,
 * keys in the Google Scholar form, tidying, copies merged, fallback from
 * the library record, key clashes.
 * Run: node src/bibtex.test.ts
 */

import assert from "node:assert/strict";
import { bibtexFor, type BibPaper, fieldOf, parseBibtex, protectTitle, recordEntry, scholarKey } from "./bibtex.ts";

// As doi.org answers (one line, bare month).
const BALDE = " @article{Balde_2022, title={Low Power Environmental Image Sensors for Remote Photogrammetry}, volume={22}, ISSN={1424-8220}, url={http://dx.doi.org/10.3390/s22197617}, DOI={10.3390/s22197617}, number={19}, journal={Sensors}, publisher={MDPI AG}, author={Balde, Alpha Yaya and Bergeret, Emmanuel and Cajal, Denis and Toumazet, Jean-Pierre}, year={2022}, month=Oct, pages={7617} }";
const BLANCH = " @article{Blanch_2023, title={Fixed photogrammetric systems for natural‐hazard monitoring with high spatio-temporal resolution}, volume={23}, DOI={10.5194/nhess-23-3285-2023}, number={10}, journal={Natural Hazards and Earth System Sciences}, publisher={Copernicus GmbH}, author={Blanch, Xabier and Guinau, Marta}, year={2023}, month=June, pages={3285–3303} }";
const BRUNO = " @article{Bruno_2020, title={A COMPARISON OF LOW-COST CAMERAS & <i>MORE</i>}, journal={The International Archives}, author={Bruno, N. and Thoeni, K.}, year={2020}, pages={1033–1040} }";

const parsed = parseBibtex(BALDE)[0];
assert.equal(parsed.type, "article");
assert.equal(parsed.key, "Balde_2022");
assert.deepEqual(parsed.fields.find(([name]) => name === "month"), ["month", "Oct"]);
assert.equal(parsed.fields.length, 12);

// Keys: surname + year + first title word that is not a filler word.
assert.equal(scholarKey("Balde, Alpha Yaya", "2022", "Low Power Environmental"), "balde2022low");
assert.equal(scholarKey("Bruno, N.", "2020", "A COMPARISON OF LOW-COST CAMERAS"), "bruno2020comparison");
assert.equal(scholarKey("Andreas Kääb", "2019", "The river ice"), "kaab2019river");

// Capitals inside words are protected; plain words stay.
assert.equal(protectTitle("Influence of System-Scale Change on Co-Alignment"), "Influence of {System-Scale} Change on {Co-Alignment}");
assert.equal(protectTitle("MEMI: change detection with Sentinel-2."), "{MEMI}: change detection with {Sentinel-2}.");
assert.equal(protectTitle("Already {Braced} title"), "Already {Braced} title");

const registry: Record<string, string> = { "10.3390/s22197617": BALDE, "10.5194/nhess-23-3285-2023": BLANCH, "10.1/bruno": BRUNO };
const asked: string[] = [];
const fetchBib = async (doi: string) => { asked.push(doi); return registry[doi] ?? null; };
const paper = (base: string, doi: string, extra: Partial<BibPaper> = {}): BibPaper => ({ base, title: "", authors: [], year: null, doi, arxiv_id: "", ...extra });

const out = await bibtexFor([
	paper("2023_Blanch_Fixed", "10.5194/nhess-23-3285-2023"),
	paper("2022_Balde_C11", "10.3390/s22197617"),
	paper("2023_Blanch_c33_Fixed", "10.5194/NHESS-23-3285-2023"),
	paper("2020_Bruno", "10.1/bruno"),
	paper("2024_Guccione_C6_Proficient_Calibration", ""),
	paper("2021_Smith_gone", "10.9/unknown", { title: "Smith paper", authors: ["Jo Smith"], year: "2021" }),
], fetchBib);

// One entry per DOI (case ignored), sorted by key; the copy is named.
assert.deepEqual(out.entries.map((entry) => entry.key), ["balde2022low", "blanch2023fixed", "bruno2020comparison", "guccione2024proficient", "smith2021smith"]);
assert.deepEqual(out.entries.find((entry) => entry.key === "blanch2023fixed")?.bases, ["2023_Blanch_Fixed", "2023_Blanch_c33_Fixed"]);
assert.equal(asked.length, 4);
assert.deepEqual(out.entries.map((entry) => entry.from), ["registry", "registry", "registry", "record", "record"]);

const balde = out.entries[0].text;
assert.match(balde, /^@article\{balde2022low,/);
assert.match(balde, /month\s+= oct/);
assert.match(balde, /doi\s+= \{10\.3390\/s22197617\}/);
assert.doesNotMatch(balde, /url|ISSN|issn|publisher/);
const blanch = out.entries[1].text;
assert.match(blanch, /pages\s+= \{3285--3303\}/);
assert.match(blanch, /month\s+= jun/);
assert.match(blanch, /natural-hazard/);
const bruno = out.entries[2].text;
assert.match(bruno, /title\s+= \{A \{COMPARISON\} \{OF\} \{LOW-COST\} \{CAMERAS\} \\& \{MORE\}\}/);
const guccione = out.entries[3].text;
assert.match(guccione, /^@misc\{guccione2024proficient,/);
assert.match(guccione, /year\s+= \{2024\}/);
assert.match(out.entries[4].text, /author\s+= \{Jo Smith\}/);
assert.ok(out.text.endsWith("}\n"));

// Clashes get a, b in DOI order.
const clash = await bibtexFor([
	paper("x", "10.2/b", { title: "Water levels", authors: ["Ann Lee"], year: "2020" }),
	paper("y", "10.2/a", { title: "Water depth", authors: ["Ann Lee"], year: "2020" }),
], async () => null);
assert.deepEqual(clash.entries.map((entry) => [entry.key, entry.doi]), [["lee2020watera", "10.2/a"], ["lee2020waterb", "10.2/b"]]);

// Nested markup leaves no tag behind.
assert.equal(fieldOf(recordEntry(paper("nested", "", { title: "Rivers <<i>i>from<</i>/i> space" })), "title"), "Rivers from space");
console.log("bibtex tests passed");
