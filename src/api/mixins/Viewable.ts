import type { ReferenceObject } from "@api/types"
import type { Class } from "@mixins/shared"
import type Group from "@api/Group"
import { isGroup } from "@mixins/Parentable"

/** Holds all non-destroyed Viewable instances. */
const allViewables: Set<Viewable> = new Set<Viewable>()

export function resetAllViewables() {
    allViewables.clear()
}

/** An object, or a group of them: anything other objects can be sent in front of or behind. */
export type Layered = Viewable | Group

/** The layer just above `layer`: the next whole number up. */
function layerAbove(layer: number): number {
    return layer === Math.ceil(layer) ? layer + 1 : Math.ceil(layer)
}

/** The layer just below `layer`: the next whole number down. */
function layerBelow(layer: number): number {
    return layer === Math.floor(layer) ? layer - 1 : Math.floor(layer)
}

/** The layer above every object not in `exclude`, or 0 if there are none. */
function getTopFreeLayer(exclude: ReadonlySet<Viewable>): number {
    let max = -Infinity
    for (const viewable of allViewables) {
        if (!exclude.has(viewable) && viewable.layer > max) max = viewable.layer
    }
    return Number.isFinite(max) ? layerAbove(max) : 0
}

/** The layer below every object not in `exclude`, or 0 if there are none. */
function getBottomFreeLayer(exclude: ReadonlySet<Viewable>): number {
    let min = Infinity
    for (const viewable of allViewables) {
        if (!exclude.has(viewable) && viewable.layer < min) min = viewable.layer
    }
    return Number.isFinite(min) ? layerBelow(min) : 0
}

/**
 * Every object drawn as part of a parent: its children, their children, and so on, through
 * groups as well as objects.
 */
export function viewablesIn(parent: { _children: readonly unknown[] }): Viewable[] {
    const found: Viewable[] = []
    const visit = (node: { _children?: readonly unknown[] }) => {
        for (const child of node._children ?? []) {
            if (allViewables.has(child as Viewable)) found.push(child as Viewable)
            visit(child as { _children?: readonly unknown[] })
        }
    }
    visit(parent)
    return found
}

/** The objects whose layers make up `target`: the object itself, or everything in a group. */
function layerMembers(target: Layered): Viewable[] {
    return isGroup(target) ? viewablesIn(target as Group) : [target as Viewable]
}

/** The lowest and highest layers among `objects`, or undefined if there are none. */
export function layerRange(objects: readonly Viewable[]): [number, number] | undefined {
    if (objects.length === 0) return undefined
    let min = Infinity
    let max = -Infinity
    for (const { layer } of objects) {
        if (layer < min) min = layer
        if (layer > max) max = layer
    }
    return [min, max]
}

/** The lowest and highest layers of an object or group. An empty group is on layer 0. */
function rangeOf(target: Layered): [number, number] {
    return layerRange(layerMembers(target)) ?? [0, 0]
}

/** Moves every object in `objects` up (or down, if negative) the same number of layers. */
export function shiftLayers(objects: readonly Viewable[], by: number) {
    if (by === 0 || !Number.isFinite(by)) return
    for (const viewable of objects) viewable.layer += by
}

// The layer methods, for one object or everything in a group (`subject`) moved as one block:
// the gaps between their layers stay the same, so they keep their order among themselves.

export function sendLayersToFront(subject: readonly Viewable[]) {
    const range = layerRange(subject)
    if (range) shiftLayers(subject, getTopFreeLayer(new Set(subject)) - range[0])
}

export function sendLayersToBack(subject: readonly Viewable[]) {
    const range = layerRange(subject)
    if (range) shiftLayers(subject, getBottomFreeLayer(new Set(subject)) - range[1])
}

export function sendLayersAbove(subject: readonly Viewable[], other: Layered) {
    const range = layerRange(subject)
    if (range) shiftLayers(subject, layerAbove(rangeOf(other)[1]) - range[0])
}

export function sendLayersBelow(subject: readonly Viewable[], other: Layered) {
    const range = layerRange(subject)
    if (range) shiftLayers(subject, layerBelow(rangeOf(other)[0]) - range[1])
}

