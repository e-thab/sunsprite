import { camera, game } from "@api/core"
import { Vector2 } from "@api/Vector2"

/**
 * Interfaces
 */
export type Action = (...args: any[]) => void
export type Predicate = (...args: any[]) => boolean
export type Returnable<T> = T | (() => T)
export type Optional<T> = T | undefined | null
/**
 * Anything that can be shown as text, except functions: every value but null and
 * undefined has a toString(), so without `call?: never` a function would count too
 * (e.g. print(getScore) with the () forgotten, or a Label text getter with no return).
 */
export type Printable = { toString(): string; call?: never }
/** A value that can be shown as text: a string, number, or boolean. null and undefined show as "null" and "undefined". */
export type TextValue = string | number | boolean | null | undefined

/**
 * A running smoothDamp or smoothFollow. `await` it to wait until it finishes, or call `stop()` to end it early.
 */
export interface Smoothing extends Promise<void> {
	/** Stops smoothing, leaving the value where it is, and settles the promise */
	stop(): void
	/** Whether smoothing has finished or been stopped */
	readonly stopped: boolean
}

/** Names of T's properties that hold a number or Vector2, used by smoothDamp and smoothFollow */
export type SmoothableKey<T> = { [K in keyof T]: T[K] extends number | Vector2 ? K : never }[keyof T]

/** Resolve a Returnable generic */
export function unwrap<T>(value: Returnable<T>): T {
	return typeof value === 'function' ? (value as () => T)() : value
}

// TODO: verify jsdoc descriptions... are they pointer coords
// or offset coords?
export type PointerAction = (
	/**
     * @param x The cursor's x coordinate.
     * @param y The cursor's y coordinate.
     */
	(x: number, y: number) => void
) | (() => void) | null

export type ScrollAction = (
    /**
     * @param x The horizontal distance scrolled.
     * @param y The vertical distance scrolled.
     */
    (x: number, y: number) => void
) | (() => void) | null

export type ReferenceObject = 
	| Phaser.GameObjects.Text
	| Phaser.GameObjects.Line
	| Phaser.GameObjects.Rectangle
	| Phaser.GameObjects.Sprite
	// | Phaser.GameObjects.Graphics
	| Phaser.GameObjects.Rectangle
	| Phaser.GameObjects.Arc
	| any

// export interface Touchable {
// 	left: number
// 	right: number
// 	top: number
// 	bottom: number
// 	// scale: number
// 	// rotation?: number
// 	// radians?: number
// }

/**
 * A loop entry whose callback may be async. While a Promise it returned is
 * still pending, the loop skips that entry instead of starting an overlapping
 * iteration.
 */
export interface Awaitable {
	busy?: boolean
}

/* Used for forever() */
export interface Forever extends Awaitable {
	fn: (delta: number) => void
}

/* used for repeat() */
export interface Repeatable extends Awaitable {
	count: number
	i: number
	fn: Action
	then?: Action
}

/* Used for repeatUntil() */
export interface RepeatableUntil extends Omit<Repeatable, 'count'> {
	condition: Predicate
}

/* Used for repeatWhile() */
export interface RepeatableWhile extends RepeatableUntil {
	lastCheck: boolean
}

/* Used for after() & every() */
export interface Delayable extends Awaitable {
	elapsedMs: number
	lifetimeMs: number
	fn: Action
}

/* Used for when() */
export interface Conditional {
	/** Used to record the result of condition() last time it was checked to prevent running continuously while true */
	lastCheck: boolean
	condition: Predicate,
	fn: Action,
}

const keyCodes = [
	'Backquote', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Minus', 'Equal', 'Backspace',
	'Tab', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'BracketLeft', 'BracketRight', 'Backslash',
	'CapsLock', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Semicolon', 'Quote', 'Enter',
	'ShiftLeft', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Comma', 'Period', 'Slash', 'ShiftRight',
	'CtrllLeft', 'AltLeft', 'Space', 'AltRight', 'ContextMenu', 'CtrlRight',

	'Insert', 'Home', 'PageUp', 'Delete', 'End', 'PageDown',
	'Up', 'Down', 'Left', 'Right', 'ScrollLock', 'Pause',

	'Numpad0', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8', 'Numpad9',
	'NumLock', 'NumpadDivide', 'NumpadMultiply', 'NumpadSubtract', 'NumpadAdd', /*'NumpadEnter',*/ 'NumpadDecimal',

	'Escape', 'Any', 'Shift', 'Ctrl', 'Alt'
] as const

export type InputKey = typeof keyCodes[number]
export type KeyAction = {
	[key in InputKey]?: Action
}

const mouseEvents = [
	'Click', 'Release', 'DoubleClick',
	'LeftClick', 'LeftRelease',
	'RightClick', 'RightRelease',
	'MiddleClick', 'MiddleRelease',
	'Enter', 'Exit',
	'Drag', 'DragStart', 'DragEnd',
	'Scroll', 'Move',
] as const

export type MouseInputEvent = typeof mouseEvents[number]
export type MouseInputAction = {
	[key in MouseInputEvent]?: Action | null
}

// export type MouseHoldEvent = 'LEFT' | 'RIGHT' | 'MIDDLE'
// export type MouseHoldAction = {
// 	[key in MouseHoldEvent]?: Action
// }

/** User mouse reference. */
export class Mouse {
	_pointer: Phaser.Input.Pointer
	// _x: number = 0
	// _y: number = 0

	constructor(pointer: Phaser.Input.Pointer) {
		this._pointer = pointer
	}

	_setPointer(pointer: Phaser.Input.Pointer) {
		this._pointer = pointer
	}

	/** Internal. The mouse's x/y are world coordinates: see Camera._toSpaceOf. */
	get _ui(): boolean {
		return false
	}

	/**
	 * The pointer in the main camera's Phaser coordinates. Not the pointer's own worldX/worldY:
	 * Phaser points those at whichever camera last hit-tested it, which is the UI camera
	 * whenever the mouse is over a UI object.
	 */
	_phaserWorldPoint(): Phaser.Math.Vector2 {
		return camera._cam.getWorldPoint(this._pointer.x, this._pointer.y)
	}

	get x(): number {
		return this._phaserWorldPoint().x - camera.width / 2 * camera.zoom
	}

	get y(): number {
		return -this._phaserWorldPoint().y + camera.height / 2 * camera.zoom
	}

	get screenX(): number {
		return this._pointer.x - camera.width / 2 * camera.zoom
	}

	get screenY(): number {
		return -this._pointer.y + camera.height  / 2 * camera.zoom
	}

	get position(): Vector2 {
		return new Vector2(this.x, this.y)
	}

	// Alias for position
	get pos(): Vector2 {
		return this.position
	}

	get leftButtonDown(): boolean {
		return this._pointer?.leftButtonDown()
	}

	get rightButtonDown(): boolean {
		return this._pointer?.rightButtonDown()
	}

	get middleButtonDown(): boolean {
		return this._pointer?.middleButtonDown()
	}

	get anyButtonDown(): boolean {
		return this._pointer?.isDown
	}

	get isOnScreen(): boolean {
		return game.canvas.matches(':hover')
	}
}