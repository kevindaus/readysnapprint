//! Silent printing on Windows.
//!
//! Windows' own PDF renderer (`Windows.Data.Pdf`) draws each page at the printer's
//! native resolution and GDI places it so that one PDF millimeter is one paper
//! millimeter. No PDF reader needs to be installed and no dialog appears.

use super::{PrintOptions, PrinterInfo, StandardPaper};
use windows::Data::Pdf::{PdfDocument, PdfPage, PdfPageRenderOptions};
use windows::Foundation::Rect;
use windows::Graphics::Imaging::BitmapEncoder;
use windows::Storage::Streams::{DataReader, DataWriter, InMemoryRandomAccessStream};
use windows::Win32::Graphics::Gdi::{
    BITMAPINFO, CreateDCW, DEVMODEW, DIB_RGB_COLORS, DM_COPIES, DM_IN_BUFFER, DM_ORIENTATION,
    DM_OUT_BUFFER, DM_PAPERLENGTH, DM_PAPERSIZE, DM_PAPERWIDTH, DM_SCALE, DeleteDC, GetDeviceCaps,
    HDC, LOGPIXELSX, LOGPIXELSY, PHYSICALOFFSETX, PHYSICALOFFSETY, SRCCOPY, StretchDIBits,
};
use windows::Win32::Graphics::Printing::{
    ClosePrinter, DocumentPropertiesW, EnumPrintersW, GetDefaultPrinterW, OpenPrinterW,
    PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_HANDLE, PRINTER_INFO_4W,
};
use windows::Win32::Storage::Xps::{AbortDoc, DOCINFOW, EndDoc, EndPage, StartDocW, StartPage};
use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize};
use windows::core::{HSTRING, PCWSTR, PWSTR, w};

/// Pages are drawn in strips, so a 600 dpi page never needs one huge bitmap.
const STRIP_PX: i32 = 1024;

fn message(e: windows::core::Error) -> String {
    e.message()
}

fn default_printer() -> Option<String> {
    unsafe {
        let mut len = 0u32;
        let _ = GetDefaultPrinterW(None, &mut len);
        if len == 0 {
            return None;
        }
        let mut buffer = vec![0u16; len as usize];
        GetDefaultPrinterW(Some(PWSTR(buffer.as_mut_ptr())), &mut len)
            .as_bool()
            .then(|| String::from_utf16_lossy(&buffer[..len.saturating_sub(1) as usize]))
    }
}

pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    let default = default_printer();
    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    unsafe {
        let (mut needed, mut count) = (0u32, 0u32);
        let _ = EnumPrintersW(flags, PCWSTR::null(), 4, None, &mut needed, &mut count);
        if needed == 0 {
            return Ok(vec![]);
        }
        // u64 elements keep the buffer aligned for the structs Windows writes into it.
        let mut buffer = vec![0u64; (needed as usize).div_ceil(8)];
        let bytes = std::slice::from_raw_parts_mut(buffer.as_mut_ptr().cast::<u8>(), needed as usize);
        EnumPrintersW(flags, PCWSTR::null(), 4, Some(bytes), &mut needed, &mut count)
            .map_err(message)?;
        let infos =
            std::slice::from_raw_parts(buffer.as_ptr().cast::<PRINTER_INFO_4W>(), count as usize);
        Ok(infos
            .iter()
            .filter_map(|info| info.pPrinterName.to_string().ok())
            .map(|name| PrinterInfo { is_default: Some(&name) == default.as_ref(), name })
            .collect())
    }
}

/// Owned DEVMODE. Drivers append private data, so it is larger than `DEVMODEW`.
struct DevMode(Vec<u64>);

impl DevMode {
    fn as_mut_ptr(&mut self) -> *mut DEVMODEW {
        self.0.as_mut_ptr().cast()
    }
}

struct Printer(PRINTER_HANDLE);

impl Drop for Printer {
    fn drop(&mut self) {
        unsafe {
            let _ = ClosePrinter(self.0);
        }
    }
}

struct DeviceContext(HDC);

impl Drop for DeviceContext {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteDC(self.0);
        }
    }
}

