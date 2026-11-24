// Standalone and offline: node src/store.test.ts
import assert from "node:assert/strict";
import { join } from "node:path";
import {
	collectionFolderName, folderCollectionName, freeFolderName, isSafeFolderName, legacyPlaces, LIBRARY_COLLECTION,
	namedCollectionFolder, paperFacts, paperFolderName, paperIdentity, paperText, parsePaperFacts, safeNamePart,
	storePlaces, workFolder,
} from "./store.ts";

// Places: six entries at the top of the store, technical files in system/.
const places = storePlaces("/s");
assert.equal(places.papers, join("/s", "papers"));
assert.equal(places.collections, join("/s", "collections"));
assert.equal(places.searches, join("/s", "searches"));
assert.equal(places.searchChats, join("/s", "searches", "chats"));
assert.equal(places.inbox, join("/s", "inbox"));
assert.equal(places.index, join("/s", "system", "index"));
assert.equal(places.meta, join("/s", "system", "meta"));
assert.equal(places.marimo, join("/s", "system", "marimo"));
assert.equal(places.blockCache, join("/s", "system", "keyword-blocks.json"));
const top = new Set(Object.values(places).map((path) => path.split("/")[2]));
assert.deepEqual([...top].sort(), ["collections", "inbox", "papers", "searches", "system"]);
assert.equal(legacyPlaces("/s").index, join("/s", "lit-synthesis", "index"));
const work = workFolder("/s/papers/2019_Vos_CoastSat");
assert.equal(work.notes, "/s/papers/2019_Vos_CoastSat/notes");
assert.equal(work.notebooks, "/s/papers/2019_Vos_CoastSat/notebooks");

// A paper's folder: year first, then author and title words; safe characters only.
const vos = { base: "2019_Vos_C650_Shorelineextration", title: "CoastSat: A Google Earth Engine-enabled Python toolkit to extract shorelines", authors: ["Kilian Vos", "Kristen D. Splinter"], year: "2019" };
assert.equal(paperFolderName(vos), "2019_Vos_CoastSat_A_Google_Earth_Engine_enabled");
assert.equal(paperFolderName({ base: "x", title: "Glacier flow", authors: ["Kääb, Andreas"], year: "2016" }), "2016_Kaeaeb_Glacier_flow");
// Without year, author or title the PDF's base name stands in.
assert.equal(paperFolderName({ base: "2026_preprint_Howey__surf_waterline" }), "2026_preprint_Howey_surf_waterline");
assert.equal(paperFolderName({ base: "scan (3).pdf", title: "T", authors: [], year: "2020" }), "scan_3_pdf");
assert.equal(paperFolderName({ base: "+++" }), "paper");
for (const name of [paperFolderName(vos), paperFolderName({ base: "a b+c" }), paperFolderName({ base: "x", title: "É".repeat(200), authors: ["Müller"], year: "2001" })]) {
	assert.ok(isSafeFolderName(name), name);
	assert.ok(name.length <= 60, name);
}
assert.equal(safeNamePart("Uferlinien-Methoden (neu)"), "Uferlinien-Methoden_neu");
assert.ok(!isSafeFolderName("../x"));
assert.ok(!isSafeFolderName("a.b"));
assert.ok(!isSafeFolderName(""));

// Two copies of one paper are one paper; a PDF without a record is its own.
assert.equal(paperIdentity({ key: "doi:10.1016/J.ENVSOFT.2019.104528", base: "a" }), paperIdentity({ key: "doi:10.1016/j.envsoft.2019.104528", base: "b" }));
assert.equal(paperIdentity({ key: null, base: "scan" }), "file:scan");
assert.notEqual(paperIdentity({ base: "scan" }), paperIdentity({ base: "scan2" }));

// Collections: the day they were made, then the first authors; "plus" from four papers on.
const day = new Date(2026, 10, 22, 9, 30);
const du = { base: "a", authors: ["Du, Yun"] };
const isikdogan = { base: "b", authors: ["Furkan Isikdogan"] };
const phan = { base: "c", authors: ["Phan"] };
assert.equal(collectionFolderName(day, [du, isikdogan, phan]), "2026-11-22_Du_Isikdogan_Phan");
assert.equal(collectionFolderName(day, [du, isikdogan, phan, vos, vos, vos, vos]), "2026-11-22_Du_Isikdogan_plus5");
assert.equal(collectionFolderName(day, [du, { base: "scan 3" }]), "2026-11-22_Du_scan_3");
assert.equal(collectionFolderName(day, [{ base: "2025_Mechernich_C5_review" }, du]), "2026-11-22_Du_Mechernich_C5_re");
assert.ok(!collectionFolderName(day, [du, isikdogan, phan, vos]).includes("+"));
assert.equal(namedCollectionFolder(day, "Uferlinien Methoden"), "2026-11-22_Uferlinien-Methoden");
assert.equal(namedCollectionFolder(day, "  +++ "), null);
assert.equal(folderCollectionName("paper-methods"), "folder_paper-methods");
assert.equal(folderCollectionName("00 Literature"), "folder_00_Literature");
assert.equal(LIBRARY_COLLECTION, "library");
for (const name of [collectionFolderName(day, [du, isikdogan, phan, vos]), namedCollectionFolder(day, "Flüsse & Küsten")!, folderCollectionName("a/b")]) assert.ok(isSafeFolderName(name), name);
assert.equal(freeFolderName("2019_Vos", []), "2019_Vos");
assert.equal(freeFolderName("2019_Vos", ["2019_vos", "2019_Vos_2"]), "2019_Vos_3");

// paper.json: written and read back unchanged; anything else is refused.
const facts = paperFacts({ key: "doi:10.1016/j.envsoft.2019.104528", title: vos.title, authors: vos.authors, year: "2019", doi: "10.1016/j.envsoft.2019.104528", bases: ["a", "b", "a"], pdfs: ["/p/a.pdf", "/q/b.pdf"] });
assert.deepEqual(facts.bases, ["a", "b"]);
assert.deepEqual(parsePaperFacts(JSON.stringify(facts)), facts);
assert.equal(parsePaperFacts("{}"), null);
assert.equal(parsePaperFacts("not json"), null);

// paper.txt: pages in order, the overlap between two chunks written once.
const first = "The shoreline is mapped from the water index. A threshold separates sand and water";
const second = "A threshold separates sand and water by the method of Otsu, applied per image.";
const text = paperText(facts, [{ page: 1, text: first }, { page: 1, text: second }, { page: 2, text: "Results follow." }]);
assert.match(text, /^CoastSat: A Google Earth Engine-enabled Python toolkit to extract shorelines\nKilian Vos; Kristen D\. Splinter · 2019\nhttps:\/\/doi\.org\/10\.1016\/j\.envsoft\.2019\.104528\n/);
assert.equal(text.split("A threshold separates sand and water").length, 2);
assert.match(text, /--- page 1 ---\n\nThe shoreline[^\n]*\nby the method of Otsu, applied per image\.\n\n--- page 2 ---\n\nResults follow\.\n$/);

console.log("store.test.ts: ok");
