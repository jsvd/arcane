use std::collections::HashMap;

use wgpu::util::DeviceExt;

/// Opaque handle to a loaded texture.
pub type TextureId = u32;

/// Entry for a single loaded texture.
struct TextureEntry {
    view: wgpu::TextureView,
    bindings: Bindings,
    width: u32,
    height: u32,
    /// Whether a sample can be partly transparent.
    soft: bool,
}

/// A texture with a sampler, for each way to read beyond its edges.
struct Bindings {
    /// Go on with the pixels at the edge, so that a smooth image does not mix in those of the opposite edge.
    clamped: wgpu::BindGroup,
    /// Start again at the opposite edge.
    repeated: wgpu::BindGroup,
}

impl Bindings {
    fn new(
        device: &wgpu::Device, layout: &wgpu::BindGroupLayout, label: &str, view: &wgpu::TextureView,
        filter: wgpu::FilterMode,
    ) -> Self {
        let bind = |address| {
            let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
                address_mode_u: address,
                address_mode_v: address,
                mag_filter: filter,
                min_filter: filter,
                ..Default::default()
            });
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(view) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&sampler) },
                ],
            })
        };
        Self { clamped: bind(wgpu::AddressMode::ClampToEdge), repeated: bind(wgpu::AddressMode::Repeat) }
    }
}

/// How a shader reads an image.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sampling {
    /// Blend between pixels when the image is scaled.
    pub smooth: bool,
    /// Convert colors from sRGB to linear light. False for data such as distances and normals.
    pub srgb: bool,
    /// Keep only this channel, in one byte for each pixel. For values that are no colors, so never with `srgb`.
    pub red: bool,
}

impl Sampling {
    /// Bytes for each pixel of a texture.
    fn bytes(self) -> u32 {
        if self.red { 1 } else { 4 }
    }
}

/// Whether a sample of an image can be partly transparent. Runs until the first such pixel. Smooth sampling makes
/// them between a pixel and a hole.
pub fn has_soft_pixels(rgba: &[u8], smooth: bool) -> bool {
    rgba.chunks_exact(4).any(|pixel| pixel[3] < 255 && (smooth || pixel[3] > 0))
}

/// Handle-based texture store.
pub struct TextureStore {
    textures: HashMap<TextureId, TextureEntry>,
    path_to_id: HashMap<String, TextureId>,
    next_id: TextureId,
    /// Bind groups for render targets. The render target textures themselves are
    /// owned by `RenderTargetStore`; we only hold the bind groups (which keep the
    /// GPU resource alive via wgpu's internal reference counting).
    render_target_bgs: HashMap<TextureId, (Bindings, u32, u32)>,
}

impl TextureStore {
    pub fn new() -> Self {
        Self {
            textures: HashMap::new(),
            path_to_id: HashMap::new(),
            render_target_bgs: HashMap::new(),
            next_id: 1, // 0 reserved for "no texture"
        }
    }

    /// Create a solid-color 1x1 texture. Useful for placeholder sprites.
    pub fn create_solid_color(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        bind_group_layout: &wgpu::BindGroupLayout,
        name: &str,
        r: u8,
        g: u8,
        b: u8,
        a: u8,
    ) -> TextureId {
        let path_key = format!("__solid__{name}");
        if let Some(&id) = self.path_to_id.get(&path_key) {
            return id;
        }

        let id = self.next_id;
        self.next_id += 1;
        self.upload_raw(device, queue, bind_group_layout, id, &[r, g, b, a], 1, 1);
        self.path_to_id.insert(path_key, id);

        id
    }

    /// Upload pixels under an ID, RGBA or only red. An image that the GPU cannot hold is refused.
    pub fn upload(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        bind_group_layout: &wgpu::BindGroupLayout,
        id: TextureId,
        pixels: &[u8],
        size: [u32; 2],
        sampling: Sampling,
    ) -> Result<(), String> {
        let soft = !sampling.red && has_soft_pixels(pixels, sampling.smooth);
        self.upload_known(device, queue, bind_group_layout, id, pixels, size, sampling, soft)
    }

