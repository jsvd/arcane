use anyhow::{Context, Result};
use std::sync::Arc;

/// Holds the wgpu device, queue, surface, and configuration.
pub struct GpuContext {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    /// `None` without a window.
    surface: Option<wgpu::Surface<'static>>,
    pub config: wgpu::SurfaceConfiguration,
    /// Whether the driver can give masks and depth what they need.
    pub depth_stencil: bool,
    /// The graphics device and how it is reached, such as "Apple M1 Max (Metal)".
    pub name: String,
}

impl GpuContext {
    /// Initialize wgpu with the given window.
    pub fn new(window: Arc<winit::window::Window>) -> Result<Self> {
        let instance = instance();
        let surface = instance
            .create_surface(window.clone())
            .context("Failed to create wgpu surface")?;
        let (adapter, device, queue) = connect(&instance, Some(&surface))?;

        let size = window.inner_size();
        let surface_caps = surface.get_capabilities(&adapter);
        let surface_format = surface_caps
            .formats
            .iter()
            .find(|f| f.is_srgb())
            .copied()
            .unwrap_or(surface_caps.formats[0]);

        let config = configuration(surface_format, size.width.max(1), size.height.max(1), surface_caps.alpha_modes[0]);
        surface.configure(&device, &config);

        Ok(Self { device, queue, surface: Some(surface), config, depth_stencil: super::depth_stencil::supported(&adapter), name: name_of(&adapter) })
    }

    /// For pictures on a computer without a display. A Vulkan driver for the CPU is enough.
    pub fn without_window(width: u32, height: u32) -> Result<Self> {
        let (adapter, device, queue) = connect(&instance(), None)?;
        let config = configuration(wgpu::TextureFormat::Rgba8UnormSrgb, width, height, wgpu::CompositeAlphaMode::Auto);
        Ok(Self { device, queue, surface: None, config, depth_stencil: super::depth_stencil::supported(&adapter), name: name_of(&adapter) })
    }

    /// Where the next frame is drawn, and what has to be presented afterwards.
    pub fn next_texture(&self) -> Result<(wgpu::Texture, Option<wgpu::SurfaceTexture>)> {
        if let Some(surface) = &self.surface {
            let output = surface.get_current_texture()?;
            return Ok((output.texture.clone(), Some(output)));
        }
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("picture"),
            size: wgpu::Extent3d { width: self.config.width, height: self.config.height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.config.format,
            usage: self.config.usage,
            view_formats: &[],
        });
        Ok((texture, None))
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        self.config.width = width;
        self.config.height = height;
        if let Some(surface) = &self.surface {
            surface.configure(&self.device, &self.config);
        }
    }
}

fn instance() -> wgpu::Instance {
    wgpu::Instance::new(&wgpu::InstanceDescriptor { backends: wgpu::Backends::all(), ..Default::default() })
}

fn connect(
    instance: &wgpu::Instance, surface: Option<&wgpu::Surface<'static>>,
) -> Result<(wgpu::Adapter, wgpu::Device, wgpu::Queue)> {
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::default(),
        compatible_surface: surface,
        force_fallback_adapter: false,
    }))
    .context("No graphics device found. Without one, install a Vulkan driver for the CPU, on Ubuntu the package mesa-vulkan-drivers")?;

    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("arcane_device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            ..Default::default()
        },
        None,
    ))
    .context("Failed to create GPU device")?;
    Ok((adapter, device, queue))
}

fn name_of(adapter: &wgpu::Adapter) -> String {
    let info = adapter.get_info();
    format!("{} ({})", info.name, info.backend)
}

fn configuration(
    format: wgpu::TextureFormat, width: u32, height: u32, alpha_mode: wgpu::CompositeAlphaMode,
) -> wgpu::SurfaceConfiguration {
    wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        format,
        width,
        height,
        present_mode: wgpu::PresentMode::AutoVsync,
        alpha_mode,
        view_formats: vec![],
        desired_maximum_frame_latency: 2,
    }
}
