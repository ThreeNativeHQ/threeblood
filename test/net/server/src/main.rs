//! The server of test/net.mjs. WebTransport and WebSocket have the same port number. The path selects what it does:
//!   /echo   sends back each datagram, each message and the bytes of each stream
//!   /flood  sends numbered datagrams and 64 KiB blocks without an end
//!   /close  closes at the first data, with code 4001 and "bye"
//!   /end    sends "end" on each stream and ends it
//!   /empty  sends 50,000 empty messages each second. Without a pause the network process of Chromium reads them without an
//!           end: it answers no other request and grows by 250 MiB each second, in a page with one plain WebSocket too
//!   /push   opens 100 streams of each kind and fills them. Datagrams come back
//! net-test-server <control port>: the app of test/net connects to ws://127.0.0.1:<control port>/control. Each message from
//! it goes to the standard output in hex, and each line of the standard input goes to it. 0 takes no app.
//! The first line is: ready <port> <SHA-256 of the certificate>

use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use futures_util::{FutureExt, SinkExt, StreamExt};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig};
use wtransport::endpoint::IncomingSession;
use wtransport::{Connection, Endpoint, Identity, RecvStream, SendStream, ServerConfig};

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A number in the first 4 bytes of a block.
fn block(number: u32, size: usize) -> Vec<u8> {
    let mut bytes = vec![7; size];
    bytes[..4].copy_from_slice(&number.to_le_bytes());
    bytes
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let control: u16 = std::env::args().nth(1).and_then(|port| port.parse().ok()).unwrap_or(0);
    let identity = Identity::self_signed(["localhost", "127.0.0.1"]).unwrap();
    let hash = hex(identity.certificate_chain().as_slice()[0].hash().as_ref());
    let tcp = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).await.unwrap();
    let port = tcp.local_addr().unwrap().port();
    let address = SocketAddr::from((Ipv4Addr::UNSPECIFIED, port));
    let config = ServerConfig::builder().with_bind_address(address).with_identity(identity);
    let endpoint = Endpoint::server(config.keep_alive_interval(Some(Duration::from_secs(3))).build()).unwrap();
    println!("ready {port} {hash}");
    let (lines, app) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut input = BufReader::new(tokio::io::stdin()).lines();
        while let Ok(Some(line)) = input.next_line().await {
            let bytes = (0..line.len() / 2).map(|i| u8::from_str_radix(&line[i * 2..i * 2 + 2], 16).unwrap()).collect::<Vec<u8>>();
            let _ = lines.send(bytes);
        }
        // The test ended.
        std::process::exit(0);
    });
    if control != 0 {
        tokio::spawn(control_app(TcpListener::bind((Ipv4Addr::LOCALHOST, control)).await.unwrap(), app));
    }
    tokio::spawn(async move {
        loop {
            let (tcp, _) = tcp.accept().await.unwrap();
            tokio::spawn(websocket(tcp));
        }
    });
    loop {
        tokio::spawn(webtransport(endpoint.accept().await));
    }
}

async fn control_app(listener: TcpListener, mut app: mpsc::UnboundedReceiver<Vec<u8>>) {
    loop {
        let (tcp, _) = listener.accept().await.unwrap();
        let Ok(socket) = tokio_tungstenite::accept_async(tcp).await else { continue };
        println!("control");
        let (mut write, mut read) = socket.split();
        let end = loop {
            tokio::select! {
                Some(bytes) = app.recv() => { let _ = write.send(Message::Binary(bytes.into())).await; }
                message = read.next() => match message {
                    Some(Ok(Message::Binary(bytes))) => println!("{}", hex(&bytes)),
                    Some(Ok(Message::Close(frame))) => break format!("{frame:?}"),
                    Some(Ok(_)) => {}
                    other => break format!("{other:?}"),
                },
            }
        };
        println!("no control {end}");
    }
}

// ---------- WebSocket ----------

async fn websocket(tcp: TcpStream) {
    let _ = tcp.set_nodelay(true);
    let mut path = String::new();
    // Refusing a path has the type of the library.
    #[allow(clippy::result_large_err)]
    let accept = |request: &Request, response: Response| {
        path = format!("{} {}", request.uri().path(), request.headers().get("origin").is_some());
        Ok(response)
    };
    let config = WebSocketConfig::default().max_message_size(Some(8 << 20));
    let Ok(socket) = tokio_tungstenite::accept_hdr_async_with_config(tcp, accept, Some(config)).await else { return };
    println!("open ws {path}");
    let path = path.split(' ').next().unwrap();
    let end = websocket_path(path, socket).await;
    println!("gone ws {path} {end}");
}

