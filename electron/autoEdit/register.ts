import { ipcMain } from "electron";
import { isAutoEditPresetId } from "../../src/shared/autoEdit/presets";
import {
	type AutoEditAnalyzeRequest,
	type AutoEditProviderId,
	type AutoEditRange,
	type AutoEditSettings,
	MAX_AUTO_EDIT_INSTRUCTIONS,
} from "../../src/shared/autoEdit/types";
import { readAppSetting, writeAppSetting } from "../appSettingsStore";
import { analyzeRecording, readCachedAnalysis } from "./analysis";
import { ProcessAbortedError } from "./process";
import { listProviderStatuses } from "./providers";
import { startOllama } from "./providers/ollama";
import { clearCliCache } from "./resolveCli";

export const AUTO_EDIT_PROGRESS_CHANNEL = "auto-edit:progress";
const SETTINGS_KEY = "recordly.autoEdit";
const PROVIDER_IDS = new Set<AutoEditProviderId>(["none", "claude-code", "antigravity", "ollama"]);

const validRequestId = (value: unknown): value is string =>
	typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

function isProviderId(value: unknown): value is AutoEditProviderId {
	return typeof value === "string" && PROVIDER_IDS.has(value as AutoEditProviderId);
}

function readSettings(): AutoEditSettings {
	const saved = readAppSetting(SETTINGS_KEY) as Partial<AutoEditSettings> | null;
	return {
		presetId: isAutoEditPresetId(saved?.presetId) ? saved.presetId : "youtube",
		providerId: isProviderId(saved?.providerId) ? saved.providerId : "none",
		model: typeof saved?.model === "string" ? saved.model.slice(0, 200) : undefined,
		instructions: sanitizeInstructions(saved?.instructions),
	};
}

function sanitizeInstructions(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.slice(0, MAX_AUTO_EDIT_INSTRUCTIONS);
	return trimmed.trim() ? trimmed : undefined;
}

function sanitizeRanges(value: unknown): AutoEditRange[] {
	if (!Array.isArray(value)) return [];
	return value
		.filter(
			(range): range is AutoEditRange =>
				Boolean(range) &&
				Number.isFinite((range as AutoEditRange).startMs) &&
				Number.isFinite((range as AutoEditRange).endMs) &&
				(range as AutoEditRange).endMs > (range as AutoEditRange).startMs,
		)
		.slice(0, 20_000)
		.map((range) => ({ startMs: range.startMs, endMs: range.endMs }));
}

function sanitizeRequest(value: unknown): AutoEditAnalyzeRequest | null {
	if (!value || typeof value !== "object") return null;
	const request = value as Record<string, unknown>;
	if (!validRequestId(request.requestId)) return null;
	if (typeof request.videoPath !== "string" || request.videoPath.length === 0) return null;
	return {
		requestId: request.requestId,
		videoPath: request.videoPath,
		presetId: isAutoEditPresetId(request.presetId) ? request.presetId : "youtube",
		providerId: isProviderId(request.providerId) ? request.providerId : "none",
		model: typeof request.model === "string" ? request.model.slice(0, 200) : undefined,
		instructions: sanitizeInstructions(request.instructions),
		language: typeof request.language === "string" ? request.language.slice(0, 16) : undefined,
		captionModelId:
			typeof request.captionModelId === "string" ? request.captionModelId : undefined,
		reasonLocale:
			typeof request.reasonLocale === "string"
				? request.reasonLocale.slice(0, 16)
				: undefined,
		sourceDurationMs: Number.isFinite(request.sourceDurationMs)
			? (request.sourceDurationMs as number)
			: undefined,
		cursorActivity: sanitizeRanges(request.cursorActivity),
		useCache: request.useCache !== false,
	};
}

/** Fork feature: AI auto-edit. One analysis per editor window, cancellable. */
export function registerAutoEditHandlers() {
	const active = new Map<number, { requestId: string; controller: AbortController }>();

	ipcMain.handle("auto-edit:providers", async (_event, refresh: unknown) => {
		if (refresh === true) clearCliCache();
		return listProviderStatuses();
	});

	ipcMain.handle("auto-edit:start-ollama", () => startOllama());

	ipcMain.handle("auto-edit:get-settings", () => readSettings());

	ipcMain.handle("auto-edit:set-settings", (_event, value: unknown) => {
		const next = { ...readSettings(), ...(value as Partial<AutoEditSettings>) };
		const settings: AutoEditSettings = {
			presetId: isAutoEditPresetId(next.presetId) ? next.presetId : "youtube",
			providerId: isProviderId(next.providerId) ? next.providerId : "none",
			model: typeof next.model === "string" ? next.model.slice(0, 200) : undefined,
			instructions: sanitizeInstructions(next.instructions),
		};
		writeAppSetting(SETTINGS_KEY, settings);
		return settings;
	});

	ipcMain.handle("auto-edit:cached", async (_event, value: unknown) => {
		const request = sanitizeRequest({
			requestId: "cache",
			cursorActivity: [],
			...(value as object),
		});
		return request ? readCachedAnalysis(request) : null;
	});

	ipcMain.handle("auto-edit:analyze", async (event, value: unknown) => {
		const request = sanitizeRequest(value);
		if (!request) return { success: false, error: "Requête d'analyse invalide." };
		const owner = event.sender;
		if (active.has(owner.id)) {
			return { success: false, error: "Une analyse est déjà en cours dans cette fenêtre." };
		}
		const controller = new AbortController();
		const abandon = () => controller.abort();
		active.set(owner.id, { requestId: request.requestId, controller });
		owner.once("destroyed", abandon);
		try {
			const result = await analyzeRecording(request, {
				signal: controller.signal,
				onProgress: (progress) => {
					if (!owner.isDestroyed()) owner.send(AUTO_EDIT_PROGRESS_CHANNEL, progress);
				},
			});
			return { success: true, result };
		} catch (error) {
			if (controller.signal.aborted || error instanceof ProcessAbortedError) {
				return { success: false, canceled: true, error: "Analyse annulée." };
			}
			const message = error instanceof Error ? error.message : String(error);
			const modelMissing = message.startsWith("MODEL_MISSING:");
			console.error("[auto-edit] Analysis failed:", error);
			return {
				success: false,
				code: modelMissing ? "model-missing" : undefined,
				error: modelMissing ? message.replace("MODEL_MISSING:", "").trim() : message,
			};
		} finally {
			owner.removeListener("destroyed", abandon);
			active.delete(owner.id);
		}
	});

	ipcMain.handle("auto-edit:cancel", (event, requestId: unknown) => {
		const job = active.get(event.sender.id);
		if (job && job.requestId === requestId) job.controller.abort();
		return { success: true };
	});
}
