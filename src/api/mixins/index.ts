// Revisiting Mixins https://www.typescriptlang.org/docs/handbook/mixins.html

export * from './Positionable'
export * from './Sizable'
export * from './Rotatable'
export * from './Viewable'
export * from './Interactable'
export * from './Timeable'
export * from './Alignable'
export * from './Fillable'
export * from './Outlinable'
export * from './Orientable'
export * from './Destructible'
export * from './ScreenSpaced'
export * from './Collidable'
export * from './Parentable'

import { type PositionableProps } from './Positionable'
import { type SizableProps } from './Sizable'
import { type RotatableProps } from './Rotatable'
import { type ViewableProps } from './Viewable'
import { type InteractableProps } from './Interactable'
import { type AlignableProps } from './Alignable'
import { type FillableProps } from './Fillable'
import { type OutlinableProps } from './Outlinable'
import { type OrientableProps } from './Orientable'
import { type CollidableProps } from './Collidable'
import { type ParentableProps } from './Parentable'

export type AnyProps = InteractableProps | PositionableProps | RotatableProps | SizableProps | ViewableProps | AlignableProps | OrientableProps | CollidableProps | ParentableProps
export type GameObjectProps = PositionableProps & SizableProps & RotatableProps & InteractableProps & ViewableProps & AlignableProps & OrientableProps & CollidableProps & ParentableProps /* ...etc. */
export type ShapeProps = GameObjectProps & FillableProps & OutlinableProps
// export const defaults: Required<GameObjectProps> = {
//     x: 0,
//     y: 0,
//     width: 100,
//     height: 100,
//     scale: 1,
//     rotation: 0,
//     radians: 0,
//     alpha: 100,
//     layer: 0,
//     cursor: {
//         src: 'default',
//         type: 'default'
//     },
//     visible: true,
//     onClick: () => {},
//     onRelease: () => {},
//     onMouseEnter: () => {},
//     onMouseExit: () => {},
//     // ...etc.
// }
