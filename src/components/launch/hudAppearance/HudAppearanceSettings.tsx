import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceItem } from "@/components/ui/choice-group";
import { House, MicrophoneIcon, MonitorIcon, VideoCameraIcon, XIcon } from "@/components/ui/icons";
import { SettingsRow } from "@/components/video-editor/SettingsRow";
import { SliderControl } from "@/components/video-editor/SliderControl";
import { useI18n } from "@/contexts/I18nContext";
import { CountdownDelayIcon } from "../CountdownDelayIcon";
import styles from "../LaunchWindow.module.css";
import {
	getHudBarStyle,
	getHudLayoutParts,
	HUD_BACKGROUND_OPACITY_MIN,
	HUD_SCALE_MAX,
	HUD_SCALE_MIN,
	type HudAppearance,
	type HudLayout,
	isDefaultHudAppearance,
} from "./hudAppearance";
import { getHudAppearanceStrings } from "./strings";
import { useHudAppearance } from "./useHudAppearance";

const LAYOUTS: HudLayout[] = ["full", "compact", "minimal"];

/** A static copy of the idle bar, drawn with the HUD's own styles. */
function HudPreview({ appearance, sourceName }: { appearance: HudAppearance; sourceName: string }) {
	const parts = getHudLayoutParts(appearance.layout);
	const icon = "size-5 shrink-0";
	const button = "flex size-9 shrink-0 items-center justify-center rounded-lg";
	return (
		<div
			aria-hidden="true"
			className="launch-theme flex min-h-24 items-center justify-center overflow-hidden rounded-xl border border-border bg-[repeating-conic-gradient(var(--default)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] px-3 py-5"
		>
			<div
				className={`${styles.bar} ${styles.recordingBar}`}
				style={getHudBarStyle(appearance)}
			>
				<div className={styles.recordingControls}>
					<span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-danger">
						<span className="size-4 rounded-full bg-white" />
					</span>
					{parts.sourceLabel ? (
						<span className="flex h-9 w-[120px] items-center gap-2 px-2 text-[13px]">
							<MonitorIcon className={icon} />
							<span className="truncate">{sourceName}</span>
						</span>
					) : (
						<span className={button}>
							<MonitorIcon className={icon} />
						</span>
					)}
					{parts.dividers && <span className={styles.sourceDivider} />}
					<span className={button}>
						<MicrophoneIcon className={icon} />
					</span>
					<span className={button}>
						<VideoCameraIcon className={icon} />
					</span>
					{parts.countdown && (
						<span className={button}>
							<CountdownDelayIcon seconds={0} className={icon} />
						</span>
					)}
					{parts.dividers && <span className={styles.sourceDivider} />}
					{parts.home && (
						<span className={button}>
							<House weight="fill" className={icon} />
						</span>
					)}
					<span className={button}>
						<XIcon className={icon} />
					</span>
				</div>
			</div>
		</div>
	);
}

/** Fork feature: Settings → Recording → Recording bar. */
export function HudAppearanceSettings() {
	const { locale } = useI18n();
	const text = getHudAppearanceStrings(locale);
	const { appearance, update, reset } = useHudAppearance();
	const percent = (value: number) => `${Math.round(value * 100)} %`;

	return (
		<section className="flex flex-col gap-4" aria-label={text.title}>
			<header className="dashboard-settings-group dashboard-settings-subgroup">
				<h2>{text.title}</h2>
				<p>{text.description}</p>
			</header>
			<HudPreview appearance={appearance} sourceName={text.sourceName} />
			<div className="settings-group">
				<SettingsRow
					title={text.layout}
					description={text.layoutHints[appearance.layout]}
					descriptionInline
					stacked
				>
					<ChoiceGroup
						type="single"
						aria-label={text.layout}
						value={appearance.layout}
						onValueChange={(value) => {
							if (LAYOUTS.includes(value as HudLayout))
								update({ layout: value as HudLayout });
						}}
						fullWidth
						size="sm"
					>
						{LAYOUTS.map((layout) => (
							<ChoiceItem key={layout} value={layout} className="flex-1">
								{text.layouts[layout]}
							</ChoiceItem>
						))}
					</ChoiceGroup>
				</SettingsRow>
				<SettingsRow title={text.size}>
					<div className="w-56">
						<SliderControl
							label={text.size}
							hideLabel
							startContent={<MonitorIcon size={12} />}
							endContent={<MonitorIcon size={20} />}
							value={appearance.scale}
							min={HUD_SCALE_MIN}
							max={HUD_SCALE_MAX}
							step={0.05}
							onChange={(scale) => update({ scale })}
							formatValue={percent}
						/>
					</div>
				</SettingsRow>
				<SettingsRow title={text.background}>
					<div className="w-56">
						<SliderControl
							label={text.background}
							hideLabel
							value={appearance.backgroundOpacity}
							min={HUD_BACKGROUND_OPACITY_MIN}
							max={1}
							step={0.05}
							onChange={(backgroundOpacity) => update({ backgroundOpacity })}
							formatValue={percent}
						/>
					</div>
				</SettingsRow>
			</div>
			<Button
				type="button"
				size="sm"
				variant="secondary"
				className="self-start"
				disabled={isDefaultHudAppearance(appearance)}
				onClick={reset}
			>
				{text.reset}
			</Button>
		</section>
	);
}
