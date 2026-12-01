import { unionRanges } from "./ranges";
import type { AutoEditRange } from "./types";

interface CursorSample {
	timeMs: number;
	cx: number;
	cy: number;
	interactionType?: string;
}

/** Movement smaller than this (normalized coordinates) is jitter, not activity. */
const MOVE_EPSILON = 0.002;
const PAD_MS = 300;

/** Source ranges where the cursor moves or clicks. */
export function cursorActivityRanges(samples: CursorSample[]): AutoEditRange[] {
	const ranges: AutoEditRange[] = [];
	for (let i = 1; i < samples.length; i++) {
		const previous = samples[i - 1];
		const current = samples[i];
		const moved =
			Math.abs(current.cx - previous.cx) > MOVE_EPSILON ||
			Math.abs(current.cy - previous.cy) > MOVE_EPSILON;
		const clicked = Boolean(current.interactionType && current.interactionType !== "move");
		if (moved || clicked) {
			ranges.push({
				startMs: Math.max(0, Math.min(previous.timeMs, current.timeMs) - PAD_MS),
				endMs: Math.max(previous.timeMs, current.timeMs) + PAD_MS,
			});
		}
	}
	return unionRanges(ranges, 400);
}
