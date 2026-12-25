//! update-run PID SETUP APP FAILED: what swap.sh is on a Mac (src/main/updaterMac.ts). A copy of this program, outside the
//! install folder, waits for Panda to quit, runs the downloaded installer without a window, and opens Panda again,
//! whichever one is there then. A failure is written to FAILED, for that Panda to tell the person.

#[derive(Debug, PartialEq)]
pub enum Next {
    /// the new one is in place
    Open,
    /// the old one is still there: it opens and says that the update did not go in
    OpenOld,
    /// nothing is left to open: the installer comes up with its window, for the person to go on with
    ShowSetup,
}

/// Panda.exe, as far as it says which one it is: its size, and when it was built
pub type Stamp = Option<(u64, std::time::SystemTime)>;
pub fn stamp(app: &str) -> Stamp {
    let file = std::fs::metadata(app).ok()?;
    Some((file.len(), file.modified().ok()?))
}

/// code: how the installer ended; none: it could not be started (blocked, or gone). before, after: Panda.exe. An installer
/// that could not write a file goes on without a word and ends with 0: the same Panda.exe says that nothing went in.
pub fn next(code: Option<i32>, before: Stamp, after: Stamp) -> Next {
    match (code, after) {
        (_, None) => Next::ShowSetup,
        (Some(0), Some(_)) if before != after => Next::Open,
        _ => Next::OpenOld,
    }
}

/// Windows takes the same path in any case, and with either slash
pub fn same_path(a: &str, b: &str) -> bool {
    let plain = |p: &str| p.replace('/', "\\").to_lowercase();
    plain(a) == plain(b)
}

#[cfg(windows)]
pub fn run(args: &[String]) -> i32 {
    use std::path::Path;
    use std::process::Command;
    use std::time::{Duration, Instant};
    let [pid, setup, app, failed] = args else {
        eprintln!("update-run PID SETUP APP FAILED");
        return 1;
    };
    let Ok(pid) = pid.parse::<u32>() else { return 1 };
    // two minutes: Panda saves what it has on its way out
    if !crate::win::wait_for_end(pid, app, 120_000) {
        return 1;
    }
    // from its own folder: Panda clears away the one this program stands in, and Windows keeps a folder that is in use
    let open = || Command::new(app).arg("--updated").current_dir(Path::new(app).parent().unwrap_or(Path::new("."))).spawn();
    // its windows and services are programs of the same name, and some end a moment after it. One that stays was opened
    // again meanwhile: the installer would end it, so the update waits for the next restart
    let patience = Instant::now() + Duration::from_secs(10);
    while crate::win::is_running(app) {
        if Instant::now() > patience {
            return i32::from(open().is_err());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let _ = std::fs::remove_file(failed);
    let before = stamp(app);
    let ended = Command::new(setup).args(["/S", "--updated"]).status();
    let code = ended.as_ref().ok().and_then(|s| s.code());
    let next = next(code, before, stamp(app));
    if next != Next::Open {
        let why = match &ended {
            Ok(s) if s.success() => "the installer ended well, but Panda.exe is the one from before".to_string(),
            Ok(s) => format!("the installer ended with {:?}", s.code()),
            Err(e) => format!("the installer did not start: {e}"),
        };
        let _ = std::fs::write(failed, why);
    }
    let opened = match next {
        Next::Open | Next::OpenOld => open(),
        Next::ShowSetup => Command::new(setup).arg("--updated").spawn(),
    };
    i32::from(opened.is_err())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whatever_happens_something_opens() {
        let at = |s| Some((1, std::time::UNIX_EPOCH + std::time::Duration::from_secs(s)));
        assert_eq!(next(Some(0), at(1), at(2)), Next::Open);
        assert_eq!(next(Some(0), None, at(2)), Next::Open);
        for code in [Some(1), Some(2), None] {
            assert_eq!(next(code, at(1), at(2)), Next::OpenOld);
            assert_eq!(next(code, at(1), None), Next::ShowSetup);
        }
        assert_eq!(next(Some(0), at(1), None), Next::ShowSetup);
    }

    #[test]
    fn an_installer_that_wrote_nothing_did_not_update() {
        let app = std::env::temp_dir().join(format!("panda-stamp-{}", std::process::id()));
        let path = app.to_str().unwrap();
        std::fs::write(&app, "old").unwrap();
        let before = stamp(path);
        assert_eq!(next(Some(0), before, stamp(path)), Next::OpenOld);
        std::fs::write(&app, "the new one").unwrap();
        assert_eq!(next(Some(0), before, stamp(path)), Next::Open);
        std::fs::remove_file(&app).unwrap();
        assert_eq!(next(Some(0), before, stamp(path)), Next::ShowSetup);
    }

    #[test]
    fn one_place_is_one_place_however_it_is_written() {
        assert!(same_path(r"C:\Users\Анна\AppData\Local\Programs\Panda\Panda.exe", "c:/users/анна/appdata/local/programs/panda/panda.exe"));
        assert!(!same_path(r"C:\Programs\Panda\Panda.exe", r"D:\Programs\Panda\Panda.exe"));
    }
}
