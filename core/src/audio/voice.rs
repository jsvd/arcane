//! What happens to a sound on its way to the speakers: the wait before it starts, a low-pass filter, an echo, and
//! left and right. A page does the same with the nodes of Web Audio in runtime/browser/audio.ts, with the same numbers.

use std::collections::VecDeque;
use std::f32::consts::{FRAC_PI_2, TAU};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use rodio::Source;

type Frame = [f32; 2];

/// From -1 for left to 1 for right. It can change while the sound plays.
#[derive(Clone)]
pub struct Pan(Arc<AtomicU32>);

impl Pan {
    pub fn new(pan: f32) -> Self {
        Self(Arc::new(AtomicU32::new(pan.to_bits())))
    }

    pub fn set(&self, pan: f32) {
        self.0.store(pan.to_bits(), Ordering::Relaxed);
    }

    fn get(&self) -> f32 {
        f32::from_bits(self.0.load(Ordering::Relaxed))
    }
}

pub struct Effects {
    pub start: Instant,
    /// In Hz. 0 is no filter.
    pub low_pass_freq: f32,
    /// How loud the echo is, compared with the sound. 0 is none.
    pub echo: f32,
    pub echo_delay: Duration,
    pub pan: Pan,
}

/// Always has two channels.
pub struct Voice<I> {
    input: I,
    mono: bool,
    /// Until the first sample is asked for: that is when the wait can be counted in samples.
    start: Option<Instant>,
    silent_frames: usize,
    low_pass: Option<LowPass>,
    echo: Option<Echo>,
    pan: Pan,
    /// The pan that these are for, and the parts of a frame that `panned` takes.
    parts: (f32, Frame),
    right: Option<f32>,
}

impl<I: Source<Item = f32>> Voice<I> {
    pub fn new(input: I, effects: Effects) -> Self {
        let rate = input.sample_rate();
        let mono = input.channels() == 1;
        let frames = (effects.echo_delay.as_secs_f64() * f64::from(rate)).round() as usize;
        let pan = effects.pan.get();
        Self {
            input,
            mono,
            start: Some(effects.start),
            silent_frames: 0,
            low_pass: LowPass::new(effects.low_pass_freq, rate),
            echo: (effects.echo > 0.0).then(|| Echo { volume: effects.echo, behind: VecDeque::from(vec![[0.0; 2]; frames]) }),
            pan: effects.pan,
            parts: (pan, parts(pan, mono)),
            right: None,
        }
    }

    fn read(&mut self) -> Option<Frame> {
        let left = self.input.next()?;
        let right = if self.mono { left } else { self.input.next()? };
        for _ in 2..self.input.channels() {
            self.input.next()?;
        }
        let frame = [left, right];
        Some(self.low_pass.as_mut().map_or(frame, |filter| filter.run(frame)))
    }

    /// The echo of the end comes after the end.
    fn read_with_echo(&mut self) -> Option<Frame> {
        let now = self.read();
        let Some(echo) = &mut self.echo else { return now };
        echo.behind.extend(now);
        let before = echo.behind.pop_front()?;
        let now = now.unwrap_or_default();
        Some([0, 1].map(|side| now[side] + echo.volume * before[side]))
    }

    fn panned(&mut self, [left, right]: Frame) -> Frame {
        let pan = self.pan.get();
        if pan != self.parts.0 {
            self.parts = (pan, parts(pan, self.mono));
        }
        let [to_left, to_right] = self.parts.1;
        if self.mono {
            [left * to_left, left * to_right]
        } else if pan <= 0.0 {
            [left + right * to_left, right * to_right]
        } else {
            [left * to_left, right + left * to_right]
        }
    }
}

/// Equal power, as a StereoPannerNode has it. Of a stereo sound, one side is spread and the other stays.
fn parts(pan: f32, mono: bool) -> Frame {
    let pan = pan.clamp(-1.0, 1.0);
    let x = if mono { (pan + 1.0) / 2.0 } else if pan <= 0.0 { pan + 1.0 } else { pan };
    [(x * FRAC_PI_2).cos(), (x * FRAC_PI_2).sin()]
}

impl<I: Source<Item = f32>> Iterator for Voice<I> {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        if let Some(right) = self.right.take() {
            return Some(right);
        }
        if let Some(start) = self.start.take() {
            let wait = start.saturating_duration_since(Instant::now()).as_secs_f64();
            self.silent_frames = (wait * f64::from(self.sample_rate())) as usize;
        }
        let [left, right] = if self.silent_frames > 0 {
            self.silent_frames -= 1;
            [0.0; 2]
        } else {
            let frame = self.read_with_echo()?;
            self.panned(frame)
        };
        self.right = Some(right);
        Some(left)
    }
}

impl<I: Source<Item = f32>> Source for Voice<I> {
    fn current_frame_len(&self) -> Option<usize> {
        None
    }

    fn channels(&self) -> u16 {
        2
    }

    fn sample_rate(&self) -> u32 {
        self.input.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        None
    }
}

struct Echo {
    volume: f32,
    behind: VecDeque<Frame>,
}

/// A BiquadFilterNode of the type "lowpass" with the Q that it has by itself: 1 dB.
struct LowPass {
    b: [f32; 3],
    a: [f32; 2],
    inputs: [Frame; 2],
    outputs: [Frame; 2],
}

