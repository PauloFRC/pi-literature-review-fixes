/**
 * Offline tests of finding a renamed PDF folder again and carrying the
 * store's records along (twins, paper.json), plus the config update.
 * Temp folders only.
 * Run: node src/folderfix.test.ts
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "plr-folderfix-"));
process.env.XDG_CONFIG_HOME = join(tmp, "config-home");
process.env.APPDATA = join(tmp, "config-home");
delete process.env.PI_LITERATURE_REVIEW_HOME;
delete process.env.PI_LITERATURE_REVIEW_PDF_FOLDERS;

const { metaPath, readTwin, writeTwin } = await import("./library.ts");
const { findMovedFolder, knownPdfPaths, movedPath, moveFolderRecords } = await import("./folderfix.ts");
const { addPdfFolder, lastDownloadDir, pdfFolders, replacePdfFolder, updateStoredConfig } = await import("./config.ts");
const { storePlaces } = await import("./store.ts");

const root = join(tmp, "store");
const pdf = (path: string) => { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, "%PDF-1.4 test"); };

assert.equal(movedPath("/a/b/c.pdf", "/a/b", "/a/x"), "/a/x/c.pdf");
assert.equal(movedPath("/a/bb/c.pdf", "/a/b", "/a/x"), "/a/bb/c.pdf");

// A library folder with PDFs (one in a subfolder) the store has records of.
const disk = join(tmp, "disk");
const lit = join(disk, "Literature");
const files = [join(lit, "a.pdf"), join(lit, "sub", "b.pdf"), join(lit, "c.pdf")];
for (const file of files) pdf(file);
for (const file of files) writeTwin(root, file, { title: file, doi: "10.1/x" });
const paperDir = join(storePlaces(root).papers, "2020_A_paper");
mkdirSync(paperDir, { recursive: true });
writeFileSync(join(paperDir, "paper.json"), JSON.stringify({ schema: 1, key: "doi:10.1/x", title: "A", authors: [], year: "2020", doi: "10.1/x", arxiv_id: "", bases: ["a"], pdfs: [files[0], "/elsewhere/a.pdf"] }));
// A sibling that shares one file name only: not the renamed folder.
pdf(join(disk, "Other", "a.pdf"));
assert.equal(knownPdfPaths(root).filter((path) => path.startsWith(lit)).length, 3);

// Present: nothing to find.
assert.equal(findMovedFolder(root, lit), null);

// Renamed in place: found by its files.
const renamed = join(disk, "Literature_WP1");
renameSync(lit, renamed);
assert.equal(findMovedFolder(root, lit), renamed);
// Already another library folder: never taken.
assert.equal(findMovedFolder(root, lit, [renamed]), null);

// A folder BELOW a renamed parent is found too.
assert.equal(findMovedFolder(root, join(lit, "sub")), join(renamed, "sub"));

// Records follow: twins re-keyed, paper.json paths rewritten.
const moved = moveFolderRecords(root, lit, renamed);
assert.deepEqual(moved, { twins: 3, papers: 1 });
assert.equal(existsSync(metaPath(root, files[0])), false);
assert.equal(readTwin(root, join(renamed, "sub", "b.pdf"))?.pdf_path, join(renamed, "sub", "b.pdf"));
const facts = JSON.parse(readFileSync(join(paperDir, "paper.json"), "utf8"));
assert.deepEqual(facts.pdfs, [join(renamed, "a.pdf"), "/elsewhere/a.pdf"]);

// Gone without a trace (no sibling holds the files): not found.
renameSync(renamed, join(tmp, "away"));
assert.equal(findMovedFolder(root, renamed), null);
// Unknown folder (no records): not found.
assert.equal(findMovedFolder(root, join(disk, "Never")), null);

// Config: the entry keeps its place; download folder and ignored folders follow.
addPdfFolder(join(disk, "First"));
addPdfFolder(lit);
addPdfFolder(join(disk, "Last"));
updateStoredConfig({ lastDownloadDir: join(lit, "sub"), ignoredFolders: [join(lit, "old")] });
replacePdfFolder(lit, renamed);
assert.deepEqual(pdfFolders({}), [join(disk, "First"), renamed, join(disk, "Last")]);
assert.equal(lastDownloadDir(), join(renamed, "sub"));

console.log("folderfix tests passed");
