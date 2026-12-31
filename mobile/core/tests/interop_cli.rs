//! Cross-language interop: the Rust core against the desktop's real
//! `RemoteService`, `ChatViewHub` and relay over loopback TLS 1.3.
//!
//! Run through `scripts/test-interop.sh`, which sets `HOOT_INTEROP_JITI` and
//! `HOOT_INTEROP_HARNESS`. Without them this test skips.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use hoot_mobile_core::api::*;
use hoot_mobile_core::chat::types::ChatViewAnswer;
use hoot_mobile_core::pairing::handshake::{
    pair_at, PairError, PairingFailure, PairingOptions, PairingPlace,
};
use hoot_mobile_core::pairing::link::read_pairing_link;
use hoot_mobile_core::protocol::constants::*;
use hoot_mobile_core::state::engine::HootEngine;
use hoot_mobile_core::transport::channel::Channel;
use hoot_mobile_core::transport::{OpenError, Transport};
use p256::ecdsa::signature::Signer as _;
use p256::ecdsa::{Signature, SigningKey, VerifyingKey};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::client::ResolvesClientCert;
use rustls::crypto::ring as ring_provider;
use rustls::crypto::{verify_tls12_signature, verify_tls13_signature, WebPkiSupportedAlgorithms};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::sign::{CertifiedKey, Signer, SigningKey as RustlsSigningKey};
use rustls::{DigitallySignedStruct, Error as TlsError, SignatureScheme};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::mpsc;

// ---------------------------------------------------------------------------
// Harness process
// ---------------------------------------------------------------------------

struct Harness {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

impl Harness {
    async fn spawn() -> Self {
        let jiti = std::env::var("HOOT_INTEROP_JITI").expect("set by scripts/test-interop.sh");
        let script =
            std::env::var("HOOT_INTEROP_HARNESS").expect("set by scripts/test-interop.sh");
        let repo = std::env::var("HOOT_REPO").unwrap_or_else(|_| ".".to_string());
        let mut child = Command::new(jiti)
            .arg(script)
            .current_dir(repo)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true)
            .spawn()
            .expect("spawn harness");
        let stdin = child.stdin.take().unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        Self {
            child,
            stdin,
            stdout,
            next_id: 0,
        }
    }

    async fn call(&mut self, cmd: &str, params: Value) -> Result<Value, String> {
        self.next_id += 1;
        let id = self.next_id;
        let line = format!("{}\n", json!({ "id": id, "cmd": cmd, "params": params }));
        self.stdin.write_all(line.as_bytes()).await.unwrap();
        self.stdin.flush().await.unwrap();
        let mut response = String::new();
        self.stdout.read_line(&mut response).await.unwrap();
        let parsed: Value = serde_json::from_str(&response)
            .unwrap_or_else(|_| panic!("bad harness response: {response:?}"));
        if parsed["ok"] == true {
            Ok(parsed["result"].clone())
        } else {
            Err(parsed["error"].as_str().unwrap_or("harness error").to_string())
        }
    }

    async fn ok(&mut self, cmd: &str, params: Value) -> Value {
        self.call(cmd, params)
            .await
            .unwrap_or_else(|error| panic!("harness {cmd} failed: {error}"))
    }

    async fn shutdown(mut self) {
        let _ = self.call("shutdown_all", json!({})).await;
        let _ = self.child.kill().await;
    }
}

