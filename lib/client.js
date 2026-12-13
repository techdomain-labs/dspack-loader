window.__ModuleLoader__.load({
	id: "@techdomain-ai/dspack-loader",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		/** Shorthand so the element trees below stay readable without JSX. */
		const h = react.createElement;
		//#region styles
		/**
		* One style tag per page, tagged the way the module system inventories and
		* evicts plugin-owned styles. Loading the bundle again reuses it.
		*/
		const STYLE_ID = "@techdomain-ai/dspack-loader/panel.css";
		const CSS = [
			".dpk-page{box-sizing:border-box;position:relative;height:100%;min-height:0;overflow:auto;padding:18px 20px 48px;font-size:13px;line-height:1.55}",
			".dpk-head{display:flex;align-items:baseline;gap:10px;margin-bottom:14px;flex-wrap:wrap}",
			".dpk-title{font-size:16px;font-weight:600}",
			".dpk-sub{opacity:.6;font-size:12px}",
			".dpk-actions{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}",
			".dpk-btn{font:inherit;font-size:12px;cursor:pointer;background:0 0;color:inherit;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;padding:2px 10px;white-space:nowrap}",
			".dpk-btn:hover:enabled{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}",
			".dpk-btn:disabled{opacity:.45;cursor:default}",
			".dpk-btn.dpk-primary{background:var(--dsw-alias-button-primary-fill,#2b6cff);color:var(--dsw-alias-label-primary-foreground,#fff);border-color:transparent}",
			".dpk-btn.dpk-danger{color:var(--dsw-alias-state-error-primary,#d33);border-color:currentColor}",
			".dpk-card{border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;padding:10px 12px;margin-bottom:10px;background:var(--dsw-alias-bg-layer-1,transparent)}",
			".dpk-row{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}",
			".dpk-name{font-weight:600}",
			".dpk-id{opacity:.55;font-size:12px}",
			".dpk-status{font-size:11px;border-radius:999px;padding:0 8px;border:.5px solid currentColor;line-height:1.6}",
			".dpk-good{color:var(--dsw-alias-state-success-primary,#2a7)}",
			".dpk-warn{color:var(--dsw-alias-state-warn-primary,#c90)}",
			".dpk-bad{color:var(--dsw-alias-state-error-primary,#d33)}",
			".dpk-muted{opacity:.55}",
			".dpk-path{margin-top:6px;opacity:.6;font-size:12px;overflow-wrap:anywhere}",
			".dpk-kv{display:flex;gap:6px;margin-top:7px;flex-wrap:wrap}",
			".dpk-chip{font-size:11px;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;padding:0 7px;opacity:.85}",
			".dpk-note{margin-top:7px;font-size:12px;opacity:.65}",
			".dpk-diag{margin-top:6px;font-size:12px;color:var(--dsw-alias-state-error-primary,#d33)}",
			".dpk-empty{padding:20px 0;opacity:.7}",
			".dpk-mono{font-family:var(--dsw-alias-font-family-mono,ui-monospace,SFMono-Regular,Consolas,monospace)}",
			".dpk-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}",
			".dpk-log{margin-top:22px}",
			".dpk-log-title{font-size:12px;opacity:.6;margin-bottom:8px;letter-spacing:.02em}",
			".dpk-log-item{border:.5px solid var(--dsw-alias-border-l2);border-radius:9px;overflow:hidden;margin-bottom:9px;background:var(--dsw-alias-bg-layer-1,transparent)}",
			".dpk-log-head{display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:12px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06))}",
			".dpk-log-item.dpk-bad{border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d33) 55%, transparent)}",
			".dpk-log-item.dpk-bad .dpk-log-head{background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d33) 12%, transparent)}",
			".dpk-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--dsw-alias-state-success-primary,#2a7)}",
			".dpk-log-item.dpk-bad .dpk-dot{background:var(--dsw-alias-state-error-primary,#d33)}",
			".dpk-pill{font-size:11px;padding:0 7px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l2);line-height:1.7}",
			".dpk-log-target{opacity:.7;font-size:11.5px;overflow-wrap:anywhere}",
			".dpk-time{margin-left:auto;font-size:11px;opacity:.55;white-space:nowrap}",
			".dpk-log-body{padding:8px 10px;border-top:.5px solid var(--dsw-alias-border-l2)}",
			".dpk-pre{margin:0;white-space:pre-wrap;word-break:break-word;font-family:var(--dsw-alias-font-family-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11.5px;line-height:1.5;max-height:180px;overflow:auto}",
			// A details answer is the whole point of that action: show every section instead of an inner scroll box.
			".dpk-pre-full{max-height:none;overflow:visible}",
			".dpk-backdrop{position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:24px}",
			".dpk-dialog{display:flex;flex-direction:column;width:min(560px,100%);max-height:80vh;border-radius:12px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 16px 48px rgba(0,0,0,.3);overflow:hidden}",
			".dpk-dialog-head{padding:14px 18px;font-weight:600;border-bottom:.5px solid var(--dsw-alias-border-l2)}",
			".dpk-dialog-body{padding:14px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px}",
			".dpk-dialog-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:.5px solid var(--dsw-alias-border-l2)}",
			".dpk-input{box-sizing:border-box;width:100%;font:inherit;font-size:12.5px;padding:6px 9px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,transparent);color:inherit}",
			".dpk-field{display:flex;flex-direction:column;gap:6px}",
			".dpk-label{font-size:12px;opacity:.7}",
			".dpk-grants{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 12px}",
			".dpk-grant{display:flex;align-items:center;gap:6px;font-size:12px}",
			".dpk-preview{margin:0;white-space:pre-wrap;word-break:break-word;font-family:var(--dsw-alias-font-family-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11.5px;line-height:1.5;max-height:200px;overflow:auto;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08))}",
			".dpk-error-text{color:var(--dsw-alias-state-error-primary,#d33);font-size:12px}",
			".dpk-pop{position:absolute;bottom:calc(100% + 6px);left:0;right:0;z-index:90;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;padding:9px 11px;border:.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgba(0,0,0,.22));max-height:min(320px,45vh);overflow:hidden}",
			".dpk-pop[data-state=error]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d33) 55%,transparent)}",
			".dpk-pop-head{display:flex;align-items:center;gap:8px;flex:none;font-size:12px}",
			".dpk-pop-title{min-width:0;font-weight:600;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}",
			".dpk-pop-chip{flex:none;font-size:10.5px;line-height:1.6;padding:0 6px;border:.5px solid currentColor;border-radius:999px}",
			".dpk-pop-close{flex:none;margin-left:auto;font:inherit;font-size:14px;line-height:1;padding:2px 5px;border:0;border-radius:6px;background:0 0;color:inherit;opacity:.55;cursor:pointer}",
			".dpk-pop-close:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}",
			".dpk-pop-body{min-height:0;max-height:260px;margin:0;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:11.5px;line-height:1.5}",
		].join("");
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(STYLE_ID) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@techdomain-ai/dspack-loader";
			tag.dataset.pluginCss = STYLE_ID;
			tag.textContent = CSS;
			document.head.appendChild(tag);
		}
		//#endregion
		//#region locale
		/** Locale namespace owned by this plugin's client half. */
		const NS = "@techdomain-ai/dspack-loader";
		/** Simplified Chinese copy; also the key set source of truth. */
		const zh = {
			"panel.label": "dspack-loader",
			"panel.title": "dspack 能力包",
			"panel.refresh": "刷新",
			"panel.rescanAll": "全部重扫",
			"panel.add": "登记包",
			"panel.loading": "读取中…",
			"panel.empty": "还没有登记任何 dspack 包",
			"panel.emptyHint": "用上面的「登记包」按钮，或在会话里执行 /dspack add <绝对路径>。",
			"panel.error": "读不到 dspack 状态",
			"panel.errorHint": "宿主没有注册 /dspack/packs（可能需要重启一次 DSH）。",
			"panel.none": "未授权任何能力",
			"panel.disabled": "已禁用",
			"panel.registry": "登记表",
			"panel.detail": "详情",
			"panel.rescan": "重扫",
			"panel.enable": "启用",
			"panel.disable": "禁用",
			"panel.remove": "删除",
			"panel.log": "调用记录",
			"panel.logEmpty": "还没有调用记录。上面的按钮每次调用都会把结果留在这里。",
			"panel.readonly": "面板与 /dspack 命令对同一份登记表操作；模型没有任何登记或授权入口。",
			"action.status": "详情",
			"action.rescan": "重扫",
			"action.enable": "启用",
			"action.disable": "禁用",
			"action.inspect": "检查",
			"action.add": "登记",
			"action.remove": "删除",
			"dialog.add.title": "登记 dspack 包",
			"dialog.add.path": "包目录（绝对路径）",
			"dialog.add.placeholder": "E:\\packs\\my-pack",
			"dialog.add.check": "检查",
			"dialog.add.checking": "检查中…",
			"dialog.add.submit": "登记",
			"dialog.add.cancel": "取消",
			"dialog.add.grants": "授予哪些能力",
			"dialog.add.existing": "该目录已登记；重新登记会显示改动并保留你勾选的授权。",
			"dialog.add.conflict": "另一个已登记包占用了这个 packId",
			"dialog.remove.title": "删除包",
			"dialog.remove.body": "会卸载它的全部能力（skills / MCP / agents / commands / hooks），并删除登记记录与授权。磁盘上的包目录不会被删除。",
			"dialog.remove.submit": "删除",
			"dialog.remove.cancel": "取消",
			"dialog.error": "操作失败",
			"popup.done": "完成",
			"popup.failed": "失败",
			"popup.close": "关闭（Esc）",
		};
		/** English copy, the fallback for any other UI language. */
		const en = {
			"panel.label": "dspack-loader",
			"panel.title": "dspack packs",
			"panel.refresh": "Refresh",
			"panel.rescanAll": "Rescan all",
			"panel.add": "Add pack",
			"panel.loading": "Reading…",
			"panel.empty": "No dspack pack is registered yet",
			"panel.emptyHint": "Use Add pack above, or run /dspack add <absolute path> in a session.",
			"panel.error": "dspack state is unavailable",
			"panel.errorHint": "The host serves no /dspack/packs route (a DSH restart may be needed).",
			"panel.none": "no capability granted",
			"panel.disabled": "disabled",
			"panel.registry": "registry",
			"panel.detail": "Details",
			"panel.rescan": "Rescan",
			"panel.enable": "Enable",
			"panel.disable": "Disable",
			"panel.remove": "Remove",
			"panel.log": "Call log",
			"panel.logEmpty": "No calls yet. Every button above leaves its result here.",
			"panel.readonly": "This panel and the /dspack commands operate the same registry; the model has no registration or trust entry point.",
			"action.status": "details",
			"action.rescan": "rescan",
			"action.enable": "enable",
			"action.disable": "disable",
			"action.inspect": "inspect",
			"action.add": "add",
			"action.remove": "remove",
			"dialog.add.title": "Register a dspack pack",
			"dialog.add.path": "Pack directory (absolute path)",
			"dialog.add.placeholder": "E:\\packs\\my-pack",
			"dialog.add.check": "Check",
			"dialog.add.checking": "Checking…",
			"dialog.add.submit": "Register",
			"dialog.add.cancel": "Cancel",
			"dialog.add.grants": "Capabilities to grant",
			"dialog.add.existing": "This directory is already registered; re-registering shows the diff and keeps the grants you tick.",
			"dialog.add.conflict": "Another registered pack already uses this packId",
			"dialog.remove.title": "Remove pack",
			"dialog.remove.body": "Every capability (skills / MCP / agents / commands / hooks) is unloaded and the record plus its grants are deleted. The pack directory on disk is left untouched.",
			"dialog.remove.submit": "Remove",
			"dialog.remove.cancel": "Cancel",
			"dialog.error": "The operation failed",
			"popup.done": "done",
			"popup.failed": "failed",
			"popup.close": "Close (Esc)",
		};
		/** Locale-bound translator, bound at apply time. */
		let translate = (key) => key;
		/**
		* Translate one key, falling back to the shipped English copy.
		* @param key - dictionary key.
		* @returns display text.
		*/
		function label(key) {
			try {
				const value = translate(key);
				if (typeof value === "string" && value !== "" && value !== key) return value;
			} catch {
				// Fall through to the shipped English text.
			}
			return en[key] ?? key;
		}
		//#endregion
		//#region formatting
		/** Capability flags the loader reports per pack, in display order. */
		const CAPABILITIES = ["skills", "agents", "mcp-http", "mcp-stdio", "commands", "hooks"];
		/** Largest call log the panel keeps. */
		const LOG_LIMIT = 20;
		/**
		* Granted capability names, in the loader's own order.
		* @param pack - one pack summary.
		* @returns granted names.
		*/
		function grantedNames(pack) {
			const capabilities = pack?.capabilities ?? {};
			return CAPABILITIES.filter((name) => capabilities[name] === true);
		}
		/**
		* Loaded counts as label/value pairs, skipping a zero that carries nothing.
		* @param pack - one pack summary.
		* @returns `[label, value]` pairs.
		*/
		function loadedPairs(pack) {
			const counts = pack?.counts ?? {};
			const pairs = [];
			for (const [name, unit] of [
				["skills", "skills"],
				["mcpServers", "MCP"],
				["agents", "agents"],
				["commands", "commands"],
				["hooks", "hooks"],
			]) {
				const value = counts[name];
				if (typeof value === "number" && value > 0) pairs.push([unit, value]);
			}
			return pairs;
		}
		/**
		* Tone of one load status.
		* @param status - loader status string.
		* @returns CSS tone class.
		*/
		function statusTone(status) {
			if (status === "ok") return "dpk-good";
			if (status === "partial" || status === "needs-review") return "dpk-warn";
			if (status === "disabled") return "dpk-muted";
			return "dpk-bad";
		}
		/**
		* Clock text for one log entry.
		* @param date - entry time.
		* @returns local time.
		*/
		function clock(date) {
			try {
				return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
			} catch {
				return "";
			}
		}
		//#endregion
		//#region transport
		/**
		* Post one panel action.
		* @param action - action name.
		* @param payload - extra body fields.
		* @returns `{ ok, payload }`; transport failures resolve with `ok: false`.
		*/
		function post(action, payload) {
			const url = new URL("dspack/action", document.baseURI).href;
			return fetch(url, {
				method: "POST",
				headers: { "content-type": "application/json", "x-dspack-panel": "1", accept: "application/json" },
				body: JSON.stringify({ action, ...payload }),
			})
				.then(async (response) => {
					const data = await response.json().catch(() => ({}));
					if (!response.ok) {
						return { ok: false, payload: { ...data, text: data?.error ?? `${response.status} ${response.statusText}` } };
					}
					return { ok: data?.ok !== false, payload: data };
				})
				.catch((error) => ({ ok: false, payload: { text: String(error?.message ?? error) } }));
		}
		//#endregion
		//#region components
		/** Sidebar glyph: a package box drawn inline so no icon export is required. */
		function DspackPanelIcon(props) {
			const size = typeof props?.size === "number" && props.size > 0 ? props.size : 16;
			return h(
				"svg",
				{ width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": true },
				h("path", {
					d: "M8 1.6 14 4.6v6.8L8 14.4 2 11.4V4.6L8 1.6Z",
					stroke: "currentColor",
					strokeWidth: 1.2,
					strokeLinejoin: "round",
				}),
				h("path", { d: "M2.2 4.8 8 7.7l5.8-2.9M8 7.7v6.6", stroke: "currentColor", strokeWidth: 1.2, strokeLinejoin: "round" }),
			);
		}
		/**
		* One action button.
		* @param props - `{ action, textKey, pack, busy, disabled, tone, onAction }`.
		* @returns the button.
		*/
		function ActionButton(props) {
			const className = props.tone === undefined ? "dpk-btn" : `dpk-btn ${props.tone}`;
			return h(
				"button",
				{
					type: "button",
					className,
					disabled: props.busy !== null || props.disabled === true,
					onClick: () => props.onAction(props.action, props.pack),
				},
				label(props.textKey),
			);
		}
		/**
		* One pack card: identity, load status, grants, counts, diagnostics and the
		* operations this panel may run on it.
		* @param props - `{ pack, busy, onAction, onRemove }`.
		* @returns the card.
		*/
		function PackCard(props) {
			const pack = props?.pack ?? {};
			const busy = props?.busy ?? null;
			const onAction = typeof props?.onAction === "function" ? props.onAction : () => {};
			const onRemove = typeof props?.onRemove === "function" ? props.onRemove : () => {};
			const granted = grantedNames(pack);
			const pairs = loadedPairs(pack);
			const diagnostics = Array.isArray(pack.diagnostics) ? pack.diagnostics : [];
			const enabled = pack.enabled !== false;
			const chips = granted.length === 0
				? [h("span", { className: "dpk-chip dpk-muted", key: "none" }, label("panel.none"))]
				: granted.map((name) => h("span", { className: "dpk-chip", key: name }, name));
			const counts = pairs.map(([name, value]) => h("span", { className: "dpk-note", key: `count-${name}` }, `${value} ${name}`));
			return h(
				"div",
				{ className: "dpk-card" },
				h(
					"div",
					{ className: "dpk-row" },
					h("span", { className: "dpk-name" }, String(pack.name ?? pack.id ?? "?")),
					h("span", { className: "dpk-id dpk-mono" }, String(pack.id ?? "")),
					h(
						"span",
						{ className: `dpk-status ${statusTone(pack.status)}` },
						enabled ? String(pack.status ?? "?") : `${String(pack.status ?? "?")} · ${label("panel.disabled")}`,
					),
				),
				h("div", { className: "dpk-path dpk-mono" }, String(pack.path ?? "")),
				h("div", { className: "dpk-kv" }, chips),
				counts.length > 0 ? h("div", { className: "dpk-kv" }, counts) : null,
				diagnostics.length > 0
					? h(
						"div",
						{ className: "dpk-diag" },
						diagnostics.map((entry, index) =>
							h("div", { key: `diag-${index}` }, `${entry.severity ?? "error"}: ${entry.code ?? ""} ${entry.message ?? ""}`.trim()),
						),
					)
					: null,
				h(
					"div",
					{ className: "dpk-acts" },
					h(ActionButton, { key: "status", action: "status", textKey: "panel.detail", pack, busy, onAction }),
					h(ActionButton, { key: "rescan", action: "rescan", textKey: "panel.rescan", pack, busy, onAction }),
					enabled
						? h(ActionButton, { key: "disable", action: "disable", textKey: "panel.disable", pack, busy, onAction })
						: h(ActionButton, { key: "enable", action: "enable", textKey: "panel.enable", pack, busy, onAction }),
					h("button", { key: "remove", type: "button", className: "dpk-btn dpk-danger", disabled: busy !== null, onClick: () => onRemove(pack) }, label("panel.remove")),
				),
			);
		}
		/**
		* One call-log entry: a framed record with its own header, so a long list
		* of results reads as separate rows instead of one blended block.
		* @param props - `{ entry }`.
		* @returns the entry.
		*/
		function LogEntry(props) {
			const entry = props?.entry ?? {};
			const failed = entry.ok === false;
			return h(
				"div",
				{ className: failed ? "dpk-log-item dpk-bad" : "dpk-log-item" },
				h(
					"div",
					{ className: "dpk-log-head" },
					h("span", { className: "dpk-dot" }),
					h("span", { className: "dpk-pill" }, label(`action.${entry.action}`)),
					h("span", { className: "dpk-log-target dpk-mono" }, String(entry.target ?? "")),
					h("span", { className: "dpk-time dpk-mono" }, String(entry.at ?? "")),
				),
				h("div", { className: "dpk-log-body" }, h("pre", { className: entry.action === "status" ? "dpk-pre dpk-pre-full" : "dpk-pre" }, String(entry.text ?? ""))),
			);
		}
		/**
		* Modal shell: backdrop plus one dialog panel.
		* @param props - `{ title, children, footer }`.
		* @returns the modal.
		*/
		function DialogShell(props) {
			return h(
				"div",
				{ className: "dpk-backdrop" },
				h(
					"div",
					{ className: "dpk-dialog", role: "dialog", "aria-modal": true },
					h("div", { className: "dpk-dialog-head" }, String(props.title ?? "")),
					h("div", { className: "dpk-dialog-body" }, props.children),
					h("div", { className: "dpk-dialog-foot" }, props.footer),
				),
			);
		}
		/**
		* The add dialog: check a directory, read what it would load, tick the
		* capabilities to grant, then register.
		*
		* It is two steps on purpose — the preview is what a trust decision needs,
		* and the host only registers after the human has seen it.
		*
		* @param props - `{ request, onClose }`.
		* @returns the dialog.
		*/
		function AddDialog(props) {
			const request = props?.request;
			const onClose = typeof props?.onClose === "function" ? props.onClose : () => {};
			const [path, setPath] = react.useState("");
			const [inspection, setInspection] = react.useState(null);
			const [grants, setGrants] = react.useState([]);
			const [error, setError] = react.useState(null);
			const [busy, setBusy] = react.useState(false);
			const check = () => {
				if (path.trim() === "" || busy) return;
				setBusy(true);
				setError(null);
				request("inspect", { path: path.trim() }, path.trim())
					.then((result) => {
						const found = result?.payload?.inspection;
						if (!result?.ok || found === undefined || found === null) {
							setInspection(null);
							setError(String(result?.payload?.text ?? label("dialog.error")));
							return;
						}
						setInspection(found);
						setGrants(Array.isArray(found.defaults) ? found.defaults : []);
					})
					.finally(() => setBusy(false));
			};
			const submit = () => {
				if (busy || inspection === null) return;
				setBusy(true);
				setError(null);
				request("add", { path: path.trim(), capabilities: grants }, path.trim())
					.then((result) => {
						if (result?.ok) onClose();
						else setError(String(result?.payload?.text ?? label("dialog.error")));
					})
					.finally(() => setBusy(false));
			};
			const toggle = (name) => {
				setGrants((current) => current.includes(name) ? current.filter((entry) => entry !== name) : [...current, name]);
			};
			const field = h(
				"div",
				{ className: "dpk-field" },
				h("span", { className: "dpk-label" }, label("dialog.add.path")),
				h("input", {
					className: "dpk-input dpk-mono",
					type: "text",
					value: path,
					placeholder: label("dialog.add.placeholder"),
					onChange: (event) => setPath(String(event?.target?.value ?? "")),
					onKeyDown: (event) => {
						if (event?.key === "Enter") check();
					},
				}),
			);
			const preview = inspection === null
				? null
				: h(
					"div",
					{ className: "dpk-field" },
					inspection.registered ? h("span", { className: "dpk-note" }, label("dialog.add.existing")) : null,
					inspection.idConflict === null ? null : h("span", { className: "dpk-error-text" }, `${label("dialog.add.conflict")}: ${inspection.idConflict}`),
					h("pre", { className: "dpk-preview" }, String(inspection.preview ?? "")),
					inspection.diff === undefined || inspection.diff === "" ? null : h("pre", { className: "dpk-preview" }, String(inspection.diff)),
					h("span", { className: "dpk-label" }, label("dialog.add.grants")),
					h(
						"div",
						{ className: "dpk-grants" },
						CAPABILITIES.map((name) =>
							h(
								"label",
								{ className: "dpk-grant", key: name },
								h("input", {
									type: "checkbox",
									checked: grants.includes(name),
									onChange: () => toggle(name),
								}),
								name,
							),
						),
					),
				);
			return h(
				DialogShell,
				{
					title: label("dialog.add.title"),
					footer: [
						h("button", { key: "cancel", type: "button", className: "dpk-btn", onClick: onClose }, label("dialog.add.cancel")),
						h("button", {
							key: "submit",
							type: "button",
							className: "dpk-btn dpk-primary",
							disabled: busy || inspection === null,
							onClick: submit,
						}, label("dialog.add.submit")),
					],
				},
				field,
				h("div", { className: "dpk-actions" }, h("button", {
					type: "button",
					className: "dpk-btn",
					disabled: busy || path.trim() === "",
					onClick: check,
				}, busy ? label("dialog.add.checking") : label("dialog.add.check"))),
				preview,
				error === null ? null : h("div", { className: "dpk-error-text" }, error),
			);
		}
		/**
		* The remove dialog: the confirmation `/dspack-remove` asks as a question.
		* @param props - `{ pack, request, onClose }`.
		* @returns the dialog.
		*/
		function RemoveDialog(props) {
			const pack = props?.pack ?? {};
			const request = props?.request;
			const onClose = typeof props?.onClose === "function" ? props.onClose : () => {};
			const [busy, setBusy] = react.useState(false);
			const [error, setError] = react.useState(null);
			const submit = () => {
				if (busy) return;
				setBusy(true);
				request("remove", { packId: String(pack.id ?? "") }, String(pack.id ?? ""))
					.then((result) => {
						if (result?.ok) onClose();
						else setError(String(result?.payload?.text ?? label("dialog.error")));
					})
					.finally(() => setBusy(false));
			};
			return h(
				DialogShell,
				{
					title: `${label("dialog.remove.title")} · ${String(pack.id ?? "")}`,
					footer: [
						h("button", { key: "cancel", type: "button", className: "dpk-btn", onClick: onClose }, label("dialog.remove.cancel")),
						h("button", {
							key: "submit",
							type: "button",
							className: "dpk-btn dpk-danger",
							disabled: busy,
							onClick: submit,
						}, label("dialog.remove.submit")),
					],
				},
				h("div", { className: "dpk-note" }, label("dialog.remove.body")),
				h("div", { className: "dpk-path dpk-mono" }, String(pack.path ?? "")),
				error === null ? null : h("div", { className: "dpk-error-text" }, error),
			);
		}
		/**
		* The panel page: live pack state, every operation this panel may run, the
		* result of each call, and the add/remove dialogs.
		*
		* @returns the panel.
		*/
		function DspackPanelPage() {
			const [state, setState] = react.useState({ status: "loading", packs: [], total: 0 });
			const [log, setLog] = react.useState([]);
			const [busy, setBusy] = react.useState(null);
			const [dialog, setDialog] = react.useState(null);
			const applyPayload = (payload) => {
				if (payload === null || typeof payload !== "object") return;
				if (!Array.isArray(payload.packs)) return;
				setState({
					status: "ready",
					packs: payload.packs,
					total: typeof payload.total === "number" ? payload.total : payload.packs.length,
					registryPath: typeof payload.registryPath === "string" ? payload.registryPath : undefined,
				});
			};
			const pushLog = (action, target, ok, text) => {
				const entry = { action, target, ok, text, at: clock(new Date()) };
				setLog((previous) => [entry, ...previous].slice(0, LOG_LIMIT));
			};
			const load = react.useCallback(() => {
				let cancelled = false;
				setState((previous) => ({ ...previous, status: "loading" }));
				const url = new URL("dspack/packs", document.baseURI).href;
				fetch(url, { headers: { accept: "application/json" } })
					.then((response) => {
						if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
						return response.json();
					})
					.then((payload) => {
						if (!cancelled) applyPayload(payload);
					})
					.catch((error) => {
						if (cancelled) return;
						setState({ status: "error", packs: [], total: 0, error: String(error?.message ?? error) });
					});
				return () => {
					cancelled = true;
				};
			}, []);
			const run = (action, payload = {}, target = "") => {
				setBusy(`${action}:${target}`);
				return post(action, payload)
					.then((result) => {
						applyPayload(result.payload);
						pushLog(action, target, result.ok, String(result.payload?.text ?? ""));
						return result;
					})
					.finally(() => setBusy(null));
			};
			react.useEffect(() => load(), [load]);
			const header = h(
				"div",
				{ className: "dpk-head" },
				h("span", { className: "dpk-title" }, label("panel.title")),
				state.status === "ready" ? h("span", { className: "dpk-sub" }, String(state.total ?? 0)) : null,
				h(
					"div",
					{ className: "dpk-actions" },
					h("button", { type: "button", className: "dpk-btn dpk-primary", onClick: () => setDialog({ kind: "add" }) }, label("panel.add")),
					h("button", {
						type: "button",
						className: "dpk-btn",
						disabled: busy !== null,
						onClick: () => run("rescan", {}, ""),
					}, label("panel.rescanAll")),
					h("button", { type: "button", className: "dpk-btn", onClick: () => load() }, label("panel.refresh")),
				),
			);
			let body;
			if (state.status === "loading") body = h("div", { className: "dpk-empty" }, label("panel.loading"));
			else if (state.status === "error") {
				body = h(
					"div",
					{ className: "dpk-empty" },
					h("div", null, `${label("panel.error")} — ${state.error ?? ""}`.trim()),
					h("div", { className: "dpk-note" }, label("panel.errorHint")),
				);
			} else if (state.packs.length === 0) {
				body = h(
					"div",
					{ className: "dpk-empty" },
					h("div", null, label("panel.empty")),
					h("div", { className: "dpk-note dpk-mono" }, label("panel.emptyHint")),
				);
			} else {
				body = state.packs.map((pack) =>
					h(PackCard, {
						key: String(pack?.id ?? ""),
						pack,
						busy,
						onAction: (action, target) => run(action, target?.id === undefined ? {} : { packId: String(target.id) }, String(target?.id ?? "")),
						onRemove: (target) => setDialog({ kind: "remove", pack: target }),
					}),
				);
			}
			const entries = Array.isArray(log) ? log : [];
			const logSection = h(
				"div",
				{ className: "dpk-log" },
				h("div", { className: "dpk-log-title" }, label("panel.log")),
				entries.length === 0
					? h("div", { className: "dpk-note" }, label("panel.logEmpty"))
					: entries.map((entry, index) => h(LogEntry, { key: `log-${index}`, entry })),
			);
			const footer = h(
				"div",
				{ className: "dpk-note" },
				label("panel.readonly"),
				state.status === "ready" && state.registryPath !== undefined
					? h("div", { className: "dpk-mono" }, `${label("panel.registry")}: ${state.registryPath}`)
					: null,
			);
			let overlay = null;
			if (dialog !== null && dialog.kind === "add") {
				overlay = h(AddDialog, { request: run, onClose: () => setDialog(null) });
			} else if (dialog !== null && dialog.kind === "remove") {
				overlay = h(RemoveDialog, { pack: dialog.pack, request: run, onClose: () => setDialog(null) });
			}
			return h("div", { className: "dpk-page" }, header, body, logSection, footer, overlay);
		}
		//#endregion
		//#region command popup
		/**
		* Commands whose output floats above the composer. They are the loader's own
		* `/dspack…` family; a pack command named `dspack` would be the same
		* dispatcher, and every alias shares the prefix.
		*/
		const POPUP_COMMAND = /^dspack(?:-[a-z]+)?$/;
		/**
		* Split one command result into the title line the loader always emits
		* (`dspack · /<command>`) and the rest of the body.
		* @param text - command result text.
		* @returns `{ title, body }`; an empty title leaves the caller's fallback.
		*/
		function splitCommandOutput(text) {
			const lines = String(text ?? "").split("\n");
			return { title: (lines[0] ?? "").trim(), body: lines.slice(1).join("\n").replace(/^\n+/, "") };
		}
		/**
		* One Session's popup state: the latest `/dspack…` result, held until the
		* user dismisses it or runs another command.
		* @returns `{ subscribe, getSnapshot, show, dismiss }`.
		*/
		function createCommandPopup() {
			let entry = null;
			const listeners = new Set();
			const emit = () => {
				for (const listener of [...listeners]) listener();
			};
			return {
				subscribe(listener) {
					listeners.add(listener);
					return () => {
						listeners.delete(listener);
					};
				},
				getSnapshot() {
					return entry;
				},
				show(next) {
					entry = next;
					emit();
				},
				dismiss() {
					if (entry === null) return;
					entry = null;
					emit();
				},
			};
		}
		/**
		* The command-output popup: one `conversation.input.overlay` entry, so the
		* result appears over the composer card instead of at the end of the
		* transcript. Escape and a pointer press outside the card dismiss it.
		* @param props - `{ popup }` from the slot registration.
		* @returns the card while a result is held, otherwise null.
		*/
		function DspackCommandPopup(props) {
			const popup = props?.popup;
			const entry = react.useSyncExternalStore(popup.subscribe, popup.getSnapshot);
			const cardRef = react.useRef(null);
			react.useEffect(() => {
				if (entry === null) return undefined;
				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					popup.dismiss();
				};
				const onPointerDown = (event) => {
					const card = cardRef.current;
					if (card !== null && event.target instanceof Node && card.contains(event.target)) return;
					popup.dismiss();
				};
				document.addEventListener("keydown", onKeyDown, true);
				document.addEventListener("pointerdown", onPointerDown, true);
				return () => {
					document.removeEventListener("keydown", onKeyDown, true);
					document.removeEventListener("pointerdown", onPointerDown, true);
				};
			}, [entry, popup]);
			if (entry === null) return null;
			const failed = entry.ok !== true;
			const output = splitCommandOutput(entry.text);
			return h(
				"div",
				{ className: "dpk-pop", "data-state": failed ? "error" : "ok", ref: cardRef, role: "status", "aria-live": "polite" },
				h(
					"div",
					{ className: "dpk-pop-head" },
					h("span", { className: "dpk-pop-title dpk-mono" }, output.title === "" ? `dspack · /${entry.name}` : output.title),
					h("span", { className: failed ? "dpk-pop-chip dpk-bad" : "dpk-pop-chip dpk-muted" }, label(failed ? "popup.failed" : "popup.done")),
					h(
						"button",
						{
							type: "button",
							className: "dpk-pop-close",
							title: label("popup.close"),
							"aria-label": label("popup.close"),
							onClick: () => {
								popup.dismiss();
							},
						},
						"×",
					),
				),
				output.body === "" ? null : h("pre", { className: "dpk-pop-body dpk-mono" }, output.body),
			);
		}
		//#endregion
		//#region plugin
		/** Sidebar row id, shared by the list row and the main panel key. */
		const PANEL_ID = "dspack";
		/** Required services: the slot registry and the locale dictionaries. */
		const inject = ["slots", "locale"];
		/**
		* Client plugin body: one sidebar row, the panel it opens, and the command
		* output popup above the composer.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dspack: dictionaries");
			translate = ctx.locale.bind(NS);
			/** Per-Session popups, created on first use and kept for the page. */
			const popups = new Map();
			const popupFor = (sessionId) => {
				const key = String(sessionId ?? "");
				let popup = popups.get(key);
				if (popup === undefined) {
					popup = createCommandPopup();
					popups.set(key, popup);
				}
				return popup;
			};
			// A command handler runs on the host and never wakes the model. The
			// browser that typed it publishes `command/executed` with the handler's
			// result, which is the one place the popup gets the text without
			// reading the transcript.
			ctx.on("command/executed", (sessionId, name, result) => {
				if (!POPUP_COMMAND.test(String(name ?? ""))) return;
				if (result === null || typeof result !== "object") return;
				popupFor(sessionId).show({
					name: String(name),
					ok: result.kind !== "error",
					text: typeof result.text === "string" ? result.text : "",
				});
			});
			ctx.slots.inject("sidebar.panellist", () =>
				ctx.slots.register({
					name: "sidebar.panellist",
					id: PANEL_ID,
					order: 30,
					locale: NS,
					label: () => label("panel.label"),
				}, DspackPanelIcon),
			);
			ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: PANEL_ID, locale: NS }, DspackPanelPage));
			// The overlay slot lives inside the resident composer card, so each
			// Session's popup floats where the user is typing instead of at the end
			// of the transcript. `inject` is called per Session.
			ctx.slots.inject("conversation.input.overlay", () =>
				ctx.slots.register({
					name: "conversation.input.overlay",
					id: "dspack-command",
					order: 3,
					locale: NS,
					inject: (sessionId) => ({ popup: popupFor(sessionId) }),
				}, DspackCommandPopup),
			);
		}
		//#endregion
		exports.name = "dspack-loader";
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
