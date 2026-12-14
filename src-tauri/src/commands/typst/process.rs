use std::ffi::OsStr;
use std::io::Read;
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub(super) const SHORT_CMD_TIMEOUT: Duration = Duration::from_secs(10);
pub(super) const COMPILE_CMD_TIMEOUT: Duration = Duration::from_secs(60);
const CMD_POLL_INTERVAL: Duration = Duration::from_millis(25);
const MAX_COMMAND_OUTPUT_BYTES: usize = 8 * 1024 * 1024;

pub(super) fn create_hidden_command(program: &OsStr) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn format_timeout(timeout: Duration) -> String {
    if timeout.as_secs() > 0 && timeout.subsec_millis() == 0 {
        format!("{}s", timeout.as_secs())
    } else {
        format!("{}ms", timeout.as_millis())
    }
}

pub(super) fn read_pipe_capped<R: Read>(mut reader: R, max_bytes: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                if out.len() < max_bytes {
                    let take = (max_bytes - out.len()).min(n);
                    out.extend_from_slice(&chunk[..take]);
                }
            }
            Err(_) => break,
        }
    }
    out
}

pub(super) fn run_command_with_timeout(
    cmd: &mut Command,
    timeout: Duration,
    stop_flag: Option<&Arc<AtomicBool>>,
) -> Result<Output, String> {
    if stop_flag
        .map(|flag| flag.load(Ordering::SeqCst))
        .unwrap_or(false)
    {
        return Err("Typst command cancelled.".to_string());
    }

    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn command: {e}"))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_handle = std::thread::spawn(move || {
        if let Some(pipe) = stdout_pipe {
            read_pipe_capped(pipe, MAX_COMMAND_OUTPUT_BYTES)
        } else {
            Vec::new()
        }
    });

    let stderr_handle = std::thread::spawn(move || {
        if let Some(pipe) = stderr_pipe {
            read_pipe_capped(pipe, MAX_COMMAND_OUTPUT_BYTES)
        } else {
            Vec::new()
        }
    });

    let started = Instant::now();
    let exit_status = loop {
        match child.try_wait() {
            Ok(Some(exit_status)) => break exit_status,
            Ok(None) => {
                if stop_flag
                    .map(|flag| flag.load(Ordering::SeqCst))
                    .unwrap_or(false)
                {
                    let _ = child.kill();
                    let _ = child.wait();
                    // Do not join reader threads on cancellation: a grandchild process may
                    // still hold stdout/stderr open and block read_to_end indefinitely.
                    return Err("Typst command cancelled.".to_string());
                }
                if started.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!(
                        "Command timed out after {}",
                        format_timeout(timeout)
                    ));
                }
                std::thread::sleep(CMD_POLL_INTERVAL);
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Failed while waiting for command: {e}"));
            }
        }
    };

    let stdout = stdout_handle.join().unwrap_or_default();
    let stderr = stderr_handle.join().unwrap_or_default();

    Ok(Output {
        status: exit_status,
        stdout,
        stderr,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aborts_immediately_when_stop_flag_already_true() {
        let stop_flag = Arc::new(AtomicBool::new(true));
        let mut cmd =
            create_hidden_command(OsStr::new("nonexistent-binary-for-cancel-test"));
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_secs(5), Some(&stop_flag)).unwrap_err();
        assert!(err.contains("cancelled"));
    }

    #[cfg(unix)]
    #[test]
    fn kills_command_when_timeout_expires() {
        let mut cmd = create_hidden_command(OsStr::new("sleep"));
        cmd.arg("5");
        let started = Instant::now();
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_millis(100), None).unwrap_err();
        assert!(err.contains("timed out"));
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "command should have been killed promptly, elapsed: {:?}",
            started.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn returns_promptly_on_timeout_even_when_grandchild_holds_pipes() {
        let mut cmd = create_hidden_command(OsStr::new("sh"));
        cmd.arg("-c").arg("sleep 3 & sleep 3");
        let started = Instant::now();
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_millis(100), None).unwrap_err();
        assert!(err.contains("timed out"));
        assert!(
            started.elapsed() < Duration::from_secs(1),
            "timeout must not block on stdout/stderr reader threads, elapsed: {:?}",
            started.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn kills_command_when_stop_flag_is_set() {
        let stop_flag = Arc::new(AtomicBool::new(false));
        let flag_setter = Arc::clone(&stop_flag);
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            flag_setter.store(true, Ordering::SeqCst);
        });

        let mut cmd = create_hidden_command(OsStr::new("sleep"));
        cmd.arg("5");
        let started = Instant::now();
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_secs(5), Some(&stop_flag)).unwrap_err();
        let _ = handle.join();
        assert!(err.contains("cancelled"));
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "command should have been cancelled promptly, elapsed: {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn read_pipe_capped_truncates_at_limit_and_drains_remaining() {
        let payload = vec![b'a'; 20_000];
        let capped = read_pipe_capped(std::io::Cursor::new(payload), 1024);
        assert_eq!(capped.len(), 1024);
        assert!(capped.iter().all(|&b| b == b'a'));
    }
}
