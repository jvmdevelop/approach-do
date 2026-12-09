use tokio::sync::RwLock;

use super::{CurrentUser, SessionError, StoredSession, persistence::FileSessionRepository};

pub(crate) struct CurrentUserStore {
    session: RwLock<Option<StoredSession>>,
    repository: FileSessionRepository,
}

impl CurrentUserStore {
    pub(crate) fn load() -> Result<(Self, Option<String>), SessionError> {
        let repository = FileSessionRepository::in_user_directory()?;
        let session = repository.load()?;
        let token = session.as_ref().map(|value| value.token.clone());
        Ok((
            Self {
                session: RwLock::new(session),
                repository,
            },
            token,
        ))
    }

    pub(crate) async fn current(&self) -> Option<CurrentUser> {
        self.session
            .read()
            .await
            .as_ref()
            .map(|session| session.user.clone())
    }

    pub(crate) async fn replace(
        &self,
        token: String,
        user: CurrentUser,
    ) -> Result<(), SessionError> {
        let session = StoredSession { token, user };
        let mut current = self.session.write().await;
        self.repository.save(&session)?;
        *current = Some(session);
        Ok(())
    }

    pub(crate) async fn clear(&self) -> Result<(), SessionError> {
        let mut current = self.session.write().await;
        self.repository.delete()?;
        *current = None;
        Ok(())
    }

    pub(crate) async fn require_active(&self) -> Result<(), SessionError> {
        self.current()
            .await
            .ok_or(SessionError::NotSignedIn)
            .map(|_| ())
    }
}
