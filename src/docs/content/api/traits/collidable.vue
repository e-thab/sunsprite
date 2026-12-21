<script lang="ts">
export const meta = {
	title: 'Collidable',
	icon: 'tabler:layers-intersect',
	summary: 'Lets an object check whether it is touching other objects.',
}

export default {}
</script>

<template>
	<DocUnderConstruction />

	<DocSection id="content-1">
		<p>Adds touching(), which checks whether an object overlaps another object, or any of a list of objects. It checks each object's hit area, placed wherever the object currently is and turned, scaled and sized the way it's drawn.</p>

		<p>Each object's hit area matches how it looks. A sprite's is the exact shape of its image, so only the pixels that aren't transparent can touch anything; gaps and holes in the image don't count either, so a ring only touches with the ring itself. Each image's pixels are read the first time it's checked, which can take a moment for a very large image. A circle's hit area is its circle, and a rectangle's or label's is its whole box.</p>

		<p>Setting an object's hitArea to another object uses that object's shape instead. That object's hit area is used exactly where it is: it doesn't move, turn or resize along with the object using it, so to have it follow, set its position whenever the object moves. It's usually hidden with visible: false, which doesn't stop it from working as a hit area. Several objects can share one. It isn't destroyed along with the objects using it, and if it's destroyed first, they go back to their own shapes. resetHitArea() goes back to the object's own shape too.</p>

		<p>Until it's set, an object's hitArea is the object itself, so changing hitArea's properties changes the object.</p>

		<p>The hit area is also what the mouse uses. mouseOver, mouseDown, clicks, hovering, dragging and the hover cursor all follow it, so the mouse and touching() always agree: a click on a transparent part of a sprite goes to whatever is underneath it instead.</p>

		<p>Hidden and fully transparent objects still count as touching. A UI object and a world object touch when they overlap on the screen, wherever the camera is and however far it's zoomed. An object never touches itself, and a destroyed object, null, or undefined never touches anything.</p>
	</DocSection>

	<DocProperties>
		<DocProperty name="hitArea" type="Collidable">The object whose shape touching() and the mouse use for this one. By default it's this object itself: a sprite touches with its image, a circle as a circle, and a rectangle or label with its whole box. Set it to another object, often a hidden one, to use that object's size and shape instead, wherever it is; it doesn't move, turn or resize along with this one. While it's this object itself, changing hitArea's properties changes this object.</DocProperty>
	</DocProperties>

	<DocMethods>
		<DocMethod signature="resetHitArea(): void">Go back to using this object's own shape for touching() and the mouse, instead of its hitArea's.</DocMethod>
		<DocMethod signature="touching(other: Collidable | readonly Collidable[] | null | undefined): boolean">Whether this object's hit area overlaps another object's, or any of a list of objects'. Hidden objects still count, and a UI object and a world object touch when they overlap on the screen. A sprite only touches with the parts of its image that aren't transparent, unless its hitArea is set to another object.</DocMethod>
	</DocMethods>

	<DocSnippet title="Example">
<pre>const player = new Sprite({ src: 'crab.png' })
const coin = new Circle({ radius: 16, x: 200 })
const enemies = [new Sprite({ src: 'fish.png', x: -200 })]
let score = 0

forever(() =&gt; {
    if (player.touching(coin)) {
        score += 1
        coin.goToRandom()
    }

    if (player.touching(enemies)) {
        print('Ouch!')
    }
})</pre>
	</DocSnippet>

	<DocSnippet title="Separate Hit Area">
<pre>// These grow when hovered, but each one's hit area stays its original size,
// so it never gets in the way of hovering over the ones next to it
for (let i = -2; i &lt;= 2; i++) {
    const tile = new Rectangle({ x: i * 60, width: 50, height: 50 })
    tile.hitArea = new Rectangle({ x: i * 60, width: 50, height: 50, visible: false })

    tile.onMouseEnter(() =&gt; {
        tile.scale = 1.5
        tile.sendToFront()
    })
    tile.onMouseExit(() =&gt; tile.scale = 1)
}</pre>
	</DocSnippet>

	<DocRelated :paths="['tutorials/detecting-collisions', 'api/traits/interactable', 'api/classes/sprite']" />
</template>