    /// The same for pixels of which somebody knows already whether they are [soft](has_soft_pixels).
    pub fn upload_known(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        bind_group_layout: &wgpu::BindGroupLayout,
        id: TextureId,
        pixels: &[u8],
        [width, height]: [u32; 2],
        sampling: Sampling,
        soft: bool,
    ) -> Result<(), String> {
        let max = device.limits().max_texture_dimension_2d;
        if !(1..=max).contains(&width) || !(1..=max).contains(&height) {
            return Err(format!("Texture {id} is {width}x{height}. Each side has to be from 1 to {max} pixels"));
        }
        let bytes = sampling.bytes();
        if pixels.len() as u64 != u64::from(bytes) * u64::from(width) * u64::from(height) {
            return Err(format!("Texture {id} has {} bytes, not {bytes} per pixel for {width}x{height}", pixels.len()));
        }
        let texture = device.create_texture_with_data(
            queue,
            &wgpu::TextureDescriptor {
                label: Some(&format!("texture_{id}")),
                size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: if sampling.red {
                    wgpu::TextureFormat::R8Unorm
                } else if sampling.srgb {
                    wgpu::TextureFormat::Rgba8UnormSrgb
                } else {
                    wgpu::TextureFormat::Rgba8Unorm
                },
                usage: wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            pixels,
        );
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let filter = if sampling.smooth { wgpu::FilterMode::Linear } else { wgpu::FilterMode::Nearest };
        let bindings = Bindings::new(device, bind_group_layout, &format!("texture_bind_group_{id}"), &view, filter);
        self.textures.insert(id, TextureEntry { view, bindings, width, height, soft });
        Ok(())
    }

    /// Upload colors with crisp pixels. Panics on an image that [`upload`](Self::upload) refuses.
    pub fn upload_raw(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        bind_group_layout: &wgpu::BindGroupLayout,
        id: TextureId,
        pixels: &[u8],
        width: u32,
        height: u32,
    ) {
        let sampling = Sampling { smooth: false, srgb: true, red: false };
        self.upload(device, queue, bind_group_layout, id, pixels, [width, height], sampling).unwrap();
    }

    /// The view of a texture that was loaded. Not for render targets.
    pub fn get_view(&self, id: TextureId) -> Option<&wgpu::TextureView> {
        self.textures.get(&id).map(|entry| &entry.view)
    }

    /// Free one texture. Not for render targets.
    pub fn remove(&mut self, id: TextureId) {
        self.textures.remove(&id);
    }

    /// Free every texture that is not in `keep`.
    pub fn retain(&mut self, keep: &std::collections::HashSet<TextureId>) {
        self.textures.retain(|id, _| keep.contains(id));
    }

    /// Textures on the GPU, without render targets.
    pub fn count(&self) -> usize {
        self.textures.len()
    }

    /// Get the bind group for a texture handle (regular textures and render targets).
    /// With `repeat`, UVs outside of 0 to 1 start the texture again.
    pub fn get_bind_group(&self, id: TextureId, repeat: bool) -> Option<&wgpu::BindGroup> {
        let bindings = self.textures
            .get(&id)
            .map(|e| &e.bindings)
            .or_else(|| self.render_target_bgs.get(&id).map(|(bindings, _, _)| bindings))?;
        Some(if repeat { &bindings.repeated } else { &bindings.clamped })
    }

    /// Whether a sprite with a depth has to be blended, because leaving pixels out would cut its edges. A render
    /// target always is, because nobody knows what is in it.
    pub fn is_soft(&self, id: TextureId) -> bool {
        self.textures.get(&id).is_some_and(|entry| entry.soft) || self.render_target_bgs.contains_key(&id)
    }

    /// Get texture dimensions (regular textures and render targets).
    pub fn get_dimensions(&self, id: TextureId) -> Option<(u32, u32)> {
        self.textures
            .get(&id)
            .map(|e| (e.width, e.height))
            .or_else(|| self.render_target_bgs.get(&id).map(|&(_, w, h)| (w, h)))
    }

    /// Register a render target's TextureView as a samplable texture.
    ///
    /// The texture itself is owned by `RenderTargetStore`; we only create the
    /// bind groups here. wgpu's internal reference counting keeps the GPU
    /// resource alive for as long as they exist.
    pub fn register_render_target(
        &mut self,
        device: &wgpu::Device,
        bind_group_layout: &wgpu::BindGroupLayout,
        id: TextureId,
        view: &wgpu::TextureView,
        width: u32,
        height: u32,
        smooth: bool,
    ) {
        let label = format!("render_target_bg_{id}");
        let filter = if smooth { wgpu::FilterMode::Linear } else { wgpu::FilterMode::Nearest };
        let bindings = Bindings::new(device, bind_group_layout, &label, view, filter);
        self.render_target_bgs.insert(id, (bindings, width, height));
    }

    /// Remove a render target's bind groups. Call after destroying the render target.
    pub fn unregister_render_target(&mut self, id: TextureId) {
        self.render_target_bgs.remove(&id);
    }
}
