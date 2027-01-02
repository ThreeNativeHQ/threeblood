//! The connections of src/gpu/net.blood: WebTransport and WebSocket clients. host/web/gpu/net.js is the same for the
//! browser. Each connection has its own thread, which ends with it, so an app without a connection has none.

// The library of wtransport has ring too, and aws-lc needs more tools for each target.
#![allow(deprecated)]

use std::collections::{BTreeMap, VecDeque};
use std::future::Future;
use std::net::{Ipv4Addr, SocketAddr};
use std::pin::{Pin, pin};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use rustls::crypto::ring::default_provider;
use rustls::{ClientConfig, RootCertStore};
use tokio::sync::Notify;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::task::JoinSet;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig, frame::coding::CloseCode};
use tokio_tungstenite::{Connector, connect_async_tls_with_config};
use url::Url;
use wtransport::config::{DnsResolver, QuicTransportConfig};
use wtransport::error::{ConnectingError, ConnectionError, StreamReadError};
use wtransport::tls::client::{ServerHashVerification, build_default_tls_config};
use wtransport::tls::{Sha256Digest, rustls::client::danger::ServerCertVerifier};
use wtransport::{Connection, Endpoint};

const CONNECTIONS: usize = 8;
const DATAGRAMS: usize = 256;
/// The bytes of streams and messages that wait for the app.
const DATA: usize = 1 << 20;
/// Each waiting message also counts these bytes, or a server could send empty ones without an end.
const MESSAGE: usize = 12;
/// The time for a server to take a connection, and for a closed one to tell its server.
const ANSWER: Duration = Duration::from_secs(10);
const GOODBYE: Duration = Duration::from_secs(1);

/// Why a connection ended: the code of the server and a text. None after netClose.
type End = Option<(u32, String)>;

enum Call {
    Stream(u32),
    Send(u32, Vec<u8>),
    Close(String),
}

/// What a connection has for the app.
#[derive(Default)]
struct Inbox {
    open: Option<u32>,
    datagrams: VecDeque<Vec<u8>>,
    data: Vec<(u32, Vec<u8>)>,
    size: usize,
    waiting: usize,
    told: usize,
    closed: Option<(u32, String)>,
}

#[derive(Default)]
struct Shared {
    inbox: Mutex<Inbox>,
    room: Notify,
}

impl Shared {
    fn with<T>(&self, run: impl FnOnce(&mut Inbox) -> T) -> T {
        run(&mut self.inbox.lock().unwrap())
    }
    fn open(&self, datagram: usize) {
        self.with(|inbox| inbox.open = Some(datagram as u32));
    }
    /// The first reason stays.
    fn close(&self, code: u32, reason: String) {
        self.with(|inbox| {
            inbox.closed.get_or_insert((code, reason));
        });
    }
    fn sent(&self, count: usize) {
        self.with(|inbox| inbox.waiting -= count);
    }
    fn datagram(&self, bytes: Vec<u8>) {
        self.with(|inbox| {
            if inbox.datagrams.len() == DATAGRAMS {
                inbox.datagrams.pop_front();
            }
            inbox.datagrams.push_back(bytes);
        });
    }
    /// The next bytes of a stream, or its end when they are empty.
    fn stream(&self, stream: u32, bytes: &[u8]) {
        self.with(|inbox| {
            if let Some((last, data)) = inbox.data.last_mut()
                && *last == stream
                && !bytes.is_empty()
            {
                data.extend_from_slice(bytes);
            } else {
                inbox.data.push((stream, bytes.to_vec()));
                inbox.size += MESSAGE;
            }
            inbox.size += bytes.len();
        });
    }
    /// False when there is no room for a message of a WebSocket.
    fn message(&self, bytes: &[u8]) -> bool {
        self.with(|inbox| {
            let fits = inbox.size + bytes.len() <= DATA;
            if fits {
                inbox.data.push((0, bytes.to_vec()));
                inbox.size += bytes.len() + MESSAGE;
            }
            fits
        })
    }
    /// Waits until the app read enough. The result is the number of bytes that fit.
    async fn room(&self) -> usize {
        loop {
            let read = self.room.notified();
            let size = self.with(|inbox| inbox.size);
            if size < DATA {
                return DATA - size;
            }
            read.await;
        }
    }
}

