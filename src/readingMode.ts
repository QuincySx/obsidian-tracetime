import { MarkdownPostProcessorContext, MarkdownRenderChild } from "obsidian";
import { BlockType } from "./blocks";
import { formatTimestamp } from "./format";
import type { Tracker } from "./tracker";
import type { TraceTimeSettings } from "./settings";

function lineOf(lineStarts: number[], offset: number): number {
	let lo = 0;
	let hi = lineStarts.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (lineStarts[mid] <= offset) lo = mid + 1;
		else hi = mid;
	}
	return lo - 1;
}

/**
 * 阅读模式显示：每个 section 一个 overlay 浮层，时间标签绝对定位，
 * 不侵入正文 DOM。块与渲染元素的对应是近似匹配（按顺序配对
 * section 行范围内的块与顶层子元素），对常规文档足够准确。
 */
export function createReadingPostProcessor(tracker: Tracker, getSettings: () => TraceTimeSettings) {
	return (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const st = tracker.getState(ctx.sourcePath);
		if (!st) {
			// 状态是异步加载的：触发建索引，完成后由 refreshViews 触发重渲染
			tracker.ensureFile(ctx.sourcePath);
			return;
		}
		const info = ctx.getSectionInfo(el);
		if (!info) return;
		const lineStarts = tracker.getLineStarts(st);
		if (!lineStarts) return;

		const blocks = st.index.blocks.filter((b) => {
			if (b.type === BlockType.Frontmatter) return false;
			const line = lineOf(lineStarts, b.from);
			return line >= info.lineStart && line <= info.lineEnd;
		});
		if (blocks.length === 0) return;

		el.addClass("tracetime-section");
		const overlay = el.createDiv({ cls: "tracetime-overlay" });
		const settings = getSettings();
		overlay.toggleClass("tracetime-compact", settings.compactLabels);
		const pairs: { child: HTMLElement; label: HTMLElement }[] = [];

		const children = Array.from(el.children).filter(
			(c): c is HTMLElement => c.instanceOf(HTMLElement) && c !== overlay
		);
		let bi = 0;
		const vertical = settings.labelVertical;
		for (const child of children) {
			if (bi >= blocks.length) break;
			const b = blocks[bi++];
			const label = overlay.createDiv({ cls: "tracetime-label" });
			label.createSpan({ cls: "tracetime-label-dot" });
			label.createSpan({ cls: "tracetime-label-text", text: formatTimestamp(b.modifiedAt, settings) });
			pairs.push({ child, label });
		}

		const layout = () => {
			const view = el.closest<HTMLElement>(".markdown-preview-view");
			if (!view) return;
			const rect = overlay.getBoundingClientRect();
			const margin = view.getBoundingClientRect().left + view.clientWidth - rect.right;
			const clamped = settings.mobileSwipe || !view.hasClass("is-readable-line-width")
				|| margin < 11 * settings.labelFontSize + 8;
			overlay.toggleClass("tracetime-clamped", clamped);
			for (const { child, label } of pairs) {
				const r = child.getBoundingClientRect();
				const lineHeight = Math.min(r.height, parseFloat(getComputedStyle(child).lineHeight) || 18);
				const offset = vertical === "start" ? lineHeight / 2
					: vertical === "end" ? r.height - lineHeight / 2 : r.height / 2;
				label.style.top = `${r.top - rect.top + offset}px`;
			}
		};
		const component = new MarkdownRenderChild(el);
		const observer = new ResizeObserver(layout);
		component.register(() => {
			observer.disconnect();
			overlay.remove();
			el.removeClass("tracetime-section");
		});
		ctx.addChild(component);
		observer.observe(el);
		const view = el.closest(".markdown-preview-view");
		if (view) observer.observe(view);
		for (const { child } of pairs) observer.observe(child);
		layout();
	};
}
