<script lang="ts">
export const meta = {
	title: 'Alignable',
	icon: 'tabler:layout-align-left',
	summary: "Reads and sets an object's edges and corners.",
}

export default {}
</script>

<template>
	<DocUnderConstruction />

	<DocSection id="content-1">
		<p>Adds edge and corner handles to an object: each of its four edges as a single coordinate, and each of its corner and edge-center points as a Vector2. All of them are settable as well as readable, so moving an object by its right edge or its top left corner takes one assignment. Alignable also replaces the goTo() Positionable declares, adding an anchor argument that picks which of those points lands on the given position.</p>
		<p>For a rotated object, edges and corners belong to its axis-aligned bounding box: left is the x of its leftmost point, topLeft is (left, top), and so on. Setting an edge resizes the object by the smallest change to its own width and height that puts the edge there, keeping the opposite edge in place. To move an object by an edge or point without resizing it, use align().</p>
	</DocSection>

	<DocProperties>
		<DocProperty name="left" type="number">X coordinate at the left edge of this object.</DocProperty>
		<DocProperty name="right" type="number">X coordinate at the right edge of this object.</DocProperty>
		<DocProperty name="top" type="number">Y coordinate at the top edge of this object.</DocProperty>
		<DocProperty name="bottom" type="number">Y coordinate at the bottom edge of this object.</DocProperty>
		<DocProperty name="topLeft" type="Vector2">Position at the top left corner of this object.</DocProperty>
		<DocProperty name="topCenter" type="Vector2">Position at the top edge in the horizontal center of this object.</DocProperty>
		<DocProperty name="topRight" type="Vector2">Position at the top right corner of this object.</DocProperty>
		<DocProperty name="bottomLeft" type="Vector2">Position at the bottom left corner of this object.</DocProperty>
		<DocProperty name="bottomCenter" type="Vector2">Position at the bottom edge in the horizontal center of this object.</DocProperty>
		<DocProperty name="bottomRight" type="Vector2">Position at the bottom right corner of this object.</DocProperty>
		<DocProperty name="centerLeft" type="Vector2">Position at the vertical center of the left edge of this object.</DocProperty>
		<DocProperty name="centerRight" type="Vector2">Position at the vertical center of the right edge of this object.</DocProperty>
		<DocProperty name="pinned" type="boolean">Whether this object stays in place and the same size on the screen as the camera moves and zooms, like a UI element. Combines Positionable's and Sizable's pinning.</DocProperty>
	</DocProperties>

	<DocMethods>
		<DocMethod signature="goTo(x: number, y: number): void">Set position from separate x and y values (in screen pixels for UI objects).</DocMethod>
		<DocMethod signature="goTo(other: Vector2Like, anchor?: AnchorPoint): void">Set position from a Vector2-like object (in screen pixels for UI objects). The anchor picks which of this object's own points is placed there — with 'topleft' (or 'topLeft'; either casing is accepted), its top left corner lands on the given position.</DocMethod>
		<DocMethod signature="align(side: 'left' | 'right', x: number): void">Move this object so its left or right edge is at x, without resizing it. Its vertical position stays the same. Setting left or right directly resizes the object instead.</DocMethod>
		<DocMethod signature="align(side: 'top' | 'bottom', y: number): void">Move this object so its top or bottom edge is at y, without resizing it. Its horizontal position stays the same. Setting top or bottom directly resizes the object instead.</DocMethod>
		<DocMethod signature="align(anchor: AnchorPoint, point: Vector2Like): void">Move this object so one of its anchor points lands on the given position, without resizing it. The same as goTo(point, anchor).</DocMethod>
		<DocMethod signature="fitTo(size: { width: number, height: number }): void">Resize this object to the largest size that fits inside a width and height, keeping its aspect ratio. It shrinks if it's too big and grows if it's too small, without moving. Passing another object fits this one inside it (inside its bounding box, if it's rotated). Its children (and their children, etc.) are resized with it, and their distances from it with them, so the whole group keeps its proportions. Only this object is fitted: children that stick out past its edges still stick out afterwards.</DocMethod>
		<DocMethod signature="fitToWidth(width: number): void">Resize this object to a width, keeping its aspect ratio: its height changes to match. It doesn't move. If it's rotated, the width is its bounding box's. Its children are resized with it, like fitTo().</DocMethod>
		<DocMethod signature="fitToHeight(height: number): void">Resize this object to a height, keeping its aspect ratio: its width changes to match. It doesn't move. If it's rotated, the height is its bounding box's. Its children are resized with it, like fitTo().</DocMethod>
		<DocMethod signature="pin(): void">Keep this object in place and the same size on the screen as the camera moves and zooms. Good for something that only needs to stick to the screen for a while; for UI that always stays on the screen, use a <DocLink to="api/classes/ui" /> object instead.</DocMethod>
		<DocMethod signature="unpin(): void">Stop keeping this object in place on the screen. It stays where it is, at its current size, in the world.</DocMethod>
	</DocMethods>
</template>
