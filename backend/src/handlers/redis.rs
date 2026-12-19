use crate::database::RedisDb;
use axum::{Json, http::StatusCode};
use redis::{AsyncConnectionConfig, Client, Value, aio::MultiplexedConnection, cmd};
use serde::{Deserialize, Serialize};
use serde_json::{Value as JsonValue, json};
use std::time::{Duration, Instant};

type Error = (StatusCode, String);

fn invalid(message: &str) -> Error {
    (StatusCode::BAD_REQUEST, message.into())
}

fn command_error(error: redis::RedisError) -> Error {
    if error.is_timeout() {
        (
            StatusCode::GATEWAY_TIMEOUT,
            "Redis timed out. Check the result before retrying a write.".into(),
        )
    } else if error.is_io_error() {
        (
            StatusCode::BAD_GATEWAY,
            "Redis connection lost. Please reconnect.".into(),
        )
    } else {
        invalid(&error.to_string())
    }
}

fn client(url: &str) -> Result<(String, Client), Error> {
    let url = url.trim();
    if !(url.starts_with("redis://") || url.starts_with("rediss://")) || url.contains(['#', '?']) {
        return Err(invalid(
            "Use redis:// or rediss:// with a host, optional port and database number.",
        ));
    }
    let client = Client::open(url).map_err(|_| invalid("Invalid Redis URL."))?;
    let info = client.get_connection_info();
    if info.redis.db < 0 {
        return Err(invalid("Redis database number must be nonnegative."));
    }
    let scheme = if url.starts_with("rediss:") {
        "rediss"
    } else {
        "redis"
    };
    let name = format!("{scheme}://{}/{}", info.addr, info.redis.db);
    Ok((name, client))
}

pub async fn connect(url: &str) -> Result<(String, MultiplexedConnection), Error> {
    let (name, client) = client(url)?;
    let timeout = Duration::from_secs(5);
    let config = AsyncConnectionConfig::new()
        .set_connection_timeout(timeout)
        .set_response_timeout(timeout);
    let mut connection = client
        .get_multiplexed_async_connection_with_config(&config)
        .await
        .map_err(|_| {
            (
                StatusCode::BAD_GATEWAY,
                "Cannot connect to Redis. Check the address, credentials and database number."
                    .into(),
            )
        })?;
    cmd("PING")
        .query_async::<String>(&mut connection)
        .await
        .map_err(|_| {
            (
                StatusCode::BAD_GATEWAY,
                "Redis PING failed. Check credentials and permissions.".into(),
            )
        })?;
    Ok((name, connection))
}

#[derive(Deserialize)]
pub struct Scan {
    #[serde(default)]
    cursor: String,
    #[serde(default)]
    pattern: String,
}

#[derive(Serialize)]
pub struct Key {
    name: String,
    kind: String,
    ttl: i64,
    preview: String,
    argument: String,
}

#[derive(Serialize)]
pub struct Page {
    cursor: String,
    keys: Vec<Key>,
}

// Encode unusual key names as a single, reversible command argument.
fn quote(key: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(key)
        && !text.chars().any(char::is_control)
    {
        return format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""));
    }
    let escaped: String = key.iter().map(|byte| format!("\\x{byte:02x}")).collect();
    format!("\"{escaped}\"")
}

fn preview(kind: &str, key: &[u8]) -> String {
    let key = quote(key);
    match kind {
        "string" => format!("GET {key}"),
        "hash" => format!("HSCAN {key} 0 COUNT 100"),
        "list" => format!("LRANGE {key} 0 99"),
        "set" => format!("SSCAN {key} 0 COUNT 100"),
        "zset" => format!("ZRANGE {key} 0 99 WITHSCORES"),
        "stream" => format!("XRANGE {key} - + COUNT 100"),
        _ => format!("TYPE {key}"),
    }
}

pub async fn scan(
    RedisDb(mut connection): RedisDb,
    Json(input): Json<Scan>,
) -> Result<Json<Page>, Error> {
    let cursor = if input.cursor.is_empty() {
        0
    } else {
        input
            .cursor
            .parse::<u64>()
            .map_err(|_| invalid("Invalid scan cursor."))?
    };
    let pattern = if input.pattern.is_empty() {
        "*"
    } else {
        &input.pattern
    };
    let (next, names): (String, Vec<Vec<u8>>) = cmd("SCAN")
        .arg(cursor)
        .arg("MATCH")
        .arg(pattern)
        .arg("COUNT")
        .arg(100)
        .query_async(&mut connection)
        .await
        .map_err(command_error)?;

    let mut pipe = redis::pipe();
    for name in &names {
        pipe.cmd("TYPE").arg(name).cmd("TTL").arg(name);
    }
    let metadata: Vec<(String, i64)> = pipe
        .query_async(&mut connection)
        .await
        .map_err(command_error)?;
    let keys = names
        .into_iter()
        .zip(metadata)
        .filter(|(_, (_, ttl))| *ttl != -2)
        .map(|(name, (kind, ttl))| Key {
            preview: preview(&kind, &name),
            argument: quote(&name),
            name: String::from_utf8(name).unwrap_or_else(|e| quote(e.as_bytes())),
            kind,
            ttl,
        })
        .collect();
    Ok(Json(Page { cursor: next, keys }))
}

