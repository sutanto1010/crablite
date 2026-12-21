import type { RedisKey } from "./api";

export const redisTypes = {
    string: "String", hash: "Hash", list: "List", set: "Set", zset: "Sorted set", stream: "Stream",
};

export function expiry(ttl: number) {
    if (ttl < 0) return "No expiry";
    if (ttl === 0) return "<1s";
    const units = [[86400, "d"], [3600, "h"], [60, "m"], [1, "s"]] as const;
    const parts = [];
    for (const [seconds, label] of units) {
        const count = Math.floor(ttl / seconds);
        if (count) parts.push(count + label);
        if (parts.length === 2) break;
        ttl %= seconds;
    }
    return parts.join(" ");
}

export function mergeKeys(previous: RedisKey[], incoming: RedisKey[]) {
    // An argument identifies the original bytes even if the key changed type during SCAN.
    const unique = new Map(previous.map(key => [key.argument, key]));
    for (const key of incoming) unique.set(key.argument, key);
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Split one visible level at a time. A key can coexist with its own namespace.
export function groupKeys(keys: RedisKey[], prefix: string) {
    const groups = new Map<string, RedisKey[]>();
    const leaves: RedisKey[] = [];
    for (const key of keys) {
        const split = key.name.indexOf(":", prefix.length);
        if (split === -1 || split === key.name.length - 1) {
            leaves.push(key);
            continue;
        }
        const path = key.name.slice(0, split + 1);
        const group = groups.get(path);
        if (group) group.push(key);
        else groups.set(path, [key]);
    }
    return { groups, leaves };
}
