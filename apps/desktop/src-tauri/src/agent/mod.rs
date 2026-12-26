//! AI 接入：让本机的 agent 读写待办。
//!
//! agent 启动 `DoLaToDo --mcp`（见 `pipe`），它把标准输入输出接到正在运行的软件；
//! 软件只在 127.0.0.1 上监听，连接要先给出令牌，消息交给界面进程里的 MCP 服务处理。
//! 端口和令牌写在数据目录的 `agent.json`：文件存在就表示开关是打开的。

pub mod pipe;

use std::collections::HashMap;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use rand::RngCore;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

/// 由开机自启或 agent 启动时带上，只在托盘里运行
pub const BACKGROUND_ARG: &str = "--background";
const READY: &str = "ok";
const MAX_LINE: u64 = 4 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 32;

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct Endpoint {
    port: u16,
    token: String,
}

fn endpoint_path(dir: &Path) -> PathBuf {
    dir.join("agent.json")
}

fn write_endpoint(dir: &Path, endpoint: &Endpoint) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let tmp = dir.join(format!("agent.{}.tmp", std::process::id()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = options
        .open(&tmp)
        .and_then(|mut file| file.write_all(&serde_json::to_vec(endpoint)?))
        .and_then(|()| fs::rename(&tmp, endpoint_path(dir)));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// 读一行，不含换行；对方关闭连接时返回 None
fn read_line(reader: &mut impl BufRead, limit: u64) -> io::Result<Option<String>> {
    let mut line = String::new();
    let read = reader.take(limit).read_line(&mut line)?;
    if read as u64 == limit && !line.ends_with('\n') {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "line too long"));
    }
    line.truncate(line.trim_end_matches(['\r', '\n']).len());
    Ok((read > 0).then_some(line))
}

fn write_line(writer: &mut (impl Write + ?Sized), line: &str) -> io::Result<()> {
    writer.write_all(format!("{line}\n").as_bytes())?;
    writer.flush()
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AgentEvent {
    Open { id: u64 },
    Message { id: u64, line: String },
    Close { id: u64 },
}

type Sink = Arc<dyn Fn(AgentEvent) + Send + Sync>;

#[derive(Default)]
struct Connections {
    closed: bool,
    next_id: u64,
    streams: HashMap<u64, Arc<Mutex<TcpStream>>>,
}

/// 一次监听；关掉开关或界面重新加载时整个丢弃
struct Listener {
    port: u16,
    connections: Arc<Mutex<Connections>>,
}

fn lock<T: ?Sized>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Listener {
    fn start(token: String, sink: Sink) -> io::Result<Self> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = listener.local_addr()?.port();
        let connections = Arc::new(Mutex::new(Connections::default()));
        let shared = connections.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                if lock(&shared).closed {
                    break;
                }
                let Ok(stream) = stream else {
                    std::thread::sleep(Duration::from_millis(100));
                    continue;
                };
                let (token, shared, sink) = (token.clone(), shared.clone(), sink.clone());
                std::thread::spawn(move || {
                    if let Err(e) = serve(stream, &token, &shared, &sink) {
                        crate::logging::warn(None, "rust.agent", &format!("connection: {e}"));
                    }
                });
            }
        });
        Ok(Self { port, connections })
    }

    fn send(&self, id: u64, line: &str) -> io::Result<()> {
        let stream = lock(&self.connections).streams.get(&id).cloned();
        match stream {
            Some(stream) => write_line(&mut *lock(&stream), line),
            None => Ok(()), // agent 已经断开，不需要这条回复了
        }
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        let streams = {
            let mut connections = lock(&self.connections);
            connections.closed = true;
            std::mem::take(&mut connections.streams)
        };
        for stream in streams.values() {
            let _ = lock(stream).shutdown(Shutdown::Both);
        }
        // 让阻塞在 accept 上的线程醒来退出
        let _ = connect(self.port);
    }
}

/// 本机端口没有程序监听时，Windows 会重试约 2 秒才报错，所以限时
fn connect(port: u16) -> io::Result<TcpStream> {
    let stream = TcpStream::connect_timeout(
        &SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
        Duration::from_millis(500),
    )?;
    stream.set_nodelay(true)?;
    Ok(stream)
}

fn serve(
    stream: TcpStream,
    token: &str,
    connections: &Mutex<Connections>,
    sink: &Sink,
) -> io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_write_timeout(Some(Duration::from_secs(10)))?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    if read_line(&mut reader, 256)?.as_deref() != Some(token) {
        return Ok(());
    }
    stream.set_read_timeout(None)?;
    let mut writer = stream;
    write_line(&mut writer, READY)?;

    let id = {
        let mut connections = lock(connections);
        if connections.closed || connections.streams.len() >= MAX_CONNECTIONS {
            return Ok(());
        }
        connections.next_id += 1;
        let id = connections.next_id;
        connections.streams.insert(id, Arc::new(Mutex::new(writer)));
        id
    };
    sink(AgentEvent::Open { id });
    let result = loop {
        match read_line(&mut reader, MAX_LINE) {
            Ok(Some(line)) if line.is_empty() => {}
            Ok(Some(line)) => sink(AgentEvent::Message { id, line }),
            Ok(None) => break Ok(()),
            // agent 被直接结束，或开关刚关掉
            Err(e) if e.kind() != io::ErrorKind::InvalidData => break Ok(()),
            Err(e) => break Err(e),
        }
    };
    lock(connections).streams.remove(&id);
    let _ = reader.get_ref().shutdown(Shutdown::Both);
    sink(AgentEvent::Close { id });
    result
}

