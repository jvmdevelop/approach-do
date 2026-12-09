use std::{fs, io::Write, path::PathBuf};

use tempfile::NamedTempFile;

use super::{SessionError, StoredSession};

const APP_DIRECTORY: &str = ".mydoc";
const SESSION_FILE: &str = "session.json";

/// Filesystem adapter for the only persisted application state: the session.
pub(crate) struct FileSessionRepository {
    directory: PathBuf,
    file: PathBuf,
}

impl FileSessionRepository {
    pub(crate) fn in_user_directory() -> Result<Self, SessionError> {
        let home = dirs::home_dir().ok_or_else(|| {
            SessionError::StorageUnavailable(std::io::Error::other("home directory is unavailable"))
        })?;
        let directory = home.join(APP_DIRECTORY);
        fs::create_dir_all(&directory).map_err(SessionError::StorageUnavailable)?;
        set_private_directory_permissions(&directory).map_err(SessionError::StorageUnavailable)?;

        Ok(Self {
            file: directory.join(SESSION_FILE),
            directory,
        })
    }

    pub(crate) fn load(&self) -> Result<Option<StoredSession>, SessionError> {
        let content = match fs::read(&self.file) {
            Ok(content) => content,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(SessionError::StorageUnavailable(error)),
        };
        serde_json::from_slice(&content)
            .map(Some)
            .map_err(SessionError::StorageInvalid)
    }

    pub(crate) fn save(&self, session: &StoredSession) -> Result<(), SessionError> {
        let content = serde_json::to_vec(session).map_err(SessionError::StorageInvalid)?;
        let mut temporary =
            NamedTempFile::new_in(&self.directory).map_err(SessionError::StorageUnavailable)?;
        temporary
            .write_all(&content)
            .map_err(SessionError::StorageUnavailable)?;
        temporary
            .as_file()
            .sync_all()
            .map_err(SessionError::StorageUnavailable)?;
        temporary
            .persist(&self.file)
            .map_err(|error| SessionError::StorageUnavailable(error.error))?;
        set_private_file_permissions(&self.file).map_err(SessionError::StorageUnavailable)
    }

    pub(crate) fn delete(&self) -> Result<(), SessionError> {
        match fs::remove_file(&self.file) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(SessionError::StorageUnavailable(error)),
        }
    }
}

#[cfg(unix)]
fn set_private_directory_permissions(path: &std::path::Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o700))
}

#[cfg(not(unix))]
fn set_private_directory_permissions(_: &std::path::Path) -> std::io::Result<()> {
    Ok(())
}

#[cfg(unix)]
fn set_private_file_permissions(path: &std::path::Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
}

#[cfg(not(unix))]
fn set_private_file_permissions(_: &std::path::Path) -> std::io::Result<()> {
    Ok(())
}
