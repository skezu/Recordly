import type { AutoEditPreset } from "./presets";
import { type AutoEditClause, MAX_AUTO_EDIT_INSTRUCTIONS } from "./types";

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
		'- "retake": a clause that belongs to an earlier, unsatisfying attempt at a passage the speaker says again later. Set keptId to the first clause of the take that is kept.',
	];
	if (preset.dropTypes.includes("false_start")) {
		lines.push(
			'- "false_start": a sentence abandoned after a few words, or a stutter, that is not part of a longer retake.',
		);
	}
	if (preset.dropTypes.includes("filler")) {
		lines.push(
			'- "filler": a clause that is only hesitation with no content ("euh", "bon bah", "donc euh voilà"). Words like "du coup", "voilà", "alors" inside a real sentence are not fillers.',
		);
	}
	return lines.join("\n");
}

export function buildAutoEditPrompt(
	clauses: AutoEditClause[],
	preset: AutoEditPreset,
	language?: string,
	reasonLocale?: string,
	instructions?: string,
): string {
	const reasonLanguage = reasonLocale?.toLowerCase().startsWith("fr") ? "French" : "English";
	const transcript = clauses.map((clause) => `[${clause.id}] ${clause.text}`).join("\n");
	const authorInstructions = instructions?.trim().slice(0, MAX_AUTO_EDIT_INSTRUCTIONS);
	return `You edit a screen recording with voice-over (a tutorial or a demo). The speaker recorded in one go: when they were not happy with what they said, they simply started the passage again, often without announcing it. Your job is to keep only the final, good take of every passage, so the viewer hears each idea once.

The transcript is split into numbered clauses. Spoken language: ${language || "auto-detected (often French)"}.

How to work:
1. Read the whole transcript first and follow what the speaker is trying to say.
2. Group the clauses into takes. Two stretches are takes of the same passage when they try to convey the same information or play the same role (for example several attempts at the introduction), even if the wording differs, one of them wanders off into a digression, or it is cut off. A restart often reuses the same opening words ("Bonjour, aujourd'hui…", "Donc là on va…"), but it does not have to, and it rarely contains words like "je reprends".
3. Keep the last complete take of each passage, unless it is clearly worse than an earlier one. Remove every clause of the earlier attempts, including their digressions and unfinished sentences.
4. Content that adds new information, continues the explanation, or repeats something on purpose (emphasis, a recap, a list) is not a retake. Keep it.

Removal types:
${describeTypes(preset)}

Example (not from this video):
[S001] Salut, aujourd'hui on va voir comment configurer Docker.
[S002] Salut à tous, aujourd'hui je vais vous montrer comment moi j'utilise Docker pour, enfin, pour déployer
[S003] d'ailleurs j'ai déjà installé Docker sur la machine qui
[S004] Salut à tous, aujourd'hui je vais vous montrer comment déployer une application avec Docker.
[S005] Comme vous le voyez, Docker est déjà installé.
→ S001, S002 and S003 are earlier takes of the introduction: drop them as "retake" with keptId "S004". Keep S004 and S005.

Rules:
- Return clause ids only, never invent ids.
- Be decisive with clear retakes; keep a clause when it is genuinely ambiguous.
- Write every reason in ${reasonLanguage}, under 12 words.
${
	authorInstructions
		? `
Instructions from the video's author. Follow them; they take precedence over the guidance above:
"""
${authorInstructions}
"""
`
		: ""
}
Transcript:
${transcript}

Answer with JSON only: {"drops":[{"id":"S004","type":"retake","keptId":"S006","reason":"…"}]}. Use {"drops":[]} if nothing should be removed.`;
}
