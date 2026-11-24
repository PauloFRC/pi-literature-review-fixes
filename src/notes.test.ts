/** Offline tests for src/notes.ts (paper notes on disk). */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deletePaperNote, findNoteDir, imageType, listNoteEntries, notedBases, noteFolderByDir, noteImagePath, readNote, saveNoteImage, writeNote } from "./notes.ts";

const store = mkdtempSync(join(tmpdir(), "plr-notes-"));
try {
	const paper = { base: "Blanch_2026_hess-30-797-2026", doi: "10.5194/hess-30-797-2026", title: "AI image-based method", authors: ["Xabier Blanch"], year: "2026", file: "/pdfs/Blanch_2026_hess-30-797-2026.pdf" };
	// The paper's folder is named from its record, the note lies in notes/.
	const dir = "2026_Blanch_AI_image_based_method";
	assert.equal(readNote(store, paper), null);
	assert.deepEqual(notedBases(store), []);

	// Saved in the canonical form; front matter from the library, not the page.
	const saved = writeNote(store, paper, "---\npaper: \"forged\"\n---\n# Method\n\nCameras *four*\n", "grid");
	assert.equal(saved.dir, dir);
	const file = readFileSync(join(store, "papers", dir, "notes", "notes.md"), "utf8");
	assert.deepEqual(JSON.parse(readFileSync(join(store, "papers", dir, "paper.json"), "utf8")).bases, [paper.base]);
	assert.match(file, /^---\npaper: "Blanch_2026_hess-30-797-2026"\ndoi: "10\.5194\/hess-30-797-2026"\ntitle: "AI image-based method"\nbackground: "grid"\nupdated: "/);
	assert.match(file, /\n# Method\n\nCameras \*four\*\n$/);
	const note = readNote(store, paper);
	assert.equal(note?.markdown, "# Method\n\nCameras *four*\n");
	assert.equal(note?.background, "grid");
	assert.deepEqual(notedBases(store), [paper.base]);

	// Images: checked by their bytes, numbered per page.
	const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
	assert.equal(saveNoteImage(store, paper, png, 4).src, "img/p4-1.png");
	assert.equal(saveNoteImage(store, paper, png, 4).src, "img/p4-2.png");
	assert.equal(saveNoteImage(store, paper, png, null).src, "img/pasted-1.png");
	assert.throws(() => saveNoteImage(store, paper, Buffer.from("<svg onload=alert(1)>............"), 1), /not a PNG/);
	assert.equal(imageType(Buffer.from("GIF89a..........")), "gif");
	assert.ok(noteImagePath(store, dir, "p4-1.png"));
	assert.equal(noteImagePath(store, dir, "../notes.md"), null);
	assert.equal(noteImagePath(store, "..", "p4-1.png"), null);
	assert.equal(noteImagePath(store, dir, "p9-1.png"), null);

	assert.ok(existsSync(join(store, "papers", dir, "notes", "img", "p4-1.png")));

	// A renamed PDF and a second copy of the paper share the note (same DOI).
	const renamed = { ...paper, base: "Blanch et al 2026", file: "/other/Blanch et al 2026.pdf" };
	assert.equal(findNoteDir(store, renamed), dir);
	assert.equal(readNote(store, renamed)?.markdown, "# Method\n\nCameras *four*\n");
	assert.equal(writeNote(store, renamed, "# Method\n\nCameras *five*\n", "blank").dir, dir);
	assert.equal(readNote(store, paper)?.markdown, "# Method\n\nCameras *five*\n");
	assert.deepEqual(notedBases(store).sort(), ["Blanch et al 2026", paper.base]);
	const facts = JSON.parse(readFileSync(join(store, "papers", dir, "paper.json"), "utf8"));
	assert.deepEqual(facts.pdfs, ["/pdfs/Blanch_2026_hess-30-797-2026.pdf", "/other/Blanch et al 2026.pdf"]);
	// Another paper with a like name gets a folder of its own.
	const other = { base: "x", doi: "10.1/other", title: "AI image-based method", authors: ["Blanch"], year: "2026" };
	assert.equal(findNoteDir(store, other), null);
	assert.equal(writeNote(store, other, "other", "blank").dir, `${dir}_2`);
	// A PDF without a record is its own paper; a record found later keeps the folder.
	const loose = { base: "scan 3" };
	assert.equal(writeNote(store, loose, "loose", "blank").dir, "scan_3");
	assert.equal(findNoteDir(store, { base: "scan 3", doi: "10.1/found", title: "Found", authors: ["Lee"], year: "2020" }), "scan_3");
	assert.equal(findNoteDir(store, { base: "scan 4" }), null);

	// History list: folder, paper, copies, image count; delete only listed folders.
	const listed = listNoteEntries(store).find((entry) => entry.dir === dir)!;
	assert.deepEqual([listed.paper, listed.bases, listed.images], ["Blanch et al 2026", [paper.base, "Blanch et al 2026"], 3]);
	assert.equal(noteFolderByDir(store, ".."), null);
	assert.equal(noteFolderByDir(store, "../notes"), null);
	assert.equal(deletePaperNote(store, "nope"), false);
	assert.equal(deletePaperNote(store, dir), true);
	// With its note gone and nothing else in it, the paper folder goes too.
	assert.ok(!existsSync(join(store, "papers", dir)));
	assert.deepEqual(listNoteEntries(store).map((entry) => entry.dir).sort(), [`${dir}_2`, "scan_3"]);
} finally {
	rmSync(store, { recursive: true, force: true });
}
console.log("notes ok");
