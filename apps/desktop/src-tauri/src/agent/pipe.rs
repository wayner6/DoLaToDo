//! `DoLaToDo --mcp`：由 agent 启动，把标准输入输出接到正在运行的软件。
//! 只读 `agent.json`，不碰待办数据；标准输出只能写 MCP 消息。

use std::fs;
use std::io::{self, BufReader, Write};
use std::net::{Shutdown, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::{
    connect, endpoint_path, lock, read_line, write_line, Endpoint, BACKGROUND_ARG, MAX_LINE, READY,
};

pub const MCP_ARG: &str = "--mcp";
/// 中间进程：启动软件后立刻退出，agent 结束自己的子进程时不会连带关掉软件
pub const LAUNCH_ARG: &str = "--launch-background";

const START_TIMEOUT: Duration = Duration::from_secs(30);

const TURNED_OFF: &str = "AI access is turned off in DoLaToDo. Ask the user to open DoLaToDo and turn it on under Settings > AI access.";
const NOT_RUNNING: &str =
    "DoLaToDo is not running and could not be started. Ask the user to open DoLaToDo, then try again.";
const CLOSED: &str =
    "DoLaToDo closed before answering. The change may or may not have been saved; read the tasks again before retrying.";

/// AppImage 每次运行都挂载到不同位置，要用 AppImage 文件本身
pub fn program() -> io::Result<PathBuf> {
    match std::env::var_os("APPIMAGE") {
        Some(path) => Ok(path.into()),
        None => std::env::current_exe(),
    }
}

/// 从应用包（如 Claude 桌面版）里启动的程序，写 AppData 时会被转到另一份私有目录。
/// 由它启动 DoLaToDo 会产生两份待办，所以这种情况下只提示用户自己打开。
#[cfg(windows)]
fn has_package_identity() -> bool {
    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFullName(length: *mut u32, name: *mut u16) -> i32;
    }
    let mut length = 0;
    unsafe {
        GetCurrentPackageFullName(&mut length, std::ptr::null_mut()) != APPMODEL_ERROR_NO_PACKAGE
    }
}

#[cfg(not(windows))]
fn has_package_identity() -> bool {
    false
}

