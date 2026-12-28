use std::collections::HashSet;

use super::depth_stencil::Attachment;
use super::loader::Loaded;
use super::postprocess::EffectType;
use super::{Material, MeshData, Renderer, Sampling, ShaderStore};

/// Something to create or free on the GPU. The game got its ID already. Requests are carried out in
/// order, before the frame that follows them.
#[derive(Clone, Debug)]
pub enum Request {
    /// In the background, it arrives some frames later. See [`Renderer::add_arrived`].
    Texture { id: u32, source: TextureSource, sampling: Sampling, background: bool },
    /// The next frame draws with this texture. Wait for it if it is still loaded in the background.
    NeedTexture(u32),
    /// Free it, or do not load it any more. Materials that read it go on without it.
    RemoveTexture(u32),
    /// Its textures were requested before.
    Material { id: u32, material: Material },
    Mesh { id: u32, mesh: MeshData },
    /// Fragment shader source, without the declarations that `ShaderStore` adds.
    Shader { id: u32, name: String, source: String },
    Effect { id: u32, name: String },
    RemoveEffect(u32),
    Target { id: u32, width: u32, height: u32, smooth: bool },
    RemoveTarget(u32),
    /// The game has new code. Drop what the old code created, except the textures to `keep`.
    Reload { keep: HashSet<u32> },
}

#[derive(Clone, Debug)]
pub enum TextureSource {
    File(String),
    Pixels { width: u32, height: u32, rgba: Vec<u8> },
}

/// A pixel in place of an image that cannot be loaded, so that a sprite does not vanish without a sign.
/// runtime/browser/renderer.ts has it too.
const MISSING: [u8; 4] = [255, 0, 255, 255];

impl TextureSource {
    /// Width, height and pixels, as RGBA or only as red.
    pub(super) fn read(self, red: bool) -> Result<(u32, u32, Vec<u8>), String> {
        let every_fourth = |rgba: Vec<u8>| if red { rgba.into_iter().step_by(4).collect() } else { rgba };
        match self {
            TextureSource::Pixels { width, height, rgba } => Ok((width, height, every_fourth(rgba))),
            TextureSource::File(path) => {
                let data = std::fs::read(&path).map_err(|e| format!("Failed to read texture {path}: {e}. Paths start at the folder of the entry file"))?;
                let image = image::load_from_memory(&data)
                    .map_err(|e| format!("Failed to decode texture {path}: {e}. Pictures are PNG or WebP"))?;
                let size = (image.width(), image.height());
                let pixels = match image {
                    // Without four bytes for each pixel in between. A page of a frame sheet is one of these
                    image::DynamicImage::ImageRgb8(rgb) if red => rgb.into_raw().into_iter().step_by(3).collect(),
                    image => every_fourth(image.into_rgba8().into_raw()),
                };
                Ok((size.0, size.1, pixels))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(name: &str) -> Result<(u32, u32, Vec<u8>), String> {
        TextureSource::File(format!("{}/../scripts/browser/scenes/{name}", env!("CARGO_MANIFEST_DIR"))).read(false)
    }

    #[test]
    fn webp_without_loss_has_the_pixels_of_the_png() {
        let png = read("picture.png").unwrap();
        assert_eq!((png.0, png.1), (64, 64));
        assert_eq!(read("lossless.webp").unwrap(), png);
    }

    #[test]
    fn webp_with_loss_keeps_what_is_transparent() {
        let (_, _, png) = read("picture.png").unwrap();
        let alpha = |rgba: Vec<u8>| rgba.chunks_exact(4).map(|pixel| pixel[3]).collect::<Vec<_>>();
        assert_eq!(alpha(read("lossy.webp").unwrap().2), alpha(png));
        assert_eq!(alpha(read("opaque.webp").unwrap().2), vec![255; 64 * 64]);
    }

    #[test]
    fn another_format_is_refused_with_those_that_work() {
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, b'J', b'F', b'I', b'F', 0, 1]).unwrap();
        let error = TextureSource::File(file.path().display().to_string()).read(false).unwrap_err();
        assert!(error.ends_with("Pictures are PNG or WebP"), "{error}");
    }
}

impl Renderer {
    /// Carry out a request. An asset that cannot be loaded is reported. In place of an image, [`MISSING`] is shown.
    pub fn handle(&mut self, request: Request) {
        match request {
            Request::Texture { id, source, sampling, background: true } => self.loader.start(id, source, sampling),
            Request::Texture { id, source, sampling, background: false } => self.add_texture(Loaded::read(id, source, sampling)),
            Request::NeedTexture(id) => self.wait_for_texture(id),
            Request::RemoveTexture(id) => {
                self.loader.forget(id);
                self.textures.remove(id);
                self.sprites.forget_in_materials(&self.gpu.device, &self.textures, id);
            }
            Request::Material { id, material } => {
                self.wait_for_texture(material.normal);
                self.wait_for_texture(material.emissive);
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
            Request::Target { id, width, height, smooth } => self.create_render_target(id, width, height, smooth),
            Request::RemoveTarget(id) => self.destroy_render_target(id),
            Request::Reload { keep } => {
                self.loader.retain(&keep);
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

    /// Give the GPU some of the pictures that arrived from the background, so that no frame takes long. Once for
    /// each frame.
    pub fn add_arrived(&mut self) {
        /// A picture with 2048 pixels on each side has 16 MB. A larger one goes alone.
        const BYTES: usize = 16 << 20;
        let mut bytes = 0;
        while bytes < BYTES {
            let Some(loaded) = self.loader.next() else { return };
            bytes += loaded.picture.as_ref().map_or(0, |picture| picture.pixels.len());
            self.add_texture(loaded);
        }
    }

    /// The images that are there or failed since the last call, and whether they are there.
    pub fn take_arrived(&mut self) -> Vec<(u32, bool)> {
        std::mem::take(&mut self.arrived)
    }

    fn wait_for_texture(&mut self, id: u32) {
        if let Some(loaded) = self.loader.wait_for(id) {
            self.add_texture(loaded);
        }
    }

    fn add_texture(&mut self, Loaded { id, sampling, picture }: Loaded) {
        let layout = &self.sprites.texture_bind_group_layout;
        let mut upload = |pixels: &[u8], size, soft| {
            self.textures.upload_known(&self.gpu.device, &self.gpu.queue, layout, id, pixels, size, sampling, soft)
        };
        let added = picture.and_then(|picture| upload(&picture.pixels, picture.size, picture.soft));
        if let Err(message) = &added {
            // Distances and normals have no color that would be loud
            eprintln!("{message}{}", if sampling.srgb { ". It is shown in pink" } else { "" });
            if sampling.srgb {
                upload(&MISSING, [1, 1], false).expect("one pixel fits on every GPU");
            }
        }
        self.arrived.push((id, added.is_ok()));
    }
}
