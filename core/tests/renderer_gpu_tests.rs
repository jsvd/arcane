//! GPU-accelerated renderer tests.
//!
//! These tests require a GPU or a software Vulkan driver, so they are marked `#[ignore]`.
//! Run them with `./scripts/run-gpu-tests.sh`. CI runs them on Mesa's software Vulkan.
//! Or with coverage: `./scripts/run-coverage-rust.sh --gpu`

use arcane_core::renderer::camera::Camera2D;
use arcane_core::renderer::postprocess::EffectType;
use arcane_core::renderer::test_harness::{clear_target, TestGpu};
use arcane_core::renderer::GeoCommand;

// ═══════════════════════════════════════════════════════════════════════════
// TextureStore tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_solid_color_white() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();

    let id = textures.create_solid_color(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        "white",
        255,
        255,
        255,
        255,
    );

    assert!(id > 0, "Texture ID should be positive");
    assert!(textures.get_bind_group(id, false).is_some());
    assert_eq!(textures.get_dimensions(id), Some((1, 1)));
}

#[test]
#[ignore] // requires GPU
fn test_solid_color_red() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();

    let id = textures.create_solid_color(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        "red",
        255,
        0,
        0,
        255,
    );

    assert!(id > 0);
    assert!(textures.get_bind_group(id, false).is_some());
}

#[test]
#[ignore] // requires GPU
fn test_solid_color_caching() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();

    let id1 = textures.create_solid_color(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        "green",
        0,
        255,
        0,
        255,
    );

    // Same name should return the same ID
    let id2 = textures.create_solid_color(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        "green",
        0,
        255,
        0,
        255,
    );

    assert_eq!(id1, id2, "Same name should return cached texture ID");
}

#[test]
#[ignore] // requires GPU
fn test_upload_raw_checkerboard() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();

    // 4x4 checkerboard pattern
    let mut pixels = vec![0u8; 4 * 4 * 4];
    for y in 0..4 {
        for x in 0..4 {
            let idx = (y * 4 + x) * 4;
            let is_white = (x + y) % 2 == 0;
            let c = if is_white { 255 } else { 0 };
            pixels[idx] = c;
            pixels[idx + 1] = c;
            pixels[idx + 2] = c;
            pixels[idx + 3] = 255;
        }
    }

    let id = 1000; // Pre-assigned ID
    textures.upload_raw(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        id,
        &pixels,
        4,
        4,
    );

    assert!(textures.get_bind_group(id, false).is_some());
    assert_eq!(textures.get_dimensions(id), Some((4, 4)));
}

#[test]
#[ignore] // requires GPU
fn test_missing_texture_returns_none() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let textures = gpu.create_texture_store();

    assert!(textures.get_bind_group(9999, false).is_none());
    assert!(textures.get_dimensions(9999).is_none());
}

// ═══════════════════════════════════════════════════════════════════════════
// GeometryBatch tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_geometry_batch_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let _geometry = gpu.create_geometry_batch();
    // If we got here without panicking, creation succeeded
}

#[test]
#[ignore] // requires GPU
fn test_triangle_white_center() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut geometry = gpu.create_geometry_batch();
    let sprites = gpu.create_sprite_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);

    let target = gpu.create_target(64, 64);

    // Clear to black
    clear_target(&gpu, &target, [0.0, 0.0, 0.0, 1.0]);

    // Add a white triangle covering the center
    geometry.add_triangle(
        16.0, 16.0, 48.0, 16.0, 32.0, 48.0, // vertices
        1.0, 1.0, 1.0, 1.0,                 // white color
    );

    // Prepare camera uniform
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    // Render geometry
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
    geometry.flush(&gpu.device, &mut encoder, &target.view, sprites.camera_bind_group(false));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");

    // Center of triangle should be white
    assert!(
        target.pixel_matches(&pixels, 32, 32, [255, 255, 255, 255], 5),
        "Center pixel should be white, got {:?}",
        target.get_pixel(&pixels, 32, 32)
    );
}

#[test]
#[ignore] // requires GPU
fn test_triangle_rgb_vertices() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let _geometry = gpu.create_geometry_batch();
    // Just verify creation works - full color interpolation test requires more complex setup
}

#[test]
#[ignore] // requires GPU
fn test_thick_line_horizontal() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut geometry = gpu.create_geometry_batch();
    let sprites = gpu.create_sprite_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);

    let target = gpu.create_target(64, 64);
    clear_target(&gpu, &target, [0.0, 0.0, 0.0, 1.0]);

    // Horizontal red line at y=32, from x=10 to x=54
    geometry.add_line(10.0, 32.0, 54.0, 32.0, 4.0, 1.0, 0.0, 0.0, 1.0);

    let lighting = arcane_core::renderer::LightingState::default().to_uniform();
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
    geometry.flush(&gpu.device, &mut encoder, &target.view, sprites.camera_bind_group(false));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");

    // Line center should be red
    assert!(
        target.pixel_matches(&pixels, 32, 32, [255, 0, 0, 255], 5),
        "Line center should be red, got {:?}",
        target.get_pixel(&pixels, 32, 32)
    );
}

#[test]
#[ignore] // requires GPU
fn test_geometry_alpha_blending() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut geometry = gpu.create_geometry_batch();
    let sprites = gpu.create_sprite_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);

    let target = gpu.create_target(64, 64);
    clear_target(&gpu, &target, [1.0, 0.0, 0.0, 1.0]); // Red background

    // Semi-transparent blue triangle
    geometry.add_triangle(
        0.0, 0.0, 64.0, 0.0, 32.0, 64.0,
        0.0, 0.0, 1.0, 0.5, // 50% alpha blue
    );

    let lighting = arcane_core::renderer::LightingState::default().to_uniform();
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
    geometry.flush(&gpu.device, &mut encoder, &target.view, sprites.camera_bind_group(false));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    let pixel = target.get_pixel(&pixels, 32, 32);

    // Should be a blend of red and blue (purple-ish)
    assert!(pixel[0] > 100, "Red channel should still be present");
    assert!(pixel[2] > 100, "Blue channel should be present from triangle");
}

#[test]
#[ignore] // requires GPU
fn test_flush_commands_with_layer_sorting() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut geometry = gpu.create_geometry_batch();
    let sprites = gpu.create_sprite_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);

    // Create commands with different layers
    let commands = vec![
        GeoCommand::Triangle {
            x1: 0.0, y1: 0.0, x2: 64.0, y2: 0.0, x3: 32.0, y3: 64.0,
            r: 1.0, g: 0.0, b: 0.0, a: 1.0,
            layer: 0, mask: 0,
        },
        GeoCommand::Triangle {
            x1: 16.0, y1: 16.0, x2: 48.0, y2: 16.0, x3: 32.0, y3: 48.0,
            r: 0.0, g: 1.0, b: 0.0, a: 1.0,
            layer: 1, mask: 0, // Higher layer, renders on top
        },
    ];

    let target = gpu.create_target(64, 64);
    clear_target(&gpu, &target, [0.0, 0.0, 0.0, 1.0]);

    let lighting = arcane_core::renderer::LightingState::default().to_uniform();
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
    geometry.flush_commands(
        &gpu.device,
        &mut encoder,
        &target.view,
        sprites.camera_bind_group(false),
        &commands,
        Some(wgpu::Color::BLACK),
    );
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");

    // Center should be green (layer 1 on top)
    assert!(
        target.pixel_matches(&pixels, 32, 32, [0, 255, 0, 255], 5),
        "Center should be green (layer 1), got {:?}",
        target.get_pixel(&pixels, 32, 32)
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// PostProcessPipeline tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_postprocess_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let postprocess = gpu.create_postprocess();
    assert!(!postprocess.has_effects());
}

#[test]
#[ignore] // requires GPU
fn test_postprocess_add_effect() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut postprocess = gpu.create_postprocess();

    postprocess.add(&gpu.device, 1, EffectType::Bloom);
    assert!(postprocess.has_effects());
}

#[test]
#[ignore] // requires GPU
fn test_postprocess_all_effect_types() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut postprocess = gpu.create_postprocess();

    postprocess.add(&gpu.device, 1, EffectType::Bloom);
    postprocess.add(&gpu.device, 2, EffectType::Blur);
    postprocess.add(&gpu.device, 3, EffectType::Vignette);
    postprocess.add(&gpu.device, 4, EffectType::Crt);

    assert!(postprocess.has_effects());
}

#[test]
#[ignore] // requires GPU
fn test_postprocess_set_param() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut postprocess = gpu.create_postprocess();

    postprocess.add(&gpu.device, 1, EffectType::Bloom);
    postprocess.set_param(1, 0, 0.5, 0.8, 2.0, 0.0); // threshold, intensity, radius

    // If we got here without panicking, param setting works
    assert!(postprocess.has_effects());
}

#[test]
#[ignore] // requires GPU
fn test_postprocess_remove_effect() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut postprocess = gpu.create_postprocess();

    postprocess.add(&gpu.device, 1, EffectType::Bloom);
    assert!(postprocess.has_effects());

    postprocess.remove(1);
    assert!(!postprocess.has_effects());
}

#[test]
#[ignore] // requires GPU
fn test_postprocess_clear_all() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut postprocess = gpu.create_postprocess();

    postprocess.add(&gpu.device, 1, EffectType::Bloom);
    postprocess.add(&gpu.device, 2, EffectType::Vignette);
    assert!(postprocess.has_effects());

    postprocess.clear();
    assert!(!postprocess.has_effects());
}