#[derive(Default)]
struct Agent {
    events: Option<Channel<AgentEvent>>,
    listener: Option<Arc<Listener>>,
}

#[derive(Default)]
pub struct AgentState(Mutex<Agent>);

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn listen(agent: &mut Agent, dir: &Path) -> Result<(), String> {
    agent.listener = None;
    let Some(events) = agent.events.clone() else {
        return Err("agent bridge is not attached".into());
    };
    let mut secret = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut secret);
    let token: String = secret.iter().map(|b| format!("{b:02x}")).collect();
    let sink: Sink = Arc::new(move |event| {
        if let Err(e) = events.send(event) {
            crate::logging::warn(None, "rust.agent", &format!("forward: {e}"));
        }
    });
    let listener = Listener::start(token.clone(), sink).map_err(|e| e.to_string())?;
    let port = listener.port;
    write_endpoint(dir, &Endpoint { port, token })
        .map_err(|e| format!("{}: {e}", endpoint_path(dir).display()))?;
    agent.listener = Some(Arc::new(listener));
    Ok(())
}

/// 界面已能处理消息；重新加载界面后旧连接作废
#[tauri::command]
pub async fn agent_attach(
    app: AppHandle,
    state: State<'_, AgentState>,
    events: Channel<AgentEvent>,
) -> Result<(), String> {
    let dir = data_dir(&app)?;
    let mut agent = lock(&state.0);
    agent.listener = None;
    agent.events = Some(events);
    if endpoint_path(&dir).exists() {
        listen(&mut agent, &dir)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn agent_set_enabled(
    app: AppHandle,
    state: State<'_, AgentState>,
    enabled: bool,
) -> Result<(), String> {
    let dir = data_dir(&app)?;
    let mut agent = lock(&state.0);
    if enabled {
        return listen(&mut agent, &dir);
    }
    agent.listener = None;
    match fs::remove_file(endpoint_path(&dir)) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub async fn agent_send(state: State<'_, AgentState>, id: u64, line: String) -> Result<(), String> {
    let Some(listener) = lock(&state.0).listener.clone() else {
        return Ok(());
    };
    crate::run_blocking(move || listener.send(id, &line).map_err(|e| e.to_string())).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    enabled: bool,
    /// agent 用来启动连接程序的可执行文件
    program: String,
}

#[tauri::command]
pub async fn agent_status(app: AppHandle) -> Result<AgentStatus, String> {
    Ok(AgentStatus {
        enabled: endpoint_path(&data_dir(&app)?).exists(),
        program: pipe::program()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn start() -> (Listener, mpsc::Receiver<AgentEvent>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let sink: Sink = Arc::new(move |event| {
            let _ = lock(&tx).send(event);
        });
        (Listener::start("secret".into(), sink).unwrap(), rx)
    }

    fn next(rx: &mpsc::Receiver<AgentEvent>) -> AgentEvent {
        rx.recv_timeout(Duration::from_secs(5)).unwrap()
    }

    fn open(port: u16, token: &str) -> (TcpStream, BufReader<TcpStream>) {
        let mut stream = connect(port).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        write_line(&mut stream, token).unwrap();
        let reader = BufReader::new(stream.try_clone().unwrap());
        (stream, reader)
    }

    #[test]
    fn forwards_messages_both_ways() {
        let (listener, rx) = start();
        let (mut stream, mut reader) = open(listener.port, "secret");
        assert_eq!(read_line(&mut reader, 64).unwrap().as_deref(), Some(READY));
        assert_eq!(next(&rx), AgentEvent::Open { id: 1 });
        write_line(&mut stream, "{\"标题\":1}").unwrap();
        assert_eq!(
            next(&rx),
            AgentEvent::Message {
                id: 1,
                line: "{\"标题\":1}".into()
            }
        );
        listener.send(1, "回复").unwrap();
        assert_eq!(read_line(&mut reader, 64).unwrap().as_deref(), Some("回复"));
        stream.shutdown(Shutdown::Both).unwrap();
        assert_eq!(next(&rx), AgentEvent::Close { id: 1 });
        listener.send(1, "迟到的回复").unwrap();
    }

    #[test]
    fn wrong_token_is_dropped_without_an_answer() {
        let (listener, rx) = start();
        let (_stream, mut reader) = open(listener.port, "guess");
        assert!(matches!(read_line(&mut reader, 64), Ok(None) | Err(_)));
        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());
    }

    #[test]
    fn turning_off_closes_connections_and_the_port() {
        let (listener, rx) = start();
        let port = listener.port;
        let (_stream, mut reader) = open(port, "secret");
        read_line(&mut reader, 64).unwrap();
        next(&rx);
        drop(listener);
        assert!(matches!(read_line(&mut reader, 64), Ok(None) | Err(_)));
        std::thread::sleep(Duration::from_millis(200));
        assert!(connect(port).is_err());
    }

    #[test]
    fn overlong_lines_are_rejected() {
        let mut input = io::Cursor::new(b"123456789\n".to_vec());
        assert!(read_line(&mut input, 4).is_err());
        let mut input = io::Cursor::new(b"abc\r\nlast".to_vec());
        assert_eq!(read_line(&mut input, 64).unwrap().as_deref(), Some("abc"));
        assert_eq!(read_line(&mut input, 64).unwrap().as_deref(), Some("last"));
        assert_eq!(read_line(&mut input, 64).unwrap(), None);
    }
}