impl LowPass {
    fn new(freq: f32, rate: u32) -> Option<Self> {
        let turn = freq / rate as f32;
        if !(turn > 0.0 && turn < 0.5) {
            return None; // Nothing is above it
        }
        let (sin, cos) = (TAU * turn).sin_cos();
        let alpha = sin / (2.0 * 10f32.powf(1.0 / 20.0));
        let a0 = 1.0 + alpha;
        let b1 = (1.0 - cos) / a0;
        Some(Self {
            b: [b1 / 2.0, b1, b1 / 2.0],
            a: [-2.0 * cos / a0, (1.0 - alpha) / a0],
            inputs: [[0.0; 2]; 2],
            outputs: [[0.0; 2]; 2],
        })
    }

    fn run(&mut self, frame: Frame) -> Frame {
        let ([x1, x2], [y1, y2]) = (self.inputs, self.outputs);
        let out = [0, 1].map(|side| {
            self.b[0] * frame[side] + self.b[1] * x1[side] + self.b[2] * x2[side] - self.a[0] * y1[side] - self.a[1] * y2[side]
        });
        (self.inputs, self.outputs) = ([frame, x1], [out, y1]);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::buffer::SamplesBuffer;

    const RATE: u32 = 1000;

    fn effects() -> Effects {
        Effects { start: Instant::now(), low_pass_freq: 0.0, echo: 0.0, echo_delay: Duration::ZERO, pan: Pan::new(0.0) }
    }

    fn heard(channels: u16, samples: &[f32], effects: Effects) -> Vec<Frame> {
        let voice = Voice::new(SamplesBuffer::new(channels, RATE, samples), effects);
        assert_eq!((voice.channels(), voice.sample_rate()), (2, RATE));
        voice.collect::<Vec<_>>().chunks(2).map(|frame| [frame[0], frame[1]]).collect()
    }

    fn assert_near(heard: &[Frame], expected: &[Frame]) {
        let near = heard.len() == expected.len()
            && heard.iter().flatten().zip(expected.iter().flatten()).all(|(a, b)| (a - b).abs() < 1e-3);
        assert!(near, "{heard:?} is not {expected:?}");
    }

    /// The expected values are from the algorithm of StereoPannerNode in the Web Audio specification.
    #[test]
    fn a_sound_is_panned_as_on_a_page() {
        for (pan, mono, stereo) in [
            (-1.0, [0.5, 0.0], [0.75, 0.0]),
            (-0.5, [0.4619, 0.1913], [0.6768, 0.1768]),
            (0.0, [0.3536, 0.3536], [0.5, 0.25]),
            (0.5, [0.1913, 0.4619], [0.3536, 0.6036]),
            (1.0, [0.0, 0.5], [0.0, 0.75]),
            (7.0, [0.0, 0.5], [0.0, 0.75]),
        ] {
            assert_near(&heard(1, &[0.5], Effects { pan: Pan::new(pan), ..effects() }), &[mono]);
            assert_near(&heard(2, &[0.5, 0.25], Effects { pan: Pan::new(pan), ..effects() }), &[stereo]);
        }
    }

    #[test]
    fn a_sound_changes_sides_while_it_plays() {
        let pan = Pan::new(-1.0);
        let mut voice = Voice::new(SamplesBuffer::new(1, RATE, [0.5, 0.5]), Effects { pan: pan.clone(), ..effects() });
        let first = [voice.next().unwrap(), voice.next().unwrap()];
        pan.set(1.0);
        assert_near(&[first, [voice.next().unwrap(), voice.next().unwrap()]], &[[0.5, 0.0], [0.0, 0.5]]);
    }

    #[test]
    fn an_echo_repeats_a_sound_once_and_is_heard_to_its_end() {
        let echo = Effects { echo: 0.5, echo_delay: Duration::from_millis(3), ..effects() };
        assert_near(&heard(2, &[0.8, 0.4, 0.2, 0.0], echo),
            &[[0.8, 0.4], [0.2, 0.0], [0.0, 0.0], [0.4, 0.2], [0.1, 0.0]]);
    }

    #[test]
    fn a_low_pass_filter_keeps_the_low_and_each_side_for_itself() {
        // Left stays the same, which is as low as it gets. Right goes up and down as fast as it can
        let samples: Vec<f32> = (0..400).map(|i| if i % 2 == 0 || i % 4 == 1 { 0.5 } else { -0.5 }).collect();
        let last = |low_pass_freq| *heard(2, &samples, Effects { low_pass_freq, ..effects() }).last().unwrap();
        assert_near(&[last(100.0), last(0.0), last(500.0)], &[[0.5, 0.0], [0.5, -0.5], [0.5, -0.5]]);
    }

    #[test]
    fn a_sound_waits_for_its_start() {
        let late = heard(1, &[0.5], Effects { start: Instant::now() + Duration::from_secs(10), pan: Pan::new(-1.0), ..effects() });
        let (silence, sound) = late.split_at(late.len() - 1);
        assert_near(sound, &[[0.5, 0.0]]);
        assert!(silence.iter().all(|frame| *frame == [0.0; 2]));
        // 10,000 samples at 1000 Hz, less the time that this computer took to come here
        assert!((5_000..=10_000).contains(&silence.len()), "{}", silence.len());
    }
}