fn dev_mode(name: &HSTRING, options: &PrintOptions) -> Result<DevMode, String> {
    unsafe {
        let mut handle = PRINTER_HANDLE::default();
        OpenPrinterW(name, &mut handle, None).map_err(message)?;
        let printer = Printer(handle);

        let size = DocumentPropertiesW(None, printer.0, name, None, None, 0);
        if size <= 0 {
            return Err("The printer driver did not return its settings.".into());
        }
        let mut mode = DevMode(vec![0u64; (size as usize).div_ceil(8)]);
        let ptr = mode.as_mut_ptr();
        if DocumentPropertiesW(None, printer.0, name, Some(ptr), None, DM_OUT_BUFFER.0) < 0 {
            return Err("The printer driver did not return its settings.".into());
        }

        let short = options.paper_width_mm.min(options.paper_height_mm);
        let long = options.paper_width_mm.max(options.paper_height_mm);
        let settings = &mut (*ptr).Anonymous1.Anonymous1;
        settings.dmOrientation = if options.paper_width_mm > options.paper_height_mm { 2 } else { 1 };
        settings.dmScale = 100;
        settings.dmCopies = options.copies as i16;
        settings.dmPaperSize = match options.standard_paper() {
            Some(StandardPaper::Letter) => 1,
            Some(StandardPaper::Legal) => 5,
            Some(StandardPaper::A4) => 9,
            Some(StandardPaper::A5) => 11,
            Some(StandardPaper::Folio) => 14,
            None => 256, // DMPAPER_USER
        };
        (*ptr).dmFields |= DM_ORIENTATION | DM_SCALE | DM_COPIES | DM_PAPERSIZE;
        if options.standard_paper().is_none() {
            // DEVMODE measures paper in tenths of a millimeter.
            settings.dmPaperWidth = (short * 10.0).round() as i16;
            settings.dmPaperLength = (long * 10.0).round() as i16;
            (*ptr).dmFields |= DM_PAPERWIDTH | DM_PAPERLENGTH;
        }
        // Lets the driver check and merge the changes.
        let both = (DM_IN_BUFFER | DM_OUT_BUFFER).0;
        if DocumentPropertiesW(None, printer.0, name, Some(ptr), Some(ptr), both) < 0 {
            return Err("The printer driver rejected this paper size.".into());
        }
        Ok(mode)
    }
}

fn load_pdf(pdf: &[u8]) -> windows::core::Result<PdfDocument> {
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream)?;
    writer.WriteBytes(pdf)?;
    writer.StoreAsync()?.get()?;
    writer.DetachStream()?;
    stream.Seek(0)?;
    PdfDocument::LoadFromStreamAsync(&stream)?.get()
}

/// Renders a horizontal strip of the page as an uncompressed BMP file.
fn render_strip(page: &PdfPage, source: Rect, width: i32, height: i32) -> windows::core::Result<Vec<u8>> {
    let options = PdfPageRenderOptions::new()?;
    options.SetSourceRect(source)?;
    options.SetDestinationWidth(width as u32)?;
    options.SetDestinationHeight(height as u32)?;
    options.SetBitmapEncoderId(BitmapEncoder::BmpEncoderId()?)?;
    let stream = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&stream, &options)?.get()?;
    let size = stream.Size()? as u32;
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    reader.LoadAsync(size)?.get()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

fn draw_page(dc: HDC, page: &PdfPage) -> Result<(), String> {
    let (dpi_x, dpi_y, margin_x, margin_y) = unsafe {
        (
            GetDeviceCaps(Some(dc), LOGPIXELSX),
            GetDeviceCaps(Some(dc), LOGPIXELSY),
            GetDeviceCaps(Some(dc), PHYSICALOFFSETX),
            GetDeviceCaps(Some(dc), PHYSICALOFFSETY),
        )
    };
    // PdfPage sizes are in device-independent pixels: 96 to the inch.
    let size = page.Size().map_err(message)?;
    let width = (size.Width as f64 / 96.0 * dpi_x as f64).round() as i32;
    let height = (size.Height as f64 / 96.0 * dpi_y as f64).round() as i32;

    let mut top = 0;
    while top < height {
        let strip = STRIP_PX.min(height - top);
        let to_dip = size.Height / height as f32;
        let source =
            Rect { X: 0.0, Y: top as f32 * to_dip, Width: size.Width, Height: strip as f32 * to_dip };
        let bmp = render_strip(page, source, width, strip).map_err(message)?;
        blit(dc, &bmp, -margin_x, top - margin_y, width, strip)?;
        top += strip;
    }
    Ok(())
}

