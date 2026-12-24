use std::collections::HashSet;

use super::depth_stencil::Attachment;
use super::postprocess::EffectType;
use super::{Material, MeshData, Renderer, Sampling, ShaderStore};

/// Something to create or free on the GPU. The game got its ID already. Requests are carried out in
/// order, before the frame that follows them.
#[derive(Clone, Debug)]
pub enum Request {
    Texture { id: u32, source: TextureSource, sampling: Sampling },
    /// Its textures were requested before.
    Material { id: u32, material: Material },
    Mesh { id: u32, mesh: MeshData },
    /// Fragment shader source, without the declarations that `ShaderStore` adds.
    Shader { id: u32, name: String, source: String },
    Effect { id: u32, name: String },
    RemoveEffect(u32),
    Target { id: u32, width: u32, height: u32 },
    RemoveTarget(u32),
    /// The game has new code. Drop what the old code created, except the textures to `keep`.
    Reload { keep: HashSet<u32> },
}

#[derive(Clone, Debug)]
pub enum TextureSource {
    File(String),
    Pixels { width: u32, height: u32, rgba: Vec<u8> },
}

impl TextureSource {
    fn read(self) -> Result<(u32, u32, Vec<u8>), String> {
        match self {
            TextureSource::Pixels { width, height, rgba } => Ok((width, height, rgba)),
            TextureSource::File(path) => {
                let data = std::fs::read(&path).map_err(|e| format!("Failed to read texture {path}: {e}"))?;
                let image = image::load_from_memory(&data)
                    .map_err(|e| format!("Failed to decode texture {path}: {e}"))?
                    .to_rgba8();
                Ok((image.width(), image.height(), image.into_raw()))
            }
        }
    }
}

impl Renderer {
    /// Carry out a request. An asset that cannot be loaded is reported and stays missing.
    pub fn handle(&mut self, request: Request) {
        match request {
            Request::Texture { id, source, sampling } => {
                let loaded = source.read().and_then(|(width, height, rgba)| {
                    let layout = &self.sprites.texture_bind_group_layout;
                    self.textures.upload(
                        &self.gpu.device, &self.gpu.queue, layout, id, &rgba, [width, height], sampling,
                    )
                });
                if let Err(message) = loaded {
                    eprintln!("{message}");
                }
            }
            Request::Material { id, material } => {
                self.sprites.create_material(&self.gpu.device, &self.gpu.queue, &self.textures, id, material);
            }
            Request::Mesh { id, mesh } => self.sprites.create_mesh(&self.gpu.device, id, &mesh),
            Request::Shader { id, name, source } => {
                self.shaders.create(&self.gpu.device, id, &name, &source);
            }
            Request::Effect { id, name } => {
                if let Some(effect) = EffectType::from_str(&name) {
                    self.postprocess.add(&self.gpu.device, id, effect);
                }
            }
            Request::RemoveEffect(id) => self.postprocess.remove(id),
            Request::Target { id, width, height } => self.create_render_target(id, width, height),
            Request::RemoveTarget(id) => self.destroy_render_target(id),
            Request::Reload { keep } => {
                self.textures.retain(&keep);
                for id in self.render_targets.targets.keys().copied().collect::<Vec<_>>() {
                    self.destroy_render_target(id);
                }
                self.postprocess.clear();
                self.sprites.clear_materials();
                self.sprites.clear_meshes();
                self.attachment = Attachment::default();
                self.shaders = ShaderStore::new(&self.gpu);
            }
        }
    }
}
