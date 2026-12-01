import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { cursorActivityRanges } from "@/shared/autoEdit/cursorActivity";
import { estimateSavedMs } from "@/shared/autoEdit/planCuts";
import { DEFAULT_AUTO_EDIT_PRESET } from "@/shared/autoEdit/presets";
import type {
	AutoEditAnalysisResult,
	AutoEditPresetId,
	AutoEditProgress,
	AutoEditProposal,
	AutoEditProviderId,
	AutoEditProviderStatus,
} from "@/shared/autoEdit/types";
import { type CaptionModelId, isCaptionModelId } from "@/shared/captionModels";
import { type ClipRegion, type CursorTelemetryPoint, mapSourceTimeToTimelineTime } from "../types";
import { removeSourceRanges } from "./removeSourceRanges";
import { formatDuration, getAutoEditStrings } from "./strings";

export interface AutoEditPanelProps {
	videoSourcePath: string | null;
	sourceDurationMs: number;
	clipRegions: ClipRegion[];
	nextClipIdRef: MutableRefObject<number>;
	applyClipSequence: (clips: ClipRegion[]) => void;
	cursorTelemetry: CursorTelemetryPoint[];
	seekTimeline: (timeSeconds: number, options?: { pause?: boolean }) => void;
	startPlayback: () => void;
	togglePlayPause: () => void;
	isPlaying: boolean;
	locale?: string;
}

export type AutoEditFilter = "all" | "retakes" | "silences" | "fillers";

const FILTER_KINDS: Record<AutoEditFilter, AutoEditProposal["kind"][] | null> = {
	all: null,
	retakes: ["retake", "false_start"],
	silences: ["silence", "active_silence"],
	fillers: ["filler"],
};

function savedCaptionModelId(): CaptionModelId {
	const saved = window.electronAPI?.getAppSetting?.("recordly.captions.model");
	return isCaptionModelId(saved) ? saved : "parakeet-v3";
}

