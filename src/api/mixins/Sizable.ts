import type { ReferenceObject } from "@api/types"
import type { Class } from "@mixins/shared"
import { camera, pinReactors } from "@api/core"

export type SizableProps = {
    /** Horizontal size in pixels. */
    width?: number
    /** Vertical size in pixels. */
    height?: number
    /** Factor to multiply size by. Setting scale to 2 will double its size; 0.5 will halve it. */
    scale?: number // - still needs testing
    /** Keeps this object the same size on the screen as the camera zooms. */
    pinned?: boolean
}

/**
 * A trait for objects with a width, height and scale.
 *
 * Scale is a transform that passes down to children (see Parentable): an object is drawn at its
 * own scale times the one it inherits, which is its parent's scale, times a zoom factor while
 * it's pinned. `scale` reads and writes the combined value, like x and rotation do; `_scale`
 * holds the object's own part. Width and height don't pass down, so resizing a parent (a
 * button's background, say) never stretches its children. fitTo() is the exception: it resizes
 * the children too, by the same factor (see Alignable._resizeChildrenBy).
 *
 * Objects drawn by Phaser's own scale (Sprite, Label) keep how far width/height stretched them
 * in _stretchX/_stretchY, apart from scale, so setting scale no longer flattens a stretched
 * sprite. Shapes keep their unscaled size in _width/_height (or a radius) instead, and
 * override _applyScale to redraw.
 */
