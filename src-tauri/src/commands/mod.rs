pub mod files;
pub mod typst;
pub mod window;

pub fn ensure_main_window_label(label: &str) -> Result<(), String> {
    if label == "main" {
        Ok(())
    } else {
        Err(format!(
            "Command is restricted to the main window (got: {label})"
        ))
    }
}

pub fn ensure_window_label_in(label: &str, allowed: &[&str]) -> Result<(), String> {
    if allowed.contains(&label) {
        Ok(())
    } else {
        Err(format!("Command is not permitted from window: {label}"))
    }
}

pub fn ensure_main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    ensure_main_window_label(window.label())
}

pub fn ensure_audience_or_main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    ensure_window_label_in(window.label(), &["main", "audience"])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_main_window_label_for_admin_commands() {
        assert!(ensure_main_window_label("main").is_ok());
        assert!(ensure_main_window_label("audience").is_err());
        assert!(ensure_main_window_label("").is_err());
        assert!(ensure_main_window_label("main2").is_err());
    }

    #[test]
    fn allows_specified_window_labels_only() {
        assert!(ensure_window_label_in("main", &["main", "audience"]).is_ok());
        assert!(ensure_window_label_in("audience", &["main", "audience"]).is_ok());
        assert!(ensure_window_label_in("popup", &["main", "audience"]).is_err());
        assert!(ensure_window_label_in("", &["main", "audience"]).is_err());
    }
}
