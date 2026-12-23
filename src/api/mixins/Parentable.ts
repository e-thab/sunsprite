import type { Class } from "@mixins/shared"
import { Vector2, type Vector2Like } from "@api/Vector2"
import { deg2rad } from "@api/utility"
import Output from "@/sandbox/output"

export type ParentableProps = {
    /**
     * The object this one moves and turns with. Moving or rotating the parent carries this
     * object along, keeping it in the same spot relative to the parent.
     *
     * Its alpha and visibility apply on top of this object's own, and its scale multiplies this
     * object's size and distance from it.
     *
     * When it's set here, this object's other position props (x, y, rotation, edges, etc.) are
     * measured from the parent, as if the parent were at [0, 0] facing right with a scale of 1.
     * e.g. this starts 20 pixels below the ship's center, and stays there as the ship moves
     * and turns:
     *
     * ```js
     * const flame = new Sprite({ src: 'flame.png', parent: ship, y: -20 })
     * ```
     */
    parent?: Parentable
}

/**
 * Position and rotation relative to an object's parent, measured in the parent's own frame:
 * local x runs along the direction the parent is facing. Without a parent these are the same
 * as the object's own x, y, position and rotation.
 */
export type LocalSpace = {
    /** Horizontal offset from the parent's center, along the parent's own (rotated) x axis. */
    x: number
    /** Vertical offset from the parent's center, along the parent's own (rotated) y axis. */
    y: number
    /** Offset from the parent's center, in the parent's own (rotated) frame. */
    get position(): Vector2
    set position(position: Vector2Like)
    /** Rotation in degrees, relative to the parent's rotation. */
    rotation: number
    /** Scale relative to the parent's scale: 1 is drawn at the parent's scale, 2 at twice that. */
    scale: number
}

/**
 * The box around an object and its children (and their children, etc.): the smallest one with
 * every one of their edges inside it. Hidden children, and anything under them, are left out.
 */
export type GroupBounds = {
    /** X coordinate of the leftmost edge in the group. */
    readonly left: number
    /** X coordinate of the rightmost edge in the group. */
    readonly right: number
    /** Y coordinate of the highest edge in the group. */
    readonly top: number
    /** Y coordinate of the lowest edge in the group. */
    readonly bottom: number
    /** Distance from left to right. */
    readonly width: number
    /** Distance from bottom to top. */
    readonly height: number
    /** The middle of the box. Not always the parent's position: that's only true for a balanced group. */
    readonly center: Vector2
}

type Point = { x: number, y: number }

/** What groupBounds needs from each object in the group: Alignable and Viewable provide it. */
type Bounded = {
    left: number
    right: number
    top: number
    bottom: number
    visible: boolean
}

/** What pinning looks like from here: Positionable, Sizable and Alignable provide it. */
type Pinnable = {
    _positionPinned?: boolean
    _scalePinned?: boolean
    pin?(): void
    unpin?(): void
}

/**
 * Whether an object is a Group (or UI.Group): a parent with nothing of its own to draw, whose
 * edges are its children's. Checked by a flag rather than instanceof, so the mixins don't
 * import the class.
 */
export function isGroup(value: unknown): boolean {
    return (value as { _isGroup?: boolean } | null | undefined)?._isGroup === true
}

/** cos and sin of an angle in degrees, snapped at right angles so 90 degrees gives exactly [0, 1]. */
function trig(degrees: number): [number, number] {
    const radians = deg2rad(degrees)
    let cos = Math.cos(radians)
    let sin = Math.sin(radians)
    if (Math.abs(cos) < 1e-12) cos = 0
    if (Math.abs(sin) < 1e-12) sin = 0
    return [cos, sin]
}

/**
 * A trait that lets objects be grouped under a parent, which they then move, turn, scale, fade
 * and hide with.
 *
 * An object's x, y, position, rotation and scale stay world values, so everything that works
 * with them (distanceTo, edges, goTo, touching) treats a child like any other object. Its
 * offset from its parent lives in `local`. alpha and visible are the object's own settings
 * instead (see Viewable), since fading a parent shouldn't overwrite a child's own fade.
 *
 * Every link is made through _setParent, which refuses any that would make an object its own
 * ancestor. So the tree never has a loop in it, and walking up it (world position) or down it
 * (updating children, destroy) always ends.
 *
 * Composed first (innermost) so the mixins outside it can read _parent. Its stand-in methods
 * (_worldXY, _worldRotation, _updatePosition, ...) do nothing here: Positionable, Rotatable,
 * Sizable and Viewable override them with the real ones.
 */