export function Sizable<Base extends Class>(base: Base) {
    return class Sizable extends base {
        _refObj?: ReferenceObject
        _width: number = 0
        _height: number = 0
        /** This object's own scale, apart from what it inherits. */
        _scale: number = 1
        /** Phaser scale from width/height, apart from scale. Only for objects drawn by Phaser's scale. */
        _stretchX: number = 1
        _stretchY: number = 1
        /** The scale this object was last drawn with on top of its own: see _parentScale(). */
        _inheritedScale: number = 1
        // scaleX / scaleY ?
        _scalePinned: boolean = false
        /** Camera zoom when this object was pinned. */
        _pinnedZoom: number = 1
        /** How much bigger than its own scale a pinned object is drawn, to stay the same size on the screen. */
        _pinScaleFactor: number = 1
        /** Registered with core while pinned; Camera runs it after moving or zooming. */
        _syncPinnedScale = () => {
            const zoom = camera.zoom
            if (zoom === 0) return
            const factor = this._pinnedZoom / zoom
            if (factor === this._pinScaleFactor) return
            this._pinScaleFactor = factor
            // Through the inherited scale, so a pinned parent's children grow and shrink with it
            this._updateInheritedScale()
        }

        // From Parentable, on the objects that compose it
        declare _parent?: { _worldScale(): number }
        declare _propagate?: () => void

        constructor(...args: any[]) {
            // What happens when both width//height and scale are provided?
            super()
        }

        _initSizable(props?: SizableProps) {
            // Can't null-ish coalesce bc sprites set their own default width/height
            if ((props?.width !== undefined && props?.scale !== undefined) || (props?.height !== undefined && props?.scale !== undefined)) {
                // Handle conflict between width/scale
            } else {
                if (props?.width !== undefined) this.width = props.width
                if (props?.height !== undefined) this.height = props.height
                if (props?.scale !== undefined) this.scale = props.scale
            }
            // if (props?.width !== undefined) this.width = props.width
            // if (props?.height !== undefined) this.height = props.height
            // this.scale = props?.scale ?? 1 // Can't add this until potential conflict is handled
            if (props?.pinned) this._pinScale()
        }

        /** Horizontal size in pixels. */
        get width(): number {
            if (this._refObj) return this._refObj.displayWidth
            return this._width
        }
        set width(width: number) {
            this._width = width
            if (!this._refObj) return
            // Phaser works out the scale that gives this width; the part that isn't scale is stretch
            this._refObj.displayWidth = width
            this._stretchX = this._refObj.scaleX / (this.scale || 1)
            this._applyScale()
        }

        /** Vertical size in pixels. */
        get height(): number {
            if (this._refObj) return this._refObj.displayHeight
            return this._height
        }
        set height(height: number) {
            this._height = height
            if (!this._refObj) return
            this._refObj.displayHeight = height
            this._stretchY = this._refObj.scaleY / (this.scale || 1)
            this._applyScale()
        }

        /**
         * Factor to multiply size by. Setting scale to 2 will double its size; 0.5 will halve it.
         *
         * A parent's scale passes down: its children's sizes and their distances from it are
         * multiplied by it too. This is the scale the object is drawn at, its parent's included;
         * `local.scale` is its scale relative to its parent.
         */
        get scale(): number {
            return this._scale * this._inheritedScale
        }
        set scale(scale: number) {
            this._setWorldScale(scale)
            this._applyScale()
            this._propagate?.()
        }

        /** Factor to multiply width by. Setting scaleX to 2 will double its width; 0.5 will halve it. */

        /** Factor to multiply height by. Setting scaleY to 2 will double its height; 0.5 will halve it. */

        /**
         * Whether this object stays the same size on the screen as the camera zooms, like a UI
         * element. Resizing a pinned object keeps it pinned at its new size. Setting this is the
         * same as calling pin() or unpin().
         */
        get pinned(): boolean {
            return this._scalePinned
        }
        set pinned(pinned: boolean) {
            if (pinned) this.pin()
            else this.unpin()
        }

        /** Keep this object the same size on the screen, whatever its size is right now, as the camera zooms. */
        pin() {
            this._pinScale()
        }

        /** Stop keeping this object the same size on the screen. It keeps its current size in the world. */
        unpin() {
            this._unpinScale()
        }

        _pinScale() {
            if (this._scalePinned) return
            this._pinnedZoom = camera.zoom
            this._pinScaleFactor = 1
            this._scalePinned = true
            pinReactors.add(this._syncPinnedScale)
        }

        _unpinScale() {
            if (!this._scalePinned) return
            // Keep the size it's shown at now, as its own scale
            const scale = this.scale
            this._scalePinned = false
            this._pinScaleFactor = 1
            pinReactors.delete(this._syncPinnedScale)
            this._setWorldScale(scale)
            this._updateInheritedScale()
        }

        /**
         * The scale this object is drawn with on top of its own: its parent's scale, times the
         * zoom factor that keeps it the same size on the screen while it's pinned.
         */
        _parentScale(): number {
            const pinFactor = this._scalePinned ? this._pinScaleFactor : 1
            return (this._parent?._worldScale() ?? 1) * pinFactor
        }

        /** Parentable's hook: the scale this object's children inherit. */
        _worldScale(): number {
            return this.scale
        }

        /**
         * Stores a new overall scale as this object's own part of it, without drawing it.
         * Inheriting a scale of 0 leaves nothing to divide by, so the value is kept as it is.
         */
        _setWorldScale(scale: number) {
            const inherited = this._parentScale()
            this._scale = inherited === 0 ? scale : scale / inherited
        }

        /** Parentable's hook for local.scale: relative to the parent, or overall without one. */
        _localScale(): number {
            return this._parent ? this._scale : this.scale
        }

        _setLocalScale(scale: number) {
            if (this._parent) {
                this._scale = scale
                this._applyScale()
                this._propagate?.()
            } else {
                this.scale = scale
            }
        }

        /** Picks up a changed parent scale or pin zoom, redraws, and passes it on to the children. */
        _updateInheritedScale() {
            this._inheritedScale = this._parentScale()
            this._applyScale()
            this._propagate?.()
        }

        /**
         * Draws this object at its current scale. Doesn't pass anything on to the children;
         * whoever changed the scale does that. Shape overrides this to redraw its geometry.
         */
        _applyScale() {
            const scale = this.scale
            if (this._refObj) this._refObj.setScale(this._stretchX * scale, this._stretchY * scale)
        }
    }
}
