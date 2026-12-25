use std::sync::mpsc;
use std::time::{Duration, Instant};

use arcane_core::audio::{audio_channel, start_audio_thread, AudioBus, AudioCommand};

#[test]
fn test_audio_bus_from_u32() {
    assert_eq!(AudioBus::from_u32(0), Some(AudioBus::Sfx));
    assert_eq!(AudioBus::from_u32(1), Some(AudioBus::Music));
    assert_eq!(AudioBus::from_u32(2), Some(AudioBus::Ambient));
    assert_eq!(AudioBus::from_u32(3), Some(AudioBus::Voice));
    assert_eq!(AudioBus::from_u32(4), None);
    assert_eq!(AudioBus::from_u32(999), None);
}

#[test]
fn test_audio_bus_enum_values() {
    assert_eq!(AudioBus::Sfx as u32, 0);
    assert_eq!(AudioBus::Music as u32, 1);
    assert_eq!(AudioBus::Ambient as u32, 2);
    assert_eq!(AudioBus::Voice as u32, 3);
}

#[test]
fn test_volume_multiplication() {
    let base_volume: f32 = 0.8;
    let bus_volume: f32 = 0.5;
    let master_volume: f32 = 0.75;

    let final_volume = base_volume * bus_volume * master_volume;

    // 0.8 * 0.5 * 0.75 = 0.3
    assert!((final_volume - 0.3).abs() < 0.001);
}

#[test]
fn test_audio_command_load_sound() {
    let cmd = AudioCommand::LoadSound {
        id: 42,
        data: vec![1, 2, 3, 4],
    };

    match cmd {
        AudioCommand::LoadSound { id, data } => {
            assert_eq!(id, 42);
            assert_eq!(data, vec![1, 2, 3, 4]);
        }
        _ => panic!("Wrong variant"),
    }
}

#[test]
fn test_audio_command_stop_instance() {
    let cmd = AudioCommand::StopInstance { instance_id: 5000 };

    match cmd {
        AudioCommand::StopInstance { instance_id } => {
            assert_eq!(instance_id, 5000);
        }
        _ => panic!("Wrong variant"),
    }
}

#[test]
fn test_audio_command_set_instance_volume() {
    let cmd = AudioCommand::SetInstanceVolume {
        instance_id: 3000,
        volume: 0.6,
    };

    match cmd {
        AudioCommand::SetInstanceVolume { instance_id, volume } => {
            assert_eq!(instance_id, 3000);
            assert!((volume - 0.6).abs() < 0.001);
        }
        _ => panic!("Wrong variant"),
    }
}

#[test]
fn test_audio_command_set_bus_volume() {
    let cmd = AudioCommand::SetBusVolume {
        bus: AudioBus::Ambient,
        volume: 0.4,
    };

    match cmd {
        AudioCommand::SetBusVolume { bus, volume } => {
            assert_eq!(bus, AudioBus::Ambient);
            assert!((volume - 0.4).abs() < 0.001);
        }
        _ => panic!("Wrong variant"),
    }
}

#[test]
fn test_bus_volume_array_indexing() {
    let bus_volumes: [f32; 4] = [1.0, 0.8, 0.6, 0.4];

    assert_eq!(bus_volumes[AudioBus::Sfx as usize], 1.0);
    assert_eq!(bus_volumes[AudioBus::Music as usize], 0.8);
    assert_eq!(bus_volumes[AudioBus::Ambient as usize], 0.6);
    assert_eq!(bus_volumes[AudioBus::Voice as usize], 0.4);
}

/// Works with speakers and without. Such a sound must not keep a place in a pool.
#[test]
fn a_sound_that_cannot_play_is_reported_as_ended() {
    let (commands, receiver) = audio_channel();
    let (ended_tx, ended) = mpsc::channel();
    let thread = start_audio_thread(receiver, ended_tx);
    for instance_id in [1, 2] {
        commands.send(AudioCommand::PlaySound {
            sound_id: 99, instance_id, volume: 1.0, looping: false, bus: AudioBus::Sfx, pan: 0.0, pitch: 1.0,
            low_pass_freq: 0.0, echo: 0.0, echo_delay: Duration::ZERO, start: Instant::now(),
        }).unwrap();
    }
    let next = || ended.recv_timeout(Duration::from_secs(10));
    assert_eq!((next(), next()), (Ok(1), Ok(2)));
    commands.send(AudioCommand::Shutdown).unwrap();
    thread.join().unwrap();
}
