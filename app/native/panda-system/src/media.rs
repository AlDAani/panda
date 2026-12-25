//! media-pause and media-resume ID...: the players in Windows' own media controls, so Panda needs to know none of them
//! better than by name. Only music players: a browser among them may be the call itself.

const PLAYERS: &[&str] = &["spotify", "applemusic", "zunemusic", "itunes"];

/// By the id Windows gives an app: "Spotify.exe", "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Microsoft.ZuneMusic_8wekyb3d8bbwe!…"
pub fn is_player(id: &str) -> bool {
    let id = id.to_lowercase();
    PLAYERS.iter().any(|p| id.contains(p))
}

#[cfg(windows)]
mod sessions {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };

    fn all() -> windows::core::Result<Vec<(String, Session)>> {
        let list = Manager::RequestAsync()?.get()?.GetSessions()?;
        let mut out = Vec::new();
        for s in &list {
            out.push((s.SourceAppUserModelId()?.to_string(), s))
        }
        Ok(out)
    }

    fn playing(s: &Session) -> bool {
        s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|x| x == Status::Playing)
    }

    /// Which players were playing and stopped: those, and no other, are started again
    pub fn pause() -> Vec<String> {
        let paused = |(id, s): &(String, Session)| super::is_player(id) && playing(s) && s.TryPauseAsync().and_then(|a| a.get()).unwrap_or(false);
        all().unwrap_or_default().into_iter().filter(paused).map(|(id, _)| id).collect()
    }

    pub fn resume(ids: &[String]) -> Vec<String> {
        let resumed = |(id, s): &(String, Session)| ids.contains(id) && !playing(s) && s.TryPlayAsync().and_then(|a| a.get()).unwrap_or(false);
        all().unwrap_or_default().into_iter().filter(resumed).map(|(id, _)| id).collect()
    }
}
#[cfg(windows)]
pub use sessions::{pause, resume};

#[cfg(test)]
mod tests {
    #[test]
    fn music_players_and_no_browser() {
        for id in ["Spotify.exe", "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic", "AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"] {
            assert!(super::is_player(id), "{id}");
        }
        for id in ["Chrome", "MSEdge", "308046B0AF4A39CB", "browser.exe", "Zoom.exe", ""] {
            assert!(!super::is_player(id), "{id}");
        }
    }
}
