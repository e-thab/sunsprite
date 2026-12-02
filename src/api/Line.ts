// Calculate distance from a line only on the axis perpendicular to it.
// i.e. for a vertical line, distanceTo(line) returns only the distance on x

import { _clearPropUpdater, _registerPropUpdater, resizeReactors, camera, _getNextObjectId, scene } from "@api/core"
import { Destructible, Rotatable, Timeable, Viewable, type RotatableProps, type ViewableProps } from "./mixins"
import { Vector2, type Vector2Like } from "@api/Vector2"
import Phaser from "phaser"

type LineProps = RotatableProps & ViewableProps & {
    /** Position of end point A. */
    pointA?: Vector2Like
    /** Position of end point B. */
    pointB?: Vector2Like
    /** The color of the line. */
    color?: string
    /** The thickness of the line. (Default = 2) */
    thickness?: number // weight?
}

/**
 * Vector2.from for an end point, with a pointer to bindPointA/bindPointB when a JS
 * script passes a function, the way these setters used to accept one.
 */
function toEndPoint(point: Vector2Like, name: 'pointA' | 'pointB'): Vector2 {
    if (typeof point === 'function') {
        const bind = name === 'pointA' ? 'bindPointA' : 'bindPointB'
        throw new TypeError(`Line ${name} can't be a function. To keep it updated every frame, use line.${bind}(() => ...)`)
    }
    return Vector2.from(point)
}

export default class Line extends 
    Rotatable(
    Viewable(
    Destructible(
    Timeable(class {
        constructor() {}
    })))) {

    readonly _line: Phaser.GameObjects.Line

    _pointA: Vector2
    _pointB: Vector2
    _color: string = '#fff'
    _thickness: number = 2 // Line thickness 1 seems to visually reduce the alpha, look into this
    _id: string = _getNextObjectId()
    // _updatingPointA: boolean = false
    // _updatingPointB: boolean = false

    constructor(props?: LineProps) {
        super()

        const line = scene.add.line(0, 0, 0, 0, 0, 0, this._colorNum)
        this._refObj = line
        this._line = line

        // this.initRotatable(props) -- how will this work?
        this._initViewable(props)
        // this.alpha = 10

        this._pointA = Vector2.ZERO
        this._pointB = new Vector2(100, 100)

        if (props?.pointA) this.pointA = props.pointA
        if (props?.pointB) this.pointB = props.pointB
        if (props?.color) this.color = props.color

        this.thickness = props?.thickness ?? 2

        this._updatePoints()
        resizeReactors.push(this)

        // Should probably push to a list of lines in core like positionables do,
        // end points don't update when screen size changes / camera moves etc.

        // this.queueShow()
    }
    
    /** Position of end point A. Directly setting it stops bindPointA(). */
    get pointA(): Vector2 {
        return this._pointA
    }
    set pointA(pointA: Vector2Like) {
        _clearPropUpdater(this._id + 'pointA')
        this._pointA = toEndPoint(pointA, 'pointA')
        this._updatePoints()
    }
    
    /** Position of end point B. Directly setting it stops bindPointB(). */
    get pointB(): Vector2 {
        return this._pointB
    }
    set pointB(pointB: Vector2Like) {
        _clearPropUpdater(this._id + 'pointB')
        this._pointB = toEndPoint(pointB, 'pointB')
        this._updatePoints()
    }

    /**
     * Automatically updates end point A each frame. `func` runs once per frame, and the
     * point moves to whatever position it returns. Directly setting `pointA`, or calling
     * `setPoints`, stops it.
     *
     * ```js
     * const leash = new Line().bindPointA(() => player.position)
     * ```
     */
    bindPointA(func: () => Vector2Like): this {
        // Updater IDs are the object's unique ID plus the property name
        const update = () => {
            this._pointA = Vector2.from(func())
            this._updatePoints()
        }
        _registerPropUpdater(this._id + 'pointA', update)
        update()
        return this
    }

    /**
     * Automatically updates end point B each frame. `func` runs once per frame, and the
     * point moves to whatever position it returns. Directly setting `pointB`, or calling
     * `setPoints`, stops it.
     *
     * ```js
     * const leash = new Line().bindPointB(() => player.position)
     * ```
     */
    bindPointB(func: () => Vector2Like): this {
        const update = () => {
            this._pointB = Vector2.from(func())
            this._updatePoints()
        }
        _registerPropUpdater(this._id + 'pointB', update)
        update()
        return this
    }

    get _colorNum(): number {
        return Phaser.Display.Color.HexStringToColor(this._color).color
    }

    /** The color of the line. */
    get color(): string {
        return this._color
    }
    set color(color: string) {
        this._color = color
        this._line.setStrokeStyle(this.thickness, this._colorNum, this.alpha)
    }

    /** The thickness of the line. */
    get thickness(): number {
        return this._thickness
    }
    set thickness(thickness: number) {
        this._thickness = thickness
        // this._line.setStrokeStyle(thickness, this._colorNum, this.alpha)
        this._line.setLineWidth(thickness)
    }

    /** The distance between point A and point B. */
    get length(): number {
        return Math.sqrt(
            (this.pointA.x - this.pointB.x) ** 2
            + (this.pointA.y - this.pointB.y) ** 2
        )
    }

    /** Set both endpoints of the line at once. Stops bindPointA() and bindPointB(). */
    setPoints(pointA: Vector2Like, pointB: Vector2Like) {
        _clearPropUpdater(this._id + 'pointA')
        _clearPropUpdater(this._id + 'pointB')
        this._pointA = toEndPoint(pointA, 'pointA')
        this._pointB = toEndPoint(pointB, 'pointB')
        this._updatePoints()
    }

    _updatePoints() {
        this._line.setTo(
            this.pointA.x + camera.width / 2 * camera.zoom,
            -this.pointA.y + camera.height / 2 * camera.zoom,
            this.pointB.x + camera.width / 2 * camera.zoom,
            -this.pointB.y + camera.height / 2 * camera.zoom
        )
    }

    _onResize() {
        this._updatePoints()
    }

    /**
     * Remove this object from the game. Does not automatically destroy any variables
     * it might be assigned to or remove it from any arrays it might belong to. You'll
     * have to do that yourself.
     * 
     * If you need to destroy a variable, set it to null. e.g.
     * let variable = new Sprite()
     * // later, when ready to destroy:
     * variable = null
     * 
     * [See the docs page on removing an object from an array.]()
     */
    destroy() {
        // Stop bound end points from updating a destroyed line
        _clearPropUpdater(this._id + 'pointA')
        _clearPropUpdater(this._id + 'pointB')
        super.destroy()
    }
}