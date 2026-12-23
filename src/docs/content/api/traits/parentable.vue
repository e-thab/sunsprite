<script lang="ts">
export const meta = {
	title: 'Parentable',
	icon: 'tabler:hierarchy-2',
	summary: 'Lets objects be grouped under a parent that they move, turn, scale, fade and hide with.',
}

export default {}
</script>

<template>
	<DocUnderConstruction />

	<DocSection id="content-1">
		<p>Gives an object a parent: another object it moves, turns, scales, fades and hides with. A ship can carry its flame, a planet its moons, and a button its label, and moving the parent moves the whole group without any code to keep the pieces together.</p>

		<p>A child's x, y, position, rotation and scale are still where it is in the world, so edges, goTo(), distanceTo() and touching() treat it like any other object. Its place relative to its parent is in local: local.position is its offset from the parent's center, measured along the way the parent is facing, so it stays in the same spot on the parent as the parent turns. local.rotation is its rotation relative to the parent's, and local.scale is its scale relative to the parent's.</p>

		<p>A parent passes its scale down: scaling it scales its children's sizes and their distances from it. Changing a parent's width, height or radius doesn't, so resizing a button's background never stretches its label.</p>

		<p>alpha and visible are each object's own settings. A child is drawn at its own alpha times its parent's, and hiding a parent hides its children without changing their visible, so they come back when the parent does. Hidden children don't respond to the mouse.</p>

		<p>Props given alongside parent when an object is made are measured from the parent, as if it were at [0, 0] facing right with a scale of 1. Setting parent later keeps the object where it is on the screen, at the same size; set local.position afterwards to place it relative to the parent.</p>

		<p>For the mouse, a group acts as one object: clicking or hovering over a child counts as clicking or hovering over its parent, dragging a child drags a draggable parent, and moving from the parent onto a child doesn't count as leaving it. A child with mouse actions of its own (an onClick, say) handles the mouse itself instead.</p>

		<p>For a parent with nothing of its own to draw, use a <DocLink to="api/classes/group" />.</p>

		<p>Destroying a parent destroys its children too; use removeChild() first to keep one. Layers stay the same for each object, so a child can be drawn behind its parent. Pinning a child pins its topmost parent instead, keeping the whole group on the screen, and shows a warning. An object can't be its own parent, or its own parent's parent and so on: setting one that would make a loop is an error. A UI object and a world object can't be parent and child.</p>
	</DocSection>

	<DocProperties>
		<DocProperty name="parent" type="Parentable | undefined">The object this one moves, turns, scales, fades and hides with, if any. Setting it keeps this object where it is on the screen, at the same size. Set it to null to remove this object from its parent. When it's given as a prop, the object's other props are measured from the parent.</DocProperty>
		<DocProperty name="children" type="Parentable[]" readonly>The objects that have this one as their parent. It's a copy: to change it, use addChild() and removeChild(), or set a child's parent.</DocProperty>
		<DocProperty name="local" type="LocalSpace" readonly>Position, rotation and scale relative to this object's parent: local.x, local.y, local.position, local.rotation and local.scale. Position is measured along the way the parent is facing, and in the parent's scale. Without a parent, these are the same as this object's own.</DocProperty>
		<DocProperty name="groupBounds" type="GroupBounds" readonly>The box around this object and all its children (and their children, etc.): left, right, top, bottom, width, height and center. Hidden children are left out, along with their own children. It's worked out when it's read, so read it again after anything in the group moves.</DocProperty>
	</DocProperties>

	<DocMethods>
		<DocMethod signature="addChild(child: Parentable): void">Make another object a child of this one. It stays where it is on the screen. The same as setting child.parent to this object.</DocMethod>
		<DocMethod signature="removeChild(child: Parentable): void">Stop another object from being a child of this one. It stays where it is on the screen. The same as setting child.parent to null, when this object is its parent.</DocMethod>
	</DocMethods>

	<DocSnippet title="Example">
<pre>const ship = new Rectangle({ width: 60, height: 30, color: Colors.SkyBlue })
// Measured from the ship: 40 pixels behind it, whichever way it faces
const flame = new Circle({ radius: 10, color: Colors.Orange, parent: ship, x: -40 })

onKeyHold({
    Left: () =&gt; ship.rotation += 4,
    Right: () =&gt; ship.rotation -= 4,
    Up: () =&gt; {
        ship.x += ship.direction.x * 4
        ship.y += ship.direction.y * 4
    },
})

// The flame flickers by itself, and fades when the ship does
forever(() =&gt; flame.alpha = Random.number(0.5, 1))</pre>
	</DocSnippet>

	<DocSnippet title="Orbits">
<pre>const sun = new Circle({ radius: 60, color: Colors.Gold })
const planet = new Circle({ radius: 20, color: Colors.SkyBlue, parent: sun, x: 200 })
const moon = new Circle({ radius: 6, color: Colors.White, parent: planet, x: 40 })

forever(() =&gt; {
    sun.rotation += 0.5     // the planet orbits the sun, and the moon comes along
    planet.rotation += 3    // the moon orbits the planet
})

sun.onClick(() =&gt; sun.scale = sun.scale === 1 ? 0.5 : 1) // the whole system shrinks and grows</pre>
	</DocSnippet>

	<DocSnippet title="Button">
<pre>const button = new Rectangle({ width: 160, height: 50, color: Colors.SeaGreen })
new Label({ text: 'Play', parent: button })

// Clicking the label clicks the button too
button.onClick(() =&gt; print('Play!'))
button.onMouseEnter(() =&gt; button.scale = 1.1) // the label grows with it
button.onMouseExit(() =&gt; button.scale = 1)</pre>
	</DocSnippet>

	<DocRelated :paths="['api/traits/positionable', 'api/traits/rotatable', 'api/traits/sizable', 'api/traits/viewable']" />
</template>
