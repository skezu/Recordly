import { describe, expect, it } from "vitest";
import { type ClipRegion, getClipSourceEndMs, getClipSourceStartMs } from "../types";
import { removeSourceRanges } from "./removeSourceRanges";

function ids() {
	let next = 1;
	return () => `clip-new-${next++}`;
}

function sourceSpans(clips: ClipRegion[]) {
	return clips.map((clip) => [
		getClipSourceStartMs(clip),
		getClipSourceEndMs(clip),
		clip.speed,
		clip.startMs,
		clip.endMs,
	]);
}

describe("removeSourceRanges", () => {
	it("cuts ranges out of a full-track clip and packs the sequence", () => {
		const result = removeSourceRanges({
			clips: [{ id: "clip-1", startMs: 0, endMs: 10_000, speed: 1 }],
			edits: [
				{ startMs: 0, endMs: 1000, action: "cut" },
				{ startMs: 4000, endMs: 6000, action: "cut" },
			],
			sourceDurationMs: 10_000,
			createId: ids(),
		});
		expect(result.map((clip) => clip.id)).toEqual(["clip-1", "clip-new-1"]);
		expect(sourceSpans(result)).toEqual([
			[1000, 4000, 1, 0, 3000],
			[6000, 10_000, 1, 3000, 7000],
		]);
	});

	it("creates a muted sped-up clip for active silences", () => {
		const result = removeSourceRanges({
			clips: [{ id: "clip-1", startMs: 0, endMs: 10_000, speed: 1 }],
			edits: [{ startMs: 2000, endMs: 6000, action: "speed", speed: 4 }],
			sourceDurationMs: 10_000,
			createId: ids(),
		});
		expect(sourceSpans(result)).toEqual([
			[0, 2000, 1, 0, 2000],
			[2000, 6000, 4, 2000, 3000],
			[6000, 10_000, 1, 3000, 7000],
		]);
		expect(result[1].muted).toBe(true);
		expect(result[0].muted).toBeUndefined();
	});

	it("works in source time on a timeline that is already cut and sped up", () => {
		const clips: ClipRegion[] = [
			// Plays source 0–4000 at 2x on timeline 0–2000.
			{ id: "a", startMs: 0, endMs: 2000, speed: 2 },
			// Plays source 8000–10000 at 1x on timeline 2000–4000.
			{ id: "b", startMs: 2000, endMs: 4000, sourceStartMs: 8000, speed: 1 },
		];
		const result = removeSourceRanges({
			clips,
			edits: [
				{ startMs: 1000, endMs: 2000, action: "cut" },
				// Entirely inside a range the timeline already removed: no effect.
				{ startMs: 5000, endMs: 6000, action: "cut" },
				{ startMs: 9000, endMs: 9500, action: "cut" },
			],
			sourceDurationMs: 10_000,
			createId: ids(),
		});
		expect(sourceSpans(result)).toEqual([
			[0, 1000, 2, 0, 500],
			[2000, 4000, 2, 500, 1500],
			[8000, 9000, 1, 1500, 2500],
			[9500, 10_000, 1, 2500, 3000],
		]);
	});

	it("lets a cut win where it overlaps a speed-up", () => {
		const result = removeSourceRanges({
			clips: [{ id: "clip-1", startMs: 0, endMs: 8000, speed: 1 }],
			edits: [
				{ startMs: 1000, endMs: 5000, action: "speed", speed: 4 },
				{ startMs: 4000, endMs: 6000, action: "cut" },
			],
			sourceDurationMs: 8000,
			createId: ids(),
		});
		expect(sourceSpans(result)).toEqual([
			[0, 1000, 1, 0, 1000],
			[1000, 4000, 4, 1000, 1750],
			[6000, 8000, 1, 1750, 3750],
		]);
	});

	it("starts from a full-track clip when the timeline has none", () => {
		const result = removeSourceRanges({
			clips: [],
			edits: [{ startMs: 0, endMs: 500, action: "cut" }],
			sourceDurationMs: 3000,
			createId: ids(),
		});
		expect(sourceSpans(result)).toEqual([[500, 3000, 1, 0, 2500]]);
	});

	it("drops slivers shorter than 30 ms", () => {
		const result = removeSourceRanges({
			clips: [{ id: "clip-1", startMs: 0, endMs: 3000, speed: 1 }],
			edits: [{ startMs: 20, endMs: 3000, action: "cut" }],
			sourceDurationMs: 3000,
			createId: ids(),
		});
		expect(result).toEqual([]);
	});
});
