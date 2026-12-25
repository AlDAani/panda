//! panda-system: the subcommands of panda-mac (app/native/panda-mac/main.swift) that Panda needs on Windows, with the
//! same arguments and the same JSON on stdout, so src/main/detectSignals.ts reads either helper.
//!
//!   mic-apps               [{"bundleId","name","pid"}] for each app recording from a microphone now
//!   running-apps ID...     the IDs that have a running process
//!   browser-title ID       {"title": the app's front window title, or null}
//!   call-watch MS ID...    one JSON line every MS with the call app's windows (panda-mac's call-watch)
//!   held KEYS              returns once one of the shortcut's modifier keys is let go
//!   escape-watch           "escape" for each press of Escape, until stdin closes
//!   dictation-sound CUE    plays a sound of Panda's and exits when it ends: start, done, rec-start, rec-stop,
//!                          rec-trouble, rec-call
//!   dictation-deliver MODE copies for local clipboard history and pastes in eligible controls
//!   media-pause            pauses the music players that play now: {"paused":[ids]}
//!   media-resume ID...     and starts those again: {"resumed":[ids]}
//!   update-run PID SETUP APP FAILED   puts a downloaded update in place (update.rs)
//!
//! IDs are the program's file name, lowercased: "zoom.exe".

// Off Windows only the rules are compiled, for their tests; no command works there.
#![cfg_attr(not(windows), allow(dead_code))]

mod call;
#[cfg(windows)]
mod clipboard;
mod media;
// parts of it are only for the tests
#[allow(dead_code)]
mod parse;
mod sound;
mod update;
#[cfg(windows)]
mod win;
#[cfg(windows)]
mod wincalls;

#[cfg(not(windows))]
fn main() {
    eprintln!("panda-system works on Windows only");
    std::process::exit(1)
}

#[cfg(windows)]
fn out(v: serde_json::Value) {
    use std::io::Write;
    let mut stdout = std::io::stdout().lock();
    let _ = writeln!(stdout, "{v}");
    let _ = stdout.flush();
}

#[cfg(windows)]
fn fail(msg: &str) -> ! {
    eprintln!("{msg}");
    std::process::exit(1)
}

#[cfg(windows)]
const USAGE: &str = "panda-system mic-apps | running-apps APP_ID... | browser-title APP_ID | call-watch MS APP_ID... | held KEYS | escape-watch | dictation-sound CUE | dictation-deliver MODE | media-pause | media-resume ID... | update-run PID SETUP APP FAILED";

#[cfg(windows)]
fn main() {
    use serde_json::json;
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("mic-apps") => out(parse::apps_json(&win::mic_apps())),
        Some("running-apps") => out(json!(win::running_apps(&args[1..]))),
        Some("browser-title") => {
            if args.len() < 2 {
                fail("browser-title APP_ID")
            }
            out(json!({ "title": win::window_title(&args[1]) }))
        }
        Some("call-watch") => {
            if args.len() < 3 {
                fail("call-watch MS APP_ID...")
            }
            wincalls::watch(args[1].parse::<u64>().unwrap_or(400), &args[2..])
        }
        Some("held") => win::held(args.get(1).map(String::as_str).unwrap_or("")),
        Some("escape-watch") => win::escape_watch(),
        Some("dictation-sound") => {
            let Some(cue) = args.get(1).and_then(|name| sound::cue(name)) else { fail(sound::USAGE) };
            if !sound::play(&cue) {
                fail(&format!("{} was not played", cue.file))
            }
        }
        Some("dictation-deliver") => match args.get(1).map(String::as_str) {
            Some(mode @ ("paste" | "copy" | "copy-only")) if args.len() == 2 ||
                (args.len() == 3 && mode == "paste" && args[2] == "restore") => {
                let result = clipboard::transfer(mode != "copy", mode == "paste", args.len() == 3).unwrap_or(clipboard::Transfer::Failed);
                std::process::exit(result as i32);
            }
            _ => std::process::exit(1),
        },
        Some("media-pause") => out(json!({ "paused": media::pause() })),
        Some("media-resume") => out(json!({ "resumed": media::resume(&args[1..]) })),
        Some("update-run") => std::process::exit(update::run(&args[1..])),
        _ => fail(USAGE),
    }
}
