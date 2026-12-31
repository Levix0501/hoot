//! Racing a computer's own addresses and its relay, ported from the phone's suite.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use hoot_mobile_core::api::{TlsChannelListener, TlsOpenError, TlsOpenOutcome, TlsOpenRequest};
use hoot_mobile_core::transport::channel::Channel;
use hoot_mobile_core::transport::open_first::{open_first, RelayInfo, Whereabouts};
use hoot_mobile_core::transport::{OpenError, Transport};

struct FakeChannel {
    closed: Arc<AtomicBool>,
    started: Arc<AtomicBool>,
    max_line: Arc<Mutex<u32>>,
    sent: Arc<Mutex<Vec<String>>>,
}

impl hoot_mobile_core::api::NativeTlsChannel for FakeChannel {
    fn start_reading(&self) {
        self.started.store(true, Ordering::SeqCst);
    }
    fn set_max_line(&self, max_bytes: u32) {
        *self.max_line.lock().unwrap() = max_bytes;
    }
    fn send_line(&self, line: String) {
        self.sent.lock().unwrap().push(line);
    }
    fn close_connection(&self) {
        self.closed.store(true, Ordering::SeqCst);
    }
}

#[derive(Clone)]
struct Answer {
    after_ms: u64,
    result: Result<(String, Vec<u8>), TlsOpenError>,
}

struct FakeTransport {
    answers: Mutex<HashMap<String, Answer>>,
    asked: Mutex<Vec<TlsOpenRequest>>,
    closed: Mutex<HashMap<String, Vec<Arc<AtomicBool>>>>,
    max_lines: Mutex<HashMap<String, Vec<Arc<Mutex<u32>>>>>,
}

impl FakeTransport {
    fn new(answers: HashMap<&str, Answer>) -> Arc<Self> {
        Arc::new(Self {
            answers: Mutex::new(
                answers
                    .into_iter()
                    .map(|(host, answer)| (host.to_string(), answer))
                    .collect(),
            ),
            asked: Mutex::new(Vec::new()),
            closed: Mutex::new(HashMap::new()),
            max_lines: Mutex::new(HashMap::new()),
        })
    }
    fn set(&self, host: &str, answer: Answer) {
        self.answers
            .lock()
            .unwrap()
            .insert(host.to_string(), answer);
    }
    fn asked(&self) -> Vec<TlsOpenRequest> {
        self.asked.lock().unwrap().clone()
    }
    fn is_closed(&self, host: &str, index: usize) -> bool {
        self.closed
            .lock()
            .unwrap()
            .get(host)
            .and_then(|list| list.get(index))
            .is_some_and(|flag| flag.load(Ordering::SeqCst))
    }
    fn max_line(&self, host: &str, index: usize) -> Option<u32> {
        self.max_lines
            .lock()
            .unwrap()
            .get(host)
            .and_then(|list| list.get(index))
            .map(|value| *value.lock().unwrap())
    }
}

#[async_trait::async_trait]
impl Transport for FakeTransport {
    async fn open(
        &self,
        request: TlsOpenRequest,
        _listener: Arc<dyn TlsChannelListener>,
    ) -> TlsOpenOutcome {
        self.asked.lock().unwrap().push(request.clone());
        let answer = self
            .answers
            .lock()
            .unwrap()
            .get(&request.host)
            .cloned()
            .unwrap_or(Answer {
                after_ms: 0,
                result: Err(TlsOpenError::Unreachable),
            });
        let closed = Arc::new(AtomicBool::new(false));
        let started = Arc::new(AtomicBool::new(false));
        let max_line = Arc::new(Mutex::new(0));
        let sent = Arc::new(Mutex::new(Vec::new()));
        self.closed
            .lock()
            .unwrap()
            .entry(request.host.clone())
            .or_default()
            .push(closed.clone());
        self.max_lines
            .lock()
            .unwrap()
            .entry(request.host.clone())
            .or_default()
            .push(max_line.clone());
        tokio::time::sleep(Duration::from_millis(answer.after_ms)).await;
        match answer.result {
            Ok((fingerprint, binding)) => TlsOpenOutcome::Opened {
                channel: Arc::new(FakeChannel {
                    closed,
                    started,
                    max_line,
                    sent,
                }),
                fingerprint,
                binding,
            },
            Err(error) => TlsOpenOutcome::Failed { error },
        }
    }
}

fn fingerprint() -> String {
    "ab".repeat(32)
}

fn opens(binding_byte: u8, after_ms: u64) -> Answer {
    Answer {
        after_ms,
        result: Ok((fingerprint(), vec![binding_byte; 32])),
    }
}

fn failed(error: &str) -> Answer {
    let error = match error {
        "unreachable" => TlsOpenError::Unreachable,
        "not-sharing" => TlsOpenError::NotSharing,
        "not-hoot" => TlsOpenError::NotHoot,
        "wrong-computer" => TlsOpenError::WrongComputer,
        "local-network" => TlsOpenError::LocalNetwork,
        _ => panic!("unknown error"),
    };
    Answer {
        after_ms: 0,
        result: Err(error),
    }
}

