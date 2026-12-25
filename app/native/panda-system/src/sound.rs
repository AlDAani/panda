//! dictation-sound: the wavs in resources\sounds, next to resources\bin, the same ones the Mac plays.

#[derive(Debug, PartialEq)]
pub struct Cue {
    pub file: &'static str,
    /// Dictation's two are Windows' own kind of sound, so its slider for system sounds holds for them, one of Windows'
    /// stands in for a missing file, and they keep quiet at a password. What a recording says is heard during a call,
    /// and Windows lets no new system sound through while a call app plays: those are ordinary sounds, always played.
    pub dictation: bool,
}

pub const USAGE: &str = "dictation-sound start|done|rec-start|rec-stop|rec-trouble|rec-call";

pub fn cue(name: &str) -> Option<Cue> {
    let (file, dictation) = match name {
        "start" => ("dictation-start.wav", true),
        "done" => ("dictation-done.wav", true),
        "rec-start" => ("rec-start.wav", false),
        "rec-stop" => ("rec-stop.wav", false),
        "rec-trouble" => ("rec-trouble.wav", false),
        "rec-call" => ("rec-call.wav", false),
        _ => return None,
    };
    Some(Cue { file, dictation })
}

/// Returns when the sound has ended. False: Windows did not play it, or the file is not there.
#[cfg(windows)]
pub fn play(cue: &Cue) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Media::Audio::{PlaySoundW, SND_ALIAS, SND_FILENAME, SND_FLAGS, SND_NODEFAULT, SND_SYNC, SND_SYSTEM};
    let path = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.parent()?.join("sounds").join(cue.file)));
    let path: Option<Vec<u16>> = path.map(|p| p.as_os_str().encode_wide().chain([0]).collect());
    let play = |flags: SND_FLAGS| path.as_ref().is_some_and(|p| unsafe { PlaySoundW(PCWSTR(p.as_ptr()), None, SND_FILENAME | SND_SYNC | SND_NODEFAULT | flags) }.as_bool());
    if !cue.dictation {
        return play(Default::default());
    }
    // nothing to hear at a password is as it should be
    if !crate::win::dictation_target().allows_sound() || play(SND_SYSTEM) {
        return true;
    }
    let alias = if cue.file == "dictation-start.wav" { w!("SystemDefault") } else { w!("SystemAsterisk") };
    // as before the recording's sounds came: dictation goes on without its sound, so this is no failure
    let _ = unsafe { PlaySoundW(alias, None, SND_ALIAS | SND_SYNC | SND_NODEFAULT | SND_SYSTEM) };
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_names_signals_and_dictation_use() {
        for name in ["start", "done"] {
            assert!(cue(name).unwrap().dictation);
        }
        // src/main/signals.ts: rec-<cue>
        for name in ["rec-start", "rec-stop", "rec-trouble", "rec-call"] {
            assert_eq!(cue(name), Some(Cue { file: ["rec-start.wav", "rec-stop.wav", "rec-trouble.wav", "rec-call.wav"].into_iter().find(|f| f.starts_with(name)).unwrap(), dictation: false }));
        }
        assert_eq!(cue(""), None);
        assert_eq!(cue("rec-"), None);
    }

    #[test]
    fn every_sound_is_in_the_app() {
        let sounds = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../resources/sounds");
        for name in ["start", "done", "rec-start", "rec-stop", "rec-trouble", "rec-call"] {
            assert!(sounds.join(cue(name).unwrap().file).exists(), "{name}");
        }
    }
}
