import type { Class } from "@mixins/shared"

export function Destructible<Base extends Class>(base: Base) {
    return class Destructible extends base {
        _refObj?: { destroy: () => void }
        _isDestroyed: boolean = false
        // From Parentable, on the objects that compose it (lines don't)
        declare _children?: { destroy(): void }[]
        declare _detach?: () => void

        constructor(...args: any[]) {
            super()
        }

        get isDestroyed(): boolean {
            return this._isDestroyed
        }

        /**
         * Remove this object from the game. Does not automatically destroy any variables
         * it might be assigned to or remove it from any arrays it might belong to. You'll
         * have to do that yourself.
         * 
         * Any children it has (objects with this one as their parent) are destroyed along with it.
         *
         * If you need to destroy a variable, set it to null. e.g.
         * let variable = new Sprite()
         * // later, when ready to destroy:
         * variable = null
         *
         * [See the docs page on removing an object from an array.]()
         */
        destroy() {
            // Children go with their parent. Copied first: each one takes itself off the list
            if (this._children) for (const child of [...this._children]) child.destroy()
            this._detach?.()
            // Stop pinning (Positionable/Sizable/Alignable) from updating a destroyed object
            if ('unpin' in this && typeof this.unpin === 'function') this.unpin()
            // Callback for mixins that need to react to destruction, currently only used in Viewable
            if ('_unregister' in this && typeof this._unregister === 'function') this._unregister()
            this._refObj?.destroy()
            this._isDestroyed = true
        }
    }
}

/** Instance type of any object that has the Destructible mixin applied */
export type Destructible = InstanceType<ReturnType<typeof Destructible>>