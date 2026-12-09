use super::{CurrentUser, SessionError, SignInRequest, store::CurrentUserStore};
use crate::my_doc::{MyDocClient, Query, Resource};

pub struct CurrentUserService {
    api: MyDocClient,
    users: CurrentUserStore,
}

impl Default for CurrentUserService {
    fn default() -> Self {
        Self::load().expect("cannot initialize MY-DOC session storage")
    }
}

impl CurrentUserService {
    pub fn load() -> Result<Self, SessionError> {
        let (users, token) = CurrentUserStore::load()?;
        let api = match token {
            Some(token) => MyDocClient::from_token(&token)?,
            None => MyDocClient::new(),
        };
        Ok(Self { api, users })
    }

    pub async fn sign_in(&self, request: SignInRequest) -> Result<CurrentUser, SessionError> {
        let (token, user) = request.into_parts()?;

        let candidate = self.api.token_candidate();
        candidate.configure_token(token.clone()).await?;
        candidate.list(Resource::Branches, Query::new()).await?;

        self.users.replace(token.clone(), user.clone()).await?;
        self.api.configure_token(token).await?;
        Ok(user)
    }

    pub async fn sign_out(&self) -> Result<(), SessionError> {
        self.users.clear().await?;
        self.api.clear_token().await;
        Ok(())
    }

    pub async fn current_user(&self) -> Option<CurrentUser> {
        self.users.current().await
    }

    pub async fn api_for_active_user(&self) -> Result<&MyDocClient, SessionError> {
        self.users.require_active().await?;
        Ok(&self.api)
    }
}
