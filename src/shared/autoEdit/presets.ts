import type { AutoEditDropType, AutoEditPresetId } from "./types";

/**
 * Pacing presets. Values follow TimeBolt (500 ms silence, 90/150 ms padding),
 * auto-editor (200 ms margin) and Descript/Gling (keep the last good take).
 */
export interface AutoEditPreset {
	id: AutoEditPresetId;
	/** Silences longer than this are removed or sped up. */
	minSilenceMs: number;
	/** ffmpeg silencedetect noise floor. */
	silenceNoiseDb: number;
	/** Kept before the next speech. */
	padBeforeMs: number;
	/** Kept after the previous speech. */
	padAfterMs: number;
	/** Model decisions the preset acts on. */
	dropTypes: AutoEditDropType[];
	/** Remove standalone hesitations (euh, um…) without asking the model. */
	removeHesitations: boolean;
	/** Silent stretches where the screen is active are played at this rate. */
	activeSilenceSpeed: number;
	/** Shorter active stretches are cut like any silence. */
	activeSilenceMinMs: number;
	/** Speechless islands shorter than this between two cuts are removed too. */
	minIslandMs: number;
	/** Cuts closer than this are merged. */
	minGapMs: number;
}

export const AUTO_EDIT_PRESETS: Record<AutoEditPresetId, AutoEditPreset> = {
	tight: {
		id: "tight",
		minSilenceMs: 300,
		silenceNoiseDb: -35,
		padBeforeMs: 75,
		padAfterMs: 100,
		dropTypes: ["retake", "false_start", "filler"],
		removeHesitations: true,
		activeSilenceSpeed: 4,
		activeSilenceMinMs: 1000,
		minIslandMs: 350,
		minGapMs: 150,
	},
	youtube: {
		id: "youtube",
		minSilenceMs: 500,
		silenceNoiseDb: -35,
		padBeforeMs: 100,
		padAfterMs: 150,
		dropTypes: ["retake", "false_start", "filler"],
		removeHesitations: true,
		activeSilenceSpeed: 4,
		activeSilenceMinMs: 1000,
		minIslandMs: 350,
		minGapMs: 150,
	},
	light: {
		id: "light",
		minSilenceMs: 1000,
		silenceNoiseDb: -35,
		padBeforeMs: 180,
		padAfterMs: 220,
		dropTypes: ["retake"],
		removeHesitations: false,
		activeSilenceSpeed: 4,
		activeSilenceMinMs: 1500,
		minIslandMs: 350,
		minGapMs: 150,
	},
};

export const DEFAULT_AUTO_EDIT_PRESET: AutoEditPresetId = "youtube";

export function getAutoEditPreset(id: string | undefined): AutoEditPreset {
	return isAutoEditPresetId(id)
		? AUTO_EDIT_PRESETS[id]
		: AUTO_EDIT_PRESETS[DEFAULT_AUTO_EDIT_PRESET];
}

export function isAutoEditPresetId(id: unknown): id is AutoEditPresetId {
	return typeof id === "string" && Object.prototype.hasOwnProperty.call(AUTO_EDIT_PRESETS, id);
}

/** Pure hesitation sounds, removed without the model. Contextual fillers are left to it. */
const HESITATION_WORDS = new Set([
	"euh",
	"euhh",
	"heu",
	"hum",
	"hmm",
	"mmh",
	"mmm",
	"um",
	"umm",
	"uh",
	"uhh",
	"uhm",
	"erm",
	"er",
]);

export function isHesitationWord(text: string): boolean {
	const normalized = text
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z]/g, "");
	return normalized.length > 0 && HESITATION_WORDS.has(normalized);
}
