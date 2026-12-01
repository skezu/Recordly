import type { AutoEditPreset } from "./presets";
import type { AutoEditClause } from "./types";

/** JSON schema every provider must follow. Ids only, never timestamps. */
export const AUTO_EDIT_DROPS_SCHEMA = {
	type: "object",
	properties: {
		drops: {
			type: "array",
			items: {
				type: "object",
				properties: {
					id: { type: "string" },
					type: { type: "string", enum: ["retake", "false_start", "filler"] },
					keptId: { type: "string" },
					reason: { type: "string" },
				},
				required: ["id", "type"],
				additionalProperties: false,
			},
		},
	},
	required: ["drops"],
	additionalProperties: false,
} as const;

function describeTypes(preset: AutoEditPreset): string {
	const lines = [
		'- "retake": the speaker says the same thing again because the first attempt was wrong or unsatisfying. Drop the earlier attempt(s), set keptId to the clause holding the LAST complete take.',
	];
	if (preset.dropTypes.includes("false_start")) {
		lines.push(
			'- "false_start": a sentence abandoned after a few words and never finished, or a stutter ("donc on va… donc on va ouvrir").',
		);
	}
	if (preset.dropTypes.includes("filler")) {
		lines.push(
			'- "filler": a clause that is ONLY filler or hesitation with no meaning ("euh", "bon bah", "donc euh voilà"). Do not drop "du coup", "voilà", "alors" when they carry meaning in a sentence.',
		);
	}
	return lines.join("\n");
}

export function buildAutoEditPrompt(
	clauses: AutoEditClause[],
	preset: AutoEditPreset,
	language?: string,
	reasonLocale?: string,
): string {
	const reasonLanguage = reasonLocale?.toLowerCase().startsWith("fr") ? "French" : "English";
	const transcript = clauses.map((clause) => `[${clause.id}] ${clause.text}`).join("\n");
	return `You are the editor of a screen recording with voice-over (a tutorial or a demo). The transcript below is split into numbered clauses. Spoken language: ${language || "auto-detected (often French)"}.

Find the clauses to REMOVE so the video keeps only the good takes. Allowed types:
${describeTypes(preset)}

Rules:
- Return clause ids only. Never invent ids.
- For a retake, always keep the last complete version, unless it is clearly worse (cut off, abandoned).
- Explicit restart markers are strong signals: "non attends", "je reprends", "je recommence", "pardon", "bref", "let me redo that", "sorry", "wait". When one appears, drop BOTH the abandoned attempt just before it AND the clause holding the marker, and keep the new attempt that follows.
- Example: [S010] "donc on va ouvrir le" / [S011] "non attends je reprends" / [S012] "donc on va ouvrir le fichier." → drop S010 (retake, keptId S012) and S011 (retake, keptId S012).
- Do NOT remove intentional repetitions used for emphasis, enumerations, or anything that adds information.
- When unsure, keep the clause. Removing good content is worse than keeping a small mistake.
- Write every reason in ${reasonLanguage}, under 12 words.

Transcript:
${transcript}

Answer with JSON only: {"drops":[{"id":"S004","type":"retake","keptId":"S006","reason":"…"}]}. Use {"drops":[]} if nothing should be removed.`;
}
