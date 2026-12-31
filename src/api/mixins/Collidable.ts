import type { Class } from "@mixins/shared"
import type { ReferenceObject } from "@api/types"
import { camera, uiCamera } from "@api/core"
import { currentLocation } from "@api/moduleRunner"
import Output from "@/sandbox/output"
import type { FrameMask } from "@api/imageHitArea"
import type Group from "@api/Group"
import { isGroup } from "./Parentable"
import Phaser from "phaser"

/**
 * The shape an object's own hit area takes, matching how it's drawn: 'rectangle' covers its
 * whole bounds, 'circle' is the largest circle that fits inside them (an oval, if the object
 * isn't square), and 'image' is just the pixels of a sprite's image that aren't transparent.
 * Internal: each kind of object picks its own (see _ownShape), and users change what an object
 * touches with by giving it another object as its hitArea.
 */
export type HitAreaKind = 'rectangle' | 'circle' | 'image'

export type CollidableProps = {
    /**
     * The object whose shape touching() and the mouse use for this one. Another object, like a
     * hidden Rectangle, gives this one a hit area of that object's size and shape, wherever that
     * object is. It doesn't move, turn or resize along with this one.
     */
    hitArea?: Collidable
}

type Point = { x: number, y: number }

/**
 * What an object with an image (Sprite) hands over for an 'image' hit area: which of its
 * image's pixels are opaque, and where each image pixel sits in the object's Phaser local space
 * (the space its transform matrix maps from), with its origin, flip and trim applied.
 */
export type ImageHitArea = {
    mask: FrameMask
    toLocal(x: number, y: number): Point
}

/**
 * A hit area placed in the Phaser space two objects are being compared in. Circles stay true
 * circles whenever they can (any uniform scale and rotation); an oval becomes a polygon.
 */
type PlacedHitArea =
    | { kind: 'circle', x: number, y: number, radius: number }
    | { kind: 'polygon', points: Point[] }
    | PlacedImage

/**
 * An image's opaque pixels placed by an affine map: image pixel (x, y) lands at
 * origin + x * across + y * down, and `inverse` maps back.
 */
type PlacedImage = {
    kind: 'image'
    mask: FrameMask
    origin: Point
    across: Point
    down: Point
    inverse: Affine
    /** The box around the opaque pixels, placed, for the quick bounds check. */
    corners: Point[]
}

/** x' = a*x + c*y + e, y' = b*x + d*y + f, as in Phaser's TransformMatrix. */
type Affine = { a: number, b: number, c: number, d: number, e: number, f: number }

/** How many sides an oval hit area is approximated with. */
const OVAL_SEGMENTS = 32

let _tempMatrix: Phaser.GameObjects.Components.TransformMatrix | undefined
let _tempParentMatrix: Phaser.GameObjects.Components.TransformMatrix | undefined

/**
 * If an object extends Collidable, it must also have Positionable (for _ui), Interactable
 * (for _fromPhaserPoint) and Destructible earlier in its inheritance chain, e.g.
 *
 * class ClassName extends
 *  Collidable(
 *  Viewable(
 *  Interactable(
 *  ...
 *  Positionable(
 *  Destructible(
 *  ...
 */