struct Link {
    websocket: bool,
    streams: Vec<u32>,
    calls: UnboundedSender<Call>,
    shared: Arc<Shared>,
}

#[derive(Default)]
pub struct Net {
    links: BTreeMap<u32, Link>,
    threads: Vec<JoinHandle<()>>,
    /// Connections that did not start, for their closed records.
    refused: Vec<(u32, String)>,
    /// Records and the bytes of record 51 that the host did not take yet.
    records: Vec<u32>,
    block: Vec<u8>,
}

/// The bytes after a word with their count.
fn counted(bytes: &[u8], at: usize) -> Option<&[u8]> {
    let count = u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize;
    bytes.get(at + 4..)?.get(..count)
}

/// The address for the library of this kind. net.js has the same rules and the same texts.
fn target(kind: u32, text: &str) -> Result<Url, String> {
    let websocket = match kind {
        0 => false,
        1 => true,
        _ => return Err(format!("{kind} is not a kind of connection")),
    };
    let mut url = Url::parse(text).map_err(|_| "the address is not valid".to_string())?;
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return Err("an address has no user name, password or fragment".into());
    }
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    let secure = match url.scheme() {
        "https" => true,
        "wss" if websocket => true,
        "http" | "ws" if websocket && local => false,
        _ if websocket => return Err("a WebSocket needs an https or wss address, or http or ws for localhost".into()),
        _ => return Err("WebTransport needs an https address".into()),
    };
    if websocket {
        let _ = url.set_scheme(if secure { "wss" } else { "ws" });
    }
    Ok(url)
}

impl Net {
    /// One call of src/gpu/net.blood, without its first word. None for words that are not a call.
    pub fn run(&mut self, code: u32, words: &[u32]) -> Option<()> {
        let bytes: Vec<u8> = words.iter().flat_map(|word| word.to_le_bytes()).collect();
        let id = *words.first()?;
        match code {
            100 => {
                let hash = counted(&bytes, 8)?;
                let url = std::str::from_utf8(counted(&bytes, 12 + hash.len())?).ok()?;
                self.open(id, *words.get(1)?, url, hash);
            }
            101 => {
                let stream = *words.get(1)?;
                let Some(link) = self.links.get_mut(&id) else { return Some(()) };
                if link.websocket {
                    self.fail(id, "a WebSocket has no streams");
                } else if stream == 0 || link.streams.contains(&stream) {
                    self.fail(id, &format!("the app opened stream {stream} two times"));
                } else {
                    link.streams.push(stream);
                    let _ = link.calls.send(Call::Stream(stream));
                }
            }
            102 => {
                let stream = *words.get(1)?;
                let data = counted(&bytes, 8)?;
                let Some(link) = self.links.get(&id) else { return Some(()) };
                if stream != 0 && !link.streams.contains(&stream) {
                    self.fail(id, &format!("stream {stream} is not open"));
                } else {
                    // A datagram does not wait.
                    if stream != 0 || link.websocket {
                        link.shared.with(|inbox| inbox.waiting += data.len());
                    }
                    let _ = link.calls.send(Call::Send(stream, data.to_vec()));
                }
            }
            103 => {
                let reason = std::str::from_utf8(counted(&bytes, 4)?).ok()?;
                if let Some(link) = self.links.remove(&id) {
                    let _ = link.calls.send(Call::Close(reason.into()));
                }
            }
            _ => return None,
        }
        Some(())
    }

    /// Ends a connection after a wrong call.
    fn fail(&mut self, id: u32, reason: &str) {
        let link = &self.links[&id];
        link.shared.close(0, reason.into());
        let _ = link.calls.send(Call::Close(reason.into()));
    }

    fn open(&mut self, id: u32, kind: u32, url: &str, hash: &[u8]) {
        if self.links.contains_key(&id) {
            return self.fail(id, &format!("the app opened connection {id} two times"));
        }
        if let Err(reason) = self.start(id, kind, url, hash) {
            self.refused.push((id, reason));
        }
    }

