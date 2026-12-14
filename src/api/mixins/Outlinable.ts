import type { Class } from "@mixins/shared"
import type { Optional } from "../types"
import Phaser from "phaser"

const _outlineDefaults = {
    outlineColor: '#000',
    outlineWidth: 5,
    outlineAlpha: 1
}

export type OutlinableProps = {
    /** Outline color. Setting this to null or undefined will clear the outline. */
    outlineColor?: string
    /** Outline width/thickness. */
    outlineWidth?: number
    /** Outline's opacity. Range of 0-1 where 0 is transparent and 1 is opaque. */
    outlineAlpha?: number
}

export function Outlinable<Base extends Class>(base: Base) {
    return class Outlinable extends base {
        _refObj?: Phaser.GameObjects.Shape
        // All three are undefined while the object has no outline, and all three are set
        // (missing ones filled from _outlineDefaults) while it has one. Only setOutline() and
        // clearOutline() write them, so the individual setters always build on the outline
        // that's currently shown instead of starting from 0.
        _outlineColor?: string
        _outlineAlpha?: number
        _outlineWidth?: number

        constructor(...args: any[]) {
            super()
        }

        _initOutlinable(props?: OutlinableProps) {
            // If any one outline prop is provided, display an outline with any non-provided set to defaults
            if (props?.outlineColor || props?.outlineWidth || props?.outlineAlpha) {
                this.setOutline(props.outlineColor, props.outlineWidth, props.outlineAlpha)
            }
        }

        /** Whether this object has an outline. */
        get hasOutline(): boolean {
            return this._outlineColor !== undefined
        }

        /** Outline color. Setting this to null or undefined will clear the outline. */
        get outlineColor(): string | undefined {
            return this._outlineColor
        }
        set outlineColor(color: Optional<string>) {
            // Clear outline if undefined or null provided
            if (color === undefined || color === null) {
                this.clearOutline()
                return
            }

            // Keeps the current width/alpha, or uses defaults if there's no outline yet
            this.setOutline(color, this._outlineWidth, this._outlineAlpha)
        }

        /** Outline width/thickness. 0 when the object has no outline. */
        get outlineWidth(): number {
            return this._outlineWidth ?? 0
        }
        set outlineWidth(width: number) {
            // Keeps the current color/alpha, or uses defaults if there's no outline yet
            this.setOutline(this._outlineColor, width, this._outlineAlpha)
        }

        /** 
         * Outline's opacity. Range of 0-1 where 0 is transparent and 1 is opaque.
         * 0 when the object has no outline.
         */
        get outlineAlpha(): number {
            return this._outlineAlpha ?? 0
        }
        set outlineAlpha(alpha: number) {
            // Keeps the current color/width, or uses defaults if there's no outline yet
            this.setOutline(this._outlineColor, this._outlineWidth, alpha)
        }

        /** Remove rectangle's outline; fill will stay visible if it was already. */
        clearOutline() {
            if (!this._refObj) return
            this._outlineColor = undefined
            this._outlineWidth = undefined
            this._outlineAlpha = undefined
            this._refObj.setStrokeStyle()
        }

        /**
         * Set each property of the outline all at once. If none are defined, the outline is cleared.
         * @param color Outline color.
         * @param width Outline width/thickness.
         * @param alpha Outline's opacity. Range of 0-1 where 0 is transparent and 1 is opaque.
         */
        setOutline(color?: string, width?: number, alpha?: number) {
            if (!this._refObj) return
            
            if (color === undefined && width === undefined && alpha === undefined) {
                this.clearOutline()
                return
            }

            this._outlineColor = color ?? _outlineDefaults.outlineColor
            this._outlineWidth = width ?? _outlineDefaults.outlineWidth
            this._outlineAlpha = alpha ?? _outlineDefaults.outlineAlpha

            this._refObj.setStrokeStyle(
                this._outlineWidth,
                Phaser.Display.Color.HexStringToColor(this._outlineColor).color,
                this._outlineAlpha,
            )
        }
    }
}
