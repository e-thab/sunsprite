import { Alignable, Collidable, Destructible, Fillable, Interactable, Orientable, Outlinable, Parentable, Positionable, Rotatable, Sizable, Timeable, Viewable, type ShapeProps } from "./mixins";

export default abstract class Shape extends
    Collidable(
    Fillable(
    Outlinable(
    Viewable(
    Interactable(
    Orientable(
    Alignable(
    Rotatable(
    Sizable(
    Positionable(
    Destructible(
    Parentable(
    Timeable(class {
        constructor() {

        }
    }))))))))))))) {
    
    constructor() {
        super()
    }

    /** Horizontal size in pixels. */
    get width(): number {
        return this._width * this.scale
    }
    set width(width: number) {
        this._width = this._unscaled(width)
        this._redraw()
    }

    /** Vertical size in pixels. */
    get height(): number {
        return this._height * this.scale
    }
    set height(height: number) {
        this._height = this._unscaled(height)
        this._redraw()
    }

    /** Sizable override: a shape draws its scale by resizing its geometry. */
    _applyScale() {
        this._redraw()
    }

    /** Get a size dimension as it would be without scale (its own and any parent's) applied. */
    _unscaled(size: number): number {
        const scale = this.scale
        return scale === 0 ? size : size / scale
    }

    /**
     * Resizes the Phaser object's geometry to the shape's on-screen width and height.
     * Implement this to adjust sizing behavior from Sizable's direct property-setting.
     */ 
    abstract _redraw(): void

    _initMixins(props?: ShapeProps) {
        this._initPositionable(props)
        this._initSizable(props)
        this._initAlignable(props)
        this._initInteractable(props)
        this._initViewable(props)
        this._initRotatable(props)
        this._initFillable(props)
        this._initOutlinable(props)
        this._initCollidable(props)
        // Last: the other props place this object relative to its parent, see Parentable
        this._initParentable(props)
    }
}