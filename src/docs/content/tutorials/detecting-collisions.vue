<script lang="ts">
export const meta = {
	title: 'Detecting Collisions',
	icon: 'tabler:book-2',
	summary: 'Using touching() to check when objects overlap.',
}

export default {}
</script>

<template>
	<DocUnderConstruction />

	<DocSection id="content-1">
		<p>Most games need to know when two things meet: the player grabbing a coin, a bullet hitting an enemy, a ball reaching a goal. Every Sprite, Label, Rectangle and Circle (and their UI versions) has a <code>touching()</code> method for this. It returns <code>true</code> while the two objects overlap, so the usual place to check it is inside <code>forever</code>, once every frame.</p>
	</DocSection>

	<DocSnippet title="Collecting a coin">
<pre>const player = new Sprite({ src: 'player.png' })
const coin = new Sprite({ src: 'coin.png', x: 200 })
const scoreLabel = new UI.Label({ text: 'Score: 0', y: 200 })
let score = 0

forever(() =&gt; {
    if (keyPressed('left')) player.x -= 5
    if (keyPressed('right')) player.x += 5
    if (keyPressed('up')) player.y += 5
    if (keyPressed('down')) player.y -= 5

    if (player.touching(coin)) {
        score += 1
        scoreLabel.text = `Score: ${score}`
        coin.goToRandom()
    }
})</pre>
	</DocSnippet>

	<DocSection id="many-objects" title="Checking Many Objects">
		<p>Pass a list instead of a single object to check all of them at once. <code>touching()</code> is <code>true</code> if any one of them is touching.</p>
	</DocSection>

	<DocSnippet>
<pre>const enemies = [
    new Sprite({ src: 'bat.png', x: -150 }),
    new Sprite({ src: 'bat.png', x: 150 }),
]

forever(() =&gt; {
    if (player.touching(enemies)) {
        print('Ouch!')
    }
})</pre>
	</DocSnippet>

	<DocSection id="which-one" title="Finding Which One">
		<p>When you need to know <em>which</em> object was touched, for example to remove a gem once it's collected, check them one at a time. Destroying an object doesn't take it out of your list, so remove it yourself. A destroyed object never touches anything, but there's no reason to keep checking it.</p>
	</DocSection>

	<DocSnippet>
<pre>let gems = []
repeat(5, () =&gt; {
    const gem = new Sprite({ src: 'gem.png' })
    gem.goToRandom()
    gems.push(gem)
})

forever(() =&gt; {
    gems = gems.filter(gem =&gt; {
        if (player.touching(gem)) {
            gem.destroy()
            return false  // leave it out of the new list
        }
        return true
    })
})</pre>
	</DocSnippet>

	<DocSection id="hit-areas" title="Hit Areas">
		<p>What counts as touching depends on each object's hit area, which matches how it looks:</p>
		<ul>
			<li>A sprite touches with the exact shape of its image. Only the pixels you can see count, not the transparent space around or inside the picture, so two round sprites in square images only touch when the circles meet.</li>
			<li>A circle touches as a circle.</li>
			<li>Labels and rectangles touch with their whole box.</li>
		</ul>
		<p>You can change it by setting <code>hitArea</code> to another object, usually a hidden one. Then that object's shape counts instead. For a spiky enemy, a circle a little smaller than the image gives the player room to dodge between the spikes. For a pickup, a bigger rectangle makes it easier to grab.</p>
		<p>The hit area object doesn't follow the one using it. If that object moves, move its hit area too. <code>resetHitArea()</code> goes back to the object's own shape.</p>
	</DocSection>

	<DocSnippet>
<pre>const spikes = new Sprite({ src: 'spikes.png' })
const spikesArea = new Circle({ radius: 20, visible: false })
spikes.hitArea = spikesArea

forever(() =&gt; {
    spikes.x += 1
    spikesArea.position = spikes.position
})</pre>
	</DocSnippet>

	<DocSection id="good-to-know" title="Good to Know">
		<ul>
			<li>Hidden objects still count as touching. If something shouldn't be collected while it's hidden, check that too: <code>if (coin.visible &amp;&amp; player.touching(coin))</code>.</li>
			<li>An object never touches itself, and <code>null</code> never touches anything. That makes it safe to check a variable you've set to <code>null</code> after destroying its object.</li>
			<li>A UI object and a world object touch when they overlap on the screen, wherever the camera is and however far it's zoomed. A UI crosshair can check <code>crosshair.touching(enemy)</code>.</li>
			<li>The mouse uses the same hit areas: clicking a transparent part of a sprite clicks whatever is behind it, and <code>mouseOver</code> agrees with <code>touching()</code>.</li>
			<li>Lines can't use <code>touching()</code> yet.</li>
		</ul>
	</DocSection>

	<DocRelated :paths="['api/traits/collidable', 'api/classes/sprite', 'api/traits/interactable']" />
</template>
