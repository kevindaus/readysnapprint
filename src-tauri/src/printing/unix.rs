//! macOS and Linux printing through CUPS.

use super::{PrintOptions, PrinterInfo, StandardPaper};
use std::io::Write;
use std::process::Command;

fn run(program: &str, args: &[String]) -> Result<String, String> {
    let output = Command::new(program)
        .args(args)
        // lpstat translates its output, and we parse it.
        .env("LC_ALL", "C")
        .output()
        .map_err(|e| format!("Could not run {program}: {e}. Is CUPS installed?"))?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        Err(if message.is_empty() { format!("{program} failed.") } else { message })
    }
}

/// `lpstat -d` prints "system default destination: NAME" when there is one.
fn parse_default(output: &str) -> Option<&str> {
    output
        .lines()
        .find_map(|line| line.strip_prefix("system default destination: "))
        .map(str::trim)
}

pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    // lpstat exits with an error when no printers exist, which is not a failure here.
    let names = match run("lpstat", &["-e".into()]) {
        Ok(names) => names,
        Err(e) if e.starts_with("Could not run") => return Err(e),
        Err(_) => return Ok(vec![]),
    };
    let default = run("lpstat", &["-d".into()]).unwrap_or_default();
    let default = parse_default(&default);
    Ok(names
        .lines()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(|name| PrinterInfo { name: name.to_owned(), is_default: Some(name) == default })
        .collect())
}

fn media(options: &PrintOptions) -> String {
    match options.standard_paper() {
        Some(StandardPaper::A4) => "A4".into(),
        Some(StandardPaper::A5) => "A5".into(),
        Some(StandardPaper::Letter) => "Letter".into(),
        Some(StandardPaper::Legal) => "Legal".into(),
        // Drivers disagree on the name of 8.5 x 13 in paper, so its size is safer.
        Some(StandardPaper::Folio) | None => {
            format!("Custom.{}x{}mm", options.paper_width_mm, options.paper_height_mm)
        }
    }
}

fn lp_args(options: &PrintOptions, path: &str) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    if let Some(printer) = &options.printer {
        args.extend(["-d".into(), printer.clone()]);
    }
    args.extend(["-n".into(), options.copies.to_string()]);
    args.extend(["-t".into(), options.title.clone()]);
    for option in [
        "fit-to-page=false".to_owned(),
        // The current CUPS name for the same setting.
        "print-scaling=none".to_owned(),
        format!("media={}", media(options)),
    ] {
        args.extend(["-o".into(), option]);
    }
    args.extend(["--".into(), path.into()]);
    args
}

pub fn print(pdf: &[u8], options: &PrintOptions) -> Result<(), String> {
    let mut file = tempfile::Builder::new()
        .prefix("readysnapprint-")
        .suffix(".pdf")
        .tempfile()
        .map_err(|e| e.to_string())?;
    file.write_all(pdf).and_then(|()| file.flush()).map_err(|e| e.to_string())?;
    let path = file.path().to_string_lossy().into_owned();
    // lp copies the file into the spool before it exits, so the temp file can go.
    run("lp", &lp_args(options, &path)).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::super::tests::options;
    use super::*;

    #[test]
    fn lp_never_scales() {
        let args = lp_args(&options(210.0, 297.0), "/tmp/a.pdf").join(" ");
        assert_eq!(
            args,
            "-d Epson L3210 -n 1 -t Test -o fit-to-page=false -o print-scaling=none -o media=A4 -- /tmp/a.pdf"
        );
    }

    #[test]
    fn unusual_paper_is_sent_by_size() {
        assert_eq!(media(&options(203.2, 88.9)), "Custom.203.2x88.9mm");
        assert_eq!(media(&options(215.9, 330.2)), "Custom.215.9x330.2mm");
    }

    #[test]
    fn finds_the_default_printer() {
        assert_eq!(parse_default("system default destination: Epson\n"), Some("Epson"));
        assert_eq!(parse_default("no system default destination\n"), None);
    }
}