fn failed_after(error: &str, after_ms: u64) -> Answer {
    let mut answer = failed(error);
    answer.after_ms = after_ms;
    answer
}

fn err_of(result: Result<hoot_mobile_core::transport::open_first::OpenedConnection, OpenError>) -> String {
    result.err().expect("expected failure").as_str().to_string()
}

#[tokio::test(start_paused = true)]
async fn takes_the_first_address_and_closes_later_ones() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", opens(10, 30)),
        ("100.101.102.103", opens(20, 5)),
        ("nowhere.invalid", failed("unreachable")),
    ]));
    let opened = open_first(
        transport.clone(),
        &[
            "192.168.1.20".into(),
            "100.101.102.103".into(),
            "nowhere.invalid".into(),
        ],
        4668,
        None,
        "hoot",
        Some(&fingerprint()),
    )
    .await
    .unwrap();
    assert_eq!(opened.host.as_deref(), Some("100.101.102.103"));
    assert_eq!(opened.channel.binding[0], 20);
    assert_eq!(opened.channel.fingerprint, fingerprint());
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(transport.is_closed("192.168.1.20", 0));
    assert!(!transport.is_closed("100.101.102.103", 0));
    assert_eq!(transport.max_line("100.101.102.103", 0), Some(4_096 * 3));
}

#[tokio::test(start_paused = true)]
async fn waits_for_an_address_that_answers_after_others_failed() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", failed("not-sharing")),
        ("100.101.102.103", opens(20, 20)),
    ]));
    let opened = open_first(
        transport.clone(),
        &["192.168.1.20".into(), "100.101.102.103".into()],
        4668,
        None,
        "hoot",
        Some(&fingerprint()),
    )
    .await
    .unwrap();
    assert_eq!(opened.host.as_deref(), Some("100.101.102.103"));
}

#[tokio::test(start_paused = true)]
async fn tells_first_what_the_user_can_do_most_about() {
    let cases: Vec<(Vec<&str>, &str)> = vec![
        (
            vec!["unreachable", "local-network", "not-sharing"],
            "local-network",
        ),
        (vec!["unreachable", "not-hoot", "not-sharing"], "not-sharing"),
        (vec!["unreachable", "not-hoot"], "not-hoot"),
        (vec!["unreachable", "wrong-computer"], "unreachable"),
        (vec!["wrong-computer", "not-sharing"], "not-sharing"),
        (
            vec!["wrong-computer", "wrong-computer"],
            "wrong-computer",
        ),
    ];
    for (errors, told) in cases {
        let hosts: Vec<String> = (0..errors.len()).map(|i| format!("10.0.0.{i}")).collect();
        let mut answers = HashMap::new();
        let owned_hosts: Vec<&str> = hosts.iter().map(String::as_str).collect();
        for (index, host) in owned_hosts.iter().enumerate() {
            answers.insert(*host, failed(errors[index]));
        }
        let transport = FakeTransport::new(answers);
        let result = open_first(
            transport,
            &hosts,
            4668,
            None,
            "hoot",
            Some(&fingerprint()),
        )
        .await;
        assert_eq!(err_of(result), told);
    }
}

#[tokio::test(start_paused = true)]
async fn takes_a_failed_open_for_unreachable() {
    let transport = FakeTransport::new(HashMap::from([("10.0.0.1", failed("unreachable"))]));
    let result = open_first(
        transport,
        &["10.0.0.1".into()],
        4668,
        None,
        "hoot",
        Some(&fingerprint()),
    )
    .await;
    assert_eq!(err_of(result), "unreachable");
}

#[tokio::test(start_paused = true)]
async fn reaches_nothing_without_an_address() {
    let transport = FakeTransport::new(HashMap::new());
    let result = open_first(transport, &[], 4668, None, "hoot", Some(&fingerprint())).await;
    assert_eq!(err_of(result), "unreachable");
}

fn relay_place() -> (Vec<String>, RelayInfo) {
    (
        vec!["192.168.1.20".into()],
        RelayInfo {
            host: "relay.example.com".into(),
            port: 4678,
        },
    )
}

