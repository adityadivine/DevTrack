import { Annotation, StateGraph, START, END } from "@langchain/langgraph";

self.importScripts("retrieval.js", "facts.js");
const State = Annotation.Root({
	requestId: Annotation(),
	query: Annotation(),
	documents: Annotation(),
	hits: Annotation(),
	workspace: Annotation(),
	today: Annotation(),
	intent: Annotation(),
	facts: Annotation(),
	warning: Annotation()
});

const graph = new StateGraph(State)
	.addNode("validate", state => {
		if (typeof state.query !== "string" || state.query.length > 300 || !Array.isArray(state.documents)) {
			throw new Error("Invalid Blink search.");
		}
		return { warning: "" };
	})
	.addNode("classify", state => ({
		intent: /\b(how many|count|number of|overdue|next interview|upcoming interview)\b/i.test(state.query)
			? "structured" : "search"
	}))
	.addNode("calculate", state => ({
		facts: self.BlinkFacts.answer(state.query, state.workspace ?? {}, state.today)
	}))
	.addNode("retrieve", state => ({
		hits: self.BlinkRetrieval.search(state.query, state.documents, 40)
	}))
	.addNode("finishStructured", () => ({ hits: [] }))
	.addEdge(START, "validate")
	.addEdge("validate", "classify")
	.addEdge("classify", "calculate")
	.addConditionalEdges("calculate", state => state.facts ? "finishStructured" : "retrieve")
	.addEdge("finishStructured", END)
	.addEdge("retrieve", END)
	.compile();

self.onmessage = async event => {
	const { id, query, documents, workspace, today } = event.data;
	try {
		const result = await graph.invoke({ requestId: id, query, documents, workspace, today }, { recursionLimit: 8 });
		self.postMessage({ id, hits: result.hits, facts: result.facts });
	} catch {
		self.postMessage({ id, error: "Blink search could not finish." });
	}
};
