//! Memory for the script engines. QuickJS asks for its small objects in blocks
//! of just under 4 KB; the system heap rounds those up by an eighth and rarely
//! gives them back, so here each one is a page of its own.

use rquickjs::allocator::Allocator;
use std::sync::Mutex;
use windows_sys::Win32::System::Memory::*;

const PAGE: usize = 4096;
/// Smaller blocks share the system heap.
const SMALLEST: usize = 3400;
const RESERVED: usize = 8 << 30;
/// Pages committed at once, and free pages kept ready.
const BATCH: usize = 16;
const KEEP: usize = 256;

/// Page numbers within the reserved range; the range itself costs no memory.
struct Pool {
    base: usize,
    used: usize,
    ready: Vec<u32>,
    released: Vec<u32>,
}

static POOL: Mutex<Pool> = Mutex::new(Pool { base: 0, used: 0, ready: Vec::new(), released: Vec::new() });
static BASE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

fn is_page(p: *mut u8) -> bool {
    let base = BASE.load(std::sync::atomic::Ordering::Relaxed);
    base != 0 && (p as usize).wrapping_sub(base) < RESERVED
}

impl Pool {
    fn commit(&self, page: usize, count: usize) -> bool {
        // SAFETY: the pages lie in the range reserved by this pool.
        !unsafe { VirtualAlloc((self.base + page * PAGE) as _, count * PAGE, MEM_COMMIT, PAGE_READWRITE) }.is_null()
    }

    fn take(&mut self) -> Option<*mut u8> {
        if self.base == 0 {
            // SAFETY: reserves fresh address space only.
            self.base = unsafe { VirtualAlloc(std::ptr::null(), RESERVED, MEM_RESERVE, PAGE_READWRITE) } as usize;
            BASE.store(self.base, std::sync::atomic::Ordering::Relaxed);
            if self.base == 0 {
                return None;
            }
        }
        if self.ready.is_empty() {
            if let Some(p) = self.released.pop() {
                if !self.commit(p as usize, 1) {
                    return None;
                }
                self.ready.push(p);
            } else {
                if (self.used + BATCH) * PAGE > RESERVED || !self.commit(self.used, BATCH) {
                    return None;
                }
                self.ready.extend((self.used..self.used + BATCH).rev().map(|p| p as u32));
                self.used += BATCH;
            }
        }
        self.ready.pop().map(|p| (self.base + p as usize * PAGE) as *mut u8)
    }

    fn give(&mut self, p: *mut u8) {
        let page = ((p as usize - self.base) / PAGE) as u32;
        if self.ready.len() < KEEP {
            self.ready.push(page);
            return;
        }
        // SAFETY: the page is committed and nothing uses it any more.
        unsafe { VirtualFree(p.cast(), PAGE, MEM_DECOMMIT) };
        self.released.push(page);
    }
}

pub struct Pages;

fn heap(size: usize, flags: u32) -> *mut u8 {
    // SAFETY: the process heap always exists.
    unsafe { HeapAlloc(GetProcessHeap(), flags, size) }.cast()
}

// SAFETY: blocks are at least as large as asked, aligned to 16 bytes, and each
// one goes back to where `is_page` says it came from.
unsafe impl Allocator for Pages {
    fn alloc(&mut self, size: usize) -> *mut u8 {
        if (SMALLEST..=PAGE).contains(&size) {
            return POOL.lock().unwrap().take().unwrap_or(std::ptr::null_mut());
        }
        heap(size, 0)
    }

    fn calloc(&mut self, count: usize, size: usize) -> *mut u8 {
        let Some(size) = count.checked_mul(size) else { return std::ptr::null_mut() };
        if (SMALLEST..=PAGE).contains(&size) {
            let p = self.alloc(size);
            if !p.is_null() {
                // SAFETY: a whole page was handed out.
                unsafe { p.write_bytes(0, PAGE) };
            }
            return p;
        }
        heap(size, HEAP_ZERO_MEMORY)
    }

    unsafe fn dealloc(&mut self, p: *mut u8) {
        if is_page(p) {
            POOL.lock().unwrap().give(p);
        } else {
            unsafe { HeapFree(GetProcessHeap(), 0, p.cast()) };
        }
    }

    unsafe fn realloc(&mut self, p: *mut u8, size: usize) -> *mut u8 {
        if p.is_null() {
            return self.alloc(size);
        }
        let page = is_page(p);
        if page && (SMALLEST..=PAGE).contains(&size) {
            return p;
        }
        if !page && !(SMALLEST..=PAGE).contains(&size) {
            return unsafe { HeapReAlloc(GetProcessHeap(), 0, p.cast(), size) }.cast();
        }
        let new = self.alloc(size);
        if !new.is_null() {
            unsafe {
                std::ptr::copy_nonoverlapping(p, new, Self::usable_size(p).min(size));
                self.dealloc(p);
            }
        }
        new
    }

    unsafe fn usable_size(p: *mut u8) -> usize {
        if p.is_null() {
            0
        } else if is_page(p) {
            PAGE
        } else {
            unsafe { HeapSize(GetProcessHeap(), 0, p.cast()) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_keep_their_bytes_across_both_homes() {
        let mut a = Pages;
        // SAFETY: only blocks of this allocator, within their size.
        unsafe {
            for (from, to) in [(100, 4000), (4000, 100), (4000, 9000), (9000, 3500), (3500, 4096)] {
                let p = a.alloc(from);
                p.write_bytes(7, from);
                let p = a.realloc(p, to);
                assert!(Pages::usable_size(p) >= to);
                assert!((0..from.min(to)).all(|i| *p.add(i) == 7), "{from} -> {to}");
                a.dealloc(p);
            }
            let many: Vec<_> = (0..1000).map(|_| a.calloc(1, 4090)).collect();
            many.iter().for_each(|p| p.write_bytes(1, 4090));
            many.into_iter().for_each(|p| a.dealloc(p));
            let again: Vec<_> = (0..1000).map(|_| a.calloc(1, 4090)).collect();
            assert!(again.iter().all(|p| (0..4090).all(|i| *p.add(i) == 0)));
            again.into_iter().for_each(|p| a.dealloc(p));
        }
    }
}
