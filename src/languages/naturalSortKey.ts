/**
 * A sort key under which numbered names order by value instead of as plain
 * text: Red50, Red100, ... Red950 rather than Red100, ... Red400, Red50, Red500.
 * Every run of digits is zero-padded to the same width. Meant for a
 * completion item's sortText, which Monaco compares before the label.
 */
export function naturalSortKey(name: string): string {
	return name.replace(/\d+/g, (digits) => digits.padStart(10, '0'))
}
