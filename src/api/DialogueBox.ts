import type { GameObjectProps } from "./mixins"
import type { TextValue } from "@api/types"
import { scene, resizeReactors, _getNextObjectId, _registerPropUpdater, _clearPropUpdater } from "@api/core"
import { deg2rad } from "@api/utility"
import GameObject from "@api/GameObject"
import Phaser from "phaser"
import Rectangle from "./Rectangle"
import Label from "./Label"

type DialogueBoxProps = GameObjectProps & {
    /** Text content of the label box. An array puts each item on its own line. */
    text?: TextValue | TextValue[]
    /** Font size. */
    size?: number
    /** Font family. */
    font?: string
    /** Fill color. */
    color?: string
    /**
     * Which side of the label stays in place when its text, size, or font changes:
     * 'left', 'center', or 'right'. Lines of multi-line text line up on that side too.
     * @default `'center'`
     */
    alignH?: 'left' | 'center' | 'right'
    /**
     * Which edge of the label stays in place when its text, size, or font changes:
     * 'top', 'center', or 'bottom'.
     * @default `'center'`
     */
    alignV?: 'top' | 'center' | 'bottom'
}

// /** Factor applied to width to reach each horizontal alignment from the label's center. */
// const ALIGN_X_OFFSETS = { left: -1/2, center: 0, right: 1/2 } as const
// /** Factor applied to height to reach each vertical alignment from the label's center. */
// const ALIGN_Y_OFFSETS = { top: 1/2, center: 0, bottom: -1/2 } as const

// /** Font size text is measured at for fitting: large enough that pixel rounding barely matters. */
// const MEASURE_SIZE = 100

// let _measuringContext: CanvasRenderingContext2D | undefined
// /** A canvas context of its own for measuring text, so measuring never touches a label's texture. */
// function measuringContext(): CanvasRenderingContext2D {
//     return _measuringContext ??= document.createElement('canvas').getContext('2d')!
// }

// /**
//  * Converts one TextValue to the string it shows as, and throws on anything else.
//  * Objects aren't converted on purpose: their toString() is rarely what a beginner
//  * meant to show ("[object Object]", or a function's source code), and making the
//  * conversion explicit (`${position}`) keeps what's on screen predictable.
//  */
// function textValueToString(value: unknown): string {
//     if (typeof value === 'string') return value
//     if (typeof value === 'number' || typeof value === 'boolean' || value === null || value === undefined) return String(value)
//     throw new TypeError(`Label text can't be ${describeValue(value)}. Use a string, number, or boolean, or an array of them.`)
// }

// /** "a function", "an array", "a Vector2", "an object", ... for error messages. */
// function describeValue(value: unknown): string {
//     if (typeof value === 'function') return 'a function'
//     if (Array.isArray(value)) return 'an array inside an array'
//     if (typeof value === 'object') {
//         const name = (value as object).constructor?.name
//         return name && name !== 'Object' ? `a ${name}` : 'an object'
//     }
//     const first = (typeof value)[0]
//     const article = first && 'aeiou'.includes(first.toLowerCase()) ? 'an' : 'a'
//     return `${article} ${typeof value}`
// }

export default class DialogueBox extends GameObject {
    // readonly _label: Phaser.GameObjects.Text

    rect: Rectangle
    label: Label
    _padding: number = 8 // padding b/w text and rect edges
    _scrollSpeed: number = 5 // how fast chars appear
    // _font: string // passthru prop to this.label.font
    
    _id: string = _getNextObjectId()

    // _fontSize: number
    // _fontColor: string
    // _alignH: 'left' | 'center' | 'right' = 'center'
    // _alignV: 'top' | 'center' | 'bottom' = 'center'

