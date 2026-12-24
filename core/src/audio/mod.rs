use std::collections::HashMap;
use std::io::Cursor;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::Duration;

use rodio::Source;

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
    StopAll,
    /// The game has new code. Stop all sounds, forget their data and set every volume to 1.
    Reset,
    SetMasterVolume { volume: f32 },

    // Phase 20: New instance-based commands
    PlaySoundEx {
        sound_id: u32,
        instance_id: u64,
        volume: f32,
        looping: bool,
        bus: AudioBus,
        pan: f32,
        pitch: f32,
        low_pass_freq: u32,
        reverb_mix: f32,
        reverb_delay_ms: u32,
    },
    PlaySoundSpatial {
        sound_id: u32,
        instance_id: u64,
        volume: f32,
        looping: bool,
        bus: AudioBus,
        pitch: f32,
        source_x: f32,
        source_y: f32,
        listener_x: f32,
        listener_y: f32,
    },
    StopInstance { instance_id: u64 },
    SetInstanceVolume { instance_id: u64, volume: f32 },
    SetInstancePitch { instance_id: u64, pitch: f32 },
    UpdateSpatialPositions {
        updates: Vec<(u64, f32, f32)>, // (instance_id, source_x, source_y)
        listener_x: f32,
        listener_y: f32,
    },
    SetBusVolume { bus: AudioBus, volume: f32 },

    Shutdown,
}

pub type AudioSender = mpsc::Sender<AudioCommand>;
pub type AudioReceiver = mpsc::Receiver<AudioCommand>;

/// Create a channel for sending audio commands to the audio thread.
pub fn audio_channel() -> (AudioSender, AudioReceiver) {
    mpsc::channel()
}

/// Instance metadata for tracking per-instance state.
struct InstanceMetadata {
    bus: AudioBus,
    base_volume: f32,
    is_spatial: bool,
}

