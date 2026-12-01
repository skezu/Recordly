import { describe, expect, it } from "vitest";
import { buildClauses, windowClauses } from "./clauses";
import { estimateSavedMs, planCuts } from "./planCuts";
import { AUTO_EDIT_PRESETS, getAutoEditPreset, isHesitationWord } from "./presets";
import { buildAutoEditPrompt } from "./prompt";
import { subtractRanges, unionRanges } from "./ranges";
import type { AutoEditWord } from "./types";
import { validateDrops } from "./validateDrops";

function words(spec: Array<[string, number, number]>): AutoEditWord[] {
	return spec.map(([text, startMs, endMs]) => ({ text, startMs, endMs }));
}

describe("ranges", () => {
	it("unions overlapping and near ranges", () => {
		expect(
			unionRanges(
				[
					{ startMs: 500, endMs: 600 },
					{ startMs: 0, endMs: 100 },
					{ startMs: 90, endMs: 200 },
				],
				0,
			),
		).toEqual([
			{ startMs: 0, endMs: 200 },
			{ startMs: 500, endMs: 600 },
		]);
	});

	it("subtracts ranges from a base", () => {
		expect(
			subtractRanges({ startMs: 0, endMs: 1000 }, [
				{ startMs: 100, endMs: 200 },
				{ startMs: 900, endMs: 1200 },
			]),
		).toEqual([
			{ startMs: 0, endMs: 100 },
			{ startMs: 200, endMs: 900 },
		]);
	});
});

describe("presets", () => {
	it("falls back to the YouTube preset", () => {
		expect(getAutoEditPreset("nope").id).toBe("youtube");
		expect(getAutoEditPreset("tight").minSilenceMs).toBe(300);
	});

	it("recognises hesitations but not meaningful fillers", () => {
		expect(isHesitationWord("Euh,")).toBe(true);
		expect(isHesitationWord("um")).toBe(true);
		expect(isHesitationWord("voilà")).toBe(false);
		expect(isHesitationWord("du")).toBe(false);
	});
});

describe("buildClauses", () => {
	it("splits at long pauses and sentence ends", () => {
		const clauses = buildClauses(
			words([
				["Donc", 0, 200],
				["on", 250, 350],
				["ouvre.", 400, 600],
				["Ensuite", 700, 900],
				["on", 2000, 2100],
				["lance", 2150, 2400],
			]),
		);
		expect(clauses.map((clause) => [clause.id, clause.text])).toEqual([
			["S001", "Donc on ouvre."],
			["S002", "Ensuite"],
			["S003", "on lance"],
		]);
	});

	it("windows long transcripts with overlapping context and disjoint cores", () => {
		const clauses = buildClauses(
			Array.from({ length: 120 }, (_, i) => ({
				text: `mot${i}.`,
				startMs: i * 1000,
				endMs: i * 1000 + 300,
			})),
		);
		const windows = windowClauses(clauses, 50, 10);
		const coreIds = windows.flatMap((window) => [...window.coreIds]);
		expect(new Set(coreIds).size).toBe(120);
		expect(coreIds.length).toBe(120);
		expect(windows[1].clauses[0].index).toBeLessThan(50);
	});
});

