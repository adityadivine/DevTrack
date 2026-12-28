import { Annotation, StateGraph, START, END } from "@langchain/langgraph";

self.importScripts("retrieval.js");
const State = Annotation.Root({
	query: Annotation(),
	documents: Annotation(),
	hits: Annotation(),
	warning: Annotation()
});

const graph = new StateGraph(State)
	.addNode("validate", state => {
		if (typeof state.query !== "string" || state.query.length > 300 || !Array.isArray(state.documents)) {
			throw new Error("Invalid Blink search.");
		}
		return { warning: "" };
	})
	.addNode("retrieve", state => ({
		hits: self.BlinkRetrieval.search(state.query, state.documents, 40)
	}))
	.addEdge(START, "validate")
	.addEdge("validate", "retrieve")
	.addEdge("retrieve", END)
	.compile();

self.onmessage = async event => {
	const { id, query, documents } = event.data;
	try {
		const result = await graph.invoke({ query, documents }, { recursionLimit: 5 });
		self.postMessage({ id, hits: result.hits });
	} catch {
		self.postMessage({ id, error: "Blink search could not finish." });
	}
};
