use serde::{Serialize, Serializer};
use ts_rs::TS;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid data: {0}")]
    InvalidData(String),
    #[error("not ready yet")]
    NotReady,
    #[error("{0} not found")]
    NotFound(String),
    #[error("database error: {0}")]
    Database(String),
}

impl From<crate::profiles::UserError> for AppError {
    fn from(err: crate::profiles::UserError) -> Self {
        use crate::profiles::UserError;
        match err {
            UserError::Io(err) => Self::Io(err),
            UserError::NotFound(what) => Self::NotFound(what.to_owned()),
            UserError::Invalid(message) => Self::InvalidData(message),
            err @ (UserError::Sqlite(_) | UserError::Migration(_)) => {
                Self::Database(err.to_string())
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ErrorKind {
    Io,
    InvalidData,
    NotReady,
    NotFound,
    Database,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ErrorPayload {
    pub kind: ErrorKind,
    pub message: String,
}

impl From<&AppError> for ErrorPayload {
    fn from(err: &AppError) -> Self {
        let kind = match err {
            AppError::Io(_) => ErrorKind::Io,
            AppError::InvalidData(_) => ErrorKind::InvalidData,
            AppError::NotReady => ErrorKind::NotReady,
            AppError::NotFound(_) => ErrorKind::NotFound,
            AppError::Database(_) => ErrorKind::Database,
        };
        Self {
            kind,
            message: err.to_string(),
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        ErrorPayload::from(self).serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_payload() {
        let err = AppError::InvalidData("empty file".into());
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "kind": "invalidData", "message": "invalid data: empty file" })
        );
    }
}