export function Collidable<Base extends Class<{
    get _ui(): boolean
    _fromPhaserPoint(x: number, y: number): Point
    get isDestroyed(): boolean
}>>(base: Base) {
    return class Collidable extends base {
        _refObj?: ReferenceObject
        /** The object whose shape is used instead of this one's, if any. */
        _hitArea?: Collidable

        constructor(...args: any[]) {
            super()
        }

        _initCollidable(props?: CollidableProps) {
            if (props?.hitArea !== undefined) this.hitArea = props.hitArea
        }

        /**
         * The object whose shape touching() and the mouse use for this one. By default it's this
         * object itself, so a sprite touches with its image, a circle as a circle, and a
         * rectangle or label with its whole box.
         *
         * Setting it to another object, often a hidden one, uses that object's size and shape
         * instead, wherever that object is. It doesn't move, turn or resize along with this one.
         * If it's destroyed, this object goes back to using its own shape. resetHitArea() does
         * that too.
         *
         * While it's this object itself, changing hitArea's properties changes this object.
         *
         * ```js
         * // Grows when hovered, but only its original area responds to the mouse
         * const button = new Rectangle({ width: 50, height: 50 })
         * button.hitArea = new Rectangle({ width: 50, height: 50, visible: false })
         * button.onMouseEnter(() => button.scale = 1.5)
         * button.onMouseExit(() => button.scale = 1)
         * ```
         */
        get hitArea(): Collidable {
            const hitArea = this._hitArea
            return hitArea && !hitArea.isDestroyed ? hitArea : this
        }
        set hitArea(other: Collidable) {
            // Setting it to null/undefined or to this object itself are other ways to reset it
            if (other === undefined || other === null || other === this) {
                this._hitArea = undefined
                return
            }
            if (!_isCollidable(other)) {
                Output.runtimeWarning(`hitArea must be an object like a Rectangle, Circle, Sprite or Label. Ignoring this command.`, currentLocation())
                return
            }
            if (other.isDestroyed) {
                Output.runtimeWarning(`A destroyed object can't be used as a hitArea. Ignoring this command.`, currentLocation())
                return
            }
            this._hitArea = other
        }

        /** Go back to using this object's own shape for touching() and the mouse, instead of its hitArea's. */
        resetHitArea() {
            this._hitArea = undefined
        }

        /** The shape this object's own hit area takes. Sprite.ts and Circle.ts override it. */
        _ownShape(): HitAreaKind {
            return 'rectangle'
        }

        /**
         * This object's image for an 'image' shape, or null to fall back to 'rectangle' (no
         * image yet, or one whose pixels can't be read). Sprite.ts overrides it.
         */
        _imageHitArea(): ImageHitArea | null {
            return null
        }

        /**
         * Whether this object's hit area overlaps another object's, or any of a list of objects'
         * or a group's. Objects that are hidden or fully transparent still count. A UI object and a world object
         * touch when they overlap on the screen. A sprite only touches with the parts of its image
         * that aren't transparent, unless its hitArea is set to another object.
         *
         * ```js
         * if (player.touching(coin)) {
         *     score += 1
         *     coin.goToRandom()
         * }
         *
         * if (player.touching(enemies)) {
         *     print('Ouch!')
         * }
         * ```
         * @param other Another object or group, or a list of them. A group counts as touching if
         * anything in it is. null and undefined (like a variable set to null after destroying its
         * object) are never touching.
         */
        touching(other: Collidable | Group | readonly (Collidable | Group)[] | null | undefined): boolean {
            if (other === null || other === undefined) return false
            if (Array.isArray(other)) return other.some(item => this.touching(item))
            // Anything in the group (its own groups included) touching this one
            if (isGroup(other)) return (other as Group)._children.some(child => this.touching(child as unknown as Collidable | Group))
            if (!_isCollidable(other)) {
                throw new TypeError(`touching() needs another object, like a Sprite, Label, Rectangle, Circle or Group, or a list of them`)
            }

            const target = other as Collidable
            if (target === this || this.isDestroyed || target.isDestroyed) return false
            if (!this._refObj || !target._refObj) return false

            // Two UI objects are compared in the UI camera's Phaser coordinates, and anything else
            // in the world camera's. A UI object meeting a world object is moved to wherever it
            // currently appears over the world.
            const inUI = this._ui && target._ui
            return _hitAreasOverlap(this._placedHitArea(inUI), target._placedHitArea(inUI))
        }

        /**
         * This object's hit area in the UI camera's Phaser coordinates (`inUI`) or the world
         * camera's, whichever of them this object is drawn by. Built from the same transform
         * matrix and bounds Phaser draws and hit-tests with, so rotation, scale, origin and
         * parent containers are all accounted for. When hitArea is another object, this is
         * that object's own shape, so nothing about this one's transform affects it, and that
         * object's own hitArea doesn't either.
         */
        _placedHitArea(inUI: boolean): PlacedHitArea {
            return this.hitArea._placedOwnShape(inUI)
        }

        /** This object's own shape, placed the way _placedHitArea describes, ignoring its hitArea. */
        _placedOwnShape(inUI: boolean): PlacedHitArea {
            const shape = this._ownShape()
            const obj = this._refObj
            _tempMatrix ??= new Phaser.GameObjects.Components.TransformMatrix()
            _tempParentMatrix ??= new Phaser.GameObjects.Components.TransformMatrix()
            const matrix = obj.getWorldTransformMatrix(_tempMatrix, _tempParentMatrix)

            const place = (localX: number, localY: number): Point => {
                const point = matrix.transformPoint(localX, localY, { x: 0, y: 0 }) as Point
                if (this._ui === inUI) return point
                return inUI ? this._worldToUIPhaser(point) : this._uiToWorldPhaser(point)
            }

            // Falls through to 'rectangle' while there's no readable image
            if (shape === 'image') {
                const image = this._imageHitArea()
                if (image) return _placeImage(image, (x, y) => {
                    const local = image.toLocal(x, y)
                    return place(local.x, local.y)
                })
            }

            // The object's local bounds, relative to its origin, as Interactable.mouseOver tests
            const left = -obj.displayOriginX
            const top = -obj.displayOriginY
            const corner = place(left, top)
            const acrossRight = place(left + obj.width, top)
            const acrossDown = place(left, top + obj.height)
            // Each affine-mapped edge of the bounds, as a vector from the top left corner
            const ex = { x: acrossRight.x - corner.x, y: acrossRight.y - corner.y }
            const ey = { x: acrossDown.x - corner.x, y: acrossDown.y - corner.y }

            if (shape !== 'circle') {
                return {
                    kind: 'polygon',
                    points: [
                        corner,
                        { x: corner.x + ex.x, y: corner.y + ex.y },
                        { x: corner.x + ex.x + ey.x, y: corner.y + ex.y + ey.y },
                        { x: corner.x + ey.x, y: corner.y + ey.y },
                    ],
                }
            }

            // 'circle': the oval inscribed in the bounds, which is a true circle when its two
            // half-axes come out the same length and perpendicular
            const center = { x: corner.x + (ex.x + ey.x) / 2, y: corner.y + (ex.y + ey.y) / 2 }
            const u = { x: ex.x / 2, y: ex.y / 2 }
            const v = { x: ey.x / 2, y: ey.y / 2 }
            const uLength = Math.hypot(u.x, u.y)
            const vLength = Math.hypot(v.x, v.y)
            const tolerance = 1e-6 * Math.max(uLength, vLength)
            if (Math.abs(uLength - vLength) <= tolerance && Math.abs(u.x * v.x + u.y * v.y) <= tolerance * Math.max(uLength, vLength)) {
                return { kind: 'circle', x: center.x, y: center.y, radius: uLength }
            }

            const points: Point[] = []
            for (let i = 0; i < OVAL_SEGMENTS; i++) {
                const angle = i / OVAL_SEGMENTS * Math.PI * 2
                const cos = Math.cos(angle)
                const sin = Math.sin(angle)
                points.push({ x: center.x + cos * u.x + sin * v.x, y: center.y + cos * u.y + sin * v.y })
            }
            return { kind: 'polygon', points }
        }

        /**
         * Interactable override: tests the point against this object's hit area, so mouseOver
         * (and mouseDown) agree with touching(): pixel-perfect for a sprite's 'image' hit area.
         * The point is in this object's own camera's Phaser coordinates.
         */
        _hitTest(x: number, y: number): boolean {
            if (!this._refObj || this.isDestroyed) return false
            return _contains(this._placedHitArea(this._ui), x, y)
        }

        /**
         * Converts a point in the UI camera's Phaser coordinates to the world camera's: to
         * screen pixels (ScreenSpaced._fromPhaserPoint), to the world point under them (the
         * camera conversion pinning and UI/world goTo use), then to Phaser coordinates the way
         * Positionable._updateX/_updateY place world objects.
         */
        _uiToWorldPhaser(point: Point): Point {
            const world = camera._screenToWorld(this._fromPhaserPoint(point.x, point.y))
            return {
                x: world.x + camera.width / 2 * camera.zoom,
                y: -world.y + camera.height / 2 * camera.zoom,
            }
        }

        /** The reverse of _uiToWorldPhaser, for a world object used as a UI object's hitArea. */
        _worldToUIPhaser(point: Point): Point {
            const screen = camera._worldToScreen(this._fromPhaserPoint(point.x, point.y))
            return {
                x: screen.x + uiCamera.width / 2,
                y: -screen.y + uiCamera.height / 2,
            }
        }
    }
}

