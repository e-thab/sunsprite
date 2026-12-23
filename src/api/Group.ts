import { Destructible, Parentable, Positionable, Rotatable, Sizable, Timeable, type PositionableProps, type RotatableProps, type ParentableProps, type GroupBounds } from "./mixins"
import { anchorOffsets, isAnchorPoint, resizeChildrenBy, type AnchorPoint } from "./mixins/Alignable"
import type { Collidable } from "./mixins/Collidable"
import { isShownForMouse, type MouseChild } from "./mixins/Interactable"
import { camera } from "@api/core"
import { deg2rad, rad2deg } from "@api/utility"
import { isVector2Like, Vector2, type Vector2Like } from "@api/Vector2"

export type GroupProps = PositionableProps & RotatableProps & ParentableProps & {
    /**
     * Objects to put in the group. Each one stays where it is on the screen, at the same size;
     * from then on it moves, turns, scales, fades and hides with the group.
     */
    children?: Parentable[]
    /** Factor to multiply the group by: its children's sizes, and their distances from it. */
    scale?: number
    /** Transparency of the whole group, from 0.0 (transparent) to 1.0 (opaque). Multiplies each child's own alpha. */
    alpha?: number
    /** Whether the group is shown. Hiding it hides every object in it. */
    visible?: boolean
}

/** Anything touching() can check: an object, or a group of them. */
type Touchable = { touching(other: unknown): boolean }

/**
 * An invisible parent for a set of objects: moving, turning, scaling, fading or hiding the group
 * does the same to everything in it. It has nothing of its own to draw, so its size and edges
 * are those of the box around its children.
 *
 * Its position is the point the group turns and scales around, which doesn't have to be in the
 * middle of its children: it's [0, 0] in their local space, so place them around it.
 *
 * ```js
 * const ship = new Group({ x: -200 })
 * new Sprite({ src: 'hull.png', parent: ship })
 * new Sprite({ src: 'flame.png', parent: ship, x: -40 })
 * forever(() => ship.x += 2)
 * ```
 */
