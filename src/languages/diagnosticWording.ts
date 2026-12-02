// Clearer wording for TypeScript diagnostics whose stock message says nothing
// useful to a beginner. Applied in the editor's TS worker (tsSemantic.worker.ts)
// before Monaco turns diagnostics into squiggles. Type-only imports, so the
// worker doesn't bundle a second copy of the compiler.
import type { Diagnostic, DiagnosticMessageChain, SourceFile } from 'typescript'

/**
 * Printable is `{ toString(): string; call?: never }`: the `call?: never` is
 * what keeps a function out (see types.ts), so passing one reports TypeScript's
 * "Types of property 'call' are incompatible ... not assignable to type
 * 'undefined'", which says nothing about the actual mistake. That's almost
 * always a function passed where its result was meant, as in `print(getScore)`.
 *
 * Recognized by the chain's shape rather than by codes alone: a top-level
 * message naming Printable whose next link is the 'call' mismatch. A Printable
 * nested in some other type (an array element, say) puts other links in
 * between, keeps TypeScript's wording, and isn't worth guessing at.
 */
export function rewordFunctionNotPrintable(diagnostic: Diagnostic, sourceFile: SourceFile): Diagnostic | undefined {
	const chain = diagnostic.messageText
	if (typeof chain === 'string' || !chain.messageText.includes("type 'Printable'")) return undefined
	if (!chain.next?.some(isCallPropertyMismatch)) return undefined
	if (diagnostic.start === undefined || diagnostic.length === undefined) return undefined

	const text = sourceFile.text.slice(diagnostic.start, diagnostic.start + diagnostic.length)
	// A name like `getScore` or `player.getName` gets a ready-to-type fix; anything
	// longer (an inline arrow function, say) only gets the explanation.
	const message = /^[\w$.]+$/.test(text)
		? `\`${text}\` is a function, so it can't be shown as text. To show what it returns, call it: \`${text}()\``
		: "A function can't be shown as text. Use the value you want to show instead."
	return { ...diagnostic, messageText: message }
}

/** "Types of property 'call' are incompatible." (TS 2326) */
function isCallPropertyMismatch(link: DiagnosticMessageChain): boolean {
	return link.code === 2326 && link.messageText.includes("'call'")
}
