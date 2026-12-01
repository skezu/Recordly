import type { AutoEditClause, AutoEditWord } from "./types";

export const CLAUSE_PAUSE_MS = 350;

const SENTENCE_END = /[.!?…]["»”']?$/;

function clauseId(index: number): string {
	return `S${String(index + 1).padStart(3, "0")}`;
}

/** Split words into clauses at pauses and sentence ends, numbered S001, S002… */
export function buildClauses(words: AutoEditWord[], pauseMs = CLAUSE_PAUSE_MS): AutoEditClause[] {
	const sorted = words
		.filter((word) => word.text.trim().length > 0 && word.endMs >= word.startMs)
		.sort((a, b) => a.startMs - b.startMs);
	const groups: AutoEditWord[][] = [];
	let current: AutoEditWord[] = [];

	for (const word of sorted) {
		const previous = current[current.length - 1];
		if (
			previous &&
			(word.startMs - previous.endMs > pauseMs || SENTENCE_END.test(previous.text.trim()))
		) {
			groups.push(current);
			current = [];
		}
		current.push(word);
	}
	if (current.length > 0) groups.push(current);

	return groups.map((group, index) => ({
		id: clauseId(index),
		index,
		startMs: group[0].startMs,
		endMs: group[group.length - 1].endMs,
		text: group
			.map((word) => word.text.trim())
			.join(" ")
			.replace(/\s+([,.!?…])/g, "$1"),
		words: group,
	}));
}

export interface ClauseWindow {
	clauses: AutoEditClause[];
	/** Decisions are only accepted for these ids; the overlap gives the model context. */
	coreIds: Set<string>;
}

/** Overlapping windows so a retake that spans a window boundary is still seen whole. */
export function windowClauses(clauses: AutoEditClause[], size = 50, overlap = 10): ClauseWindow[] {
	if (clauses.length === 0) return [];
	if (clauses.length <= size) {
		return [{ clauses, coreIds: new Set(clauses.map((clause) => clause.id)) }];
	}

	const step = Math.max(1, size - overlap);
	const half = Math.floor(overlap / 2);
	const windows: ClauseWindow[] = [];
	for (let start = 0; start < clauses.length; start += step) {
		const end = Math.min(clauses.length, start + size);
		const coreStart = start === 0 ? 0 : start + half;
		const coreEnd = end === clauses.length ? end : end - (overlap - half);
		windows.push({
			clauses: clauses.slice(start, end),
			coreIds: new Set(clauses.slice(coreStart, coreEnd).map((clause) => clause.id)),
		});
		if (end === clauses.length) break;
	}
	return windows;
}
