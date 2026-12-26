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
    /// Where the colors of its vertices begin there, two pairs for each. `None` without colors.
    pub first_color: Option<u32>,
    /// How many of its triangles to draw. 0 is all of them.
    pub triangles: u32,
}

/// What a mesh brings for one draw.
pub(super) struct MeshDraw<'a> {
    mesh: &'a Mesh,
    /// In place of those of the mesh.
    pub positions: Option<&'a [[f32; 2]]>,
    pub colors: Option<&'a [[f32; 2]]>,
    index_count: u32,
}

/// A mesh on the GPU. Nothing here changes while it is animated: a frame brings only new positions.
pub(super) struct Mesh {
    positions: wgpu::Buffer,
    uvs: wgpu::Buffer,
    indices: wgpu::Buffer,
    /// To see how many vertices a part of the triangles needs.
    indices_on_cpu: Vec<u16>,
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
            indices_on_cpu: data.indices.clone(),
            vertex_count: data.positions.len(),
            index_count: data.indices.len() as u32,
        }
    }

    /// This mesh with the positions and colors that `used` asks for. `None` if some are missing.
    pub fn find<'a>(&'a self, used: MeshUse, vertices: &'a [[f32; 2]]) -> Option<MeshDraw<'a>> {
        let index_count = if used.triangles == 0 { self.index_count } else { used.triangles.checked_mul(3)? };
        // The vertices of the triangles that are drawn. Without a number, all of the mesh
        let needed = if used.triangles == 0 {
            self.vertex_count
        } else {
            1 + *self.indices_on_cpu.get(..index_count as usize)?.iter().max()? as usize
        };
        let part = |first: Option<u32>, pairs: usize| match first {
            None => Some(None),
            Some(first) => vertices.get(first as usize..first as usize + pairs).map(Some),
        };
        Some(MeshDraw { mesh: self, positions: part(used.first_vertex, needed)?, colors: part(used.first_color, needed * 2)?, index_count })
    }
}

impl MeshDraw<'_> {
    /// Draw it once for each instance in slot 1.
    pub fn draw(
        &self, render_pass: &mut wgpu::RenderPass<'_>, positions: Option<&wgpu::Buffer>, colors: Option<&wgpu::Buffer>, instances: u32,
    ) {
        render_pass.set_vertex_buffer(0, positions.unwrap_or(&self.mesh.positions).slice(..));
        render_pass.set_vertex_buffer(2, self.mesh.uvs.slice(..));
        if let Some(colors) = colors {
            render_pass.set_vertex_buffer(3, colors.slice(..));
        }
        render_pass.set_index_buffer(self.mesh.indices.slice(..), wgpu::IndexFormat::Uint16);
        render_pass.draw_indexed(0..self.index_count, 0, 0..instances);
    }
}