// ═══════════════════════════════════════════════════════════════════════════
// RenderTargetStore tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_render_target_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut targets = gpu.create_render_target_store();

    targets.create(&gpu.device, 1, 128, 128, gpu.format);

    assert!(targets.get_view(1).is_some());
    assert_eq!(targets.get_dims(1), Some((128, 128)));
}

#[test]
#[ignore] // requires GPU
fn test_render_target_destroy() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut targets = gpu.create_render_target_store();

    targets.create(&gpu.device, 1, 64, 64, gpu.format);
    assert!(targets.get_view(1).is_some());

    targets.destroy(1);
    assert!(targets.get_view(1).is_none());
    assert!(targets.get_dims(1).is_none());
}

#[test]
#[ignore] // requires GPU
fn test_render_target_missing_returns_none() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let targets = gpu.create_render_target_store();

    assert!(targets.get_view(9999).is_none());
    assert!(targets.get_dims(9999).is_none());
}

#[test]
#[ignore] // requires GPU
fn test_multiple_render_targets() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut targets = gpu.create_render_target_store();

    targets.create(&gpu.device, 1, 64, 64, gpu.format);
    targets.create(&gpu.device, 2, 128, 128, gpu.format);
    targets.create(&gpu.device, 3, 256, 256, gpu.format);

    assert_eq!(targets.get_dims(1), Some((64, 64)));
    assert_eq!(targets.get_dims(2), Some((128, 128)));
    assert_eq!(targets.get_dims(3), Some((256, 256)));

    // Destroy one, others should still work
    targets.destroy(2);
    assert!(targets.get_view(1).is_some());
    assert!(targets.get_view(2).is_none());
    assert!(targets.get_view(3).is_some());
}

// ═══════════════════════════════════════════════════════════════════════════
// ShaderStore tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_shader_store_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let _shaders = gpu.create_shader_store();
    // If we got here without panicking, creation succeeded
}

#[test]
#[ignore] // requires GPU
fn test_shader_create_and_get() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut shaders = gpu.create_shader_store();

    // Simple passthrough fragment shader (uses sprite.wgsl VertexOutput which has `tint`)
    let source = r#"
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    return color * in.tint;
}
"#;

    shaders.create(&gpu.device, 1, "passthrough", source);

    assert!(shaders.contains(1));
    assert!(shaders.get_bind_group(1).is_some());
}

#[test]
#[ignore] // requires GPU
fn test_shader_set_param() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut shaders = gpu.create_shader_store();

    let source = r#"
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let tint = shader_params.values[0];
    let color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    return color * tint;
}
"#;

    shaders.create(&gpu.device, 1, "tint", source);
    shaders.set_param(1, 0, 1.0, 0.5, 0.5, 1.0); // Red tint

    // Flush to GPU with built-in uniform values
    shaders.flush(&gpu.queue, 0.0, 0.016, [800.0, 600.0], [0.0, 0.0]);

    // If we got here without panicking, param setting works
    assert!(shaders.contains(1));
}

#[test]
#[ignore] // requires GPU
fn test_shader_missing_returns_none() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let shaders = gpu.create_shader_store();

    assert!(!shaders.contains(9999));
    assert!(shaders.get_bind_group(9999).is_none());
}

// ═══════════════════════════════════════════════════════════════════════════
// SpritePipeline tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_sprite_pipeline_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let _sprites = gpu.create_sprite_pipeline();
    // If we got here without panicking, creation succeeded
}

#[test]
#[ignore] // requires GPU
fn test_sprite_pipeline_prepare() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let camera = gpu.create_camera(800.0, 600.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);
    // If we got here without panicking, prepare works
}

#[test]
#[ignore] // requires GPU
fn test_sprite_render_white_sprite() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    let tex_id = textures.create_solid_color(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        "white",
        255,
        255,
        255,
        255,
    );

    let target = gpu.create_target(64, 64);

    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    // x,y is top-left corner; fill the whole 64×64 target
    let commands = vec![make_sprite(tex_id, 0.0, 0.0, 64.0, 64.0, 0)];

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });

    sprites.render(
        &gpu.device,
        &gpu.queue,
        &textures,
        &shaders,
        &commands,
        &[],
        false,
        &target.view,
        &mut encoder,
        Some(wgpu::Color::BLACK), None,
    );

    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");

    // Center should be white (sprite is centered)
    assert!(
        target.pixel_matches(&pixels, 32, 32, [255, 255, 255, 255], 5),
        "Center should be white, got {:?}",
        target.get_pixel(&pixels, 32, 32)
    );
}

#[test]
#[ignore] // requires GPU
fn test_sprite_render_with_tint() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    let tex_id = textures.create_solid_color(
        &gpu.device,
        &gpu.queue,
        &sprites.texture_bind_group_layout,
        "white",
        255,
        255,
        255,
        255,
    );

    let target = gpu.create_target(64, 64);

    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    // x,y is top-left corner; fill the whole 64×64 target with a red-tinted white sprite
    let mut cmd = make_sprite(tex_id, 0.0, 0.0, 64.0, 64.0, 0);
    cmd.tint_r = 1.0;
    cmd.tint_g = 0.0;
    cmd.tint_b = 0.0;
    let commands = vec![cmd];

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });

    sprites.render(
        &gpu.device,
        &gpu.queue,
        &textures,
        &shaders,
        &commands,
        &[],
        false,
        &target.view,
        &mut encoder,
        Some(wgpu::Color::BLACK), None,
    );

    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");

    // Center should be red due to tint
    let pixel = target.get_pixel(&pixels, 32, 32);
    assert!(
        pixel[0] > 200 && pixel[1] < 50 && pixel[2] < 50,
        "Center should be red, got {:?}",
        pixel
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// Camera2D tests (don't require GPU, but included for completeness)
// ═══════════════════════════════════════════════════════════════════════════

#[test]
fn test_camera_view_proj_centered() {
    let camera = Camera2D {
        x: 400.0,
        y: 300.0,
        zoom: 1.0,
        viewport_size: [800.0, 600.0],
        ..Default::default()
    };

    let mat = camera.view_proj();

    // Camera at (400, 300) looking at center of 800x600 viewport
    // Should have identity-like translation (centered view)
    assert!(mat[0] > 0.0, "sx should be positive");
    assert!(mat[5] != 0.0, "sy should be non-zero");
}

#[test]
fn test_camera_zoom_affects_scale() {
    let camera_1x = Camera2D {
        x: 0.0,
        y: 0.0,
        zoom: 1.0,
        viewport_size: [800.0, 600.0],
        ..Default::default()
    };

    let camera_2x = Camera2D {
        x: 0.0,
        y: 0.0,
        zoom: 2.0,
        viewport_size: [800.0, 600.0],
        ..Default::default()
    };

    let mat_1x = camera_1x.view_proj();
    let mat_2x = camera_2x.view_proj();

    // Zoom 2x should have 2x larger scale values
    assert!(
        (mat_2x[0] - mat_1x[0] * 2.0).abs() < 0.0001,
        "2x zoom should double sx"
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// SdfPipelineStore tests
// ═══════════════════════════════════════════════════════════════════════════

use arcane_core::renderer::sdf::{SdfCommand, SdfFill};

#[test]
#[ignore] // requires GPU
fn test_sdf_pipeline_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let _sdf = gpu.create_sdf_pipeline();
}

#[test]
#[ignore] // requires GPU
fn test_sdf_solid_circle_render() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut sdf = gpu.create_sdf_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);
    let target = gpu.create_target(64, 64);

    clear_target(&gpu, &target, [0.0, 0.0, 0.0, 1.0]);

    sdf.prepare(&gpu.queue, &camera, 0.0);

    let commands = vec![SdfCommand {
        sdf_expr: "length(p) - 20.0".to_string(),
        fill: SdfFill::Solid { color: [1.0, 0.0, 0.0, 1.0] },
        x: 32.0, y: 32.0, bounds: 25.0, layer: 0,
        rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
    }];

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sdf.render(&gpu.device, &mut encoder, &target.view, &commands, Some(wgpu::Color::BLACK));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    let center = target.get_pixel(&pixels, 32, 32);
    // Center of the circle should be red
    assert!(center[0] > 200, "Center red channel should be high, got {}", center[0]);
    assert!(center[1] < 50, "Center green channel should be low, got {}", center[1]);
}

#[test]
#[ignore] // requires GPU
fn test_sdf_outline_circle() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut sdf = gpu.create_sdf_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);
    let target = gpu.create_target(64, 64);

    clear_target(&gpu, &target, [0.0, 0.0, 0.0, 1.0]);

    sdf.prepare(&gpu.queue, &camera, 0.0);

    let commands = vec![SdfCommand {
        sdf_expr: "length(p) - 20.0".to_string(),
        fill: SdfFill::Outline { color: [0.0, 1.0, 0.0, 1.0], thickness: 3.0 },
        x: 32.0, y: 32.0, bounds: 25.0, layer: 0,
        rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
    }];

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sdf.render(&gpu.device, &mut encoder, &target.view, &commands, Some(wgpu::Color::BLACK));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    // Center of outline circle should be transparent/black (not filled)
    let center = target.get_pixel(&pixels, 32, 32);
    assert!(center[1] < 50, "Center of outline should NOT be green, got {:?}", center);
}

