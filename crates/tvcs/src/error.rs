use std::fmt;
use std::io;

/// Error type returned by all `tvcs` operations.
#[derive(Debug)]
pub enum TvcsError {
    Io(io::Error),
    Json(serde_json::Error),
    InvalidPath(String),
    InvalidHash(String),
    InvalidEnvelope(String),
    Crypto(String),
    Compression(String),
    NotFound(String),
    CorruptObject(String),
}

impl fmt::Display for TvcsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TvcsError::Io(err) => write!(f, "I/O error: {err}"),
            TvcsError::Json(err) => write!(f, "JSON error: {err}"),
            TvcsError::InvalidPath(msg) => write!(f, "Invalid path: {msg}"),
            TvcsError::InvalidHash(msg) => write!(f, "Invalid hash: {msg}"),
            TvcsError::InvalidEnvelope(msg) => write!(f, "Invalid object envelope: {msg}"),
            TvcsError::Crypto(msg) => write!(f, "Crypto error: {msg}"),
            TvcsError::Compression(msg) => write!(f, "Compression error: {msg}"),
            TvcsError::NotFound(msg) => write!(f, "Not found: {msg}"),
            TvcsError::CorruptObject(msg) => write!(f, "Corrupt object: {msg}"),
        }
    }
}

impl std::error::Error for TvcsError {}

impl From<io::Error> for TvcsError {
    fn from(value: io::Error) -> Self {
        TvcsError::Io(value)
    }
}

impl From<serde_json::Error> for TvcsError {
    fn from(value: serde_json::Error) -> Self {
        TvcsError::Json(value)
    }
}

pub type TvcsResult<T> = Result<T, TvcsError>;