/** Instance type of any object that has the Collidable mixin applied */
export type Collidable = InstanceType<ReturnType<typeof Collidable>>

function _isCollidable(value: unknown): value is Collidable {
    return typeof (value as Collidable | null | undefined)?._placedHitArea === 'function'
}

/**
 * Places an image hit area through `place` (image pixel to compared space), which is affine, so
 * three points pin it down.
 */
function _placeImage(image: ImageHitArea, place: (x: number, y: number) => Point): PlacedHitArea {
    const bounds = image.mask.bounds
    // Fully transparent: nothing to touch
    if (!bounds) return { kind: 'polygon', points: [] }

    const origin = place(0, 0)
    const acrossEnd = place(1, 0)
    const downEnd = place(0, 1)
    const across = { x: acrossEnd.x - origin.x, y: acrossEnd.y - origin.y }
    const down = { x: downEnd.x - origin.x, y: downEnd.y - origin.y }

    const determinant = across.x * down.y - down.x * across.y
    // Scaled to nothing: nothing to touch
    if (determinant === 0 || !Number.isFinite(determinant)) return { kind: 'polygon', points: [] }

    const at = (x: number, y: number): Point => ({
        x: origin.x + x * across.x + y * down.x,
        y: origin.y + x * across.y + y * down.y,
    })

    return {
        kind: 'image',
        mask: image.mask,
        origin,
        across,
        down,
        inverse: {
            a: down.y / determinant,
            b: -across.y / determinant,
            c: -down.x / determinant,
            d: across.x / determinant,
            e: (down.x * origin.y - down.y * origin.x) / determinant,
            f: (across.y * origin.x - across.x * origin.y) / determinant,
        },
        corners: [
            at(bounds.left, bounds.top),
            at(bounds.right, bounds.top),
            at(bounds.right, bounds.bottom),
            at(bounds.left, bounds.bottom),
        ],
    }
}

