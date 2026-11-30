/**
 * PDF folders renamed or moved outside the tool.
 *
 * The library knows a PDF folder by its absolute path, and every metadata
 * twin is named by a hash of the PDF's path (library.ts metaPath). A
 * folder renamed in the file manager therefore drops out of the library
 * and its PDFs lose their records. This module finds such a folder again
 * and carries the records along:
 *   - findMovedFolder: the folder (or the nearest missing folder above it)
 *     renamed in place -- the sibling that holds the PDFs the store knows
 *     from the old path, if exactly one does;
 *   - moveFolderRecords: twins re-keyed to the new paths, the PDF paths in
 *     paper.json rewritten.
 * Chats, reports and protocols keep the old paths: they record what was
 * read at the time.
 */

import { existsSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { metaDir, metaPath } from "./library.ts";
import { PAPER_FACTS_FILE, paperDirs, readPaperFacts, storePlaces } from "./store.ts";

/** Known PDF paths checked per candidate folder. */
const SAMPLE = 40;

function isDir(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

/** True when `path` is `folder` or lies below it. */
function within(path: string, folder: string): boolean {
	return path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
}

/** `path` with the prefix `from` replaced by `to` (unchanged when outside). */
export function movedPath(path: string, from: string, to: string): string {
	return within(path, from) ? to + path.slice(from.length) : path;
}

function readJson(file: string): Record<string, unknown> | null {
	try {
		const value = JSON.parse(readFileSync(file, "utf8"));
		return value && typeof value === "object" ? value as Record<string, unknown> : null;
	} catch {
		return null;
	}
}

/** Every PDF path the store remembers (twins and paper.json), resolved. */
export function knownPdfPaths(root: string): string[] {
	const paths = new Set<string>();
	let names: string[] = [];
	try { names = readdirSync(metaDir(root)); } catch { /* no twins yet */ }
	for (const name of names) {
		if (!name.endsWith(".json")) continue;
		const twin = readJson(join(metaDir(root), name));
		if (typeof twin?.pdf_path === "string" && twin.pdf_path) paths.add(resolve(twin.pdf_path));
	}
	const papers = storePlaces(root).papers;
	for (const dir of paperDirs(root)) for (const pdf of readPaperFacts(join(papers, dir))?.pdfs ?? []) paths.add(resolve(pdf));
	return [...paths];
}

/**
 * The new path of a PDF folder that no longer exists, or null. The
 * nearest missing folder on the way up (the folder itself or one above
 * it) is looked for among the folders next to it: the one that holds the
 * remembered PDFs under the same relative paths wins, when it holds at
 * least half of the sample and no other sibling holds as many. Folders in
 * `taken` (the other library folders) are never a candidate.
 */
export function findMovedFolder(root: string, folder: string, taken: string[] = [], known: string[] = knownPdfPaths(root)): string | null {
	const target = resolve(folder);
	if (isDir(target)) return null;
	// The missing folder whose parent still exists: the one renamed.
	let gone = target;
	while (!isDir(dirname(gone))) {
		if (dirname(gone) === gone) return null;
		gone = dirname(gone);
	}
	const below = relative(gone, target);
	const sample = known.filter((path) => within(path, target)).slice(0, SAMPLE).map((path) => relative(gone, path));
	if (!sample.length) return null;
	const busy = new Set(taken.map((path) => resolve(path)));
	const parent = dirname(gone);
	let entries: import("node:fs").Dirent[];
	try { entries = readdirSync(parent, { withFileTypes: true }); } catch { return null; }
	let best: { path: string; hits: number } | null = null;
	let tie = false;
	for (const entry of entries) {
		if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === basename(gone)) continue;
		const candidate = join(parent, entry.name);
		const moved = below ? join(candidate, below) : candidate;
		if (busy.has(moved) || !isDir(moved)) continue;
		const hits = sample.filter((path) => existsSync(join(candidate, path))).length;
		if (!best || hits > best.hits) { best = { path: moved, hits }; tie = false; } else if (hits === best.hits) tie = true;
	}
	if (!best || tie || best.hits < Math.max(1, Math.ceil(sample.length / 2))) return null;
	return best.path;
}

/** Carry the store's records of the PDFs below `from` over to `to`:
 * twins re-keyed (an existing twin at the new place wins), PDF paths in
 * paper.json rewritten. Returns how many twins and paper folders changed. */
export function moveFolderRecords(root: string, from: string, to: string): { twins: number; papers: number } {
	const old = resolve(from);
	const now = resolve(to);
	let twins = 0;
	let names: string[] = [];
	try { names = readdirSync(metaDir(root)); } catch { /* no twins */ }
	for (const name of names) {
		if (!name.endsWith(".json")) continue;
		const file = join(metaDir(root), name);
		const twin = readJson(file);
		if (typeof twin?.pdf_path !== "string" || !within(resolve(twin.pdf_path), old)) continue;
		const pdf = movedPath(resolve(twin.pdf_path), old, now);
		const target = metaPath(root, pdf);
		if (target !== file) {
			if (!existsSync(target)) writeFileSync(target, JSON.stringify({ ...twin, pdf_path: pdf }, null, 2) + "\n", "utf8");
			unlinkSync(file);
		}
		twins++;
	}
	let papers = 0;
	const papersRoot = storePlaces(root).papers;
	for (const dir of paperDirs(root)) {
		const file = join(papersRoot, dir, PAPER_FACTS_FILE);
		const raw = readJson(file);
		const before = raw?.pdfs;
		if (!raw || !Array.isArray(before)) continue;
		const pdfs = before.map((pdf) => (typeof pdf === "string" ? movedPath(resolve(pdf), old, now) : pdf));
		if (pdfs.every((pdf, i) => pdf === before[i])) continue;
		const temp = `${file}.${process.pid}.tmp`;
		writeFileSync(temp, `${JSON.stringify({ ...raw, pdfs: [...new Set(pdfs)] }, null, 2)}\n`);
		renameSync(temp, file);
		papers++;
	}
	return { twins, papers };
}
