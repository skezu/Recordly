/** Fork feature: AI auto-edit. Shared by the Electron main process and the editor. */

export type AutoEditPresetId = "tight" | "youtube" | "light";

export type AutoEditProviderId = "none" | "claude-code" | "antigravity" | "ollama";

export interface AutoEditWord {
	text: string;
	/** Recording (source) time. */
	startMs: number;
	endMs: number;
}

export interface AutoEditRange {
	startMs: number;
	endMs: number;
}

/** A run of words between pauses, numbered so the model never handles timestamps. */
export interface AutoEditClause {
	id: string;
	index: number;
	startMs: number;
	endMs: number;
	text: string;
	words: AutoEditWord[];
}

export type AutoEditDropType = "retake" | "false_start" | "filler";

export interface AutoEditDrop {
	id: string;
	type: AutoEditDropType;
	/** For a retake: the clause that holds the take to keep. */
	keptId?: string;
	reason?: string;
}

export type AutoEditProposalKind =
	| "retake"
	| "false_start"
	| "filler"
	| "silence"
	| "active_silence";

export interface AutoEditProposal {
	id: string;
	kind: AutoEditProposalKind;
	action: "cut" | "speed";
	/** Playback rate for `speed` proposals. */
	speed?: number;
	sourceStartMs: number;
	sourceEndMs: number;
	/** Transcript of what is removed, when there is speech in it. */
	text?: string;
	reason?: string;
}

export interface AutoEditAnalysisResult {
	videoPath: string;
	presetId: AutoEditPresetId;
	providerId: AutoEditProviderId;
	model?: string;
	sourceDurationMs: number;
	proposals: AutoEditProposal[];
	warnings: string[];
	createdAt: string;
	/** The author's guidance used for this analysis, so a change invalidates the cache. */
	instructions?: string;
}

export type AutoEditStage = "audio" | "transcript" | "silence" | "screen" | "agent" | "plan";

export interface AutoEditProgress {
	requestId: string;
	stage: AutoEditStage;
	/** 0..1 within the whole analysis. */
	progress: number;
	detail?: string;
}

export interface AutoEditModelOption {
	id: string;
	label: string;
}

export interface AutoEditProviderStatus {
	id: Exclude<AutoEditProviderId, "none">;
	label: string;
	available: boolean;
	/** Why the provider can't be used, for the panel. */
	message?: string;
	models: AutoEditModelOption[];
	/** Ollama is installed but its server is not answering. */
	canStart?: boolean;
}

export interface AutoEditSettings {
	presetId: AutoEditPresetId;
	providerId: AutoEditProviderId;
	model?: string;
	/** Free-form guidance for the agent, written by the user. */
	instructions?: string;
}

export const MAX_AUTO_EDIT_INSTRUCTIONS = 2000;

export interface AutoEditAnalyzeRequest {
	requestId: string;
	videoPath: string;
	presetId: AutoEditPresetId;
	providerId: AutoEditProviderId;
	model?: string;
	language?: string;
	captionModelId?: string;
	/** UI locale, for the reasons the agent writes. */
	reasonLocale?: string;
	instructions?: string;
	/** Recording length as the editor sees it. */
	sourceDurationMs?: number;
	/** Source-time ranges where the cursor moves or clicks. */
	cursorActivity: AutoEditRange[];
	/** Reuse a cached analysis for the same video, preset and model. */
	useCache?: boolean;
}