fn detached(arg: &str) -> io::Result<Command> {
    let program = program()?;
    let mut command = Command::new(&program);
    command
        .arg(arg)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // 不占用 agent 正在工作的文件夹
    if let Some(dir) = program.parent() {
        command.current_dir(dir);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    Ok(command)
}

fn start_app() -> io::Result<()> {
    if has_package_identity() {
        return Err(io::Error::other("started from an app package"));
    }
    detached(LAUNCH_ARG)?.status().map(|_| ())
}

/// `--launch-background` 的入口
pub fn launch() {
    if let Err(e) = detached(BACKGROUND_ARG).and_then(|mut command| command.spawn()) {
        eprintln!("failed to start DoLaToDo: {e}");
    }
}

fn handshake(endpoint: &Endpoint) -> io::Result<BufReader<TcpStream>> {
    let mut stream = connect(endpoint.port)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    write_line(&mut stream, &endpoint.token)?;
    let mut reader = BufReader::new(stream);
    if read_line(&mut reader, 64)?.as_deref() != Some(READY) {
        return Err(io::ErrorKind::ConnectionRefused.into());
    }
    Ok(reader)
}

/// 连接软件；软件没有运行时在后台启动它并等待
fn open(dir: &Path, start: &dyn Fn() -> io::Result<()>) -> Result<BufReader<TcpStream>, String> {
    let deadline = Instant::now() + START_TIMEOUT;
    let mut started = false;
    loop {
        let text = match fs::read_to_string(endpoint_path(dir)) {
            Ok(text) => text,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(TURNED_OFF.into()),
            Err(e) => return Err(format!("{NOT_RUNNING} ({e})")),
        };
        if let Ok(endpoint) = serde_json::from_str::<Endpoint>(&text) {
            if let Ok(reader) = handshake(&endpoint) {
                return Ok(reader);
            }
        }
        if !started {
            start().map_err(|e| format!("{NOT_RUNNING} ({e})"))?;
            started = true;
        }
        if Instant::now() > deadline {
            return Err(NOT_RUNNING.into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

/// 还没有收到回复的请求；连接断开后变为 None
type Pending = Arc<Mutex<Option<Vec<Value>>>>;

struct Connection {
    stream: TcpStream,
    pending: Pending,
}

impl Drop for Connection {
    fn drop(&mut self) {
        let _ = self.stream.shutdown(Shutdown::Both);
    }
}

type Output = Arc<Mutex<dyn Write + Send>>;

fn respond_error(output: &Output, id: &Value, message: &str) {
    let reply = json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32000, "message": message}});
    let _ = write_line(&mut *lock(output), &reply.to_string());
}

struct Pipe<'a> {
    dir: PathBuf,
    start: &'a dyn Fn() -> io::Result<()>,
    output: Output,
    /// 软件重启后用它重建会话，agent 不会察觉
    initialize: Option<String>,
    connection: Option<Connection>,
}

impl Pipe<'_> {
    fn reopen(&mut self, replay: bool) -> Result<(), String> {
        self.connection = None;
        let mut reader = open(&self.dir, self.start)?;
        if let Some(initialize) = self.initialize.as_deref().filter(|_| replay) {
            let initialized = json!({"jsonrpc": "2.0", "method": "notifications/initialized"});
            write_line(reader.get_mut(), initialize)
                .and_then(|()| read_line(&mut reader, MAX_LINE))
                .and_then(|_| write_line(reader.get_mut(), &initialized.to_string()))
                .map_err(|e| format!("{NOT_RUNNING} ({e})"))?;
        }
        reader
            .get_ref()
            .set_read_timeout(None)
            .map_err(|e| e.to_string())?;
        let stream = reader.get_ref().try_clone().map_err(|e| e.to_string())?;
        let pending: Pending = Arc::new(Mutex::new(Some(Vec::new())));
        self.connection = Some(Connection {
            stream,
            pending: pending.clone(),
        });
        let output = self.output.clone();
        std::thread::spawn(move || {
            while let Ok(Some(line)) = read_line(&mut reader, MAX_LINE) {
                let message: Value = serde_json::from_str(&line).unwrap_or_default();
                if message.get("method").is_none() {
                    if let Some(waiting) = lock(&pending).as_mut() {
                        waiting.retain(|id| Some(id) != message.get("id"));
                    }
                }
                if write_line(&mut *lock(&output), &line).is_err() {
                    break;
                }
            }
            for id in lock(&pending).take().unwrap_or_default() {
                respond_error(&output, &id, CLOSED);
            }
        });
        Ok(())
    }

    /// 记下请求；连接已经断开时返回 false
    fn track(&self, id: Option<&Value>) -> bool {
        let Some(connection) = &self.connection else {
            return false;
        };
        match lock(&connection.pending).as_mut() {
            Some(waiting) => {
                waiting.extend(id.cloned());
                true
            }
            None => false,
        }
    }

    fn handle(&mut self, line: &str) {
        let message: Value = serde_json::from_str(line).unwrap_or_default();
        let method = message.get("method").and_then(Value::as_str);
        let id = method.and(message.get("id"));
        let initializing = method == Some("initialize");
        if initializing {
            self.initialize = Some(line.to_string());
        }
        if !self.track(id) {
            // 通知和迟到的回复不值得为它启动软件
            if id.is_none() {
                return;
            }
            if let Err(e) = self.reopen(!initializing) {
                if let Some(id) = id {
                    respond_error(&self.output, id, &e);
                }
                return;
            }
            self.track(id);
        }
        if let Some(connection) = &mut self.connection {
            if write_line(&mut connection.stream, line).is_err() {
                // 读线程会发现断开，并答复还在等待的请求
                let _ = connection.stream.shutdown(Shutdown::Both);
            }
        }
    }
}

