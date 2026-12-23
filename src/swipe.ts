/** Ignore short or mostly vertical gestures. */
export function swipeVisibility(dx: number, dy: number): boolean | undefined {
	if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return undefined;
	return dx < 0;
}