/// Copies a BMP file to the printer. GDI's origin is the corner of the printable
/// area, so callers subtract the unprintable margin to measure from the paper edge.
fn blit(dc: HDC, bmp: &[u8], x: i32, y: i32, width: i32, height: i32) -> Result<(), String> {
    let u32_at = |at: usize| {
        bmp.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    };
    let bad = || "Windows returned an unreadable page image.".to_string();
    if !bmp.starts_with(b"BM") {
        return Err(bad());
    }
    let pixels = u32_at(10).ok_or_else(bad)? as usize;
    let header_size = u32_at(14).ok_or_else(bad)? as usize;
    let source_width = u32_at(18).ok_or_else(bad)? as i32;
    let source_height = (u32_at(22).ok_or_else(bad)? as i32).abs();
    let bits = u32_at(28).ok_or_else(bad)? & 0xffff;
    let stride = (source_width as usize * bits as usize).div_ceil(32) * 4;
    if pixels < 14 + header_size || bmp.len() < pixels + stride * source_height as usize {
        return Err(bad());
    }
    // The file header is 14 bytes, which leaves the info header misaligned: copy it.
    let mut header = vec![0u32; (pixels - 14).div_ceil(4).max(size_of::<BITMAPINFO>() / 4)];
    let copied = unsafe {
        std::ptr::copy_nonoverlapping(
            bmp[14..pixels].as_ptr(),
            header.as_mut_ptr().cast::<u8>(),
            pixels - 14,
        );
        StretchDIBits(
            dc,
            x,
            y,
            width,
            height,
            0,
            0,
            source_width,
            source_height,
            Some(bmp[pixels..].as_ptr().cast()),
            header.as_ptr().cast::<BITMAPINFO>(),
            DIB_RGB_COLORS,
            SRCCOPY,
        )
    };
    if copied == 0 { Err("The printer driver rejected the page image.".into()) } else { Ok(()) }
}

pub fn print(pdf: &[u8], options: &PrintOptions) -> Result<(), String> {
    // Fails harmlessly when this pooled thread was initialised before.
    let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };

    let name = options
        .printer
        .clone()
        .or_else(default_printer)
        .ok_or("No printer is installed. Add one in Windows Settings.")?;
    let name = HSTRING::from(name);
    let document = load_pdf(pdf).map_err(message)?;
    let mut mode = dev_mode(&name, options)?;

    let dc = unsafe { CreateDCW(w!("WINSPOOL"), &name, None, Some(mode.as_mut_ptr())) };
    if dc.is_invalid() {
        return Err("Could not open the printer.".into());
    }
    let dc = DeviceContext(dc);

    let title = HSTRING::from(&options.title);
    let info = DOCINFOW {
        cbSize: size_of::<DOCINFOW>() as i32,
        lpszDocName: PCWSTR(title.as_ptr()),
        ..Default::default()
    };
    if unsafe { StartDocW(dc.0, &info) } <= 0 {
        return Err("The printer did not accept the document.".into());
    }
    let result = (|| {
        for index in 0..document.PageCount().map_err(message)? {
            let page = document.GetPage(index).map_err(message)?;
            if unsafe { StartPage(dc.0) } <= 0 {
                return Err("The printer stopped accepting pages.".to_string());
            }
            draw_page(dc.0, &page)?;
            if unsafe { EndPage(dc.0) } <= 0 {
                return Err("The printer stopped accepting pages.".to_string());
            }
        }
        Ok(())
    })();
    unsafe {
        if result.is_ok() { EndDoc(dc.0) } else { AbortDoc(dc.0) };
    }
    result
}
