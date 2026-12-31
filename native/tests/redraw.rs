//! What a hover redraws must look like the whole window drawn anew, at every scale the UI runs at.

use slint::platform::{
    Platform, WindowAdapter, WindowEvent,
    software_renderer::{MinimalSoftwareWindow, PremultipliedRgbaColor, RepaintBufferType},
};
use std::{cell::RefCell, rc::Rc};

slint::slint! {
    #[edition = "1.19"]
    export component Rows inherits Window {
        background: black;
        for i in 6: Rectangle {
            y: i * 29px;
            height: 29px;
            row := TouchArea { y: 0; height: 28px; Rectangle { background: row.has-hover ? #444 : transparent; } }
            Rectangle { y: 28px; height: 1px; background: red; }
        }
        for i in 6: Rectangle {
            x: 10px + i * 31.4px;
            y: 180px;
            width: 31.4px;
            height: 32px;
            border-width: 1px;
            border-color: i == 2 ? yellow : red;
            background: button.has-hover ? #444 : #222;
            button := TouchArea { }
        }
    }
}

thread_local!(static WINDOWS: RefCell<Vec<Rc<MinimalSoftwareWindow>>> = const { RefCell::new(vec![]) });

struct Offscreen;
impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        let window = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
        WINDOWS.with_borrow_mut(|w| w.push(window.clone()));
        Ok(window)
    }
}

const SIDE: u32 = 520;

/// A window that keeps its picture and redraws parts of it, or one drawn whole each time.
struct Shown {
    ui: Rows,
    window: Rc<MinimalSoftwareWindow>,
    pixels: Vec<PremultipliedRgbaColor>,
}

impl Shown {
    fn new(scale_factor: f32, kind: RepaintBufferType) -> Self {
        let ui = Rows::new().unwrap();
        ui.show().unwrap();
        let window = WINDOWS.with_borrow(|w| w.last().unwrap().clone());
        window.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor });
        window.set_size(slint::PhysicalSize::new(SIDE, SIDE));
        window.draw_if_needed(|r| r.set_repaint_buffer_type(kind));
        Self { ui, window, pixels: vec![PremultipliedRgbaColor::default(); (SIDE * SIDE) as usize] }
    }

    /// Draws with the mouse over an item: the rows, then the buttons.
    fn draw(&mut self, over: Option<usize>) {
        let _ = &self.ui;
        self.window.dispatch_event(match over {
            Some(i) if i < 6 => WindowEvent::PointerMoved { position: slint::LogicalPosition::new(100.0, i as f32 * 29.0 + 14.0) },
            Some(i) => WindowEvent::PointerMoved { position: slint::LogicalPosition::new((i - 6) as f32 * 31.4 + 25.0, 196.0) },
            None => WindowEvent::PointerExited,
        });
        self.window.request_redraw();
        self.window.draw_if_needed(|r| {
            r.render(&mut self.pixels, SIDE as usize);
        });
    }
}

#[test]
fn a_hover_leaves_the_lines_around_it() {
    slint::platform::set_platform(Box::new(Offscreen)).unwrap();
    let mut broken = vec![];
    for scale in [0.867, 1.0, 1.083, 1.25, 1.3, 1.5, 1.517, 1.733, 2.0] {
        let mut whole = Shown::new(scale, RepaintBufferType::NewBuffer);
        for hot in 0..12 {
            let mut kept = Shown::new(scale, RepaintBufferType::ReusedBuffer);
            kept.draw(None);
            whole.draw(None);
            kept.pixels.copy_from_slice(&whole.pixels);
            for now in [Some(hot), None] {
                kept.draw(now);
                whole.draw(now);
                let rgb = |p: &PremultipliedRgbaColor| (p.red, p.green, p.blue);
                let wrong = kept.pixels.iter().zip(&whole.pixels).filter(|(a, b)| rgb(a) != rgb(b)).count();
                if wrong > 0 {
                    broken.push((scale, hot, now, wrong));
                }
            }
        }
    }
    assert!(broken.is_empty(), "scale, item, over, wrong pixels: {broken:?}");
}
