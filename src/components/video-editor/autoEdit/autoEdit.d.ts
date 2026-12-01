import type { RecordlyAutoEditApi } from "../../../../electron/autoEdit/preload";

declare global {
	interface Window {
		/** Fork feature: AI auto-edit bridge (electron/autoEdit/preload.ts). */
		recordlyAutoEdit?: RecordlyAutoEditApi;
	}
}