#[test]
#[ignore] // requires GPU
fn test_sdf_gradient_no_panic() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut sdf = gpu.create_sdf_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);
    let target = gpu.create_target(64, 64);

    sdf.prepare(&gpu.queue, &camera, 0.0);

    let commands = vec![SdfCommand {
        sdf_expr: "length(p) - 20.0".to_string(),
        fill: SdfFill::Gradient {
            from: [1.0, 0.0, 0.0, 1.0],
            to: [0.0, 0.0, 1.0, 1.0],
            angle: 0.0,
            scale: 1.0,
        },
        x: 32.0, y: 32.0, bounds: 25.0, layer: 0,
        rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
    }];

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sdf.render(&gpu.device, &mut encoder, &target.view, &commands, Some(wgpu::Color::BLACK));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    // Just verify no panic
    let _pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
}

#[test]
#[ignore] // requires GPU
fn test_sdf_multiple_shapes() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut sdf = gpu.create_sdf_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);
    let target = gpu.create_target(64, 64);

    sdf.prepare(&gpu.queue, &camera, 0.0);

    let commands = vec![
        SdfCommand {
            sdf_expr: "length(p) - 10.0".to_string(),
            fill: SdfFill::Solid { color: [1.0, 0.0, 0.0, 1.0] },
            x: 16.0, y: 16.0, bounds: 15.0, layer: 0,
            rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
        },
        SdfCommand {
            sdf_expr: "length(p) - 10.0".to_string(),
            fill: SdfFill::Solid { color: [0.0, 0.0, 1.0, 1.0] },
            x: 48.0, y: 48.0, bounds: 15.0, layer: 1,
            rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
        },
    ];

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sdf.render(&gpu.device, &mut encoder, &target.view, &commands, Some(wgpu::Color::BLACK));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let _pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
}

#[test]
#[ignore] // requires GPU
fn test_sdf_glow_fill() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut sdf = gpu.create_sdf_pipeline();
    let camera = gpu.create_camera(64.0, 64.0);
    let target = gpu.create_target(64, 64);

    sdf.prepare(&gpu.queue, &camera, 0.0);

    let commands = vec![SdfCommand {
        sdf_expr: "length(p) - 15.0".to_string(),
        fill: SdfFill::Glow { color: [1.0, 1.0, 0.0, 1.0], intensity: 2.0 },
        x: 32.0, y: 32.0, bounds: 25.0, layer: 0,
        rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
    }];

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sdf.render(&gpu.device, &mut encoder, &target.view, &commands, Some(wgpu::Color::BLACK));
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let _pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
}

// ═══════════════════════════════════════════════════════════════════════════
// RadiancePipeline tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_radiance_pipeline_creation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let _radiance = gpu.create_radiance_pipeline();
}

// The compute passes are tested in core/src/renderer/radiance/gpu_tests.rs.

// ═══════════════════════════════════════════════════════════════════════════
// Expanded SpritePipeline tests
// ═══════════════════════════════════════════════════════════════════════════

/// Create a SpriteCommand for testing.
/// `x, y` is the **top-left corner** of the sprite in world coordinates.
/// To fill a 64×64 target, use `make_sprite(id, 0.0, 0.0, 64.0, 64.0, 0)`.
fn make_sprite(tex_id: u32, x: f32, y: f32, w: f32, h: f32, layer: i32) -> arcane_core::renderer::SpriteCommand {
    arcane_core::renderer::SpriteCommand {
        texture_id: tex_id,
        x, y, w, h, layer,
        uv_x: 0.0, uv_y: 0.0, uv_w: 1.0, uv_h: 1.0, repeat: false,
        tint_r: 1.0, tint_g: 1.0, tint_b: 1.0, tint_a: 1.0,
        rotation: 0.0, origin_x: 0.5, origin_y: 0.5,
        flip_x: false, flip_y: false, opacity: 1.0,
        blend_mode: 0, shader_id: 0, material_id: 0, depth: None, soft: false, mask: 0, mesh: None, place: None,
    }
}

#[test]
#[ignore] // requires GPU
fn test_sprite_opacity_half() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    let tex_id = textures.create_solid_color(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        "white", 255, 255, 255, 255,
    );

    let target = gpu.create_target(64, 64);
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    let mut cmd = make_sprite(tex_id, 0.0, 0.0, 64.0, 64.0, 0);
    cmd.opacity = 0.5;

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &shaders,
        &[cmd], &[], false, &target.view, &mut encoder, Some(wgpu::Color::BLACK), None,
    );
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    let center = target.get_pixel(&pixels, 32, 32);
    // At 50% opacity over black, should be roughly 127
    assert!(center[0] > 90 && center[0] < 180,
        "50% opacity white over black should be ~127, got {}", center[0]);
}

#[test]
#[ignore] // requires GPU
fn test_sprite_flip_x() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    // Create a 2x1 texture: left=red, right=blue
    let pixels_data: [u8; 8] = [255, 0, 0, 255, 0, 0, 255, 255];
    let tex_id = 2000;
    textures.upload_raw(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        tex_id, &pixels_data, 2, 1,
    );

    let target = gpu.create_target(64, 64);
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    // Render with flip_x = true
    let mut cmd = make_sprite(tex_id, 0.0, 0.0, 64.0, 64.0, 0);
    cmd.flip_x = true;

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &shaders,
        &[cmd], &[], false, &target.view, &mut encoder, Some(wgpu::Color::BLACK), None,
    );
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    // With flip_x, left side should now be blue (was right)
    let left = target.get_pixel(&pixels, 10, 32);
    let right = target.get_pixel(&pixels, 54, 32);
    assert!(left[2] > left[0], "Flipped: left should be more blue than red, got {:?}", left);
    assert!(right[0] > right[2], "Flipped: right should be more red than blue, got {:?}", right);
}

#[test]
#[ignore] // requires GPU
fn test_sprite_flip_y() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    // Create a 1x2 texture: top=red, bottom=green
    let pixels_data: [u8; 8] = [255, 0, 0, 255, 0, 255, 0, 255];
    let tex_id = 2001;
    textures.upload_raw(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        tex_id, &pixels_data, 1, 2,
    );

    let target = gpu.create_target(64, 64);
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    let mut cmd = make_sprite(tex_id, 0.0, 0.0, 64.0, 64.0, 0);
    cmd.flip_y = true;

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &shaders,
        &[cmd], &[], false, &target.view, &mut encoder, Some(wgpu::Color::BLACK), None,
    );
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    // With flip_y, top should now be green (was bottom)
    let top = target.get_pixel(&pixels, 32, 10);
    let bottom = target.get_pixel(&pixels, 32, 54);
    assert!(top[1] > top[0], "Flipped: top should be more green than red, got {:?}", top);
    assert!(bottom[0] > bottom[1], "Flipped: bottom should be more red than green, got {:?}", bottom);
}

#[test]
#[ignore] // requires GPU
fn test_sprite_layer_ordering() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    let red_id = textures.create_solid_color(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        "red", 255, 0, 0, 255,
    );
    let green_id = textures.create_solid_color(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        "green", 0, 255, 0, 255,
    );

    let target = gpu.create_target(64, 64);
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    // Red at layer 0, green at layer 1 (on top)
    let cmd_red = make_sprite(red_id, 0.0, 0.0, 64.0, 64.0, 0);
    let cmd_green = make_sprite(green_id, 0.0, 0.0, 64.0, 64.0, 1);

    // Sort by layer (as render_frame does)
    let mut commands = vec![cmd_red, cmd_green];
    commands.sort_by_key(|c| c.layer);

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );

    // Render layer 0 first, then layer 1
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &shaders,
        &commands[0..1], &[], false, &target.view, &mut encoder, Some(wgpu::Color::BLACK), None,
    );
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &shaders,
        &commands[1..2], &[], false, &target.view, &mut encoder, None, None,
    );
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    let center = target.get_pixel(&pixels, 32, 32);
    // Green (layer 1) should be on top
    assert!(center[1] > 200, "Green layer should be on top, got {:?}", center);
    assert!(center[0] < 50, "Red should be hidden, got {:?}", center);
}

#[test]
#[ignore] // requires GPU
fn test_sprite_rotation() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let shaders = gpu.create_shader_store();
    let camera = gpu.create_camera(64.0, 64.0);
    let lighting = arcane_core::renderer::LightingState::default().to_uniform();

    let tex_id = textures.create_solid_color(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        "white", 255, 255, 255, 255,
    );

    let target = gpu.create_target(64, 64);
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting);

    // Render a narrow tall sprite rotated 90° — should become wide.
    // Position at (28, 12) so the center (28+4, 12+20) = (32, 32) is at viewport center.
    let mut cmd = make_sprite(tex_id, 28.0, 12.0, 8.0, 40.0, 0);
    cmd.rotation = std::f32::consts::FRAC_PI_2; // 90°

    let mut encoder = gpu.device.create_command_encoder(
        &wgpu::CommandEncoderDescriptor { label: None },
    );
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &shaders,
        &[cmd], &[], false, &target.view, &mut encoder, Some(wgpu::Color::BLACK), None,
    );
    gpu.queue.submit(std::iter::once(encoder.finish()));

    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    // After 90° rotation, a narrow vertical sprite becomes a narrow horizontal one
    // The sprite should be visible at center
    let center = target.get_pixel(&pixels, 32, 32);
    assert!(center[0] > 200, "Center should be white after rotation, got {:?}", center);
}

// ═══════════════════════════════════════════════════════════════════════════
// Expanded ShaderStore tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_shader_multiple_params() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut shaders = gpu.create_shader_store();

    let source = r#"
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let tint = shader_params.values[0];
    let color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    return color * tint;
}
"#;

    shaders.create(&gpu.device, 1, "multi_param", source);

    // Set all 14 user slots
    for i in 0..14u32 {
        shaders.set_param(1, i, i as f32, 0.0, 0.0, 1.0);
    }

    // Flush with built-ins
    shaders.flush(&gpu.queue, 1.0, 0.016, [800.0, 600.0], [100.0, 200.0]);

    // No panic = success
    assert!(shaders.contains(1));
}

