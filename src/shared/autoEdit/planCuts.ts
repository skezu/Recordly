import { type AutoEditPreset, isHesitationWord } from "./presets";
import { intersectRanges, rangeLength, sortRanges, subtractRanges, unionRanges } from "./ranges";
import type {
	AutoEditClause,
	AutoEditDrop,
	AutoEditProposal,
	AutoEditProposalKind,
	AutoEditRange,
	AutoEditWord,
} from "./types";

export interface PlanCutsInput {
	preset: AutoEditPreset;
	sourceDurationMs: number;
	words: AutoEditWord[];
	clauses: AutoEditClause[];
	/** Raw silences from ffmpeg silencedetect (source time). */
	silences: AutoEditRange[];
	/** Source ranges where something moves on screen (frame changes, cursor). */
	activity: AutoEditRange[];
	drops: AutoEditDrop[];
}

interface Candidate extends AutoEditRange {
	kind: AutoEditProposalKind;
	text?: string;
	reason?: string;
}

/** Most meaningful first: a merged cut takes the label of its strongest part. */
const KIND_RANK: Record<AutoEditProposalKind, number> = {
	retake: 0,
	false_start: 1,
	filler: 2,
	silence: 3,
	active_silence: 4,
};

const MIN_RANGE_MS = 40;

function clamp(range: AutoEditRange, durationMs: number): AutoEditRange {
	return {
		startMs: Math.max(0, Math.round(range.startMs)),
		endMs: Math.min(durationMs, Math.round(range.endMs)),
	};
}

/** Silence minus every spoken word, keeping speech intact even when the detector disagrees. */
function speechFreeSilences(silences: AutoEditRange[], words: AutoEditWord[]): AutoEditRange[] {
	const speech = words.map((word) => ({ startMs: word.startMs, endMs: word.endMs }));
	return unionRanges(silences).flatMap((silence) => subtractRanges(silence, speech));
}

function silenceCandidates(input: PlanCutsInput): {
	cuts: Candidate[];
	speeds: Candidate[];
} {
	const { preset } = input;
	const cuts: Candidate[] = [];
	const speeds: Candidate[] = [];
	const firstWordMs = input.words.length ? Math.min(...input.words.map((w) => w.startMs)) : null;
	const lastWordMs = input.words.length ? Math.max(...input.words.map((w) => w.endMs)) : null;

	for (const silence of speechFreeSilences(input.silences, input.words)) {
		if (rangeLength(silence) < preset.minSilenceMs) continue;
		// Keep breathing room next to speech; the recording's head and tail need none.
		const startMs =
			firstWordMs !== null && silence.startMs > firstWordMs
				? silence.startMs + preset.padAfterMs
				: silence.startMs;
		const endMs =
			lastWordMs !== null && silence.endMs < lastWordMs
				? silence.endMs - preset.padBeforeMs
				: silence.endMs;
		const range = { startMs, endMs };
		if (rangeLength(range) < preset.minGapMs) continue;

		const active = intersectRanges(range, input.activity).filter(
			(part) => rangeLength(part) >= preset.activeSilenceMinMs,
		);
		for (const part of active) speeds.push({ ...part, kind: "active_silence" });
		for (const part of subtractRanges(range, active)) {
			if (rangeLength(part) >= MIN_RANGE_MS) cuts.push({ ...part, kind: "silence" });
		}
	}
	return { cuts, speeds };
}

function hesitationCandidates(input: PlanCutsInput): Candidate[] {
	if (!input.preset.removeHesitations) return [];
	return input.words
		.filter((word) => isHesitationWord(word.text))
		.map((word) => ({
			startMs: word.startMs,
			endMs: word.endMs,
			kind: "filler" as const,
			text: word.text.trim(),
		}));
}

function dropCandidates(input: PlanCutsInput): Candidate[] {
	const byId = new Map(input.clauses.map((clause) => [clause.id, clause]));
	const allowed = new Set(input.preset.dropTypes);
	const candidates: Candidate[] = [];
	for (const drop of input.drops) {
		const clause = byId.get(drop.id);
		if (!clause || !allowed.has(drop.type)) continue;
		// Take the pause after a dropped clause with it, up to the next speech.
		const next = input.clauses[clause.index + 1];
		const endMs = next
			? Math.max(clause.endMs, next.startMs - input.preset.padBeforeMs)
			: clause.endMs;
		candidates.push({
			startMs: clause.startMs,
			endMs,
			kind: drop.type,
			text: clause.text,
			reason: drop.reason,
		});
	}
	return candidates;
}

