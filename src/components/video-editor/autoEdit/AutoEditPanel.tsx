import { ProgressBar } from "@heroui/react";
import { Button } from "@/components/ui/button";
import {
	ArrowClockwise,
	ArrowCounterClockwise,
	Info,
	MagicWand,
	Play,
	Scissors,
	X,
} from "@/components/ui/icons";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { AUTO_EDIT_PRESETS } from "@/shared/autoEdit/presets";
import {
	type AutoEditProposal,
	type AutoEditProviderId,
	MAX_AUTO_EDIT_INSTRUCTIONS,
} from "@/shared/autoEdit/types";
import { formatTimestamp } from "./strings";
import {
	type AutoEditFilter,
	type AutoEditPanelProps,
	useAutoEditController,
} from "./useAutoEditController";

const KIND_ICON: Record<AutoEditProposal["kind"], string> = {
	retake: "↺",
	false_start: "↺",
	filler: "…",
	silence: "⏸",
	active_silence: "⏩",
};

const PROVIDER_ORDER: Array<Exclude<AutoEditProviderId, "none">> = [
	"claude-code",
	"antigravity",
	"ollama",
];

export function AutoEditPanel(props: AutoEditPanelProps) {
	const c = useAutoEditController(props);
	const { text } = c;

	if (!c.api) return null;
	if (!props.videoSourcePath) {
		return <p className="text-xs text-muted-foreground">{text.noVideo}</p>;
	}
	if (c.multiSource) {
		return <p className="text-xs text-muted-foreground">{text.multiSource}</p>;
	}

	const providerStatus = c.providers.find((provider) => provider.id === c.providerId);
	const filters: AutoEditFilter[] = ["all", "retakes", "silences", "fillers"];
	const allVisibleSelected =
		c.visibleProposals.length > 0 &&
		c.visibleProposals.every((proposal) => c.selected.has(proposal.id));

	return (
		<section className="flex flex-col gap-4">
			<div className="space-y-3 rounded-xl border border-border p-3">
				<label className="flex flex-col gap-1.5">
					<span className="text-[11px] font-medium text-muted-foreground">
						{text.mode}
					</span>
					<Select
						aria-label={text.mode}
						value={c.presetId}
						disabled={c.running}
						onValueChange={(value) => {
							if (value && value in AUTO_EDIT_PRESETS) c.setPresetId(value as never);
						}}
					>
						<SelectTrigger className="h-9 w-full min-w-0 text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{(
								Object.keys(AUTO_EDIT_PRESETS) as Array<
									keyof typeof AUTO_EDIT_PRESETS
								>
							).map((id) => (
								<SelectItem
									key={id}
									value={id}
									textValue={text.presets[id].label}
									aria-label={text.presets[id].label}
								>
									<div className="flex flex-col gap-0.5 py-1">
										<span className="text-xs font-medium">
											{text.presets[id].label}
										</span>
										<span className="text-[11px] text-muted-foreground">
											{text.presets[id].hint}
										</span>
									</div>
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</label>

				<div className="flex flex-col gap-1.5">
					<div className="flex items-center justify-between">
						<span className="text-[11px] font-medium text-muted-foreground">
							{text.agent}
						</span>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="size-6 min-w-6 text-muted-foreground"
							aria-label={text.refresh}
							disabled={c.providersLoading || c.running}
							onClick={() => void c.refreshProviders()}
						>
							<ArrowClockwise className="size-3.5" aria-hidden="true" />
						</Button>
					</div>
					<Select
						aria-label={text.agent}
						value={c.providerId}
						disabled={c.running}
						onValueChange={(value) => {
							if (value) c.setProviderId(value as AutoEditProviderId);
						}}
					>
						<SelectTrigger className="h-9 w-full min-w-0 text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="none" textValue={text.noAi} aria-label={text.noAi}>
								<div className="flex flex-col gap-0.5 py-1">
									<span className="text-xs font-medium">{text.noAi}</span>
									<span className="text-[11px] text-muted-foreground">
										{text.noAiHint}
									</span>
								</div>
							</SelectItem>
							{PROVIDER_ORDER.map((id) => {
								const status = c.providers.find((provider) => provider.id === id);
								const label = status?.label ?? id;
								return (
									<SelectItem
										key={id}
										value={id}
										textValue={label}
										aria-label={label}
									>
										<div className="flex flex-col gap-0.5 py-1">
											<span className="text-xs font-medium">{label}</span>
											<span className="text-[11px] text-muted-foreground">
												{status?.available
													? text.connected
													: (status?.message ?? text.unavailable)}
											</span>
										</div>
									</SelectItem>
								);
							})}
						</SelectContent>
					</Select>

					{c.providerId !== "none" && providerStatus?.available && (
						<Select
							aria-label="Model"
							value={c.model ?? ""}
							disabled={c.running}
							onValueChange={(value) => {
								if (value) c.setModel(String(value));
							}}
						>
							<SelectTrigger className="h-8 w-full min-w-0 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{providerStatus.models.map((option) => (
									<SelectItem
										key={option.id}
										value={option.id}
										textValue={option.label}
										aria-label={option.label}
									>
										<span className="text-xs">{option.label}</span>
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					)}

					{c.providerId !== "none" && providerStatus && !providerStatus.available && (
						<div className="flex items-center justify-between gap-2 rounded-lg bg-default/40 px-2.5 py-2">
							<span className="text-[11px] leading-snug text-muted-foreground">
								{providerStatus.message ?? text.unavailable}
							</span>
							{providerStatus.canStart && (
								<Button
									type="button"
									size="sm"
									variant="secondary"
									disabled={c.startingOllama}
									onClick={() => void c.startOllama()}
									className="h-7 shrink-0 px-2 text-[11px]"
								>
									{c.startingOllama ? text.startingOllama : text.startOllama}
								</Button>
							)}
						</div>
					)}
				</div>

				{c.providerId !== "none" && (
					<label className="flex flex-col gap-1.5">
						<span className="flex items-baseline justify-between text-[11px] font-medium text-muted-foreground">
							<span>
								{text.instructions}{" "}
								<span className="font-normal opacity-70">
									({text.instructionsOptional})
								</span>
							</span>
							{c.instructions.length > MAX_AUTO_EDIT_INSTRUCTIONS * 0.8 && (
								<span className="tabular-nums">
									{c.instructions.length}/{MAX_AUTO_EDIT_INSTRUCTIONS}
								</span>
							)}
						</span>
						<textarea
							value={c.instructions}
							disabled={c.running}
							maxLength={MAX_AUTO_EDIT_INSTRUCTIONS}
							rows={3}
							placeholder={text.instructionsPlaceholder}
							onChange={(event) => c.setInstructions(event.target.value)}
							className="min-h-16 w-full resize-y rounded-lg border border-border bg-transparent px-2.5 py-2 text-xs leading-relaxed placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none disabled:opacity-60"
						/>
					</label>
				)}

				{c.running ? (
					<div className="flex flex-col gap-2">
						<div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
							<span className="truncate">
								{c.progress?.detail ??
									(c.progress ? text.stages[c.progress.stage] : "")}
							</span>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="size-6 min-w-6"
								aria-label={text.cancel}
								onClick={c.cancel}
							>
								<X className="size-3.5" aria-hidden="true" />
							</Button>
						</div>
						<ProgressBar
							aria-label={text.analyze}
							value={Math.round((c.progress?.progress ?? 0) * 100)}
							size="sm"
						>
							<ProgressBar.Track>
								<ProgressBar.Fill />
							</ProgressBar.Track>
						</ProgressBar>
					</div>
				) : (
					<Button
						type="button"
						onClick={() => void c.analyze()}
						disabled={
							c.modelDownload !== null ||
							(c.providerId !== "none" && !providerStatus?.available)
						}
						className="h-9 w-full gap-2 text-sm"
					>
						<MagicWand className="size-4" aria-hidden="true" />
						{c.result ? text.reanalyze : text.analyze}
					</Button>
				)}

				{c.error && (
					<div className="flex flex-col gap-2 rounded-lg border border-danger/30 bg-danger/5 px-2.5 py-2">
						<span className="text-[11px] leading-snug">
							{c.modelMissing ? text.modelMissing : `${text.failed} : ${c.error}`}
						</span>
						{c.modelMissing && (
							<Button
								type="button"
								size="sm"
								variant="secondary"
								disabled={c.modelDownload !== null}
								onClick={() => void c.downloadModel()}
								className="h-7 self-start px-2 text-[11px]"
							>
								{c.modelDownload !== null
									? text.downloading(c.modelDownload)
									: text.downloadModel}
							</Button>
						)}
					</div>
				)}
			</div>

			{c.result && !c.running && (
				<div className="flex flex-col gap-3">
					{c.result.proposals.length === 0 ? (
						<p className="text-xs text-muted-foreground">{text.nothing}</p>
					) : (
						<>
							<div className="flex items-center justify-between gap-2">
								<span className="text-xs font-medium">
									{text.summary(c.result.proposals.length, c.savedLabel)}
								</span>
								<button
									type="button"
									className="text-[11px] text-muted-foreground hover:text-foreground"
									onClick={() => c.setAllVisible(!allVisibleSelected)}
								>
									{allVisibleSelected ? text.selectNone : text.selectAll}
								</button>
							</div>
							{c.fromCache && (
								<span className="text-[11px] text-muted-foreground">
									{text.cached}
								</span>
							)}
							<div className="flex flex-wrap gap-1">
								{filters.map((id) => (
									<button
										key={id}
										type="button"
										onClick={() => c.setFilter(id)}
										className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${
											c.filter === id
												? "bg-accent text-accent-foreground"
												: "bg-default/50 text-muted-foreground hover:text-foreground"
										}`}
									>
										{text.filters[id]}
									</button>
								))}
							</div>
							<ul className="flex flex-col gap-1">
								{c.visibleProposals.map((proposal) => (
									<li
										key={proposal.id}
										className="group flex items-start gap-2 rounded-lg px-1.5 py-1.5 hover:bg-default/40"
									>
										<input
											type="checkbox"
											className="mt-0.5 size-3.5 shrink-0 accent-[var(--accent)]"
											checked={c.selected.has(proposal.id)}
											onChange={() => c.toggle(proposal.id)}
											aria-label={`${text.kinds[proposal.kind]} ${formatTimestamp(proposal.sourceStartMs)}`}
										/>
										<button
											type="button"
											className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
											onClick={() => c.seekTo(proposal)}
										>
											<span className="flex w-full items-center gap-1.5 text-xs">
												<span
													aria-hidden="true"
													className="w-3 text-muted-foreground"
												>
													{KIND_ICON[proposal.kind]}
												</span>
												<span className="font-medium">
													{text.kinds[proposal.kind]}
												</span>
												{proposal.action === "speed" && proposal.speed && (
													<span className="text-muted-foreground">
														{text.speedLabel(proposal.speed)}
													</span>
												)}
												<span className="ml-auto tabular-nums text-[11px] text-muted-foreground">
													{formatTimestamp(proposal.sourceStartMs)}–
													{formatTimestamp(proposal.sourceEndMs)}
												</span>
											</span>
											{(proposal.text || proposal.reason) && (
												<span className="line-clamp-2 pl-[18px] text-[11px] text-muted-foreground">
													{proposal.text ? `« ${proposal.text} »` : ""}
													{proposal.reason ? ` ${proposal.reason}` : ""}
												</span>
											)}
										</button>
										<Button
											type="button"
											variant="ghost"
											size="icon"
											className="size-6 min-w-6 shrink-0 text-muted-foreground"
											aria-label={text.preview}
											onClick={() => c.preview(proposal)}
										>
											<Play className="size-3.5" aria-hidden="true" />
										</Button>
									</li>
								))}
							</ul>
							{c.result.warnings.length > 0 && (
								<div className="flex gap-1.5 text-[11px] text-muted-foreground">
									<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
									<span>{c.result.warnings.join(" ")}</span>
								</div>
							)}
							<Button
								type="button"
								onClick={c.apply}
								disabled={c.selectedCount === 0}
								className="h-9 w-full gap-2 text-sm"
							>
								<Scissors className="size-4" aria-hidden="true" />
								{text.apply(c.selectedCount)}
							</Button>
							<span className="flex items-center gap-1 self-center text-[11px] text-muted-foreground">
								<ArrowCounterClockwise className="size-3" aria-hidden="true" />
								⌘Z
							</span>
						</>
					)}
				</div>
			)}
		</section>
	);
}
