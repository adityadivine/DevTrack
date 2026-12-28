const preview = document.querySelector(".product-preview");
const sample = seedDemo();
const day = calendarKey(offsetDate());
const practice = sample.practice.map(item => ({
	title: item.problem, detail: item.difficulty + " · " + item.state, view: "practice", due: item.reviewOn
}));
const applications = sample.applications.map(item => ({
	title: item.company, detail: item.role + " · " + item.status, view: "applications", due: item.followUpOn
}));
const views = {
	today: [
		...practice.filter(item => item.due === day).map(item => ({ ...item, detail: "Review problem" })),
		...applications.filter(item => item.due === day).map(item => ({ ...item, detail: "Application follow-up" }))
	],
	practice: practice.slice(0, 3),
	applications: applications.slice(0, 3)
};
const list = document.getElementById("preview-tasks");

function renderPreview(scope) {
	const links = views[scope].map(task => {
		const link = document.createElement("a");
		link.href = "dashboard.html?demo=1#" + task.view;
		const text = document.createElement("span");
		const title = document.createElement("strong");
		const detail = document.createElement("small");
		const arrow = document.createElement("span");
		title.textContent = task.title;
		detail.textContent = task.detail;
		arrow.textContent = "↗";
		arrow.setAttribute("aria-hidden", "true");
		text.append(title, detail);
		link.append(text, arrow);
		return link;
	});
	list.replaceChildren(...links);
}

const solved = sample.practice.filter(item => item.state === "Solved").length;
document.getElementById("preview-count").textContent = solved + " of " + sample.practice.length + " solved";
const bar = document.getElementById("preview-bar");
bar.max = sample.practice.length;
bar.value = solved;
renderPreview("today");
document.getElementById("preview-scope").addEventListener("change", event => renderPreview(event.target.value));
preview.hidden = false;

if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
	const reveal = new IntersectionObserver(entries => {
		for (const entry of entries) {
			if (!entry.isIntersecting) continue;
			entry.target.classList.add("arrived");
			reveal.unobserve(entry.target);
		}
	}, { threshold: .12 });
	document.querySelectorAll(".landing > section:not(.opening)").forEach(section => reveal.observe(section));
}