    fn start(&mut self, id: u32, kind: u32, url: &str, hash: &[u8]) -> Result<(), String> {
        if self.links.len() == CONNECTIONS {
            return Err(format!("an app has at most {CONNECTIONS} connections"));
        }
        let url = target(kind, url)?;
        let websocket = kind == 1;
        let hash = match <[u8; 32]>::try_from(hash) {
            Ok(_) if websocket => return Err("a WebSocket takes no certificate hash".into()),
            Ok(hash) => Some(hash),
            Err(_) if hash.is_empty() => None,
            Err(_) => return Err("a certificate hash has 32 bytes".into()),
        };
        let (calls, mut receive) = unbounded_channel();
        let shared = Arc::new(Shared::default());
        let inbox = shared.clone();
        let thread = move || {
            let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build();
            let end = match &runtime {
                Ok(runtime) => runtime.block_on(async {
                    if websocket { socket(url, &mut receive, &inbox).await } else { transport(url, hash, &mut receive, &inbox).await }
                }),
                Err(error) => Some((0, error.to_string())),
            };
            if let Some((code, reason)) = end {
                inbox.close(code, reason);
            }
            // A name that still resolves must not hold the thread.
            if let Ok(runtime) = runtime {
                runtime.shutdown_background();
            }
        };
        let thread = std::thread::Builder::new().name("threeblood-net".into()).spawn(thread).map_err(|error| error.to_string())?;
        self.threads.retain(|thread| !thread.is_finished());
        self.threads.push(thread);
        self.links.insert(id, Link { websocket, streams: vec![], calls, shared });
        Ok(())
    }

    fn record(&mut self, kind: u32, payload: &[u32]) {
        self.records.extend([kind, payload.len() as u32 + 2]);
        self.records.extend_from_slice(payload);
    }

