import type {
	AutoEditPresetId,
	AutoEditProposalKind,
	AutoEditStage,
} from "@/shared/autoEdit/types";

/**
 * Fork feature strings. Kept out of the upstream locale catalogs so merges from
 * upstream never conflict; French and English only.
 */
const fr = {
	title: "Montage auto",
	mode: "Mode",
	agent: "Agent",
	presets: {
		tight: { label: "Serré", hint: "Shorts, TikTok : aucun blanc" },
		youtube: { label: "Tuto YouTube", hint: "Rythme naturel, sans temps mort" },
		light: { label: "Léger", hint: "Seulement les longs blancs et les reprises" },
	} satisfies Record<AutoEditPresetId, { label: string; hint: string }>,
	noAi: "Sans IA",
	noAiHint: "Blancs et accélérations seulement",
	connected: "connecté",
	unavailable: "indisponible",
	startOllama: "Démarrer Ollama",
	startingOllama: "Démarrage…",
	refresh: "Actualiser",
	analyze: "Analyser la vidéo",
	reanalyze: "Relancer l'analyse",
	cancel: "Annuler",
	stages: {
		audio: "Extraction de la voix…",
		transcript: "Transcription…",
		silence: "Détection des blancs…",
		screen: "Analyse de l'écran…",
		agent: "L'agent relit la transcription…",
		plan: "Préparation des coupes…",
	} satisfies Record<AutoEditStage, string>,
	kinds: {
		retake: "Prise ratée",
		false_start: "Faux départ",
		filler: "Hésitation",
		silence: "Blanc",
		active_silence: "Écran actif",
	} satisfies Record<AutoEditProposalKind, string>,
	filters: { all: "Tout", retakes: "Reprises", silences: "Blancs", fillers: "Hésitations" },
	summary: (count: number, saved: string) =>
		`${count} proposition${count > 1 ? "s" : ""} · −${saved}`,
	apply: (count: number) => `Appliquer ${count} modification${count > 1 ? "s" : ""}`,
	applied: (count: number) =>
		`${count} modification${count > 1 ? "s" : ""} appliquée${count > 1 ? "s" : ""}. ⌘Z pour annuler.`,
	nothing: "Rien à couper : la vidéo est déjà propre.",
	preview: "Écouter",
	selectAll: "Tout cocher",
	selectNone: "Tout décocher",
	noVideo: "Ouvre un enregistrement pour utiliser le montage auto.",
	multiSource: "Le montage auto fonctionne sur un seul enregistrement à la fois.",
	modelMissing: "Un modèle de transcription est nécessaire pour repérer les reprises.",
	downloadModel: "Télécharger le modèle",
	downloading: (percent: number) => `Téléchargement… ${percent} %`,
	cached: "Résultat de la dernière analyse",
	speedLabel: (speed: number) => `×${speed}`,
	failed: "L'analyse a échoué",
	instructions: "Consignes pour l'agent",
	instructionsOptional: "optionnel",
	instructionsPlaceholder:
		"Ex. : garde les blagues, coupe tout passage sur la météo, l'intro doit tenir en 20 s…",
};

type AutoEditStrings = typeof fr;

const en: AutoEditStrings = {
	title: "Auto edit",
	mode: "Mode",
	agent: "Agent",
	presets: {
		tight: { label: "Tight", hint: "Shorts, TikTok: no gaps" },
		youtube: { label: "YouTube tutorial", hint: "Natural pace, no dead air" },
		light: { label: "Light", hint: "Only long gaps and retakes" },
	},
	noAi: "No AI",
	noAiHint: "Gaps and speed-ups only",
	connected: "connected",
	unavailable: "unavailable",
	startOllama: "Start Ollama",
	startingOllama: "Starting…",
	refresh: "Refresh",
	analyze: "Analyze video",
	reanalyze: "Analyze again",
	cancel: "Cancel",
	stages: {
		audio: "Extracting the voice…",
		transcript: "Transcribing…",
		silence: "Finding gaps…",
		screen: "Analyzing the screen…",
		agent: "The agent is reading the transcript…",
		plan: "Preparing cuts…",
	},
	kinds: {
		retake: "Retake",
		false_start: "False start",
		filler: "Filler",
		silence: "Gap",
		active_silence: "Active screen",
	},
	filters: { all: "All", retakes: "Retakes", silences: "Gaps", fillers: "Fillers" },
	summary: (count, saved) => `${count} suggestion${count === 1 ? "" : "s"} · −${saved}`,
	apply: (count) => `Apply ${count} change${count === 1 ? "" : "s"}`,
	applied: (count) => `${count} change${count === 1 ? "" : "s"} applied. ⌘Z to undo.`,
	nothing: "Nothing to cut: the video is already clean.",
	preview: "Listen",
	selectAll: "Select all",
	selectNone: "Select none",
	noVideo: "Open a recording to use auto edit.",
	multiSource: "Auto edit works on one recording at a time.",
	modelMissing: "A transcription model is needed to find retakes.",
	downloadModel: "Download model",
	downloading: (percent) => `Downloading… ${percent}%`,
	cached: "Result of the last analysis",
	speedLabel: (speed) => `×${speed}`,
	failed: "The analysis failed",
	instructions: "Guidance for the agent",
	instructionsOptional: "optional",
	instructionsPlaceholder:
		"E.g. keep the jokes, cut anything about the weather, keep the intro under 20 s…",
};

export function getAutoEditStrings(locale: string | undefined): AutoEditStrings {
	return locale?.toLowerCase().startsWith("fr") ? fr : en;
}

export function formatDuration(ms: number): string {
	const totalSeconds = Math.max(0, Math.round(ms / 1000));
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return minutes > 0 ? `${minutes} min ${String(seconds).padStart(2, "0")} s` : `${seconds} s`;
}

/** m:ss.d — tenths matter for the short gaps auto edit removes. */
export function formatTimestamp(ms: number): string {
	const tenths = Math.max(0, Math.round(ms / 100));
	const minutes = Math.floor(tenths / 600);
	const seconds = Math.floor((tenths % 600) / 10);
	return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths % 10}`;
}