async fn wait_for(label: &str, ms: u64, mut cond: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_millis(ms);
    loop {
        if cond() {
            return;
        }
        if Instant::now() > deadline {
            panic!("timed out waiting for {label}");
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

// ---------------------------------------------------------------------------
// Test identity and a rustls transport speaking the native channel contract
// ---------------------------------------------------------------------------

struct TestIdentity {
    signing: SigningKey,
    public_key: Vec<u8>,
    certificate: Vec<u8>,
    fingerprint: String,
}

impl TestIdentity {
    fn new() -> Self {
        loop {
            let mut bytes = [0u8; 32];
            getrandom::getrandom(&mut bytes).unwrap();
            let Ok(signing) = SigningKey::from_slice(&bytes) else {
                continue;
            };
            let verifying = VerifyingKey::from(&signing);
            let public_key = verifying.to_encoded_point(false).as_bytes().to_vec();
            let mut random = [0u8; 16];
            getrandom::getrandom(&mut random).unwrap();
            let signing_for_cert = signing.clone();
            let certificate = hoot_mobile_core::crypto::certificate::make_certificate(
                &public_key,
                &random,
                move |tbs| {
                    let signature: Signature = signing_for_cert.sign(tbs);
                    Ok(signature.to_der().as_bytes().to_vec())
                },
                "Hoot",
                chrono::Utc::now(),
            )
            .unwrap();
            let fingerprint = hoot_mobile_core::crypto::fingerprint::fingerprint_of(&certificate);
            return Self {
                signing,
                public_key,
                certificate,
                fingerprint,
            };
        }
    }
}

#[derive(Debug)]
struct PinnedVerifier {
    expected: Option<String>,
    schemes: WebPkiSupportedAlgorithms,
}

impl ServerCertVerifier for PinnedVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, TlsError> {
        if let Some(expected) = &self.expected {
            let shown = hoot_mobile_core::crypto::fingerprint::fingerprint_of(end_entity.as_ref());
            if &shown != expected {
                return Err(TlsError::General("wrong-fingerprint".to_string()));
            }
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        verify_tls12_signature(message, cert, dss, &self.schemes)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        verify_tls13_signature(message, cert, dss, &self.schemes)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.schemes.supported_schemes()
    }
}

#[derive(Debug)]
struct P256Signer {
    key: SigningKey,
}

impl Signer for P256Signer {
    fn sign(&self, message: &[u8]) -> Result<Vec<u8>, TlsError> {
        let signature: Signature = self.key.sign(message);
        Ok(signature.to_der().as_bytes().to_vec())
    }

    fn scheme(&self) -> SignatureScheme {
        SignatureScheme::ECDSA_NISTP256_SHA256
    }
}

#[derive(Debug)]
struct P256RustlsKey {
    key: SigningKey,
}

impl RustlsSigningKey for P256RustlsKey {
    fn choose_scheme(&self, offered: &[SignatureScheme]) -> Option<Box<dyn Signer>> {
        offered
            .contains(&SignatureScheme::ECDSA_NISTP256_SHA256)
            .then(|| {
                Box::new(P256Signer {
                    key: self.key.clone(),
                }) as Box<dyn Signer>
            })
    }

    fn algorithm(&self) -> rustls::SignatureAlgorithm {
        rustls::SignatureAlgorithm::ECDSA
    }
}

#[derive(Debug)]
struct IdentityResolver {
    certified: Arc<CertifiedKey>,
}

impl ResolvesClientCert for IdentityResolver {
    fn resolve(
        &self,
        _root_hint_subjects: &[&[u8]],
        _sigschemes: &[SignatureScheme],
    ) -> Option<Arc<CertifiedKey>> {
        Some(self.certified.clone())
    }

    fn has_certs(&self) -> bool {
        true
    }
}

struct InteropTransport {
    identity: Arc<TestIdentity>,
}

impl InteropTransport {
    fn certified_key(&self) -> Arc<CertifiedKey> {
        Arc::new(CertifiedKey::new(
            vec![CertificateDer::from(self.identity.certificate.clone())],
            Arc::new(P256RustlsKey {
                key: self.identity.signing.clone(),
            }),
        ))
    }

}

#[async_trait::async_trait]
impl Transport for InteropTransport {
    async fn open(
        &self,
        request: TlsOpenRequest,
        listener: Arc<dyn TlsChannelListener>,
    ) -> TlsOpenOutcome {
        match self.open_inner(request, listener).await {
            Ok((channel, fingerprint, binding)) => TlsOpenOutcome::Opened {
                channel,
                fingerprint,
                binding,
            },
            Err(error) => TlsOpenOutcome::Failed { error },
        }
    }
}

impl InteropTransport {
    async fn open_inner(
        &self,
        request: TlsOpenRequest,
        listener: Arc<dyn TlsChannelListener>,
    ) -> Result<(Arc<dyn NativeTlsChannel>, String, Vec<u8>), TlsOpenError> {
        #[allow(deprecated)]
        let provider = Arc::new(ring_provider::default_provider());
        let verifier = Arc::new(PinnedVerifier {
            expected: request.expected_fingerprint.clone(),
            schemes: provider.signature_verification_algorithms,
        });
        let mut config = rustls::ClientConfig::builder_with_provider(provider)
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|_| TlsOpenError::Unreachable)?
            .dangerous()
            .with_custom_certificate_verifier(verifier)
            .with_client_cert_resolver(Arc::new(IdentityResolver {
                certified: self.certified_key(),
            }));
        config.alpn_protocols = vec![request.alpn.as_bytes().to_vec()];
        let connector = tokio_rustls::TlsConnector::from(Arc::new(config));
        let sni_host = request
            .server_name
            .clone()
            .unwrap_or_else(|| request.host.clone());
        let server_name =
            ServerName::try_from(sni_host).map_err(|_| TlsOpenError::Unreachable)?;
        let tcp = match tokio::time::timeout(
            Duration::from_secs(10),
            tokio::net::TcpStream::connect((request.host.as_str(), request.port)),
        )
        .await
        {
            Err(_) => return Err(TlsOpenError::Unreachable),
            Ok(Err(error)) => {
                return Err(match error.kind() {
                    std::io::ErrorKind::ConnectionRefused => TlsOpenError::NotSharing,
                    _ => TlsOpenError::Unreachable,
                })
            }
            Ok(Ok(tcp)) => tcp,
        };
        let mut tls = match connector.connect(server_name, tcp).await {
            Ok(tls) => tls,
            Err(error) => {
                let text = format!("{error:?} {error}");
                if text.contains("wrong-fingerprint") {
                    return Err(TlsOpenError::WrongComputer);
                }
                return Err(match error.kind() {
                    std::io::ErrorKind::ConnectionRefused => TlsOpenError::NotSharing,
                    _ => TlsOpenError::NotHoot,
                });
            }
        };
        {
            let (_, connection) = tls.get_ref();
            if connection.alpn_protocol() != Some(request.alpn.as_bytes()) {
                return Err(TlsOpenError::NotHoot);
            }
        }
        let certs = tls
            .get_ref()
            .1
            .peer_certificates()
            .ok_or(TlsOpenError::NotHoot)?;
        let first = certs.first().ok_or(TlsOpenError::NotHoot)?;
        let fingerprint = hoot_mobile_core::crypto::fingerprint::fingerprint_of(first.as_ref());
        let mut binding = [0u8; 32];
        tls.get_mut()
            .1
            .export_keying_material(&mut binding, b"EXPORTER-Channel-Binding", None)
            .map_err(|_| TlsOpenError::NotHoot)?;
        let (read_half, write_half) = tokio::io::split(tls);
        let channel = InteropChannel::new(listener, read_half, write_half);
        Ok((channel, fingerprint, binding.to_vec()))
    }
}

struct InteropChannel {
    listener: Arc<dyn TlsChannelListener>,
    tx: Mutex<Option<mpsc::UnboundedSender<Vec<u8>>>>,
    closed: Arc<AtomicBool>,
    notified: Arc<AtomicBool>,
    max_line: Arc<AtomicUsize>,
    started: AtomicBool,
    read_half: Mutex<Option<tokio::io::ReadHalf<tokio_rustls::client::TlsStream<tokio::net::TcpStream>>>>,
    reader: Mutex<Option<tokio::task::JoinHandle<()>>>,
}

impl InteropChannel {
    #[allow(clippy::new_ret_no_self)]
    fn new(
        listener: Arc<dyn TlsChannelListener>,
        read_half: tokio::io::ReadHalf<tokio_rustls::client::TlsStream<tokio::net::TcpStream>>,
        mut write_half: tokio::io::WriteHalf<tokio_rustls::client::TlsStream<tokio::net::TcpStream>>,
    ) -> Arc<dyn NativeTlsChannel> {
        let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
        let closed = Arc::new(AtomicBool::new(false));
        let writer_closed = closed.clone();
        tokio::spawn(async move {
            while let Some(bytes) = rx.recv().await {
                if writer_closed.load(Ordering::SeqCst) {
                    break;
                }
                if write_half.write_all(&bytes).await.is_err() {
                    break;
                }
                let _ = write_half.flush().await;
            }
        });
        Arc::new(Self {
            listener,
            tx: Mutex::new(Some(tx)),
            closed,
            notified: Arc::new(AtomicBool::new(false)),
            max_line: Arc::new(AtomicUsize::new(usize::MAX)),
            started: AtomicBool::new(false),
            read_half: Mutex::new(Some(read_half)),
            reader: Mutex::new(None),
        })
    }

    fn notify_closed(&self) {
        if !self.notified.swap(true, Ordering::SeqCst) {
            self.listener.on_closed();
        }
    }
}

impl NativeTlsChannel for InteropChannel {
    fn start_reading(&self) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        let Some(mut read_half) = self.read_half.lock().unwrap().take() else {
            return;
        };
        let listener = self.listener.clone();
        let closed = self.closed.clone();
        let notified = self.notified.clone();
        let max_line = self.max_line.clone();
        let handle = tokio::spawn(async move {
            let mut pending: Vec<u8> = Vec::new();
            let mut buffer = [0u8; 8192];
            loop {
                match read_half.read(&mut buffer).await {
                    Ok(0) | Err(_) => break,
                    Ok(count) => {
                        pending.extend_from_slice(&buffer[..count]);
                        while let Some(at) = pending.iter().position(|byte| *byte == b'\n') {
                            let line: Vec<u8> = pending.drain(..at + 1).collect();
                            let line = &line[..line.len() - 1];
                            let text = String::from_utf8_lossy(line);
                            let text = text.strip_suffix('\r').unwrap_or(&text).to_string();
                            listener.on_line(text);
                        }
                        if pending.len() > max_line.load(Ordering::SeqCst) {
                            break;
                        }
                    }
                }
            }
            closed.store(true, Ordering::SeqCst);
            if !notified.swap(true, Ordering::SeqCst) {
                listener.on_closed();
            }
        });
        *self.reader.lock().unwrap() = Some(handle);
    }

    fn set_max_line(&self, max_bytes: u32) {
        self.max_line.store(max_bytes as usize, Ordering::SeqCst);
    }

    fn send_line(&self, line: String) {
        if self.closed.load(Ordering::SeqCst) {
            return;
        }
        let mut bytes = line.into_bytes();
        bytes.push(b'\n');
        if let Some(tx) = self.tx.lock().unwrap().as_ref() {
            let _ = tx.send(bytes);
        }
    }

    fn close_connection(&self) {
        if !self.closed.swap(true, Ordering::SeqCst) {
            if let Some(handle) = self.reader.lock().unwrap().take() {
                handle.abort();
            }
            self.tx.lock().unwrap().take();
        }
        self.notify_closed();
    }
}

// ---------------------------------------------------------------------------
// The engine's native platform for interop: identity and TLS from this test
// ---------------------------------------------------------------------------

struct InteropPlatform {
    identity: Arc<TestIdentity>,
    transport: Arc<InteropTransport>,
    storage_dir: String,
}

#[async_trait::async_trait]
impl NativePlatform for InteropPlatform {
    fn identity_snapshot(&self) -> Result<IdentitySnapshot, PlatformError> {
        Ok(IdentitySnapshot {
            public_key: self.identity.public_key.clone(),
            certificate_der: Some(self.identity.certificate.clone()),
        })
    }

    fn sign_identity(&self, tbs_der: Vec<u8>) -> Result<Vec<u8>, PlatformError> {
        let signature: Signature = self.identity.signing.sign(&tbs_der);
        Ok(signature.to_der().as_bytes().to_vec())
    }

    fn store_certificate(&self, _der: Vec<u8>) -> Result<(), PlatformError> {
        Ok(())
    }

    fn reset_identity(&self) -> Result<(), PlatformError> {
        Ok(())
    }

    async fn open_tls(
        &self,
        request: TlsOpenRequest,
        listener: Arc<dyn TlsChannelListener>,
    ) -> TlsOpenOutcome {
        self.transport.open(request, listener).await
    }

    fn storage_dir(&self) -> String {
        self.storage_dir.clone()
    }

    fn device_name(&self) -> String {
        "Levi’s iPhone".to_string()
    }

    fn preferred_locales(&self) -> Vec<String> {
        vec!["en-US".to_string()]
    }
}

#[derive(Default)]
struct Collector {
    events: Mutex<Vec<UiInvalidation>>,
}

impl HootObserver for Collector {
    fn on_invalidations(&self, events: Vec<UiInvalidation>) {
        self.events.lock().unwrap().extend(events);
    }
}

impl Collector {
    fn take(&self) -> Vec<UiInvalidation> {
        std::mem::take(&mut *self.events.lock().unwrap())
    }
}

fn temp_dir(tag: &str) -> String {
    let dir = std::env::temp_dir().join(format!(
        "hoot-interop-core-{tag}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir.to_string_lossy().to_string()
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn from_b64(text: &str) -> Vec<u8> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(text)
        .unwrap()
}

fn harness_env_ready() -> bool {
    std::env::var("HOOT_INTEROP_JITI").is_ok() && std::env::var("HOOT_INTEROP_HARNESS").is_ok()
}

// ---------------------------------------------------------------------------
// The test
// ---------------------------------------------------------------------------

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn desktop_interop() {
    if !harness_env_ready() {
        eprintln!("skipping interop: run through scripts/test-interop.sh");
        return;
    }
    let mut harness = Harness::spawn().await;
    constants_match(&mut harness).await;
    certificate_is_accepted_by_node(&mut harness).await;
    cpace_matches_node(&mut harness).await;
    pairing_direct_and_failures(&mut harness).await;
    pairing_by_link_and_relay(&mut harness).await;
    engine_full_session(&mut harness).await;
    harness.shutdown().await;
}

async fn constants_match(harness: &mut Harness) {
    let c = harness.ok("constants", json!({})).await;
    assert_eq!(c["PROTOCOL_VERSION"], PROTOCOL_VERSION);
    assert_eq!(c["SESSION_PROTOCOL"], SESSION_PROTOCOL);
    assert_eq!(c["PAIRING_PROTOCOL"], PAIRING_PROTOCOL);
    assert_eq!(c["MAX_SESSION_LINE"], MAX_SESSION_LINE);
    assert_eq!(c["MAX_GREETING_LINE"], MAX_GREETING_LINE);
    assert_eq!(c["GREETING_TIMEOUT_MS"], GREETING_TIMEOUT_MS);
    assert_eq!(c["CALL_TIMEOUT_MS"], CALL_TIMEOUT_MS);
    assert_eq!(c["PING_INTERVAL_MS"], PING_INTERVAL_MS);
    assert_eq!(c["IDLE_TIMEOUT_MS"], IDLE_TIMEOUT_MS);
    assert_eq!(c["MAX_NAME_LENGTH"], MAX_NAME_LENGTH);
    assert_eq!(c["MAX_LISTED"], MAX_LISTED);
    assert_eq!(c["DEFAULT_REMOTE_PORT"], DEFAULT_REMOTE_PORT);
    assert_eq!(c["DEFAULT_RELAY_PORT"], DEFAULT_RELAY_PORT);
    assert_eq!(c["CHAT_VIEW_ROWS"], CHAT_VIEW_ROWS);
    assert_eq!(c["MAX_CHAT_VIEW_ROWS"], MAX_CHAT_VIEW_ROWS);
    assert_eq!(c["SHORT_TURN_MS"], SHORT_TURN_MS);
    let events: Vec<&str> = c["HOST_EVENTS"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(events, HOST_EVENTS);
    let untimed: Vec<&str> = c["UNTIMED_HOST_CALLS"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(untimed, UNTIMED_HOST_CALLS);
    let modes: Vec<&str> = c["PLAN_MODES"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(modes, ["default", "acceptEdits", "auto", "bypassPermissions"]);
}

async fn certificate_is_accepted_by_node(harness: &mut Harness) {
    let identity = TestIdentity::new();
    let result = harness
        .ok(
            "host.verify_cert",
            json!({ "derBase64": b64(&identity.certificate) }),
        )
        .await;
    assert_eq!(result["selfSigned"], true);
    assert_eq!(result["fingerprint"], identity.fingerprint);
    assert!(result["subject"].as_str().unwrap().contains("CN=Hoot"));
    assert!(result["validTo"].as_str().unwrap().contains("9999"));
}

async fn cpace_matches_node(harness: &mut Harness) {
    let prs = b"482913";
    let ci = [7u8; 32];
    let sid: &[u8] = b"";
    let started = harness
        .ok(
            "cpace.start",
            json!({
                "prsBase64": b64(prs),
                "ciBase64": b64(&ci),
                "sidBase64": b64(sid),
            }),
        )
        .await;
    let desktop_share = from_b64(started["shareBase64"].as_str().unwrap());
    let mut seed = 0u8;
    let party = hoot_mobile_core::crypto::cpace::cpace_start(prs, &ci, |length| {
        seed = seed.wrapping_add(1);
        Ok(vec![seed; length])
    }, sid)
    .unwrap();
    let rust_share = party.share.to_vec();
    let secret = party.secret_with(&desktop_share).unwrap();
    let client_ad = b"client-ad";
    let host_ad = b"host-ad";
    let key = hoot_mobile_core::crypto::cpace::cpace_key(
        &secret,
        &rust_share,
        client_ad,
        &desktop_share,
        host_ad,
        sid,
    );
    let finished = harness
        .ok(
            "cpace.finish",
            json!({
                "id": started["id"],
                "otherShareBase64": b64(&rust_share),
                "initiatorShareBase64": b64(&rust_share),
                "initiatorAdBase64": b64(client_ad),
                "responderShareBase64": b64(&desktop_share),
                "responderAdBase64": b64(host_ad),
                "sidBase64": b64(sid),
            }),
        )
        .await;
    assert_eq!(from_b64(finished["secretBase64"].as_str().unwrap()), secret.to_vec());
    assert_eq!(from_b64(finished["keyBase64"].as_str().unwrap()), key.to_vec());
}

fn transport(identity: &Arc<TestIdentity>) -> Arc<dyn Transport> {
    Arc::new(InteropTransport {
        identity: identity.clone(),
    })
}

fn options(identity: &TestIdentity, code: &str) -> PairingOptions {
    PairingOptions {
        code: code.to_string(),
        name: "Levi’s iPhone".to_string(),
        fingerprint: identity.fingerprint.clone(),
    }
}

fn wrong_code(code: &str) -> String {
    if code == "000000" {
        "000001".to_string()
    } else {
        "000000".to_string()
    }
}

async fn pairing_direct_and_failures(harness: &mut Harness) {
    let identity = Arc::new(TestIdentity::new());
    let host = harness.ok("host.start", json!({})).await;
    let port = host["port"].as_u64().unwrap() as u16;
    let code = host["code"].as_str().unwrap().to_string();
    let host_fp = host["fingerprint"].as_str().unwrap().to_string();
    let host_id = host["id"].as_str().unwrap().to_string();

    // Pairs with the code the computer shows, and the computer lists the phone.
    let place = PairingPlace {
        hosts: vec!["127.0.0.1".to_string()],
        port,
        fingerprint: None,
        relay: None,
    };
    let started = std::time::SystemTime::now();
    let paired = pair_at(
        transport(&identity),
        &place,
        &options(&identity, &code),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .unwrap();
    assert_eq!(paired.host_name, "Mac mini");
    assert_eq!(paired.fingerprint, host_fp);
    assert_eq!(paired.host.as_deref(), Some("127.0.0.1"));
    assert!(started.elapsed().unwrap().as_secs() < 15);
    let state = harness.ok("host.state", json!({ "host": host_id })).await;
    assert_eq!(
        state["paired"],
        json!([{ "id": identity.fingerprint, "name": "Levi’s iPhone", "connected": false }])
    );
    assert!(state["sharing"]["pairing"].is_null());

    // Says the code was wrong, and pairs nothing.
    let host2 = harness.ok("host.start", json!({})).await;
    let port2 = host2["port"].as_u64().unwrap() as u16;
    let code2 = host2["code"].as_str().unwrap().to_string();
    let host2_id = host2["id"].as_str().unwrap().to_string();
    let place2 = PairingPlace {
        hosts: vec!["127.0.0.1".to_string()],
        port: port2,
        fingerprint: None,
        relay: None,
    };
    let wrong = wrong_code(&code2);
    let error = pair_at(
        transport(&identity),
        &place2,
        &options(&identity, &wrong),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(error, PairError::Failure(PairingFailure::WrongCode));
    let state2 = harness.ok("host.state", json!({ "host": host2_id })).await;
    assert_eq!(state2["paired"], json!([]));

    // Locked after too many wrong codes, then even the right code is refused.
    let mut locked = false;
    for _ in 0..8 {
        let error = pair_at(
            transport(&identity),
            &place2,
            &options(&identity, &wrong),
            hoot_mobile_core::crypto::cpace::random_bytes,
        )
        .await
        .err()
        .unwrap();
        let state2 = harness.ok("host.state", json!({ "host": host2_id })).await;
        if state2["sharing"]["pairing"] == "locked" {
            assert_eq!(error, PairError::Failure(PairingFailure::Locked));
            locked = true;
            break;
        }
    }
    assert!(locked, "host never locked pairing");
    let error = pair_at(
        transport(&identity),
        &place2,
        &options(&identity, &code2),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(error, PairError::Failure(PairingFailure::Locked));

    // Expired once pairing was closed.
    let host3 = harness.ok("host.start", json!({})).await;
    let port3 = host3["port"].as_u64().unwrap() as u16;
    let code3 = host3["code"].as_str().unwrap().to_string();
    let host3_id = host3["id"].as_str().unwrap().to_string();
    harness
        .ok("host.stop_pairing", json!({ "host": host3_id }))
        .await;
    let place3 = PairingPlace {
        hosts: vec!["127.0.0.1".to_string()],
        port: port3,
        fingerprint: None,
        relay: None,
    };
    let error = pair_at(
        transport(&identity),
        &place3,
        &options(&identity, &code3),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(error, PairError::Failure(PairingFailure::Expired));

    // Pinned to another fingerprint: wrong computer, and no code is spent.
    let host4 = harness.ok("host.start", json!({})).await;
    let port4 = host4["port"].as_u64().unwrap() as u16;
    let code4 = host4["code"].as_str().unwrap().to_string();
    let host4_id = host4["id"].as_str().unwrap().to_string();
    let pinned = PairingPlace {
        hosts: vec!["127.0.0.1".to_string()],
        port: port4,
        fingerprint: Some("f".repeat(64)),
        relay: None,
    };
    let error = pair_at(
        transport(&identity),
        &pinned,
        &options(&identity, &code4),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(error, PairError::Open(OpenError::WrongComputer));
    let state4 = harness.ok("host.state", json!({ "host": host4_id })).await;
    assert_eq!(state4["paired"], json!([]));
    assert!(state4["sharing"]["pairing"]["code"].is_string());

    for id in [&host_id, &host2_id, &host3_id, &host4_id] {
        harness.ok("host.shutdown", json!({ "host": id })).await;
    }
}

async fn pairing_by_link_and_relay(harness: &mut Harness) {
    let identity = Arc::new(TestIdentity::new());
    let host = harness.ok("host.start", json!({})).await;
    let host_id = host["id"].as_str().unwrap().to_string();
    let host_fp = host["fingerprint"].as_str().unwrap().to_string();

    // Pairs by the QR link at whichever of the computer's addresses answers.
    let link_info = harness
        .ok("host.pairing_link", json!({ "host": host_id }))
        .await;
    let target = read_pairing_link(link_info["link"].as_str().unwrap()).unwrap();
    assert_eq!(target.code, link_info["code"]);
    let place = PairingPlace {
        hosts: vec!["nowhere.invalid".to_string(), "127.0.0.1".to_string()],
        port: target.port,
        fingerprint: Some(target.fingerprint.clone()),
        relay: target.relay.clone(),
    };
    let paired = pair_at(
        transport(&identity),
        &place,
        &options(&identity, &target.code),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .unwrap();
    assert_eq!(paired.host.as_deref(), Some("127.0.0.1"));
    assert_eq!(paired.fingerprint, host_fp);
    harness.ok("host.shutdown", json!({ "host": host_id })).await;

    // Through the relay while no address of the computer answers.
    let identity = Arc::new(TestIdentity::new());
    let host = harness.ok("host.start", json!({})).await;
    let host_id = host["id"].as_str().unwrap().to_string();
    let relay = harness.ok("host.relay_on", json!({ "host": host_id })).await;
    let link_info = harness
        .ok("host.pairing_link", json!({ "host": host_id }))
        .await;
    let target = read_pairing_link(link_info["link"].as_str().unwrap()).unwrap();
    assert!(target.relay.is_some());
    let place = PairingPlace {
        hosts: vec!["nowhere.invalid".to_string()],
        port: target.port,
        fingerprint: Some(target.fingerprint.clone()),
        relay: target.relay.clone(),
    };
    let paired = pair_at(
        transport(&identity),
        &place,
        &options(&identity, &target.code),
        hoot_mobile_core::crypto::cpace::random_bytes,
    )
    .await
    .unwrap();
    assert_eq!(paired.host, None);
    assert_eq!(paired.fingerprint, host["fingerprint"].as_str().unwrap());
    assert_eq!(relay["ok"], true);
    harness.ok("host.shutdown", json!({ "host": host_id })).await;
}

async fn engine_full_session(harness: &mut Harness) {
    let identity = Arc::new(TestIdentity::new());
    let transport_impl = Arc::new(InteropTransport {
        identity: identity.clone(),
    });
    let storage = temp_dir("engine");
    let platform = Arc::new(InteropPlatform {
        identity: identity.clone(),
        transport: transport_impl.clone(),
        storage_dir: storage.clone(),
    });
    let collector = Arc::new(Collector::default());
    let engine = HootEngine::new(platform.clone(), collector.clone());
    let host = harness.ok("host.start", json!({})).await;
    let port = host["port"].as_u64().unwrap() as u16;
    let code = host["code"].as_str().unwrap().to_string();
    let host_id = host["id"].as_str().unwrap().to_string();
    let host_fp = host["fingerprint"].as_str().unwrap().to_string();

    // Pairing through the engine saves the computer and connects it.
    let outcome = engine
        .pair_by_address(format!("127.0.0.1:{port}"), code.clone())
        .await;
    let computer_id = match outcome {
        PairOutcome::Ok { computer_id } => computer_id,
        PairOutcome::Failed { error, address } => panic!("pair failed: {error} at {address}"),
    };
    assert_eq!(computer_id, host_fp);
    let snapshot = engine.app_snapshot();
    assert_eq!(snapshot.active_computer.as_ref().unwrap().id, host_fp);
    assert_eq!(snapshot.active_computer.as_ref().unwrap().name, "Mac mini");
    assert_eq!(snapshot.language, "en");

    wait_for("connected", 8_000, || {
        engine
            .home_snapshot(computer_id.clone())
            .is_some_and(|home| home.link == "connected")
    })
    .await;
    wait_for("projects listed", 8_000, || {
        engine
            .home_snapshot(computer_id.clone())
            .is_some_and(|home| home.places.iter().any(|place| place.name == "api-server"))
    })
    .await;
    let home = engine.home_snapshot(computer_id.clone()).unwrap();
    assert_eq!(home.name, "Mac mini");
    assert!(home.link_text.is_none());
    assert!(!home.old_hoot);

    // Chat view support is checked on connect; then the chat opens.
    wait_for("chat views checked", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| chat.chat_supported == Some(true))
    })
    .await;
    engine.open_chat(computer_id.clone(), "s1".to_string());
    wait_for_calls(harness, &host_id, |calls| {
        calls["open"]
            .as_array()
            .is_some_and(|list| list.contains(&json!(["s1", 400])))
    })
    .await;

    // Streamed rows and turn state show up in the projected snapshot.
    harness
        .ok(
            "host.take",
            json!({
                "host": host_id,
                "sessionId": "s1",
                "events": [
                    { "type": "rows", "rows": [
                        { "id": "u1", "role": "user", "text": "Hi" },
                        { "id": "a1", "role": "assistant", "text": "Hello" }
                    ], "reset": true, "earlier": false },
                    { "type": "state", "status": "busy", "since": 1000, "waitingFor": null, "turn": "t1" }
                ]
            }),
        )
        .await;
    wait_for("chat rows", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| {
                chat.tool.as_deref() == Some("claude")
                    && chat.status == "busy"
                    && chat.has_rows
                    && chat.entries.len() >= 2
            })
    })
    .await;
    let chat = engine.chat_snapshot(computer_id.clone(), "s1".to_string()).unwrap();
    assert!(chat.supported);
    assert_eq!(chat.tool_id, "claude");
    match &chat.entries[0] {
        UiEntry::Message { text, pictures, sending, .. } => {
            assert_eq!(text, "Hi");
            assert!(pictures.is_empty());
            assert!(!sending);
        }
        other => panic!("expected message first, got {other:?}"),
    }
    match &chat.entries[1] {
        UiEntry::Prose { blocks, .. } => {
            assert!(matches!(blocks.first(), Some(MdBlock::Paragraph { .. })));
        }
        other => panic!("expected prose second, got {other:?}"),
    }

    // Sending: optimistic message, then echoed; draft cleared.
    engine.set_draft(computer_id.clone(), "s1".to_string(), "Hello".to_string());
    let sent = engine
        .send_message(computer_id.clone(), "s1".to_string(), "Hello".to_string())
        .await;
    assert!(sent);
    let calls = harness.ok("host.calls", json!({ "host": host_id })).await;
    assert!(calls["send"]
        .as_array()
        .unwrap()
        .contains(&json!(["s1", "Hello"])));
    let chat = engine.chat_snapshot(computer_id.clone(), "s1".to_string()).unwrap();
    assert_eq!(chat.composer.as_ref().unwrap().draft, "");
    assert!(chat
        .composer
        .as_ref()
        .unwrap()
        .waiting
        .iter()
        .any(|message| message.text == "Hello" && !message.can_go));
    harness
        .ok(
            "host.take",
            json!({
                "host": host_id,
                "sessionId": "s1",
                "events": [
                    { "type": "rows", "rows": [
                        { "id": "u2", "role": "user", "text": "Hello" }
                    ], "reset": false, "earlier": false }
                ]
            }),
        )
        .await;
    wait_for("echoed message clears waiting", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| {
                chat.entries.iter().any(|entry| matches!(
                    entry,
                    UiEntry::Message { text, sending: false, .. } if text == "Hello"
                )) && !chat
                    .composer
                    .as_ref()
                    .unwrap()
                    .waiting
                    .iter()
                    .any(|message| message.text == "Hello")
            })
    })
    .await;

    // Retracting to the draft and stopping return text to the composer.
    engine
        .retract_message(
            computer_id.clone(),
            "s1".to_string(),
            "Later".to_string(),
            true,
        )
        .await;
    let calls = harness.ok("host.calls", json!({ "host": host_id })).await;
    assert!(calls["retract"]
        .as_array()
        .unwrap()
        .contains(&json!(["s1", "Later"])));
    let chat = engine.chat_snapshot(computer_id.clone(), "s1".to_string()).unwrap();
    assert_eq!(chat.composer.as_ref().unwrap().draft, "Later");
    engine.stop_turn(computer_id.clone(), "s1".to_string()).await;
    let calls = harness.ok("host.calls", json!({ "host": host_id })).await;
    assert!(calls["stop"].as_array().unwrap().contains(&json!(["s1"])));
    let chat = engine.chat_snapshot(computer_id.clone(), "s1".to_string()).unwrap();
    assert_eq!(chat.composer.as_ref().unwrap().draft, "unread line\n\nLater");

    // Answering an ask, listing commands, changing settings and compacting.
    engine.answer_ask(
        computer_id.clone(),
        "s1".to_string(),
        3,
        UiAnswer {
            allow: true,
            always: None,
            answers: HashMap::from([("Which?".to_string(), "This".to_string())]),
            mode: None,
        },
    );
    let commands = engine
        .list_commands(computer_id.clone(), "s1".to_string())
        .await;
    assert_eq!(commands.len(), 1);
    assert_eq!(commands[0].name, "compact");
    assert_eq!(commands[0].description, "Compact the chat");
    assert!(
        engine
            .change_mode(computer_id.clone(), "s1".to_string(), "acceptEdits".to_string())
            .await
    );
    assert!(engine.compact(computer_id.clone(), "s1".to_string()).await);
    let calls = harness.ok("host.calls", json!({ "host": host_id })).await;
    assert!(calls["answer"].as_array().unwrap().contains(&json!([
        "s1",
        3,
        { "allow": true, "answers": { "Which?": "This" } }
    ])));
    assert!(calls["commands"].as_array().unwrap().contains(&json!(["s1"])));
    assert!(calls["change"]
        .as_array()
        .unwrap()
        .contains(&json!(["s1", { "mode": "acceptEdits" }])));
    assert!(calls["compact"].as_array().unwrap().contains(&json!(["s1"])));
    // The answered ask hides its card immediately.
    let chat = engine.chat_snapshot(computer_id.clone(), "s1".to_string()).unwrap();
    assert!(chat.entries.iter().all(|entry| !matches!(
        entry,
        UiEntry::Approval(_) | UiEntry::Questions(_)
    )));

    // Loading earlier rows asks for more, and a resume re-opens the chat.
    engine.load_earlier(computer_id.clone(), "s1".to_string());
    wait_for_calls(harness, &host_id, |calls| {
        calls["open"]
            .as_array()
            .unwrap()
            .contains(&json!(["s1", 800]))
    })
    .await;

    // Approval, plan and questions cards project from the live asks.
    harness
        .ok(
            "host.take",
            json!({
                "host": host_id,
                "sessionId": "s1",
                "events": [
                    { "type": "state", "status": "waiting", "since": 2000, "waitingFor": "permission prompt", "turn": "t2" },
                    { "type": "asks", "asks": [{
                        "id": 5, "tool": "Bash",
                        "input": { "command": "ls", "description": "List" },
                        "agent": null, "suggestions": []
                    }] }
                ]
            }),
        )
        .await;
    wait_for("approval card", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| {
                chat.status == "waiting"
                    && chat.awaits_text.is_some()
                    && chat
                        .entries
                        .iter()
                        .any(|entry| matches!(entry, UiEntry::Approval(_)))
            })
    })
    .await;
    harness
        .ok(
            "host.take",
            json!({
                "host": host_id,
                "sessionId": "s1",
                "events": [
                    { "type": "asks", "asks": [{
                        "id": 6, "tool": "ExitPlanMode",
                        "input": { "plan": "# Plan\n\nDo it." },
                        "agent": null, "suggestions": []
                    }] }
                ]
            }),
        )
        .await;
    wait_for("plan card", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| {
                chat.entries.iter().any(|entry| match entry {
                    UiEntry::Plan(plan) => {
                        plan.ask.as_ref().is_some_and(|ask| ask.ask_id == 6)
                            && !plan.blocks.is_empty()
                    }
                    _ => false,
                })
            })
    })
    .await;
    harness
        .ok(
            "host.take",
            json!({
                "host": host_id,
                "sessionId": "s1",
                "events": [
                    { "type": "asks", "asks": [{
                        "id": 7, "tool": "AskUserQuestion",
                        "input": { "questions": [{
                            "question": "Which?",
                            "header": "Pick",
                            "multiSelect": false,
                            "options": [
                                { "label": "A (Recommended)", "description": "" },
                                { "label": "B", "description": "" }
                            ]
                        }] },
                        "agent": null, "suggestions": []
                    }] }
                ]
            }),
        )
        .await;
    wait_for("questions card", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| {
                chat.entries.iter().any(|entry| match entry {
                    UiEntry::Questions(card) => {
                        card.asking
                            && card.ask_id == Some(7)
                            && card.questions.len() == 1
                            && card.questions[0].options[0].is_recommended
                            && card.questions[0].options[0].shown_label == "A"
                    }
                    _ => false,
                })
            })
    })
    .await;
    harness
        .ok(
            "host.take",
            json!({
                "host": host_id,
                "sessionId": "s1",
                "events": [
                    { "type": "asks", "asks": [] },
                    { "type": "state", "status": "idle", "since": 3000, "waitingFor": null, "turn": null }
                ]
            }),
        )
        .await;
    wait_for("idle after cards", 5_000, || {
        engine
            .chat_snapshot(computer_id.clone(), "s1".to_string())
            .is_some_and(|chat| {
                chat.status == "idle"
                    && chat.entries.iter().all(|entry| !matches!(
                        entry,
                        UiEntry::Approval(_) | UiEntry::Plan(_) | UiEntry::Questions(_)
                    ))
            })
    })
    .await;

    // Pausing the app closes the connection and chat; resuming re-opens it.
    engine.set_active(false);
    wait_for("offline after pause", 5_000, || {
        engine
            .home_snapshot(computer_id.clone())
            .is_some_and(|home| home.link == "offline")
    })
    .await;
    let state = harness.ok("host.state", json!({ "host": host_id })).await;
    assert!(state["left"].as_array().unwrap().iter().any(|viewer| {
        viewer
            .as_str()
            .is_some_and(|text| text.starts_with(&format!("{}:", identity.fingerprint)))
    }));
    engine.set_active(true);
    wait_for("reconnected after resume", 8_000, || {
        engine
            .home_snapshot(computer_id.clone())
            .is_some_and(|home| home.link == "connected")
    })
    .await;
    wait_for_calls(harness, &host_id, |calls| {
        let opens = calls["open"].as_array().unwrap();
        opens
            .iter()
            .filter(|value| **value == json!(["s1", 800]))
            .count()
            >= 2
    })
    .await;

    // The computer forgets the phone: its next try is refused as unpaired.
    harness
        .ok(
            "host.remove_paired",
            json!({ "host": host_id, "id": identity.fingerprint }),
        )
        .await;
    wait_for("unpaired", 10_000, || {
        engine
            .home_snapshot(computer_id.clone())
            .is_some_and(|home| home.link == "unpaired")
    })
    .await;
    let events = collector.take();
    assert!(events.iter().any(|event| matches!(
        event,
        UiInvalidation::Computer { computer_id } if *computer_id == host_fp
    )));

    engine.remove_computer(computer_id.clone());
    assert!(engine.app_snapshot().computers.is_empty());
    let saved = std::fs::read_to_string(format!("{storage}/computers.json")).unwrap();
    assert_eq!(saved, "[]");
    let _ = std::fs::remove_dir_all(&storage);
    harness.ok("host.shutdown", json!({ "host": host_id })).await;
}

async fn wait_for_calls(harness: &mut Harness, host_id: &str, cond: impl Fn(&Value) -> bool) {
    let deadline = Instant::now() + Duration::from_millis(6_000);
    loop {
        let calls = harness.ok("host.calls", json!({ "host": host_id })).await;
        if cond(&calls) {
            return;
        }
        if Instant::now() > deadline {
            panic!("timed out waiting for host calls; last: {calls}");
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
}

#[allow(dead_code)]
fn _unused(_: ChatViewAnswer, _: Channel) {}
