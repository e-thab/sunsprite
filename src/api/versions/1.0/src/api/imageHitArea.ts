import Phaser from "phaser"

/**
 * Which pixels of a texture frame are opaque, for pixel-perfect 'image' hit areas
 * (mixins/Collidable.ts). Coordinates are the frame's own pixels: top left corner at 0, 0,
 * before trim offset, origin, flip, rotation or scale.
 */
export type FrameMask = {
    width: number
    height: number
    /** 1 for each opaque pixel, row by row. */
    opaque: Uint8Array
    /**
     * The smallest box around every opaque pixel (right and bottom exclusive), or null if
     * the frame is fully transparent.
     */
    bounds: { left: number, top: number, right: number, bottom: number } | null
}

/**
 * How opaque a pixel has to be (0-255) to count as part of the image. Low enough to include
 * anti-aliased edges, high enough to skip the near-invisible specks image editors can leave
 * around a drawing.
 */
const ALPHA_THRESHOLD = 16

/**
 * Masks already read, per texture frame. Every run builds a new Phaser.Game and so new frames,
 * so an image edited between runs never reuses an old mask.
 */
const _masks = new WeakMap<Phaser.Textures.Frame, FrameMask | null>()

let _canvas: HTMLCanvasElement | undefined
let _context: CanvasRenderingContext2D | null | undefined

/**
 * A frame's opaque pixels, read once and cached. null means its pixels can't be read, and the
 * caller should use its bounds instead.
 */
export function _frameMask(frame: Phaser.Textures.Frame): FrameMask | null {
    const cached = _masks.get(frame)
    if (cached !== undefined) return cached

    const mask = _readFrameMask(frame)
    _masks.set(frame, mask)
    return mask
}

function _readFrameMask(frame: Phaser.Textures.Frame): FrameMask | null {
    const image = frame.source.image
    // A video's pixels change every frame, so no one mask fits it
    if (!image || image instanceof HTMLVideoElement) return null

    const width = frame.cutWidth
    const height = frame.cutHeight
    if (width <= 0 || height <= 0) return { width: 0, height: 0, opaque: new Uint8Array(0), bounds: null }

    _canvas ??= document.createElement('canvas')
    _context ??= _canvas.getContext('2d', { willReadFrequently: true })
    if (!_context) return null

    let pixels: Uint8ClampedArray
    try {
        _canvas.width = width
        _canvas.height = height
        _context.clearRect(0, 0, width, height)
        _context.drawImage(image, frame.cutX, frame.cutY, width, height, 0, 0, width, height)
        pixels = _context.getImageData(0, 0, width, height).data
    } catch (e) {
        // An image served without CORS headers taints the canvas. The WebGL renderer can't
        // use one either, so this should only come up under the canvas renderer.
        console.warn(`Couldn't read the pixels of image "${frame.texture.key}" for its hit area, using its bounds instead.`, e)
        return null
    } finally {
        // Don't hold on to a large image's worth of canvas memory between reads
        _canvas.width = 0
        _canvas.height = 0
    }

    const opaque = new Uint8Array(width * height)
    let left = width
    let top = height
    let right = 0
    let bottom = 0
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * width + x
            if (pixels[i * 4 + 3]! < ALPHA_THRESHOLD) continue
            opaque[i] = 1
            if (x < left) left = x
            if (x >= right) right = x + 1
            if (y < top) top = y
            bottom = y + 1
        }
    }

    return { width, height, opaque, bounds: right > left ? { left, top, right, bottom } : null }
}