// One request is exactly one RESP command. Quoting never invokes a shell.
fn parse(input: &str) -> Result<Vec<Vec<u8>>, Error> {
    let mut args = Vec::new();
    let mut bytes = input.trim().bytes().peekable();
    while let Some(c) = bytes.peek() {
        if matches!(c, b'\r' | b'\n') {
            return Err(invalid("Run one Redis command at a time."));
        }
        if c.is_ascii_whitespace() {
            bytes.next();
            continue;
        }
        let mut arg = Vec::new();
        let mut delimiter = None;
        while let Some(c) = bytes.next() {
            match c {
                b'\r' | b'\n' => return Err(invalid("Run one Redis command at a time.")),
                b' ' | b'\t' if delimiter.is_none() => break,
                b'"' | b'\'' if delimiter.is_none() => delimiter = Some(c),
                c if delimiter == Some(c) => delimiter = None,
                b'\\' if delimiter != Some(b'\'') => {
                    let escaped = match bytes.next() {
                        Some(b'n') => b'\n',
                        Some(b'r') => b'\r',
                        Some(b't') => b'\t',
                        Some(b'x') => {
                            let mut digit = || {
                                bytes
                                    .next()
                                    .and_then(|v| (v as char).to_digit(16))
                                    .map(|v| v as u8)
                                    .ok_or_else(|| invalid("Expected two hex digits after \\x."))
                            };
                            digit()? * 16 + digit()?
                        }
                        Some(c @ (b'"' | b'\'' | b'\\' | b' ')) => c,
                        _ => return Err(invalid("Invalid escape in Redis command.")),
                    };
                    arg.push(escaped);
                }
                _ => arg.push(c),
            }
        }
        if delimiter.is_some() {
            return Err(invalid("Unclosed quote in Redis command."));
        }
        args.push(arg);
    }
    if args.is_empty() {
        return Err(invalid("Enter a Redis command."));
    }
    Ok(args)
}

// Keep connection state fixed (no SELECT, AUTH, transactions or subscriptions).
// Only single-request data operations belong in the workspace.
const READS: &str = "
PING ECHO DBSIZE INFO TIME SCAN TYPE TTL PTTL EXPIRETIME PEXPIRETIME EXISTS RANDOMKEY
GET GETRANGE MGET STRLEN GETBIT BITCOUNT BITPOS
HSCAN HGET HGETALL HMGET HEXISTS HKEYS HVALS HLEN HSTRLEN
LRANGE LINDEX LLEN
SSCAN SCARD SMEMBERS SISMEMBER SMISMEMBER SRANDMEMBER SDIFF SINTER SUNION
ZSCAN ZRANGE ZREVRANGE ZRANK ZREVRANK ZSCORE ZMSCORE ZCARD ZCOUNT ZRANGEBYSCORE ZREVRANGEBYSCORE
XLEN XRANGE XREVRANGE XINFO PFCOUNT GEOHASH GEOPOS GEODIST GEOSEARCH
";

const WRITES: &str = "
EXPIRE PEXPIRE EXPIREAT PEXPIREAT PERSIST DEL UNLINK RENAME RENAMENX TOUCH
GETDEL GETEX GETSET SET SETEX SETNX PSETEX SETRANGE MSET MSETNX
APPEND INCR INCRBY INCRBYFLOAT DECR DECRBY SETBIT
HSET HMSET HSETNX HDEL HINCRBY HINCRBYFLOAT
LPUSH RPUSH LPUSHX RPUSHX LPOP RPOP LREM LSET LTRIM LINSERT LMOVE
SADD SREM SPOP SMOVE
ZADD ZREM ZINCRBY ZPOPMIN ZPOPMAX ZREMRANGEBYRANK ZREMRANGEBYSCORE
XADD XDEL XTRIM PFADD GEOADD
";

fn prepare(input: &str) -> Result<(redis::Cmd, bool), Error> {
    let args = parse(input)?;
    let name = String::from_utf8_lossy(&args[0]).to_ascii_uppercase();
    let writes = WRITES
        .split_ascii_whitespace()
        .any(|allowed| allowed == name);
    if !writes
        && !READS
            .split_ascii_whitespace()
            .any(|allowed| allowed == name)
    {
        return Err(invalid(
            "Unsupported command. Run a single Redis data command, such as GET or SET.",
        ));
    }
    let mut command = cmd(&name);
    command.arg(&args[1..]);
    Ok((command, writes))
}

