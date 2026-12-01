import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	DEFAULT_HUD_APPEARANCE,
	getHudBarStyle,
	getHudLayoutParts,
	HUD_APPEARANCE_STORAGE_KEY,
	isDefaultHudAppearance,
	normalizeHudAppearance,
	readHudAppearance,
	subscribeHudAppearance,
	writeHudAppearance,
} from "./hudAppearance";

function memoryStorage() {
	const values = new Map<string, string>();
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
	};
}

describe("normalizeHudAppearance", () => {
	it("returns the defaults for missing or broken values", () => {
		expect(normalizeHudAppearance(null)).toEqual(DEFAULT_HUD_APPEARANCE);
		expect(
			normalizeHudAppearance({ scale: "big", layout: "tiny", backgroundOpacity: NaN }),
		).toEqual(DEFAULT_HUD_APPEARANCE);
	});

	it("clamps the size and background opacity", () => {
		expect(normalizeHudAppearance({ scale: 9, backgroundOpacity: 0 })).toMatchObject({
			scale: 1.5,
			backgroundOpacity: 0.4,
		});
		expect(normalizeHudAppearance({ scale: 0.1 }).scale).toBe(0.75);
		expect(normalizeHudAppearance({ scale: 1.234 }).scale).toBe(1.23);
	});
});

describe("stored appearance", () => {
	const listeners: Array<() => void> = [];
	beforeEach(() => {
		vi.stubGlobal("window", {
			dispatchEvent: () => {
				for (const listener of listeners) listener();
				return true;
			},
			addEventListener: (type: string, listener: () => void) => {
				if (type !== "storage") listeners.push(listener);
			},
			removeEventListener: (_type: string, listener: () => void) => {
				const index = listeners.indexOf(listener);
				if (index >= 0) listeners.splice(index, 1);
			},
		});
		vi.stubGlobal("CustomEvent", class {});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		listeners.length = 0;
	});

	it("merges partial updates, persists them and notifies this window", () => {
		const storage = memoryStorage();
		const onChange = vi.fn();
		const unsubscribe = subscribeHudAppearance(onChange);

		writeHudAppearance({ layout: "minimal" }, storage);
		const next = writeHudAppearance({ scale: 1.2 }, storage);

		expect(next).toEqual({ scale: 1.2, layout: "minimal", backgroundOpacity: 1 });
		expect(readHudAppearance(storage)).toEqual(next);
		expect(JSON.parse(storage.getItem(HUD_APPEARANCE_STORAGE_KEY) ?? "{}")).toEqual(next);
		expect(onChange).toHaveBeenCalledTimes(2);
		unsubscribe();
		writeHudAppearance({ scale: 1 }, storage);
		expect(onChange).toHaveBeenCalledTimes(2);
	});

	it("survives unreadable storage", () => {
		const broken = {
			getItem: () => {
				throw new Error("denied");
			},
		};
		expect(readHudAppearance(broken)).toEqual(DEFAULT_HUD_APPEARANCE);
	});
});

describe("layout parts", () => {
	it("keeps every control in the full layout", () => {
		expect(getHudLayoutParts("full")).toEqual({
			sourceLabel: true,
			countdown: true,
			home: true,
			dividers: true,
		});
	});

	it("drops the source name in compact and the secondary controls in minimal", () => {
		expect(getHudLayoutParts("compact")).toMatchObject({ sourceLabel: false, countdown: true });
		expect(getHudLayoutParts("minimal")).toEqual({
			sourceLabel: false,
			countdown: false,
			home: false,
			dividers: false,
		});
	});
});

describe("getHudBarStyle", () => {
	it("adds nothing for the default appearance", () => {
		expect(getHudBarStyle(DEFAULT_HUD_APPEARANCE)).toEqual({});
		expect(isDefaultHudAppearance(DEFAULT_HUD_APPEARANCE)).toBe(true);
	});

	it("zooms the bar and fades only its background", () => {
		expect(getHudBarStyle({ scale: 1.25, layout: "full", backgroundOpacity: 0.6 })).toEqual({
			zoom: 1.25,
			background: "color-mix(in srgb, var(--launch-bar-bg) 60%, transparent)",
			backdropFilter: "blur(12px)",
		});
	});
});

describe("getHudPopoverOffsetAdjustment", () => {
	it("moves menus up only by what the zoomed bar padding gained", async () => {
		const { getHudPopoverOffsetAdjustment } = await import("./hudAppearance");
		expect(getHudPopoverOffsetAdjustment(1)).toBe(0);
		expect(getHudPopoverOffsetAdjustment(0.75)).toBe(0);
		expect(getHudPopoverOffsetAdjustment(1.5)).toBe(5);
	});
});
