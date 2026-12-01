import type { AutoEditRange } from "./types";

export function sortRanges<T extends AutoEditRange>(ranges: T[]): T[] {
	return [...ranges].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

/** Union of ranges; ranges closer than `joinGapMs` are joined. */
export function unionRanges(ranges: AutoEditRange[], joinGapMs = 0): AutoEditRange[] {
	const merged: AutoEditRange[] = [];
	for (const range of sortRanges(ranges)) {
		if (!(range.endMs > range.startMs)) continue;
		const last = merged[merged.length - 1];
		if (last && range.startMs <= last.endMs + joinGapMs) {
			last.endMs = Math.max(last.endMs, range.endMs);
		} else {
			merged.push({ startMs: range.startMs, endMs: range.endMs });
		}
	}
	return merged;
}

/** `base` minus every range in `remove`. */
export function subtractRanges(base: AutoEditRange, remove: AutoEditRange[]): AutoEditRange[] {
	const result: AutoEditRange[] = [];
	let cursor = base.startMs;
	for (const range of unionRanges(remove)) {
		if (range.endMs <= cursor) continue;
		if (range.startMs >= base.endMs) break;
		if (range.startMs > cursor) result.push({ startMs: cursor, endMs: range.startMs });
		cursor = Math.max(cursor, range.endMs);
	}
	if (cursor < base.endMs) result.push({ startMs: cursor, endMs: base.endMs });
	return result;
}

export function intersectRanges(base: AutoEditRange, ranges: AutoEditRange[]): AutoEditRange[] {
	const result: AutoEditRange[] = [];
	for (const range of unionRanges(ranges)) {
		const startMs = Math.max(base.startMs, range.startMs);
		const endMs = Math.min(base.endMs, range.endMs);
		if (endMs > startMs) result.push({ startMs, endMs });
	}
	return result;
}

export function rangeLength(range: AutoEditRange): number {
	return Math.max(0, range.endMs - range.startMs);
}

export function totalLength(ranges: AutoEditRange[]): number {
	return ranges.reduce((sum, range) => sum + rangeLength(range), 0);
}
