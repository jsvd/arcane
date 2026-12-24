use wgpu::util::DeviceExt;

/// Textured triangles that a sprite can have instead of its quad, in units of its own.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MeshData {
    /// Where the vertices are when nothing deforms the mesh.
    pub positions: Vec<[f32; 2]>,
    /// One for each position.
    pub uvs: Vec<[f32; 2]>,
    /// Three for each triangle.
    pub indices: Vec<u16>,
}

/// The mesh that a sprite draws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MeshUse {
    pub id: u32,
    /// Where its positions begin in the vertices of the [`Pass`](super::Pass). `None` for those of the mesh itself.
    pub first_vertex: Option<u32>,
}

/// A mesh on the GPU. Nothing here changes while it is animated: a frame brings only new positions.
pub(super) struct Mesh {
    positions: wgpu::Buffer,
    uvs: wgpu::Buffer,
    indices: wgpu::Buffer,
    vertex_count: usize,
    index_count: u32,
}

impl Mesh {
    pub fn new(device: &wgpu::Device, data: &MeshData) -> Self {
        let buffer = |label, contents: &[u8], usage| {
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some(label), contents, usage })
        };
        Self {
            positions: buffer("mesh_rest_buffer", bytemuck::cast_slice(&data.positions), wgpu::BufferUsages::VERTEX),
            uvs: buffer("mesh_uv_buffer", bytemuck::cast_slice(&data.uvs), wgpu::BufferUsages::VERTEX),
            indices: buffer("mesh_index_buffer", bytemuck::cast_slice(&data.indices), wgpu::BufferUsages::INDEX),
            vertex_count: data.positions.len(),
            index_count: data.indices.len() as u32,
        }
    }

    /// This mesh with the positions that `used` asks for, if they are its own. `None` if some are missing.
    pub fn find<'a>(&self, used: MeshUse, vertices: &'a [[f32; 2]]) -> Option<(&Self, Option<&'a [[f32; 2]]>)> {
        let Some(first) = used.first_vertex else { return Some((self, None)) };
        let moved = vertices.get(first as usize..first as usize + self.vertex_count)?;
        Some((self, Some(moved)))
    }

    /// Draw it once for each instance in slot 1.
    pub fn draw(&self, render_pass: &mut wgpu::RenderPass<'_>, positions: Option<&wgpu::Buffer>, instances: u32) {
        render_pass.set_vertex_buffer(0, positions.unwrap_or(&self.positions).slice(..));
        render_pass.set_vertex_buffer(2, self.uvs.slice(..));
        render_pass.set_index_buffer(self.indices.slice(..), wgpu::IndexFormat::Uint16);
        render_pass.draw_indexed(0..self.index_count, 0, 0..instances);
    }
}
