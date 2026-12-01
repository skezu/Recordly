/**
 * Fork feature: appearance of the recording HUD (the floating bar with the
 * record, source, microphone and camera controls).
 *
 * Stored in localStorage, like the interface language, so a change made in the
 * settings window reaches the open HUD window through the `storage` event.
 */

export type HudLayout = "full" | "compact" | "minimal";

export interface HudAppearance {
	/** Size of the whole bar, 1 = default. */
	scale: number;
	layout: HudLayout;
	/** Opacity of the bar's background, 1 = opaque. Controls stay fully opaque. */
	backgroundOpacity: number;
}

export const HUD_APPEARANCE_STORAGE_KEY = "recordly.hudAppearance";
/** Same-window updates: the `storage` event only fires in other windows. */
const HUD_APPEARANCE_EVENT = "recordly:hud-appearance";

export const HUD_SCALE_MIN = 0.75;
/** The Linux fallback window is 860 DIP wide; the full bar still fits at 1.5×. */
export const HUD_SCALE_MAX = 1.5;
export const HUD_BACKGROUND_OPACITY_MIN = 0.4;

export const DEFAULT_HUD_APPEARANCE: HudAppearance = {
	scale: 1,
	layout: "full",
	backgroundOpacity: 1,
};

const LAYOUTS: readonly HudLayout[] = ["full", "compact", "minimal"];

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

function finiteOr(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Accept anything (old versions, hand edits) and return a valid appearance. */
export function normalizeHudAppearance(value: unknown): HudAppearance {
	const raw = value && typeof value === "object" ? (value as Partial<HudAppearance>) : {};
	return {
		scale: Math.round(clamp(finiteOr(raw.scale, 1), HUD_SCALE_MIN, HUD_SCALE_MAX) * 100) / 100,
		layout: LAYOUTS.includes(raw.layout as HudLayout)
			? (raw.layout as HudLayout)
			: DEFAULT_HUD_APPEARANCE.layout,
		backgroundOpacity:
			Math.round(
				clamp(finiteOr(raw.backgroundOpacity, 1), HUD_BACKGROUND_OPACITY_MIN, 1) * 100,
			) / 100,
	};
}

export function isDefaultHudAppearance(appearance: HudAppearance): boolean {
	return (
		appearance.scale === DEFAULT_HUD_APPEARANCE.scale &&
		appearance.layout === DEFAULT_HUD_APPEARANCE.layout &&
		appearance.backgroundOpacity === DEFAULT_HUD_APPEARANCE.backgroundOpacity
	);
}

export function readHudAppearance(storage: Pick<Storage, "getItem"> = localStorage): HudAppearance {
	try {
		const stored = storage.getItem(HUD_APPEARANCE_STORAGE_KEY);
		return normalizeHudAppearance(stored ? JSON.parse(stored) : null);
	} catch {
		return DEFAULT_HUD_APPEARANCE;
	}
}

export function writeHudAppearance(
	next: Partial<HudAppearance>,
	storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
): HudAppearance {
	const appearance = normalizeHudAppearance({ ...readHudAppearance(storage), ...next });
	try {
		storage.setItem(HUD_APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
	} catch {
		// The change still applies to this window when storage is unavailable.
	}
	window.dispatchEvent(new CustomEvent(HUD_APPEARANCE_EVENT));
	return appearance;
}

/** Call `onChange` when the appearance changes in this window or another one. */
export function subscribeHudAppearance(onChange: () => void): () => void {
	const onStorage = (event: StorageEvent) => {
		if (event.key === HUD_APPEARANCE_STORAGE_KEY || event.key === null) onChange();
	};
	window.addEventListener("storage", onStorage);
	window.addEventListener(HUD_APPEARANCE_EVENT, onChange);
	return () => {
		window.removeEventListener("storage", onStorage);
		window.removeEventListener(HUD_APPEARANCE_EVENT, onChange);
	};
}

/** What each layout shows; the record, audio, camera and hide controls always stay. */
export function getHudLayoutParts(layout: HudLayout) {
	return {
		sourceLabel: layout === "full",
		countdown: layout !== "minimal",
		home: layout !== "minimal",
		dividers: layout !== "minimal",
	};
}

/** Inline style for the bar. `zoom` resizes the layout itself, so the reported
 * click-through bounds and the bar's own state transform stay correct. */
export function getHudBarStyle(appearance: HudAppearance): Record<string, string | number> {
	const style: Record<string, string | number> = {};
	if (appearance.scale !== 1) style.zoom = appearance.scale;
	if (appearance.backgroundOpacity < 1) {
		style.background = `color-mix(in srgb, var(--launch-bar-bg) ${Math.round(
			appearance.backgroundOpacity * 100,
		)}%, transparent)`;
		style.backdropFilter = "blur(12px)";
	}
	return style;
}

/** Distance from the bar's top edge to its buttons at 100% (padding and border). */
const BAR_INSET_PX = 10;

/**
 * HUD menus open from a portal, outside the zoomed bar, a fixed distance above
 * their trigger. Zoom grows the bar's padding, so push them up by what it gained.
 */
export function getHudPopoverOffsetAdjustment(scale: number): number {
	return Math.max(0, Math.round(BAR_INSET_PX * (scale - 1)));
}
