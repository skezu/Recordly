import { describe, expect, it } from "vitest";
import { parseAgyModels } from "./antigravity";
import { parseJsonLoose } from "./types";

describe("provider helpers", () => {
	it("parses `agy models` output", () => {
		expect(
			parseAgyModels(
				"Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\n\n",
			),
		).toEqual([{ id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" }]);
	});

	it("extracts JSON wrapped in prose or a code fence", () => {
		expect(parseJsonLoose('Voici :\n```json\n{"drops":[]}\n```')).toEqual({ drops: [] });
		expect(parseJsonLoose('Sure {"drops":[{"id":"S001","type":"filler"}]} done')).toEqual({
			drops: [{ id: "S001", type: "filler" }],
		});
	});
});
