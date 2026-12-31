import { Sizable, Positionable, Rotatable, Viewable, Interactable, Timeable, Alignable, Orientable, Destructible, Parentable, Collidable, type GameObjectProps } from "./mixins"

/**
 * General type for most objects actually rendered in the game. Saves the trouble of
 * typing out Sizable(Positionable(Rotatable(... every time
 */
export default abstract class GameObject extends
    Collidable(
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
            // If at any point it becomes useful for mixins to have access to object
            // props, this constructor needs the args in order for concrete object
            // constructors to pass their props object argument to each component constructor.
        }
    }))))))))))) {

    constructor() {
        // This constructor would also need to receive args and pass the props object to super
        super()
    }
    
    _initMixins(props?: GameObjectProps) {
        this._initPositionable(props)
        this._initSizable(props)
        this._initAlignable(props)
        this._initInteractable(props)
        this._initViewable(props)
        this._initRotatable(props)
        this._initCollidable(props)
        // Last: the other props place this object relative to its parent, see Parentable
        this._initParentable(props)
    }
}