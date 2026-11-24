// Standalone and offline: node src/migrate.test.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectionDir, listCollections } from "./collections.ts";
import { migrateStore } from "./migrate.ts";
import { listNotebookEntries } from "./notebook.ts";
import { listNoteEntries, noteImagePath, readNote } from "./notes.ts";

const store = mkdtempSync(join(tmpdir(), "plr-migrate-"));
const put = (path: string, body: string | Buffer) => {
	mkdirSync(join(store, path, ".."), { recursive: true });
	writeFileSync(join(store, path), body);
};
const png = (fill: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20, fill)]);
try {
	// Nothing to move: nothing is written.
	assert.deepEqual(migrateStore(store, []), { notes: 0, notebooks: 0, collections: 0, merged: 0, failed: [] });
	assert.deepEqual(readdirSync(store), []);

	// The old layout: two copies of one paper with a note each, a paper
	// without a record, a notebook folder, two collections (one empty).
	const doi = "10.1016/j.envsoft.2019.104528";
	const vosA = { base: "2019_Vos_C650", doi, title: "CoastSat: a toolkit", authors: ["Kilian Vos"], year: "2019", file: "/a/2019_Vos_C650.pdf" };
	const vosB = { ...vosA, base: "2019_Vos_C650_", file: "/b/2019_Vos_C650_.pdf" };
	const du = { base: "Du_2016", doi: "10.3390/rs8040354", title: "Water bodies", authors: ["Yun Du"], year: "2016" };
	put("notes/2019_Vos_C650/notes.md", `---\npaper: "2019_Vos_C650"\ndoi: "${doi}"\ntitle: "CoastSat: a toolkit"\nbackground: "blank"\n---\n\nfirst copy\n\n![a](img/p4-1.png "page 4")\n`);
	put("notes/2019_Vos_C650/img/p4-1.png", png(1));
	put("notes/2019_Vos_C650_/notes.md", `---\npaper: "2019_Vos_C650_"\ndoi: "${doi}"\n---\n\nsecond copy\n\n![b](img/p4-1.png "page 4")\n`);
	put("notes/2019_Vos_C650_/img/p4-1.png", png(2));
	put("notes/scan 3/notes.md", "---\npaper: \"scan 3\"\n---\n\nloose\n");
	put("notebooks/2019_Vos_C650/vos_2019.py", "import marimo\napp = marimo.App()\n");
	put("notebooks/2019_Vos_C650/.paper.json", JSON.stringify({ paper: "2019_Vos_C650", doi, title: "CoastSat: a toolkit" }));
	put("notebooks/2019_Vos_C650_/vos_2019.py", "import marimo\napp = marimo.App()\n# other\n");
	put("notebooks/2019_Vos_C650_/.paper.json", JSON.stringify({ paper: "2019_Vos_C650_", doi }));
	const members = [{ base: "Du_2016", doi: du.doi }, { base: "2019_Vos_C650", doi }];
	put("collections/du2016-vos2019/collection.json", JSON.stringify({ name: "Du 2016 · Vos 2019", papers: members, created: "2026-11-22T10:00:00.000Z", updated: "2026-11-22T10:00:00.000Z" }));
	put("collections/du2016-vos2019/notes.md", "---\ncollection: \"du2016-vos2019\"\n---\n\nshared\n");
	put("collections/du2016-vos2019/img/pasted-1.png", png(3));
	put("collections/du2016-vos2019/notebook/du_2016.py", "import marimo\napp = marimo.App()\n");
	put("collections/gorelick/collection.json", JSON.stringify({ name: "Gorelick", papers: [{ base: "g" }], created: "2026-11-20T10:00:00.000Z" }));

	const result = migrateStore(store, [vosA, vosB, du], new Date("2026-11-24T12:00:00Z"));
	assert.deepEqual(result, { notes: 3, notebooks: 2, collections: 2, merged: 1, failed: [] });

	// One folder for both copies of the paper: one note, the second below the first.
	const dir = "2019_Vos_CoastSat_a_toolkit";
	const note = readNote(store, vosB)?.markdown ?? "";
	assert.match(note, /first copy\n\n!\[a\]\(img\/p4-1\.png "page 4"\)\n\n---\n\n## Notes from "2019\\_Vos\\_C650\\_"\n\nsecond copy\n\n!\[b\]\(img\/p4-2\.png "page 4"\)\n$/);
	assert.deepEqual(readFileSync(noteImagePath(store, dir, "p4-1.png")!), png(1));
	assert.deepEqual(readFileSync(noteImagePath(store, dir, "p4-2.png")!), png(2));
	assert.deepEqual(JSON.parse(readFileSync(join(store, "papers", dir, "paper.json"), "utf8")).bases, ["2019_Vos_C650", "2019_Vos_C650_"]);
	assert.deepEqual(listNoteEntries(store).map((entry) => entry.dir).sort(), [dir, "scan_3"]);
	// Both notebooks are there, the second under a free name.
	assert.deepEqual(listNotebookEntries(store).map((entry) => [entry.dir, entry.files.sort()]), [[dir, ["vos_2019.py", "vos_2019_2.py"]]]);
	assert.match(readFileSync(join(store, "papers", dir, "notebooks", "vos_2019_2.py"), "utf8"), /# other/);

	// The collection keeps its id, gets a readable folder, notes/ and notebooks/.
	assert.deepEqual(listCollections(store).map((entry) => entry.id), ["du2016-vos2019"]);
	const folder = collectionDir(store, "du2016-vos2019")!;
	assert.equal(folder, join(store, "collections", "2026-11-22_Du_Vos"));
	assert.match(readFileSync(join(folder, "notes", "notes.md"), "utf8"), /shared/);
	assert.ok(existsSync(join(folder, "notes", "img", "pasted-1.png")));
	assert.ok(existsSync(join(folder, "notebooks", "du_2016.py")));
	assert.equal(collectionDir(store, "gorelick"), null);

	// Nothing was deleted: the old folders are set aside, a log says what went where.
	assert.ok(!existsSync(join(store, "notes")));
	assert.ok(!existsSync(join(store, "notebooks")));
	assert.deepEqual(readdirSync(join(store, "system", "old-layout", "notes")).sort(), ["2019_Vos_C650", "2019_Vos_C650_", "scan 3"]);
	assert.match(readFileSync(join(store, "system", "old-layout", "notes", "2019_Vos_C650_", "notes.md"), "utf8"), /second copy/);
	assert.deepEqual(readdirSync(join(store, "system", "old-layout", "collections")).sort(), ["du2016-vos2019", "gorelick"]);
	const log = readFileSync(join(store, "system", "migration.log"), "utf8");
	assert.match(log, /notes\/2019_Vos_C650_ -> .*added below the note already there/);
	assert.match(log, /collections\/gorelick -> \(empty, not carried over\)/);
	assert.deepEqual(readdirSync(store).sort(), ["collections", "papers", "system"]);

	// A second run finds nothing to do and changes nothing.
	assert.deepEqual(migrateStore(store, [vosA, vosB, du]), { notes: 0, notebooks: 0, collections: 0, merged: 0, failed: [] });
	assert.equal(readNote(store, vosA)?.markdown, note);

	// An interrupted run (copied and marked, not yet set aside) is not copied twice.
	put("notes/late/notes.md", "---\npaper: \"late\"\n---\n\nlate\n");
	put("notes/late/.moved", "somewhere\n");
	assert.equal(migrateStore(store, []).notes, 0);
	assert.ok(existsSync(join(store, "system", "old-layout", "notes", "late", "notes.md")));
	assert.ok(!existsSync(join(store, "papers", "late")));
} finally {
	rmSync(store, { recursive: true, force: true });
}
console.log("migrate.test.ts: ok");