function _hitAreasOverlap(a: PlacedHitArea, b: PlacedHitArea): boolean {
    // Quick reject on axis-aligned bounds, which is all most pairs ever need
    const boundsA = _bounds(a)
    const boundsB = _bounds(b)
    if (!boundsA || !boundsB) return false
    if (boundsA.right < boundsB.left || boundsB.right < boundsA.left || boundsA.bottom < boundsB.top || boundsB.bottom < boundsA.top) return false

    if (a.kind === 'image' || b.kind === 'image') return _imageOverlaps(a, b)
    return _shapesOverlap(a, b)
}

function _bounds(area: PlacedHitArea): { left: number, top: number, right: number, bottom: number } | null {
    if (area.kind === 'circle') {
        return { left: area.x - area.radius, top: area.y - area.radius, right: area.x + area.radius, bottom: area.y + area.radius }
    }

    const points = area.kind === 'image' ? area.corners : area.points
    if (points.length === 0) return null
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (const point of points) {
        if (point.x < left) left = point.x
        if (point.x > right) right = point.x
        if (point.y < top) top = point.y
        if (point.y > bottom) bottom = point.y
    }
    return { left, top, right, bottom }
}

/**
 * Pixel-perfect test for when at least one side is an image: walks the opaque pixels of one
 * image that fall inside the other area's bounds, and checks whether each one's center is inside
 * the other area (another image's opaque pixel, or a rectangle or circle). When both are images
 * it walks the one whose pixels are smaller where they're being compared, so the finer image
 * decides. Stops at the first hit, so objects that really do overlap usually return quickly;
 * the slow case is two big images whose bounds overlap a lot while their pixels never meet.
 */
function _imageOverlaps(a: PlacedHitArea, b: PlacedHitArea): boolean {
    let walked: PlacedImage
    let other: PlacedHitArea
    if (a.kind === 'image' && (b.kind !== 'image' || _pixelArea(a) <= _pixelArea(b))) {
        walked = a
        other = b
    } else {
        walked = b as PlacedImage
        other = a
    }

    const { mask, origin, across, down, inverse } = walked
    const bounds = mask.bounds!

    // The other area's bounds, in the walked image's pixels
    const otherBounds = _bounds(other)!
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const [x, y] of [
        [otherBounds.left, otherBounds.top],
        [otherBounds.right, otherBounds.top],
        [otherBounds.right, otherBounds.bottom],
        [otherBounds.left, otherBounds.bottom],
    ] as const) {
        const px = inverse.a * x + inverse.c * y + inverse.e
        const py = inverse.b * x + inverse.d * y + inverse.f
        if (px < minX) minX = px
        if (px > maxX) maxX = px
        if (py < minY) minY = py
        if (py > maxY) maxY = py
    }

    const startX = Math.max(bounds.left, Math.floor(minX))
    const endX = Math.min(bounds.right, Math.ceil(maxX))
    const startY = Math.max(bounds.top, Math.floor(minY))
    const endY = Math.min(bounds.bottom, Math.ceil(maxY))

    const { width, opaque } = mask
    for (let y = startY; y < endY; y++) {
        const row = y * width
        const centerY = y + 0.5
        for (let x = startX; x < endX; x++) {
            if (!opaque[row + x]) continue
            const centerX = x + 0.5
            const pointX = origin.x + centerX * across.x + centerY * down.x
            const pointY = origin.y + centerX * across.y + centerY * down.y
            if (_contains(other, pointX, pointY)) return true
        }
    }
    return false
}

/** How much space one image pixel covers where it's placed. */
function _pixelArea(image: PlacedImage): number {
    return Math.abs(image.across.x * image.down.y - image.down.x * image.across.y)
}