#[tokio::test(start_paused = true)]
async fn leaves_the_relay_alone_when_an_own_address_answers_soon() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", opens(1, 499)),
        ("relay.example.com", opens(2, 0)),
    ]));
    let (hosts, relay) = relay_place();
    let opened = open_first(
        transport.clone(),
        &hosts,
        4668,
        Some(relay),
        "hoot",
        Some(&fingerprint()),
    )
    .await
    .unwrap();
    assert_eq!(opened.host.as_deref(), Some("192.168.1.20"));
    assert_eq!(transport.asked().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn tries_the_relay_after_a_delay_asking_for_the_computer() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", failed_after("unreachable", 10_000)),
        ("relay.example.com", opens(3, 100)),
    ]));
    let (hosts, relay) = relay_place();
    let task = {
        let transport = transport.clone();
        let hosts = hosts.clone();
        let relay = relay.clone();
        let fp = fingerprint();
        tokio::spawn(async move {
            open_first(
                transport,
                &hosts,
                4668,
                Some(relay),
                "hoot",
                Some(&fp),
            )
            .await
        })
    };
    tokio::time::sleep(Duration::from_millis(499)).await;
    let asked = transport.asked();
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].host, "192.168.1.20");
    assert_eq!(asked[0].port, 4668);
    assert_eq!(asked[0].alpn, "hoot");
    assert_eq!(asked[0].expected_fingerprint.as_deref(), Some(fingerprint().as_str()));
    assert!(asked[0].server_name.is_none());
    tokio::time::sleep(Duration::from_millis(102)).await;
    let opened = task.await.unwrap().unwrap();
    assert_eq!(opened.host, None);
    assert_eq!(opened.channel.binding[0], 3);
    let asked = transport.asked();
    assert_eq!(asked.len(), 2);
    assert_eq!(asked[1].host, "relay.example.com");
    assert_eq!(asked[1].port, 4678);
    assert_eq!(
        asked[1].server_name.as_deref(),
        Some(format!("{}.relay.example.com", "ab".repeat(16)).as_str())
    );
}

#[tokio::test(start_paused = true)]
async fn does_not_wait_for_the_relay_turn_once_none_can_answer() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", failed("unreachable")),
        ("relay.example.com", opens(4, 0)),
    ]));
    let (hosts, relay) = relay_place();
    let opened = open_first(
        transport.clone(),
        &hosts,
        4668,
        Some(relay),
        "hoot",
        Some(&fingerprint()),
    )
    .await
    .unwrap();
    assert_eq!(opened.host, None);
    assert_eq!(opened.channel.binding[0], 4);
    assert_eq!(transport.asked().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn asks_the_relay_again_while_an_own_address_may_still_answer() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", failed_after("unreachable", 10_000)),
        ("relay.example.com", failed("unreachable")),
    ]));
    let (hosts, relay) = relay_place();
    let task = {
        let transport = transport.clone();
        let hosts = hosts.clone();
        let relay = relay.clone();
        let fp = fingerprint();
        tokio::spawn(async move {
            open_first(transport, &hosts, 4668, Some(relay), "hoot", Some(&fp)).await
        })
    };
    tokio::time::sleep(Duration::from_millis(2_000)).await;
    assert_eq!(transport.asked().len(), 2);
    transport.set("relay.example.com", opens(5, 0));
    tokio::time::sleep(Duration::from_millis(2_000)).await;
    let opened = task.await.unwrap().unwrap();
    assert_eq!(opened.host, None);
    assert_eq!(opened.channel.binding[0], 5);
    assert_eq!(transport.asked().len(), 3);
}

#[tokio::test(start_paused = true)]
async fn gives_up_once_neither_can_answer() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", failed_after("unreachable", 10_000)),
        ("relay.example.com", failed_after("unreachable", 10_000)),
    ]));
    let (hosts, relay) = relay_place();
    let result = open_first(
        transport.clone(),
        &hosts,
        4668,
        Some(relay),
        "hoot",
        Some(&fingerprint()),
    )
    .await;
    assert_eq!(err_of(result), "unreachable");
    assert_eq!(transport.asked().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn takes_an_own_address_that_answers_while_the_relay_is_tried() {
    let transport = FakeTransport::new(HashMap::from([
        ("192.168.1.20", opens(6, 600)),
        ("relay.example.com", opens(7, 200)),
    ]));
    let (hosts, relay) = relay_place();
    let opened = open_first(
        transport.clone(),
        &hosts,
        4668,
        Some(relay),
        "hoot",
        Some(&fingerprint()),
    )
    .await
    .unwrap();
    assert_eq!(opened.host.as_deref(), Some("192.168.1.20"));
    assert_eq!(opened.channel.binding[0], 6);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(transport.is_closed("relay.example.com", 0));
}

#[tokio::test(start_paused = true)]
async fn tells_why_own_addresses_failed_not_the_relay() {
    for own in ["local-network", "wrong-computer"] {
        let transport = FakeTransport::new(HashMap::from([
            ("192.168.1.20", failed(own)),
            ("relay.example.com", failed("not-sharing")),
        ]));
        let (hosts, relay) = relay_place();
        let result = open_first(
            transport.clone(),
            &hosts,
            4668,
            Some(relay),
            "hoot",
            Some(&fingerprint()),
        )
        .await;
        assert_eq!(err_of(result), own);
        assert_eq!(transport.asked().len(), 2);
    }
}

// Keep the Channel type referenced in this test crate.
#[allow(dead_code)]
fn _channel_type(_: Channel) {}

#[allow(dead_code)]
fn _whereabouts() -> Whereabouts {
    Whereabouts {
        hosts: vec![],
        port: 4668,
        relay: None,
    }
}
