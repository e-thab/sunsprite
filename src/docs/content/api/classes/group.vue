<script lang="ts">
export const meta = {
	title: 'Group',
	icon: 'tabler:box-multiple',
	summary: 'An invisible parent for a set of objects, which move, turn, scale, fade and hide with it.',
}

export default {}
</script>

<template>
	<DocUnderConstruction />

	<DocSnippet><pre>new Group(options?: GroupProps)
new UI.Group(options?: GroupProps)</pre></DocSnippet>

	<DocSection id="content-1">
		<p>A parent with nothing of its own to draw. Put objects in a group, and moving, turning, scaling, fading or hiding the group does the same to all of them, just as with any other parent (see <DocLink to="api/traits/parentable" />). Use one when no object in the set is the obvious parent, or when the parent shouldn't be visible.</p>

		<p>A group's position is the point it turns and scales around. It doesn't have to be in the middle of its children: it's [0, 0] in their local space, so place them around it. Objects given in the <code>children</code> option, or added later with <code>addChild()</code>, stay where they are on the screen.</p>

		<p>A group has no size of its own. Its width, height, edges and corners are those of the box around its children (its <code>groupBounds</code>), leaving out hidden ones, and an empty group's box is just the point at its position. Setting an edge or corner moves the group so that edge or corner lands there; it doesn't stretch anything. Setting width or height resizes the whole group to it, keeping its proportions, so the other one changes too, like <code>fitToWidth()</code> and <code>fitToHeight()</code>.</p>

		<p><code>touching()</code> works with groups both ways: a group touches an object if anything in it does, and passing a group to an object's <code>touching()</code> checks everything in it. A group has no mouse actions of its own, but its children keep theirs, and when a group is inside another object, clicking anything in the group counts as clicking that object.</p>

		<p><code>UI.Group</code> is the version for UI objects: its position is in screen pixels, the camera doesn't affect it, and everything in it has to be a UI object.</p>
	</DocSection>

	<DocMixins :paths="['api/traits/positionable', 'api/traits/rotatable', 'api/traits/parentable', 'api/traits/timeable', 'api/traits/destructible']" />

	<DocProperties>
		<DocProperty name="x" type="number" from="api/traits/positionable">Horizontal position in the world: the point the group turns and scales around.</DocProperty>
		<DocProperty name="y" type="number" from="api/traits/positionable">Vertical position in the world: the point the group turns and scales around.</DocProperty>
		<DocProperty name="position" type="Vector2" from="api/traits/positionable">Position in the world: the point the group turns and scales around.</DocProperty>
		<DocProperty name="width" type="number">Distance from the leftmost edge in the group to the rightmost. Setting it resizes the whole group to that width, keeping its proportions, so its height changes too: same as fitToWidth().</DocProperty>
		<DocProperty name="height" type="number">Distance from the lowest edge in the group to the highest. Setting it resizes the whole group to that height, keeping its proportions, so its width changes too: same as fitToHeight().</DocProperty>
		<DocProperty name="left" type="number">X coordinate of the leftmost edge in the group. Setting it moves the group.</DocProperty>
		<DocProperty name="right" type="number">X coordinate of the rightmost edge in the group. Setting it moves the group.</DocProperty>
		<DocProperty name="top" type="number">Y coordinate of the highest edge in the group. Setting it moves the group.</DocProperty>
		<DocProperty name="bottom" type="number">Y coordinate of the lowest edge in the group. Setting it moves the group.</DocProperty>
		<DocProperty name="topLeft" type="Vector2">The top left corner of the box around the group. Setting it moves the group. topCenter, topRight, centerLeft, centerRight, bottomLeft, bottomCenter and bottomRight work the same way.</DocProperty>
		<DocProperty name="scale" type="number" from="api/traits/sizable">Factor to multiply the group by: everything in it is drawn that much bigger, and that much farther from the group's position.</DocProperty>
		<DocProperty name="rotation" type="number" from="api/traits/rotatable">Rotation angle in degrees. Everything in the group turns with it, around the group's position.</DocProperty>
		<DocProperty name="alpha" type="number">Transparency of the whole group, from 0.0 (transparent) to 1.0 (opaque). Every object in it is drawn at its own alpha times this, so fading the group fades them all without changing their alpha.</DocProperty>
		<DocProperty name="visible" type="boolean">Whether the group is shown. Hiding it hides every object in it, without changing their visible: they show again when the group does.</DocProperty>
		<DocProperty name="pinned" type="boolean">Whether the group stays in place and the same size on the screen as the camera moves and zooms. Always true for a UI.Group.</DocProperty>
		<DocProperty name="children" type="Parentable[]" from="api/traits/parentable" readonly>The objects in the group. It's a copy: to change it, use addChild() and removeChild(), or set an object's parent.</DocProperty>
		<DocProperty name="groupBounds" type="GroupBounds" from="api/traits/parentable" readonly>The box around everything in the group: left, right, top, bottom, width, height and center. Its center is the middle of the box, which isn't always the group's position.</DocProperty>
		<DocProperty name="parent" type="Parentable | undefined" from="api/traits/parentable">The object or group this group moves with, if any. Groups can go inside groups.</DocProperty>
		<DocProperty name="local" type="LocalSpace" from="api/traits/parentable" readonly>Position, rotation and scale relative to the group's parent.</DocProperty>
		<DocProperty name="age" type="number" from="api/traits/timeable" readonly>How long the group has existed, in seconds (not including paused time).</DocProperty>
		<DocProperty name="isDestroyed" type="boolean" from="api/traits/destructible">Whether the group has been destroyed.</DocProperty>
	</DocProperties>

	<DocMethods>
		<DocMethod signature="addChild(child: Parentable): void" from="api/traits/parentable">Put an object in the group. It stays where it is on the screen.</DocMethod>
		<DocMethod signature="removeChild(child: Parentable): void" from="api/traits/parentable">Take an object out of the group. It stays where it is on the screen.</DocMethod>
		<DocMethod signature="fitTo(size: { width: number, height: number }): void">Resize the group to the largest size that fits inside a width and height, keeping its proportions: every object in it is resized, and its distance from the group's position with it. The group's position and scale don't change, so labels in it change their font size rather than stretching. Passing another object fits the group inside it.</DocMethod>
		<DocMethod signature="fitToWidth(width: number): void">Resize the group to a width, keeping its proportions: its height changes to match. Works like fitTo().</DocMethod>
		<DocMethod signature="fitToHeight(height: number): void">Resize the group to a height, keeping its proportions: its width changes to match. Works like fitTo().</DocMethod>
		<DocMethod signature="goTo(other: Vector2Like, anchor?: AnchorPoint): void">Move the group's position to a point. With an anchor, like 'topLeft', that point on the box around the group goes there instead.</DocMethod>
		<DocMethod signature="align(side: string, xyOrPoint: number | Vector2Like): void">Move the group so one side or anchor point of the box around it lands at a position. Same as setting that edge or corner.</DocMethod>
		<DocMethod signature="rotate(amount: number, unit?: 'radians' | 'degrees', anchor?: AnchorPoint): void">Turn the group, carrying everything in it around. By default it turns around its position; any other anchor is a point on the box around the group, which stays in place.</DocMethod>
		<DocMethod signature="touching(other: Collidable | Group | (Collidable | Group)[]): boolean">Whether anything in the group is touching another object, or anything in a list or another group. Hidden objects still count.</DocMethod>
		<DocMethod signature="show(): void">Show the group. Same as setting visible to true.</DocMethod>
		<DocMethod signature="hide(): void">Hide the group, and everything in it. Same as setting visible to false.</DocMethod>
		<DocMethod signature="pin(): void">Keep the group in place and the same size on the screen as the camera moves and zooms. Does nothing for a UI.Group.</DocMethod>
		<DocMethod signature="unpin(): void">Stop keeping the group in place on the screen.</DocMethod>
		<DocMethod signature="destroy(): void" from="api/traits/destructible">Remove the group from the game, along with everything in it. Use removeChild() first to keep something.</DocMethod>
	</DocMethods>

	<DocSnippet title="Example">
<pre>// A face: no part of it is the obvious parent, so they all go in a group
const face = new Group()
new Circle({ radius: 80, color: Colors.Gold, parent: face })
new Circle({ radius: 10, color: Colors.Black, parent: face, x: -30, y: 25 })
new Circle({ radius: 10, color: Colors.Black, parent: face, x: 30, y: 25 })
new Rectangle({ width: 60, height: 10, color: Colors.Black, parent: face, y: -30 })

forever(() =&gt; face.rotation += 1)
onKeyPress({
    Space: () =&gt; face.fitToWidth(face.width * 0.8), // shrink the whole face
    H: () =&gt; face.visible = !face.visible,
})</pre>
	</DocSnippet>

	<DocSnippet title="Grouping objects that already exist">
<pre>const player = new Sprite({ src: 'player.png' })
const nameTag = new Label({ text: 'Player 1', y: 50 })
const team = new Group({ children: [player, nameTag] })

// Keep the whole group on the screen
team.left = max(team.left, Screen.left)</pre>
	</DocSnippet>

	<DocRelated :paths="['api/traits/parentable', 'api/classes/ui']" />
</template>
