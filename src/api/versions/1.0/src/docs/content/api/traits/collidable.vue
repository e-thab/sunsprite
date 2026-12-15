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
		<p>Adds touching(), which checks whether an object overlaps another object, or any of a list of objects. It checks each object's hit area: the shape set by hitArea, placed wherever the object currently is and turned, scaled and sized the way it's drawn.</p>

		<p>A sprite's hit area is 'image' unless it's set otherwise: the exact shape of its image, so only the pixels that aren't transparent can touch anything. Gaps and holes in the image don't count either, so a ring only touches with the ring itself. Each image's pixels are read the first time it's checked, which can take a moment for a very large image.</p>

		<p>A 'rectangle' hit area covers the object's whole bounds, transparent parts of a sprite's image included. It's the default for labels and rectangles. A 'circle' hit area is the largest circle that fits inside those bounds, or an oval if the object isn't square. It's the default for circles. Only sprites can use 'image'.</p>

		<p>The hit area is also what the mouse uses. mouseOver, mouseDown, clicks, hovering, dragging and the hover cursor all follow it, so the mouse and touching() always agree: a click on a transparent part of a sprite goes to whatever is underneath it instead.</p>

		<p>Hidden and fully transparent objects still count as touching. A UI object and a world object touch when they overlap on the screen, wherever the camera is and however far it's zoomed. An object never touches itself, and a destroyed object, null, or undefined never touches anything.</p>
	</DocSection>

	<DocProperties>
		<DocProperty name="hitArea" type="HitAreaShape">The shape touching() checks against: 'rectangle', 'circle', or, for sprites, 'image'. Sprites use 'image', circles use 'circle', and everything else uses 'rectangle' unless this is set.</DocProperty>
	</DocProperties>

	<DocProperties id="hit-area-shapes" title="Hit Area Shapes">
		<DocProperty name="'image'" type="HitAreaShape">Sprites only, and their default. The exact shape of the sprite's image: only the pixels that aren't transparent count, and gaps and holes in the image don't. Turns, scales and flips with the sprite. While the image is still loading, the sprite uses 'rectangle'.</DocProperty>
		<DocProperty name="'rectangle'" type="HitAreaShape">The object's whole bounds, turned with it. The default for labels and rectangles. On a sprite, it includes the transparent parts of the image, which makes collisions more forgiving.</DocProperty>
		<DocProperty name="'circle'" type="HitAreaShape">The largest circle that fits inside the object's bounds, or an oval if the object isn't square. The default for circles. Useful for round sprites, or for a hit area a little smaller than a spiky image.</DocProperty>
	</DocProperties>

	<DocMethods>
		<DocMethod signature="touching(other: Collidable | readonly Collidable[] | null | undefined): boolean">Whether this object's hit area overlaps another object's, or any of a list of objects'. Hidden objects still count, and a UI object and a world object touch when they overlap on the screen. A sprite only touches with the parts of its image that aren't transparent, unless its hitArea is set to something else.</DocMethod>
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

	<DocRelated :paths="['tutorials/detecting-collisions', 'api/traits/interactable', 'api/classes/sprite']" />
</template>
