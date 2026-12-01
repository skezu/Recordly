import { contextBridge, ipcRenderer } from "electron";
import type {
	AutoEditAnalysisResult,
	AutoEditAnalyzeRequest,
	AutoEditProgress,
	AutoEditProviderStatus,
	AutoEditSettings,
} from "../../src/shared/autoEdit/types";

export type AutoEditAnalyzeResponse =
	| { success: true; result: AutoEditAnalysisResult }
	| { success: false; error: string; canceled?: boolean; code?: "model-missing" };

const api = {
	listProviders: (refresh = false): Promise<AutoEditProviderStatus[]> =>
		ipcRenderer.invoke("auto-edit:providers", refresh),
	startOllama: (): Promise<boolean> => ipcRenderer.invoke("auto-edit:start-ollama"),
	getSettings: (): Promise<AutoEditSettings> => ipcRenderer.invoke("auto-edit:get-settings"),
	setSettings: (settings: Partial<AutoEditSettings>): Promise<AutoEditSettings> =>
		ipcRenderer.invoke("auto-edit:set-settings", settings),
	getCachedAnalysis: (
		request: Pick<
			AutoEditAnalyzeRequest,
			"videoPath" | "presetId" | "providerId" | "model" | "instructions"
		>,
	): Promise<AutoEditAnalysisResult | null> => ipcRenderer.invoke("auto-edit:cached", request),
	analyze: (request: AutoEditAnalyzeRequest): Promise<AutoEditAnalyzeResponse> =>
		ipcRenderer.invoke("auto-edit:analyze", request),
	cancel: (requestId: string): Promise<{ success: boolean }> =>
		ipcRenderer.invoke("auto-edit:cancel", requestId),
	onProgress: (callback: (progress: AutoEditProgress) => void) => {
		const listener = (_event: Electron.IpcRendererEvent, progress: AutoEditProgress) =>
			callback(progress);
		ipcRenderer.on("auto-edit:progress", listener);
		return () => {
			ipcRenderer.removeListener("auto-edit:progress", listener);
		};
	},
};

export type RecordlyAutoEditApi = typeof api;

/** Fork feature: exposed apart from `electronAPI` so upstream merges never touch it. */
export function exposeAutoEditApi() {
	contextBridge.exposeInMainWorld("recordlyAutoEdit", api);
}
