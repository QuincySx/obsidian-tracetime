import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorInfoField, TFile } from "obsidian";
import type { Tracker } from "./tracker";
import type { TraceTimeSettings } from "./settings";
import { formatTimestamp } from "./format";

/** 插件状态变化（索引加载/外部恢复完成）后触发标签重绘。 */
const renders = new WeakMap<EditorView, () => void>();

export function refreshEditor(view: EditorView): void {
	renders.get(view)?.();
}

function fileOf(view: EditorView): TFile | null {
	try {
		return view.state.field(editorInfoField, false)?.file ?? null;
	} catch {
		return null;
	}
}

interface Label {
	text: string;
	/** 标签右缘的文档横坐标（钳制在可视区内） */
	right: number;
	top: number;
}

/**
 * 编辑模式显示：overlay 作为滚动容器（.cm-scroller）的子元素，
 * 标签使用文档坐标定位——滚动由浏览器原生完成，标签天然跟随内容。
 * 横坐标锚在文档内容区右边缘并钳制在可视区内，只渲染 visibleRanges 内的块。
 */
export function createEditorExtension(tracker: Tracker, getSettings: () => TraceTimeSettings) {
	return ViewPlugin.fromClass(
		class {
			private overlay: HTMLElement;
			private destroyed = false;

			constructor(private view: EditorView) {
				this.overlay = createDiv("tracetime-editor-overlay");
				view.scrollDOM.appendChild(this.overlay);
				renders.set(view, () => this.scheduleRender(view));
				this.scheduleRender(view);
			}

			update(u: ViewUpdate) {
				if (u.docChanged) {
					const file = fileOf(u.view);
					if (file) {
						// 逐 transaction 顺序应用，保证多 transaction 时索引连续一致；
						// 单个失败不炸穿 CM 更新周期，由后续 modify 事件走全文恢复
						for (const tr of u.transactions) {
							if (!tr.docChanged) continue;
							try {
								tracker.applyEdit(file.path, tr.startState.doc, tr.state.doc, tr.changes);
							} catch (e) {
								console.error("TraceTime: applyEdit failed", e);
							}
						}
					}
				}
				if (u.docChanged || u.viewportChanged || u.geometryChanged) {
					this.scheduleRender(u.view);
				}
			}

			destroy() {
				renders.delete(this.view);
				this.destroyed = true;
				this.overlay.remove();
			}

			private scheduleRender(view: EditorView) {
				// CM 更新周期内不允许直接读布局，必须走 measure 的 read/write 阶段
				view.requestMeasure({
					key: this,
					read: (v) => this.measureLabels(v),
					write: (res) => {
						if (this.destroyed) return;
						this.overlay.textContent = "";
						this.overlay.toggleClass("tracetime-compact", getSettings().compactLabels);
						this.overlay.toggleClass("tracetime-clamped", res.clamped);
						for (const l of res.labels) {
							const label = createDiv("tracetime-label");
							label.createSpan("tracetime-label-dot");
							label.createSpan({ cls: "tracetime-label-text", text: l.text });
							label.style.left = `${l.right}px`;
							label.style.top = `${l.top}px`;
							this.overlay.appendChild(label);
						}
					},
				});
			}

			private measureLabels(view: EditorView): { labels: Label[]; clamped: boolean } {
				const file = fileOf(view);
				const st = file ? tracker.getState(file.path) : undefined;
				if (!st) {
					if (file && !this.destroyed) tracker.ensureFile(file.path);
					return { labels: [], clamped: false };
				}

				const doc = view.state.doc;
				// 统一使用浮层坐标，避免主题改变 offsetParent、标题高度或正文内边距。
				const origin = this.overlay.getBoundingClientRect();
				const scroller = view.scrollDOM.getBoundingClientRect();
				const originTop = view.documentTop - origin.top;
				const contentRight = view.contentDOM.getBoundingClientRect().right - origin.left;
				const viewportRight = scroller.left + view.scrollDOM.clientLeft + view.scrollDOM.clientWidth - origin.left - 8;
				const readable = view.dom.closest(".markdown-source-view.is-readable-line-width") !== null;
				const settings = getSettings();
				const clamped = settings.mobileSwipe || !readable || contentRight + 11 * settings.labelFontSize > viewportRight;
				const right = clamped ? viewportRight : contentRight;

				const labels: Label[] = [];
				const vertical = settings.labelVertical;
				let lastFrom = -1;
				for (const vr of view.visibleRanges) {
					for (const b of st.index.queryOverlapping(vr.from, vr.to)) {
						if (b.from === lastFrom || b.from >= doc.length) continue;
						lastFrom = b.from;
						const firstLine = view.lineBlockAt(b.from);
						let top: number;
						if (vertical === "start") {
							top = firstLine.top + firstLine.height / 2;
						} else {
							// 块末行（b.to 为开区间，取最后一个字符所在行）
							const lastLine = view.lineBlockAt(Math.max(b.from, Math.min(b.to - 1, doc.length)));
							top =
								vertical === "end"
									? lastLine.top + lastLine.height / 2
									: (firstLine.top + lastLine.top + lastLine.height) / 2;
						}
						labels.push({
							text: formatTimestamp(b.modifiedAt, settings),
							right,
							top: originTop + top,
						});
					}
				}
				return { labels, clamped };
			}
		}
	);
}
