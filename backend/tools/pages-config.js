#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

function normalizeApiOrigin(value) {
	const trimmed = String(value ?? "").trim();
	if (!trimmed) return "";
	const candidate = trimmed.replace(/\/+$/, "");
	let url;
	try { url = new URL(candidate); } catch { throw new Error("PAGES_API_ORIGIN must be an http(s) origin with no path, query, credentials or fragment."); }
	if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
		|| url.search || url.hash || url.origin !== candidate) {
		throw new Error("PAGES_API_ORIGIN must be an http(s) origin with no path, query, credentials or fragment.");
	}
	return url.origin;
}

function renderPagesConfig(value) {
	const apiOrigin = normalizeApiOrigin(value);
	return "// Generated for this deployment. Empty uses the same origin as this site.\n"
		+ "window.DEVTRACK_API_ORIGIN = " + JSON.stringify(apiOrigin) + ";\n";
}

function writePagesConfig(outFile, value) {
	const content = renderPagesConfig(value);
	fs.writeFileSync(outFile, content);
	return { ok: true, out: path.resolve(outFile), apiOrigin: normalizeApiOrigin(value) };
}

if (require.main === module) {
	const outFile = process.argv[2];
	if (!outFile) {
		console.error("Usage: node tools/pages-config.js <output-file>");
		process.exitCode = 1;
	} else {
		try {
			const result = writePagesConfig(outFile, process.env.PAGES_API_ORIGIN);
			console.log(result.apiOrigin ? "Configured static deployment API origin: " + result.apiOrigin : "No API origin configured; static deployment uses same-origin requests.");
		} catch (error) {
			console.error(error.message);
			process.exitCode = 1;
		}
	}
}

module.exports = { normalizeApiOrigin, renderPagesConfig, writePagesConfig };
