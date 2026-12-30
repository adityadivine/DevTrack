const fs = require("node:fs");
const path = require("node:path");
const blink = require("../../frontend/blink/retrieval");
const workflow = require("../../frontend/blink/workflow");

const SETS = {
	paraphrase: {
		pairs: path.resolve(__dirname, "../test/fixtures/blink-paraphrases.json"),
		negatives: path.resolve(__dirname, "../test/fixtures/blink-negative-queries.json")
	},
	holdout: {
		pairs: path.resolve(__dirname, "../test/fixtures/blink-holdout-paraphrases.json"),
		negatives: path.resolve(__dirname, "../test/fixtures/blink-holdout-negatives.json")
	}
};
const FUSION = { threshold: 0.35, lowThreshold: 0.30, lexicalWeight: 0.4 };

function isModelDirectory(directory) {
	return Boolean(directory) && fs.existsSync(path.join(directory, "config.json"));
}

function resolveLocalModelPath(env = process.env) {
	const candidates = [];
	if (env.BLINK_MODEL_PATH) candidates.push(env.BLINK_MODEL_PATH);
	if (env.BLINK_MODEL_CACHE) {
		const base = path.join(env.BLINK_MODEL_CACHE, "Xenova", "all-MiniLM-L6-v2");
		candidates.push(
			path.join(base, "5356e92506bd45bf15c2295d5c8e19b5bc7abf94"),
			base,
			env.BLINK_MODEL_CACHE
		);
	}
	return candidates.find(isModelDirectory) ?? null;
}

async function loadModel(env = process.env) {
	const { pipeline, env: transformersEnv } = await import("@huggingface/transformers");
	const allowDownload = env.BLINK_ALLOW_MODEL_DOWNLOAD === "1";
	const localPath = resolveLocalModelPath(env);
	transformersEnv.allowRemoteModels = allowDownload;
	transformersEnv.allowLocalModels = Boolean(localPath) || !allowDownload;
	if (env.BLINK_MODEL_CACHE) transformersEnv.cacheDir = env.BLINK_MODEL_CACHE;
	if (!localPath && !allowDownload) {
		throw new Error("Set BLINK_MODEL_PATH or BLINK_MODEL_CACHE to a local model directory. This evaluation does not download models unless BLINK_ALLOW_MODEL_DOWNLOAD=1.");
	}
	if (localPath) {
		const model = await pipeline("feature-extraction", localPath, { dtype: "q8" });
		return { model, source: "local", localPath };
	}
	const model = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
		revision: "5356e92506bd45bf15c2295d5c8e19b5bc7abf94", dtype: "q8"
	});
	return { model, source: "download", localPath: null };
}

function semanticHitsFor(queryVector, docVectors) {
	return docVectors
		.map((vector, index) => ({
			id: String(index),
			similarity: queryVector.reduce((sum, value, position) => sum + value * vector[position], 0)
		}))
		.sort((a, b) => b.similarity - a.similarity);
}

function semanticRecords(docs, rankedSemantic) {
	return rankedSemantic.map(hit => ({
		...docs[Number(hit.id)], similarity: hit.similarity
	}));
}

