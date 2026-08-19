#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyEvent {
    Backspace,
    Other,
}

#[derive(Debug, Clone)]
pub struct ActiveWindow {
    pub title: String,
    pub process: String,
}

#[cfg(windows)]
mod win_impl {
    use super::{ActiveWindow, KeyEvent};
    use std::mem::size_of;
    use std::path::Path;
    use std::sync::mpsc::Sender;
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::SystemInformation::GetTickCount64;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetLastInputInfo, LASTINPUTINFO, VK_BACK,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, GetForegroundWindow, GetMessageW, GetWindowTextW,
        GetWindowThreadProcessId, SetWindowsHookExW, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL,
        WM_KEYDOWN, WM_SYSKEYDOWN,
    };

    static KEY_SINK: OnceLock<Sender<KeyEvent>> = OnceLock::new();

    pub fn idle_secs() -> u64 {
        unsafe {
            let mut info = LASTINPUTINFO {
                cbSize: size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut info) == 0 {
                return 0;
            }
            // dwTime wraps every ~49.7 days; wrapping_sub handles timer rollover without overflow.
            let now = GetTickCount64() as u32;
            let elapsed_ms = now.wrapping_sub(info.dwTime);
            (elapsed_ms as u64) / 1000
        }
    }

    pub fn active_window() -> Option<ActiveWindow> {
        unsafe {
            let hwnd: HWND = GetForegroundWindow();
            if hwnd.is_null() {
                return None;
            }

            let mut title_buf = [0u16; 512];
            let title_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), 512);
            let title = String::from_utf16_lossy(&title_buf[..title_len as usize]);

            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return None;
            }

            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }

            let mut img_buf = [0u16; 1024];
            let mut img_len = 1024u32;
            let process = if QueryFullProcessImageNameW(handle, 0, img_buf.as_mut_ptr(), &mut img_len) != 0 {
                let path_str = String::from_utf16_lossy(&img_buf[..img_len as usize]);
                Path::new(&path_str)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_lowercase()
            } else {
                String::new()
            };

            CloseHandle(handle);

            if title.is_empty() && process.is_empty() {
                None
            } else {
                Some(ActiveWindow { title, process })
            }
        }
    }

    unsafe extern "system" fn hook_proc(code: i32, w_param: WPARAM, l_param: LPARAM) -> LRESULT {
        if code >= 0 {
            let msg = w_param as u32;
            if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
                let kbd = *(l_param as *const KBDLLHOOKSTRUCT);
                // Hard privacy requirement: virtual key code is immediately mapped to Backspace/Other and discarded; raw key codes are never stored or logged.
                let event = if kbd.vkCode as u16 == VK_BACK {
                    KeyEvent::Backspace
                } else {
                    KeyEvent::Other
                };
                if let Some(sink) = KEY_SINK.get() {
                    let _ = sink.send(event);
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    pub fn start_key_monitor(sink: Sender<KeyEvent>) {
        let _ = KEY_SINK.set(sink);
        std::thread::spawn(|| unsafe {
            // Low-level keyboard hooks will not receive callback events unless a message pump runs on the installing thread.
            let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), std::ptr::null_mut(), 0);
            if hook.is_null() {
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {}
        });
    }

    pub fn is_presenting() -> bool {
        unsafe {
            use windows_sys::Win32::UI::Shell::{
                SHQueryUserNotificationState, QUERY_USER_NOTIFICATION_STATE, QUNS_BUSY,
                QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
            };
            let mut state: QUERY_USER_NOTIFICATION_STATE = 0;
            if SHQueryUserNotificationState(&mut state) == 0 {
                state == QUNS_BUSY
                    || state == QUNS_RUNNING_D3D_FULL_SCREEN
                    || state == QUNS_PRESENTATION_MODE
            } else {
                false
            }
        }
    }
}

#[cfg(windows)]
pub use win_impl::*;

#[cfg(not(windows))]
pub fn idle_secs() -> u64 {
    0
}

#[cfg(not(windows))]
pub fn active_window() -> Option<ActiveWindow> {
    None
}

#[cfg(not(windows))]
pub fn start_key_monitor(_sink: std::sync::mpsc::Sender<KeyEvent>) {}

#[cfg(not(windows))]
pub fn is_presenting() -> bool {
    false
}
