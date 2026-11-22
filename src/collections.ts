/**
 * Collections: a named set of library papers with notes and notebooks of
 * its own, one folder per collection under <store>/collections/<id>/:
 * collection.json (name, members, times), notes.md + img/ (the note, as
 * for a paper, see notes.ts) and notebook/ (marimo notebooks, see
 * notebook.ts).
 *
 * Members are kept by library base with DOI and title, so a renamed PDF is
 * found again by its DOI. The id is made from the name once and never
 * changes; renaming a collection only changes its name.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const COLLECTIONS_DIR = "collections";
export const COLLECTION_FILE = "collection.json";
/** The collection's notebook folder (the only folder marimo may write to). */
export const COLLECTION_NOTEBOOK_DIR = "notebook";
/** Collection keys in note and notebook routes: "@" + id ("@" never starts a paper's folder name). */
export const COLLECTION_KEY_PREFIX = "@";
export const COLLECTION_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const COLLECTION_NAME_MAX = 120;
export const COLLECTION_MAX_PAPERS = 500;

export interface CollectionPaper {
	base: string;
	doi?: string;
	title?: string;
}

export interface Collection {
	id: string;
	name: string;
	papers: CollectionPaper[];
	created: string;
	updated: string;
}

/** The library as the collections see it: every base, and bases by DOI. */
export interface LiveLibrary {
	bases: Set<string>;
	byDoi: Map<string, string>;
}

export function collectionsRoot(store: string): string {
	return join(store, COLLECTIONS_DIR);
}

export function isCollectionKey(key: string): boolean {
	return key.startsWith(COLLECTION_KEY_PREFIX) && COLLECTION_ID.test(key.slice(COLLECTION_KEY_PREFIX.length));
}

export function collectionKey(id: string): string {
	return `${COLLECTION_KEY_PREFIX}${id}`;
}

/** The folder of a collection; null for ids this module never makes. */
export function collectionDir(store: string, id: string): string | null {
	return COLLECTION_ID.test(id) ? join(collectionsRoot(store), id) : null;
}

/** A name as shown: single spaces, at most COLLECTION_NAME_MAX characters. */
export function cleanCollectionName(name: unknown): string {
	return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, COLLECTION_NAME_MAX).trim() : "";
}

/** An id from a name: lower-case letters and digits joined by "-". */
export function collectionSlug(name: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/ß/g, "ss")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 48)
		.replace(/-+$/, "");
	return slug || "collection";
}

/** Members from a request: known fields only, each base once, in order. */
export function cleanMembers(list: unknown): CollectionPaper[] {
	if (!Array.isArray(list)) return [];
	const seen = new Set<string>();
	const out: CollectionPaper[] = [];
	for (const item of list) {
		if (!item || typeof item !== "object") continue;
		const { base, doi, title } = item as Record<string, unknown>;
		if (typeof base !== "string" || !base || seen.has(base)) continue;
		seen.add(base);
		out.push({ base, ...(typeof doi === "string" && doi ? { doi } : {}), ...(typeof title === "string" && title ? { title } : {}) });
		if (out.length >= COLLECTION_MAX_PAPERS) break;
	}
	return out;
}

function parseCollection(id: string, text: string): Collection | null {
	try {
		const value = JSON.parse(text) as Record<string, unknown>;
		const name = cleanCollectionName(value.name);
		if (!name) return null;
		return {
			id,
			name,
			papers: cleanMembers(value.papers),
			created: typeof value.created === "string" ? value.created : "",
			updated: typeof value.updated === "string" ? value.updated : "",
		};
	} catch {
		return null;
	}
}

function writeCollection(store: string, collection: Collection): void {
	const folder = collectionDir(store, collection.id);
	if (!folder) throw new Error("bad collection id");
	mkdirSync(folder, { recursive: true });
	const file = join(folder, COLLECTION_FILE);
	const temp = `${file}.${process.pid}.tmp`;
	const { id: _id, ...body } = collection;
	writeFileSync(temp, `${JSON.stringify(body, null, 2)}\n`);
	renameSync(temp, file);
}

/** Members whose PDF was renamed get the current base back by their DOI. */
function relink(collection: Collection, live: LiveLibrary): boolean {
	let changed = false;
	const taken = new Set(collection.papers.map((paper) => paper.base));
	collection.papers = collection.papers.map((paper) => {
		if (live.bases.has(paper.base) || !paper.doi) return paper;
		const now = live.byDoi.get(paper.doi.toLowerCase());
		if (!now || taken.has(now)) return paper;
		taken.add(now);
		changed = true;
		return { ...paper, base: now };
	});
	return changed;
}

export function readCollection(store: string, id: string, live?: LiveLibrary): Collection | null {
	const folder = collectionDir(store, id);
	if (!folder) return null;
	let text: string;
	try {
		text = readFileSync(join(folder, COLLECTION_FILE), "utf8");
	} catch {
		return null;
	}
	const collection = parseCollection(id, text);
	if (collection && live && relink(collection, live)) writeCollection(store, collection);
	return collection;
}

/** Every collection, sorted by name. */
export function listCollections(store: string, live?: LiveLibrary): Collection[] {
	const root = collectionsRoot(store);
	if (!existsSync(root)) return [];
	const out: Collection[] = [];
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		if (!entry.isDirectory() || !COLLECTION_ID.test(entry.name)) continue;
		const collection = readCollection(store, entry.name, live);
		if (collection) out.push(collection);
	}
	return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** A new collection; its id comes from `stem` when given, else from the name. */
export function createCollection(store: string, name: string, papers: CollectionPaper[], now = new Date(), stem?: string): Collection {
	const clean = cleanCollectionName(name);
	if (!clean) throw new Error("a collection needs a name");
	const members = cleanMembers(papers);
	if (!members.length) throw new Error("a collection needs at least one paper");
	const base = collectionSlug(stem && stem.trim() ? stem : clean);
	let id = base;
	for (let n = 2; existsSync(join(collectionsRoot(store), id)); n += 1) id = `${base}-${n}`;
	const time = now.toISOString();
	const collection: Collection = { id, name: clean, papers: members, created: time, updated: time };
	writeCollection(store, collection);
	return collection;
}

export function updateCollection(store: string, id: string, change: { name?: string; papers?: CollectionPaper[] }, now = new Date()): Collection {
	const collection = readCollection(store, id);
	if (!collection) throw new Error("no such collection");
	if (change.name !== undefined) {
		const clean = cleanCollectionName(change.name);
		if (!clean) throw new Error("a collection needs a name");
		collection.name = clean;
	}
	if (change.papers !== undefined) {
		const members = cleanMembers(change.papers);
		if (!members.length) throw new Error("a collection needs at least one paper");
		collection.papers = members;
	}
	collection.updated = now.toISOString();
	writeCollection(store, collection);
	return collection;
}

/** Remove a collection with its notes and notebooks. False when it does not exist. */
export function deleteCollection(store: string, id: string): boolean {
	const folder = collectionDir(store, id);
	if (!folder || !existsSync(join(folder, COLLECTION_FILE))) return false;
	rmSync(folder, { recursive: true, force: true });
	return true;
}
