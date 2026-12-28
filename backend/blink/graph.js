import { Annotation, StateGraph, START, END } from "@langchain/langgraph";

self.importScripts("retrieval.js", "facts.js", "workflow.js");

const State = Annotation.Root({
	requestId: Annotation(),
	query: Annotation(),
	documents: Annotation(),
	workspace: Annotation(),
	today: Annotation(),
	semanticHits: Annotation(),
	generationReady: Annotation(),
	searchQuery: Annotation(),
	intent: Annotation(),
	facts: Annotation(),
	hits: Annotation(),
	rewrites: Annotation(),
	rewritten: Annotation(),
	evidence: Annotation(),
	context: Annotation(),
	generationRequest: Annotation(),
	warning: Annotation()
});

function activeQuery(state) {
	return state.rewritten && state.searchQuery ? state.searchQuery : state.query;
}

const graph = new StateGraph(State)
	.addNode("validate", state => {
		const valid = self.BlinkWorkflow.validateInput({ query: state.query, documents: state.documents });
		if (state.semanticHits !== undefined && (!Array.isArray(state.semanticHits) || state.semanticHits.length > 200)) {
			throw new Error("Invalid semantic evidence.");
		}
		return { query: valid.query, warning: "" };
	})
	.addNode("classify", state => ({ intent: self.BlinkWorkflow.classify(state.query) }))
	.addNode("calculate", state => ({
		facts: self.BlinkFacts.answer(state.query, state.workspace ?? {}, state.today)
	}))
	.addNode("retrieve", state => ({
		hits: self.BlinkRetrieval.search(activeQuery(state), state.documents, 40)
	}))
	.addNode("fuse", state => ({
		hits: self.BlinkWorkflow.fuseHits(state.hits, state.semanticHits ?? [], { threshold: 0.35, limit: 40 })
	}))
	.addNode("assess", state => ({
		evidence: self.BlinkWorkflow.evidenceState({ hits: state.hits })
	}))
	.addNode("rewrite", state => {
		const rewrittenQuery = self.BlinkWorkflow.rewriteQuery(state.query);
		return {
			rewritten: true,
			rewrites: (state.rewrites ?? 0) + 1,
			searchQuery: rewrittenQuery,
			hits: self.BlinkRetrieval.search(rewrittenQuery, state.documents, 40)
		};
	})
	.addNode("prepareContext", state => ({
		context: self.BlinkWorkflow.buildContext(state.hits),
		evidence: "sufficient"
	}))
	.addNode("planGeneration", state => ({
		generationRequest: state.generationReady && state.context.length
			? self.BlinkWorkflow.buildGenerationMessages(state.query, state.hits).messages
			: null
	}))
	.addNode("finishStructured", () => ({
		hits: [], context: [], generationRequest: null, evidence: "structured"
	}))
	.addNode("insufficientFinish", () => ({
		hits: [], context: [], generationRequest: null, evidence: "insufficient",
		warning: "No matching saved records were found for this question."
	}))
	.addEdge(START, "validate")
	.addEdge("validate", "classify")
	.addEdge("classify", "calculate")
	.addConditionalEdges("calculate", state => state.facts ? "finishStructured" : "retrieve")
	.addEdge("retrieve", "fuse")
	.addEdge("fuse", "assess")
	.addConditionalEdges("assess", state => {
		if (state.evidence === "sufficient") return "prepareContext";
		if ((state.rewrites ?? 0) < 1) return "rewrite";
		return "insufficientFinish";
	})
	.addEdge("rewrite", "fuse")
	.addConditionalEdges("prepareContext", state => state.context.length ? "planGeneration" : "insufficientFinish")
	.addEdge("planGeneration", END)
	.addEdge("finishStructured", END)
	.addEdge("insufficientFinish", END)
	.compile();

self.onmessage = async event => {
	const { id, query, documents, workspace, today, semanticHits, generationReady } = event.data ?? {};
	try {
		const result = await graph.invoke({
			requestId: id,
			query,
			documents,
			workspace: workspace ?? {},
			today,
			semanticHits: semanticHits === undefined ? [] : semanticHits,
			generationReady: Boolean(generationReady),
			searchQuery: "",
			facts: null,
			hits: [],
			rewrites: 0,
			rewritten: false,
			evidence: "none",
			context: [],
			generationRequest: null,
			warning: ""
		}, { recursionLimit: 16 });
		self.postMessage({
			id,
			hits: result.hits ?? [],
			facts: result.facts ?? null,
			intent: result.intent,
			evidence: result.evidence,
			rewritten: Boolean(result.rewritten),
			context: result.context ?? [],
			generationRequest: result.generationRequest ?? null,
			warning: result.warning ?? ""
		});
	} catch {
		self.postMessage({ id, error: "Blink search could not finish." });
	}
};
