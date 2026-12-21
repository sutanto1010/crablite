import { parseTree, type ParseError } from "jsonc-parser";

// Keep source spans so large numbers, duplicate fields and escapes remain exact.
export function redisJson(value: unknown) {
    if (typeof value !== "string" || !/^\s*[\[{]/.test(value)) return;
    try {
        const errors: ParseError[] = [];
        const root = parseTree(value, errors, { disallowComments: true });
        if (root && !errors.length) return { text: value, root };
    } catch {
        // Deeply nested documents can exceed the parser stack. Keep the raw view.
    }
}