    constructor(props?: DialogueBoxProps) {
        super()

        this.rect = new Rectangle()

        // const text = scene.add.text(0, 0, '...') // Phaser Text object
        // this._refObj = text // Reference to Phaser object used in mixins
        this.label = new Label() // Reference to Phaser object used within this class (for readability)

        // this._label.setOrigin(0.5)
        // this._label.setVertexRoundMode('safe')

        this.text = props?.text ?? '...'

        // this._size = props?.size ?? 32
        // this.size = this._size

        // this._font = props?.font ?? 'sans-serif'
        this.font = props?.font ?? 'sans-serif'

        // this._color = props?.color ?? '#fff'
        // this.color = this._color

        // this.alignH = props?.alignH ?? 'center'
        // this.alignV = props?.alignV ?? 'center'

        // Set mixin props
        this._initMixins(props)

        // Label may flicker on creation without this delay..?
        //this.queueShow()

        resizeReactors.push(this)
    }

    /** Text content of the label. An array puts each item on its own line. */
    get text(): string {
        return this.label.text
    }
    set text(text: TextValue | TextValue[]) {
        // const propId = this._id + 'text'
        // if (typeof text === 'function') {
        //     _registerPropUpdater(propId, () => this._updateText(text()))
        //     this._updateText(text())
        // } else {
        //     _clearPropUpdater(propId)
        //     this._updateText(text)
        // }
        _clearPropUpdater(this._getId())
        // this._updateText(text)
    }

    // // Have size support CSS strings like Phaser.Text.setFontSize, but test first
    // /** Font size. */
    // get size(): number {
    //     return this._size
    // }
    // set size(size: number) {
    //     this._size = size
    //     this._holdAlignedPoint(() => this._label.setFontSize(size))
    // }

    // passthru prop to this.label.font
    /** Font family. */
    get font(): string {
        return this.label.font
    }
    set font(font: string) {
        this.label.font = font
    }

    // /** Fill color. */
    // get color(): string {
    //     return this._color
    // }
    // set color(color: string) {
    //     this._label.setColor(color)
    //     this._color = color
    // }

    // /**
    //  * Which side of the label stays in place when its text, size, or font changes:
    //  * 'left', 'center', or 'right'. Lines of multi-line text line up on that side too.
    //  *
    //  * This doesn't move the label; place it by the same side to start with, e.g.
    //  *
    //  * ```js
    //  * score.alignH = 'left'
    //  * score.left = Screen.left + 20
    //  * ```
    //  * @default `'center'`
    //  */
    // get alignH(): 'left' | 'center' | 'right' {
    //     return this._alignH
    // }
    // set alignH(alignH: 'left' | 'center' | 'right') {
    //     if (!(alignH in ALIGN_X_OFFSETS)) throw new Error(`Bad alignH: ${alignH} (use 'left', 'center', or 'right')`)
    //     this._alignH = alignH
    //     // Only rearranges lines within the text's current width, so its size doesn't change
    //     this._label.setAlign(alignH)
    // }

    // /**
    //  * Which edge of the label stays in place when its text, size, or font changes:
    //  * 'top', 'center', or 'bottom'.
    //  *
    //  * This doesn't move the label; place it by the same edge to start with, e.g.
    //  *
    //  * ```js
    //  * log.alignV = 'top'
    //  * log.top = Screen.top - 20
    //  * ```
    //  * @default `'center'`
    //  */
    // get alignV(): 'top' | 'center' | 'bottom' {
    //     return this._alignV
    // }
    // set alignV(alignV: 'top' | 'center' | 'bottom') {
    //     if (!(alignV in ALIGN_Y_OFFSETS)) throw new Error(`Bad alignV: ${alignV} (use 'top', 'center', or 'bottom')`)
    //     this._alignV = alignV
    // }

    // /**
    //  * Automatically updates the text each frame. `func` runs once per frame, and the label
    //  * shows whatever it returns. Directly setting `text` stops it, e.g. using `label.text = 'example'`
    //  * 
    //  * ```js
    //  * const score = new Label().bindText(() => 'Score: ' + points)
    //  * ```
    //  */
    // bindText(func: () => TextValue | TextValue[]): this {
    //     _registerPropUpdater(this._id + 'text', () => this._updateText(func()))
    //     this._updateText(func())
    //     return this
    // }

