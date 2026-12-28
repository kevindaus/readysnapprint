//! Direct printing at exactly 100% scale, without a print dialog.

#[cfg(unix)]
mod unix;
#[cfg(unix)]
use unix as backend;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
use self::windows as backend;

use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintOptions {
    /// `None` prints to the system default printer.
    pub printer: Option<String>,
    pub copies: u16,
    pub title: String,
    pub paper_width_mm: f64,
    pub paper_height_mm: f64,
}

/// Paper sizes that printer drivers know by name.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum StandardPaper {
    A4,
    A5,
    Letter,
    Legal,
    Folio,
}

impl PrintOptions {
    /// Matches either orientation, to within half a millimeter.
    pub fn standard_paper(&self) -> Option<StandardPaper> {
        let short = self.paper_width_mm.min(self.paper_height_mm);
        let long = self.paper_width_mm.max(self.paper_height_mm);
        [
            (StandardPaper::A4, 210.0, 297.0),
            (StandardPaper::A5, 148.0, 210.0),
            (StandardPaper::Letter, 215.9, 279.4),
            (StandardPaper::Legal, 215.9, 355.6),
            (StandardPaper::Folio, 215.9, 330.2),
        ]
        .into_iter()
        .find(|(_, w, h)| (short - w).abs() < 0.5 && (long - h).abs() < 0.5)
        .map(|(paper, _, _)| paper)
    }

    fn validate(&self) -> Result<(), String> {
        let sane = |mm: f64| mm.is_finite() && (10.0..=2000.0).contains(&mm);
        if !sane(self.paper_width_mm) || !sane(self.paper_height_mm) {
            return Err("The paper size is outside the printable range.".into());
        }
        if !(1..=999).contains(&self.copies) {
            return Err("Copies must be between 1 and 999.".into());
        }
        Ok(())
    }
}

fn parse_options(header: &str) -> Result<PrintOptions, String> {
    let json = percent_decode_str(header)
        .decode_utf8()
        .map_err(|e| e.to_string())?;
    let options: PrintOptions = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    options.validate()?;
    Ok(options)
}

#[tauri::command]
pub async fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    tauri::async_runtime::spawn_blocking(backend::list_printers)
        .await
        .map_err(|e| e.to_string())?
}

/// Takes the PDF as the raw request body, so large files skip JSON encoding.
/// The options travel percent-encoded in the `x-print-options` header.
#[tauri::command]
pub async fn print_pdf(request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(pdf) = request.body() else {
        return Err("Expected the PDF as a binary request body.".into());
    };
    if !pdf.starts_with(b"%PDF-") {
        return Err("The document to print is not a PDF.".into());
    }
    let header = request
        .headers()
        .get("x-print-options")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing print options.")?;
    let options = parse_options(header)?;
    let pdf = pdf.clone();
    tauri::async_runtime::spawn_blocking(move || backend::print(&pdf, &options))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub fn options(w: f64, h: f64) -> PrintOptions {
        PrintOptions {
            printer: Some("Epson L3210".into()),
            copies: 1,
            title: "Test".into(),
            paper_width_mm: w,
            paper_height_mm: h,
        }
    }

    #[test]
    fn recognises_standard_paper_in_both_orientations() {
        assert_eq!(options(210.0, 297.0).standard_paper(), Some(StandardPaper::A4));
        assert_eq!(options(297.0, 210.0).standard_paper(), Some(StandardPaper::A4));
        assert_eq!(options(215.9, 330.2).standard_paper(), Some(StandardPaper::Folio));
        assert_eq!(options(203.2, 88.9).standard_paper(), None);
    }

    #[test]
    fn parses_percent_encoded_options() {
        let header = "%7B%22printer%22%3A%22Impresora%20%C3%B1%22%2C%22copies%22%3A2%2C%22title%22%3A%22t%22%2C%22paperWidthMm%22%3A210%2C%22paperHeightMm%22%3A297%7D";
        let parsed = parse_options(header).unwrap();
        assert_eq!(parsed.printer.as_deref(), Some("Impresora ñ"));
        assert_eq!(parsed.copies, 2);
    }

    #[test]
    fn rejects_bad_options() {
        let bad = r#"{"printer":null,"copies":0,"title":"t","paperWidthMm":210,"paperHeightMm":297}"#;
        assert!(parse_options(bad).is_err());
        let bad = r#"{"printer":null,"copies":1,"title":"t","paperWidthMm":0,"paperHeightMm":297}"#;
        assert!(parse_options(bad).is_err());
    }
}