/// Scale factor to convert game pixel coordinates to audio-space coordinates.
/// rodio's SpatialSink uses inverse-distance attenuation, so game distances
/// of 100s of pixels would produce near-zero volume without scaling.
/// With SPATIAL_SCALE = 0.01, 100 game pixels = 1.0 audio unit.
const SPATIAL_SCALE: f32 = 0.01;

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
                        AudioCommand::PlaySoundEx { instance_id, looping: false, .. }
                        | AudioCommand::PlaySoundSpatial { instance_id, looping: false, .. } => {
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

        // Instance-based sinks (Phase 20+ architecture)
        let mut sinks: HashMap<u64, rodio::Sink> = HashMap::new();
        let mut spatial_sinks: HashMap<u64, rodio::SpatialSink> = HashMap::new();
        let mut instance_metadata: HashMap<u64, InstanceMetadata> = HashMap::new();

        // Volume state
        let mut master_volume: f32 = 1.0;
        let mut bus_volumes: [f32; 4] = [1.0, 1.0, 1.0, 1.0]; // Sfx, Music, Ambient, Voice

        loop {
            let silent = sinks.is_empty() && spatial_sinks.is_empty();
            let next = if silent { rx.recv().map_err(RecvTimeoutError::from) } else { rx.recv_timeout(ENDED_INTERVAL) };
            let cmd = match next {
                Ok(cmd) => cmd,
                Err(RecvTimeoutError::Timeout) => {
                    report_ended(&mut sinks, &mut spatial_sinks, &mut instance_metadata, &ended);
                    continue;
                }
                Err(RecvTimeoutError::Disconnected) => break,
            };

            match cmd {
                AudioCommand::LoadSound { id, data } => {
                    sounds.insert(id, Arc::new(data));
                }

                command @ (AudioCommand::StopAll | AudioCommand::Reset) => {
                    if matches!(command, AudioCommand::Reset) {
                        sounds.clear();
                        master_volume = 1.0;
                        bus_volumes = [1.0; 4];
                    }
                    for (_, sink) in sinks.drain() {
                        sink.stop();
                    }
                    for (_, sink) in spatial_sinks.drain() {
                        sink.stop();
                    }
                    instance_metadata.clear();
                }

                AudioCommand::SetMasterVolume { volume } => {
                    master_volume = volume;
                    update_all_volumes(&sinks, &spatial_sinks, &instance_metadata, &bus_volumes, master_volume);
                }

                // Phase 20: New instance-based commands
                AudioCommand::PlaySoundEx {
                    sound_id,
                    instance_id,
                    volume,
                    looping,
                    bus,
                    pan,
                    pitch,
                    low_pass_freq,
                    reverb_mix: _,
                    reverb_delay_ms: _,
                } => {
                    if let Some(data) = sounds.get(&sound_id) {
                        match rodio::Sink::try_new(&stream_handle) {
                            Ok(sink) => {
                                let cursor = Cursor::new((**data).clone());
                                match rodio::Decoder::new(cursor) {
                                    Ok(source) => {
                                        // Convert to f32 samples for effects
                                        let source = source.convert_samples::<f32>();

                                        // Apply low-pass filter if requested
                                        let source = if low_pass_freq > 0 {
                                            rodio::source::Source::low_pass(source, low_pass_freq)
                                        } else {
                                            rodio::source::Source::low_pass(source, 20000) // No filtering
                                        };

                                        // Note: rodio's reverb requires Clone, which BltFilter doesn't implement.
                                        // For simplicity, skip reverb implementation for now (or use buffered source).
                                        // In production, we'd buffer the source first.

                                        // Apply looping
                                        if looping {
                                            sink.append(rodio::source::Source::repeat_infinite(source));
                                        } else {
                                            sink.append(source);
                                        }

                                        // Apply pan by adjusting left/right channel volumes
                                        // Pan range: -1.0 (left) to +1.0 (right)
                                        // Note: rodio doesn't expose direct channel volume control,
                                        // so pan is computed but not applied. Store for future reference.
                                        let (_left, _right) = pan_to_volumes(pan);

                                        sink.set_volume(volume * bus_volumes[bus as usize] * master_volume);

                                        // Apply pitch
                                        sink.set_speed(pitch);

                                        sink.play();

                                        // Store metadata
                                        instance_metadata.insert(instance_id, InstanceMetadata {
                                            bus,
                                            base_volume: volume,
                                            is_spatial: false,
                                        });

                                        sinks.insert(instance_id, sink);
                                    }
                                    Err(e) => {
                                        eprintln!("[audio] Failed to decode sound {sound_id} for instance {instance_id}: {e}");
                                    }
                                }
                            }
                            Err(e) => {
                                eprintln!("[audio] Failed to create sink for sound {sound_id}: {e}");
                            }
                        }
                    }
                    if !sinks.contains_key(&instance_id) {
                        let _ = ended.send(instance_id);
                    }
                }

                AudioCommand::PlaySoundSpatial {
                    sound_id,
                    instance_id,
                    volume,
                    looping,
                    bus,
                    pitch,
                    source_x,
                    source_y,
                    listener_x,
                    listener_y,
                } => {
                    if let Some(data) = sounds.get(&sound_id) {
                        // Scale game pixel coords to audio-space coords
                        let sx = source_x * SPATIAL_SCALE;
                        let sy = source_y * SPATIAL_SCALE;
                        let lx = listener_x * SPATIAL_SCALE;
                        let ly = listener_y * SPATIAL_SCALE;

                        // SpatialSink constructor: try_new(handle, emitter_pos, left_ear, right_ear)
                        match rodio::SpatialSink::try_new(
                            &stream_handle,
                            [sx, sy, 0.0],
                            [lx - 0.1, ly, 0.0], // Left ear
                            [lx + 0.1, ly, 0.0], // Right ear
                        ) {
                            Ok(sink) => {
                                let cursor = Cursor::new((**data).clone());
                                match rodio::Decoder::new(cursor) {
                                    Ok(source) => {
                                        if looping {
                                            sink.append(rodio::source::Source::repeat_infinite(source));
                                        } else {
                                            sink.append(source);
                                        }

                                        sink.set_volume(volume * bus_volumes[bus as usize] * master_volume);
                                        sink.set_speed(pitch);
                                        sink.play();

                                        instance_metadata.insert(instance_id, InstanceMetadata {
                                            bus,
                                            base_volume: volume,
                                            is_spatial: true,
                                        });

                                        spatial_sinks.insert(instance_id, sink);
                                    }
                                    Err(e) => {
                                        eprintln!("[audio] Failed to decode sound {sound_id} for spatial instance {instance_id}: {e}");
                                    }
                                }
                            }
                            Err(e) => {
                                eprintln!("[audio] Failed to create spatial sink for sound {sound_id}: {e}");
                            }
                        }
                    }
                    if !spatial_sinks.contains_key(&instance_id) {
                        let _ = ended.send(instance_id);
                    }
                }

                AudioCommand::StopInstance { instance_id } => {
                    if let Some(sink) = sinks.remove(&instance_id) {
                        sink.stop();
                        instance_metadata.remove(&instance_id);
                    } else if let Some(sink) = spatial_sinks.remove(&instance_id) {
                        sink.stop();
                        instance_metadata.remove(&instance_id);
                    }
                }

                AudioCommand::SetInstanceVolume { instance_id, volume } => {
                    if let Some(metadata) = instance_metadata.get_mut(&instance_id) {
                        metadata.base_volume = volume;
                        let final_volume = volume * bus_volumes[metadata.bus as usize] * master_volume;

                        if metadata.is_spatial {
                            if let Some(sink) = spatial_sinks.get(&instance_id) {
                                sink.set_volume(final_volume);
                            }
                        } else {
                            if let Some(sink) = sinks.get(&instance_id) {
                                sink.set_volume(final_volume);
                            }
                        }
                    }
                }

                AudioCommand::SetInstancePitch { instance_id, pitch } => {
                    if let Some(metadata) = instance_metadata.get(&instance_id) {
                        if metadata.is_spatial {
                            if let Some(sink) = spatial_sinks.get(&instance_id) {
                                sink.set_speed(pitch);
                            }
                        } else {
                            if let Some(sink) = sinks.get(&instance_id) {
                                sink.set_speed(pitch);
                            }
                        }
                    }
                }

                AudioCommand::UpdateSpatialPositions { updates, listener_x, listener_y } => {
                    let lx = listener_x * SPATIAL_SCALE;
                    let ly = listener_y * SPATIAL_SCALE;
                    for (instance_id, source_x, source_y) in updates {
                        if let Some(sink) = spatial_sinks.get(&instance_id) {
                            sink.set_emitter_position([source_x * SPATIAL_SCALE, source_y * SPATIAL_SCALE, 0.0]);
                            sink.set_left_ear_position([lx - 0.1, ly, 0.0]);
                            sink.set_right_ear_position([lx + 0.1, ly, 0.0]);
                        }
                    }
                }

                AudioCommand::SetBusVolume { bus, volume } => {
                    bus_volumes[bus as usize] = volume;
                    update_all_volumes(&sinks, &spatial_sinks, &instance_metadata, &bus_volumes, master_volume);
                }

                AudioCommand::Shutdown => break,
            }

            report_ended(&mut sinks, &mut spatial_sinks, &mut instance_metadata, &ended);
        }
    })
}