#[test]
#[ignore] // requires GPU
fn test_shader_builtin_injection() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut shaders = gpu.create_shader_store();

    // Shader that uses built-in time value
    let source = r#"
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let t = shader_params.time;
    let color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    return color * vec4<f32>(t, t, t, 1.0);
}
"#;

    shaders.create(&gpu.device, 1, "time_test", source);
    shaders.flush(&gpu.queue, 2.5, 0.016, [1024.0, 768.0], [50.0, 75.0]);

    // If we got here without panicking, built-in injection works
    assert!(shaders.contains(1));
}

#[test]
#[ignore] // requires GPU
fn test_shader_multiple_shaders() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut shaders = gpu.create_shader_store();

    let source1 = r#"
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    return textureSample(t_diffuse, s_diffuse, in.tex_coords) * in.tint;
}
"#;
    let source2 = r#"
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    return vec4<f32>(1.0 - color.rgb, color.a);
}
"#;

    shaders.create(&gpu.device, 1, "shader1", source1);
    shaders.create(&gpu.device, 2, "shader2", source2);

    assert!(shaders.contains(1));
    assert!(shaders.contains(2));
    assert!(shaders.get_bind_group(1).is_some());
    assert!(shaders.get_bind_group(2).is_some());

    shaders.flush(&gpu.queue, 0.0, 0.016, [800.0, 600.0], [0.0, 0.0]);
}

// NOTE: PostProcess render tests (bloom, vignette, CRT) require &GpuContext
// here. The path with post-processing is in renderer_gpu/masks.rs.

// ═══════════════════════════════════════════════════════════════════════════
// Expanded Texture tests
// ═══════════════════════════════════════════════════════════════════════════

#[test]
#[ignore] // requires GPU
fn test_large_texture_1024() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();

    // Create a 1024x1024 texture (solid blue)
    let size = 1024 * 1024 * 4;
    let mut pixels = vec![0u8; size];
    for i in (0..size).step_by(4) {
        pixels[i] = 0;      // R
        pixels[i + 1] = 0;  // G
        pixels[i + 2] = 255; // B
        pixels[i + 3] = 255; // A
    }

    let tex_id = 3000;
    textures.upload_raw(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        tex_id, &pixels, 1024, 1024,
    );

    assert!(textures.get_bind_group(tex_id, false).is_some());
    assert_eq!(textures.get_dimensions(tex_id), Some((1024, 1024)));
}

#[test]
#[ignore] // requires GPU
fn test_texture_overwrite() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();

    let tex_id = 4000;

    // Upload red 4x4
    let red_pixels: Vec<u8> = (0..4*4).flat_map(|_| vec![255, 0, 0, 255]).collect();
    textures.upload_raw(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        tex_id, &red_pixels, 4, 4,
    );
    assert!(textures.get_bind_group(tex_id, false).is_some());

    // Re-upload green 8x8 to the same ID
    let green_pixels: Vec<u8> = (0..8*8).flat_map(|_| vec![0, 255, 0, 255]).collect();
    textures.upload_raw(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout,
        tex_id, &green_pixels, 8, 8,
    );
    assert!(textures.get_bind_group(tex_id, false).is_some());
    assert_eq!(textures.get_dimensions(tex_id), Some((8, 8)));
}

// ═══════════════════════════════════════════════════════════════════════════
// Screen space and lighting
// ═══════════════════════════════════════════════════════════════════════════

use arcane_core::renderer::{
    Attachment, EmissiveSurface, LightingState, Material, Pass, PointLight, RadianceState, Sampling, Scene,
    ShaderStore, SpriteCommand, SpritePipeline, SpriteStats, Surface, TextureStore, sort_sprites,
};

/// 0.4 of the light. A sprite takes the color that shows it, and the target of these tests holds the light: see `color_of`.
const GRAY: [f32; 4] = [0.665_185, 0.665_185, 0.665_185, 1.0];
const GRAY_PX: [u8; 4] = [102, 102, 102, 255];
const RED: [f32; 4] = [1.0, 0.0, 0.0, 1.0];
const RED_PX: [u8; 4] = [255, 0, 0, 255];
const BLUE: [f32; 4] = [0.0, 0.0, 1.0, 1.0];
const BLUE_PX: [u8; 4] = [0, 0, 255, 255];
const WHITE_TEX: u32 = 1;
const MSDF_SHADER: u32 = 1;
const TINT_SHADER: u32 = 2;

/// The channel of a color that shows this much light, by the sRGB standard, IEC 61966-2-1.
fn color_of(light: f32) -> f32 {
    if light <= 0.003_130_8 { light * 12.92 } else { 1.055 * light.powf(1.0 / 2.4) - 0.055 }
}

/// Not at the origin and zoomed, so world units and screen pixels differ.
const CAMERA: [f32; 3] = [100.0, 50.0, 2.0];

/// A quad at `x, y, w, h` in screen pixels, for a pass in either space.
fn quad(screen_space: bool, [x, y, w, h]: [f32; 4], color: [f32; 4], layer: i32) -> SpriteCommand {
    let [x, y, w, h] = place(screen_space, [x, y, w, h]);
    let mut cmd = make_sprite(WHITE_TEX, x, y, w, h, layer);
    [cmd.tint_r, cmd.tint_g, cmd.tint_b, cmd.tint_a] = color;
    cmd
}

/// The same place on screen, as screen pixels or as world units.
fn place(screen_space: bool, [x, y, w, h]: [f32; 4]) -> [f32; 4] {
    if screen_space {
        return [x, y, w, h];
    }
    let [cx, cy, zoom] = CAMERA;
    [cx + x / zoom, cy + y / zoom, w / zoom, h / zoom]
}

/// The half of a rectangle above its falling diagonal.
fn geo(screen_space: bool, rect: [f32; 4], [r, g, b, a]: [f32; 4], layer: i32) -> GeoCommand {
    let [x, y, w, h] = place(screen_space, rect);
    GeoCommand::Triangle { x1: x, y1: y, x2: x + w, y2: y, x3: x + w, y3: y + h, r, g, b, a, layer, mask: 0 }
}

/// A square that covers the whole view, in the world.
fn sdf(color: [f32; 4], layer: i32) -> SdfCommand {
    SdfCommand {
        sdf_expr: "max(abs(p.x), abs(p.y)) - 100.0".into(),
        fill: SdfFill::Solid { color },
        x: CAMERA[0] + 16.0, y: CAMERA[1] + 16.0, bounds: 100.0, layer,
        rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
    }
}

fn dark() -> LightingState {
    LightingState { ambient: [0.0; 3], ..Default::default() }
}

/// Uniform red light that multiplies the world's red by 1.2. Rays cover 4 px, which is
/// 2 world units at this zoom, through 0.1 per unit.
fn red_gi() -> RadianceState {
    RadianceState {
        enabled: true,
        cascade_count: Some(1),
        probe_spacing: Some(8.0),
        interval: Some(4.0),
        emissives: vec![EmissiveSurface {
            x: 0.0, y: 0.0, width: 400.0, height: 400.0, r: 0.1, g: 0.0, b: 0.0, intensity: 1.0,
        }],
        ..Default::default()
    }
}

struct Shot {
    target: arcane_core::renderer::test_harness::TestRenderTarget,
    pixels: Vec<u8>,
}

impl Shot {
    #[track_caller]
    fn check(&self, name: &str, x: u32, y: u32, want: [u8; 4]) {
        let got = self.target.get_pixel(&self.pixels, x, y);
        assert!(
            self.target.pixel_matches(&self.pixels, x, y, want, 2),
            "{name} at ({x}, {y}) is {got:?}, want {want:?}"
        );
    }
}

fn pass(screen_space: bool, sprites: Vec<SpriteCommand>, shapes: Vec<GeoCommand>, sdf: Vec<SdfCommand>) -> Pass {
    Pass { target: None, screen_space, sprites, shapes, sdf, masks: vec![], vertices: vec![] }
}

/// Draw a 64×64 frame the way `Renderer::render_frame` does.
fn shoot(passes: Vec<Pass>, lighting: &LightingState, gi: Option<&RadianceState>) -> Shot {
    shoot_with(passes, lighting, gi, true)
}

