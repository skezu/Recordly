import { describe, expect, it } from "vitest";
import { invertRanges, parseFreezeRanges } from "./media";

describe("screen activity parsing", () => {
	it("reads freezedetect ranges, including a freeze that lasts to the end", () => {
		const stderr = [
			"[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 1.2",
			"[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 3",
			"[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 4.2",
			"[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 8",
		].join("\n");
		const frozen = parseFreezeRanges(stderr, 10_000);
		expect(frozen).toEqual([
			{ startMs: 1200, endMs: 4200 },
			{ startMs: 8000, endMs: 10_000 },
		]);
		expect(invertRanges(frozen, 10_000)).toEqual([
			{ startMs: 0, endMs: 1200 },
			{ startMs: 4200, endMs: 8000 },
		]);
	});
});