describe("validateDrops", () => {
	const clauses = buildClauses(
		words([
			["donc", 0, 300],
			["on", 1000, 1200],
			["va", 2000, 2200],
			["ouvrir", 3000, 3300],
			["le", 4000, 4200],
			["fichier", 5000, 5400],
		]),
	);
	const window = { clauses, coreIds: new Set(clauses.map((c) => c.id)) };

	it("rejects unknown ids, disallowed types and retakes pointing backwards", () => {
		const { drops } = validateDrops(
			{
				drops: [
					{ id: "S999", type: "retake", keptId: "S002" },
					{ id: "S003", type: "retake", keptId: "S001" },
					{ id: "S002", type: "filler" },
					{ id: "S001", type: "retake", keptId: "S004", reason: "repris" },
				],
			},
			window,
			["retake"],
		);
		expect(drops).toEqual([{ id: "S001", type: "retake", keptId: "S004", reason: "repris" }]);
	});

	it("resolves chained retakes to the take that survives", () => {
		const { drops } = validateDrops(
			{
				drops: [
					{ id: "S001", type: "retake", keptId: "S002" },
					{ id: "S002", type: "retake", keptId: "S003" },
				],
			},
			window,
			["retake"],
		);
		expect(drops.map((drop) => [drop.id, drop.keptId])).toEqual([
			["S001", "S003"],
			["S002", "S003"],
		]);
	});

	it("ignores a window where most clauses would be removed", () => {
		const result = validateDrops(
			{
				drops: ["S001", "S002", "S003", "S004", "S005"].map((id) => ({
					id,
					type: "false_start",
				})),
			},
			window,
			["false_start"],
		);
		expect(result.drops).toEqual([]);
		expect(result.warnings).toHaveLength(1);
	});

	it("ignores decisions outside the window core", () => {
		const { drops } = validateDrops(
			{ drops: [{ id: "S001", type: "false_start" }] },
			{ clauses, coreIds: new Set(["S002"]) },
			["false_start"],
		);
		expect(drops).toEqual([]);
	});
});

describe("buildAutoEditPrompt", () => {
	it("lists clause ids and only the preset's decision types", () => {
		const clauses = buildClauses(words([["bonjour", 0, 400]]));
		const light = buildAutoEditPrompt(clauses, AUTO_EDIT_PRESETS.light, "fr");
		expect(light).toContain("[S001] bonjour");
		expect(light).toContain('"retake"');
		expect(light).not.toContain('"filler":');
		expect(buildAutoEditPrompt(clauses, AUTO_EDIT_PRESETS.tight)).toContain('"filler":');
	});

	it("asks for meaning-based retakes, not restart keywords", () => {
		const prompt = buildAutoEditPrompt([], AUTO_EDIT_PRESETS.youtube);
		expect(prompt).toContain("same information");
		expect(prompt).not.toMatch(/strong signals/);
	});

	it("adds the author's guidance only when there is some", () => {
		const clauses = buildClauses(words([["bonjour", 0, 400]]));
		expect(
			buildAutoEditPrompt(clauses, AUTO_EDIT_PRESETS.youtube, "fr", "fr", "  "),
		).not.toContain("Instructions from the video's author");
		const guided = buildAutoEditPrompt(
			clauses,
			AUTO_EDIT_PRESETS.youtube,
			"fr",
			"fr",
			"Garde les blagues.",
		);
		expect(guided).toContain("Instructions from the video's author");
		expect(guided).toContain("Garde les blagues.");
	});
});

