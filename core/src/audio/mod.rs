mod voice;

use std::collections::HashMap;
use std::io::Cursor;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use rodio::Source;
use voice::{Effects, Pan, Voice};

/// Audio bus for grouping sounds. Each bus has independent volume control.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AudioBus {
    Sfx = 0,
    Music = 1,
    Ambient = 2,
    Voice = 3,
}

impl AudioBus {
    pub fn from_u32(value: u32) -> Option<Self> {
        match value {
            0 => Some(Self::Sfx),
            1 => Some(Self::Music),
            2 => Some(Self::Ambient),
            3 => Some(Self::Voice),
            _ => None,
        }
    }
}

/// Commands sent from the main thread to the audio thread.
pub enum AudioCommand {
    LoadSound { id: u32, data: Vec<u8> },
    /// Forget its data, and stop what plays of it.
    UnloadSound { id: u32 },
    StopAll,
    /// The game has new code. Stop all sounds, forget their data and set every volume to 1.
    Reset,
    SetMasterVolume { volume: f32 },

    PlaySound {
        sound_id: u32,
        instance_id: u64,
        volume: f32,
        looping: bool,
        bus: AudioBus,
        pan: f32,
        pitch: f32,
        low_pass_freq: f32,
        echo: f32,
        echo_delay: Duration,
        start: Instant,
    },
    StopInstance { instance_id: u64 },
    SetInstanceVolume { instance_id: u64, volume: f32 },
    /// Instance, volume and pan of sounds that have a place in the world.
    PlaceSounds(Vec<(u64, f32, f32)>),
    SetBusVolume { bus: AudioBus, volume: f32 },

    Shutdown,
}

pub type AudioSender = mpsc::Sender<AudioCommand>;
pub type AudioReceiver = mpsc::Receiver<AudioCommand>;

/// Create a channel for sending audio commands to the audio thread.
pub fn audio_channel() -> (AudioSender, AudioReceiver) {
    mpsc::channel()
}

/// A sound that was started and has not ended.
struct Playing {
    sound_id: u32,
    sink: rodio::Sink,
    bus: AudioBus,
    /// Before the volume of its bus and of everything.
    volume: f32,
    pan: Pan,
}

struct Volumes {
    master: f32,
    /// Sfx, music, ambient and voice.
    buses: [f32; 4],
}

impl Volumes {
    const FULL: Self = Self { master: 1.0, buses: [1.0; 4] };

    fn apply(&self, playing: &Playing) {
        playing.sink.set_volume(playing.volume * self.buses[playing.bus as usize] * self.master);
    }
}

/// How often the thread looks for sounds that ended while no command comes.
const ENDED_INTERVAL: Duration = Duration::from_millis(50);

/// Spawn the audio thread. It owns the rodio OutputStream and processes commands. `ended` gets the
/// instance ID of every sound that ended on its own, or that could not be played at all.
pub fn start_audio_thread(rx: AudioReceiver, ended: mpsc::Sender<u64>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        // Initialize rodio output stream
        let stream_handle = match rodio::OutputStream::try_default() {
            Ok((stream, handle)) => {
                // Leak the stream so it lives as long as the thread
                std::mem::forget(stream);
                handle
            }
            Err(e) => {
                eprintln!("[audio] Failed to initialize audio output: {e}");
                // Drain commands without playing
                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        AudioCommand::PlaySound { instance_id, looping: false, .. } => {
                            let _ = ended.send(instance_id);
                        }
                        AudioCommand::Shutdown => break,
                        _ => {}
                    }
                }
                return;
            }
        };

        // Sound data storage (Arc for sharing across concurrent plays)
        let mut sounds: HashMap<u32, Arc<Vec<u8>>> = HashMap::new();

        let mut playing: HashMap<u64, Playing> = HashMap::new();
        let mut volumes = Volumes::FULL;

        loop {
            let next =
                if playing.is_empty() { rx.recv().map_err(RecvTimeoutError::from) } else { rx.recv_timeout(ENDED_INTERVAL) };
            let cmd = match next {
                Ok(cmd) => cmd,
                Err(RecvTimeoutError::Timeout) => {
                    report_ended(&mut playing, &ended);
                    continue;
                }
                Err(RecvTimeoutError::Disconnected) => break,
            };

            match cmd {
                AudioCommand::LoadSound { id, data } => {
                    sounds.insert(id, Arc::new(data));
                }

                AudioCommand::UnloadSound { id } => unload(id, &mut sounds, &mut playing),

                AudioCommand::StopAll => playing.clear(),

                AudioCommand::Reset => {
                    playing.clear();
                    sounds.clear();
                    volumes = Volumes::FULL;
                }

                AudioCommand::SetMasterVolume { volume } => {
                    volumes.master = volume;
                    playing.values().for_each(|sound| volumes.apply(sound));
                }

                AudioCommand::SetBusVolume { bus, volume } => {
                    volumes.buses[bus as usize] = volume;
                    playing.values().for_each(|sound| volumes.apply(sound));
                }

                AudioCommand::PlaySound {
                    sound_id, instance_id, volume, looping, bus, pan, pitch, low_pass_freq, echo, echo_delay, start,
                } => {
                    let pan = Pan::new(pan);
                    let effects = Effects { start, low_pass_freq, echo, echo_delay, pan: pan.clone() };
                    let started = match sounds.get(&sound_id) {
                        Some(data) => voice(data, looping, pitch, effects),
                        None => Err("it was not loaded".into()),
                    }.and_then(|voice| {
                        // It joins the output with its voice in it. An empty one would play a moment of silence first
                        let (sink, output) = rodio::Sink::new_idle();
                        let sound = Playing { sound_id, sink, bus, volume, pan };
                        volumes.apply(&sound);
                        sound.sink.append(voice);
                        stream_handle.play_raw(output)?;
                        Ok(sound)
                    });
                    match started {
                        Ok(sound) => {
                            playing.insert(instance_id, sound);
                        }
                        Err(e) => {
                            eprintln!("[audio] Cannot play sound {sound_id}: {e}");
                            let _ = ended.send(instance_id);
                        }
                    }
                }

                AudioCommand::StopInstance { instance_id } => {
                    playing.remove(&instance_id);
                }

                AudioCommand::SetInstanceVolume { instance_id, volume } => {
                    if let Some(sound) = playing.get_mut(&instance_id) {
                        sound.volume = volume;
                        volumes.apply(sound);
                    }
                }

                AudioCommand::PlaceSounds(places) => {
                    for (instance_id, volume, pan) in places {
                        if let Some(sound) = playing.get_mut(&instance_id) {
                            sound.volume = volume;
                            sound.pan.set(pan);
                            volumes.apply(sound);
                        }
                    }
                }

                AudioCommand::Shutdown => break,
            }

            report_ended(&mut playing, &ended);
        }
    })
}

