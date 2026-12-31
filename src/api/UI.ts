import { ScreenSpaced, _drawOnUiCamera, type PositionableScreenSpace } from "./mixins"
import type { AnchorPoint } from "./mixins/Alignable"
import type { Vector2, Vector2Like } from "@api/Vector2"
import Group from "./Group"
import Sprite from "./Sprite"
import Label from "./Label"
import Circle from "./Circle"
import Rectangle from "./Rectangle"
import Line from "./Line"

// The UI versions of the world object classes, reached by user scripts as UI.Sprite, UI.Label, etc.
// Each is its world class with ScreenSpaced layered on: same props, same members, but positioned
// and sized in screen pixels, and drawn by the UI camera (see core.ts's create()) so the camera's
// position and zoom never affect them. The exported names are what the declaration generator
// keys them by (scripts/api-codegen/sources.ts); apiLib.ts declares them inside `namespace UI`.

/**
 * A Sprite that stays on the screen: its position and size are in screen pixels, and moving or
 * zooming the camera doesn't affect it. Created in the center of the screen at its image's own
 * size. Always shows in front of world objects.
 *
 * @default width the image's width (`32` with no src)
 * @default height the image's height (`32` with no src)
 */
export class UISprite extends ScreenSpaced(Sprite) {}

/**
 * A Label that stays on the screen: its position and size are in screen pixels, and moving or
 * zooming the camera doesn't affect it. Created in the center of the screen. Always shows in
 * front of world objects.
 */
export class UILabel extends ScreenSpaced(Label) {}

/**
 * A Circle that stays on the screen: its position and size are in screen pixels, and moving or
 * zooming the camera doesn't affect it. Created in the center of the screen. Always shows in
 * front of world objects.
 */
export class UICircle extends ScreenSpaced(Circle) {}

/**
 * A Rectangle that stays on the screen: its position and size are in screen pixels, and moving
 * or zooming the camera doesn't affect it. Created in the center of the screen. Always shows in
 * front of world objects.
 */
export class UIRectangle extends ScreenSpaced(Rectangle) {}

/**
 * A Line that stays on the screen: its end points are in screen pixels, and moving or zooming
 * the camera doesn't affect it. Always shows in front of world objects.
 */
export class UILine extends Line {
    constructor(...args: ConstructorParameters<typeof Line>) {
        super(...args)
        _drawOnUiCamera(this._refObj)
    }

    /** Position of end point A on the screen, in pixels from its center. */
    get pointA(): Vector2 {
        return super.pointA
    }
    set pointA(pointA: Vector2Like) {
        super.pointA = pointA
    }

    /** Position of end point B on the screen, in pixels from its center. */
    get pointB(): Vector2 {
        return super.pointB
    }
    set pointB(pointB: Vector2Like) {
        super.pointB = pointB
    }
}

/**
 * A Group of UI objects: its position is in screen pixels, and moving or zooming the camera
 * doesn't affect it. Everything in it has to be a UI object too.
 */
export class UIGroup extends Group {
    get _ui(): boolean {
        return true
    }

    /** Horizontal position on the screen, in pixels from its center. The camera doesn't affect it. */
    get x(): number {
        return super.x
    }
    set x(x: number) {
        super.x = x
    }

    /** Vertical position on the screen, in pixels from its center. The camera doesn't affect it. */
    get y(): number {
        return super.y
    }
    set y(y: number) {
        super.y = y
    }

    /** Position on the screen, in pixels from its center. The camera doesn't affect it. */
    get position(): Vector2 {
        return super.position
    }
    set position(position: Vector2Like) {
        super.position = position
    }

    /** Always true. A UI group is always on the screen, so pinning does nothing. */
    get pinned(): boolean {
        return true
    }
    set pinned(pinned: boolean) {}

    /** Does nothing. A UI group is already on the screen. */
    pin() {}

    /** Does nothing. A UI group is already on the screen. */
    unpin() {}

    // Also keeps a `pinned: true` prop from pinning anything during construction
    _pinPosition() {}
    _pinScale() {}

    /** The group's position on the screen: the same as its own x, y and position. */
    get screenSpace(): PositionableScreenSpace {
        const group = this
        return {
            get x(): number { return group.x },
            set x(x: number) { group.x = x },
            get y(): number { return group.y },
            set y(y: number) { group.y = y },
            get position(): Vector2 { return group.position },
            set position(position: Vector2Like) { group.position = position },
        }
    }

    /**
     * Same as goTo: a UI group's position is already relative to the screen.
     * @param x New horizontal position, in pixels from the center of the screen.
     * @param y New vertical position, in pixels from the center of the screen.
     */
    goToScreen(x: number, y: number): void
    /**
     * Same as goTo: a UI group's position is already relative to the screen.
     * @param other New position on the screen.
     * @param anchor The point on the box around the group to put there, e.g. 'topLeft'.
     */
    goToScreen(other: Vector2Like, anchor?: AnchorPoint): void
    goToScreen(xOrOther: number | Vector2Like, yOrAnchor?: number | AnchorPoint) {
        this.goTo(xOrOther as any, yOrAnchor as any)
    }
}

/** UI objects: positioned and sized in screen pixels, unaffected by the camera. */
export const UI = {
    Sprite: UISprite,
    Label: UILabel,
    Circle: UICircle,
    Rectangle: UIRectangle,
    Line: UILine,
    Group: UIGroup,
}