/// `depth_stencil: false` is what a device without such attachments gets.
fn shoot_with(
    mut passes: Vec<Pass>, lighting: &LightingState, gi: Option<&RadianceState>, depth_stencil: bool,
) -> Shot {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let pipeline = gpu.create_sprite_pipeline();
    let mut geometry = gpu.create_geometry_batch();
    let mut sdf_pipeline = gpu.create_sdf_pipeline();
    let mut radiance = gpu.create_radiance_pipeline();
    let mut textures = gpu.create_texture_store();
    textures.upload_raw(
        &gpu.device, &gpu.queue, &pipeline.texture_bind_group_layout, WHITE_TEX, &[255; 4], 1, 1,
    );
    let mut shaders = gpu.create_shader_store();
    // On a white texture every texel is deep inside the glyph, so text is a solid tint.
    shaders.create(&gpu.device, MSDF_SHADER, "msdf", arcane_core::renderer::msdf::MSDF_FRAGMENT_SOURCE);
    shaders.set_param(MSDF_SHADER, 0, 4.0, 8.0, 8.0, 0.0);
    shaders.create(
        &gpu.device, TINT_SHADER, "lit_tint",
        "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
            return vec4<f32>(in.tint.rgb * lighting.ambient, in.tint.a);
        }",
    );
    shaders.flush(&gpu.queue, 0.0, 0.0, [64.0, 64.0], [0.0, 0.0]);

    let [x, y, zoom] = CAMERA;
    let camera = Camera2D { x, y, zoom, viewport_size: [64.0, 64.0], ..Default::default() };
    pipeline.prepare(&gpu.device, &gpu.queue, &camera, &lighting.to_uniform());
    sdf_pipeline.prepare(&gpu.queue, &camera, 0.0);

    let target = gpu.create_target(64, 64);
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    if let Some(state) = gi {
        assert!(radiance.compute(&gpu.device, &gpu.queue, &mut encoder, state, lighting, &camera));
    }
    Scene {
        device: &gpu.device,
        queue: &gpu.queue,
        textures: &textures,
        shaders: &shaders,
        sprites: &pipeline,
        geometry: &mut geometry,
        sdf: &mut sdf_pipeline,
        depth_stencil,
    }
    .render(
        &mut passes, &mut encoder,
        Surface { color: &target.view, size: [64, 64], attachment: &mut Attachment::default() },
        wgpu::Color::BLACK, gi.map(|_| &radiance),
    );
    gpu.queue.submit([encoder.finish()]);
    let pixels = target.read_pixels(&gpu).expect("Failed to read pixels");
    Shot { target, pixels }
}

/// A rect, text and a custom shader: world on the top half, screen space below.
/// Their centres are at x = 8, 24 and 40.
fn hud_and_world() -> Vec<Pass> {
    [(false, 0.0), (true, 32.0)].map(|(screen_space, y)| {
        let items = [0, MSDF_SHADER, TINT_SHADER].into_iter().enumerate().map(|(i, shader_id)| {
            let mut cmd = quad(screen_space, [16.0 * i as f32, y, 16.0, 32.0], GRAY, 90);
            cmd.shader_id = shader_id;
            cmd
        });
        pass(screen_space, items.collect(), vec![], vec![])
    }).to_vec()
}

const HUD_ITEMS: [(&str, u32); 3] = [("rect", 8), ("text", 24), ("custom shader", 40)];

#[test]
#[ignore] // requires GPU
fn screen_space_is_unlit_without_ambient_light() {
    let shot = shoot(hud_and_world(), &dark(), None);
    for (name, x) in HUD_ITEMS {
        shot.check(&format!("world {name}"), x, 16, [0, 0, 0, 255]);
        shot.check(&format!("screen {name}"), x, 48, GRAY_PX);
    }
}

#[test]
#[ignore] // requires GPU
fn point_lights_do_not_reach_screen_space() {
    // A red light that covers everything on screen, centred on the view.
    let mut lighting = dark();
    lighting.lights.push(PointLight {
        x: CAMERA[0] + 16.0, y: CAMERA[1] + 16.0, radius: 1000.0, r: 1.0, g: 0.0, b: 0.0, intensity: 1.0,
    });
    let shot = shoot(hud_and_world(), &lighting, None);
    for (name, x) in &HUD_ITEMS[..2] {
        shot.check(&format!("world {name}"), *x, 16, [102, 0, 0, 255]);
        shot.check(&format!("screen {name}"), *x, 48, GRAY_PX);
    }
}

#[test]
#[ignore] // requires GPU
fn gi_reaches_the_world_and_not_screen_space() {
    let gi = red_gi();
    let bright = LightingState::default();
    let lit = [122, 102, 102, 255]; // 102 * 1.2

    let shot = shoot(hud_and_world(), &bright, Some(&gi));
    for (name, x) in HUD_ITEMS {
        shot.check(&format!("world {name}"), x, 16, lit);
        shot.check(&format!("screen {name}"), x, 48, GRAY_PX);
    }

    // Shapes and SDFs never had sprite lighting, but GI does tint them in the world.
    let passes = vec![
        pass(false, vec![], vec![geo(false, [0.0, 0.0, 32.0, 32.0], GRAY, 1)], vec![sdf(GRAY, 0)]),
        pass(true, vec![], vec![geo(true, [0.0, 32.0, 32.0, 32.0], GRAY, 1)], vec![]),
    ];
    let shot = shoot(passes, &bright, Some(&gi));
    shot.check("world shape", 24, 8, lit);
    shot.check("screen shape", 24, 40, GRAY_PX);
    shot.check("world SDF", 48, 48, lit);
}

#[test]
#[ignore] // requires GPU
fn translucent_hud_blends_over_the_lit_world() {
    let passes = vec![
        pass(false, vec![quad(false, [0.0, 0.0, 64.0, 64.0], GRAY, 0)], vec![], vec![]),
        pass(true, vec![quad(true, [0.0, 0.0, 32.0, 64.0], [1.0, 0.0, 0.0, 0.5], 90)], vec![], vec![]),
    ];
    let shot = shoot(passes, &LightingState::default(), Some(&red_gi()));
    shot.check("lit world", 48, 32, [122, 102, 102, 255]);
    // Half red over the lit world. GI over the finished frame would give red 214.
    shot.check("panel", 16, 32, [188, 51, 51, 255]);
}

#[test]
#[ignore] // requires GPU
fn screen_space_covers_the_world_at_any_layer() {
    let left = [0.0, 0.0, 32.0, 64.0];
    let all = [0.0, 0.0, 64.0, 64.0];
    for (name, world) in [
        ("sprite", pass(false, vec![quad(false, all, BLUE, 100)], vec![], vec![])),
        ("shape", pass(false, vec![], vec![geo(false, [-64.0, 0.0, 128.0, 64.0], BLUE, 100)], vec![])),
        ("SDF", pass(false, vec![], vec![], vec![sdf(BLUE, 100)])),
    ] {
        let screen = pass(true, vec![quad(true, left, RED, 0)], vec![], vec![]);
        let shot = shoot(vec![world, screen], &LightingState::default(), None);
        shot.check(&format!("screen sprite over world {name}"), 16, 4, RED_PX);
        shot.check(&format!("world {name} beside it"), 48, 4, BLUE_PX);
    }
}

#[test]
#[ignore] // requires GPU
fn sprites_of_one_layer_are_drawn_in_the_order_of_the_calls() {
    let all = [0.0, 0.0, 64.0, 64.0];
    let red = quad(false, all, RED, 0);
    // Another shader, another blend mode and another way to read the texture. Each has the same look here
    let with_shader = SpriteCommand { shader_id: MSDF_SHADER, ..quad(false, all, BLUE, 0) };
    let tiled = SpriteCommand { repeat: true, ..quad(false, all, BLUE, 0) };
    for other in [with_shader, tiled] {
        for (first, second, want) in [(&red, &other, BLUE_PX), (&other, &red, RED_PX)] {
            let shot = shoot(vec![pass(false, vec![first.clone(), second.clone()], vec![], vec![])], &LightingState::default(), None);
            shot.check(&format!("shader {}", other.shader_id), 32, 32, want);
        }
    }
}

#[test]
#[ignore] // requires GPU
fn layers_order_items_within_each_space() {
    let triangle = [0.0, 0.0, 64.0, 64.0];
    for screen_space in [false, true] {
        for (sprite_layer, geo_layer, want) in [(1, 2, BLUE_PX), (2, 1, RED_PX)] {
            let both = pass(
                screen_space,
                vec![quad(screen_space, [0.0, 0.0, 64.0, 64.0], RED, sprite_layer)],
                vec![geo(screen_space, triangle, BLUE, geo_layer)],
                vec![],
            );
            let shot = shoot(vec![both], &LightingState::default(), None);
            let name = format!("screen_space {screen_space}, sprite {sprite_layer}, shape {geo_layer}");
            shot.check(&name, 48, 16, want);
        }
    }
}

#[test]
#[ignore] // requires GPU
fn a_frame_without_world_content_is_still_cleared_before_the_hud() {
    let hud = pass(true, vec![quad(true, [0.0, 0.0, 32.0, 64.0], RED, 90)], vec![], vec![]);
    let shot = shoot(vec![hud], &dark(), Some(&red_gi()));
    shot.check("hud", 16, 32, RED_PX);
    shot.check("background", 48, 32, [0, 0, 0, 255]);
}

#[test]
#[ignore] // requires GPU
fn a_later_pass_covers_an_earlier_one_at_any_layer() {
    let all = [0.0, 0.0, 64.0, 64.0];
    let left = [0.0, 0.0, 32.0, 64.0];
    let passes = vec![
        pass(false, vec![quad(false, all, BLUE, 100)], vec![], vec![]),
        pass(false, vec![quad(false, left, RED, -100)], vec![], vec![]),
    ];
    let shot = shoot(passes, &LightingState::default(), None);
    shot.check("second pass", 16, 32, RED_PX);
    shot.check("first pass beside it", 48, 32, BLUE_PX);
}

