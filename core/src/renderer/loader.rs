//! Reads and decodes pictures on other threads, so that the game goes on meanwhile.

use std::collections::{HashSet, VecDeque};
use std::sync::mpsc::{channel, sync_channel, Receiver, Sender};
use std::sync::{Arc, Mutex};

use super::{texture, Sampling, TextureId, TextureSource};

/// Pixels that are ready for the GPU.
pub struct Picture {
    pub size: [u32; 2],
    /// RGBA, or only red. See [`Sampling::red`].
    pub pixels: Vec<u8>,
    /// See [`texture::has_soft_pixels`]. It looks at every pixel, so it is worked out here too.
    pub soft: bool,
}

pub struct Loaded {
    pub id: TextureId,
    pub sampling: Sampling,
    /// Or what went wrong.
    pub picture: Result<Picture, String>,
}

impl Loaded {
    pub fn read(id: TextureId, source: TextureSource, sampling: Sampling) -> Self {
        let picture = source.read(sampling.red).map(|(width, height, pixels)| {
            let soft = !sampling.red && texture::has_soft_pixels(&pixels, sampling.smooth);
            Picture { size: [width, height], pixels, soft }
        });
        Self { id, sampling, picture }
    }
}

type Job = (TextureId, TextureSource, Sampling);

/// Its threads begin with the first picture, and end with the loader.
#[derive(Default)]
pub struct Loader {
    threads: Option<(Sender<Job>, Receiver<Loaded>)>,
    /// Pictures that were asked for and not handed out yet.
    expected: HashSet<TextureId>,
    /// Arrived while [`Self::wait_for`] waited for another one.
    early: VecDeque<Loaded>,
}

impl Loader {
    pub fn start(&mut self, id: TextureId, source: TextureSource, sampling: Sampling) {
        self.expected.insert(id);
        let (jobs, _) = self.threads.get_or_insert_with(spawn);
        jobs.send((id, source, sampling)).expect("the threads run as long as the loader");
    }

    /// The next picture that arrived, if there is one.
    pub fn next(&mut self) -> Option<Loaded> {
        loop {
            let loaded = match self.early.pop_front() {
                Some(loaded) => loaded,
                None => self.threads.as_ref()?.1.try_recv().ok()?,
            };
            if self.expected.remove(&loaded.id) {
                return Some(loaded);
            }
        }
    }

    /// Wait for one picture. None if it is not on its way.
    pub fn wait_for(&mut self, id: TextureId) -> Option<Loaded> {
        if !self.expected.remove(&id) {
            return None;
        }
        if let Some(at) = self.early.iter().position(|loaded| loaded.id == id) {
            return self.early.remove(at);
        }
        let (_, arrivals) = self.threads.as_ref()?;
        loop {
            let loaded = arrivals.recv().ok()?;
            if loaded.id == id {
                return Some(loaded);
            }
            self.early.push_back(loaded);
        }
    }

    /// Nobody wants this one any more.
    pub fn forget(&mut self, id: TextureId) {
        self.expected.remove(&id);
        self.early.retain(|loaded| loaded.id != id);
    }

    /// Nobody wants the others any more. What arrives of them is thrown away.
    pub fn retain(&mut self, keep: &HashSet<TextureId>) {
        self.expected.retain(|id| keep.contains(id));
        self.early.retain(|loaded| keep.contains(&loaded.id));
    }
}

fn spawn() -> (Sender<Job>, Receiver<Loaded>) {
    // One for the game, and not so many that a stage fills the memory with pixels that wait for the GPU
    let count = std::thread::available_parallelism().map_or(1, |cores| (cores.get() - 1).clamp(1, 4));
    let (jobs, queue) = channel::<Job>();
    let (done, arrivals) = sync_channel(count);
    let queue = Arc::new(Mutex::new(queue));
    for _ in 0..count {
        let (queue, done) = (queue.clone(), done.clone());
        std::thread::Builder::new().name("pictures".into()).spawn(move || loop {
            let job = queue.lock().unwrap().recv();
            let Ok((id, source, sampling)) = job else { return };
            // A decoder that panics must not take the thread and the picture with it
            let loaded = std::panic::catch_unwind(|| Loaded::read(id, source, sampling)).unwrap_or_else(|_| Loaded {
                id, sampling, picture: Err(format!("Texture {id} broke the decoder")),
            });
            if done.send(loaded).is_err() {
                return;
            }
        }).expect("the system has room for a thread");
    }
    (jobs, arrivals)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CRISP: Sampling = Sampling { smooth: false, srgb: true, red: false };

    fn pixel(value: u8) -> TextureSource {
        TextureSource::Pixels { width: 1, height: 1, rgba: vec![value; 4] }
    }

    #[test]
    fn a_picture_that_is_waited_for_comes_before_the_others_and_none_is_lost() {
        let mut loader = Loader::default();
        for id in 1..=20 {
            loader.start(id, pixel(id as u8), CRISP);
        }
        let last = loader.wait_for(20).unwrap();
        assert_eq!((last.id, last.picture.unwrap().pixels), (20, vec![20; 4]));
        assert!(loader.wait_for(20).is_none(), "it was handed out");
        let mut rest: Vec<_> = (1..=19).rev().map(|id| loader.wait_for(id).unwrap().id).collect();
        rest.sort();
        assert_eq!(rest, (1..=19).collect::<Vec<_>>());
        assert!(loader.next().is_none());
    }

    #[test]
    fn a_picture_that_nobody_wants_any_more_is_thrown_away() {
        let mut loader = Loader::default();
        for id in 1..=3 {
            loader.start(id, pixel(0), CRISP);
        }
        loader.retain(&HashSet::from([2, 3]));
        loader.forget(2);
        assert!(loader.wait_for(2).is_none());
        assert!(loader.wait_for(1).is_none());
        assert_eq!(loader.wait_for(3).unwrap().id, 3);
        assert!(loader.next().is_none());
    }

    #[test]
    fn a_missing_file_arrives_as_a_failure() {
        let mut loader = Loader::default();
        loader.start(1, TextureSource::File("no/such.png".into()), CRISP);
        let error = loader.wait_for(1).unwrap().picture.err().unwrap();
        assert!(error.contains("no/such.png"), "{error}");
    }
}
