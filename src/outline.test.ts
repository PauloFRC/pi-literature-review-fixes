/** Offline tests for src/outline.ts (a paper's sections from its text). */
import assert from "node:assert/strict";
import { credible, headingKey, headingMarks, inheritTicks, locateMarks, refineTicks, pageSections, plainText, proposeTick, sectionsFromMarks } from "./outline.ts";

// Proposed ticks: method-like titles, never results or references.
assert.ok(proposeTick("2 Methods"));
assert.ok(proposeTick("Data and Methods"));
assert.ok(proposeTick("2.2 Pre-processing"));
assert.ok(proposeTick("Abstract"));
assert.ok(!proposeTick("3.2 Comparison to previous methods"));
assert.ok(!proposeTick("Results and discussion"));
assert.ok(!proposeTick("References"));
assert.ok(!proposeTick("2.3 Shoreline detection"));

// One key for "2.3. Shoreline detection" and "2.3 Shoreline Detection".
assert.equal(headingKey("2.3. Shoreline detection"), headingKey("Shoreline Detection"));
assert.equal(headingKey("IV. Results"), "results");

// Numbered heading lines, ascending only; running heads, list items and
// affiliations fall out.
const pages = [
	"Title of the paper\n1 Department of Geography, University of Somewhere\n1. Introduction\nWe study rivers.\nMore intro text here.",
	"2. Methods\nWe used Sentinel-2.\n2.1. Study area\nThe Ebro delta.\n2. Methods\nrepeated running head",
	"3. Results\nThe threshold was 0.1.\n1. A numbered list item in the results\nReferences\nSmith 2020.",
];
const marks = headingMarks(pages);
assert.deepEqual(marks.map((mark) => mark.title), ["1 Introduction", "2 Methods", "2.1 Study area", "3 Results", "References"]);
assert.deepEqual(marks.map((mark) => [mark.page, mark.level]), [[1, 1], [2, 1], [2, 2], [3, 1], [3, 1]]);

// Sections hold their own text up to the next heading, across pages.
const sections = sectionsFromMarks(pages, marks);
assert.equal(sections[0].text, "We study rivers. More intro text here.");
assert.equal(sections[1].text, "We used Sentinel-2.");
assert.equal(sections[2].text, "The Ebro delta. 2. Methods repeated running head");
assert.equal(sections[3].words, 12);
assert.ok(sections[1].preselect);
assert.ok(!sections[3].preselect);

// Bookmarks are found on their page (or the next) by their heading line.
const located = locateMarks(pages, [{ title: "Study area", level: 2, page: 2, line: null }, { title: "Results", level: 1, page: 2, line: null }, { title: "Nowhere", level: 1, page: 1, line: null }]);
assert.deepEqual(located.map((mark) => [mark.page, mark.line]), [[2, 2], [3, 0], [1, null]]);

// A ticked section ticks its subsections (not their results parts).
const ticked = inheritTicks([
	{ id: "s0", title: "2 Methods", level: 1, page: 1, words: 1, text: "", preselect: true },
	{ id: "s1", title: "2.1 Study area", level: 2, page: 1, words: 1, text: "", preselect: false },
	{ id: "s2", title: "3 Discussion", level: 1, page: 2, words: 1, text: "", preselect: false },
	{ id: "s3", title: "3.1 Limits", level: 2, page: 2, words: 1, text: "", preselect: false },
]);
assert.deepEqual(ticked.map((section) => section.preselect), [true, true, false, false]);

// A heading list with one section holding most of the words is not trusted.
assert.ok(!credible([{ id: "s0", title: "Introduction", level: 1, page: 1, words: 900, text: "", preselect: false }, { id: "s1", title: "x", level: 1, page: 2, words: 10, text: "", preselect: false }]));
assert.ok(credible(sections));

// Sharper ticks: gaps between ticked siblings filled, checking and place
// sections dropped with their subsections, nothing from the results on.
const sec = (title: string, level: number, preselect: boolean) => ({ id: title, title, level, page: 1, words: 1, text: "", preselect });
const refined = refineTicks([
	sec("Abstract", 1, true),
	sec("2 Methods", 1, true),
	sec("2.2 Pre-processing", 2, true),
	sec("2.3 Shoreline detection", 2, false),
	sec("2.3.1 Image classification", 3, false),
	sec("2.4 Post-processing", 2, true),
	sec("2.5 Validation", 2, true),
	sec("2.5.1 Uncertainty", 3, true),
	sec("2.6 In Situ Bathymetry", 2, true),
	sec("2.7 Notes", 2, false),
	sec("3 Results and discussion", 1, false),
	sec("3.1 Methodological framework", 2, true),
]);
assert.deepEqual(refined.filter((section) => section.preselect).map((section) => section.title), ["2 Methods", "2.2 Pre-processing", "2.3 Shoreline detection", "2.3.1 Image classification", "2.4 Post-processing"]);
// No second ticked sibling: nothing is filled in.
assert.deepEqual(refineTicks([sec("2.1 A", 2, true), sec("2.2 B", 2, false)]).map((section) => section.preselect), [true, false]);

// The page list and control characters.
assert.deepEqual(pageSections(["a b\nc", ""]).map((section) => [section.title, section.words]), [["Page 1", 3], ["Page 2", 0]]);
assert.equal(plainText("a\u0000b\u0007c"), "a b c");

console.log("outline.test.ts: ok");
