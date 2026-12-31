import { clock, paused, getGamePoint, scene, PointerEvents, camera, mouse } from "@api/core"
import type { MouseInputAction, Optional, PointerAction, ReferenceObject, ScrollAction } from "@api/types"
import type { Class } from "@mixins/shared"

import Phaser from "phaser"

enum CursorType {
    AUTO = 'auto',
    DEFAULT = 'default',
    NONE = 'none',
    CONTEXT_MENU = 'context-menu',
    HELP = 'help',
    POINTER = 'pointer',
    // ETC = 'etc',
}

export type Cursor = Optional<{
    src: string,
    type?: CursorType | 'auto' | 'default' | 'none' | 'context-menu' | 'help' | 'pointer' | 'progress' | 'wait' | 'cell' | 'crosshair' | 'text' | 'vertical-text' | 'copy' | 'move' | 'no-drop' | 'not-allowed' | 'grab' | 'grabbing' | 'all-scroll' | 'col-resize' | 'row-resize' | 'n-resize' | 'e-resize' | 's-resize' | 'w-resize' | 'ne-resize' | 'nw-resize' | 'se-resize' | 'sw-resize' | 'ew-resize' | 'ns-resize' // ...TODO
}>

export type InteractableProps = {
    /** Whether this object can be dragged with the mouse. */
    draggable?: boolean
    /** The cursor shown when the mouse is over this object. */
    cursor?: Cursor
    /** Register mouse event functions, used to more easily assign several actions at once. */
    onMouse?: MouseInputAction
    /** Register a function to run when clicking this object. */
    onClick?: PointerAction
    /** Register a function to run when releasing a click on this object. */
    onRelease?: PointerAction
    /** Register a function to run when quickly left clicking twice on this object. */
    onDoubleClick?: PointerAction
    /** Register a function to run when left clicking this object. */
    onLeftClick?: PointerAction
    /** Register a function to run when releasing a left click on this object. */
    onLeftRelease?: PointerAction
    /** Register a function to run when right clicking this object. */
    onRightClick?: PointerAction
    /** Register a function to run when releasing a right click on this object. */
    onRightRelease?: PointerAction
    /** Register a function to run when middle clicking this object. */
    onMiddleClick?: PointerAction
    /** Register a function to run when releasing a middle click on this object. */
    onMiddleRelease?: PointerAction
    /** Register a function to run when the mouse first starts overlapping this object. */
    onMouseEnter?: PointerAction
    /** Register a function to run when the mouse first stops overlapping this object. */
    onMouseExit?: PointerAction
	/** Register a function to run when the mouse moves while overlapping over this object. */
	onMouseMove?: PointerAction
    /** Register a function to run repeatedly while this object is being dragged. */
    onDrag?: PointerAction
    /** Register a function to run when this object first starts being dragged. */
    onDragStart?: PointerAction
    /** Register a function to run when this object first stops being dragged. */
    onDragEnd?: PointerAction
	/** Register a function to run when scrolling while hovering over this object. */
	onScroll?: PointerAction
}

/** What _groupHitTest needs from each child: Interactable, or a Group (see Group.ts). */
export type MouseChild = {
    _refObj?: { visible: boolean }
    _visible?: boolean
    _isInteractive?: boolean
    _groupHitTest(x: number, y: number, includeInteractive: boolean): boolean
}

/**
 * Whether a child can be under the mouse: its Phaser object is shown, or for a group, which has
 * none, it isn't hidden itself (its parents were checked on the way down to it).
 */
export function isShownForMouse(child: MouseChild): boolean {
    return child._refObj ? child._refObj.visible : child._visible !== false
}

/**
 * If an object extends Interactable, it must have { x: number, y: number }.
 * When extending Positionable and Interactable, make sure Positionable comes
 * earlier in the inheritance chain, e.g.
 * 
 * class ClassName extends
 *  ExampleMixin(
 *  Interactable(
 *  Positionable(
 *  OtherMixin(
 *  ...
 */