export function Parentable<Base extends Class>(base: Base) {
    return class Parentable extends base {
        _parent?: Parentable
        _children: Parentable[] = []
        /** True during a batch of updates; children are brought up to date once, when it ends. */
        _holdingUpdates: boolean = false

        constructor(...args: any[]) {
            super()
        }

        _initParentable(props?: ParentableProps) {
            // Linked after every other prop has placed this object, as if the parent were at
            // [0, 0] facing right. Keeping those values instead of converting them is what makes
            // them relative to the parent.
            if (props?.parent) this._setParent(props.parent, false)
        }

        /**
         * The object this one moves, turns, scales, fades and hides with, if any. Setting it keeps
         * this object where it is on the screen, at the same size; set `local.position`
         * afterwards to place it relative to the parent.
         * Set it to `null` to remove this object from its parent.
         *
         * For the mouse, a child counts as part of its parent: clicking or hovering over it
         * clicks or hovers over the parent too. A child with mouse actions of its own (an
         * onClick, say) handles the mouse itself instead.
         *
         * For a parent with nothing of its own to draw, use a Group.
         *
         * ```js
         * moon.parent = planet
         * moon.local.position = [0, 120]
         * planet.rotation += 10 // the moon orbits
         * ```
         */
        get parent(): Parentable | undefined {
            return this._parent
        }
        set parent(parent: Parentable | undefined | null) {
            this._setParent(parent ?? undefined, true)
        }

        /**
         * The objects that have this one as their parent.
         * @returns A copy of the children array. To change it, use addChild() and removeChild(),
         * or set a child's parent.
         */
        get children(): Parentable[] {
            // A copy, so pushing to/splicing the returned array can't add or remove a child
            // without that child knowing who its parent is
            return [...this._children]
        }

        /**
         * Position, rotation and scale relative to this object's parent, in the parent's own
         * (rotated and scaled) frame. Without a parent, these are the same as this object's own
         * x, y, position, rotation and scale.
         *
         * ```js
         * turret.local.position = [0, 10] // 10 pixels above the tank's center, wherever it's facing
         * turret.local.rotation = 0       // pointing the way the tank is
         * ```
         */
        get local(): LocalSpace {
            const obj = this
            return {
                get x(): number {
                    return obj._localXY().x
                },
                set x(x: number) {
                    obj._setLocalXY(x, obj._localXY().y)
                },

                get y(): number {
                    return obj._localXY().y
                },
                set y(y: number) {
                    obj._setLocalXY(obj._localXY().x, y)
                },

                get position(): Vector2 {
                    const { x, y } = obj._localXY()
                    return new Vector2(x, y)
                },
                set position(position: Vector2Like) {
                    const { x, y } = Vector2.from(position)
                    obj._setLocalXY(x, y)
                },

                get rotation(): number {
                    return obj._localRotation()
                },
                set rotation(rotation: number) {
                    obj._setLocalRotation(rotation)
                },

                get scale(): number {
                    return obj._localScale()
                },
                set scale(scale: number) {
                    obj._setLocalScale(scale)
                },
            }
        }

        /**
         * The box around this object and all its children (and their children, etc.), worked out
         * from their edges. Children that are hidden are left out, along with their own children.
         * It's worked out when you read it, so read it again after anything in the group moves.
         *
         * A Group has no edges of its own, so only what's in it counts. An empty one's box is
         * just the point at its position.
         *
         * ```js
         * // Keep the whole ship, flames and all, on the screen
         * const bounds = ship.groupBounds
         * if (bounds.left < Screen.left) ship.x += Screen.left - bounds.left
         * ```
         */
        get groupBounds(): GroupBounds {
            let left = Infinity
            let right = -Infinity
            let top = -Infinity
            let bottom = Infinity
            const add = (obj: Parentable) => {
                // A group's own edges are its children's, which are added below anyway; reading
                // them would also make an empty group's position count as an edge
                if (!isGroup(obj)) {
                    const bounded = obj as unknown as Bounded
                    left = Math.min(left, bounded.left)
                    right = Math.max(right, bounded.right)
                    top = Math.max(top, bounded.top)
                    bottom = Math.min(bottom, bounded.bottom)
                }
                for (const child of obj._children) {
                    if ((child as unknown as Bounded).visible) add(child)
                }
            }
            add(this)
            // Nothing added: a group with nothing (shown) in it
            if (left === Infinity) {
                const { x, y } = this._worldXY()
                left = right = x
                top = bottom = y
            }
            return {
                left,
                right,
                top,
                bottom,
                width: right - left,
                height: top - bottom,
                center: new Vector2((left + right) / 2, (top + bottom) / 2),
            }
        }

        /**
         * Make another object a child of this one, so it moves and turns with this object. The
         * child stays where it is on the screen. Same as setting `child.parent = this`.
         * @param child The object to add.
         */
        addChild(child: Parentable) {
            child._setParent(this, true)
        }

        /**
         * Stop another object from being a child of this one. It stays where it is on the screen.
         * Same as setting `child.parent = null`, when this is its parent.
         * @param child The object to remove.
         */
        removeChild(child: Parentable) {
            if (child._parent === this) child._setParent(undefined, true)
        }

        /** The top of this object's family tree: its parent's parent's... parent, or itself. */
        get _root(): Parentable {
            let obj: Parentable = this
            while (obj._parent) obj = obj._parent
            return obj
        }

        /**
         * The one place a parent link is made or broken, so this object's _parent and its
         * parent's _children always agree.
         * @param keepWorld Keep this object where it is on the screen, working out its new local
         * position from that. Otherwise its stored values are kept as they are and read as local
         * ones from now on, so it may jump.
         */
        _setParent(parent: Parentable | undefined, keepWorld: boolean) {
            if (parent === this._parent) return

            if (parent) {
                // User scripts aren't type-checked, so this could be a Line, a plain object, etc.
                if (!Array.isArray((parent as unknown as { _children?: unknown })._children)) {
                    throw new Error(`A parent has to be a Sprite, Label, Rectangle, Circle or Group (or the UI version of one).`)
                }
                if (parent === this) throw new Error(`An object can't be its own parent.`)
                for (let ancestor = parent._parent; ancestor; ancestor = ancestor._parent) {
                    if (ancestor === this) {
                        throw new Error(`Can't set this parent: it's already this object's child (or grandchild, etc.), which would make a loop.`)
                    }
                }
                if ((parent as unknown as { _isDestroyed?: boolean })._isDestroyed) {
                    throw new Error(`Can't use a destroyed object as a parent.`)
                }
                if ((parent as unknown as { _ui?: boolean })._ui !== (this as unknown as { _ui?: boolean })._ui) {
                    throw new Error(`A UI object and a world object can't be parent and child. Use two UI objects, or two world objects.`)
                }
            }

            // A child can't be pinned by itself (its parent decides where it is), so a pinned
            // object hands its pin over to the group's topmost parent
            const pinnable = this as unknown as Pinnable
            const handOverPin = parent !== undefined && (pinnable._positionPinned || pinnable._scalePinned)
            if (handOverPin) pinnable.unpin?.()

            const world = keepWorld
                ? { ...this._worldXY(), rotation: this._worldRotation(), scale: this._worldScale() }
                : undefined

            if (this._parent) this._parent._children = this._parent._children.filter(child => child !== this)
            this._parent = parent
            parent?._children.push(this)

            if (world) {
                this._setWorldScale(world.scale)
                this._setWorldRotation(world.rotation)
                this._setWorldXY(world.x, world.y)
            }
            this._updateFromParent()

            if (handOverPin) {
                Output.warn(`An object with a parent can't be pinned by itself, so its topmost parent was pinned instead. The whole group now stays on the screen.`)
                ;(this._root as unknown as Pinnable).pin?.()
            }
        }

        /**
         * Called by pin() before pinning anything. A child can't be pinned by itself, so this
         * warns and pins the topmost parent instead.
         * @returns True if it did, and the caller shouldn't pin this object.
         */
        _pinTopmostParent(): boolean {
            if (!this._parent) return false
            Output.warn(`An object with a parent can't be pinned by itself, so its topmost parent was pinned instead. The whole group now stays on the screen.`)
            ;(this._root as unknown as Pinnable).pin?.()
            return true
        }

        /** Takes this object off its parent's list without moving it. Used by destroy(). */
        _detach() {
            if (this._parent) this._parent._children = this._parent._children.filter(child => child !== this)
            this._parent = undefined
        }

        /**
         * Converts a point in this object's own frame (its local space) to a world point. The
         * frame turns with this object's rotation, not the angle it's drawn at, so local x always
         * runs the way it's facing, whatever rotationOffset its art needs. It's scaled by this
         * object's scale, so a child's distance grows along with its parent.
         */
        _localToWorld(x: number, y: number): Point {
            const origin = this._worldXY()
            const [cos, sin] = trig(this._worldRotation())
            const scale = this._worldScale()
            return {
                x: origin.x + scale * (x * cos - y * sin),
                y: origin.y + scale * (x * sin + y * cos),
            }
        }

        /**
         * Converts a world point to one in this object's own frame (its local space). At a scale
         * of 0 every local point lands on this object's center, so there's no way back; the
         * offset is kept unscaled then, and comes back at its size when the scale does.
         */
        _worldToLocal(x: number, y: number): Point {
            const origin = this._worldXY()
            const [cos, sin] = trig(this._worldRotation())
            const scale = this._worldScale() || 1
            const dx = (x - origin.x) / scale
            const dy = (y - origin.y) / scale
            return {
                x: dx * cos + dy * sin,
                y: -dx * sin + dy * cos,
            }
        }

        /**
         * Runs a batch of updates that would each bring the children up to date (setting x, then
         * y, then rotation), and brings them up to date once at the end instead.
         */
        _holdUpdates(update: () => void) {
            if (this._holdingUpdates) {
                update()
                return
            }
            this._holdingUpdates = true
            try {
                update()
            } finally {
                this._holdingUpdates = false
            }
            this._propagate()
        }

        /** Brings the children up to date after this object moved or turned. */
        _propagate() {
            if (this._holdingUpdates) return
            for (const child of this._children) child._updateFromParent()
        }

        /**
         * Redraws this object after its parent changed in any way (moved, turned, scaled, faded,
         * was hidden or shown) or it got a new parent, then its children after it, once.
         */
        _updateFromParent() {
            this._holdUpdates(() => {
                // Scale first: it doesn't move this object, but the children use it once moved
                this._updateInheritedScale()
                this._updatePosition()
                this._updateRefRotation()
                this._updateRefAlpha()
                this._updateRefVisible()
            })
        }

        // Stand-ins, overridden by Positionable

        /** World position. */
        _worldXY(): Point { return { x: 0, y: 0 } }
        /** Stores a new world position (as a local one, with a parent), without updating the Phaser object. */
        _setWorldXY(x: number, y: number): void {}
        /** Position relative to the parent, or the world position without one. */
        _localXY(): Point { return { x: 0, y: 0 } }
        _setLocalXY(x: number, y: number): void {}
        _updatePosition(): void {}

        // Stand-ins, overridden by Rotatable

        /** World rotation in degrees. */
        _worldRotation(): number { return 0 }
        /** Stores a new world rotation (as a local one, with a parent), without updating the Phaser object. */
        _setWorldRotation(degrees: number): void {}
        /** Rotation relative to the parent, or the world rotation without one. */
        _localRotation(): number { return 0 }
        _setLocalRotation(degrees: number): void {}
        _updateRefRotation(): void {}

        // Stand-ins, overridden by Sizable

        /** Overall scale (the parent's included), which this object's children inherit. */
        _worldScale(): number { return 1 }
        /** Stores a new overall scale (as this object's own part of it), without drawing it. */
        _setWorldScale(scale: number): void {}
        /** Scale relative to the parent, or overall without one. */
        _localScale(): number { return 1 }
        _setLocalScale(scale: number): void {}
        /** Picks up the parent's scale and draws with it. */
        _updateInheritedScale(): void {}

        // Stand-ins, overridden by Viewable

        _updateRefAlpha(): void {}
        _updateRefVisible(): void {}
    }
}

/** Instance type of any object that has the Parentable mixin applied */
export type Parentable = InstanceType<ReturnType<typeof Parentable>>