/// `--mcp` 的入口；agent 关闭标准输入后返回
pub fn run(identifier: &str) {
    let Some(dir) = dirs::data_dir() else {
        eprintln!("cannot locate the DoLaToDo data directory");
        return;
    };
    let mut pipe = Pipe {
        dir: dir.join(identifier),
        start: &start_app,
        output: Arc::new(Mutex::new(io::stdout())),
        initialize: None,
        connection: None,
    };
    let mut input = io::stdin().lock();
    while let Ok(Some(line)) = read_line(&mut input, MAX_LINE) {
        if !line.is_empty() {
            pipe.handle(&line);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::{write_endpoint, AgentEvent, Listener};
    use super::*;
    use std::sync::mpsc;

    struct Buffer(mpsc::Sender<Value>);
    impl Write for Buffer {
        fn write(&mut self, data: &[u8]) -> io::Result<usize> {
            let _ = self.0.send(serde_json::from_slice(data)?);
            Ok(data.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dolatodo-pipe-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// 假的软件：回复每个请求，并报告收到的方法名；不回复 "hang"
    fn fake_app(dir: &Path, seen: mpsc::Sender<String>) -> Arc<Listener> {
        let slot: Arc<Mutex<Option<Arc<Listener>>>> = Arc::default();
        let (inner, seen) = (slot.clone(), Mutex::new(seen));
        let listener = Listener::start(
            "token".into(),
            Arc::new(move |event| {
                let AgentEvent::Message { id, line } = event else {
                    return;
                };
                let message: Value = serde_json::from_str(&line).unwrap();
                let method = message["method"].as_str().unwrap().to_string();
                lock(&seen).send(method.clone()).unwrap();
                if message.get("id").is_none() || method == "hang" {
                    return;
                }
                let reply = json!({"jsonrpc": "2.0", "id": message["id"], "result": method});
                let listener = lock(&inner).clone().unwrap();
                listener.send(id, &reply.to_string()).unwrap();
            }),
        )
        .unwrap();
        let listener = Arc::new(listener);
        *lock(&slot) = Some(listener.clone());
        let endpoint = Endpoint {
            port: listener.port,
            token: "token".into(),
        };
        write_endpoint(dir, &endpoint).unwrap();
        listener
    }

    fn close(listener: &Listener) {
        let streams = std::mem::take(&mut lock(&listener.connections).streams);
        for stream in streams.values() {
            let _ = lock(stream).shutdown(Shutdown::Both);
        }
    }

    fn request(id: u64, method: &str) -> String {
        json!({"jsonrpc": "2.0", "id": id, "method": method}).to_string()
    }

    fn pipe<'a>(
        dir: &Path,
        start: &'a dyn Fn() -> io::Result<()>,
    ) -> (Pipe<'a>, mpsc::Receiver<Value>) {
        let (tx, rx) = mpsc::channel();
        let pipe = Pipe {
            dir: dir.into(),
            start,
            output: Arc::new(Mutex::new(Buffer(tx))),
            initialize: None,
            connection: None,
        };
        (pipe, rx)
    }

    fn next<T>(rx: &mpsc::Receiver<T>) -> T {
        rx.recv_timeout(Duration::from_secs(5)).unwrap()
    }

    #[test]
    fn turned_off_is_reported_without_starting_the_app() {
        let dir = temp_dir("off");
        let (mut pipe, replies) = pipe(&dir, &|| panic!("must not start the app"));
        pipe.handle(&request(1, "initialize"));
        let reply = next(&replies);
        assert_eq!(reply["id"], 1);
        assert_eq!(reply["error"]["message"], TURNED_OFF);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn starts_the_app_when_the_endpoint_is_stale() {
        let dir = temp_dir("stale");
        let stale = Endpoint {
            port: 1,
            token: "old".into(),
        };
        write_endpoint(&dir, &stale).unwrap();
        let (seen, methods) = mpsc::channel();
        let app = Mutex::new(None);
        let start = || {
            *lock(&app) = Some(fake_app(&dir, seen.clone()));
            Ok(())
        };
        let (mut pipe, replies) = pipe(&dir, &start);
        pipe.handle(&request(1, "initialize"));
        assert_eq!(next(&replies)["result"], "initialize");
        assert_eq!(next(&methods), "initialize");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn restores_the_session_after_the_app_restarts() {
        let dir = temp_dir("restart");
        let (seen, methods) = mpsc::channel();
        let app = fake_app(&dir, seen);
        let (mut pipe, replies) = pipe(&dir, &|| Ok(()));
        pipe.handle(&request(1, "initialize"));
        assert_eq!(next(&replies)["id"], 1);
        pipe.handle(&request(2, "hang"));
        assert_eq!([next(&methods), next(&methods)], ["initialize", "hang"]);

        close(&app);
        let lost = next(&replies);
        assert_eq!(
            (&lost["id"], &lost["error"]["message"]),
            (&json!(2), &json!(CLOSED))
        );

        // agent 只看到自己这次请求的回复，看不到重建会话的过程
        pipe.handle(&request(3, "tools/list"));
        assert_eq!(
            next(&replies),
            json!({"jsonrpc": "2.0", "id": 3, "result": "tools/list"})
        );
        assert_eq!(
            [next(&methods), next(&methods), next(&methods)],
            ["initialize", "notifications/initialized", "tools/list"]
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
