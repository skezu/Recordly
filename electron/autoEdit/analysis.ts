import fs from "node:fs/promises";
import path from "node:path";
import { app } from "electron";
import { buildClauses, windowClauses } from "../../src/shared/autoEdit/clauses";
import { planCuts } from "../../src/shared/autoEdit/planCuts";
import { getAutoEditPreset } from "../../src/shared/autoEdit/presets";
import { AUTO_EDIT_DROPS_SCHEMA, buildAutoEditPrompt } from "../../src/shared/autoEdit/prompt";
import type {
	AutoEditAnalysisResult,
	AutoEditAnalyzeRequest,
	AutoEditDrop,
	AutoEditProgress,
	AutoEditRange,
	AutoEditStage,
	AutoEditWord,
} from "../../src/shared/autoEdit/types";
import { validateDrops } from "../../src/shared/autoEdit/validateDrops";
import {
	CAPTION_MODELS,
	type CaptionModelId,
	isCaptionModelId,
} from "../../src/shared/captionModels";
import { readAppSetting } from "../appSettingsStore";
import { getCaptionModelStatus } from "../ipc/captions/captionModels";
import {
	extractCaptionAudioSource,
	generateCaptionsForSource,
	resolveCaptionAudioCandidates,
} from "../ipc/captions/generate";
import { getFfmpegBinaryPath } from "../ipc/ffmpeg/binary";
import { normalizeVideoSourcePath } from "../ipc/utils";
import { detectScreenActivity, detectSilences } from "./media";
import { getProvider } from "./providers";

const SYSTEM_PROMPT =
	"You are a precise video editing assistant for screen recordings. Answer only with JSON that matches the schema.";

/** Where each stage sits on the overall progress bar. */
const STAGE_SPAN: Record<AutoEditStage, [number, number]> = {
	audio: [0, 0.05],
	transcript: [0.05, 0.55],
	silence: [0.55, 0.6],
	screen: [0.6, 0.7],
	agent: [0.7, 0.97],
	plan: [0.97, 1],
};

export interface AnalysisContext {
	signal: AbortSignal;
	onProgress: (progress: AutoEditProgress) => void;
}

/** Instructions only matter when an agent reads them. */
function usedInstructions(request: Pick<AutoEditAnalyzeRequest, "providerId" | "instructions">) {
	return request.providerId === "none" ? "" : (request.instructions?.trim() ?? "");
}

function cachePath(videoPath: string) {
	return `${videoPath}.autoedit.json`;
}

export async function readCachedAnalysis(
	request: Pick<
		AutoEditAnalyzeRequest,
		"videoPath" | "presetId" | "providerId" | "model" | "instructions"
	>,
): Promise<AutoEditAnalysisResult | null> {
	const videoPath = normalizeVideoSourcePath(request.videoPath);
	if (!videoPath) return null;
	try {
		const cached = JSON.parse(
			await fs.readFile(cachePath(videoPath), "utf8"),
		) as AutoEditAnalysisResult;
		const videoStat = await fs.stat(videoPath);
		const cacheStat = await fs.stat(cachePath(videoPath));
		if (
			cached.presetId === request.presetId &&
			cached.providerId === request.providerId &&
			(cached.model ?? "") === (request.model ?? "") &&
			(cached.instructions ?? "") === usedInstructions(request) &&
			cacheStat.mtimeMs >= videoStat.mtimeMs &&
			Array.isArray(cached.proposals)
		) {
			return cached;
		}
	} catch {
		/* No usable cache. */
	}
	return null;
}

function wordsFromCues(
	cues: Array<{ startMs: number; endMs: number; text: string; words?: AutoEditWord[] }>,
): AutoEditWord[] {
	return cues.flatMap((cue) =>
		cue.words && cue.words.length > 0
			? cue.words.map((word) => ({
					text: word.text,
					startMs: word.startMs,
					endMs: word.endMs,
				}))
			: [{ text: cue.text, startMs: cue.startMs, endMs: cue.endMs }],
	);
}

/** Fallback when the editor didn't send the video duration: length of the 16 kHz mono WAV. */
async function wavDurationMs(wavPath: string): Promise<number> {
	const { size } = await fs.stat(wavPath);
	return Math.max(0, Math.round(((size - 44) * 1000) / (16_000 * 2)));
}

/** The preferred caption model if it is installed, otherwise any installed one. */
async function resolveCaptionModelId(requested: unknown): Promise<CaptionModelId> {
	const saved = readAppSetting("recordly.captions.model");
	const preferred: CaptionModelId = isCaptionModelId(requested)
		? requested
		: isCaptionModelId(saved)
			? saved
			: "parakeet-v3";
	const order = [
		preferred,
		...CAPTION_MODELS.map((model) => model.id).filter((id) => id !== preferred),
	];
	for (const id of order) {
		const status = await getCaptionModelStatus(id).catch(() => null);
		if (status?.exists) return id;
	}
	return preferred;
}

