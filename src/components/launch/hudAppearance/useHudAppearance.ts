import { useCallback, useSyncExternalStore } from "react";
import {
	DEFAULT_HUD_APPEARANCE,
	type HudAppearance,
	HUD_APPEARANCE_STORAGE_KEY,
	readHudAppearance,
	subscribeHudAppearance,
	writeHudAppearance,
} from "./hudAppearance";

/**
 * Snapshot by raw stored string so `useSyncExternalStore` gets a stable value
 * between changes (a freshly parsed object would re-render forever).
 */
let cachedRaw: string | null | undefined;
let cachedAppearance: HudAppearance = DEFAULT_HUD_APPEARANCE;

function getSnapshot(): HudAppearance {
	let raw: string | null = null;
	try {
		raw = localStorage.getItem(HUD_APPEARANCE_STORAGE_KEY);
	} catch {
		raw = null;
	}
	if (raw !== cachedRaw) {
		cachedRaw = raw;
		cachedAppearance = readHudAppearance();
	}
	return cachedAppearance;
}

export function useHudAppearance() {
	const appearance = useSyncExternalStore(
		subscribeHudAppearance,
		getSnapshot,
		() => DEFAULT_HUD_APPEARANCE,
	);
	const update = useCallback((next: Partial<HudAppearance>) => writeHudAppearance(next), []);
	const reset = useCallback(() => writeHudAppearance(DEFAULT_HUD_APPEARANCE), []);
	return { appearance, update, reset };
}