/** Merge overlapping candidates of one action into labelled proposals. */
function mergeCandidates(candidates: Candidate[], joinGapMs: number): Candidate[] {
	const merged: Candidate[] = [];
	for (const candidate of sortRanges(candidates)) {
		const last = merged[merged.length - 1];
		if (last && candidate.startMs <= last.endMs + joinGapMs) {
			last.endMs = Math.max(last.endMs, candidate.endMs);
			if (KIND_RANK[candidate.kind] < KIND_RANK[last.kind]) {
				last.kind = candidate.kind;
				last.reason = candidate.reason ?? last.reason;
			}
			if (candidate.text)
				last.text = last.text ? `${last.text} ${candidate.text}` : candidate.text;
		} else {
			merged.push({ ...candidate });
		}
	}
	return merged;
}

function hasSpeech(range: AutoEditRange, words: AutoEditWord[]): boolean {
	return words.some((word) => word.endMs > range.startMs && word.startMs < range.endMs);
}

/** Speechless islands left between two cuts are too short to keep. */
function absorbIslands(cuts: Candidate[], input: PlanCutsInput): Candidate[] {
	const result: Candidate[] = [];
	for (const cut of cuts) {
		const last = result[result.length - 1];
		const island = last ? { startMs: last.endMs, endMs: cut.startMs } : null;
		if (
			last &&
			island &&
			rangeLength(island) < input.preset.minIslandMs &&
			!hasSpeech(island, input.words)
		) {
			last.endMs = cut.endMs;
			if (KIND_RANK[cut.kind] < KIND_RANK[last.kind]) last.kind = cut.kind;
			if (cut.text) last.text = last.text ? `${last.text} ${cut.text}` : cut.text;
		} else {
			result.push({ ...cut });
		}
	}
	return result;
}

/** Turn silences, hesitations and the agent's decisions into reviewable proposals. */
export function planCuts(input: PlanCutsInput): AutoEditProposal[] {
	const durationMs = Math.max(0, Math.round(input.sourceDurationMs));
	const silence = silenceCandidates(input);
	const rawCuts = [...silence.cuts, ...hesitationCandidates(input), ...dropCandidates(input)]
		.map((candidate) => ({ ...candidate, ...clamp(candidate, durationMs) }))
		.filter((candidate) => rangeLength(candidate) >= MIN_RANGE_MS);

	const cuts = absorbIslands(mergeCandidates(rawCuts, input.preset.minGapMs), input);

	// A stretch that is cut can't also be sped up.
	const speeds = mergeCandidates(silence.speeds, 0)
		.flatMap((speed) =>
			subtractRanges(clamp(speed, durationMs), cuts).map((part) => ({ ...speed, ...part })),
		)
		.filter((speed) => rangeLength(speed) >= input.preset.activeSilenceMinMs);

	const proposals: AutoEditProposal[] = [
		...cuts.map((cut) => ({
			id: "",
			kind: cut.kind,
			action: "cut" as const,
			sourceStartMs: cut.startMs,
			sourceEndMs: cut.endMs,
			text: cut.text,
			reason: cut.reason,
		})),
		...speeds.map((speed) => ({
			id: "",
			kind: "active_silence" as const,
			action: "speed" as const,
			speed: input.preset.activeSilenceSpeed,
			sourceStartMs: speed.startMs,
			sourceEndMs: speed.endMs,
		})),
	].sort((a, b) => a.sourceStartMs - b.sourceStartMs);

	return proposals.map((proposal, index) => ({ ...proposal, id: `P${index + 1}` }));
}

/** Timeline time saved by a set of proposals. */
export function estimateSavedMs(proposals: AutoEditProposal[]): number {
	return proposals.reduce((sum, proposal) => {
		const length = proposal.sourceEndMs - proposal.sourceStartMs;
		if (proposal.action === "cut") return sum + length;
		const speed = proposal.speed && proposal.speed > 0 ? proposal.speed : 1;
		return sum + length - length / speed;
	}, 0);
}
