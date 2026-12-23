import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { TFile, type App } from "obsidian";
import { Tracker } from "../src/tracker";

async function testLoading() {
	Object.assign(globalThis, { window: globalThis });
	let reads = 0;
	const file = Object.assign(new TFile(), { path: "typing.md", extension: "md", stat: { mtime: 60000 } });
	const tracker = new Tracker({
		vault: {
			getAbstractFileByPath: () => file,
			cachedRead: async () => { reads++; return "old"; },
			adapter: { exists: async () => false },
		},
		workspace: { iterateAllLeaves() {} },
	} as unknown as App, "test");
	const loading = tracker.openFile(file);
	const duplicate = tracker.openFile(file);
	let state = EditorState.create({ doc: "old" });
	for (const insert of ["\n\n", "手机输入"]) {
		const tr = state.update({ changes: { from: state.doc.length, insert } });
		tracker.applyEdit(file.path, state.doc, tr.state.doc, tr.changes);
		state = tr.state;
	}
	await Promise.all([loading, duplicate]);
	const result = tracker.getState(file.path)!;
	assert.equal(result.index.blocks.length, 2);
	assert.equal(result.index.blocks[1].to, state.doc.length);
	assert.equal(result.index.blocks[0].modifiedAt, 1);
	assert.equal(reads, 1);
	result.dirty = false;
	tracker.dispose();
	console.log("ok   tracker: edits during concurrent loads");
}
testLoading().catch(error => { console.error(error); process.exit(1); });
