const { join } = require("node:path");
const blink = require("../../frontend/blink/retrieval");
const pairs = require("../test/fixtures/blink-paraphrases.json");

async function main() {
	if (!process.env.BLINK_MODEL_CACHE) throw new Error("Set BLINK_MODEL_CACHE to a local model cache. This evaluation does not download models.");
	const { pipeline, env } = await import("@huggingface/transformers");
	env.cacheDir = process.env.BLINK_MODEL_CACHE;
	env.allowRemoteModels = process.env.BLINK_ALLOW_MODEL_DOWNLOAD === "1";
	const model = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
		revision: "5356e92506bd45bf15c2295d5c8e19b5bc7abf94", dtype: "q8"
	});
	const negatives = [
		"how do I bake a chocolate cake", "piano chord practice", "weather tomorrow",
		"learn French pronunciation", "grow tomatoes in a garden", "astronomy and distant galaxies",
		"how to repair a bicycle tire", "travel itinerary for Japan", "underwater marine life",
		"paint a landscape in watercolor"
	];
	const output = await model([...pairs.flat(), ...negatives], { pooling: "mean", normalize: true });
	const vectors = output.tolist();
	const docs = pairs.map(([content], index) => ({ type: "practice", id: String(index), title: "Record " + index, field: "notes", content }));
	const totals = { lexical: 0, semantic: 0, hybrid: 0 };
	const semanticMisses = [];
	const fusionWeights = [0.25, 0.5, 1, 2, 4, 10];
	const trials = Object.fromEntries(fusionWeights.map(weight => [weight, 0]));
	const grid = Object.fromEntries([0, .1, .15, .2, .25, .3, .35].flatMap(threshold => [0.1, 0.25, 0.5, 1, 2, 4].map(weight => [threshold + ":" + weight, 0])));
	const linear = Object.fromEntries([0, .02, .05, .1, .2, .4].map(weight => [weight, 0]));
	for (let index = 0; index < pairs.length; index++) {
		const query = vectors[2 * index + 1];
		const ranked = pairs.map((_, other) => ({
			id: String(other),
			score: query.reduce((sum, value, position) => sum + value * vectors[2 * other][position], 0)
		})).sort((a, b) => b.score - a.score);
		const lexical = blink.search(pairs[index][1], docs, 50);
		const contains = rows => rows.slice(0, 5).some(row => row.id === String(index));
		const lexicalById = new Map(lexical.map(hit => [hit.id, hit.score]));
		const maxLexical = Math.max(1, ...lexical.map(hit => hit.score));
		for (const weight of [0, .02, .05, .1, .2, .4]) {
			const order = ranked.map(hit => ({ id: hit.id, score: hit.score + weight * (lexicalById.get(hit.id) ?? 0) / maxLexical }))
				.sort((a, b) => b.score - a.score);
			linear[weight] += Number(contains(order));
		}
		totals.lexical += Number(contains(lexical));
		totals.semantic += Number(contains(ranked));
		if (!contains(ranked)) semanticMisses.push({ query: pairs[index][1], expected: pairs[index][0], nearest: ranked.slice(0, 5).map(hit => ({ text: pairs[Number(hit.id)][0], similarity: Number(hit.score.toFixed(3)) })) });
		for (const threshold of [0, .1, .15, .2, .25, .3, .35]) for (const weight of [0.1, 0.25, 0.5, 1, 2, 4]) {
			const combined = new Map();
			lexical.forEach((hit, rank) => combined.set(hit.id, (combined.get(hit.id) ?? 0) + 1 / (60 + rank)));
			ranked.slice(0, 10).filter(hit => hit.score >= threshold).forEach((hit, rank) =>
				combined.set(hit.id, (combined.get(hit.id) ?? 0) + weight / (60 + rank)));
			grid[threshold + ":" + weight] += Number([...combined].sort((a, b) => b[1] - a[1]).slice(0, 5).some(([id]) => id === String(index)));
		}
		for (const weight of fusionWeights) {
			const combined = new Map();
			lexical.forEach((hit, rank) => combined.set(hit.id, (combined.get(hit.id) ?? 0) + 1 / (60 + rank)));
			ranked.slice(0, 10).filter(hit => hit.score >= .35).forEach((hit, rank) =>
				combined.set(hit.id, (combined.get(hit.id) ?? 0) + weight / (60 + rank)));
			trials[weight] += Number([...combined].sort((a, b) => b[1] - a[1]).slice(0, 5).some(([id]) => id === String(index)));
		}
	}
	totals.hybrid = trials[1];
	const thresholds = [0.2, 0.25, 0.3, 0.35, 0.4];
	const falsePositiveQueries = Object.fromEntries(thresholds.map(threshold => [threshold, 0]));
	for (let index = 0; index < negatives.length; index++) {
		const query = vectors[pairs.length * 2 + index];
		const highest = Math.max(...pairs.map((_, other) =>
			query.reduce((sum, value, position) => sum + value * vectors[2 * other][position], 0)));
		for (const threshold of thresholds) falsePositiveQueries[threshold] += Number(highest >= threshold);
	}
	console.log(JSON.stringify({ total: pairs.length, recallAt5: totals, fusionWeights: trials,
		unrelatedQueries: negatives.length, falsePositiveQueries, bestGrid: Object.entries(grid).sort((a, b) => b[1] - a[1]).slice(0, 8), linear, semanticMisses, dimensions: output.dims[1] }, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