export function sendLayersBetween(subject: readonly Viewable[], back: Layered, front: Layered) {
    const range = layerRange(subject)
    if (!range) return
    let backRange = rangeOf(back)
    let frontRange = rangeOf(front)
    // Whichever starts lower goes behind
    if (frontRange[0] < backRange[0]) {
        [back, front] = [front, back];
        [backRange, frontRange] = [frontRange, backRange]
    }

    // The subject's bottom layer has to go above `low`, and below `high` for its top to fit too
    const span = range[1] - range[0]
    const low = backRange[1]
    let high = frontRange[0] - span
    if (high <= low) {
        // No room (e.g. both on the same layer): move front, and everything else in front of
        // back, up until there's a layer free on each side of the subject
        const by = low + span + 2 - frontRange[0]
        const moving = new Set(layerMembers(front))
        const staying = new Set(subject)
        for (const viewable of allViewables) {
            if (!staying.has(viewable) && (moving.has(viewable) || viewable.layer > low)) viewable.layer += by
        }
        high = low + 2
    }

    // Halfway, or the nearest whole layer to halfway if one fits
    const middle = (low + high) / 2
    const whole = Math.round(middle)
    shiftLayers(subject, (whole > low && whole < high ? whole : middle) - range[0])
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

        /** True between creation and the first frame, while _queueShow keeps the Phaser object hidden. */
        _queueShowWaiting: boolean = false

        // From Parentable, on the objects that compose it (lines don't). A parent's alpha and
        // visibility apply on top of its children's own.
        declare _parent?: { _drawnAlpha(): number, _drawnVisible(): boolean }
        declare _propagate?: () => void
        declare _isDestroyed?: boolean

        constructor(...args: any[]) {
            super()
            // A group's layer is worked out from the objects in it, so it isn't one of the objects
            // the layer methods sort among (and moving its objects would otherwise move them twice)
            if (!isGroup(this)) allViewables.add(this)
        }

        _initViewable(props?: ViewableProps) {
            if (props?.alpha != undefined) this.alpha = props.alpha
            if (props?.layer != undefined) this.layer = props.layer
            if (props?.visible != undefined) this.visible = props.visible
        }
        
        _queueShow() {
            // Visible objects may flicker on create without this delay
            if (!this._refObj) return

            this._queueShowWaiting = true
            this._updateRefVisible()
            new Promise(resolve => setTimeout(resolve, 0)).then(() => {
                this._queueShowWaiting = false
                // Shown or not by whatever visible (and any parent's) says by now
                if (!this._isDestroyed) this._updateRefVisible()
            })
        }

        /**
         * Transparency, decimal value that ranges from 0.0 (transparent) to 1.0 (opaque). Fully transparent objects still respond to the mouse.
         *
         * This is the object's own alpha. With a parent, it's drawn at its own alpha times its
         * parent's, so fading a parent fades its children too, without changing their alpha.
         */
        get alpha(): number {
            return this._alpha
        }
        set alpha(alpha: number) {
            this._alpha = alpha
            this._updateRefAlpha()
            this._propagate?.()
        }

        /** The alpha this object is drawn at: its own, times its parent's (and theirs, and so on). */
        _drawnAlpha(): number {
            return this._alpha * (this._parent?._drawnAlpha() ?? 1)
        }

        /** Whether this object is drawn: it's visible, and so are its parent, its parent's parent, etc. */
        _drawnVisible(): boolean {
            return this._visible && (this._parent?._drawnVisible() ?? true)
        }

        _updateRefAlpha() {
            if (this._refObj) this._refObj.setAlpha(this._drawnAlpha())
        }

        /**
         * Shows or hides the Phaser object. Mouse input follows it (see core.ts's
         * _installInputCandidate), so a hidden parent's children don't respond to the mouse either.
         */
        _updateRefVisible() {
            if (this._refObj) this._refObj.setVisible(!this._queueShowWaiting && this._drawnVisible())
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

        /**
         * Whether this object is currently visible. Hidden objects don't respond to the mouse.
         *
         * This is the object's own setting. Hiding a parent hides its children too, without
         * changing their visible: they show again when the parent does.
         */
        get visible(): boolean {
            return this._visible
        }
        set visible(visible: boolean) {
            this._visible = visible
            this._updateRefVisible()
            this._propagate?.()
        }

        /** Show this object. Same as setting `visible = true`. */
        show() {
            this.visible = true
        }

        /** Hide this object. Same as setting `visible = false`. */
        hide() {
            this.visible = false
        }

        /** Send this object to the layer above the current top layer, placing it in front of all other objects. */
        sendToFront() {
            sendLayersToFront([this])
        }
        /** Send this object to the layer below the current bottom layer, placing it behind all other objects. */
        sendToBack() {
            sendLayersToBack([this])
        }
        /**
         * Send this object to the layer above another object, placing this object in front of `other`.
         * Layer will be rounded up to the nearest integer, e.g. if `other.layer` is 2.3, using
         * `this.sendToLayerAbove(other)` will place this object on layer 3.
         *
         * `other` can be a group, to place this object in front of everything in it.
         */
        sendToLayerAbove(other: Layered) {
            sendLayersAbove([this], other)
        }
        /**
         * Send this object to the layer below another object, placing this object behind `other`.
         * Layer will be rounded down to the nearest integer, e.g. if `other.layer` is 2.7, using
         * `this.sendToLayerBelow(other)` will place this object on layer 2.
         *
         * `other` can be a group, to place this object behind everything in it.
         */
        sendToLayerBelow(other: Layered) {
            sendLayersBelow([this], other)
        }
        /**
         * Send this object to a layer between two other objects. `back` is the object that will
         * show behind this one, `front` is the object that will show in front. The layer this object
         * ends up on is halfway between the two, rounded to a whole number if one fits between them.
         * e.g. if `back.layer` is 0 and `front.layer` is 10, this object will be placed on layer 5;
         * if they're on 2 and 3, it goes on 2.5.
         *
         * If `back` and `front` are on the same layer, there's no room between them, so `front`
         * moves up two layers, along with everything in front of it, and this object goes on the
         * layer in between: with both on layer 4, `back` stays on 4, this object goes on 5 and
         * `front` on 6.
         *
         * **NOTE:** The difference between `back` and `front` only matters when they're both on the same
         * layer. Otherwise, the layers are detected and assigned for you. i.e. when `back` and `front`
         * are on different layers, both of these lines will do the same thing:
         *
         * ```js
         * sprite.sendToLayerBetween(rectangle, circle)
         * sprite.sendToLayerBetween(circle, rectangle)
         * ```
         *
         * Either one can be a group, to place this object in front of or behind everything in it.
         */
        sendToLayerBetween(back: Layered, front: Layered) {
            sendLayersBetween([this], back, front)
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