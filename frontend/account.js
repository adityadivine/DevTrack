"use strict";

(function accountPages() {
	const page = document.body.dataset.page;
	const themeButton = document.getElementById("theme-toggle");
	function applyTheme() {
		const theme = localStorage.getItem("theme") ?? "dark";
		document.documentElement.dataset.theme = theme;
		if (themeButton) themeButton.textContent = theme === "dark" ? "☀" : "☾";
	}
	applyTheme();
	themeButton?.addEventListener("click", () => {
		localStorage.setItem("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
		applyTheme();
	});

	function status(element, text, error = false) {
		element.textContent = text;
		element.className = error ? "error" : "status";
		element.setAttribute("role", error ? "alert" : "status");
		element.hidden = false;
	}

	function bindPasswordToggle(buttonId, inputId) {
		const button = document.getElementById(buttonId);
		const input = document.getElementById(inputId);
		if (!button || !input) return;
		button.setAttribute("aria-label", "Show password");
		button.addEventListener("click", () => {
			const showing = input.type === "password";
			input.type = showing ? "text" : "password";
			button.textContent = showing ? "Hide" : "Show";
			button.setAttribute("aria-label", showing ? "Hide password" : "Show password");
		});
	}

	bindPasswordToggle("toggle-recovery-password", "recovery-password");
	bindPasswordToggle("toggle-recovery-confirm", "recovery-confirm");

	if (page === "verify") {
		const query = new URLSearchParams(location.search);
		const token = query.get("token") || "";
		const message = document.getElementById("verify-status");
		const error = document.getElementById("verify-error");
		if (!token) {
			message.hidden = true;
			status(error, "This verification link is missing its token. Sign in and request a new email.", true);
			return;
		}
		devtrackRequest("/api/v1/auth/verify/confirm", { method: "POST", body: { token } })
			.then(() => {
				message.textContent = "Email verified. You can sign in and continue using your workspace.";
			})
			.catch(failure => {
				message.hidden = true;
				status(error, failure.message + " Sign in and request a new verification email from Account.", true);
			});
		return;
	}

	if (page === "recovery") {
		const requestForm = document.getElementById("recovery-request-form");
		const confirmForm = document.getElementById("recovery-confirm-form");
		const requestStatus = document.getElementById("recovery-request-status");
		const confirmStatus = document.getElementById("recovery-confirm-status");
		const token = new URLSearchParams(location.search).get("token") || "";
		if (token) {
			requestForm.hidden = true;
			confirmForm.hidden = false;
			confirmForm.dataset.token = token;
		}
		requestForm.addEventListener("submit", async event => {
			event.preventDefault();
			const button = requestForm.querySelector("[type=submit]");
			button.disabled = true;
			try {
				const result = await devtrackRequest("/api/v1/auth/recovery/request", {
					method: "POST", body: { email: document.getElementById("recovery-email").value.trim() }
				});
				status(requestStatus, result.message);
			} catch (failure) {
				status(requestStatus, failure.message, true);
			} finally { button.disabled = false; }
		});
		confirmForm.addEventListener("submit", async event => {
			event.preventDefault();
			const button = confirmForm.querySelector("[type=submit]");
			const password = document.getElementById("recovery-password").value;
			const confirmation = document.getElementById("recovery-confirm").value;
			if (password !== confirmation) {
				status(confirmStatus, "Passwords do not match.", true);
				return;
			}
			button.disabled = true;
			try {
				const result = await devtrackRequest("/api/v1/auth/recovery/confirm", {
					method: "POST", body: { token: confirmForm.dataset.token, password }
				});
				confirmForm.reset();
				status(confirmStatus, result.message);
			} catch (failure) {
				status(confirmStatus, failure.message, true);
			} finally { button.disabled = false; }
		});
		return;
	}

	if (page === "account") {
		initAccount();
	}

	async function initAccount() {
		const facts = document.getElementById("account-facts");
		const accountStatus = document.getElementById("account-status");
		const accountError = document.getElementById("account-error");
		const resend = document.getElementById("resend-verification");
		const googleSummary = document.getElementById("google-summary");
		const googleLink = document.getElementById("google-link");
		const unlinkGoogle = document.getElementById("unlink-google");
		const sessionList = document.getElementById("session-list");
		const deleteForm = document.getElementById("delete-account-form");
		const deleteDialog = document.getElementById("delete-dialog");
		const deleteDialogForm = document.getElementById("delete-dialog-form");
		let profile;
		let config = { googleClientId: null, features: {} };

		function row(label, value) {
			const wrapper = document.createElement("div");
			const term = document.createElement("dt");
			const detail = document.createElement("dd");
			term.textContent = label;
			detail.textContent = value;
			wrapper.append(term, detail);
			return wrapper;
		}

		async function loadProfile() {
			const [account, loadedConfig] = await Promise.all([
				devtrackRequest("/api/account", { authenticated: true }),
				devtrackRequest("/api/config")
			]);
			profile = account;
			config = loadedConfig;
			facts.replaceChildren(
				row("Name", profile.name),
				row("Email", profile.email),
				row("Sign-in method", profile.provider === "google" ? "Google" : "Email and password"),
				row("Email status", profile.emailVerified ? "Verified" : "Not verified"),
				row("Google linked", profile.googleLinked ? "Yes" : "Not linked")
			);
			resend.hidden = Boolean(profile.emailVerified);
			unlinkGoogle.hidden = !profile.googleLinked || profile.provider === "google";
			if (profile.googleLinked) googleSummary.textContent = "Google sign-in is linked to this account.";
			else if (profile.provider === "google") googleSummary.textContent = "This account signs in with Google.";
			else if (config.googleClientId) googleSummary.textContent = "Link Google with the same verified email so you can use either sign-in method.";
			else googleSummary.textContent = "Google sign-in is not configured on this server.";
			if (config.googleClientId && profile.provider === "local" && !profile.googleLinked) {
				googleLink.hidden = false;
				setupGoogleLink();
			}
		}

		function setupGoogleLink() {
			const start = () => {
				if (!window.google?.accounts?.id) return;
				window.google.accounts.id.initialize({
					client_id: config.googleClientId,
					callback: async response => {
						try {
							const result = await devtrackRequest("/api/v1/auth/google/link", {
								method: "POST", authenticated: true, body: { token: response.credential }
							});
							status(accountStatus, result.message);
							await loadProfile();
						} catch (failure) { status(accountError, failure.message, true); }
					}
				});
				window.google.accounts.id.renderButton(googleLink, { theme: "outline", size: "large" });
			};
			if (window.google?.accounts?.id) start();
			else googleLink.dataset.pending = "1";
		}

		async function loadSessions() {
			const result = await devtrackRequest("/api/v1/auth/sessions", { authenticated: true });
			sessionList.replaceChildren(...result.sessions.map(session => {
				const item = document.createElement("li");
				const detail = document.createElement("span");
				detail.textContent = "Signed in " + new Date(session.createdAt).toLocaleString()
					+ " · Last active " + new Date(session.lastUsedAt).toLocaleString()
					+ " · Expires " + new Date(session.expiresAt).toLocaleDateString();
				item.append(detail);
				if (session.current) {
					const badge = document.createElement("strong");
					badge.textContent = "This device";
					item.append(badge);
				} else {
					const revoke = document.createElement("button");
					revoke.type = "button";
					revoke.className = "site-button";
					revoke.textContent = "Revoke";
					revoke.setAttribute("aria-label", "Revoke session from " + new Date(session.createdAt).toLocaleString());
					revoke.addEventListener("click", async () => {
						revoke.disabled = true;
						try { await devtrackRequest("/api/v1/auth/sessions/" + session.id, { method: "DELETE", authenticated: true }); await loadSessions(); }
						catch (failure) { status(accountError, failure.message, true); revoke.disabled = false; }
					});
					item.append(revoke);
				}
				return item;
			}));
			if (!result.sessions.length) {
				const empty = document.createElement("li");
				empty.textContent = "No active browser sessions. This page is using an app token.";
				sessionList.append(empty);
			}
		}

		async function clearLocalDerivedData() {
			try { if (typeof BlinkVectorStore !== "undefined") await BlinkVectorStore.clear(); } catch { /* Storage may be unavailable. */ }
		}

		document.getElementById("export-account").addEventListener("click", async event => {
			const button = event.currentTarget;
			button.disabled = true;
			try {
				const exported = await devtrackRequest("/api/v1/account/export", { authenticated: true });
				const payload = {
					format: "devtrack-workspace", version: 1, exportedAt: exported.exportedAt, demo: false,
					account: exported.account, records: exported.records
				};
				const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
				const link = document.createElement("a");
				link.href = url;
				link.download = "devtrack-workspace-" + new Date().toISOString().slice(0, 10) + ".json";
				link.click();
				setTimeout(() => URL.revokeObjectURL(url), 1000);
				status(accountStatus, "Workspace export downloaded. It contains your private notes and applications.");
			} catch (failure) { status(accountError, failure.message, true); }
			finally { button.disabled = false; }
		});

		resend.addEventListener("click", async () => {
			resend.disabled = true;
			try {
				const result = await devtrackRequest("/api/v1/auth/verify/resend", { method: "POST", authenticated: true });
				status(accountStatus, result.message);
			} catch (failure) { status(accountError, failure.message, true); }
			finally { resend.disabled = false; }
		});

		unlinkGoogle.addEventListener("click", async () => {
			unlinkGoogle.disabled = true;
			try {
				const result = await devtrackRequest("/api/v1/auth/google/link", { method: "DELETE", authenticated: true });
				status(accountStatus, result.message);
				await loadProfile();
			} catch (failure) { status(accountError, failure.message, true); }
			finally { unlinkGoogle.disabled = false; }
		});

		document.getElementById("logout-all").addEventListener("click", async () => {
			try {
				await devtrackRequest("/api/v1/auth/logout-all", { method: "POST", authenticated: true });
			} catch { /* The credentials may already be invalid. */ }
			localStorage.removeItem("token");
			await clearLocalDerivedData();
			location.assign("login.html");
		});

		deleteForm.addEventListener("submit", event => {
			event.preventDefault();
			status(accountError, "", true);
			accountError.hidden = true;
			document.getElementById("delete-google-field").hidden = profile?.provider !== "google";
			document.getElementById("delete-local-field").hidden = profile?.provider === "google";
			deleteDialog.showModal();
		});
		document.getElementById("delete-cancel").addEventListener("click", () => deleteDialog.close());
		deleteDialog.addEventListener("close", () => document.getElementById("delete-account-button")?.focus?.());
		deleteDialogForm.addEventListener("submit", async event => {
			event.preventDefault();
			const submit = deleteDialogForm.querySelector("[type=submit]");
			submit.disabled = true;
			const body = profile?.provider === "google"
				? { confirm: document.getElementById("delete-confirm").value.trim() }
				: { password: document.getElementById("delete-password").value };
			try {
				await devtrackRequest("/api/v1/account", { method: "DELETE", authenticated: true, body });
				localStorage.removeItem("token");
				await clearLocalDerivedData();
				location.assign("index.html?deleted=1");
			} catch (failure) {
				deleteDialog.close();
				status(accountError, failure.message, true);
			} finally { submit.disabled = false; }
		});

		try {
			await loadProfile();
			if (document.getElementById("delete-google-field")) {
				document.getElementById("delete-local-field").hidden = profile.provider === "google";
				document.getElementById("delete-google-field").hidden = profile.provider !== "google";
			}
			await loadSessions();
		} catch (failure) {
			status(accountError, failure.message, true);
		}
		// Google Identity Services loads asynchronously; render the link button once ready.
		const googleTimer = setInterval(() => {
			if (!googleLink.dataset.pending) { clearInterval(googleTimer); return; }
			if (window.google?.accounts?.id) { googleLink.dataset.pending = ""; setupGoogleLink(); clearInterval(googleTimer); }
		}, 250);
	}
})();