fn reply(value: Value) -> JsonValue {
    match value {
        Value::Nil => JsonValue::Null,
        Value::Okay => json!("OK"),
        Value::SimpleString(text) => json!(text),
        Value::BulkString(bytes) => match String::from_utf8(bytes) {
            Ok(text) => json!(text),
            Err(e) => json!({"hex": hex::encode(e.as_bytes())}),
        },
        Value::Int(n) if n.unsigned_abs() > (1 << 53) - 1 => json!({"integer": n.to_string()}),
        Value::Int(n) => json!(n),
        Value::Array(items) => JsonValue::Array(items.into_iter().map(reply).collect()),
        // Connections use RESP2, so RESP3-only types are not expected.
        other => json!(format!("{other:?}")),
    }
}

#[derive(Deserialize)]
pub struct Command {
    command: String,
}

pub async fn command(
    RedisDb(mut connection): RedisDb,
    Json(input): Json<Command>,
) -> Result<Json<JsonValue>, Error> {
    let (command, writes) = prepare(&input.command)?;
    let start = Instant::now();
    let result = command
        .query_async::<Value>(&mut connection)
        .await
        .map_err(command_error)?;
    Ok(Json(json!({
        "reply": reply(result),
        "execution_time": start.elapsed().as_secs_f64() * 1000.0,
        "refresh_keys": writes,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connection_scope_excludes_credentials() {
        let (name, _) = client("rediss://alice:secret@localhost:6380/4").unwrap();
        assert_eq!(name, "rediss://localhost:6380/4");
        assert_eq!(
            client("redis://localhost").unwrap().0,
            "redis://localhost:6379/0"
        );
        for url in [
            "http://host",
            "redis+unix:///socket",
            "redis://host/-1",
            "rediss://host/#insecure",
        ] {
            assert!(client(url).is_err());
        }
    }

    #[test]
    fn parses_one_command_and_preserves_arguments() {
        let args = parse(r#"set 'two words' "" "a\n\x42" 'a\b'"#).unwrap();
        assert_eq!(
            args,
            [b"set".as_slice(), b"two words", b"", b"a\nB", b"a\\b"]
        );
        assert!(prepare("set a b").unwrap().1);
        assert!(!prepare("gEt a").unwrap().1);
        for input in [
            "",
            "GET a\nDEL b",
            "SET 'bad",
            "SELECT 2",
            "AUTH pw",
            "MULTI",
            "FLUSHALL",
            "SUBSCRIBE x",
        ] {
            assert!(prepare(input).is_err(), "{input}");
        }
    }

    #[test]
    fn key_preview_round_trips_arbitrary_bytes() {
        for key in [
            b"".as_slice(),
            b"x \"\\",
            b"\xff\x00",
            b"x\nDEL y",
            "🍎".as_bytes(),
        ] {
            let args = parse(&preview("string", key)).unwrap();
            assert_eq!(args, [b"GET".as_slice(), key]);
        }
    }

    #[test]
    fn preserves_nested_replies_nil_and_non_text_values() {
        let values = Value::Array(vec![
            Value::Nil,
            Value::Int(i64::MAX),
            Value::Array(vec![
                Value::BulkString(vec![255]),
                Value::Okay,
                Value::Int(0),
            ]),
        ]);
        assert_eq!(
            reply(values),
            json!([null, {"integer": i64::MAX.to_string()}, [{"hex":"ff"}, "OK", 0]])
        );
    }

    #[tokio::test]
    #[ignore = "requires CRABLITE_TEST_REDIS_URL pointing to a disposable Redis instance"]
    async fn redis_round_trip() {
        let url = std::env::var("CRABLITE_TEST_REDIS_URL").unwrap();
        let (_, connection) = connect(&url).await.unwrap();
        let key = format!("crablite-test-{}", rand::random::<u64>());
        let run = |command_text| {
            command(
                RedisDb(connection.clone()),
                Json(Command {
                    command: command_text,
                }),
            )
        };
        let set = run(format!("SET {key} 'two words' EX 60")).await.unwrap();
        assert_eq!(set["reply"], "OK");
        assert_eq!(set["refresh_keys"], true);
        let mut cursor = String::from("0");
        let mut keys = vec![];
        loop {
            let page = scan(
                RedisDb(connection.clone()),
                Json(Scan {
                    pattern: key.clone(),
                    cursor,
                }),
            )
            .await
            .unwrap()
            .0;
            keys.extend(page.keys);
            cursor = page.cursor;
            if cursor == "0" {
                break;
            }
        }
        let found = keys.iter().find(|item| item.name == key).unwrap();
        assert_eq!(found.kind, "string");
        assert!(found.ttl > 0);
        assert_eq!(
            run(found.preview.clone()).await.unwrap()["reply"],
            "two words"
        );
        assert_eq!(run(format!("DEL {key}")).await.unwrap()["reply"], 1);
        assert_eq!(
            run(format!("GET {key}")).await.unwrap()["reply"],
            JsonValue::Null
        );
    }
}
