const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const authForm = loginForm || registerForm;

function completeSignIn(result) {
	// Same-origin sessions live in an HttpOnly cookie with CSRF protection.
	// The static port-5500 frontend and older API clients keep using a bearer token.
	if (result?.token && !(devtrackSameOrigin && result.sessionExpiresAt)) localStorage.setItem("token", result.token);
	else localStorage.removeItem("token");
	location.assign("dashboard.html");
}

if (authForm) {
	const errorMessage = document.createElement("p");
	errorMessage.className = "error";
	errorMessage.setAttribute("role", "alert");
	authForm.prepend(errorMessage);

	for (const [buttonId, inputId] of [["toggle-password", "password"], ["toggle-confirm", "confirm-password"]]) {
		const button = document.getElementById(buttonId);
		const input = document.getElementById(inputId);
		if (!button || !input) continue;
		button.setAttribute("aria-label", "Show password");
		button.addEventListener("click", () => {
			const showing = input.type === "password";
			input.type = showing ? "text" : "password";
			button.textContent = showing ? "Hide" : "Show";
			button.setAttribute("aria-label", showing ? "Hide password" : "Show password");
		});
	}

	authForm.addEventListener("submit", async event => {
		event.preventDefault();
		errorMessage.textContent = "";
		const button = authForm.querySelector("[type=submit]");
		const email = document.getElementById("email").value.trim();
		const password = document.getElementById("password").value;
		button.disabled = true;
		try {
			if (registerForm) {
				const name = document.getElementById("name").value.trim();
				const confirmation = document.getElementById("confirm-password").value;
				if (password !== confirmation) throw new Error("Passwords do not match.");
				await devtrackRequest("/register", { method: "POST", body: { name, email, password } });
				location.assign("login.html?registered=1#login");
			} else {
				completeSignIn(await devtrackRequest("/login", { method: "POST", body: { email, password } }));
			}
		} catch (error) {
			errorMessage.textContent = error.message;
		} finally {
			button.disabled = false;
		}
	});

	if (loginForm && new URLSearchParams(location.search).has("registered")) {
		const notice = document.createElement("p");
		notice.setAttribute("role", "status");
		notice.textContent = "Account created. Sign in to open your workspace.";
		authForm.prepend(notice);
	}

	window.addEventListener("load", async () => {
		const container = document.getElementById("google-btn");
		const divider = container?.nextElementSibling;
		if (!container || !window.google?.accounts?.id) return;
		try {
			const { googleClientId } = await devtrackRequest("/api/config");
			if (!googleClientId) return;
			window.google.accounts.id.initialize({
				client_id: googleClientId,
				callback: async response => {
					try {
						completeSignIn(await devtrackRequest("/auth/google", {
							method: "POST", body: { token: response.credential }
						}));
					} catch (error) {
						errorMessage.textContent = error.message;
					}
				}
			});
			window.google.accounts.id.renderButton(container, { theme: "outline", size: "large" });
			container.hidden = false;
			if (divider?.classList.contains("divider")) divider.hidden = false;
		} catch {
			// Email sign-in remains available when Google configuration cannot be loaded.
		}
	});
}

const themeButton = document.getElementById("theme-toggle");

function applyTheme() {
	const theme = localStorage.getItem("theme") ?? "dark";
	document.documentElement.dataset.theme = theme;
	if (themeButton) {
		themeButton.textContent = theme === "dark" ? "☼" : "◐";
		themeButton.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
	}
}
applyTheme();

themeButton?.addEventListener("click", () => {
	localStorage.setItem("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
	applyTheme();
});
