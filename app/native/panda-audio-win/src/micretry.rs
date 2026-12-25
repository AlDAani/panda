//! A microphone that does not start (another program has it for itself, a headset that is still connecting, a computer
//! that has just woken up) is tried again for as long as the recording runs, or the person's side would be missing for the
//! rest of the meeting. As the Mac's helper does it (native/panda-audio/main.swift, retryMic); told to the app here, since
//! nothing else on Windows says that a side is missing.
use std::time::Duration;

/// Windows' privacy setting keeps desktop apps from the microphone
pub const BLOCKED: &str = "no-mic";
/// no sound from a microphone that Panda may use
pub const LOST: &str = "mic-lost";
/// takes either of them back
pub const BACK: &str = "mic-back";

#[derive(Default)]
pub struct MicRetry {
    /// starts that came to nothing, in a row
    tries: u32,
    /// started, and no sound of it yet
    waiting: bool,
    /// the warning that stands
    told: Option<&'static str>,
}

#[derive(Debug, PartialEq)]
pub struct Next {
    pub after: Duration,
    /// the chosen microphone had its two tries: Windows' own takes its place
    pub give_way: bool,
    pub warn: Option<&'static str>,
}

impl MicRetry {
    /// A start failed, or what had started went away before any sound of it came. chosen: it is the one the person picked.
    /// Tried again after 1, 2, 4, and then every 5 seconds. A blocked one too: the hint asks the person to allow it, and
    /// the recording that is on should have it then.
    pub fn failed(&mut self, blocked: bool, chosen: bool) -> Next {
        self.tries += 1;
        self.waiting = false;
        // the third failure is about three seconds after the first: before it, this may be over without a word
        let now = if blocked { Some(BLOCKED) } else { (self.tries >= 3).then_some(LOST) };
        let warn = now.filter(|w| self.told != Some(*w));
        self.told = now.or(self.told);
        Next { after: Duration::from_secs((1 << (self.tries - 1).min(3)).min(5)), give_way: chosen && !blocked && self.tries >= 2, warn }
    }

    /// It started. That is no sound yet: some go away again at once
    pub fn started(&mut self) {
        self.waiting = true;
    }

    /// What started went away. true: before it was heard, which is a start that failed
    pub fn lost(&self) -> bool {
        self.waiting
    }

    /// Its sound came in. The warning to send, when one has to be taken back
    pub fn heard(&mut self) -> Option<&'static str> {
        self.tries = 0;
        self.waiting = false;
        self.told.take().map(|_| BACK)
    }

    /// The person picked a microphone: it has tries of its own
    pub fn picked(&mut self) {
        self.tries = 0;
    }

    /// Failures in a row so far; 0 as long as it is heard
    pub fn tries(&self) -> u32 {
        self.tries
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tries_again_for_as_long_as_it_takes_and_says_so_once() {
        let mut r = MicRetry::default();
        let all: Vec<_> = (0..6).map(|_| r.failed(false, false)).map(|n| (n.after.as_secs(), n.give_way, n.warn)).collect();
        assert_eq!(all, [(1, false, None), (2, false, None), (4, false, Some(LOST)), (5, false, None), (5, false, None), (5, false, None)]);
        for _ in 0..100 {
            assert_eq!(r.failed(false, false).after.as_secs(), 5);
        }
        assert_eq!(r.heard(), Some(BACK));
        assert_eq!((r.heard(), r.tries()), (None, 0));
        // the next loss is a new one
        assert_eq!(r.failed(false, false), Next { after: Duration::from_secs(1), give_way: false, warn: None });
    }

    #[test]
    fn one_that_starts_and_goes_away_before_it_is_heard_has_failed() {
        let mut r = MicRetry::default();
        r.started();
        assert!(r.lost());
        r.failed(false, false);
        r.started();
        assert_eq!((r.lost(), r.tries()), (true, 1));
        r.heard();
        assert_eq!((r.lost(), r.tries()), (false, 0));
    }

    #[test]
    fn a_moment_without_it_is_not_worth_a_word() {
        let mut r = MicRetry::default();
        r.failed(false, false);
        r.failed(false, false);
        assert_eq!(r.heard(), None);
    }

    #[test]
    fn the_chosen_one_gives_way_after_two_tries() {
        let mut r = MicRetry::default();
        assert!(!r.failed(false, true).give_way);
        assert!(r.failed(false, true).give_way);
        // picked again by hand: two more
        r.picked();
        assert!(!r.failed(false, true).give_way);
        assert!(r.failed(false, true).give_way);
    }

    #[test]
    fn a_blocked_one_is_told_at_once_and_noticed_when_it_is_allowed() {
        let mut r = MicRetry::default();
        assert_eq!(r.failed(true, true), Next { after: Duration::from_secs(1), give_way: false, warn: Some(BLOCKED) });
        assert_eq!(r.failed(true, true), Next { after: Duration::from_secs(2), give_way: false, warn: None });
        // allowed now, but another program has it: that is another warning
        assert_eq!(r.failed(false, false).warn, Some(LOST));
        assert_eq!(r.heard(), Some(BACK));
    }
}