/// Forget the sounds that ended, and say which they were.
fn report_ended(
    sinks: &mut HashMap<u64, rodio::Sink>,
    spatial_sinks: &mut HashMap<u64, rodio::SpatialSink>,
    metadata: &mut HashMap<u64, InstanceMetadata>,
    ended: &mpsc::Sender<u64>,
) {
    let mut report = |id: &u64, empty: bool| {
        if empty {
            metadata.remove(id);
            let _ = ended.send(*id);
        }
        !empty
    };
    sinks.retain(|id, sink| report(id, sink.empty()));
    spatial_sinks.retain(|id, sink| report(id, sink.empty()));
}

/// Convert pan value (-1.0 to +1.0) to left/right channel volumes.
/// Pan -1.0 = full left (1.0, 0.0), 0.0 = center (0.707, 0.707), +1.0 = full right (0.0, 1.0)
fn pan_to_volumes(pan: f32) -> (f32, f32) {
    let pan_clamped = pan.clamp(-1.0, 1.0);
    // Equal power panning: use sqrt for smooth volume curve
    let left = ((1.0 - pan_clamped) / 2.0).sqrt();
    let right = ((1.0 + pan_clamped) / 2.0).sqrt();
    (left, right)
}

/// Update volumes for all active instances based on bus volumes and master volume.
fn update_all_volumes(
    sinks: &HashMap<u64, rodio::Sink>,
    spatial_sinks: &HashMap<u64, rodio::SpatialSink>,
    metadata: &HashMap<u64, InstanceMetadata>,
    bus_volumes: &[f32; 4],
    master_volume: f32,
) {
    for (id, sink) in sinks {
        if let Some(meta) = metadata.get(id) {
            let final_volume = meta.base_volume * bus_volumes[meta.bus as usize] * master_volume;
            sink.set_volume(final_volume);
        }
    }

    for (id, sink) in spatial_sinks {
        if let Some(meta) = metadata.get(id) {
            let final_volume = meta.base_volume * bus_volumes[meta.bus as usize] * master_volume;
            sink.set_volume(final_volume);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_sound_that_ended_is_reported_and_forgotten() {
        let (playing, _playing_output) = rodio::Sink::new_idle();
        playing.append(rodio::source::Zero::<f32>::new(1, 44_100));
        let (done, _done_output) = rodio::Sink::new_idle();
        let mut sinks = HashMap::from([(1, playing), (2, done)]);
        let mut metadata: HashMap<u64, InstanceMetadata> = [1, 2]
            .map(|id| (id, InstanceMetadata { bus: AudioBus::Sfx, base_volume: 1.0, is_spatial: false }))
            .into();
        let (ended_tx, ended) = mpsc::channel();
        for _ in 0..2 {
            report_ended(&mut sinks, &mut HashMap::new(), &mut metadata, &ended_tx);
        }
        assert_eq!(ended.try_iter().collect::<Vec<_>>(), [2]);
        assert_eq!((sinks.keys().collect::<Vec<_>>(), metadata.keys().collect::<Vec<_>>()), (vec![&1], vec![&1]));
    }
}
