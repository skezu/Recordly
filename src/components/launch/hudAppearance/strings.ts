import type { HudLayout } from "./hudAppearance";

/**
 * Fork feature strings, kept out of the upstream locale catalogs so syncing
 * with upstream never conflicts. French and English only.
 */
const fr = {
	title: "Barre d'enregistrement",
	description:
		"Personnalise la barre flottante avec les boutons d'enregistrement, de source, de micro et de caméra. Les changements s'appliquent tout de suite.",
	preview: "Aperçu",
	size: "Taille",
	layout: "Disposition",
	layouts: {
		full: "Complète",
		compact: "Compacte",
		minimal: "Minimaliste",
	} satisfies Record<HudLayout, string>,
	layoutHints: {
		full: "Tous les boutons et le nom de la source.",
		compact: "Tous les boutons, sans le nom de la source.",
		minimal: "Enregistrer, source, micro, caméra et masquer seulement.",
	} satisfies Record<HudLayout, string>,
	background: "Opacité du fond",
	reset: "Réinitialiser",
	sourceName: "Écran principal",
};

type HudAppearanceStrings = typeof fr;

const en: HudAppearanceStrings = {
	title: "Recording bar",
	description:
		"Customize the floating bar with the record, source, microphone and camera buttons. Changes apply right away.",
	preview: "Preview",
	size: "Size",
	layout: "Layout",
	layouts: { full: "Full", compact: "Compact", minimal: "Minimal" },
	layoutHints: {
		full: "Every button and the source name.",
		compact: "Every button, without the source name.",
		minimal: "Record, source, microphone, camera and hide only.",
	},
	background: "Background opacity",
	reset: "Reset",
	sourceName: "Main display",
};

export function getHudAppearanceStrings(locale: string | undefined): HudAppearanceStrings {
	return locale?.toLowerCase().startsWith("fr") ? fr : en;
}
