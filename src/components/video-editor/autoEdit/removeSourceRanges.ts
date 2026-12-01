import { packClipSequence } from "../clipSequence";
import { type ClipRegion, getClipSourceEndMs, getClipSourceStartMs } from "../types";

export interface SourceEdit {
	startMs: number;
	endMs: number;
	action: "cut" | "speed";
	speed?: number;
}

/** Pieces shorter than this (source time) are dropped instead of kept as slivers. */
const MIN_PIECE_MS = 30;

function safeSpeed(speed: number | undefined): number {
	return Number.isFinite(speed) && (speed as number) > 0 ? (speed as number) : 1;
}

interface Piece {
	startMs: number;
	endMs: number;
	edit?: SourceEdit;
}

/** Split one source span at every edit boundary that falls inside it. */
function splitSpan(startMs: number, endMs: number, edits: SourceEdit[]): Piece[] {
	const points = new Set<number>([startMs, endMs]);
	for (const edit of edits) {
		if (edit.endMs <= startMs || edit.startMs >= endMs) continue;
		points.add(Math.max(startMs, edit.startMs));
		points.add(Math.min(endMs, edit.endMs));
	}
	const sorted = [...points].sort((a, b) => a - b);
	const pieces: Piece[] = [];
	for (let i = 0; i < sorted.length - 1; i++) {
		const piece = { startMs: sorted[i], endMs: sorted[i + 1] };
		const middle = (piece.startMs + piece.endMs) / 2;
		// A cut wins over a speed-up where both apply.
		const covering = edits.filter((edit) => edit.startMs <= middle && edit.endMs > middle);
		const edit = covering.find((e) => e.action === "cut") ?? covering[0];
		pieces.push({ ...piece, edit });
	}
	return pieces;
}

/**
 * Remove or speed up recording (source) ranges across the clip sequence.
 *
 * Works in source time, so it is correct on a timeline that is already cut,
 * reordered or sped up. The first surviving piece of a clip keeps its id so
 * per-clip settings (source audio tracks) stay attached; other pieces get new ids.
 */
export function removeSourceRanges(params: {
	clips: ClipRegion[];
	edits: SourceEdit[];
	sourceDurationMs: number;
	createId: () => string;
}): ClipRegion[] {
	const { edits, createId } = params;
	const clips =
		params.clips.length > 0
			? params.clips
			: [
					{
						id: createId(),
						startMs: 0,
						endMs: Math.round(params.sourceDurationMs),
						speed: 1,
					},
				];

	const result: ClipRegion[] = [];
	for (const clip of clips) {
		const clipSpeed = safeSpeed(clip.speed);
		const sourceStart = getClipSourceStartMs(clip);
		const sourceEnd = getClipSourceEndMs(clip);
		let keptOriginalId = false;

		for (const piece of splitSpan(sourceStart, sourceEnd, edits)) {
			if (piece.edit?.action === "cut") continue;
			const sourceLength = piece.endMs - piece.startMs;
			if (sourceLength < MIN_PIECE_MS) continue;

			const isSpeed = piece.edit?.action === "speed";
			const speed = isSpeed ? Math.max(clipSpeed, safeSpeed(piece.edit?.speed)) : clipSpeed;
			const displayLength = Math.max(1, Math.round(sourceLength / speed));
			const id = keptOriginalId ? createId() : clip.id;
			keptOriginalId = true;

			result.push({
				...clip,
				id,
				startMs: 0,
				endMs: displayLength,
				sourceStartMs: Math.round(piece.startMs),
				speed,
				...(isSpeed ? { muted: true } : {}),
			});
		}
	}

	return packClipSequence(result);
}
