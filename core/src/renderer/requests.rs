use super::postprocess::EffectType;
use super::{Renderer, ShaderStore};

/// Something to create or free on the GPU. The game got its ID already. Requests are carried out in
/// order, before the frame that follows them.
#[derive(Clone, Debug)]
pub enum Request {
    /// `linear` smooths the texture when it is scaled and stores its values as they are, not as sRGB.
    Texture { id: u32, source: TextureSource, linear: bool },
    /// Fragment shader source, without the declarations that `ShaderStore` adds.
    Shader { id: u32, name: String, source: String },
    Effect { id: u32, name: String },
    RemoveEffect(u32),
    Target { id: u32, width: u32, height: u32 },
    RemoveTarget(u32),
    /// The game was reloaded. Drop its shaders and effects. Textures stay, for games that load them again.
    Reload,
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
            Request::Texture { id, source, linear } => match source.read() {
                Ok((width, height, rgba)) => {
                    let (device, queue) = (&self.gpu.device, &self.gpu.queue);
                    let layout = &self.sprites.texture_bind_group_layout;
                    if linear {
                        self.textures.upload_raw_linear(device, queue, layout, id, &rgba, width, height);
                    } else {
                        self.textures.upload_raw(device, queue, layout, id, &rgba, width, height);
                    }
                }
                Err(message) => eprintln!("{message}"),
            },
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
            Request::Reload => {
                self.postprocess.clear();
                self.shaders = ShaderStore::new(&self.gpu);
            }
        }
    }
}
