import type { ReferenceObject } from "@api/types"
import type { Class } from "@mixins/shared"

/** Holds all non-destroyed Viewable instances. */
const allViewables: Set<Viewable> = new Set<Viewable>()

export function resetAllViewables() {
    allViewables.clear()
}

function getTopFreeLayer(exclude?: Viewable): number {
    if (allViewables.size === 0 || (exclude && allViewables.size === 1)) return 0

    let max = -Infinity
    for (const viewable of allViewables) {
        console.log(`checking ${viewable}`)
        if (viewable !== exclude && viewable.layer > max) max = viewable.layer
    }
    return max === Math.ceil(max) ? max + 1 : Math.ceil(max)
}

function getBottomFreeLayer(exclude?: Viewable): number {
    if (allViewables.size === 0 || (exclude && allViewables.size === 1)) return 0

    let min = Infinity
    for (const viewable of allViewables) {
        if (viewable !== exclude && viewable.layer < min) min = viewable.layer
    }
    return min === Math.floor(min) ? min - 1 : Math.floor(min)
}

/** Shift all Viewables on layer `start` or higher up `step` layers. Returns the topmost available layer index, rounded up. */
function shiftUp(start: number, step: number = 1): number {
    for (const viewable of allViewables) {
        if (viewable.layer >= start) viewable.layer += step
    }
    return Math.ceil(start + step - 1)
}

export type ViewableProps = {
    /** Transparency, decimal value that ranges from 0.0 (transparent) to 1.0 (opaque). Fully transparent objects still respond to the mouse. */
    alpha?: number
    /** The render order. Objects with higher layer values will show in front of objects with lower values. */
    layer?: number
    /** Whether this object is currently visible. Hidden objects don't respond to the mouse. */
    visible?: boolean
}

export function Viewable<Base extends Class>(base: Base) {
    return class Viewable extends base {
        // TODO (Viewable):
        // - tint
        // - blend mode
        // - effects?

        _refObj?: ReferenceObject
        _alpha: number = 1
        _layer: number = 0
        _visible: boolean = true

        _queueShowWaiting: boolean = false
        _queueShowCanceled: boolean = false

        constructor(...args: any[]) {
            super()
            allViewables.add(this)
        }

        _initViewable(props?: ViewableProps) {
            if (props?.alpha != undefined) this.alpha = props.alpha
            if (props?.layer != undefined) this.layer = props.layer
            if (props?.visible != undefined) this.visible = props.visible
        }
        
        _queueShow() {
            // Visible objects may flicker on create without this delay
            if (!this._refObj) return

            if (this.visible) {
                this._refObj.setVisible(false)
                this._queueShowWaiting = true
                new Promise(resolve => setTimeout(resolve, 0)).then(() => {
                    this._refObj.setVisible(!this._queueShowCanceled)
                    this._queueShowWaiting = false
                    this._queueShowCanceled = false
                })
            }
        }

        /** Transparency, decimal value that ranges from 0.0 (transparent) to 1.0 (opaque). Fully transparent objects still respond to the mouse. */
        get alpha(): number {
            return this._alpha
        }
        set alpha(alpha: number) {
            this._alpha = alpha
            if (this._refObj) this._refObj.setAlpha(alpha)
        }

        // Update for phaser
        /** The render order. Objects with higher layer values will show in front of objects with lower values. */
        get layer(): number {
            return this._layer
        }
        set layer(layer: number) {
            this._layer = layer
            if (this._refObj) this._refObj.setDepth(layer)
        }

        /** Whether this object is currently visible. Hidden objects don't respond to the mouse. */
        get visible(): boolean {
            return this._visible
        }
        set visible(visible: boolean) {
            this._visible = visible

            if (this._refObj) {
                if (visible) {
                    this.show()
                } else {
                    this.hide()
                }
            }
        }

        /** Show this object. */
        show() {
            if (this._refObj) this._refObj.setVisible(true)
        }

        /** Hide this object. */
        hide() {
            if (this._queueShowWaiting) this._queueShowCanceled = true
            if (this._refObj) this._refObj.setVisible(false)
        }

        /** Send this object to layer above the current top layer, placing it in front of all other objects. */
        sendToFront() {
            // const top = getTopLayer()
            // this.layer = Number.isFinite(top) ? top + 1 : 0
            this.layer = getTopFreeLayer(this)
        }
        /** Send this object to the layer below the current bottom layer, placing it behind all other objects. */
        sendToBack() {
            // const bottom = getBottomLayer()
            // this.layer = Number.isFinite(bottom) ? bottom - 1 : 0
            this.layer = getBottomFreeLayer(this)
        }
        /**
         * Send this object to the layer above another object, placing this object in front of `other`.
         * Layer will be rounded up to the nearest integer, e.g. if `other.layer` is 2.3, using
         * `this.sendToLayerAbove(other)` will place this object on layer 3.
         */
        sendToLayerAbove(other: Viewable) {
            this.layer = other.layer === Math.ceil(other.layer) ? other.layer + 1 : Math.ceil(other.layer)
        }
        /**
         * Send this object to the layer below another object, placing this object behind `other`.
         * Layer will be rounded down to the nearest integer, e.g. if `other.layer` is 2.7, using
         * `this.sendToLayerBelow(other)` will place this object on layer 2.
         */
        sendToLayerBelow(other: Viewable) {
            this.layer = other.layer === Math.floor(other.layer) ? other.layer - 1 : Math.floor(other.layer)
        }
        /**
         * Send this object to a layer between two other objects. `back` is the object that will
         * show behind this one, `front` is the object that will show in front. The layer this object
         * ends up on is the midpoint between the two layers. e.g. if `back.layer` is 0 and `front.layer`
         * is 10, this object will be placed on layer 5.
         * 
         * If `back` and `front` are on the same layer, ... TODO
         * 
         * **NOTE:** The difference between `back` and `front` only matters when they're both on the same
         * layer. Otherwise, the layers are detected and assigned for you. i.e. when `back` and `front` 
         * are on different layers, both of these lines will do the same thing:
         * 
         * ```js
         * sprite.sendToLayerBetween(rectangle, circle)
         * sprite.sendToLayerBetween(circle, rectangle)
         * ```
         */
        sendToLayerBetween(back: Viewable, front: Viewable) {
            // Guarantee that back.layer <= front.layer
            if (front.layer < back.layer) {
                let tmpFront = front
                front = back
                back = tmpFront
            }

            if (front.layer === back.layer) {
                this.layer = shiftUp(front.layer, 2)
            } else if (front.layer === back.layer + 1) {
                this.layer = shiftUp(front.layer)
            } else {
                this.layer = front.layer - 1
            }
        }

        /** Destruction handler */
        _unregister() {
            // Remove from allViewables list so destroyed objects don't keep existing in layer context
            allViewables.delete(this)
        }
    }
}

/** Instance type of any object that has the Viewable mixin applied */
export type Viewable = InstanceType<ReturnType<typeof Viewable>>