function newRequestId() {
	return `ae-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useAutoEditController(props: AutoEditPanelProps) {
	const api = typeof window === "undefined" ? undefined : window.recordlyAutoEdit;
	const text = getAutoEditStrings(props.locale);

	const [presetId, setPresetId] = useState<AutoEditPresetId>(DEFAULT_AUTO_EDIT_PRESET);
	const [providerId, setProviderId] = useState<AutoEditProviderId>("none");
	const [model, setModel] = useState<string | undefined>();
	const [instructions, setInstructions] = useState("");
	const instructionsRef = useRef(instructions);
	instructionsRef.current = instructions;
	const [providers, setProviders] = useState<AutoEditProviderStatus[]>([]);
	const [providersLoading, setProvidersLoading] = useState(false);
	const [startingOllama, setStartingOllama] = useState(false);

	const [running, setRunning] = useState(false);
	const [progress, setProgress] = useState<AutoEditProgress | null>(null);
	const [result, setResult] = useState<AutoEditAnalysisResult | null>(null);
	const [fromCache, setFromCache] = useState(false);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [filter, setFilter] = useState<AutoEditFilter>("all");
	const [error, setError] = useState<string | null>(null);
	const [modelMissing, setModelMissing] = useState(false);
	const [modelDownload, setModelDownload] = useState<number | null>(null);

	const requestIdRef = useRef<string | null>(null);
	const previewTimerRef = useRef<number | null>(null);
	const isPlayingRef = useRef(props.isPlaying);
	isPlayingRef.current = props.isPlaying;
	const videoRef = useRef(props.videoSourcePath);
	videoRef.current = props.videoSourcePath;

	// Library sequences mix several recordings in one timeline; source times would be ambiguous.
	const multiSource = props.clipRegions.some(
		(clip) => Number.isFinite(clip.sourceMinMs) && (clip.sourceMinMs as number) > 0,
	);

	const loadProviders = useCallback(
		async (refresh = false) => {
			if (!api) return;
			setProvidersLoading(true);
			try {
				setProviders(await api.listProviders(refresh));
			} finally {
				setProvidersLoading(false);
			}
		},
		[api],
	);

	useEffect(() => {
		if (!api) return;
		let disposed = false;
		void api.getSettings().then((settings) => {
			if (disposed) return;
			setPresetId(settings.presetId);
			setProviderId(settings.providerId);
			setModel(settings.model);
			setInstructions(settings.instructions ?? "");
		});
		void loadProviders();
		return () => {
			disposed = true;
		};
	}, [api, loadProviders]);

	// Pick a sensible model once the provider list is known.
	useEffect(() => {
		if (providerId === "none") return;
		const status = providers.find((provider) => provider.id === providerId);
		if (!status || status.models.length === 0) return;
		if (!model || !status.models.some((option) => option.id === model)) {
			const fallback =
				providerId === "claude-code"
					? (status.models.find((option) => option.id === "sonnet") ?? status.models[0])
					: status.models[0];
			setModel(fallback.id);
		}
	}, [providers, providerId, model]);

	useEffect(() => {
		if (!api) return;
		void api.setSettings({ presetId, providerId, model });
	}, [api, presetId, providerId, model]);

	// Typing guidance shouldn't rewrite the settings file on every keystroke.
	useEffect(() => {
		if (!api) return;
		const timer = window.setTimeout(() => void api.setSettings({ instructions }), 500);
		return () => window.clearTimeout(timer);
	}, [api, instructions]);

	// Show the last analysis for this video and settings without running it again.
	useEffect(() => {
		if (!api || !props.videoSourcePath) return;
		let disposed = false;
		void api
			.getCachedAnalysis({
				videoPath: props.videoSourcePath,
				presetId,
				providerId,
				model,
				// Read, not a dependency: editing guidance keeps the current results on screen.
				instructions: instructionsRef.current,
			})
			.then((cached) => {
				if (disposed) return;
				setResult(cached);
				setFromCache(Boolean(cached));
				setSelected(new Set(cached?.proposals.map((proposal) => proposal.id) ?? []));
			});
		return () => {
			disposed = true;
		};
		// Not keyed on `running`: a finished analysis must not be relabelled as cached.
	}, [api, props.videoSourcePath, presetId, providerId, model]);

	useEffect(() => {
		if (!api) return;
		return api.onProgress((next) => {
			if (next.requestId === requestIdRef.current) setProgress(next);
		});
	}, [api]);

	useEffect(
		() => () => {
			if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
			if (requestIdRef.current) void api?.cancel(requestIdRef.current);
		},
		[api],
	);

	const analyze = useCallback(async () => {
		if (!api || !props.videoSourcePath || running) return;
		const requestId = newRequestId();
		const videoPath = props.videoSourcePath;
		requestIdRef.current = requestId;
		setRunning(true);
		setError(null);
		setModelMissing(false);
		setProgress({ requestId, stage: "audio", progress: 0 });
		try {
			const response = await api.analyze({
				requestId,
				videoPath,
				presetId,
				providerId,
				model: providerId === "none" ? undefined : model,
				instructions: providerId === "none" ? undefined : instructions,
				captionModelId: savedCaptionModelId(),
				reasonLocale: props.locale,
				sourceDurationMs: props.sourceDurationMs,
				cursorActivity: cursorActivityRanges(props.cursorTelemetry),
				useCache: false,
			});
			if (videoRef.current !== videoPath) return;
			if (response.success) {
				setResult(response.result);
				setFromCache(false);
				setSelected(new Set(response.result.proposals.map((proposal) => proposal.id)));
				setFilter("all");
			} else if (!response.canceled) {
				setModelMissing(response.code === "model-missing");
				setError(response.error);
			}
		} finally {
			if (requestIdRef.current === requestId) requestIdRef.current = null;
			setRunning(false);
			setProgress(null);
		}
	}, [
		api,
		props.videoSourcePath,
		props.sourceDurationMs,
		props.cursorTelemetry,
		props.locale,
		running,
		presetId,
		providerId,
		model,
		instructions,
	]);

	const cancel = useCallback(() => {
		if (requestIdRef.current) void api?.cancel(requestIdRef.current);
	}, [api]);

	const downloadModel = useCallback(async () => {
		const electronAPI = window.electronAPI;
		if (!electronAPI) return;
		const modelId = savedCaptionModelId();
		setModelDownload(0);
		const unsubscribe = electronAPI.onCaptionModelDownloadProgress((state) => {
			if (state.modelId === modelId) setModelDownload(Math.round(state.progress));
		});
		try {
			const response = await electronAPI.downloadCaptionModel(modelId);
			if (response.success) {
				setModelMissing(false);
				setError(null);
			} else {
				setError(response.error ?? text.failed);
			}
		} finally {
			unsubscribe();
			setModelDownload(null);
		}
	}, [text.failed]);

	const startOllama = useCallback(async () => {
		if (!api) return;
		setStartingOllama(true);
		try {
			await api.startOllama();
			await loadProviders(true);
		} finally {
			setStartingOllama(false);
		}
	}, [api, loadProviders]);

	const visibleProposals = useMemo(() => {
		const kinds = FILTER_KINDS[filter];
		const proposals = result?.proposals ?? [];
		return kinds ? proposals.filter((proposal) => kinds.includes(proposal.kind)) : proposals;
	}, [result, filter]);

	const selectedProposals = useMemo(
		() => (result?.proposals ?? []).filter((proposal) => selected.has(proposal.id)),
		[result, selected],
	);

	const toggle = useCallback((id: string) => {
		setSelected((current) => {
			const next = new Set(current);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}, []);

	const setAllVisible = useCallback(
		(checked: boolean) => {
			setSelected((current) => {
				const next = new Set(current);
				for (const proposal of visibleProposals) {
					if (checked) next.add(proposal.id);
					else next.delete(proposal.id);
				}
				return next;
			});
		},
		[visibleProposals],
	);

	const seekTo = useCallback(
		(proposal: AutoEditProposal) => {
			const timelineMs = mapSourceTimeToTimelineTime(
				proposal.sourceStartMs,
				props.clipRegions,
			);
			props.seekTimeline(timelineMs / 1000, { pause: true });
		},
		[props.clipRegions, props.seekTimeline],
	);

	/** Play the passage with a second of context on each side. */
	const preview = useCallback(
		(proposal: AutoEditProposal) => {
			const startMs = mapSourceTimeToTimelineTime(
				Math.max(0, proposal.sourceStartMs - 1000),
				props.clipRegions,
			);
			const endMs = mapSourceTimeToTimelineTime(
				proposal.sourceEndMs + 1000,
				props.clipRegions,
			);
			props.seekTimeline(startMs / 1000, { pause: true });
			props.startPlayback();
			if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
			previewTimerRef.current = window.setTimeout(
				() => {
					previewTimerRef.current = null;
					if (isPlayingRef.current) props.togglePlayPause();
				},
				Math.max(1500, endMs - startMs),
			);
		},
		[props.clipRegions, props.seekTimeline, props.startPlayback, props.togglePlayPause],
	);

	const apply = useCallback(() => {
		if (selectedProposals.length === 0) return;
		const next = removeSourceRanges({
			clips: props.clipRegions,
			edits: selectedProposals.map((proposal) => ({
				startMs: proposal.sourceStartMs,
				endMs: proposal.sourceEndMs,
				action: proposal.action,
				speed: proposal.speed,
			})),
			sourceDurationMs: props.sourceDurationMs,
			createId: () => `clip-${props.nextClipIdRef.current++}`,
		});
		if (next.length === 0) return;
		// One synchronous update: React batches it into a single undo step.
		props.applyClipSequence(next);
		toast.success(text.applied(selectedProposals.length));
	}, [selectedProposals, props, text]);

	return {
		api,
		text,
		multiSource,
		presetId,
		setPresetId,
		providerId,
		setProviderId,
		model,
		setModel,
		instructions,
		setInstructions,
		providers,
		providersLoading,
		refreshProviders: () => loadProviders(true),
		startingOllama,
		startOllama,
		running,
		progress,
		analyze,
		cancel,
		result,
		fromCache,
		error,
		modelMissing,
		modelDownload,
		downloadModel,
		filter,
		setFilter,
		visibleProposals,
		selected,
		selectedCount: selectedProposals.length,
		savedLabel: formatDuration(estimateSavedMs(selectedProposals)),
		toggle,
		setAllVisible,
		seekTo,
		preview,
		apply,
	};
}
