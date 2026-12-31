import { deg2rad, rad2deg } from "@api/utility"
import type { ReferenceObject } from "@api/types"
import type { Class } from "@mixins/shared"
import { isVector2Like, Vector2, type Vector2Like } from "@api/Vector2"
import Output from "@/sandbox/output"
import { anchorOffsets, isAlignable, type AnchorPoint } from "./Alignable"

export type RotatableProps = {
    /** Rotation angle in degrees. */
    rotation?: number
    /** Rotation angle in radians. */
    radians?: number
    /** The direction this object is pointing as a normalized Vector2. */
    direction?: Vector2Like
    /**
     * Rotation offset in degrees. Use this to change the neutral rotation of the object, for
     * example you may want a sprite to point along its up direction when looking at other points:
     * 
     * this.rotationOffset = Vector2.UP.rotation
     */
    rotationOffset?: number | Vector2Like
    /**
     * Rotation offset in radians. Use this to change the neutral rotation of the object, for
     * example you may want a sprite to point along its up direction when looking at other points:
     * 
     * this.radiansOffset = Vector2.UP.radians
     */
    radiansOffset?: number | Vector2Like
}

export function Rotatable<Base extends Class>(base: Base) {
    return class Rotatable extends base {
        _refObj?: ReferenceObject
        /** Relative to the parent's rotation while there is one, world rotation otherwise. */
        _rotation: number = 0
        // From Parentable, on the objects that compose it (Line doesn't)
        declare _parent?: { _worldRotation(): number }
        declare _propagate?: () => void
        /** Added to rotation on every set, used to implement forward direction logic */
        _rotationOffset: number = 0

        constructor(...args: any[]) {
            super()
        }

        _initRotatable(props?: RotatableProps) {
            // Warn about conflicting properties overwrite hierarchy
            // if (props?.rotation !== undefined && props?.radians !== undefined && props?.direction !== undefined) {
            //     throw new Warning(`Conflicting rotation properties: (rotation + radians + direction). Only rotation will be set.`)
            // }
            // else if (props?.rotation !== undefined && props?.radians !== undefined) {
            //     throw new Warning(`Conflicting rotation properties: (rotation + radians). Only rotation will be set.`)
            // }
            // else if (props?.direction !== undefined && props?.rotation !== undefined) {
            //     throw new Warning(`Conflicting rotation properties: (rotation + direction). Only rotation will be set.`)
            // }
            // else if (props?.direction !== undefined && props?.radians !== undefined) {
            //     throw new Warning(`Conflicting rotation properties: (radians + direction). Only radians will be set.`)
            // }

            // Warn about conflicting property overwrite hierarchy for rotation/radians/direction
            const conflicting: Set<string> = new Set()
            if (props?.rotation !== undefined && props?.radians !== undefined) {
                conflicting.add('rotation')
                conflicting.add('radians')
            } else if (props?.direction !== undefined && props?.rotation !== undefined) {
                conflicting.add('direction')
                conflicting.add('rotation')
            } else if (props?.direction !== undefined && props?.radians !== undefined) {
                conflicting.add('direction')
                conflicting.add('radians')
            }
            if (conflicting.size > 0) {
                const order = ['rotation', 'radians', 'direction']
                const rank = new Map(order.map((value, index) => [value, index]))
                const sorted = Array.from(conflicting).sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity))

                // TODO: Add editor line location
                // throw new Warning(`Conflicting rotation properties: (${Array.from(conflicting).join(', ')}). Only ${sorted[0]} will be set.`)
                Output.warn(`Conflicting rotation properties: (${Array.from(conflicting).join(', ')}). Only ${sorted[0]} will be set.`)
            }
            
            if (props?.rotation !== undefined) {
                this.rotation = props.rotation
            } else if (props?.radians !== undefined) {
                this.radians = props.radians
            } else if (props?.direction !== undefined) {
                this.direction = props.direction
            } else {
                // default
                this.rotation = 0
            }

            // Warn about conflicting props rotationOffset/radiansOffset
            conflicting.clear()
            if (props?.rotationOffset !== undefined && props?.radiansOffset !== undefined) {
                Output.warn(`Conflicting rotation offset properties: (rotationOffset, radiansOffset). Only rotationOffset will be set.`)
            }

            if (props?.rotationOffset !== undefined) {
                this.rotationOffset = props.rotationOffset
            } else if (props?.radiansOffset !== undefined) {
                this.radiansOffset = props.radiansOffset
            }
        }

        /** Rotation angle in degrees. */
        get rotation(): number {
            return this._rotation + (this._parent?._worldRotation() ?? 0)
        }
        set rotation(degrees: number) {
            this._setWorldRotation(degrees)
            // if (this._refObj) this._refObj.rotation = -deg2rad(degrees) - this._radiansOffset
            this._updateRefRotation()
        }

        /** Rotation angle in radians. */
        get radians(): number {
            return deg2rad(this.rotation)
            // return this._refObj ? -this._refObj.rotation : deg2rad(this._rotation)
        }
        set radians(radians: number) {
            this.rotation = rad2deg(radians)
            // if (this._refObj) this._refObj.rotation = -radians - this._radiansOffset
        }

        /** The direction this object considers to be forward. (normalized) */
        get direction(): Vector2 {
            const radians = this.radians
            const cos = Math.cos(radians)
            const sin = Math.sin(radians)

            return Vector2.from(
                Math.abs(cos) < 1e-15 ? 0 : cos,
                Math.abs(sin) < 1e-15 ? 0 : sin,
            )
        }
        set direction(dir: Vector2Like) {
            this.radians = Vector2.from(dir).radians
        }

        // Come back to this..? Maybe use something like a moveDirection()?
        // get forwardDirection(): Vector2 {
        //     const cos = Math.cos(this._radiansOffset)
        //     const sin = Math.sin(this._radiansOffset)

        //     return Vector2.from(
        //         Math.abs(cos) < 1e-15 ? 0 : cos,
        //         Math.abs(sin) < 1e-15 ? 0 : sin,
        //     )
        // }
        // set forwardDirection(dir: Vector2Like) {
        //     // const newDir = Vector2.from(dir).normal
        //     // Output.print('old off: ', this._radiansOffset)
        //     // Output.print('new off: ', newDir.theta - this._radiansOffset)
        //     // this._radiansOffset = deg2rad(newDir.theta) - this._radiansOffset
        //     this._radiansOffset = Vector2.from(dir).normal.getAngle('radians')
        //     this._updateRefRotation()
        // }

        /**
         * Rotation offset in degrees. Controls the neutral rotation of the object, for example you may want
         * a sprite to point along its up direction when looking at other points instead of the default right.
         * 
         * Set degrees directly with a number: `this.rotationOffset = 90`
         * 
         * Set based on a Vector2: `this.rotationOffset = Vector2.UP`
        */
        get rotationOffset(): number {
            return this._rotationOffset
        }
        set rotationOffset(offset: number | Vector2Like) {
            if (typeof offset === 'number') {
                this._rotationOffset = offset
            } else if (isVector2Like(offset)) {
                this._rotationOffset = Vector2.from(offset).rotation
            }
            this._updateRefRotation()
        }

        /**
         * Rotation offset in radians. Controls the neutral rotation of the object, for example you may want
         * a sprite to point along its up direction when looking at other points instead of the default right.
         * 
         * Set radians directly with a number: `this.radiansOffset = 90`
         * 
         * Set based on a Vector2: `this.radiansOffset = Vector2.UP`
        */
        get radiansOffset(): number {
            return deg2rad(this._rotationOffset)
        }
        set radiansOffset(offset: number | Vector2Like) {
            if (typeof offset === 'number') {
                this._rotationOffset = rad2deg(offset)
            } else if (isVector2Like(offset)) {
                this._rotationOffset = Vector2.from(offset).rotation
            }
            this._updateRefRotation()
        }

        /**
         * Rotates this object by a given amount.
         * @param amount How much to rotate by.
         * @param unit The angle unit ('radians' or 'degrees'), defaults to degrees.
         * @param anchor The point on this object to rotate around, defaults to 'center'. e.g., if
         * using 'bottomLeft', this object swings around its bottom left corner, which stays in place.
         */
        rotate(amount: number, unit?: 'radians' | 'degrees', anchor?: AnchorPoint): void
        /**
         * Rotates this object by a given amount in degrees.
         * @param amount How much to rotate by, in degrees.
         * @param anchor The point on this object to rotate around. e.g., if using 'bottomLeft',
         * this object swings around its bottom left corner, which stays in place.
         */
        rotate(amount: number, anchor: AnchorPoint): void
        rotate(amount: number, unitOrAnchor: 'radians' | 'degrees' | AnchorPoint = 'degrees', anchor: AnchorPoint = 'center') {
            let unit: 'radians' | 'degrees' = 'degrees'
            if (unitOrAnchor === 'radians' || unitOrAnchor === 'degrees') {
                unit = unitOrAnchor
            } else {
                anchor = unitOrAnchor
            }

            const [ xFact, yFact ] = anchorOffsets(anchor)
            if (xFact !== 0 || yFact !== 0) {
                if (!isAlignable(this)) throw new Error(`rotate anchor '${anchor}' needs an object with a position and size`)

                // The anchor turns with the object, so find it at the current on-screen angle,
                // then move the center so the anchor ends up where it started
                const before = deg2rad(this._drawnRotation())
                const after = before + (unit === 'radians' ? amount : deg2rad(amount))
                const ax = this.width * xFact
                const ay = this.height * yFact
                this.x += (ax * Math.cos(before) - ay * Math.sin(before)) - (ax * Math.cos(after) - ay * Math.sin(after))
                this.y += (ax * Math.sin(before) + ay * Math.cos(before)) - (ax * Math.sin(after) + ay * Math.cos(after))
            }

            if (unit === 'radians') {
                this.radians += amount
            } else {
                this.rotation += amount
            }
        }

        /** Stores a new world rotation (as a local one, with a parent) without updating the Phaser object. */
        _setWorldRotation(degrees: number) {
            this._rotation = degrees - (this._parent?._worldRotation() ?? 0)
        }

        /** Parentable's hook: world rotation in degrees. */
        _worldRotation(): number {
            return this.rotation
        }

        /** Parentable's hook for local.rotation: relative to the parent, or world without one. */
        _localRotation(): number {
            return this._rotation
        }

        _setLocalRotation(degrees: number) {
            this._rotation = degrees
            this._updateRefRotation()
        }

        /**
         * The angle this object is drawn at, in degrees: its rotation less its rotationOffset. Bounds
         * and anchors are worked out at this angle. (A child's local space turns with rotation
         * instead, so local x runs the way this object is facing.)
         */
        _drawnRotation(): number {
            return this.rotation - this._rotationOffset
        }

        _updateRefRotation() {
            if (this._refObj) this._refObj.rotation = deg2rad(this._rotationOffset - this.rotation)
            // Children turn with this object, and swing around it
            this._propagate?.()
        }
    }
}
