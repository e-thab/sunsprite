<script lang="ts">
export const meta = {
	title: 'Circle',
	icon: 'tabler:circle',
	summary: 'A filled circle shape.',
}

export default {}
</script>

<template>
	<DocUnderConstruction />

	<DocSnippet><pre>new Circle(options?: CircleProps)</pre></DocSnippet>

	<DocSection id="content-1">
		<p>A filled circle shape. Built on Shape — every trait in GameObject, plus a fill and an outline — and adds a radius of its own. It touches other objects and responds to the mouse as a circle rather than the square around it.</p>
	</DocSection>

	<DocMixins :paths="['api/traits/game-object', 'api/traits/fillable', 'api/traits/outlinable']" />

	<DocProperties>
		<DocProperty name="radius" type="number">The distance from the center of the circle to the edge.</DocProperty>
		<DocProperty name="x" type="number" from="api/traits/positionable">Horizontal position in the world.</DocProperty>
		<DocProperty name="y" type="number" from="api/traits/positionable">Vertical position in the world.</DocProperty>
		<DocProperty name="position" type="Vector2" from="api/traits/positionable">Position in the world.</DocProperty>
		<DocProperty name="pos" type="Vector2" from="api/traits/positionable">Position in the world. Alias of position.</DocProperty>
		<DocProperty name="screenX" type="number" from="api/traits/positionable">This object's horizontal position relative to the camera.</DocProperty>
		<DocProperty name="screenY" type="number" from="api/traits/positionable">This object's vertical position relative to the camera.</DocProperty>
		<DocProperty name="screenPosition" type="Vector2" from="api/traits/positionable">This object's position relative to the camera.</DocProperty>
		<DocProperty name="screenPos" type="Vector2" from="api/traits/positionable">This object's position relative to the camera. Alias of screenPosition.</DocProperty>
		<DocProperty name="left" type="number" from="api/traits/alignable">X coordinate at the left edge of this object.</DocProperty>
		<DocProperty name="right" type="number" from="api/traits/alignable">X coordinate at the right edge of this object.</DocProperty>
		<DocProperty name="top" type="number" from="api/traits/alignable">Y coordinate at the top edge of this object.</DocProperty>
		<DocProperty name="bottom" type="number" from="api/traits/alignable">Y coordinate at the bottom edge of this object.</DocProperty>
		<DocProperty name="topLeft" type="Vector2" from="api/traits/alignable">Position at the top left corner of this object.</DocProperty>
		<DocProperty name="topCenter" type="Vector2" from="api/traits/alignable">Position at the top edge in the horizontal center of this object.</DocProperty>
		<DocProperty name="topRight" type="Vector2" from="api/traits/alignable">Position at the top right corner of this object.</DocProperty>
		<DocProperty name="bottomLeft" type="Vector2" from="api/traits/alignable">Position at the bottom left corner of this object.</DocProperty>
		<DocProperty name="bottomCenter" type="Vector2" from="api/traits/alignable">Position at the bottom edge in the horizontal center of this object.</DocProperty>
		<DocProperty name="bottomRight" type="Vector2" from="api/traits/alignable">Position at the bottom right corner of this object.</DocProperty>
		<DocProperty name="centerLeft" type="Vector2" from="api/traits/alignable">Position at the vertical center of the left edge of this object.</DocProperty>
		<DocProperty name="centerRight" type="Vector2" from="api/traits/alignable">Position at the vertical center of the right edge of this object.</DocProperty>
		<DocProperty name="width" type="number" from="api/traits/sizable">Horizontal size in pixels.</DocProperty>
		<DocProperty name="height" type="number" from="api/traits/sizable">Vertical size in pixels.</DocProperty>
		<DocProperty name="scale" type="number" from="api/traits/sizable">Factor to multiply size by. Setting scale to 2 will double its size; 0.5 will halve it. A parent's scale passes down to its children, so this is the scale it's drawn at, its parent's included; local.scale is its scale relative to its parent.</DocProperty>
		<DocProperty name="rotation" type="number" from="api/traits/rotatable">Rotation angle in degrees.</DocProperty>
		<DocProperty name="radians" type="number" from="api/traits/rotatable">Rotation angle in radians.</DocProperty>
		<DocProperty name="color" type="string" from="api/traits/fillable">Fill color, as a hex string. Set to undefined or null to clear the fill.</DocProperty>
		<DocProperty name="outlineColor" type="string" from="api/traits/outlinable">Outline color, as a hex string. Set to undefined or null to clear the outline.</DocProperty>
		<DocProperty name="outlineWidth" type="number" from="api/traits/outlinable">Outline width/thickness, in pixels.</DocProperty>
		<DocProperty name="outlineAlpha" type="number" from="api/traits/outlinable">Outline's opacity. Range of 0-1 where 0 is transparent and 1 is opaque.</DocProperty>
		<DocProperty name="alpha" type="number" from="api/traits/viewable">Transparency, decimal value that ranges from 0.0 (transparent) to 1.0 (opaque). This is the object's own alpha: with a parent, it's drawn at its own alpha times its parent's.</DocProperty>
		<DocProperty name="layer" type="number" from="api/traits/viewable">The render order. Objects with higher layer values will show in front of objects with lower values.</DocProperty>
		<DocProperty name="visible" type="boolean" from="api/traits/viewable">Whether this object is currently visible. This is the object's own setting: hiding a parent hides its children too, without changing their visible.</DocProperty>
		<DocProperty name="draggable" type="boolean" from="api/traits/interactable">Whether this object can be dragged with the mouse.</DocProperty>
		<DocProperty name="cursor" type="Cursor" from="api/traits/interactable">The cursor shown when the mouse is over this object.</DocProperty>
		<DocProperty name="mouseOver" type="boolean" from="api/traits/interactable" readonly>Whether the cursor is currently hovering over this object, even if another object is on top of it. Works whether or not this object has any mouse actions registered. Uses the object's hitArea, so the transparent parts of a sprite's image don't count.</DocProperty>
		<DocProperty name="mouseDown" type="boolean" from="api/traits/interactable" readonly>Whether the cursor is over this object while any mouse button is held, even if another object is on top of it. Works whether or not this object has any mouse actions registered. Uses the object's hitArea, like mouseOver.</DocProperty>
		<DocProperty name="age" type="number" from="api/traits/timeable" readonly>How long this object has existed, in seconds (not including paused time).</DocProperty>
		<DocProperty name="ageMs" type="number" from="api/traits/timeable" readonly>How long this object has existed, in milliseconds (not including paused time).</DocProperty>
		<DocProperty name="isDestroyed" type="boolean" from="api/traits/destructible">Whether this object has been destroyed.</DocProperty>
		<DocProperty name="hitArea" type="Collidable" from="api/traits/collidable">The object whose shape touching() and the mouse use for this one. By default it's this object itself: a sprite touches with its image, a circle as a circle, and a rectangle or label with its whole box. Set it to another object, often a hidden one, to use that object's size and shape instead, wherever it is; it doesn't move, turn or resize along with this one. While it's this object itself, changing hitArea's properties changes this object.</DocProperty>
		<DocProperty name="parent" type="Parentable | undefined" from="api/traits/parentable">The object this one moves, turns, scales, fades and hides with, if any. Setting it keeps this object where it is on the screen. Set it to null to remove this object from its parent.</DocProperty>
		<DocProperty name="children" type="Parentable[]" from="api/traits/parentable" readonly>The objects that have this one as their parent. It's a copy: to change it, use addChild() and removeChild(), or set a child's parent.</DocProperty>
		<DocProperty name="local" type="LocalSpace" from="api/traits/parentable" readonly>Position, rotation and scale relative to this object's parent, measured along the way the parent is facing. Without a parent, these are the same as this object's own.</DocProperty>
		<DocProperty name="groupBounds" type="GroupBounds" from="api/traits/parentable" readonly>The box around this object and all its children (and theirs): left, right, top, bottom, width, height and center. Hidden children are left out.</DocProperty>
	</DocProperties>

	<DocMethods>
		<DocMethod signature="distanceTo(x: number, y: number): number" from="api/traits/positionable">The distance from this object to a point given as separate x and y values.</DocMethod>
		<DocMethod signature="distanceTo(other: Vector2Like): number" from="api/traits/positionable">The distance from this object to another position.</DocMethod>
		<DocMethod signature="goToRandom(): void" from="api/traits/positionable">Set position to a random point within the current visible screen area.</DocMethod>
		<DocMethod signature="goTo(x: number, y: number): void" from="api/traits/alignable">Set position from separate x and y values (in screen pixels for UI objects).</DocMethod>
		<DocMethod signature="goTo(other: Vector2Like, anchor?: AnchorPoint): void" from="api/traits/alignable">Set position from a Vector2-like object (in screen pixels for UI objects). The anchor picks which of this object's own points is placed there — with 'topleft' (or 'topLeft'; either casing is accepted), its top left corner lands on the given position.</DocMethod>
		<DocMethod signature="align(side: 'left' | 'right', x: number): void" from="api/traits/alignable">Move this object so its left or right edge is at x, without resizing it. Its vertical position stays the same. Setting left or right directly resizes the object instead.</DocMethod>
		<DocMethod signature="align(side: 'top' | 'bottom', y: number): void" from="api/traits/alignable">Move this object so its top or bottom edge is at y, without resizing it. Its horizontal position stays the same. Setting top or bottom directly resizes the object instead.</DocMethod>
		<DocMethod signature="align(anchor: AnchorPoint, point: Vector2Like): void" from="api/traits/alignable">Move this object so one of its anchor points lands on the given position, without resizing it. The same as goTo(point, anchor).</DocMethod>
		<DocMethod signature="fitTo(size: { width: number, height: number }): void" from="api/traits/alignable">Resize this object to the largest size that fits inside a width and height, keeping its aspect ratio. It shrinks if it's too big and grows if it's too small, without moving. Passing another object fits this one inside it (inside its bounding box, if it's rotated). Its children (and their children, etc.) are resized with it, and their distances from it with them, so the whole group keeps its proportions. Only this object is fitted: children that stick out past its edges still stick out afterwards.</DocMethod>
		<DocMethod signature="fitToWidth(width: number): void" from="api/traits/alignable">Resize this object to a width, keeping its aspect ratio: its height changes to match. It doesn't move. If it's rotated, the width is its bounding box's. Its children are resized with it, like fitTo().</DocMethod>
		<DocMethod signature="fitToHeight(height: number): void" from="api/traits/alignable">Resize this object to a height, keeping its aspect ratio: its width changes to match. It doesn't move. If it's rotated, the height is its bounding box's. Its children are resized with it, like fitTo().</DocMethod>
		<DocMethod signature="clearFill(): void" from="api/traits/fillable">Remove the fill, making the shape transparent. Its outline stays visible if it had one.</DocMethod>
		<DocMethod signature="setOutline(color?: string, width?: number, alpha?: number): void" from="api/traits/outlinable">Set every outline property at once. Called with no arguments at all, it clears the outline.</DocMethod>
		<DocMethod signature="clearOutline(): void" from="api/traits/outlinable">Remove the outline. The fill stays visible if the shape had one.</DocMethod>
		<DocMethod signature="show(): void" from="api/traits/viewable">Show this object. The same as setting visible to true.</DocMethod>
		<DocMethod signature="hide(): void" from="api/traits/viewable">Hide this object. The same as setting visible to false.</DocMethod>
		<DocMethod signature="onMouse(actions: MouseInputAction): void" from="api/traits/interactable">Register several mouse handlers at once, as an object whose keys are mouse event names and whose values are the functions to run.</DocMethod>
		<DocMethod signature="onClick(action?: PointerAction): void" from="api/traits/interactable">Captures any pointer down event, either left or right mouse button.</DocMethod>
		<DocMethod signature="onRelease(action?: PointerAction): void" from="api/traits/interactable">Captures any pointer release event, either left or right mouse button.</DocMethod>
		<DocMethod signature="onDoubleClick(action?: PointerAction): void" from="api/traits/interactable">Captures only left button double clicks (two left clicks within 500ms).</DocMethod>
		<DocMethod signature="onLeftClick(action?: PointerAction): void" from="api/traits/interactable">Captures only left button press.</DocMethod>
		<DocMethod signature="onLeftRelease(action?: PointerAction): void" from="api/traits/interactable">Captures only left button release.</DocMethod>
		<DocMethod signature="onRightClick(action?: PointerAction): void" from="api/traits/interactable">Captures only right button press.</DocMethod>
		<DocMethod signature="onRightRelease(action?: PointerAction): void" from="api/traits/interactable">Captures only right button release.</DocMethod>
		<DocMethod signature="onMiddleClick(action?: PointerAction): void" from="api/traits/interactable">Captures only middle button press.</DocMethod>
		<DocMethod signature="onMiddleRelease(action?: PointerAction): void" from="api/traits/interactable">Captures only middle button release.</DocMethod>
		<DocMethod signature="onMouseEnter(action?: PointerAction): void" from="api/traits/interactable">Captures the pointer entering the object.</DocMethod>
		<DocMethod signature="onMouseExit(action?: PointerAction): void" from="api/traits/interactable">Captures the pointer exiting the object.</DocMethod>
		<DocMethod signature="onMouseMove(action?: PointerAction): void" from="api/traits/interactable">Captures the pointer moving while overlapping the object.</DocMethod>
		<DocMethod signature="onDrag(action?: PointerAction): void" from="api/traits/interactable">Captures the pointer dragging the object.</DocMethod>
		<DocMethod signature="onDragStart(action?: PointerAction): void" from="api/traits/interactable">Captures the beginning of the drag event.</DocMethod>
		<DocMethod signature="onDragEnd(action?: PointerAction): void" from="api/traits/interactable">Captures the end of the drag event.</DocMethod>
		<DocMethod signature="onScroll(action?: ScrollAction): void" from="api/traits/interactable">Captures scroll events while hovering over this object.</DocMethod>
		<DocMethod signature="resetCursor(): void" from="api/traits/interactable">Set this object's hover cursor back to the default pointer.</DocMethod>
		<DocMethod signature="destroy(): void" from="api/traits/destructible">Remove this object from the game, along with its children. Does not clear any variables it is assigned to or remove it from any arrays it belongs to.</DocMethod>
		<DocMethod signature="resetHitArea(): void" from="api/traits/collidable">Go back to using this object's own shape for touching() and the mouse, instead of its hitArea's.</DocMethod>
		<DocMethod signature="touching(other: Collidable | readonly Collidable[] | null | undefined): boolean" from="api/traits/collidable">Whether this object's hit area overlaps another object's, or any of a list of objects'. Hidden objects still count, and a UI object and a world object touch when they overlap on the screen. A sprite only touches with the parts of its image that aren't transparent, unless its hitArea is set to another object.</DocMethod>
		<DocMethod signature="addChild(child: Parentable): void" from="api/traits/parentable">Make another object a child of this one. It stays where it is on the screen.</DocMethod>
		<DocMethod signature="removeChild(child: Parentable): void" from="api/traits/parentable">Stop another object from being a child of this one. It stays where it is on the screen.</DocMethod>
	</DocMethods>

</template>
