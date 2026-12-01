import type { AutoEditRange } from "../../src/shared/autoEdit/types";
import { parseSilenceIntervals } from "../ipc/captions/silence";
import { runProcess } from "./process";

const FFMPEG_TIMEOUT_MS = 30 * 60 * 1000;

/** Audio silences at the preset's noise floor (ffmpeg silencedetect). */
export async function detectSilences(options: {
	ffmpegPath: string;
	wavPath: string;
	noiseDb: number;
	minSilenceMs: number;
	signal?: AbortSignal;
}): Promise<AutoEditRange[]> {
	// Detect from a short floor so every preset can pick its own threshold later.
	const minSeconds = Math.max(0.1, Math.min(options.minSilenceMs, 300) / 1000);
	const { stderr, code } = await runProcess(options.ffmpegPath, {
		args: [
			"-hide_banner",
			"-nostats",
			"-i",
			options.wavPath,
			"-af",
			`silencedetect=noise=${options.noiseDb}dB:d=${minSeconds}`,
			"-f",
			"null",
			"-",
		],
		signal: options.signal,
		timeoutMs: FFMPEG_TIMEOUT_MS,
	});
	if (code !== 0) throw new Error("Silence detection failed.");
	return parseSilenceIntervals(stderr).map((interval) => ({
		startMs: interval.startMs,
		endMs: interval.endMs,
	}));
}

/**
 * Typing one character changes a few pixels, which is a tiny mean frame
 * difference. A very sensitive floor keeps typing and scrolling "active".
 */
const FREEZE_NOISE_DB = -80;

const FREEZE_START = /freeze_start:\s*([\d.]+)/;
const FREEZE_END = /freeze_end:\s*([\d.]+)/;
const DURATION = /Duration:\s*(\d+):(\d+):([\d.]+)/;
const TIME = /time=(\d+):(\d+):([\d.]+)/;

function toMs(h: string, m: string, s: string) {
	return Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000);
}

/** Parse ffmpeg freezedetect output into frozen (static screen) ranges. */
export function parseFreezeRanges(stderr: string, durationMs: number): AutoEditRange[] {
	const ranges: AutoEditRange[] = [];
	let start: number | null = null;
	for (const line of stderr.split(/\r?\n/)) {
		const startMatch = FREEZE_START.exec(line);
		if (startMatch) {
			start = Math.round(Number(startMatch[1]) * 1000);
			continue;
		}
		const endMatch = FREEZE_END.exec(line);
		if (endMatch && start !== null) {
			ranges.push({ startMs: start, endMs: Math.round(Number(endMatch[1]) * 1000) });
			start = null;
		}
	}
	// A freeze that lasts until the end of the file has no end line.
	if (start !== null && durationMs > start) ranges.push({ startMs: start, endMs: durationMs });
	return ranges;
}

/** Complement of the frozen ranges: where the screen changes. */
export function invertRanges(ranges: AutoEditRange[], durationMs: number): AutoEditRange[] {
	const active: AutoEditRange[] = [];
	let cursor = 0;
	for (const range of [...ranges].sort((a, b) => a.startMs - b.startMs)) {
		if (range.startMs > cursor) active.push({ startMs: cursor, endMs: range.startMs });
		cursor = Math.max(cursor, range.endMs);
	}
	if (cursor < durationMs) active.push({ startMs: cursor, endMs: durationMs });
	return active;
}

/**
 * Ranges where the picture changes (typing, scrolling, windows moving), from a
 * downscaled 5 fps decode with ffmpeg freezedetect (about 200x realtime with VideoToolbox).
 */
export async function detectScreenActivity(options: {
	ffmpegPath: string;
	videoPath: string;
	durationMs: number;
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
}): Promise<AutoEditRange[]> {
	let durationMs = options.durationMs;
	const { stderr, code } = await runProcess(options.ffmpegPath, {
		args: [
			"-hide_banner",
			"-hwaccel",
			"videotoolbox",
			"-i",
			options.videoPath,
			"-map",
			"0:v:0",
			"-vf",
			`fps=5,scale=640:-2,freezedetect=n=${FREEZE_NOISE_DB}dB:d=0.6`,
			"-an",
			"-f",
			"null",
			"-",
		].filter((arg, index, all) =>
			// videotoolbox is macOS only.
			process.platform === "darwin"
				? true
				: !(arg === "-hwaccel" || all[index - 1] === "-hwaccel"),
		),
		signal: options.signal,
		timeoutMs: FFMPEG_TIMEOUT_MS,
		onStderr: (chunk) => {
			const duration = DURATION.exec(chunk);
			if (duration && !durationMs) durationMs = toMs(duration[1], duration[2], duration[3]);
			const time = TIME.exec(chunk);
			if (time && durationMs > 0) {
				options.onProgress?.(Math.min(1, toMs(time[1], time[2], time[3]) / durationMs));
			}
		},
	});
	if (code !== 0) throw new Error("Screen activity detection failed.");
	return invertRanges(parseFreezeRanges(stderr, durationMs), durationMs);
}