function _contains(area: PlacedHitArea, x: number, y: number): boolean {
    if (area.kind === 'circle') return (x - area.x) ** 2 + (y - area.y) ** 2 <= area.radius * area.radius

    if (area.kind === 'image') {
        const { inverse, mask } = area
        const px = Math.floor(inverse.a * x + inverse.c * y + inverse.e)
        const py = Math.floor(inverse.b * x + inverse.d * y + inverse.f)
        if (px < 0 || py < 0 || px >= mask.width || py >= mask.height) return false
        return mask.opaque[py * mask.width + px] === 1
    }

    // Convex polygon: on the same side of every edge, whichever way it winds
    const points = area.points
    let left = false
    let right = false
    for (let i = 0; i < points.length; i++) {
        const p = points[i]!
        const q = points[(i + 1) % points.length]!
        const cross = (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)
        if (cross > 0) left = true
        else if (cross < 0) right = true
        if (left && right) return false
    }
    // Neither side at all means a zero-size polygon, which has no inside
    return left || right
}

/** Rectangles, circles and ovals: everything but images. */
function _shapesOverlap(a: Exclude<PlacedHitArea, PlacedImage>, b: Exclude<PlacedHitArea, PlacedImage>): boolean {
    if (a.kind === 'circle' && b.kind === 'circle') {
        const radii = a.radius + b.radius
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= radii * radii
    }
    if (a.kind === 'circle' && b.kind === 'polygon') return _circleOverlapsPolygon(a, b.points)
    if (a.kind === 'polygon' && b.kind === 'circle') return _circleOverlapsPolygon(b, a.points)
    return _polygonsOverlap((a as { points: Point[] }).points, (b as { points: Point[] }).points)
}

/**
 * Separating axis test for two convex polygons: they overlap unless some axis has their
 * projections apart. Edges that only touch count as overlapping.
 */
function _polygonsOverlap(a: Point[], b: Point[]): boolean {
    for (const polygon of [a, b]) {
        for (let i = 0; i < polygon.length; i++) {
            const p = polygon[i]!
            const q = polygon[(i + 1) % polygon.length]!
            // The edge's normal
            if (_separatedAlong(q.y - p.y, p.x - q.x, a, b)) return false
        }
    }

    // Also the axis between their centers: a zero-size hit area (an empty Label, say) has no
    // edges of its own, and without this two points would never be separated
    const ca = _centroid(a)
    const cb = _centroid(b)
    return !_separatedAlong(cb.x - ca.x, cb.y - ca.y, a, b)
}

function _separatedAlong(axisX: number, axisY: number, a: Point[], b: Point[]): boolean {
    if (axisX === 0 && axisY === 0) return false
    const [minA, maxA] = _project(axisX, axisY, a)
    const [minB, maxB] = _project(axisX, axisY, b)
    return maxA < minB || maxB < minA
}

function _project(axisX: number, axisY: number, points: Point[]): [number, number] {
    let min = Infinity
    let max = -Infinity
    for (const point of points) {
        const projection = point.x * axisX + point.y * axisY
        if (projection < min) min = projection
        if (projection > max) max = projection
    }
    return [min, max]
}

function _centroid(points: Point[]): Point {
    let x = 0
    let y = 0
    for (const point of points) {
        x += point.x
        y += point.y
    }
    return { x: x / points.length, y: y / points.length }
}

/** A circle overlaps a convex polygon if its center is inside it or near enough to an edge. */
function _circleOverlapsPolygon(circle: { x: number, y: number, radius: number }, polygon: Point[]): boolean {
    const radiusSquared = circle.radius * circle.radius
    // Which side of each edge the center is on. Inside means the same side of all of them,
    // whichever way the polygon winds (a flipped object winds the other way)
    let left = false
    let right = false

    for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i]!
        const q = polygon[(i + 1) % polygon.length]!
        if (_distanceSquaredToSegment(circle, p, q) <= radiusSquared) return true

        const cross = (q.x - p.x) * (circle.y - p.y) - (q.y - p.y) * (circle.x - p.x)
        if (cross > 0) left = true
        else if (cross < 0) right = true
    }

    // Neither side at all means a zero-size polygon, which the edge distances already covered
    return left !== right
}

function _distanceSquaredToSegment(point: Point, p: Point, q: Point): number {
    const dx = q.x - p.x
    const dy = q.y - p.y
    const lengthSquared = dx * dx + dy * dy
    // How far along the segment the closest point is, from 0 (p) to 1 (q)
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - p.x) * dx + (point.y - p.y) * dy) / lengthSquared))
    const x = p.x + t * dx - point.x
    const y = p.y + t * dy - point.y
    return x * x + y * y
}
