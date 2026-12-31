import type { Class } from "@mixins/shared"
import type { ReferenceObject } from "@api/types"
import { isVector2Like, Vector2, type Vector2Like } from "@api/Vector2"
import { camera, pinReactors } from "@api/core"
import Random from "@api/Random"

export type PositionableScreenSpace = {
    x: number,
    y: number,
    position: Vector2,
}

export type PositionableProps = {
    /** Horizontal position in the world. */
    x?: number
    /** Vertical position in the world. */
    y?: number
    /** Position in the world. */
    position?: Vector2Like
    /** Keeps this object in place on the screen as the camera moves. */
    pinned?: boolean
}

type Point = { x: number, y: number }

/** What Positionable needs from Parentable, which is composed inside it. */
type ParentLink = {
    _parent?: {
        _localToWorld(x: number, y: number): Point
        _worldToLocal(x: number, y: number): Point
    }
    _holdUpdates(update: () => void): void
    _propagate(): void
}

export function Positionable<Base extends Class<ParentLink>>(base: Base) {
    return class Positionable extends base {
        _refObj?: ReferenceObject
        _x: number = 0
        _y: number = 0
        _positionPinned: boolean = false
        // While pinned, position is stored as an offset from the camera in screen pixels
        // (unaffected by zoom), and x/y are worked out from it whenever they're read
        _pinnedX: number = 0
        _pinnedY: number = 0
        /** Registered with core while pinned; Camera runs it after moving or zooming. */
        _syncPinnedPosition = () => this._updatePosition()

        constructor(...args: any[]) {
            super()
        }

        /**
         * Whether x/y are screen pixels (a UI object, drawn by the UI camera) rather than world
         * coordinates. A getter rather than a field so mixins/ScreenSpaced.ts can override it on
         * the prototype, where it's already in effect while the base constructor runs.
         */
        get _ui(): boolean {
            return false
        }

        _initPositionable(props?: PositionableProps) {
            // Warn when setting:
            // pos & position
            // pos & (x | y)
            // position & (x | y)
            this.x = props?.x ?? 0
            this.y = props?.y ?? 0
            if (props?.position) this.position = props.position
            if (props?.pinned) this._pinPosition()
        }

        /** Horizontal position in the world. */
        get x(): number {
            return this._worldXY().x
        }
        set x(x: number) {
            this._setX(x)
            this._updateX()
        }

        /** Vertical position in the world. */
        get y(): number {
            return this._worldXY().y
        }
        set y(y: number) {
            this._setY(y)
            this._updateY()
        }

        /** Position in the world. */
        get position(): Vector2 {
            return new Vector2(this.x, this.y)
        }
        set position(pos: Vector2Like) {
            pos = Vector2.from(pos)
            this._setX(pos.x)
            this._setY(pos.y)
            this._updatePosition()
        }

        /**
         * Whether this object stays in place on the screen as the camera moves, like a UI element.
         * Moving a pinned object (by setting its position, screenSpace position, etc.) pins it
         * at its new spot. Setting this is the same as calling pin() or unpin().
         */
        get pinned(): boolean {
            return this._positionPinned
        }
        set pinned(pinned: boolean) {
            if (pinned) this.pin()
            else this.unpin()
        }

        /**
         * Keep this object in place and the same size on the screen, wherever and however big it
         * is right now, as the camera moves and zooms. Good for something that only needs to
         * stick to the screen temporarily. For UI that always stays on the screen, use a UI
         * object instead, like `new UI.Label()`.
         *
         * ```js
         * healthBar.goToScreen(0, 200)
         * // optionally: healthBar.screenSpace.position = [0, 200]
         * healthBar.pin()
         * ```
         */
        pin() {
            this._pinPosition()
        }

        /** Stop keeping this object in place on the screen. It stays where it is in the world. */
        unpin() {
            this._unpinPosition()
        }

        _pinPosition() {
            if (this._positionPinned) return
            this._pinnedX = camera._worldToScreenX(this.x)
            this._pinnedY = camera._worldToScreenY(this.y)
            this._positionPinned = true
            pinReactors.add(this._syncPinnedPosition)
        }

        _unpinPosition() {
            if (!this._positionPinned) return
            // Leave the object at the world position it's being shown at
            this._x = this.x
            this._y = this.y
            this._positionPinned = false
            pinReactors.delete(this._syncPinnedPosition)
        }

        /**
         * World position, worked out from wherever it's stored: as a screen offset while pinned,
         * as an offset in the parent's frame while it has one, or as-is.
         */
        _worldXY(): Point {
            if (this._positionPinned) {
                return { x: camera._screenToWorldX(this._pinnedX), y: camera._screenToWorldY(this._pinnedY) }
            }
            if (this._parent) return this._parent._localToWorld(this._x, this._y)
            return { x: this._x, y: this._y }
        }

        /**
         * Stores a new world x, keeping the world y: as a screen offset if pinned, or as a local
         * position with a parent. Doesn't update the Phaser object.
         */
        _setX(x: number) {
            if (this._positionPinned) this._pinnedX = camera._worldToScreenX(x)
            // In a rotated parent's frame, moving along world x changes both local values
            else if (this._parent) ({ x: this._x, y: this._y } = this._parent._worldToLocal(x, this.y))
            else this._x = x
        }

        /**
         * Stores a new world y, keeping the world x: as a screen offset if pinned, or as a local
         * position with a parent. Doesn't update the Phaser object.
         */
        _setY(y: number) {
            if (this._positionPinned) this._pinnedY = camera._worldToScreenY(y)
            else if (this._parent) ({ x: this._x, y: this._y } = this._parent._worldToLocal(this.x, y))
            else this._y = y
        }

        /** Parentable's hook: stores a new world position without updating the Phaser object. */
        _setWorldXY(x: number, y: number) {
            this._setX(x)
            this._setY(y)
        }

        /** Parentable's hook for local.x/y/position: relative to the parent, or world without one. */
        _localXY(): Point {
            return this._parent ? { x: this._x, y: this._y } : this._worldXY()
        }

        _setLocalXY(x: number, y: number) {
            if (this._parent) {
                this._x = x
                this._y = y
                this._updatePosition()
            } else {
                this.position = new Vector2(x, y)
            }
        }

        /**
         * Used to access and/or modify this object's positioning data in screen-space coordinates.
         * This allows you to position the object and its edges relative to the screen itself.
         * 
         * For example, placing a sprite in the center of the screen:
         * 
         * ```js
         * sprite.screenSpace.position = [0, 0]
         * ```
         */
        get screenSpace(): PositionableScreenSpace {
            // Screen-space values are pixels from the center of the screen, so a zoomed-in
            // camera spreads the same world distance over more of them
            const positionable = this
            return {
                /** Horizontal position relative to the screen. */
                get x(): number {
                    return camera._worldToScreenX(positionable.x)
                },
                set x(x: number) {
                    positionable.x = camera._screenToWorldX(x)
                },

                /** Vertical position relative to the screen. */
                get y(): number {
                    return camera._worldToScreenY(positionable.y)
                },
                set y(y: number) {
                    positionable.y = camera._screenToWorldY(y)
                },

                /** Position relative to the screen. */
                get position(): Vector2 {
                    return new Vector2(this.x, this.y)
                },
                set position(pos: Vector2Like) {
                    positionable.position = camera._screenToWorld(pos)
                },
            }
        }

        /**
         * Distance between this object and a point.
         * @param x The point's x coordinate.
         * @param y The point's y coordinate.
         */
        distanceTo(x: number, y: number): number
        /**
         * Distance between the center of this object and the center of another object.
         * @param other The other object.
         */
        distanceTo(other: Vector2Like): number
        distanceTo(xOrOther: number | Vector2Like, y?: number) {
            if (isVector2Like(xOrOther)) {
                // A UI object and a world object are compared where they appear on the screen
                return this.position.distanceTo(camera._toSpaceOf(this, xOrOther))
            }
            else if (typeof xOrOther === 'number' && typeof y === 'number') {
                // other = Vector2.from(xOrOther, y)
                return this.position.distanceTo(xOrOther, y)
            }
            
            return new Vector2(NaN, NaN)
        }

        // goTo overloads, can go to:
        //  - Any object containing numeric x/y props
        //  - A [number, number] array as [x, y]
        //  - A Vector2
        //  - Two args (x, y)
        // NOTE: Alignable has its own set of overloads
        /**
         * Set position (in screen pixels for UI objects).
         * @param position New position.
         */
        goTo(position: Vector2Like): void
        /**
         * Set position (in screen pixels for UI objects).
         * @param x New horizontal position.
         * @param y New vertical position.
         */
        goTo(x: number, y: number): void
        goTo(xOrPoint: number | Vector2Like, y?: number) {
            if (typeof xOrPoint === 'number' && y !== undefined && typeof y === 'number') {
                this.x = xOrPoint
                this.y = y
            } else if (typeof xOrPoint === 'object' && y === undefined) {
                const { x, y } = camera._toSpaceOf(this, xOrPoint)
                this.x = x
                this.y = y
            } else {
                // TODO: Explain better
                throw new Error('Bad goTo args')
            }
        }

        /**
         * Set position relative to the screen.
         * @param position New position relative to the screen.
         */
        goToScreen(position: Vector2Like): void
        /**
         * Set position relative to the screen.
         * @param x New horizontal position relative to the screen.
         * @param y New vertical position relative to the screen.
         */
        goToScreen(x: number, y: number): void
        goToScreen(xOrPoint: number | Vector2Like, y?: number) {
            if (typeof xOrPoint === 'number' && typeof y === 'number') {
                this.goTo(camera._screenToWorld([xOrPoint, y]))
            } else if (typeof xOrPoint === 'object' && y === undefined) {
                this.goTo(camera._screenToWorld(xOrPoint))
            } else {
                // TODO: Explain better
                throw new Error('Bad goToScreen args')
            }
        }

        /** Set position to a random point within the current visible screen area. */
        goToRandom() {
            this.goTo(this._ui ? Random.screenPosition() : Random.position())
        }

        _onResize() {
            this._updatePosition()
        }

        _updatePosition() {
            // Children are moved once, after both, rather than after each
            this._holdUpdates(() => {
                this._updateX()
                this._updateY()
            })
        }

        _updateX() {
            // if (this._refObj) this._refObj.x = this.x + app.screen.width / 2 - camera.x
            if (this._refObj) this._refObj.x = this.x + camera.width / 2 * camera.zoom
            // if (this._refObj) console.log(`setting actual x to ${this.x + screen.width / 2 - camera.x}`)
            this._propagate()
        }

        _updateY() {
            // if (this._refObj) this._refObj.y = -this.y + app.screen.height / 2 + camera.y
            if (this._refObj) this._refObj.y = -this.y + camera.height / 2 * camera.zoom
            this._propagate()
        }
    }
}