type AnySource = Box<dyn Source<Item = f32> + Send>;

fn voice(data: &[u8], looping: bool, pitch: f32, effects: Effects) -> Result<Voice<AnySource>, Box<dyn std::error::Error>> {
    // The pitch comes first, so that it changes neither the wait nor the echo nor the filter
    let sound = rodio::Decoder::new(Cursor::new(data.to_vec()))?.convert_samples().speed(pitch);
    Ok(Voice::new(if looping { Box::new(sound.repeat_infinite()) } else { Box::new(sound) }, effects))
}

fn unload(id: u32, sounds: &mut HashMap<u32, Arc<Vec<u8>>>, playing: &mut HashMap<u64, Playing>) {
    sounds.remove(&id);
    playing.retain(|_, sound| sound.sound_id != id);
}

/// Forget the sounds that ended, and say which they were.
fn report_ended(playing: &mut HashMap<u64, Playing>, ended: &mpsc::Sender<u64>) {
    playing.retain(|id, Playing { sink, .. }| {
        if sink.empty() {
            let _ = ended.send(*id);
        }
        !sink.empty()
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sound(sink: rodio::Sink) -> Playing {
        Playing { sound_id: 7, sink, bus: AudioBus::Voice, volume: 0.8, pan: Pan::new(0.0) }
    }

    #[test]
    fn only_a_sound_that_ended_is_reported_and_forgotten() {
        let (going, _output) = rodio::Sink::new_idle();
        going.append(rodio::source::Zero::<f32>::new(1, 44_100));
        let (done, _output) = rodio::Sink::new_idle();
        let mut playing = HashMap::from([(1, sound(going)), (2, sound(done))]);
        let (ended_tx, ended) = mpsc::channel();
        for _ in 0..2 {
            report_ended(&mut playing, &ended_tx);
        }
        assert_eq!(ended.try_iter().collect::<Vec<_>>(), [2]);
        assert_eq!(playing.into_keys().collect::<Vec<_>>(), [1]);
    }

    #[test]
    fn a_sound_that_was_given_back_leaves_no_data_and_stops() {
        let (ours, _output) = rodio::Sink::new_idle();
        let (other, _output) = rodio::Sink::new_idle();
        let data = Arc::new(vec![0; 44]);
        let mut sounds = HashMap::from([(7, data.clone()), (8, Arc::new(Vec::new()))]);
        let mut playing = HashMap::from([(1, sound(ours)), (2, Playing { sound_id: 8, ..sound(other) })]);
        unload(7, &mut sounds, &mut playing);
        assert_eq!(Arc::strong_count(&data), 1);
        assert_eq!((sounds.into_keys().collect::<Vec<_>>(), playing.into_keys().collect::<Vec<_>>()), (vec![8], vec![2]));
    }

    #[test]
    fn a_sound_has_its_volume_that_of_its_bus_and_that_of_everything() {
        let (sink, _output) = rodio::Sink::new_idle();
        let sound = sound(sink);
        Volumes { master: 0.5, buses: [1.0, 1.0, 1.0, 0.25] }.apply(&sound);
        assert!((sound.sink.volume() - 0.1).abs() < 1e-6);
    }
}