describe("planCuts", () => {
	const preset = AUTO_EDIT_PRESETS.youtube;
	const speech = words([
		["Bonjour", 1000, 1500],
		["euh", 1600, 1800],
		["tout", 1900, 2100],
		["le", 2150, 2250],
		["monde.", 2300, 2700],
		["On", 6000, 6200],
		["commence.", 6250, 6800],
	]);
	const base = {
		preset,
		sourceDurationMs: 10_000,
		words: speech,
		clauses: buildClauses(speech),
		activity: [],
		drops: [],
	};

	it("cuts the leading gap, long pauses and hesitations, with padding next to speech", () => {
		const proposals = planCuts({
			...base,
			silences: [
				{ startMs: 0, endMs: 1000 },
				{ startMs: 2700, endMs: 6000 },
				{ startMs: 6800, endMs: 10_000 },
			],
		});
		expect(proposals.map((p) => [p.kind, p.action, p.sourceStartMs, p.sourceEndMs])).toEqual([
			// Padding stays next to speech, including before the first and after the last word.
			["silence", "cut", 0, 900],
			["filler", "cut", 1600, 1800],
			["silence", "cut", 2850, 5900],
			["silence", "cut", 6950, 10_000],
		]);
		expect(proposals.map((p) => p.id)).toEqual(["P1", "P2", "P3", "P4"]);
	});

	it("never cuts through a word even if silencedetect overlaps it", () => {
		const proposals = planCuts({ ...base, silences: [{ startMs: 1400, endMs: 1650 }] });
		for (const proposal of proposals.filter((p) => p.kind === "silence")) {
			for (const word of speech.filter((w) => w.text !== "euh")) {
				expect(
					proposal.sourceEndMs <= word.startMs || proposal.sourceStartMs >= word.endMs,
				).toBe(true);
			}
		}
	});

	it("speeds up silences where the screen is active instead of cutting them", () => {
		const proposals = planCuts({
			...base,
			silences: [{ startMs: 2700, endMs: 6000 }],
			activity: [{ startMs: 3000, endMs: 5000 }],
		});
		expect(
			proposals.map((p) => [p.kind, p.action, p.sourceStartMs, p.sourceEndMs, p.speed]),
		).toEqual([
			["filler", "cut", 1600, 1800, undefined],
			["silence", "cut", 2850, 3000, undefined],
			["active_silence", "speed", 3000, 5000, 4],
			["silence", "cut", 5000, 5900, undefined],
		]);
	});

	it("removes a dropped clause together with the pause that follows it", () => {
		const take = words([
			["donc", 0, 300],
			["on", 350, 500],
			["va…", 550, 800],
			["donc", 1500, 1800],
			["on", 1850, 2000],
			["va", 2050, 2200],
			["ouvrir.", 2250, 2700],
		]);
		const clauses = buildClauses(take);
		const proposals = planCuts({
			...base,
			words: take,
			clauses,
			silences: [],
			drops: [{ id: "S001", type: "retake", keptId: "S002", reason: "reprise" }],
		});
		expect(proposals).toEqual([
			{
				id: "P1",
				kind: "retake",
				action: "cut",
				sourceStartMs: 0,
				sourceEndMs: 1400,
				text: "donc on va…",
				reason: "reprise",
			},
		]);
	});

	it("light preset ignores filler decisions and keeps hesitations", () => {
		const proposals = planCuts({
			...base,
			preset: AUTO_EDIT_PRESETS.light,
			silences: [],
			drops: [{ id: "S001", type: "filler" }],
		});
		expect(proposals).toEqual([]);
	});

	it("estimates the time saved", () => {
		expect(
			estimateSavedMs([
				{ id: "a", kind: "silence", action: "cut", sourceStartMs: 0, sourceEndMs: 1000 },
				{
					id: "b",
					kind: "active_silence",
					action: "speed",
					speed: 4,
					sourceStartMs: 0,
					sourceEndMs: 4000,
				},
			]),
		).toBe(4000);
	});
});

describe("cursorActivityRanges", () => {
	it("turns movement and clicks into padded, merged ranges and ignores jitter", async () => {
		const { cursorActivityRanges } = await import("./cursorActivity");
		expect(
			cursorActivityRanges([
				{ timeMs: 0, cx: 0.5, cy: 0.5 },
				{ timeMs: 1000, cx: 0.5005, cy: 0.5 },
				{ timeMs: 2000, cx: 0.6, cy: 0.5 },
				{ timeMs: 2100, cx: 0.6, cy: 0.5, interactionType: "click" },
				{ timeMs: 9000, cx: 0.6, cy: 0.5 },
			]),
		).toEqual([{ startMs: 700, endMs: 2400 }]);
	});
});

describe("planCuts without a transcript", () => {
	it("still keeps padding next to sound, except at the recording's head and tail", async () => {
		const { planCuts } = await import("./planCuts");
		const proposals = planCuts({
			preset: AUTO_EDIT_PRESETS.youtube,
			sourceDurationMs: 10_000,
			words: [],
			clauses: [],
			activity: [],
			drops: [],
			silences: [
				{ startMs: 0, endMs: 1000 },
				{ startMs: 4000, endMs: 6000 },
				{ startMs: 9000, endMs: 10_000 },
			],
		});
		expect(proposals.map((p) => [p.sourceStartMs, p.sourceEndMs])).toEqual([
			[0, 900],
			[4150, 5900],
			[9150, 10_000],
		]);
	});
});
