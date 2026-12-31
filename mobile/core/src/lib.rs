//! Hoot's shared Rust core for the native phone apps.

uniffi::setup_scaffolding!();

use std::future::Future;
use std::sync::OnceLock;

static RUNTIME_HANDLE: OnceLock<tokio::runtime::Handle> = OnceLock::new();

/// Sets the runtime tasks the engine spawns run on.
pub fn set_runtime(handle: tokio::runtime::Handle) {
    let _ = RUNTIME_HANDLE.set(handle);
}

/// Spawns a background task on the engine's runtime, or the ambient one in tests.
pub fn spawn_task<F: Future<Output = ()> + Send + 'static>(future: F) {
    match RUNTIME_HANDLE.get() {
        Some(handle) => {
            handle.spawn(future);
        }
        None => {
            tokio::spawn(future);
        }
    }
}

pub mod api;
pub mod chat;
pub mod crypto;
pub mod host;
pub mod i18n;
pub mod link;
pub mod pairing;
pub mod protocol;
pub mod readers;
pub mod state;
pub mod transport;