#[test]
#[ignore] // requires GPU
fn each_render_target_shows_its_own_area_and_takes_every_kind_of_draw() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let pipeline = gpu.create_sprite_pipeline();
    let mut geometry = gpu.create_geometry_batch();
    let mut sdf_pipeline = gpu.create_sdf_pipeline();
    let mut textures = gpu.create_texture_store();
    textures.upload_raw(
        &gpu.device, &gpu.queue, &pipeline.texture_bind_group_layout, WHITE_TEX, &[255; 4], 1, 1,
    );
    let shaders = gpu.create_shader_store();
    let mut targets = arcane_core::renderer::RenderTargetStore::new();
    let mut draw = |id: u32, size: f32| {
        targets.create(&gpu.device, id, size as u32, size as u32, gpu.format);
        // The top half is red in the world, the bottom left quarter blue on the screen,
        // and a green triangle fills the upper right of the other quarter.
        let half = size / 2.0;
        let mut world = make_sprite(WHITE_TEX, 0.0, 0.0, size, half, 0);
        [world.tint_r, world.tint_g, world.tint_b] = [1.0, 0.0, 0.0];
        let mut screen = make_sprite(WHITE_TEX, 0.0, half, half, half, 0);
        [screen.tint_r, screen.tint_g, screen.tint_b] = [0.0, 0.0, 1.0];
        let triangle = GeoCommand::Triangle {
            x1: half, y1: half, x2: size, y2: half, x3: size, y3: size, r: 0.0, g: 1.0, b: 0.0, a: 1.0, layer: 0, mask: 0,
        };
        [
            Pass { target: Some(id), ..pass(false, vec![world], vec![triangle], vec![]) },
            Pass { target: Some(id), ..pass(true, vec![screen], vec![], vec![]) },
        ]
    };
    // Two sizes in one frame. Each needs a camera of its own.
    let mut passes: Vec<Pass> = [draw(7, 64.0), draw(8, 16.0)].concat();
    Scene {
        device: &gpu.device,
        queue: &gpu.queue,
        textures: &textures,
        shaders: &shaders,
        sprites: &pipeline,
        geometry: &mut geometry,
        sdf: &mut sdf_pipeline,
        depth_stencil: true,
    }
    .render_targets(&mut targets, &mut passes, &LightingState::default().to_uniform());

    // Copy each target into one that can be read, by drawing it as a sprite.
    for (id, size) in [(7, 64), (8, 16)] {
        textures.register_render_target(
            &gpu.device, &pipeline.texture_bind_group_layout, id, targets.get_view(id).unwrap(), size, size,
        );
        let target = gpu.create_target(size, size);
        pipeline.prepare(
            &gpu.device, &gpu.queue, &Camera2D::for_target(size, size), &LightingState::default().to_uniform(),
        );
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        let copy = make_sprite(id, 0.0, 0.0, size as f32, size as f32, 0);
        pipeline.render(
            &gpu.device, &gpu.queue, &textures, &shaders, &[copy], &[], false, &target.view, &mut encoder,
            Some(wgpu::Color::WHITE), None,
        );
        gpu.queue.submit([encoder.finish()]);
        let shot = Shot { pixels: target.read_pixels(&gpu).unwrap(), target };
        let at = |eighths: u32| size * eighths / 8;
        shot.check(&format!("world of target {id}"), at(6), at(2), RED_PX);
        shot.check(&format!("screen of target {id}"), at(2), at(6), BLUE_PX);
        shot.check(&format!("shape in target {id}"), at(7), at(5), [0, 255, 0, 255]);
        shot.check(&format!("nothing in target {id}"), at(5), at(7), [255; 4]);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// Materials: normal maps and emission, read back from the GPU
// ═══════════════════════════════════════════════════════════════════════════
//
// The target stores linear light without conversion, so an expected channel is 255 * light.
// Expected values are worked out here from docs/architecture.md#materials, in f64, and not taken
// from the shader. TOLERANCE covers the 8-bit normals (up to 1/127 of a turn) and rounding.

const TOLERANCE: u8 = 3;
const STONE: u32 = 50;
const NORMALS: u32 = 51;
const GLOW: u32 = 52;
const COLOR: Sampling = Sampling { smooth: false, srgb: true };
const VALUES: Sampling = Sampling { smooth: false, srgb: false };
/// Straight at the viewer.
const FLAT: [u8; 4] = [128, 128, 255, 255];
/// Leaning by 3-4-5 triangles: 0.6 sideways and 0.8 towards the viewer.
const LEANS_RIGHT: [u8; 4] = [204, 128, 230, 255];
const LEANS_UP: [u8; 4] = [128, 204, 230, 255];

/// A GPU with what sprites need, and 64×64 frames at zoom 1.
struct Stage {
    gpu: TestGpu,
    sprites: SpritePipeline,
    textures: TextureStore,
    shaders: ShaderStore,
}

impl Stage {
    /// `STONE` is opaque white, so what comes out is the light.
    fn new() -> Self {
        let gpu = TestGpu::new().expect("Failed to create GPU context");
        let mut stage = Self {
            sprites: gpu.create_sprite_pipeline(),
            textures: gpu.create_texture_store(),
            shaders: gpu.create_shader_store(),
            gpu,
        };
        stage.texture(STONE, [1, 1], &[[255; 4]], COLOR).unwrap();
        stage
    }

    fn texture(&mut self, id: u32, size: [u32; 2], texels: &[[u8; 4]], sampling: Sampling) -> Result<(), String> {
        self.textures.upload(
            &self.gpu.device, &self.gpu.queue, &self.sprites.texture_bind_group_layout, id, texels.as_flattened(),
            size, sampling,
        )
    }

    fn material(&mut self, id: u32, normal: u32, emissive: u32, emissive_intensity: f32) {
        let material = Material { normal, emissive, emissive_intensity };
        self.sprites.create_material(&self.gpu.device, &self.gpu.queue, &self.textures, id, material);
    }

    fn draw(&self, sprites: &[SpriteCommand], lighting: &LightingState, gi: Option<&RadianceState>) -> Shot {
        self.draw_in(false, sprites, lighting, gi)
    }

    fn draw_in(
        &self, screen_space: bool, sprites: &[SpriteCommand], lighting: &LightingState, gi: Option<&RadianceState>,
    ) -> Shot {
        let gpu = &self.gpu;
        let camera = gpu.create_camera(64.0, 64.0);
        self.sprites.prepare(&gpu.device, &gpu.queue, &camera, &lighting.to_uniform());
        let mut radiance = gpu.create_radiance_pipeline();
        let target = gpu.create_target(64, 64);
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        if let Some(state) = gi {
            assert!(radiance.compute(&gpu.device, &gpu.queue, &mut encoder, state, lighting, &camera));
        }
        Scene {
            device: &gpu.device,
            queue: &gpu.queue,
            textures: &self.textures,
            shaders: &self.shaders,
            sprites: &self.sprites,
            geometry: &mut gpu.create_geometry_batch(),
            sdf: &mut gpu.create_sdf_pipeline(),
            depth_stencil: true,
        }
        .render(
            &mut [pass(screen_space, sprites.to_vec(), vec![], vec![])],
            &mut encoder,
            Surface { color: &target.view, size: [64, 64], attachment: &mut Attachment::default() },
            wgpu::Color::BLACK, gi.map(|_| &radiance),
        );
        gpu.queue.submit([encoder.finish()]);
        Shot { pixels: target.read_pixels(gpu).unwrap(), target }
    }
}

fn with_material(id: u32, rect: [f32; 4]) -> SpriteCommand {
    let [x, y, w, h] = rect;
    SpriteCommand { material_id: id, ..make_sprite(STONE, x, y, w, h, 0) }
}

const WHOLE: [f32; 4] = [0.0, 0.0, 64.0, 64.0];

/// A white light over black ambient.
fn lamp(x: f32, y: f32, radius: f32, intensity: f32) -> LightingState {
    LightingState {
        ambient: [0.0; 3],
        lights: vec![PointLight { x, y, radius, r: 1.0, g: 1.0, b: 1.0, intensity }],
        ..Default::default()
    }
}

/// Light on a surface at the middle of pixel `x, y` from `lamp`. `n` is its normal in the world:
/// right, down, towards the viewer. The lamp is half its radius above the surface. The normal scales
/// what a flat surface gets by (n · l) / (flat · l).
fn lit(n: [f64; 3], [x, y]: [u32; 2], lamp: &LightingState) -> u8 {
    let light = &lamp.lights[0];
    let (dx, dy) = (f64::from(light.x) - f64::from(x) - 0.5, f64::from(light.y) - f64::from(y) - 0.5);
    let (radius, height) = (f64::from(light.radius), f64::from(light.radius) / 2.0);
    let near = (1.0 - (dx * dx + dy * dy).sqrt() / radius).clamp(0.0, 1.0);
    let falloff = near * near * (3.0 - 2.0 * near) * f64::from(light.intensity);
    let cosine = (n[0] * dx + n[1] * dy + n[2] * height).max(0.0) / height;
    (255.0 * (falloff * cosine).min(1.0)).round() as u8
}

impl Shot {
    #[track_caller]
    fn check_light(&self, name: &str, n: [f64; 3], at: [u32; 2], lamp: &LightingState) {
        let want = lit(n, at, lamp);
        let got = self.target.get_pixel(&self.pixels, at[0], at[1]);
        assert!(
            got[..3].iter().all(|c| c.abs_diff(want) <= TOLERANCE),
            "{name} at {at:?} is {got:?}, want light {want} within {TOLERANCE}"
        );
    }
}

/// Four stones in a 2×2 normal map. The light moves over them, and each one brightens when the
/// light is on the side that it faces.
#[test]
#[ignore] // requires GPU
fn a_stone_wall_follows_a_moving_light() {
    let mut stage = Stage::new();
    let leans_left = [52, 128, 230, 255];
    stage.texture(NORMALS, [2, 2], &[LEANS_RIGHT, leans_left, LEANS_UP, FLAT], VALUES).unwrap();
    stage.material(1, NORMALS, 0, 1.0);
    let wall = [with_material(1, WHOLE)];
    // World y goes down, so leaning up is negative.
    let stones = [
        ("leans right", [0.6, 0.0, 0.8], [16, 16]), ("leans left", [-0.6, 0.0, 0.8], [48, 16]),
        ("leans up", [0.0, -0.6, 0.8], [16, 48]), ("flat", [0.0, 0.0, 1.0], [48, 48]),
    ];
    let mut seen = Vec::new();
    for (x, y) in [(0.0, 0.0), (32.0, 8.0), (64.0, 32.0), (32.0, 64.0), (0.0, 40.0)] {
        let lamp = lamp(x, y, 100.0, 0.6);
        let shot = stage.draw(&wall, &lamp, None);
        for (name, normal, at) in stones {
            shot.check_light(&format!("{name}, light at ({x}, {y})"), normal, at, &lamp);
        }
        seen.push(stones.map(|(_, _, [x, y])| shot.target.get_pixel(&shot.pixels, x, y)[0]));
    }
    // A stone that faces a light is brighter than when a nearer light is behind it.
    assert!(seen[2][0] > seen[4][0] + 20, "leans right: light at (64, 32), then (0, 40): {seen:?}");
    assert!(seen[0][1] > seen[2][1] + 10, "leans left: light at (0, 0), then (64, 32): {seen:?}");
}

/// No normal map, a flat one, one that failed to load and one that holds no normals all look like
/// a sprite without a material, whatever options the sprite has.
#[test]
#[ignore] // requires GPU
fn a_flat_or_missing_normal_changes_nothing() {
    let mut stage = Stage::new();
    let noise: Vec<[u8; 4]> = (0..64u32).map(|i| (i.wrapping_mul(2654435761) | 0x3000_0000).to_be_bytes())
        .map(|[a, r, g, b]| [r, g, b, a]).collect();
    stage.texture(STONE, [8, 8], &noise, COLOR).unwrap();
    stage.texture(NORMALS, [1, 1], &[FLAT], VALUES).unwrap();
    stage.texture(53, [2, 1], &[[0; 4], [128, 128, 128, 255]], VALUES).unwrap();
    stage.texture(GLOW, [1, 1], &[[0, 0, 0, 255]], COLOR).unwrap();
    stage.material(1, 0, 0, 1.0);
    stage.material(2, NORMALS, 0, 1.0);
    stage.material(3, 999, 999, 1.0);
    stage.material(4, 53, 0, 1.0);
    stage.material(5, 0, GLOW, 1.0);
    let mut lighting = lamp(20.0, 30.0, 60.0, 0.9);
    lighting.ambient = [0.1, 0.2, 0.3];
    let sprites = |material_id| -> Vec<SpriteCommand> {
        (0..32u32).map(|i| {
            // An odd size keeps pixel centres off the edges of texels, where rounding decides.
            let mut c = with_material(material_id, [(i % 8) as f32 * 8.0, (i / 8) as f32 * 16.0, 14.3, 9.3]);
            (c.rotation, c.flip_x, c.flip_y) = (i as f32 * 0.7, i % 2 == 1, i % 3 == 1);
            (c.blend_mode, c.opacity, c.layer, c.tint_g) = ((i % 4) as u8, 0.7, i as i32, 0.5);
            (c.uv_x, c.uv_w, c.origin_x) = (0.25, 0.5, 0.2);
            c
        }).collect()
    };
    for gi in [None, Some(red_gi())] {
        let plain = stage.draw(&sprites(0), &lighting, gi.as_ref()).pixels;
        assert!(plain.iter().filter(|&&c| c > 20).count() > 4000, "the scene is nearly empty");
        for material in 1..=5 {
            let pixels = stage.draw(&sprites(material), &lighting, gi.as_ref()).pixels;
            let off = plain.iter().zip(&pixels).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
            assert!(off <= 1, "material {material} is off by {off}, GI {}", gi.is_some());
        }
    }
}

/// Flips, rotation and mirrored sizes turn the relief together with the picture.
#[test]
#[ignore] // requires GPU
fn relief_turns_with_the_sprite() {
    use std::f32::consts::{FRAC_PI_2, PI};
    let mut stage = Stage::new();
    // Right by 0.48, up by 0.36, towards the viewer by 0.8: no two turns give the same normal.
    stage.texture(NORMALS, [1, 1], &[[189, 174, 230, 255]], VALUES).unwrap();
    stage.material(1, NORMALS, 0, 1.0);
    let lamp = lamp(50.0, 20.0, 100.0, 0.6);
    let turned = |edit: &dyn Fn(&mut SpriteCommand)| {
        let mut c = with_material(1, WHOLE);
        edit(&mut c);
        c
    };
    // Normals in the world, where y goes down. Rotation is clockwise.
    for (name, sprite, normal) in [
        ("plain", turned(&|_| {}), [0.48, -0.36, 0.8]),
        ("flip x", turned(&|c| c.flip_x = true), [-0.48, -0.36, 0.8]),
        ("flip y", turned(&|c| c.flip_y = true), [0.48, 0.36, 0.8]),
        ("quarter turn", turned(&|c| c.rotation = FRAC_PI_2), [0.36, 0.48, 0.8]),
        ("half turn", turned(&|c| c.rotation = PI), [-0.48, 0.36, 0.8]),
        ("flip x, then quarter turn", turned(&|c| (c.flip_x, c.rotation) = (true, FRAC_PI_2)), [0.36, -0.48, 0.8]),
        ("mirrored UVs", turned(&|c| (c.uv_x, c.uv_w) = (1.0, -1.0)), [-0.48, -0.36, 0.8]),
        ("negative width", turned(&|c| (c.x, c.w, c.origin_x) = (64.0, -64.0, 0.0)), [-0.48, -0.36, 0.8]),
    ] {
        let shot = stage.draw(&[sprite], &lamp, None);
        for at in [[32, 32], [40, 50], [20, 25]] {
            shot.check_light(name, normal, at, &lamp);
        }
    }
}

/// Frames of a 4×2 atlas read their own part of the channels, which may have any size.
#[test]
#[ignore] // requires GPU
fn channels_follow_the_uvs_of_atlas_frames_at_any_size() {
    let mut stage = Stage::new();
    // Frame 5 (column 1, row 1) leans right and glows green. Its neighbours lean up and glow red.
    let atlas = |scale: u32, marked: [u8; 4], other: [u8; 4]| -> Vec<[u8; 4]> {
        (0..8 * scale * scale).map(|i| {
            let (column, row) = (i % (4 * scale) / scale, i / (4 * scale) / scale);
            if (column, row) == (1, 1) { marked } else { other }
        }).collect()
    };
    let (green, red) = ([0, 255, 0, 255], [255, 0, 0, 255]);
    let lamp = lamp(50.0, 32.0, 100.0, 0.6);
    for (normal_scale, glow_scale) in [(1, 1), (16, 1), (3, 16)] {
        stage.texture(
            NORMALS, [4 * normal_scale, 2 * normal_scale], &atlas(normal_scale, LEANS_RIGHT, LEANS_UP), VALUES,
        ).unwrap();
        stage.texture(GLOW, [4 * glow_scale, 2 * glow_scale], &atlas(glow_scale, green, red), COLOR).unwrap();
        stage.material(1, NORMALS, 0, 1.0);
        stage.material(2, 0, GLOW, 1.0);
        let frame = |material| {
            let mut c = with_material(material, WHOLE);
            (c.uv_x, c.uv_y, c.uv_w, c.uv_h) = (0.25, 0.5, 0.25, 0.5);
            c
        };
        let shot = stage.draw(&[frame(1)], &lamp, None);
        let glow = stage.draw(&[frame(2)], &dark(), None);
        for at in [[1, 1], [32, 32], [62, 62]] {
            shot.check_light(&format!("normals x{normal_scale}"), [0.6, 0.0, 0.8], at, &lamp);
            glow.check(&format!("glow x{glow_scale}"), at[0], at[1], green);
        }
    }
}

/// Images that the GPU cannot hold are refused with a reason. The material then has no such channel.
#[test]
#[ignore] // requires GPU
fn a_channel_with_impossible_dimensions_is_refused_and_left_out() {
    let mut stage = Stage::new();
    let max = stage.gpu.device.limits().max_texture_dimension_2d;
    for (size, texels, reason) in [
        ([0, 1], 0, "0x1"), ([1, 0], 0, "1x0"), ([max + 1, 1], max + 1, "Each side has to be from 1 to 8192"),
        ([2, 2], 3, "12 bytes"),
    ] {
        let error = stage.texture(NORMALS, size, &vec![LEANS_RIGHT; texels as usize], VALUES).unwrap_err();
        assert!(error.contains(reason), "{error}");
    }
    stage.texture(GLOW, [max, 1], &vec![[255; 4]; max as usize], COLOR).unwrap();
    stage.material(1, NORMALS, GLOW, 0.0);
    let lamp = lamp(50.0, 32.0, 100.0, 0.6);
    stage.draw(&[with_material(1, WHOLE)], &lamp, None).check_light("left out", [0.0, 0.0, 1.0], [20, 20], &lamp);
}

/// Emission is added once: not lit, not tinted, and not multiplied by GI.
#[test]
#[ignore] // requires GPU
fn emission_is_counted_once() {
    let mut stage = Stage::new();
    // sRGB 188 is linear 0.503, 128 the 8-bit value for it. Straight alpha 0 gives off nothing.
    stage.texture(NORMALS, [1, 1], &[[0, 0, 0, 255]], COLOR).unwrap();
    stage.texture(GLOW, [1, 1], &[[0, 188, 0, 255]], COLOR).unwrap();
    stage.texture(53, [1, 1], &[[255, 255, 255, 0]], COLOR).unwrap();
    stage.material(1, 0, NORMALS, 4.0); // black
    stage.material(2, 0, GLOW, 1.0);
    stage.material(3, 0, GLOW, 0.5);
    stage.material(4, 0, 53, 1.0); // transparent white
    let grey = |material| {
        let mut c = with_material(material, WHOLE);
        [c.tint_r, c.tint_g, c.tint_b] = [0.4, 0.2, 0.2].map(color_of);
        c
    };
    let gi = red_gi();
    let mut green_gi = gi.clone();
    green_gi.emissives[0].r = 0.0;
    green_gi.emissives[0].g = 0.25; // Rays cover 4 px at zoom 1, so this doubles green
    let bright = LightingState::default();
    // Lit colors are 102, 51, 51 in full light.
    for (name, material, lighting, gi, want) in [
        ("black, dark", 1, dark(), None, [0, 0, 0]),
        ("black, bright", 1, bright.clone(), None, [102, 51, 51]),
        ("black, GI", 1, bright.clone(), Some(&green_gi), [102, 102, 51]),
        ("transparent, bright", 4, bright.clone(), None, [102, 51, 51]),
        ("glow, dark", 2, dark(), None, [0, 128, 0]),
        ("glow, bright", 2, bright.clone(), None, [102, 179, 51]),
        ("half glow, bright", 3, bright.clone(), None, [102, 115, 51]),
        // The lit part doubles, 128 stays: 102 + 128. Emission in the multiplied frame would give 255.
        ("glow, GI", 2, bright.clone(), Some(&green_gi), [102, 230, 51]),
        ("half glow, dark, GI", 3, dark(), Some(&green_gi), [0, 64, 0]),
    ] {
        let shot = stage.draw(&[grey(material)], &lighting, gi);
        let [r, g, b] = want;
        shot.check(name, 32, 32, [r, g, b, 255]);
    }
}

/// Opacity and what is drawn on top hide emission, and screen space shows it without lights.
#[test]
#[ignore] // requires GPU
fn emission_is_hidden_like_any_color() {
    let mut stage = Stage::new();
    stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    stage.texture(GLOW, [1, 1], &[[0, 188, 0, 255]], COLOR).unwrap();
    stage.material(1, NORMALS, GLOW, 1.0);
    let mut sprite = with_material(1, WHOLE);
    [sprite.tint_r, sprite.tint_g, sprite.tint_b] = [0.4, 0.0, 0.0].map(color_of);
    let mut faint = sprite.clone();
    faint.opacity = 0.5;
    stage.draw(&[faint], &LightingState::default(), None).check("half", 32, 32, [51, 64, 0, 255]);
    let mut cover = make_sprite(STONE, 0.0, 0.0, 32.0, 64.0, 1);
    [cover.tint_r, cover.tint_g, cover.tint_b] = [0.0, 0.0, 1.0];
    let shot = stage.draw(&[sprite.clone(), cover], &LightingState::default(), None);
    shot.check("covered", 16, 32, BLUE_PX);
    shot.check("beside", 48, 32, [102, 128, 0, 255]);
    let shot = stage.draw_in(true, &[sprite], &lamp(60.0, 32.0, 100.0, 1.0), None);
    shot.check("screen space", 32, 32, [102, 128, 0, 255]);
}

/// Every kind of sprite in one pass gets its own bindings back, in any order.
#[test]
#[ignore] // requires GPU
fn materials_mix_with_plain_sprites_and_shaders() {
    let mut stage = Stage::new();
    stage.texture(GLOW, [1, 1], &[[0, 255, 0, 255]], COLOR).unwrap();
    stage.material(1, 0, GLOW, 1.0);
    stage.material(2, 0, 0, 1.0);
    stage.shaders.create(
        &stage.gpu.device, 1, "params",
        "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
            return vec4<f32>(shader_params.values[0].rgb * lighting.ambient, 1.0);
        }",
    );
    stage.shaders.set_param(1, 0, 0.0, 0.0, 1.0, 0.0);
    stage.shaders.flush(&stage.gpu.queue, 0.0, 0.0, [64.0, 64.0], [0.0, 0.0]);
    let half = LightingState { ambient: [0.5; 3], ..Default::default() };
    // Kinds: plain, glowing, flat material, shader, shader that is given a material, missing shader
    let kinds = [(0, 0), (1, 0), (2, 0), (0, 1), (1, 1), (1, 9)];
    let wants = [[128, 128, 128, 255], [128, 255, 128, 255], [128, 128, 128, 255], [0, 0, 128, 255], [0, 0, 128, 255], [0, 0, 0, 255]];
    // Every kind follows every other one. A layer for each keeps this order.
    for first in 0..kinds.len() {
        for second in 0..kinds.len() {
            let order = [first, second, first];
            let sprites: Vec<_> = order.iter().zip(0..).map(|(&kind, i)| {
                let (material, shader) = kinds[kind];
                let mut c = with_material(material, [16.0 * i as f32, 0.0, 16.0, 64.0]);
                (c.shader_id, c.layer) = (shader, i);
                c
            }).collect();
            let shot = stage.draw(&sprites, &half, None);
            for (&kind, i) in order.iter().zip(0..) {
                shot.check(&format!("{order:?} at {i}"), 16 * i + 8, 32, wants[kind]);
            }
        }
    }
}

