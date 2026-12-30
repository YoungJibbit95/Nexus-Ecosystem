//! One isolated instance per preview. No host imports, clock, files or executor.
use cerebri_core::integration::{describe, suggest_from_slice};
use std::cell::RefCell;

const LIMIT: usize = 262_144;
const RESPONSE_LIMIT: usize = 16 * 1024 * 1024;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = RefCell::new(vec![0; LIMIT]);
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

// SAFETY: Each export has a distinct, module-specific name. The host writes
// at most LIMIT bytes to this module's own linear memory before invoking it.
#[unsafe(no_mangle)]
pub extern "C" fn nexus_input() -> *mut u8 {
    INPUT.with_borrow_mut(|bytes| bytes.as_mut_ptr())
}

// SAFETY: No foreign pointer is dereferenced. A zero-length request describes
// the profile. The only other entry point is the analysis-only admission path.
#[unsafe(no_mangle)]
pub extern "C" fn nexus_preview(len: usize) -> usize {
    if len > LIMIT {
        return 0;
    }
    let encoded = if len == 0 {
        serde_json::to_vec(&describe())
    } else {
        INPUT.with_borrow(|bytes| serde_json::to_vec(&suggest_from_slice(&bytes[..len])))
    };
    let Ok(result) = encoded else { return 0 };
    if result.len() > RESPONSE_LIMIT {
        return 0;
    }
    OUTPUT.with_borrow_mut(|bytes| {
        *bytes = result;
        bytes.len()
    })
}

// SAFETY: The host copies the output before another call or instance disposal.
#[unsafe(no_mangle)]
pub extern "C" fn nexus_output() -> *const u8 {
    OUTPUT.with_borrow(|bytes| bytes.as_ptr())
}
