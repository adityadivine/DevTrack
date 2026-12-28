const { join } = require("node:path");
const blink = require("../../frontend/blink/retrieval");
const pairs = require("../test/fixtures/blink-paraphrases.json");
const negatives = require("../test/fixtures/blink-negative-queries.json");

async function main() {
	if (!process.env.BLINK_MODEL_CACHE) throw new Error("Set BLINK_MODEL_CACHE to a local model cache. This evaluation does not download models.");
	const { pipeline, env } = await import("@huggingface/transformers");
	env.cacheDir = process.env.BLINK_MODEL_CACHE;
	env.allowRemoteModels = process.env.BLINK_ALLOW_MODEL_DOWNLOAD === "1";
	const model = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
		revision: "5356e92506bd45bf15c2295d5c8e19b5bc7abf94", dtype: "q8"
	});
	const output = await model([...pairs.flat(), ...negatives], { pooling: "mean", normalize: true });
	const vectors = output.tolist();
	const queryVariants = [
		query => "data structures and algorithms: " + query,
		query => "coding interview practice: " + query,
		query => "Find relevant notes about " + query,
		query => "Represent this sentence for searching relevant passages: " + query
	];
	const expandedOutput = await model(pairs.flatMap(([, query]) => queryVariants.map(expand => expand(query))), { pooling: "mean", normalize: true });
	const expandedVectors = expandedOutput.tolist();
	const expansionRecall = Array(queryVariants.length).fill(0);
	const ensembleRecall = { maximum: 0, average: 0, rankFusion: 0 };
	const docs = pairs.map(([content], index) => ({ type: "practice", id: String(index), title: "Record " + index, field: "notes", content }));
	const totals = { lexical: 0, semantic: 0, hybrid: 0 };
	const semanticMisses = [];
	const fusionWeights = [0.25, 0.5, 1, 2, 4, 10];
	const trials = Object.fromEntries(fusionWeights.map(weight => [weight, 0]));
	const grid = Object.fromEntries([0, .1, .15, .2, .25, .3, .35, .4, .45, .5, .55, .6].flatMap(threshold => [0.1, 0.25, 0.5, 1, 2, 4].map(weight => [threshold + ":" + weight, 0])));
	const linear = Object.fromEntries([0, .02, .05, .1, .2, .4].map(weight => [weight, 0]));
	const margins = [0, .03, .06, .1];
	const confidence = Object.fromEntries([.25, .35, .45, .55].flatMap(threshold => margins.map(margin => [threshold + ":" + margin, { recall: 0, unrelatedAccepted: 0 }])));
	for (let index = 0; index < pairs.length; index++) {
		const query = vectors[2 * index + 1];
		const ranked = pairs.map((_, other) => ({
			id: String(other),
			score: query.reduce((sum, value, position) => sum + value * vectors[2 * other][position], 0)
		})).sort((a, b) => b.score - a.score);
		const lexical = blink.search(pairs[index][1], docs, 50);
		const contains = rows => rows.slice(0, 5).some(row => row.id === String(index));
		for (const threshold of [.25, .35, .45, .55]) for (const margin of margins) {
			const combined = new Map();
			lexical.forEach((hit, rank) => combined.set(hit.id, 1 / (60 + rank)));
			if (ranked[0].score >= threshold && ranked[0].score - ranked[1].score >= margin) {
				ranked.slice(0, 10).filter(hit => hit.score >= threshold).forEach((hit, rank) => combined.set(hit.id, (combined.get(hit.id) ?? 0) + 1 / (60 + rank)));
			}
			confidence[threshold + ":" + margin].recall += Number([...combined].sort((a, b) => b[1] - a[1]).slice(0, 5).some(([id]) => id === String(index)));
		}
		const variantRanks = [];
		for (let variant = 0; variant < queryVariants.length; variant++) {
			const vector = expandedVectors[index * queryVariants.length + variant];
			const order = pairs.map((_, other) => ({ id: String(other), score: vector.reduce((sum, value, position) => sum + value * vectors[2 * other][position], 0) })).sort((a, b) => b.score - a.score);
			variantRanks.push(order);
			expansionRecall[variant] += Number(contains(order));
		}
		const allRanks = [ranked, ...variantRanks];
		const scores = pairs.map((_, other) => {
			const id = String(other);
			const hits = allRanks.map(order => ({ rank: order.findIndex(hit => hit.id === id), score: order.find(hit => hit.id === id).score }));
			return { id, maximum: Math.max(...hits.map(hit => hit.score)), average: hits.reduce((sum, hit) => sum + hit.score, 0) / hits.length,
				rankFusion: hits.reduce((sum, hit) => sum + 1 / (60 + hit.rank), 0) };
		});
		for (const method of Object.keys(ensembleRecall)) ensembleRecall[method] += Number(contains([...scores].sort((a, b) => b[method] - a[method])));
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
		for (const threshold of [0, .1, .15, .2, .25, .3, .35, .4, .45, .5, .55, .6]) for (const weight of [0.1, 0.25, 0.5, 1, 2, 4]) {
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
	const thresholds = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6];
	const falsePositiveQueries = Object.fromEntries(thresholds.map(threshold => [threshold, 0]));
	for (let index = 0; index < negatives.length; index++) {
		const query = vectors[pairs.length * 2 + index];
		const similarities = pairs.map((_, other) => query.reduce((sum, value, position) => sum + value * vectors[2 * other][position], 0)).sort((a, b) => b - a);
		const highest = similarities[0];
		for (const threshold of thresholds) falsePositiveQueries[threshold] += Number(highest >= threshold);
		for (const threshold of [.25, .35, .45, .55]) for (const margin of margins) {
			confidence[threshold + ":" + margin].unrelatedAccepted += Number(highest >= threshold && highest - similarities[1] >= margin);
		}
	}
	console.log(JSON.stringify({ total: pairs.length, recallAt5: totals, fusionWeights: trials,
		unrelatedQueries: negatives.length, falsePositiveQueries, confidence, bestGrid: Object.entries(grid).sort((a, b) => b[1] - a[1]).slice(0, 8), linear, expansionRecall, ensembleRecall, semanticMisses, dimensions: output.dims[1] }, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