async fn websocket_path(path: &str, mut socket: WebSocketStream<TcpStream>) -> String {
    match path {
        "/flood" | "/empty" => {
            // The test stops the frames of the app in this second.
            tokio::time::sleep(Duration::from_secs(1)).await;
            for number in 0u32.. {
                let bytes = if path == "/empty" { vec![] } else { block(number, 65536) };
                if let Err(error) = socket.send(Message::Binary(bytes.into())).await {
                    return error.to_string();
                }
                if path == "/empty" && number % 1000 == 999 {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
                // A server stops after a close.
                if let Some(Some(Ok(Message::Close(_))) | None) = socket.next().now_or_never() {
                    let _ = socket.flush().await;
                    return String::new();
                }
            }
            String::new()
        }
        _ => {
            while let Some(message) = socket.next().await {
                match message {
                    Ok(Message::Binary(_)) if path == "/close" => {
                        let _ = socket.close(Some(CloseFrame { code: 4001.into(), reason: "bye".into() })).await;
                    }
                    Ok(Message::Binary(bytes)) => {
                        if socket.send(Message::Binary(bytes)).await.is_err() {
                            break;
                        }
                    }
                    Ok(Message::Close(Some(frame))) => return format!("{} {}", frame.code, frame.reason),
                    Ok(_) => {}
                    Err(error) => return error.to_string(),
                }
            }
            String::new()
        }
    }
}

// ---------- WebTransport ----------

async fn webtransport(session: IncomingSession) {
    let Ok(request) = session.await else { return };
    let path = request.path().to_string();
    let origin = request.origin().is_some();
    let Ok(connection) = request.accept().await else { return };
    println!("open wt {path} {origin}");
    let datagrams = connection.clone();
    let kind = path.clone();
    tokio::spawn(async move {
        if kind == "/flood" {
            // As for a WebSocket: the test stops the frames of the app in this second.
            tokio::time::sleep(Duration::from_secs(1)).await;
            for number in 0u32.. {
                if datagrams.send_datagram(block(number, 1000)).is_err() {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
        }
        while let Ok(datagram) = datagrams.receive_datagram().await {
            if kind == "/close" {
                datagrams.close(4001u32.into(), b"bye");
            } else {
                let _ = datagrams.send_datagram(datagram.payload());
            }
        }
    });
    if path == "/push" {
        for number in 0..200 {
            let connection = connection.clone();
            tokio::spawn(async move {
                let mut send = if number % 2 == 0 {
                    let Ok(opening) = connection.open_uni().await else { return };
                    let Ok(send) = opening.await else { return };
                    send
                } else {
                    let Ok(opening) = connection.open_bi().await else { return };
                    let Ok((send, _receive)) = opening.await else { return };
                    send
                };
                while send.write_all(&[7; 65536]).await.is_ok() {}
            });
        }
    }
    let kind = path.clone();
    let streams = connection.clone();
    tokio::spawn(async move {
        while let Ok((send, receive)) = streams.accept_bi().await {
            tokio::spawn(stream(kind.clone(), streams.clone(), send, receive));
        }
    });
    println!("gone wt {path} {}", connection.closed().await);
}

async fn stream(path: String, connection: Connection, mut send: SendStream, mut receive: RecvStream) {
    let mut buffer = vec![0; 65536];
    match path.as_str() {
        "/end" => {
            let _ = send.write_all(b"end").await;
            let _ = send.finish().await;
        }
        "/flood" => {
            let mut number = 0;
            while send.write_all(&block(number, 65536)).await.is_ok() {
                number += 1;
            }
        }
        "/close" => {
            let _ = receive.read(&mut buffer).await;
            connection.close(4001u32.into(), b"bye");
        }
        _ => {
            while let Ok(Some(count)) = receive.read(&mut buffer).await {
                if send.write_all(&buffer[..count]).await.is_err() {
                    break;
                }
            }
        }
    }
}
