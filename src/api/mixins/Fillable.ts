import type { Class } from "@mixins/shared"
import type { Optional } from "../types"
import Phaser from "phaser"

export type FillableProps = {
    /** Fill color. */
    color?: string
    /** Fill opacity. Range of 0-1 where 0 is transparent and 1 is opaque. */
    fillAlpha?: number
}

export function Fillable<Base extends Class>(base: Base) {
    return class Fillable extends base {
        _refObj?: Phaser.GameObjects.Shape
        _color?: string
        // Kept even while there's no fill, so setting a color again brings back the same opacity
        _fillAlpha: number = 1

        constructor(...args: any[]) {
            super()
        }

        _initFillable(props?: FillableProps) {
            if (props?.fillAlpha !== undefined) this._fillAlpha = props.fillAlpha
            this._color = props?.color ?? '#fff'
            this.color = this._color
        }

        /** Fill color. */
        get color(): string | undefined {
            return this._color
        }
        set color(color: Optional<string>) {
            // Clear fill if undefined or null provided
            if (color === undefined || color === null) {
                this._color = undefined
                this.clearFill()
                return
            }

            // Also need to implement support for CSS color names for phaser objects
            this._color = color
            this._applyFill()
        }

        /**
         * Fill opacity. Range of 0-1 where 0 is transparent and 1 is opaque.
         * Kept while there's no fill, and used again once a color is set.
         */
        get fillAlpha(): number {
            return this._fillAlpha
        }
        set fillAlpha(alpha: number) {
            this._fillAlpha = alpha
            this._applyFill()
        }

        /** Remove fill (set to transparent); outline will stay visible if it was already. */
        clearFill() {
            if (!this._refObj) return
            this._color = undefined
            this._refObj.setFillStyle()
        }

        /** Push the current color and fill alpha to the Phaser object. Does nothing while there's no fill. */
        _applyFill() {
            if (this._color === undefined) return
            const phaserColor = Phaser.Display.Color.HexStringToColor(this._color).color
            this._refObj?.setFillStyle(phaserColor, this._fillAlpha)
        }
    }
}
