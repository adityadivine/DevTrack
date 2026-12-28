import { CreateMLCEngine } from "@mlc-ai/web-llm";
let engine;
self.onmessage = async event => {
	const { id, command, messages } = event.data;
	try {
		if (command === "load") {
			engine = await CreateMLCEngine("Qwen2.5-0.5B-Instruct-q4f16_1-MLC", {
				initProgressCallback: report => self.postMessage({ id, progress: report.progress, text: report.text })
			});
			self.postMessage({ id, ready: true });
		} else if (command === "generate") {
			if (!engine) throw new Error("Model unavailable");
			const result = await engine.chat.completions.create({
				messages, temperature: 0, max_tokens: 256,
				response_format: { type: "json_object" }
			});
			self.postMessage({ id, text: result.choices[0]?.message?.content ?? "" });
		}
	} catch (error) {
		self.postMessage({ id, error: String(error.message || "Local model failed.") });
	}
};