/// Batches and bindings for 1,000 sprites, and how long they take.
/// Timings only print, with --nocapture. A software driver says nothing about real hardware.
#[test]
#[ignore] // requires GPU
fn a_thousand_sprites_stay_in_one_batch_per_material() {
    use std::time::Instant;
    let mut stage = Stage::new();
    let texels = |seed: u32| -> Vec<[u8; 4]> {
        (0..64 * 64u32).map(|i| ((i ^ seed).wrapping_mul(2654435761) | 0xff).to_be_bytes()).collect()
    };
    stage.texture(STONE, [64, 64], &texels(1), COLOR).unwrap();
    stage.texture(NORMALS, [64, 64], &texels(2), VALUES).unwrap();
    stage.texture(GLOW, [64, 64], &texels(3), COLOR).unwrap();
    for (id, emissive) in [(1, GLOW), (2, GLOW), (3, 0), (4, GLOW)] {
        stage.material(id, NORMALS, emissive, 0.1 * id as f32);
    }
    let gpu = &stage.gpu;
    let mut lighting = lamp(0.0, 0.0, 250.0, 0.9);
    lighting.lights = (0..4).map(|i| PointLight { x: 150.0 * i as f32, y: 100.0 * i as f32, ..lighting.lights[0].clone() }).collect();
    stage.sprites.prepare(&gpu.device, &gpu.queue, &gpu.create_camera(640.0, 480.0), &lighting.to_uniform());
    let target = gpu.create_target(640, 480);
    let scene = |material: &dyn Fn(u32) -> u32| -> Vec<SpriteCommand> {
        (0..1000).map(|i| with_material(material(i), [(i % 40) as f32 * 16.0, (i / 40) as f32 * 19.0, 16.0, 16.0])).collect()
    };
    // Camera and lights take two bindings. A batch takes one for its texture and one for its material.
    // The first material in a pass takes one more for its lights, and so does the way back.
    for (name, sprites, want) in [
        ("no material", scene(&|_| 0), SpriteStats { draws: 1, pipelines: 1, bind_groups: 3, vertex_bytes: 0 }),
        ("one material", scene(&|_| 1), SpriteStats { draws: 1, pipelines: 1, bind_groups: 5, vertex_bytes: 0 }),
        ("half and half", scene(&|i| i / 500), SpriteStats { draws: 2, pipelines: 2, bind_groups: 6, vertex_bytes: 0 }),
        ("four materials", scene(&|i| 1 + i / 250), SpriteStats { draws: 4, pipelines: 1, bind_groups: 11, vertex_bytes: 0 }),
        // The order of the calls counts, so sprites that are drawn in turn cannot share anything
        ("two materials in turn", scene(&|i| 1 + i % 2), SpriteStats { draws: 1000, pipelines: 1, bind_groups: 2003, vertex_bytes: 0 }),
    ] {
        let (mut record, mut total) = (Vec::new(), Vec::new());
        for _ in 0..120 {
            let mut sprites = sprites.clone();
            let start = Instant::now();
            sort_sprites(&mut sprites);
            let mut encoder = gpu.device.create_command_encoder(&Default::default());
            let stats = stage.sprites.render(
                &gpu.device, &gpu.queue, &stage.textures, &stage.shaders, &sprites, &[], false, &target.view, &mut encoder,
                Some(wgpu::Color::BLACK), None,
            );
            let commands = encoder.finish();
            record.push(start.elapsed());
            gpu.queue.submit([commands]);
            gpu.device.poll(wgpu::Maintain::Wait);
            total.push(start.elapsed());
            assert_eq!(stats, want, "{name}");
        }
        record.sort();
        total.sort();
        println!("{name}: {want:?}, median {:.2?} to record, {:.2?} until the GPU is done", record[60], total[60]);
    }
}

#[path = "renderer_gpu/colors.rs"]
mod colors;
#[path = "renderer_gpu/lights.rs"]
mod lights;
#[path = "renderer_gpu/masks.rs"]
mod masks;
#[path = "renderer_gpu/meshes.rs"]
mod meshes;
#[path = "renderer_gpu/space_light.rs"]
mod space_light;
#[path = "renderer_gpu/textures.rs"]
mod textures;