    // /**
    //  * Where the aligned point (e.g. the center of the left edge, for alignH 'left') sits
    //  * relative to the label's center. It's on the label's own edges, turned with it, so
    //  * rotated text grows along its own baseline rather than the screen's axes.
    //  */
    // _alignedOffset(): [number, number] {
    //     const ax = this.width * ALIGN_X_OFFSETS[this._alignH]
    //     const ay = this.height * ALIGN_Y_OFFSETS[this._alignV]
    //     const radians = deg2rad(this._rotation - this._rotationOffset)
    //     const cos = Math.cos(radians)
    //     const sin = Math.sin(radians)
    //     return [ax * cos - ay * sin, ax * sin + ay * cos]
    // }

    // /**
    //  * fitTo(), fitToWidth() and fitToHeight() resize through here. A label changes its font
    //  * size instead of stretching its width and height, so its text is redrawn at the new size
    //  * and stays sharp. Like any change to size, it keeps the label's aligned point in place.
    //  *
    //  * The size is worked out from the text and font alone, never from how big the label is now.
    //  * Drawn text doesn't grow exactly in proportion to its font size (each line's width rounds
    //  * up to a whole pixel, and glyphs snap to the pixel grid), so working from the current size
    //  * made fitting every frame bounce between two sizes. This way the same fit always gives the
    //  * same size; the cost is that the drawn text can come out a pixel or so off the target.
    //  */
    // _fitHalfBounds(maxHalfWidth: number, maxHalfHeight: number) {
    //     const [widthPerSize, heightPerSize] = this._dimensionsPerSize()
    //     // Displayed size, so a scaled label still comes out the size asked for
    //     const width = widthPerSize * Math.abs(this._label.scaleX)
    //     const height = heightPerSize * Math.abs(this._label.scaleY)
    //     // Its bounding box per unit of font size, as in _halfBounds()
    //     const [cos, sin] = this._boundsTrig()
    //     const halfWidth = (width * cos + height * sin) / 2
    //     const halfHeight = (width * sin + height * cos) / 2

    //     const size = Math.min(maxHalfWidth / halfWidth, maxHalfHeight / halfHeight)
    //     // Nothing to scale (an empty label), or a size a font can't have
    //     if (!Number.isFinite(size) || size <= 0) return
    //     this.size = size
    // }

    // /**
    //  * The label's unscaled width and height for each pixel of font size, measured the way
    //  * Phaser lays out text (widest line by however many lines tall) but at a fixed large size
    //  * and without rounding, so the result doesn't depend on the label's current size.
    //  */
    // _dimensionsPerSize(): [number, number] {
    //     const style = this._label.style
    //     const context = measuringContext()
    //     context.font = `${style.fontStyle} ${MEASURE_SIZE}px ${style.fontFamily}`.trim()

    //     const lines = this._label.text.split(/(?:\r\n|\r|\n)/)
    //     const width = Math.max(...lines.map(line => context.measureText(line).width))
    //     // Phaser's line height: how far the tallest and lowest glyphs reach
    //     const metrics = context.measureText(style.testString)
    //     const lineHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent

    //     return [width / MEASURE_SIZE, lineHeight * lines.length / MEASURE_SIZE]
    // }

    // /** Runs a change that resizes the text, then moves the label so its aligned point stays put. */
    // _holdAlignedPoint(change: () => void) {
    //     if (this._alignH === 'center' && this._alignV === 'center') {
    //         change()
    //         return
    //     }
    //     const [beforeX, beforeY] = this._alignedOffset()
    //     change()
    //     const [afterX, afterY] = this._alignedOffset()
    //     if (beforeX !== afterX || beforeY !== afterY) {
    //         this.position = [this.x + beforeX - afterX, this.y + beforeY - afterY]
    //     }
    // }

    // /**
    //  * Directly sets label text. Arrays put each item on its own line, like Phaser's setText.
    //  * Typed `unknown` because JS scripts can pass anything; only TextValues get through.
    //  */
    // _updateText(text: unknown) {
    //     const value = Array.isArray(text) ? Array.from(text, textValueToString).join('\n') : textValueToString(text)
    //     this._holdAlignedPoint(() => this._label.setText(value))
    // }

    _getId(): string {
        return this._id + '_dialogue_box'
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
        _clearPropUpdater(this._getId())
        super.destroy()
    }
}