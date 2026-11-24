/** Offline tests for src/collections.ts and the collection parts of notes.ts and notebook.ts. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanCollectionName, cleanMembers, collectionDir, collectionKey, collectionSlug, createCollection, deleteCollection, isCollectionKey, listCollections, readCollection, updateCollection } from "./collections.ts";
import { collectionNoteHome, exportNoteIn, noteImagePath, readNoteIn, saveNoteImageIn, writeNoteIn } from "./notes.ts";
import { collectionAgentsMarkdown, collectionHeadMarkdown, collectionMethodsText, collectionStem, HEAD_MARK, readLlmContext, starterNotebookOf, withHeadMarkdown, writeLlmContext } from "./notebook.ts";
import { safeHref } from "./notemd.ts";

// Names, ids, keys.
assert.equal(cleanCollectionName("  Shoreline   methods \n"), "Shoreline methods");
assert.equal(cleanCollectionName(42), "");
assert.equal(collectionSlug("Küsten-Methoden: Vos & Calvillo"), "kusten-methoden-vos-calvillo");
assert.equal(collectionSlug("Straße"), "strasse");
assert.equal(collectionSlug("!!!"), "collection");
assert.equal(isCollectionKey("@shoreline"), true);
assert.equal(isCollectionKey("@../x"), false);
assert.equal(isCollectionKey("Vos_2023"), false);
assert.equal(collectionKey("a-1"), "@a-1");
assert.equal(collectionDir("/s", "../etc"), null);
assert.deepEqual(cleanMembers([{ base: "a", doi: "10.1/x" }, { base: "a" }, { base: "" }, "b", { base: "b", title: "B", extra: 1 }]), [{ base: "a", doi: "10.1/x" }, { base: "b", title: "B" }]);

const store = mkdtempSync(join(tmpdir(), "plr-colls-"));
try {
	assert.deepEqual(listCollections(store), []);
	const now = new Date("2026-11-20T10:00:00Z");
	const papers = [{ base: "Vos_2023", doi: "10.1038/s43247-023-01001-2", title: "Benchmarking" }, { base: "Calvillo_2024", doi: "10.3390/rs16010001" }];
	const made = createCollection(store, "Shoreline methods", papers, now);
	assert.equal(made.id, "shoreline-methods");
	assert.equal(made.created, now.toISOString());
	// The folder is named after the day and the members, not after the id.
	const folder = join(store, "collections", "2026-11-20_Vos_2023_Calvillo_2024");
	assert.equal(collectionDir(store, made.id), folder);
	assert.equal(JSON.parse(readFileSync(join(folder, "collection.json"), "utf8")).id, "shoreline-methods");
	assert.equal(collectionDir(store, "nope"), null);
	// The same name again gets its own id.
	assert.equal(createCollection(store, "Shoreline methods", [papers[0]], now).id, "shoreline-methods-2");
	assert.throws(() => createCollection(store, "  ", papers), /needs a name/);
	// A given stem makes the id, a given folder name the folder; the name stays the title.
	const stemmed = createCollection(store, "Vos et al. 2023 · Calvillo 2024", papers, now, "Vos2023-Calvillo2024", "2026-11-20_Vos_Calvillo");
	assert.equal(stemmed.id, "vos2023-calvillo2024");
	assert.equal(collectionDir(store, stemmed.id), join(store, "collections", "2026-11-20_Vos_Calvillo"));
	// A taken folder name gets "_2"; an unsafe one is not used.
	const again = createCollection(store, "Again", papers, now, "again", "2026-11-20_Vos_Calvillo");
	assert.equal(collectionDir(store, again.id), join(store, "collections", "2026-11-20_Vos_Calvillo_2"));
	const unsafe = createCollection(store, "Unsafe", [papers[1]], now, "unsafe", "../x");
	assert.equal(collectionDir(store, unsafe.id), join(store, "collections", "2026-11-20_Calvillo_2024"));
	deleteCollection(store, again.id);
	deleteCollection(store, unsafe.id);
	assert.equal(stemmed.name, "Vos et al. 2023 · Calvillo 2024");
	deleteCollection(store, stemmed.id);
	assert.throws(() => createCollection(store, "Empty", []), /at least one paper/);
	assert.deepEqual(listCollections(store).map((coll) => coll.id), ["shoreline-methods", "shoreline-methods-2"]);

	// Renamed PDF: found again by its DOI, written back.
	const live = { bases: new Set(["Vos_2023_renamed", "Calvillo_2024"]), byDoi: new Map([["10.1038/s43247-023-01001-2", "Vos_2023_renamed"]]) };
	assert.deepEqual(readCollection(store, made.id, live)?.papers.map((paper) => paper.base), ["Vos_2023_renamed", "Calvillo_2024"]);
	assert.deepEqual(readCollection(store, made.id)?.papers.map((paper) => paper.base), ["Vos_2023_renamed", "Calvillo_2024"]);

	// Update: name and members; the id stays.
	const later = updateCollection(store, made.id, { name: "Coast", papers: [{ base: "Calvillo_2024" }] }, new Date("2026-11-21T00:00:00Z"));
	assert.equal(later.id, made.id);
	assert.equal(later.name, "Coast");
	assert.deepEqual(later.papers, [{ base: "Calvillo_2024" }]);
	assert.throws(() => updateCollection(store, made.id, { papers: [] }), /at least one paper/);
	assert.throws(() => updateCollection(store, "nope", { name: "x" }), /no such collection/);

	// Notes of a collection: in its folder, page names it "@<id>", front matter from the collection.
	const home = collectionNoteHome(store, later);
	assert.equal(home.dir, "@shoreline-methods");
	assert.equal(readNoteIn(home), null);
	writeNoteIn(home, "Vos vs Calvillo [Vos, p. 4](#pdf=Vos_2023_renamed&page=4)\n", "lined");
	const text = readFileSync(join(folder, "notes", "notes.md"), "utf8");
	assert.match(text, /^---\ncollection: "shoreline-methods"\nname: "Coast"\npapers: "Calvillo_2024"\nbackground: "lined"\n/);
	assert.match(readNoteIn(home)?.markdown ?? "", /\(#pdf=Vos_2023_renamed&page=4\)/);
	const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
	assert.equal(saveNoteImageIn(home, png, 3).src, "img/p3-1.png");
	assert.equal(noteImagePath(store, "@shoreline-methods", "p3-1.png"), join(folder, "notes", "img", "p3-1.png"));
	assert.equal(noteImagePath(store, "@../x", "p3-1.png"), null);
	const html = exportNoteIn(home, "html");
	assert.equal(html?.name, "Coast - notes.html");
	assert.doesNotMatch(html?.body ?? "", /#pdf=/);
	assert.match(exportNoteIn(home, "md")?.body ?? "", /^---\ncollection: "shoreline-methods"/);

	// Page links of a collection's note pass the link check; others do not.
	assert.equal(safeHref("#pdf=Vos 2023 (a)&page=4"), "#pdf=Vos 2023 (a)&page=4");
	assert.equal(safeHref("#pdf=&page=4"), null);
	assert.equal(safeHref("#pdf=x&page=4&evil=1"), null);

	// Notebook: head lists every paper, sections per paper.
	const paperA = { base: "Vos_2023", title: "Benchmarking", authors: ["Vos, Kilian"], year: "2023", doi: "10.1038/x", pdf: "/p/vos.pdf" };
	const paperB = { base: "Cal_2024", title: "CoastSat", authors: ["Calvillo, A."], year: "2024", doi: "", pdf: "/p/cal.pdf" };
	const head = collectionHeadMarkdown("Coast", [{ paper: paperA, facts: { venue: "Comms E&E", citations: 12, checked: "2026-11-20T00:00:00Z" } }, { paper: paperB, facts: null }]);
	assert.match(head, /^# Coast\n\n### Benchmarking\n/);
	assert.match(head, /### CoastSat/);
	const starter = starterNotebookOf(head, [], "3.12");
	assert.ok(starter.includes(HEAD_MARK));
	assert.ok(starter.includes("    ### CoastSat"));
	assert.equal(withHeadMarkdown(starter, head), starter);
	assert.equal(collectionStem("Küsten Methoden"), "kusten_methoden");
	assert.equal(collectionStem("2024 set"), "collection_2024_set");
	const section = { title: "2 Methods", page: 3, text: "Otsu threshold" };
	assert.equal(collectionMethodsText("Coast", [{ paper: paperA, sections: [] }, { paper: paperB, sections: [] }]), "");
	const methods = collectionMethodsText("Coast", [{ paper: paperA, sections: [] }, { paper: paperB, sections: [section] }]);
	assert.match(methods, /^# The collection "Coast" this notebook works on\n\n## Paper 1 of 1\n\nTitle: CoastSat/);
	assert.match(methods, /### 2 Methods \(p\. 3\)\n\nOtsu threshold/);
	const agents = collectionAgentsMarkdown({ name: "Coast", notebook: "coast.py", papers: [{ paper: paperA, sections: [section] }, { paper: paperB, sections: [] }], note: "My note", parts: ["paper", "pdf", "sections", "note"] });
	assert.match(agents, /## Paper 1: Benchmarking/);
	assert.match(agents, /- PDF: `\/p\/vos\.pdf`/);
	assert.match(agents, /## The user's note on the collection\n\nMy note/);
	assert.doesNotMatch(agents, /## Rules/);

	// The saved choice per paper survives a round trip.
	const nbFolder = folder;
	writeLlmContext(nbFolder, { methods: true, sections: [], papers: [{ base: "Vos_2023", sections: [{ id: "s2", title: "2 Methods" }] }] });
	assert.deepEqual(readLlmContext(nbFolder)?.papers, [{ base: "Vos_2023", sections: [{ id: "s2", title: "2 Methods" }] }]);

	// Delete removes the folder with notes and notebooks.
	assert.equal(deleteCollection(store, made.id), true);
	assert.equal(existsSync(folder), false);
	assert.equal(deleteCollection(store, made.id), false);
	assert.deepEqual(listCollections(store).map((coll) => coll.id), ["shoreline-methods-2"]);
} finally {
	rmSync(store, { recursive: true, force: true });
}
console.log("collections tests passed");