    fn closed(&mut self, id: u32, code: u32, reason: &str) {
        let end = reason.floor_char_boundary(1000);
        let mut payload = vec![id, code, end as u32];
        payload.extend(reason.as_bytes()[..end].chunks(4).map(|chunk| {
            let mut word = [0; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            u32::from_le_bytes(word)
        }));
        self.record(49, &payload);
    }

    /// The records for the next frame, as whole records that fit. The bytes of record 51 wait for block().
    pub fn take(&mut self, words: &mut [u32]) -> usize {
        if self.records.is_empty() {
            self.collect();
        }
        let mut count = 0;
        while count < self.records.len() {
            let size = self.records[count + 1] as usize;
            if count + size > words.len() {
                break;
            }
            count += size;
        }
        words[..count].copy_from_slice(&self.records[..count]);
        self.records.drain(..count);
        count
    }

    pub fn block(&mut self, bytes: &mut [u8]) {
        let count = bytes.len().min(self.block.len());
        bytes[..count].copy_from_slice(&self.block[..count]);
        self.block = vec![];
    }

    fn collect(&mut self) {
        for (id, reason) in std::mem::take(&mut self.refused) {
            self.closed(id, 0, &reason);
        }
        let mut block = vec![];
        let (mut opened, mut after) = (vec![], vec![]);
        for (&id, link) in &self.links {
            let mut add = |stream: u32, bytes: &[u8]| {
                for word in [id, stream, bytes.len() as u32] {
                    block.extend(word.to_le_bytes());
                }
                block.extend_from_slice(bytes);
                block.resize(block.len().next_multiple_of(4), 0);
            };
            let (datagrams, data) = link.shared.with(|inbox| {
                opened.extend(inbox.open.take().map(|datagram| (id, datagram)));
                let waiting = (inbox.waiting != inbox.told).then_some(inbox.waiting as u32);
                inbox.told = inbox.waiting;
                after.push((id, waiting, inbox.closed.take()));
                inbox.size = 0;
                (std::mem::take(&mut inbox.datagrams), std::mem::take(&mut inbox.data))
            });
            link.shared.room.notify_waiters();
            for bytes in &datagrams {
                add(0, bytes);
            }
            for (stream, bytes) in &data {
                add(*stream, bytes);
            }
        }
        for (id, datagram) in opened {
            self.record(48, &[id, datagram]);
        }
        if !block.is_empty() {
            self.record(51, &[block.len() as u32]);
            self.block = block;
        }
        for (id, waiting, closed) in after {
            if let Some(waiting) = waiting {
                self.record(50, &[id, waiting]);
            }
            if let Some((code, reason)) = closed {
                self.closed(id, code, &reason);
                self.links.remove(&id);
            }
        }
    }
}

/// The end of the program. The servers hear of it, for one second at most.
impl Drop for Net {
    fn drop(&mut self) {
        self.links.clear();
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

/// Connects, and keeps the calls of this time. None when the app closed the connection first.
async fn connect<T>(calls: &mut UnboundedReceiver<Call>, early: &mut VecDeque<Call>, connect: impl Future<Output = Result<T, (u32, String)>>) -> Result<T, End> {
    let mut connect = pin!(timeout(ANSWER, connect));
    loop {
        tokio::select! {
            done = &mut connect => return match done {
                Ok(Ok(done)) => Ok(done),
                Ok(Err(end)) => Err(Some(end)),
                Err(_) => Err(Some((0, "the server did not answer in 10 seconds".into()))),
            },
            call = calls.recv() => match call {
                Some(Call::Close(_)) | None => return Err(None),
                Some(call) => early.push_back(call),
            },
        }
    }
}

// ---------- WebTransport ----------

/// An IPv4 address when the name has one: a UDP connection has no second try.
#[derive(Debug)]
struct Resolver;
impl DnsResolver for Resolver {
    fn resolve(&self, host: &str) -> Pin<Box<dyn wtransport::config::DnsLookupFuture>> {
        let host = host.to_string();
        Box::pin(async move {
            let all: Vec<SocketAddr> = tokio::net::lookup_host(host).await?.collect();
            Ok(all.iter().find(|one| one.is_ipv4()).or(all.first()).copied())
        })
    }
}

fn roots() -> RootCertStore {
    RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() }
}

fn why(error: ConnectionError) -> (u32, String) {
    match error {
        ConnectionError::ApplicationClosed(close) => {
            let reason = String::from_utf8_lossy(close.reason()).into_owned();
            let code = u32::try_from(close.code().into_inner()).unwrap_or(u32::MAX);
            (code, if reason.is_empty() { "the server closed the connection".into() } else { reason })
        }
        ConnectionError::TimedOut => (0, "the server does not answer".into()),
        error => (0, error.to_string()),
    }
}

async fn transport(url: Url, hash: Option<[u8; 32]>, calls: &mut UnboundedReceiver<Call>, shared: &Arc<Shared>) -> End {
    let client = |address: Option<SocketAddr>| {
        let mut quic = QuicTransportConfig::default();
        quic.keep_alive_interval(Some(Duration::from_secs(4)));
        quic.max_idle_timeout(Some(Duration::from_secs(15).try_into().unwrap()));
        // What the network holds no longer counts as waiting, so this buffer stays small.
        quic.send_window(DATA as u64);
        // Nobody reads the streams that a server opens, so these limits hold what it can put into them. HTTP/3 needs three of
        // one direction.
        quic.receive_window((4 * DATA as u32).into());
        quic.max_concurrent_bidi_streams(0u32.into());
        quic.max_concurrent_uni_streams(8u32.into());
        let verifier = hash.map(|hash| Arc::new(ServerHashVerification::new([Sha256Digest::new(hash)])) as Arc<dyn ServerCertVerifier>);
        let tls = build_default_tls_config(Arc::new(roots()), verifier);
        let config = wtransport::ClientConfig::builder();
        let config = match address {
            Some(address) => config.with_bind_address(address),
            None => config.with_bind_default(),
        };
        Endpoint::client(config.with_custom_tls_and_transport(tls, quic).dns_resolver(Resolver).build())
    };
    // A system without IPv6 has no socket for both.
    let endpoint = match client(None).or_else(|_| client(Some((Ipv4Addr::UNSPECIFIED, 0).into()))) {
        Ok(endpoint) => endpoint,
        Err(error) => return Some((0, error.to_string())),
    };
    let mut early = VecDeque::new();
    let connecting = async {
        endpoint.connect(url.as_str()).await.map_err(|error| match error {
            ConnectingError::ConnectionError(error) => why(error),
            error => (0, error.to_string()),
        })
    };
    let connection = match connect(calls, &mut early, connecting).await {
        Ok(connection) => connection,
        Err(end) => return end,
    };
    shared.open(connection.max_datagram_size().unwrap_or(0));
    let mut readers = JoinSet::new();
    let (from, inbox) = (connection.clone(), shared.clone());
    readers.spawn(async move {
        while let Ok(datagram) = from.receive_datagram().await {
            inbox.datagram(datagram.payload().to_vec());
        }
    });
    let mut streams = BTreeMap::new();
    let error = loop {
        let call = match early.pop_front() {
            Some(call) => Some(call),
            None => tokio::select! {
                call = calls.recv() => call,
                error = connection.closed() => break error,
            },
        };
        match call {
            Some(Call::Stream(id)) => {
                let (send, sends) = unbounded_channel();
                streams.insert(id, send);
                readers.spawn(stream(connection.clone(), id, sends, shared.clone()));
            }
            Some(Call::Send(0, bytes)) => {
                let _ = connection.send_datagram(bytes);
            }
            Some(Call::Send(id, bytes)) => {
                if let Some(send) = streams.get(&id) {
                    let _ = send.send(bytes);
                }
            }
            Some(Call::Close(_)) | None => {
                let reason = if let Some(Call::Close(reason)) = call { reason } else { String::new() };
                connection.close(0u32.into(), reason.as_bytes());
                let _ = timeout(GOODBYE, endpoint.wait_idle()).await;
                return None;
            }
        }
    };
    // What arrived before the end still goes to the app.
    let _ = timeout(Duration::from_millis(200), async { while readers.join_next().await.is_some() {} }).await;
    Some(why(error))
}

/// One stream until its connection ends. It writes in a task of its own, because a server can stop to read until the app reads.
async fn stream(connection: Connection, id: u32, mut sends: UnboundedReceiver<Vec<u8>>, shared: Arc<Shared>) {
    let Ok(opening) = connection.open_bi().await else { return };
    let Ok((mut to, mut from)) = opening.await else { return };
    let inbox = shared.clone();
    tokio::spawn(async move {
        while let Some(bytes) = sends.recv().await {
            // A server that stopped the stream gets no more bytes.
            let _ = to.write_all(&bytes).await;
            inbox.sent(bytes.len());
        }
    });
    let mut buffer = vec![0; 65536];
    loop {
        let room = shared.room().await.min(buffer.len());
        match from.read(&mut buffer[..room]).await {
            Ok(Some(count)) => shared.stream(id, &buffer[..count]),
            Ok(None) | Err(StreamReadError::Reset(_)) => return shared.stream(id, &[]),
            Err(_) => return,
        }
    }
}

// ---------- WebSocket ----------

async fn socket(url: Url, calls: &mut UnboundedReceiver<Call>, shared: &Arc<Shared>) -> End {
    let config = WebSocketConfig::default().max_message_size(Some(DATA)).max_frame_size(Some(DATA));
    let tls = ClientConfig::builder_with_provider(default_provider().into()).with_safe_default_protocol_versions().unwrap();
    let tls = Connector::Rustls(Arc::new(tls.with_root_certificates(roots()).with_no_client_auth()));
    let mut early = VecDeque::new();
    let connecting = async { connect_async_tls_with_config(url.as_str(), Some(config), true, Some(tls)).await.map_err(|error| (0, error.to_string())) };
    let (mut write, mut read) = match connect(calls, &mut early, connecting).await {
        Ok((socket, _)) => socket.split(),
        Err(end) => return end,
    };
    shared.open(0);
    let mut writing = pin!(async {
        loop {
            let call = match early.pop_front() {
                Some(call) => Some(call),
                None => calls.recv().await,
            };
            match call {
                Some(Call::Send(_, bytes)) => {
                    let count = bytes.len();
                    // After an error the reading side has the reason.
                    let _ = write.send(Message::Binary(bytes.into())).await;
                    shared.sent(count);
                }
                Some(Call::Stream(_)) => {}
                Some(Call::Close(_)) | None => {
                    let reason = if let Some(Call::Close(reason)) = call { reason } else { String::new() };
                    let _ = write.send(Message::Close(Some(CloseFrame { code: CloseCode::Normal, reason: reason.into() }))).await;
                    return;
                }
            }
        }
    });
    let mut reading = pin!(async {
        let mut end = (0, "the server went away".to_string());
        while let Some(message) = read.next().await {
            match message {
                Ok(Message::Binary(_) | Message::Text(_)) => {
                    if !shared.message(&message.unwrap().into_data()) {
                        return (0, "the app did not read 1 MiB of messages".to_string());
                    }
                }
                // The next read sends the answer.
                Ok(Message::Close(frame)) => {
                    let (code, reason) = frame.map_or((0, String::new()), |frame| (frame.code.into(), frame.reason.to_string()));
                    end = (u32::from(code), if reason.is_empty() { "the server closed the connection".into() } else { reason });
                }
                Ok(_) => {}
                Err(_) if end.0 != 0 => return end,
                Err(error) => return (0, error.to_string()),
            }
        }
        end
    });
    tokio::select! {
        end = &mut reading => Some(end),
        () = &mut writing => {
            let _ = timeout(GOODBYE, reading).await;
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The words of a call: numbers, then bytes.
    fn words(numbers: &[u32], bytes: &[u8]) -> Vec<u32> {
        let mut words = numbers.to_vec();
        words.extend(bytes.chunks(4).map(|chunk| {
            let mut word = [0; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            u32::from_le_bytes(word)
        }));
        words
    }
    fn records(net: &mut Net) -> Vec<u32> {
        let mut words = [0; 4096];
        let count = net.take(&mut words);
        words[..count].to_vec()
    }

    #[test]
    fn a_length_past_the_end_is_not_a_call() {
        let mut net = Net::default();
        let good = words(&[9, 1, 0, 1], b"x");
        for count in 0..good.len() {
            assert_eq!(net.run(100, &good[..count]), None, "{count} words");
        }
        for call in [words(&[9, 1, 33, 1], b"x"), words(&[9, 1, u32::MAX, 1], b"x"), words(&[9, 1, 0, 5], b"abcd"), words(&[9, 1, 0, u32::MAX], b"x"), words(&[9, 1, 0, 2], &[0xff, 0xff])] {
            assert_eq!(net.run(100, &call), None, "{call:?}");
        }
        assert_eq!(net.run(101, &[9]), None);
        assert_eq!(net.run(102, &words(&[9, 0, 5], b"abcd")), None);
        assert_eq!(net.run(102, &[9, 0]), None);
        assert_eq!(net.run(103, &words(&[9, 5], b"abcd")), None);
        assert_eq!(net.run(104, &[9]), None);
        assert_eq!(records(&mut net), []);
    }

    #[test]
    fn a_refused_address_gives_one_closed_record_and_no_thread() {
        let mut net = Net::default();
        assert_eq!(net.run(100, &words(&[9, 1, 0, 1], b"x")), Some(()));
        assert!(net.threads.is_empty());
        let reason = b"the address is not valid";
        let mut closed = words(&[49, 5 + 6, 9, 0, reason.len() as u32], reason);
        closed[1] = closed.len() as u32;
        assert_eq!(records(&mut net), closed);
        // Calls for a connection that is gone do nothing.
        for (code, call) in [(101, words(&[9, 1], b"")), (102, words(&[9, 0, 1], b"a")), (103, words(&[9, 0], b""))] {
            assert_eq!(net.run(code, &call), Some(()));
        }
        assert_eq!(records(&mut net), []);
    }

    #[test]
    fn the_limits_hold_without_a_frame() {
        let shared = Shared::default();
        for number in 0..1000u32 {
            shared.datagram(number.to_le_bytes().to_vec());
        }
        shared.with(|inbox| {
            assert_eq!(inbox.datagrams.len(), DATAGRAMS);
            assert_eq!(inbox.datagrams[0], 744u32.to_le_bytes());
        });
        assert!(shared.message(&vec![0; DATA]), "one message of 1 MiB fits");
        assert!(!shared.message(&[]), "and no other one");
        let shared = Shared::default();
        let empty = (0..DATA).take_while(|_| shared.message(&[])).count();
        assert_eq!(empty, DATA / MESSAGE + 1);
    }
}