export function Interactable<Base extends Class<{x: number, y: number}>>(base: Base) {
    return class Interactable extends base {
        // TODO (Interactable):
        // - more input events?
        // - drag cursor
        _refObj?: ReferenceObject
        _eventActions: Map<string, PointerAction> = new Map()
        _cursor?: Cursor
        _draggable: boolean = false
        _lastLeftClickTime: number = 0
        _lastDragFrame: number = -1
        _isInteractive: boolean = false
        // From Parentable: a parent's mouse area takes in its children's (see _groupHitTest)
        declare _children?: Interactable[]

        constructor(...args: any[]) {
            super()
        }

        /**
         * Converts a point in the Phaser coordinates of the camera this object is drawn by to
         * this object's own x/y space. mixins/ScreenSpaced.ts overrides it for UI objects.
         */
        _fromPhaserPoint(x: number, y: number): { x: number, y: number } {
            return getGamePoint({ x, y })
        }

        /** The Phaser camera this object is drawn by. mixins/ScreenSpaced.ts overrides it for UI objects. */
        _camera(): Phaser.Cameras.Scene2D.Camera {
            return camera._cam
        }

        _initInteractable(props?: InteractableProps) {
            // Interactivity is enabled lazily (see _updateInteractive) so that objects without
            // mouse actions don't block pointer events from reaching objects underneath them
            this.draggable = props?.draggable ?? false
            if (props?.cursor) this.cursor = props.cursor

            // Warning if providing onMouse along with other event registers
            if (props?.onMouse) this.onMouse(props.onMouse)

            if (props?.onClick !== undefined) this.onClick(props.onClick)
            if (props?.onRelease !== undefined) this.onRelease(props.onRelease)
            if (props?.onDoubleClick !== undefined) this.onDoubleClick(props.onDoubleClick)

            if (props?.onLeftClick !== undefined) this.onLeftClick(props.onLeftClick)
            if (props?.onLeftRelease !== undefined) this.onLeftRelease(props.onLeftRelease)

            if (props?.onRightClick !== undefined) this.onRightClick(props.onRightClick)
            if (props?.onRightRelease !== undefined) this.onRightRelease(props.onRightRelease)

            if (props?.onMiddleClick !== undefined) this.onMiddleClick(props.onMiddleClick)
            if (props?.onMiddleRelease !== undefined) this.onMiddleRelease(props.onMiddleRelease)

            if (props?.onMouseEnter !== undefined) this.onMouseEnter(props.onMouseEnter)
            if (props?.onMouseExit !== undefined) this.onMouseExit(props.onMouseExit)

            if (props?.onDrag !== undefined) this.onDrag(props.onDrag)
            if (props?.onDragStart !== undefined) this.onDragStart(props.onDragStart)
            if (props?.onDragEnd !== undefined) this.onDragEnd(props.onDragEnd)

            if (props?.onScroll !== undefined) this.onScroll(props.onScroll)
            if (props?.onMouseMove !== undefined) this.onMouseMove(props.onMouseMove)

            // if (!('x' in this && 'y' in this)) return

            // Default drag event that gets replaced once user assigns their own
            if (props?.onDrag === undefined && props?.onMouse?.Drag === undefined) {
                this.onDrag((x, y) => {
                    this.x = x
                    this.y = y
                })
            }

            // Capturing Phaser events here and emitting them as custom events for easier control
            // over sent params + auto converting pointer coords
            const getCenterOffset = (pointer: Phaser.Input.Pointer) => {
                const x = 'getCenter' in this._refObj ?
                    this._refObj.getCenter().x :
                    this._refObj.x

                const y = 'getCenter' in this._refObj ?
                    this._refObj.getCenter().y :
                    this._refObj.y

                return {
                    x: pointer.x - x,
                    y: -(pointer.y - y)
                }
            }

            // Emit custom left/right click events
            this._refObj?.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)

                if (pointer.leftButtonDown()) {
                    this._refObj.emit(PointerEvents.POINTER_DOWN_LEFT, x, y)

                    // Double click if it's been <= 500 ms since last non-double left click
                    if (Date.now() - this._lastLeftClickTime <= 500) {
                        this._refObj.emit(PointerEvents.POINTER_DOUBLE, x, y)
                        // Reset last click time so that three quick clicks don't count as single-double-double.
                        // So two consecutive *double* clicks requires 4 individual clicks.
                        this._lastLeftClickTime = 0
                    } else {
                        this._lastLeftClickTime = Date.now()
                    }
                }

                if (pointer.rightButtonDown()) {
                    this._refObj.emit(PointerEvents.POINTER_DOWN_RIGHT, x, y)
                }

                if (pointer.middleButtonDown()) {
                    this._refObj.emit(PointerEvents.POINTER_DOWN_MIDDLE, x, y)
                }

                this._refObj.emit(PointerEvents.POINTER_DOWN, x, y)
            })

            // Emit custom left/right release events
            this._refObj?.on(Phaser.Input.Events.POINTER_UP, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)
                if (pointer.leftButtonReleased()) {
                    this._refObj.emit(PointerEvents.POINTER_UP_LEFT, x, y)
                }

                if (pointer.rightButtonReleased()) {
                    this._refObj.emit(PointerEvents.POINTER_UP_RIGHT, x, y)
                }

                if (pointer.middleButtonReleased()) {
                    this._refObj.emit(PointerEvents.POINTER_UP_MIDDLE, x, y)
                }

                this._refObj.emit(PointerEvents.POINTER_UP, x, y)
            })

            // Custom drag event
            this._refObj?.on(Phaser.Input.Events.DRAG, (pointer: Phaser.Input.Pointer, localX: number, localY: number, ...rest: any[]) => {
                // Note: In the listener for drag events, the x and y args sent to the callback represent
                // a calculated position using the offset of the pointer to the object origin when initially
                // starting the drag. i.e. the arguments are provided as
                // x = pointerX - initialPointerOffsetX
                // y = pointerY - initialPointerOffsetY
                if (!paused && clock.frame > this._lastDragFrame) {
                    const { x, y } = this._fromPhaserPoint(localX, localY)
                    this._refObj.emit(PointerEvents.DRAG, x, y)
                    this._lastDragFrame = clock.frame
                }
            })

            // Custom drag start event
            this._refObj?.on(Phaser.Input.Events.DRAG_START, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)
                this._refObj.emit(PointerEvents.DRAG_START, x, y)
            })

            // Custom drag end event
            this._refObj?.on(Phaser.Input.Events.DRAG_END, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)
                this._refObj.emit(PointerEvents.DRAG_END, x, y)
            })

            // Custom pointer over / mouse enter event
            this._refObj?.on(Phaser.Input.Events.POINTER_OVER, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)
                this._refObj.emit(PointerEvents.POINTER_OVER, x, y)
            })

            // Custom pointer out / mouse exit event
            this._refObj?.on(Phaser.Input.Events.POINTER_OUT, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)
                this._refObj.emit(PointerEvents.POINTER_OUT, x, y)
            })

			this._refObj?.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer, ...rest: any[]) => {
                if (paused) return
                const { x, y } = getCenterOffset(pointer)
				this._refObj.emit(PointerEvents.POINTER_MOVE, x, y)
			})

            // Custom scroll event
            this._refObj?.on(Phaser.Input.Events.POINTER_WHEEL, (pointer: Phaser.Input.Pointer, deltaX: number, deltaY: number, deltaZ: number, ...rest: any[]) => {
                if (paused) return
				// deltaZ..?
                this._refObj.emit(PointerEvents.POINTER_WHEEL, deltaX, -deltaY)
            })

        }

        /** The cursor shown when the mouse is over this object. */
        get cursor(): Cursor {
            return this._cursor
        }
        set cursor(cursor: Cursor | string) {
            // Cursor arg is either a string or an object that allows user to define image src as well as system fallback cursor type
            // if string: just use it as the src and set type to default
            if (!this._refObj || !cursor) return

            let cursorObj: Cursor
            if (typeof cursor === typeof 'string') {
                cursorObj = {
                    src: cursor as string,
                    type: CursorType.DEFAULT
                }
            } else {
                cursorObj = {
                    src: (cursor as Cursor)?.src ?? 'default',
                    type: (cursor as Cursor)?.type ?? CursorType.DEFAULT
                }
            }

            if (!cursor || cursorObj.src === 'default') {
                this._cursor = undefined
                if (this._refObj.input) this._refObj.input.cursor = false
                this._updateInteractive()
                return
            }

            this._cursor = cursorObj
            this._updateInteractive()

            // Absolutely find a better way to do this, just testing for now
            const url = `url(cursors/${cursorObj.src})`
            const offset = cursor === 'dot_large.png' ? '16 16' : '' // manual offset only needed for non-.cur images

            this._refObj.input.cursor = `${url} ${offset}, ${cursorObj.type}`
        }

		/**
		 * TEST SCRIPT (temp)
		const card = new Sprite({
			src: './images/cards/joker_red.png',
			cursor: 'dot.cur',
			draggable: true
		})
		// card.draggable = true

		card.onClick((x, y) => print(`click1: (${x}, ${y})`))
		// card.onClick = (x, y) => print(`click: (${x}, ${y})`)

		// card.onRelease = (x, y) => print(`rel1: (${x}, ${y})`)
		// card.onRelease = (x, y) => print(`rel: (${x}, ${y})`)

		card.onLeftClick((x, y) => print(`Lclick1: (${x}, ${y})`))
		card.onLeftClick((x, y) => print(`Lclick: (${x}, ${y})`))

		card.onLeftRelease((x, y) => print(`Lrel1: (${x}, ${y})`))
		card.onLeftRelease((x, y) => print(`Lrel: (${x}, ${y})`))

		card.onRightClick((x, y) => print(`Rclick1: (${x}, ${y})`))
		card.onRightClick((x, y) => print(`Rclick: (${x}, ${y})`))

		card.onRightRelease((x, y) => print(`Rrel1: (${x}, ${y})`))
		card.onRightRelease((x, y) => print(`Rrel: (${x}, ${y})`))

		card.onMouseEnter((x, y) => print(`enter1: (${x}, ${y})`))
		card.onMouseEnter((x, y) => print(`enter: (${x}, ${y})`))

		card.onMouseExit((x, y) => print(`exit1: (${x}, ${y})`))
		card.onMouseExit((x, y) => print(`exit: (${x}, ${y})`))

		// card.onMouseMove((x, y) => print(`move: (${x}, ${y})`))
		card.onScroll((x, y) => print(`scroll: (${x}, ${y})`))

		// card.onDragStart = (x, y) => {
		//     card.pos = { x, y }
		//     print(`(${x}, ${y})`)
		// }
		// card.onDragEnd = (x, y) => {
		// //     // card.pos = { x, y }
		//     print(`(${x}, ${y})`)
		// }
		// card.onDrag = (x, y) => print(`onDrag-1 (${x}, ${y})`)
		// card.onDrag = (x, y) => {
			// card.pos = { x, y }
			// print(`(${x}, ${y})`)
		// }

		onKeyPress({
			SPACE: () => card.draggable = !card.draggable,
			F: () => card.onClick()
		})
		 */

		/**
         * Register input actions to run once each time a mouse event is detected.
         * @param actions An object whose keys are strings representing mouse events, and whose values are the functions that activating that event should run.
         */
		onMouse(actions: MouseInputAction) {
			if (actions.Click !== undefined) this.onClick(actions.Click)
            if (actions.Release !== undefined) this.onRelease(actions.Release)
            if (actions.DoubleClick !== undefined) this.onDoubleClick(actions.DoubleClick)

            if (actions.LeftClick !== undefined) this.onLeftClick(actions.LeftClick)
            if (actions.LeftRelease !== undefined) this.onLeftRelease(actions.LeftRelease)

            if (actions.RightClick !== undefined) this.onRightClick(actions.RightClick)
            if (actions.RightRelease !== undefined) this.onRightRelease(actions.RightRelease)

            if (actions.MiddleClick !== undefined) this.onMiddleClick(actions.MiddleClick)
            if (actions.MiddleRelease !== undefined) this.onMiddleRelease(actions.MiddleRelease)

            if (actions.Enter !== undefined) this.onMouseEnter(actions.Enter)
            if (actions.Exit !== undefined) this.onMouseExit(actions.Exit)

            if (actions.Drag !== undefined) this.onDrag(actions.Drag)
            if (actions.DragStart !== undefined) this.onDragStart(actions.DragStart)
            if (actions.DragEnd !== undefined) this.onDragEnd(actions.DragEnd)

            if (actions.Scroll !== undefined) this.onScroll(actions.Scroll)
            if (actions.Move !== undefined) this.onMouseMove(actions.Move)

            // if (actions.Click) {
            //     console.log('actions.CLICK evaluates to true')
            // } else {
            //     console.log('actions.CLICK evaluates to false')
            // }

            // if (actions.hasOwnProperty('CLICK')) {
            //     console.log('hasOwnProp evaluates to true')
            // } else {
            //     console.log('hasOwnProp evaluates to false')
            // }
		}

        _onMouseHold() {
            // temp private
            // TODO
        }

        /** Captures any pointer down event, either left or right mouse button. */
        onClick(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_DOWN, action)
        }

        /** Captures any pointer release event, either left or right mouse button. */
        onRelease(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_UP, action)
        }

        /** Captures only left button double clicks (two left clicks within 500ms). */
        onDoubleClick(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_DOUBLE, action)
        }

        /** Captures only left button press. */
        onLeftClick(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_DOWN_LEFT, action)
        }

        /** Captures only left button release. */
        onLeftRelease(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_UP_LEFT, action)
        }

        /** Captures only right button press. */
        onRightClick(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_DOWN_RIGHT, action)
        }

        /** Captures only right button release. */
        onRightRelease(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_UP_RIGHT, action)
        }

        /** Captures only middle button press. */
        onMiddleClick(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_DOWN_MIDDLE, action)
        }

        /** Captures only middle button release. */
        onMiddleRelease(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_UP_MIDDLE, action)
        }

        /** Captures the pointer entering the object. */
        onMouseEnter(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_OVER, action)
        }

        /** Captures the pointer exiting the object. */
        onMouseExit(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_OUT, action)
        }

        /** Captures the pointer dragging the object. */
        onDrag(action?: PointerAction) {
            if (!this._refObj) return
            // console.log('ondrag')
            this._replacePointerListener(PointerEvents.DRAG, action)
            // console.log((this._refObj as Phaser.GameObjects.Sprite).listeners(PointerEvents.DRAG))
        }

		/** Captures the beginning of the drag event. */
        onDragStart(action?: PointerAction) {
			// Note: In the listeners for drag start and end, x and y args are not the same as
			// the x and y args passed during drag
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.DRAG_START, action)
        }

		/** Captures the end of the drag event. */
        onDragEnd(action?: PointerAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.DRAG_END, action)
        }

		/** Captures scroll events while hovering over this object. */
		onScroll(action?: ScrollAction) {
            if (!this._refObj) return
            this._replacePointerListener(PointerEvents.POINTER_WHEEL, action)
		}

		/** Captures the pointer moving while overlapping the object. */
		onMouseMove(action?: PointerAction) {
			if (!this._refObj) return
			this._replacePointerListener(PointerEvents.POINTER_MOVE, action)
		}

        /** Whether this object can be dragged with the mouse. */
        get draggable(): boolean {
            return this._draggable
        }
        set draggable(draggable: boolean) {
            if (!this._refObj) return
            if (draggable === this._draggable) return

            this._draggable = draggable
            this._updateInteractive()
            // scene.input.setDraggable(this._refObj, draggable)
        }

        /**
         * Whether the cursor is currently hovering over this object, even if another object is on top of it.
         * Uses the object's hitArea, so the transparent parts of a sprite's image don't count.
         *
         * Its children (and their children, etc.) count as part of it, unless they're hidden.
         */
        get mouseOver(): boolean {
            const obj = this._refObj
            if (!obj || !obj.visible || !mouse?.isOnScreen) return false

            const pointer = mouse._pointer
            const point = this._camera().getWorldPoint(pointer.x, pointer.y)
            return this._groupHitTest(point.x, point.y, true)
        }

        /**
         * _hitTest for this object and its children: a group answers to the mouse as one object,
         * so clicking a ship's flame clicks the ship, and moving from the ship onto its flame
         * doesn't count as leaving it. Hidden children don't count, and neither do their own
         * children.
         * @param includeInteractive Count children with mouse actions of their own too. Phaser's
         * input leaves them out, so a child with its own onClick gets its clicks itself, even
         * where it sits under its parent. mouseOver counts them, being a question about shape.
         */
        _groupHitTest(x: number, y: number, includeInteractive: boolean): boolean {
            if (this._hitTest(x, y)) return true
            if (!this._children) return false
            for (const child of this._children) {
                if (!isShownForMouse(child)) continue
                if (child._isInteractive && !includeInteractive) continue
                if (child._groupHitTest(x, y, includeInteractive)) return true
            }
            return false
        }

        /**
         * Whether a point in the Phaser coordinates of the camera this object is drawn by is over
         * it. Everything mouse-related goes through here: mouseOver and mouseDown directly, and
         * Phaser's own input (clicks, hover, drags, cursors) through the hit area callback that
         * _setInteractive installs. mixins/Collidable.ts overrides it to test the object's
         * hitArea, so mouse input matches touching(); this fallback just tests its bounds.
         */
        _hitTest(x: number, y: number): boolean {
            const obj = this._refObj
            if (!obj) return false

            // Into the object's local (unscaled, unrotated) space, as Phaser's own hit test does,
            // so rotation, scale, origin, and parent containers are all accounted for
            const local = obj.getWorldTransformMatrix().applyInverse(x, y)
            const localX = local.x + obj.displayOriginX
            const localY = local.y + obj.displayOriginY
            return localX >= 0 && localY >= 0 && localX < obj.width && localY < obj.height
        }

        /**
         * Phaser's hit area callback for this object. Phaser calls it with the pointer already in
         * the object's local space, measured from its top left corner (see Phaser's
         * InputManager.hitTest and pointWithinHitArea), so this maps it back to camera
         * coordinates for _hitTest. The hit area Phaser passes along is ignored: _hitTest always
         * reads the object's current size, image and hitArea.
         */
        _inputHitAreaCallback = (_hitArea: unknown, x: number, y: number): boolean => {
            const obj = this._refObj
            if (!obj) return false
            const point = obj.getWorldTransformMatrix().transformPoint(x - obj.displayOriginX, y - obj.displayOriginY, { x: 0, y: 0 })
            return this._groupHitTest(point.x, point.y, false)
        }

        /**
         * Whether the cursor is over this object while any mouse button is held, even if another object is on top of it.
         * Uses the object's hitArea, like mouseOver.
         */
        get mouseDown(): boolean {
            return !!mouse?.anyButtonDown && this.mouseOver
        }

        /** Set this object's hover cursor back to the default pointer. */
        resetCursor() {
            this.cursor = 'default'
        }

        /**
         * Whether this object needs Phaser input enabled. Drag actions alone don't count since
         * they can't fire unless the object is draggable (and there's always a default onDrag).
         */
        _needsInteractive(): boolean {
            if (this._draggable || this._cursor) return true
            // Note: PointerEvents can't be referenced at module level due to a circular import with core
            for (const eventName of this._eventActions.keys()) {
                if (eventName !== PointerEvents.DRAG
                    && eventName !== PointerEvents.DRAG_START
                    && eventName !== PointerEvents.DRAG_END) return true
            }
            return false
        }

        /** Enable or disable Phaser input depending on whether any mouse behavior is defined. */
        _updateInteractive() {
            if (this._needsInteractive()) this._setInteractive()
            else this._disableInteractive()
        }

        _setInteractive() {
            // Set's phaser object's interactive state if it isn't already
            if (!this._refObj) return

            if (!this._isInteractive) {
                // Phaser wants a hit area shape, but _inputHitAreaCallback never reads it
                const bounds = new Phaser.Geom.Rectangle(0, 0, this._refObj.width, this._refObj.height)
                this._refObj.setInteractive(bounds, this._inputHitAreaCallback)
                this._isInteractive = true
            }
            scene.input.setDraggable(this._refObj, this._draggable)
        }

        _disableInteractive() {
            if (!this._refObj) return

            if (this._isInteractive) {
                this._refObj.disableInteractive()
                this._isInteractive = false
            }
        }

        /**
         * Replace a pointer event listener with a new one.
         * @param eventName The name of the event to replace.
         * @param userAction The new callback function.
         */
        _replacePointerListener(eventName: string, userAction?: PointerAction | null) {
            if (!this._refObj) return

            if (this._eventActions.get(eventName)) {
                this._refObj.off(eventName, this._eventActions.get(eventName), this)
            }

            if (userAction) {
                this._eventActions.set(eventName, userAction)
				this._refObj.on(eventName, userAction, this)
            } else {
                this._eventActions.delete(eventName)
            }

            this._updateInteractive()
        }
    }
}