async function main() {
	const setName = process.env.BLINK_EVAL_SET || "paraphrase";
	const fixture = SETS[setName];
	if (!fixture) throw new Error("BLINK_EVAL_SET must be one of: " + Object.keys(SETS).join(", "));
	const pairs = JSON.parse(fs.readFileSync(fixture.pairs, "utf8"));
	const negatives = JSON.parse(fs.readFileSync(fixture.negatives, "utf8"));
	const started = Date.now();
	const loaded = await loadModel();
	const loadMs = Date.now() - started;
	const model = loaded.model;
	const embedStarted = Date.now();
	const output = await model([...pairs.flat(), ...negatives], { pooling: "mean", normalize: true });
	const embedMs = Date.now() - embedStarted;
	const vectors = output.tolist();
	const docs = pairs.map(([content], index) => ({
		type: "practice", id: String(index), title: "Record " + index, field: "notes", content
	}));
	const docVectors = pairs.map((_, index) => vectors[2 * index]);
	const queryVectors = pairs.map((_, index) => vectors[2 * index + 1]);
	const negativeVectors = negatives.map((_, index) => vectors[pairs.length * 2 + index]);
	const recall = { lexical: 0, semantic: 0, hybrid: 0 };
	const scans = [0.20, 0.25, 0.30, 0.35, 0.40, 0.45].map(threshold => ({
		threshold, recallAt5: 0, unrelatedAccepted: 0
	}));
	const semanticMisses = [];
	const hybridMisses = [];
	for (let index = 0; index < pairs.length; index++) {
		const query = pairs[index][1];
		const expected = String(index);
		const lexical = blink.search(query, docs, 50);
		const rankedSemantic = semanticHitsFor(queryVectors[index], docVectors);
		const semanticHits = blink.uniqueRecords(semanticRecords(docs, rankedSemantic), 10);
		const hybrid = workflow.fuseHits(lexical, semanticHits, FUSION);
		const lexicalContains = lexical.slice(0, 5).some(hit => hit.id === expected);
		const semanticContains = rankedSemantic.slice(0, 5).some(hit => hit.id === expected);
		const hybridContains = hybrid.slice(0, 5).some(hit => hit.id === expected);
		if (lexicalContains) recall.lexical++;
		if (semanticContains) recall.semantic++;
		if (hybridContains) recall.hybrid++;
		if (!semanticContains) {
			semanticMisses.push({
				query, expected: pairs[index][0],
				nearest: rankedSemantic.slice(0, 5).map(hit => ({
					text: pairs[Number(hit.id)][0], similarity: Number(hit.similarity.toFixed(3))
				}))
			});
		}
		if (!hybridContains) {
			hybridMisses.push({
				query, expected: pairs[index][0],
				ranked: hybrid.slice(0, 5).map(hit => ({
					id: hit.id, text: hit.content, similarity: hit.similarity ?? null, fusion: Number((hit.fusion ?? 0).toFixed(3))
				}))
			});
		}
		for (const scan of scans) {
			const fused = workflow.fuseHits(lexical, semanticHits, {
				...FUSION, threshold: scan.threshold, lowThreshold: scan.threshold
			});
			if (fused.slice(0, 5).some(hit => hit.id === expected)) scan.recallAt5++;
		}
	}
	const thresholds = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6];
	const semanticFalsePositives = Object.fromEntries(thresholds.map(threshold => [threshold, 0]));
	let hybridFalsePositives = 0;
	let lexicalFalsePositives = 0;
	for (let index = 0; index < negatives.length; index++) {
		const query = negatives[index];
		const rankedSemantic = semanticHitsFor(negativeVectors[index], docVectors);
		const highest = rankedSemantic[0].similarity;
		for (const threshold of thresholds) semanticFalsePositives[threshold] += Number(highest >= threshold);
		const lexical = blink.search(query, docs, 50);
		const semanticHits = blink.uniqueRecords(semanticRecords(docs, rankedSemantic), 10);
		const hybrid = workflow.fuseHits(lexical, semanticHits, FUSION);
		if (hybrid.length) hybridFalsePositives++;
		for (const scan of scans) {
			const fused = workflow.fuseHits(lexical, semanticHits, {
				...FUSION, threshold: scan.threshold, lowThreshold: scan.threshold
			});
			if (fused.length) scan.unrelatedAccepted++;
		}
		if (lexical.length) lexicalFalsePositives++;
	}
	console.log(JSON.stringify({
		fixture: setName, total: pairs.length,
		strategy: {
			lexical: "Porter stemming, stop words and a local domain concept glossary in BM25",
			fusion: "deduplicated linear blend: normalized lexical score * 0.4 + semantic similarity; semantic >= 0.35, or >= 0.30 when a qualified lexical match supports the same record",
			...FUSION
		},
		recallAt5: recall,
		unrelatedQueries: negatives.length,
		falsePositiveQueries: semanticFalsePositives,
		falsePositiveQueriesAtProductionFusion: {
			lexical: lexicalFalsePositives,
			semantic: semanticFalsePositives[FUSION.threshold],
			hybrid: hybridFalsePositives
		},
		hybridThresholdScan: scans,
		semanticMisses,
		hybridMisses,
		dimensions: output.dims[1],
		model: {
			source: loaded.source, localPath: loaded.localPath, loadMs, embedMs,
			hardware: { platform: process.platform, arch: process.arch, cores: require("node:os").cpus().length, memoryGB: Math.round(require("node:os").totalmem() / 1073741824) }
		}
	}, null, 2));
}

if (require.main === module) {
	main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { SETS, FUSION, resolveLocalModelPath, loadModel };
