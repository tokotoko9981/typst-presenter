pub mod files;
pub mod typst;
pub mod window;

use std::path::Path;

pub fn strip_windows_verbatim_prefix(raw: &str) -> String {
    let trimmed = raw.trim();
    let candidate = if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        trimmed[1..trimmed.len() - 1].trim()
    } else if trimmed.starts_with(r"\\?\") {
        trimmed
    } else {
        raw
    };

    if let Some(rest) = candidate.strip_prefix(r"\\?\") {
        if let Some(prefix) = rest.as_bytes().get(..4) {
            if prefix.eq_ignore_ascii_case(br"UNC\") {
                return format!(r"\\{}", &rest[4..]);
            }
        }
        return rest.to_string();
    }
    candidate.to_string()
}

pub fn format_display_path(path: &Path) -> String {
    strip_windows_verbatim_prefix(&path.to_string_lossy())
}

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

    #[test]
    fn strips_windows_verbatim_prefix_for_drive_unc_and_regular_paths() {
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\C:\Users\me\slides.typ"),
            r"C:\Users\me\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\UNC\server\share\dir\slides.typ"),
            r"\\server\share\dir\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\unc\server\share\dir\slides.typ"),
            r"\\server\share\dir\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\Unc\server\share\slides.typ"),
            r"\\server\share\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix("/home/user/slides.typ"),
            "/home/user/slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"C:\Users\me\slides.typ"),
            r"C:\Users\me\slides.typ"
        );
        assert_eq!(strip_windows_verbatim_prefix(""), "");
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\日本語\slides.typ"),
            r"日本語\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"  \\?\C:\Users\me\slides.typ  "),
            r"C:\Users\me\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"  \\?\UNC\server\share\slides.typ  "),
            r"\\server\share\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r#"  "C:\Users\me\My Project\slides.typ"  "#),
            r"C:\Users\me\My Project\slides.typ"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r#"  "\\?\C:\Users\me\My Project"  "#),
            r"C:\Users\me\My Project"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r#"  '\\?\UNC\server\share\dir'  "#),
            r"\\server\share\dir"
        );
        assert_eq!(strip_windows_verbatim_prefix(r#""""#), r#""""#.trim_matches('"'));
    }

    #[test]
    fn formats_display_path_without_verbatim_prefix() {
        assert_eq!(
            format_display_path(Path::new(r"\\?\C:\Users\me\slides.typ")),
            r"C:\Users\me\slides.typ"
        );
        assert_eq!(
            format_display_path(Path::new(r"\\?\UNC\server\share\dir\slides.typ")),
            r"\\server\share\dir\slides.typ"
        );
        assert_eq!(
            format_display_path(Path::new("/home/user/slides.typ")),
            "/home/user/slides.typ"
        );
        assert_eq!(format_display_path(Path::new("")), "");
    }
}
