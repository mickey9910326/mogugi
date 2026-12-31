# Changes in this copy

Version 1.19.1 from crates.io, changed so that text looks like the text Windows draws. Search for
`subpixel` to find the places; the core is `fonts/smoothing.rs`.

- Glyphs are rendered at the exact font size instead of whole pixels, hinted at a scale of 100%, and
  partly covered pixels are lifted a little (contrast).
- After `set_subpixel_order`, glyphs carry one coverage value per color stripe of a pixel. They are
  blended that way only onto opaque pixels of a window: transparent windows and pictures get gray.
- Rotated and stroked text and color glyphs are drawn as upstream does.
- Paths are drawn once where dirty rectangles overlap (`disjoint` in `path.rs`); translucent ones
  flickered.
- What touches the rim of a dirty rectangle is drawn again (`mogugi:` in `lib.rs`); at fractional
  scales a hover wiped the 1px lines beside it. Tested by `tests/redraw.rs` in `native`.

To move to a new version, copy the crate again and redo these changes. The licenses are unchanged.
The normal build does not run its tests: `cargo test -p i-slint-renderer-software --lib` in `native`.

---


# Slint Software Renderer

This crate renders Slint GUIs on the CPU, without a GPU.
It runs on microcontrollers (MCUs) such as STM32, ESP32, and RP2040 in `no_std` environments,
and on any device with a framebuffer.
With Rust, it can render line by line, so the device doesn't need RAM for a full framebuffer.
The `slint` crate enables it by default with the `renderer-software` feature.

**NOTE**: This library is an **internal** crate of the [Slint project](https://slint.dev).
This crate should **not be used directly** by applications using Slint.
You should use the `slint` crate instead.

**WARNING**: This crate does not follow the semver convention for versioning and can
only be used with `version = "=x.y.z"` in Cargo.toml.
