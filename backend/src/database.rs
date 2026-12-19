//! A connection belongs to the browser workspace that opened it. Never fall
//! back to another workspace's connection if an id is stale.
use crate::state::AppState;
use axum::{
    Json,
    extract::{FromRequestParts, State},
    http::{HeaderMap, StatusCode, request::Parts},
};
use redis::aio::MultiplexedConnection;
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::VecDeque;

pub enum Database {
    Sqlite(SqlitePool),
    Redis(MultiplexedConnection),
}

#[derive(Clone, Serialize)]
pub struct ConnectionInfo {
    pub id: String,
    pub kind: &'static str,
    // A stable metadata scope. Redis URLs here never contain user info.
    pub name: String,
}

#[derive(Default)]
pub struct Connections {
    // Retain the path-only /connect API for existing SQLite clients.
    pub legacy: Option<SqlitePool>,
    sessions: VecDeque<(ConnectionInfo, Database)>,
}

type Error = (StatusCode, &'static str);
const MISSING: Error = (
    StatusCode::CONFLICT,
    "Connection unavailable. Please reconnect.",
);
const MAX_SESSIONS: usize = 32;

fn connection_id(headers: &HeaderMap) -> Result<&str, Error> {
    headers
        .get("x-connection-id")
        .and_then(|id| id.to_str().ok())
        .ok_or(MISSING)
}

impl Connections {
    pub fn insert(&mut self, name: String, db: Database) -> ConnectionInfo {
        let info = ConnectionInfo {
            id: hex::encode(rand::random::<[u8; 16]>()),
            kind: match db {
                Database::Sqlite(_) => "sqlite",
                Database::Redis(_) => "redis",
            },
            name,
        };
        if self.sessions.len() == MAX_SESSIONS {
            self.sessions.pop_front();
        }
        self.sessions.push_back((info.clone(), db));
        info
    }

    fn take(&mut self, headers: &HeaderMap) -> Result<(ConnectionInfo, Database), Error> {
        let id = connection_id(headers)?;
        let index = self
            .sessions
            .iter()
            .position(|(info, _)| info.id == id)
            .ok_or(MISSING)?;
        self.sessions.remove(index).ok_or(MISSING)
    }

    fn current(&mut self, headers: &HeaderMap) -> Result<&(ConnectionInfo, Database), Error> {
        let session = self.take(headers)?;
        self.sessions.push_back(session);
        Ok(self.sessions.back().unwrap())
    }
}

pub async fn current(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ConnectionInfo>, Error> {
    Ok(Json(
        state.connections.lock().await.current(&headers)?.0.clone(),
    ))
}

pub async fn disconnect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<StatusCode, Error> {
    state.connections.lock().await.take(&headers)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Clone)]
pub struct SqliteDb(pub SqlitePool);
pub struct RedisDb(pub MultiplexedConnection);

impl FromRequestParts<AppState> for SqliteDb {
    type Rejection = Error;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Error> {
        let mut connections = state.connections.lock().await;
        if !parts.headers.contains_key("x-connection-id") {
            return connections.legacy.clone().map(Self).ok_or(MISSING);
        }
        match &connections.current(&parts.headers)?.1 {
            Database::Sqlite(pool) => Ok(Self(pool.clone())),
            _ => Err((StatusCode::BAD_REQUEST, "Requires a SQLite connection")),
        }
    }
}

impl FromRequestParts<AppState> for RedisDb {
    type Rejection = Error;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Error> {
        match &state.connections.lock().await.current(&parts.headers)?.1 {
            Database::Redis(connection) => Ok(Self(connection.clone())),
            _ => Err((StatusCode::BAD_REQUEST, "Requires a Redis connection")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Request;

    #[tokio::test]
    async fn workspace_selection_is_isolated_from_legacy_and_stale_connections() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        let state = AppState::for_test(pool.clone());
        let mut connections = state.connections.lock().await;
        let a = connections.insert("a.db".into(), Database::Sqlite(pool.clone()));
        let b = connections.insert("b.db".into(), Database::Sqlite(pool.clone()));
        connections.legacy = Some(pool);
        drop(connections);
        assert_ne!(a.id, b.id);

        let (mut parts, _) = Request::builder()
            .header("x-connection-id", &a.id)
            .body(())
            .unwrap()
            .into_parts();
        let name = current(State(state.clone()), parts.headers.clone())
            .await
            .unwrap()
            .0
            .name;
        assert_eq!(name, "a.db");
        assert!(
            SqliteDb::from_request_parts(&mut parts, &state)
                .await
                .is_ok()
        );
        assert!(
            RedisDb::from_request_parts(&mut parts, &state)
                .await
                .is_err()
        );

        disconnect(State(state.clone()), parts.headers.clone())
            .await
            .unwrap();
        assert!(
            SqliteDb::from_request_parts(&mut parts, &state)
                .await
                .is_err()
        );
        parts.headers.remove("x-connection-id");
        assert!(
            SqliteDb::from_request_parts(&mut parts, &state)
                .await
                .is_ok()
        );
    }
}