export default class Group extends
    Rotatable(
    Sizable(
    Positionable(
    Destructible(
    Parentable(
    Timeable(class {
        constructor() {}
    })))))) {
    /** Marks a group for code that treats groups differently from objects (groupBounds, touching). */
    readonly _isGroup = true
    _alpha: number = 1
    _visible: boolean = true

    constructor(props?: GroupProps) {
        super()
        this._initPositionable(props)
        this._initSizable(props)
        this._initRotatable(props)
        if (props?.alpha !== undefined) this.alpha = props.alpha
        if (props?.visible !== undefined) this.visible = props.visible
        // After the rest, as on any object: x, y, etc. are then measured from the parent
        this._initParentable(props)
        for (const child of props?.children ?? []) this.addChild(child)
    }

    // Visibility. A group has nothing of its own to show, so these only pass down to its children.

    /**
     * Transparency of the whole group, from 0.0 (transparent) to 1.0 (opaque). Every object in it
     * is drawn at its own alpha times this, so fading the group fades them all without changing
     * their alpha.
     */
    get alpha(): number {
        return this._alpha
    }
    set alpha(alpha: number) {
        this._alpha = alpha
        this._propagate()
    }

    /**
     * Whether the group is shown. Hiding it hides every object in it, without changing their
     * visible: they show again when the group does.
     */
    get visible(): boolean {
        return this._visible
    }
    set visible(visible: boolean) {
        this._visible = visible
        this._propagate()
    }

    /** Show the group. Same as setting `visible = true`. */
    show() {
        this.visible = true
    }

    /** Hide the group. Same as setting `visible = false`. */
    hide() {
        this.visible = false
    }

    /** The alpha the group's children are drawn at on top of their own (see Viewable). */
    _drawnAlpha(): number {
        return this._alpha * (this._parentView()?._drawnAlpha() ?? 1)
    }

    /** Whether the group's children can be shown at all (see Viewable). */
    _drawnVisible(): boolean {
        return this._visible && (this._parentView()?._drawnVisible() ?? true)
    }

    _parentView(): { _drawnAlpha(): number, _drawnVisible(): boolean } | undefined {
        return this._parent as unknown as { _drawnAlpha(): number, _drawnVisible(): boolean } | undefined
    }

    // Size. The box around the children, never anything of the group's own.

    /**
     * Distance from the leftmost edge in the group to the rightmost. Setting it resizes the whole
     * group to that width, keeping its proportions, so its height changes too: same as fitToWidth().
     */
    get width(): number {
        return this.groupBounds.width
    }
    set width(width: number) {
        this.fitToWidth(width)
    }

    /**
     * Distance from the lowest edge in the group to the highest. Setting it resizes the whole
     * group to that height, keeping its proportions, so its width changes too: same as fitToHeight().
     */
    get height(): number {
        return this.groupBounds.height
    }
    set height(height: number) {
        this.fitToHeight(height)
    }

    /**
     * Resize the group to the largest size that fits inside a width and height, keeping its
     * proportions: every object in it is resized, and its distance from the group's position
     * with it. The group's position doesn't move. Its scale doesn't change either, so
     * labels in it change their font size rather than stretching.
     *
     * Passing another object fits the group inside it (inside its bounding box, if it's rotated).
     *
     * @param size The width and height to fit inside
     */
    fitTo(size: { width: number, height: number }) {
        if (typeof size?.width !== 'number' || typeof size?.height !== 'number') {
            throw new Error(`fitTo(...) needs a width and a height, like fitTo({ width: 100, height: 50 })`)
        }
        const [halfWidth, halfHeight] = (size as { _halfBounds?(): [number, number] })._halfBounds?.()
            ?? [size.width / 2, size.height / 2]
        this._fitBounds(halfWidth * 2, halfHeight * 2)
    }

    /**
     * Resize the group to a width, keeping its proportions: its height changes to match.
     * Works like fitTo().
     * @param width The width to resize to
     */
    fitToWidth(width: number) {
        if (typeof width !== 'number') {
            throw new Error(`fitToWidth(...) needs a number, like fitToWidth(100)`)
        }
        this._fitBounds(width, Infinity)
    }

    /**
     * Resize the group to a height, keeping its proportions: its width changes to match.
     * Works like fitTo().
     * @param height The height to resize to
     */
    fitToHeight(height: number) {
        if (typeof height !== 'number') {
            throw new Error(`fitToHeight(...) needs a number, like fitToHeight(100)`)
        }
        this._fitBounds(Infinity, height)
    }

    /** Resize the group so its box is at most `maxWidth` by `maxHeight`. Infinity leaves that side free. */
    _fitBounds(maxWidth: number, maxHeight: number) {
        const { width, height } = this.groupBounds
        // A group with no size (empty, or one point) can't be scaled up to fit: Infinity or NaN
        this._resizeChildrenBy(Math.min(maxWidth / width, maxHeight / height))
    }

    /** Alignable's hook for a group inside a group being fitted: it has no size of its own. */
    _resizeBy(_factor: number) {}

    /** See Alignable.resizeChildrenBy. */
    _resizeChildrenBy(factor: number) {
        resizeChildrenBy(this, factor)
    }

    // Edges. Setting one moves the group rather than resizing it, since a group has no size of
    // its own to stretch.

    /** X coordinate of the leftmost edge in the group. Setting it moves the group. */
    get left(): number {
        return this.groupBounds.left
    }
    set left(left: number) {
        this.x += left - this.left
    }

    /** X coordinate of the rightmost edge in the group. Setting it moves the group. */
    get right(): number {
        return this.groupBounds.right
    }
    set right(right: number) {
        this.x += right - this.right
    }

    /** Y coordinate of the highest edge in the group. Setting it moves the group. */
    get top(): number {
        return this.groupBounds.top
    }
    set top(top: number) {
        this.y += top - this.top
    }

    /** Y coordinate of the lowest edge in the group. Setting it moves the group. */
    get bottom(): number {
        return this.groupBounds.bottom
    }
    set bottom(bottom: number) {
        this.y += bottom - this.bottom
    }

    /** The top left corner of the box around the group. Setting it moves the group. */
    get topLeft(): Vector2 {
        return this._anchorPoint('topLeft')
    }
    set topLeft(topLeft: Vector2Like) {
        this._moveAnchor('topLeft', topLeft)
    }

    /** The middle of the top edge of the box around the group. Setting it moves the group. */
    get topCenter(): Vector2 {
        return this._anchorPoint('topCenter')
    }
    set topCenter(topCenter: Vector2Like) {
        this._moveAnchor('topCenter', topCenter)
    }

    /** The top right corner of the box around the group. Setting it moves the group. */
    get topRight(): Vector2 {
        return this._anchorPoint('topRight')
    }
    set topRight(topRight: Vector2Like) {
        this._moveAnchor('topRight', topRight)
    }

    /** The middle of the left edge of the box around the group. Setting it moves the group. */
    get centerLeft(): Vector2 {
        return this._anchorPoint('centerLeft')
    }
    set centerLeft(centerLeft: Vector2Like) {
        this._moveAnchor('centerLeft', centerLeft)
    }

    /** The middle of the right edge of the box around the group. Setting it moves the group. */
    get centerRight(): Vector2 {
        return this._anchorPoint('centerRight')
    }
    set centerRight(centerRight: Vector2Like) {
        this._moveAnchor('centerRight', centerRight)
    }

    /** The bottom left corner of the box around the group. Setting it moves the group. */
    get bottomLeft(): Vector2 {
        return this._anchorPoint('bottomLeft')
    }
    set bottomLeft(bottomLeft: Vector2Like) {
        this._moveAnchor('bottomLeft', bottomLeft)
    }

    /** The middle of the bottom edge of the box around the group. Setting it moves the group. */
    get bottomCenter(): Vector2 {
        return this._anchorPoint('bottomCenter')
    }
    set bottomCenter(bottomCenter: Vector2Like) {
        this._moveAnchor('bottomCenter', bottomCenter)
    }

    /** The bottom right corner of the box around the group. Setting it moves the group. */
    get bottomRight(): Vector2 {
        return this._anchorPoint('bottomRight')
    }
    set bottomRight(bottomRight: Vector2Like) {
        this._moveAnchor('bottomRight', bottomRight)
    }

    /** A point on the box around the group: its middle for 'center', not the group's position. */
    _anchorPoint(anchor: AnchorPoint, bounds: GroupBounds = this.groupBounds): Vector2 {
        const [xFact, yFact] = anchorOffsets(anchor)
        return new Vector2(bounds.center.x + bounds.width * xFact, bounds.center.y + bounds.height * yFact)
    }

    /** Moves the group so a point on the box around it lands on `point`. */
    _moveAnchor(anchor: AnchorPoint, point: Vector2Like) {
        const target = Vector2.from(point)
        const current = this._anchorPoint(anchor)
        this.position = new Vector2(this.x + target.x - current.x, this.y + target.y - current.y)
    }

    /**
     * Move the group so one of the edges or anchor points of the box around it lands at a
     * position. Same as setting that edge or anchor point.
     *
     * ```js
     * group.align('bottom', Screen.bottom)
     * group.align('topLeft', [0, 0])
     * ```
     *
     * @param side The side or anchor point to line up
     * @param xyOrPoint Where it goes: a number for a side, a point for an anchor point
     */
    align(side: 'left' | 'right' | 'top' | 'bottom' | AnchorPoint, xyOrPoint: number | Vector2Like) {
        const edge = String(side).toLowerCase()
        if (typeof xyOrPoint === 'number') {
            if (edge === 'left') this.left = xyOrPoint
            else if (edge === 'right') this.right = xyOrPoint
            else if (edge === 'top') this.top = xyOrPoint
            else if (edge === 'bottom') this.bottom = xyOrPoint
            else if (isAnchorPoint(edge)) throw new Error(`align('${side}', ...) needs a vector or [x, y] point, not a number`)
            else throw new Error(`align('${side}', ...) needs a side: 'left', 'right', 'top', or 'bottom'`)
        } else if (isAnchorPoint(side)) {
            if (!isVector2Like(xyOrPoint)) throw new Error(`align('${side}', ...) needs a vector or [x, y] point`)
            this._moveAnchor(side, camera._toSpaceOf(this, xyOrPoint))
        } else if (['left', 'right', 'top', 'bottom'].includes(edge)) {
            throw new Error(`align('${side}', ...) needs a number, not a point`)
        } else {
            throw new Error(`align('${side}', ...) needs a side ('left', 'right', 'top', 'bottom') or an anchor like 'topLeft'`)
        }
    }

    /**
     * Set the group's position (in screen pixels for a UI group).
     * @param x New horizontal position.
     * @param y New vertical position.
     */
    goTo(x: number, y: number): void
    /**
     * Set the group's position (in screen pixels for a UI group).
     * @param other New position.
     * @param anchor The point on the box around the group to put there, e.g. 'topLeft'. Without
     * one, the group's own position goes there.
     */
    goTo(other: Vector2Like, anchor?: AnchorPoint): void
    goTo(xOrOther: number | Vector2Like, yOrAnchor?: number | AnchorPoint) {
        if (typeof xOrOther === 'number' && typeof yOrAnchor === 'number') {
            this.position = new Vector2(xOrOther, yOrAnchor)
        } else if (isVector2Like(xOrOther) && typeof yOrAnchor !== 'number') {
            // A UI group going to a world object (or vice versa) goes where it appears on the screen
            const point = camera._toSpaceOf(this, xOrOther)
            if (yOrAnchor === undefined) this.position = point
            else this._moveAnchor(yOrAnchor, point)
        } else {
            throw new Error(`goTo(...) needs an x and a y, or a point, like goTo(0, 100) or goTo([0, 100], 'topLeft')`)
        }
    }

    /**
     * Set the group's position relative to the screen.
     * @param x New horizontal position relative to the screen.
     * @param y New vertical position relative to the screen.
     */
    goToScreen(x: number, y: number): void
    /**
     * Set the group's position relative to the screen.
     * @param other New position relative to the screen.
     * @param anchor The point on the box around the group to put there, e.g. 'topLeft'.
     */
    goToScreen(other: Vector2Like, anchor?: AnchorPoint): void
    goToScreen(xOrOther: number | Vector2Like, yOrAnchor?: number | AnchorPoint) {
        if (typeof xOrOther === 'number' && typeof yOrAnchor === 'number') {
            this.goTo(camera._screenToWorld([xOrOther, yOrAnchor]))
        } else if (isVector2Like(xOrOther) && typeof yOrAnchor !== 'number') {
            this.goTo(camera._screenToWorld(xOrOther), yOrAnchor)
        } else {
            throw new Error(`goToScreen(...) needs an x and a y, or a point, like goToScreen(0, 100)`)
        }
    }

    /**
     * Turns the group by a given amount, carrying everything in it around.
     * @param amount How much to rotate by.
     * @param unit The angle unit ('radians' or 'degrees'), defaults to degrees.
     * @param anchor The point to turn around, defaults to 'center': the group's own position.
     * Any other anchor is a point on the box around the group, worked out before it turns,
     * which stays in place.
     */
    rotate(amount: number, unit?: 'radians' | 'degrees', anchor?: AnchorPoint): void
    /**
     * Turns the group by a given amount in degrees, carrying everything in it around.
     * @param amount How much to rotate by, in degrees.
     * @param anchor The point on the box around the group to turn around, which stays in place.
     */
    rotate(amount: number, anchor: AnchorPoint): void
    rotate(amount: number, unitOrAnchor: 'radians' | 'degrees' | AnchorPoint = 'degrees', anchor: AnchorPoint = 'center') {
        let degrees = amount
        if (unitOrAnchor === 'radians') degrees = rad2deg(amount)
        else if (unitOrAnchor !== 'degrees') anchor = unitOrAnchor

        // 'center' is the group's position, the point it turns around anyway
        if (anchor.toLowerCase() !== 'center') {
            // Swing the position around the anchor by the same angle the group turns
            const pivot = this._anchorPoint(anchor)
            const radians = deg2rad(degrees)
            const cos = Math.cos(radians)
            const sin = Math.sin(radians)
            const dx = this.x - pivot.x
            const dy = this.y - pivot.y
            this.position = new Vector2(pivot.x + dx * cos - dy * sin, pivot.y + dx * sin + dy * cos)
        }
        this.rotation += degrees
    }

    // Pinning both halves together, as Alignable does for objects

    /**
     * Whether the group stays in place and the same size on the screen as the camera moves and
     * zooms, like a UI element. Setting this is the same as calling pin() or unpin().
     */
    get pinned(): boolean {
        return this._positionPinned || this._scalePinned
    }
    set pinned(pinned: boolean) {
        if (pinned) this.pin()
        else this.unpin()
    }

    /**
     * Keep the group in place and the same size on the screen, wherever and however big it is
     * right now, as the camera moves and zooms. Everything in it stays on the screen with it.
     */
    pin() {
        // A group inside another goes where its parent takes it, so this pins the topmost one
        if (this._pinTopmostParent()) return
        this._pinPosition()
        this._pinScale()
    }

    /** Stop keeping the group in place on the screen. It stays where it is, at its current size, in the world. */
    unpin() {
        this._unpinPosition()
        this._unpinScale()
    }

    // Touching and the mouse, through the children

    /**
     * Whether anything in the group is touching another object, or any object in a list or
     * another group. Like touching() on the objects themselves: hidden ones still count.
     *
     * ```js
     * if (ship.touching(asteroids)) ship.destroy()
     * ```
     * @param other Another object or group, or a list of them.
     */
    touching(other: Collidable | Group | readonly (Collidable | Group)[] | null | undefined): boolean {
        if (other === this) return false
        return (this._children as unknown as Touchable[]).some(child => child.touching(other))
    }

    /** Interactable's hook, for a group inside an object: a point is over it if it's over any of its children. */
    _groupHitTest(x: number, y: number, includeInteractive: boolean): boolean {
        for (const child of this._children as unknown as MouseChild[]) {
            if (!isShownForMouse(child)) continue
            if (child._isInteractive && !includeInteractive) continue
            if (child._groupHitTest(x, y, includeInteractive)) return true
        }
        return false
    }
}