export async function analyzeRecording(
	request: AutoEditAnalyzeRequest,
	context: AnalysisContext,
): Promise<AutoEditAnalysisResult> {
	const { signal } = context;
	const report = (stage: AutoEditStage, fraction = 0, detail?: string) => {
		const [start, end] = STAGE_SPAN[stage];
		context.onProgress({
			requestId: request.requestId,
			stage,
			progress: start + (end - start) * Math.min(1, Math.max(0, fraction)),
			detail,
		});
	};

	const videoPath = normalizeVideoSourcePath(request.videoPath);
	if (!videoPath) throw new Error("Aucune vidéo à analyser.");
	await fs.access(videoPath);

	if (request.useCache !== false) {
		const cached = await readCachedAnalysis({ ...request, videoPath });
		if (cached) return cached;
	}

	const preset = getAutoEditPreset(request.presetId);
	const ffmpegPath = await getFfmpegBinaryPath();
	const warnings: string[] = [];
	const tempBase = path.join(
		app.getPath("temp"),
		`recordly-autoedit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
	);
	const wavPath = `${tempBase}.wav`;

	try {
		// 1. Voice audio: the microphone sidecar when there is one.
		report("audio");
		const candidates = await resolveCaptionAudioCandidates(videoPath);
		const microphone = candidates.filter(
			(candidate) => candidate.label === "microphone audio sidecar",
		);
		const voiceCandidates = microphone.length > 0 ? microphone : candidates;
		await extractCaptionAudioSource({
			videoPath,
			ffmpegPath,
			wavPath,
			candidates: voiceCandidates,
		});
		signal.throwIfAborted();
		const sourceDurationMs =
			request.sourceDurationMs && request.sourceDurationMs > 0
				? Math.round(request.sourceDurationMs)
				: await wavDurationMs(wavPath);

		// 2. Word-level transcript with the caption model the user picked.
		report("transcript", 0, "Transcription de la voix…");
		let words: AutoEditWord[] = [];
		try {
			const transcript = await generateCaptionsForSource({
				videoPath,
				captionModelId: await resolveCaptionModelId(request.captionModelId),
				language: request.language || "auto",
				candidates: voiceCandidates,
			});
			words = wordsFromCues(transcript.cues);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const modelMissing = /download|select a whisper model|caption model/i.test(message);
			if (modelMissing && request.providerId !== "none") {
				throw new Error(
					"MODEL_MISSING: Télécharge un modèle de transcription pour repérer les reprises.",
				);
			}
			// Without AI, gaps and speed-ups still work from the audio alone.
			if (request.providerId !== "none") throw error;
			warnings.push(
				modelMissing
					? "Sans modèle de transcription, les hésitations ne sont pas repérées."
					: "La transcription a échoué ; seuls les blancs ont été analysés.",
			);
		}
		signal.throwIfAborted();

		// 3. Silences at the preset's floor.
		report("silence");
		const silences = await detectSilences({
			ffmpegPath,
			wavPath,
			noiseDb: preset.silenceNoiseDb,
			minSilenceMs: preset.minSilenceMs,
			signal,
		});

		// 4. Where the screen moves, to speed those silences up instead of cutting them.
		report("screen", 0, "Analyse de l'écran…");
		let activity: AutoEditRange[] = [...request.cursorActivity];
		try {
			const screen = await detectScreenActivity({
				ffmpegPath,
				videoPath,
				durationMs: sourceDurationMs,
				signal,
				onProgress: (fraction) => report("screen", fraction, "Analyse de l'écran…"),
			});
			activity = [...activity, ...screen];
		} catch (error) {
			if (signal.aborted) throw error;
			warnings.push(
				"L'activité à l'écran n'a pas pu être analysée ; seuls les mouvements du curseur comptent.",
			);
		}

		// 5. The agent flags retakes, false starts and fillers by clause id.
		const clauses = buildClauses(words);
		const drops: AutoEditDrop[] = [];
		if (request.providerId !== "none" && clauses.length > 0) {
			const provider = getProvider(request.providerId);
			const windows = windowClauses(clauses);
			for (const [index, window] of windows.entries()) {
				signal.throwIfAborted();
				report(
					"agent",
					index / windows.length,
					windows.length > 1
						? `L'agent relit la transcription (${index + 1}/${windows.length})…`
						: "L'agent relit la transcription…",
				);
				const raw = await provider.complete({
					prompt: buildAutoEditPrompt(
						window.clauses,
						preset,
						request.language,
						request.reasonLocale,
						request.instructions,
					),
					system: SYSTEM_PROMPT,
					schema: AUTO_EDIT_DROPS_SCHEMA,
					model: request.model,
					signal,
				});
				const validated = validateDrops(raw, window, preset.dropTypes);
				drops.push(...validated.drops);
				warnings.push(...validated.warnings);
			}
		} else if (request.providerId !== "none") {
			warnings.push("Aucune parole détectée : seuls les blancs ont été analysés.");
		}

		// 6. Merge everything into reviewable proposals.
		report("plan");
		const result: AutoEditAnalysisResult = {
			videoPath,
			presetId: preset.id,
			providerId: request.providerId,
			model: request.providerId === "none" ? undefined : request.model,
			instructions: usedInstructions(request) || undefined,
			sourceDurationMs,
			proposals: planCuts({
				preset,
				sourceDurationMs,
				words,
				clauses,
				silences,
				activity,
				drops,
			}),
			warnings,
			createdAt: new Date().toISOString(),
		};
		report("plan", 1);
		await fs
			.writeFile(cachePath(videoPath), JSON.stringify(result, null, "\t"), "utf8")
			.catch(() => undefined);
		return result;
	} finally {
		await fs.rm(wavPath, { force: true }).catch(() => undefined);
	}
}
