import type { HitAreaShape, ShapeProps } from "./mixins/index"
import { resizeReactors, scene } from "./core"
import Phaser from 'phaser'
import Shape from "./Shape"

function getPhaserColor(colorString: string) {
    return Phaser.Display.Color.HexStringToColor(colorString).color
}


type CircleProps = ShapeProps & {
    /**
     * Distance in pixels from the center of the circle to the edge.
     * @default 64
     */
    radius?: number
}

/**
 * Circle class
 */
export default class Circle extends Shape {
    readonly _circle: Phaser.GameObjects.Arc
    _radius: number

    // What should happen when supplying contradictory size/place properties?
    // Just pick one to overwrite and push a warning to the output panel?
    constructor(props?: CircleProps) {
        super()
        
        const circle = scene.add.circle() // Phaser circle
        this._circle = circle
        this._refObj = circle

        // TODO: Look into what happens when radius is set to 0
        this._radius = props?.radius ?? 64
        this.radius = this._radius

        // Set mixin props
        this._initMixins(props)

        // Circles may flicker on creation without this delay
        this._queueShow()
        
        resizeReactors.push(this)
    }

    /** Distance in pixels from the center of the circle to the edge. */
    get radius() {
        return this._radius
    }
    set radius(radius: number) {
        this._radius = radius
        this._redraw()
    }

    /**
     * Horizontal size in pixels: the circle's diameter. Setting this changes height
     * to match, and radius to width/2.
     */
    get width(): number {
        return this._radius * 2 * this._scale
    }
    set width(width: number) {
        this.radius = this._unscaled(width) / 2
    }

    /**
     * Vertical size in pixels: the circle's diameter. Setting this changes width
     * to match, and radius to height/2.
     */
    get height(): number {
        return this.width
    }
    set height(height: number) {
        this.width = height
    }

    /** Alignable override: a circle's bounding box doesn't change as it rotates. */
    _boundsRadians(): number {
        return 0
    }

    /** Collidable override: circles touch as circles unless their hitArea is set otherwise. */
    _defaultHitArea(): HitAreaShape {
        return 'circle'
    }

    /**
     * Shape override, uses setRadius to consistently resize geometry. Mouse input follows the
     * circle by itself: it tests the 'circle' hitArea (see Interactable._hitTest).
     */
    _redraw() {
        this._circle.setRadius(this._radius * this._scale)
    }
}