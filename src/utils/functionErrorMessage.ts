// supabase-js surfaces a non-2xx Edge Function response as a FunctionsHttpError
// whose real JSON body (our { error: string } shape) lives on .context, a raw
// Response — not on .message, which is just a generic "non-2xx" string.
export async function functionErrorMessage(error: unknown): Promise<string> {
    if (error && typeof error === 'object' && 'context' in error) {
        const context = (error as { context: unknown }).context
        if (context instanceof Response) {
            try {
                const body = await context.json()
                if (body?.error) return body.error
            } catch {
                // fall through to the generic message below
            }
        }
    }
    return error instanceof Error ? error.message : 'Request failed'
}
