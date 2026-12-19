export interface RedisTable {
    columns: string[];
    rows: unknown[][];
    next?: string;
}

const pairs = (values: unknown[]) =>
    Array.from({ length: Math.floor(values.length / 2) }, (_, i) => [values[i * 2], values[i * 2 + 1]]);

// Only interpret commands produced by the key explorer. Arbitrary console
// commands can have different options, return shapes and cursor semantics.
export function redisPreview(preview: string | undefined, command: string | undefined, reply: unknown): RedisTable | undefined {
    if (!preview || !command || !Array.isArray(reply)) return;
    const operation = preview.split(" ", 1)[0];
    switch (operation) {
        case "HSCAN":
        case "SSCAN": {
            const [cursor, values] = reply;
            if (typeof cursor !== "string" || !Array.isArray(values)) return;
            const next = /^[1-9]\d*$/.test(cursor) ? preview.replace(/ 0 COUNT 100$/, ` ${cursor} COUNT 100`) : undefined;
            return operation === "HSCAN"
                ? { columns: ["Field", "Value"], rows: pairs(values), next }
                : { columns: ["Member"], rows: values.map(item => [item]), next };
        }
        case "LRANGE":
        case "ZRANGE": {
            const sorted = operation === "ZRANGE";
            const rows = sorted ? pairs(reply) : reply.map(value => [value]);
            const offset = Number(command.match(/ (\d+) \d+(?: WITHSCORES)?$/)?.[1] || 0);
            const next = rows.length === 100
                ? preview.replace(/ 0 99( WITHSCORES)?$/, ` ${offset + 100} ${offset + 199}${sorted ? " WITHSCORES" : ""}`)
                : undefined;
            return { columns: sorted ? ["Rank", "Member", "Score"] : ["Index", "Value"],
                rows: rows.map((row, i) => [offset + i, ...row]), next };
        }
        case "XRANGE": {
            const last = reply.at(-1)?.[0];
            const next = reply.length === 100 && typeof last === "string" && /^\d+-\d+$/.test(last)
                ? preview.replace(/ - \+ COUNT 100$/, ` (${last} + COUNT 100`) : undefined;
            return { columns: ["Entry ID", "Field", "Value"],
                rows: reply.flatMap(([id, fields]) => pairs(fields).map(pair => [id, ...pair])), next };
        }
    }
}
