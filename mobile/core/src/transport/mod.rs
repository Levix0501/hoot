//! TLS transports and racing between a computer's addresses and its relay.

pub mod channel;
pub mod open_first;
pub mod relay;

use std::sync::Arc;

use crate::api::{
    NativePlatform, TlsChannelListener, TlsOpenOutcome, TlsOpenRequest,
};

/// Why a connection could not be opened.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OpenError {
    /// Nothing answered at the address.
    Unreachable,
    /// The computer is there, but nothing listens on the port: sharing is off.
    NotSharing,
    /// Something answered that does not speak Hoot's TLS.
    NotHoot,
    /// The computer showed another certificate than the one asked for.
    WrongComputer,
    /// The phone's system kept the app from the local network.
    LocalNetwork,
}

impl OpenError {
    pub fn as_str(self) -> &'static str {
        match self {
            OpenError::Unreachable => "unreachable",
            OpenError::NotSharing => "not-sharing",
            OpenError::NotHoot => "not-hoot",
            OpenError::WrongComputer => "wrong-computer",
            OpenError::LocalNetwork => "local-network",
        }
    }
}

#[async_trait::async_trait]
pub trait Transport: Send + Sync {
    async fn open(
        &self,
        request: TlsOpenRequest,
        listener: Arc<dyn TlsChannelListener>,
    ) -> TlsOpenOutcome;
}

/// The native platform's TLS layer as a `Transport`.
pub struct PlatformTransport {
    platform: Arc<dyn NativePlatform>,
}

impl PlatformTransport {
    pub fn new(platform: Arc<dyn NativePlatform>) -> Self {
        Self { platform }
    }
}

#[async_trait::async_trait]
impl Transport for PlatformTransport {
    async fn open(
        &self,
        request: TlsOpenRequest,
        listener: Arc<dyn TlsChannelListener>,
    ) -> TlsOpenOutcome {
        self.platform.open_tls(request, listener).await
    }
}
