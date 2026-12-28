import { env, pipeline } from "@huggingface/transformers";
env.allowLocalModels = false;
env.remoteHost = "https://huggingface.co/";
let extractor;
self.onmessage = async event => {
	const { id, command, texts } = event.data;
	try {
		if (command === "load") {
			extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
				revision: "5356e92506bd45bf15c2295d5c8e19b5bc7abf94",
				dtype: "q8",
				progress_callback: progress => self.postMessage({ id, progress })
			});
			self.postMessage({ id, ready: true });
		} else if (command === "embed") {
			if (!extractor || !Array.isArray(texts) || texts.length > 8) throw new Error("Embedding request unavailable.");
			const output = await extractor(texts, { pooling: "mean", normalize: true });
			self.postMessage({ id, vectors: output.tolist() });
		}
	} catch {
		self.postMessage({ id, error: "Local embedding model could not be loaded or run." });
	}
};
